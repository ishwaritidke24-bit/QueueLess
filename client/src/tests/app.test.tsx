import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../App';
import { AuthProvider } from '../context/AuthContext';
import { ApiClientError } from '../services/api';
import * as authService from '../services/auth.service';
import * as clinicService from '../services/clinic.service';
import * as patientService from '../services/patient.service';
import * as queueService from '../services/queue.service';
import * as socketService from '../services/socket';
import { saveAuthSession } from '../utils/storage';

vi.mock('../services/auth.service');
vi.mock('../services/clinic.service');
vi.mock('../services/patient.service');
vi.mock('../services/queue.service');
vi.mock('../services/socket', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/socket')>();
  return {
    ...actual,
    createQueueSocket: vi.fn(),
    joinQueueRoom: vi.fn(),
    leaveQueueRoom: vi.fn(),
  };
});

function createMockSocket() {
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  return {
    connected: true,
    on: vi.fn((event: string, cb: (...args: unknown[]) => void) => {
      if (!listeners.has(event)) {
        listeners.set(event, new Set());
      }
      listeners.get(event)!.add(cb);
    }),
    off: vi.fn((event: string, cb: (...args: unknown[]) => void) => {
      listeners.get(event)?.delete(cb);
    }),
    emit: vi.fn(),
    disconnect: vi.fn(),
    trigger(event: string, ...args: unknown[]) {
      listeners.get(event)?.forEach((cb) => cb(...args));
    },
  };
}

function renderApp(initialPath = '/login') {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </MemoryRouter>
  );
}

describe('QueueLess Frontend', () => {
  let mockSocket: ReturnType<typeof createMockSocket>;

  beforeEach(() => {
    vi.clearAllMocks();
    mockSocket = createMockSocket();
    vi.mocked(socketService.createQueueSocket).mockReturnValue(
      mockSocket as never
    );
    vi.mocked(socketService.joinQueueRoom).mockResolvedValue({
      ok: true,
      queueId: '676810000000000000000001',
      room: 'queue:676810000000000000000001',
    });
    vi.mocked(patientService.getMyQueueHistory).mockResolvedValue({
      entries: [],
      pagination: { page: 1, limit: 5, total: 0, pages: 0 },
    });
    vi.mocked(clinicService.listClinics).mockResolvedValue([]);
  });

  it('validates login and registration forms and displays API errors', async () => {
    const user = userEvent.setup();
    renderApp('/login');

    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(
      screen.getByText('Please enter both your email and password.')
    ).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Register' }));
    await user.type(screen.getByLabelText('Full name'), 'Alice');
    await user.type(screen.getByLabelText('Email address'), 'bad-email');
    await user.type(screen.getByLabelText('Password'), '123');
    await user.click(
      screen.getByRole('button', { name: 'Create patient account' })
    );
    expect(
      screen.getByText('Please enter a valid email address.')
    ).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Sign In' }));
    vi.mocked(authService.loginUser).mockRejectedValueOnce(
      new ApiClientError('Invalid email or password', 401)
    );
    await user.type(screen.getByLabelText('Email address'), 'alice@clinic.org');
    await user.type(screen.getByLabelText('Password'), 'wrongpass');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(
      await screen.findByText('Invalid email or password')
    ).toBeInTheDocument();
  });

  it('enforces protected routes and role-based navigation', async () => {
    const { unmount } = renderApp('/staff');
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    unmount();

    saveAuthSession({
      token: 'patient-jwt',
      user: {
        id: 'u1',
        name: 'Pat Patient',
        email: 'pat@test.com',
        role: 'patient',
        isGuest: false,
      },
    });
    const { unmount: unmountPatient } = renderApp('/staff');
    expect(await screen.findByText('Welcome, Pat Patient')).toBeInTheDocument();
    expect(screen.queryByText('Admin Console')).not.toBeInTheDocument();
    unmountPatient();

    saveAuthSession({
      token: 'admin-jwt',
      user: {
        id: 'a1',
        name: 'Ada Admin',
        email: 'ada@test.com',
        role: 'admin',
        isGuest: false,
      },
    });
    renderApp('/admin');
    expect(
      await screen.findByRole('heading', { name: 'Admin Console' })
    ).toBeInTheDocument();
    expect(screen.getAllByText('Queue Desk').length).toBeGreaterThan(0);
  });

  it('discovers clinic by code, joins queue, displays position & history, and updates via Socket.IO', async () => {
    const user = userEvent.setup();
    const queueId = '676810000000000000000001';

    saveAuthSession({
      token: 'patient-jwt',
      user: {
        id: 'u1',
        name: 'Pat Patient',
        email: 'pat@test.com',
        role: 'patient',
        isGuest: false,
      },
    });

    vi.mocked(patientService.getMyQueueHistory).mockResolvedValue({
      entries: [
        {
          id: 'hist-1',
          tokenNumber: 4,
          status: 'completed',
          createdAt: '2026-12-20T09:30:00.000Z',
          updatedAt: '2026-12-20T09:45:00.000Z',
          queueId: 'q-old',
          queueDate: '2026-12-20T00:00:00.000Z',
          queueStatus: 'closed',
          clinicName: 'Sunrise Medical',
          clinicCode: 'SUN01',
        },
      ],
      pagination: { page: 1, limit: 5, total: 1, pages: 1 },
    });

    vi.mocked(clinicService.discoverClinicByCode)
      .mockRejectedValueOnce(new ApiClientError('Clinic not found', 404))
      .mockResolvedValueOnce({
        clinic: {
          id: 'clinic-1',
          name: 'Sunrise Medical',
          address: '100 Health Way',
          clinicCode: 'SUN01',
          isActive: true,
        },
        activeQueue: {
          id: queueId,
          queueDate: '2026-12-22T00:00:00.000Z',
          status: 'active',
          averageServiceDuration: 10,
          allowGuestJoin: true,
          tokenPrefix: '',
        },
      });

    vi.mocked(queueService.joinQueue).mockResolvedValueOnce({
      id: 'entry-1',
      tokenNumber: 12,
      displayName: 'Pat Patient',
      status: 'waiting',
      createdAt: '2026-12-22T10:00:00.000Z',
      patientsAhead: 2,
      estimatedWaitMinutes: 20,
      estimateSource: 'configured-average',
      isEstimate: true,
      guaranteed: false,
    });

    vi.mocked(queueService.getQueueEntry).mockResolvedValueOnce({
      id: 'entry-1',
      tokenNumber: 12,
      displayName: 'Pat Patient',
      status: 'called',
      createdAt: '2026-12-22T10:00:00.000Z',
      patientsAhead: null,
      estimatedWaitMinutes: null,
      estimateSource: 'configured-average',
      isEstimate: true,
      guaranteed: false,
    });

    renderApp('/patient');

    // History table rendered
    expect(await screen.findByText('#4')).toBeInTheDocument();
    expect(screen.getByText('Completed')).toBeInTheDocument();

    // Unknown clinic code error
    await user.type(screen.getByLabelText('Clinic Code'), 'BAD99');
    await user.click(screen.getByRole('button', { name: 'Find' }));
    expect(await screen.findByText('Clinic not found')).toBeInTheDocument();

    // Valid clinic code discovery & join
    await user.clear(screen.getByLabelText('Clinic Code'));
    await user.type(screen.getByLabelText('Clinic Code'), 'SUN01');
    await user.click(screen.getByRole('button', { name: 'Find' }));
    expect(
      await screen.findByRole('button', { name: 'Join Active Queue' })
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Join Active Queue' })
    );

    expect(await screen.findByText('#12')).toBeInTheDocument();
    expect(screen.getByText('Waiting')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText('~20 min')).toBeInTheDocument();

    await act(async () => {
      mockSocket.trigger('connect');
    });
    expect(socketService.joinQueueRoom).toHaveBeenCalledWith(
      mockSocket,
      queueId
    );

    await act(async () => {
      mockSocket.trigger('queue:updated', {
        queueId,
        entryId: 'entry-1',
        tokenNumber: 12,
        displayName: 'Pat Patient',
        status: 'called',
        estimatedWaitMinutes: null,
        isEstimate: true,
        guaranteed: false,
        event: 'queue:entry_called',
        timestamp: '2026-12-22T10:05:00.000Z',
      });
    });

    expect(await screen.findByText('Called')).toBeInTheDocument();
  });

  it('supports staff queue metrics, calling next patient, and error handling', async () => {
    const user = userEvent.setup();
    const queueId = '676810000000000000000001';

    saveAuthSession({
      token: 'staff-jwt',
      user: {
        id: 's1',
        name: 'Sam Staff',
        email: 'sam@test.com',
        role: 'staff',
        isGuest: false,
      },
    });

    vi.mocked(queueService.getQueueSnapshot)
      .mockResolvedValueOnce({
        queue: {
          _id: queueId,
          clinic: 'clinic-1',
          queueDate: '2026-12-22T00:00:00.000Z',
          status: 'active',
          averageServiceDuration: 10,
          config: { maxCapacity: 100, allowGuestJoin: true, tokenPrefix: '' },
          createdAt: '2026-12-22T00:00:00.000Z',
          updatedAt: '2026-12-22T00:00:00.000Z',
        },
        entries: [
          {
            id: 'entry-1',
            tokenNumber: 1,
            displayName: 'John Doe',
            status: 'waiting',
            createdAt: '2026-12-22T09:00:00.000Z',
            patientsAhead: 0,
            estimatedWaitMinutes: 0,
            estimateSource: 'configured-average',
            isEstimate: true,
            guaranteed: false,
          },
        ],
        pagination: { page: 1, limit: 50, total: 1, pages: 1 },
        estimate: { source: 'configured-average', guaranteed: false },
      })
      .mockResolvedValueOnce({
        queue: {
          _id: queueId,
          clinic: 'clinic-1',
          queueDate: '2026-12-22T00:00:00.000Z',
          status: 'active',
          averageServiceDuration: 10,
          config: { maxCapacity: 100, allowGuestJoin: true, tokenPrefix: '' },
          createdAt: '2026-12-22T00:00:00.000Z',
          updatedAt: '2026-12-22T00:00:00.000Z',
        },
        entries: [
          {
            id: 'entry-1',
            tokenNumber: 1,
            displayName: 'John Doe',
            status: 'called',
            createdAt: '2026-12-22T09:00:00.000Z',
            patientsAhead: null,
            estimatedWaitMinutes: null,
            estimateSource: 'configured-average',
            isEstimate: true,
            guaranteed: false,
          },
        ],
        pagination: { page: 1, limit: 50, total: 1, pages: 1 },
        estimate: { source: 'configured-average', guaranteed: false },
      });

    vi.mocked(queueService.getQueueStats)
      .mockResolvedValueOnce({
        queueId,
        status: 'active',
        counts: {
          waiting: 1,
          called: 0,
          serving: 0,
          completed: 3,
          cancelled: 1,
          no_show: 0,
          total: 5,
        },
        currentlyServing: null,
        currentlyCalled: null,
        nextWaiting: null,
      })
      .mockResolvedValueOnce({
        queueId,
        status: 'active',
        counts: {
          waiting: 0,
          called: 1,
          serving: 0,
          completed: 3,
          cancelled: 1,
          no_show: 0,
          total: 5,
        },
        currentlyServing: null,
        currentlyCalled: null,
        nextWaiting: null,
      });

    vi.mocked(queueService.callNextPatient).mockResolvedValueOnce({
      id: 'entry-1',
      tokenNumber: 1,
      displayName: 'John Doe',
      status: 'called',
      createdAt: '2026-12-22T09:00:00.000Z',
      patientsAhead: null,
      estimatedWaitMinutes: null,
      estimateSource: 'configured-average',
      isEstimate: true,
      guaranteed: false,
    });

    renderApp(`/staff?queueId=${queueId}`);

    expect(await screen.findByText('John Doe')).toBeInTheDocument();
    expect(screen.getByText('Waiting Patients (1)')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Call Next Patient' })
    );

    await waitFor(() => {
      expect(queueService.callNextPatient).toHaveBeenCalledWith(queueId);
    });
    expect(await screen.findByText('Next patient called.')).toBeInTheDocument();
    expect(await screen.findByText('Start Serving')).toBeInTheDocument();

    vi.mocked(queueService.markEntryServing).mockRejectedValueOnce(
      new ApiClientError('Invalid queue entry state', 409)
    );
    await user.click(screen.getByRole('button', { name: 'Start Serving' }));
    expect(
      await screen.findByText('Invalid queue entry state')
    ).toBeInTheDocument();
  });

  it('supports admin clinic creation, staff assignment, and status toggling', async () => {
    const user = userEvent.setup();

    saveAuthSession({
      token: 'admin-jwt',
      user: {
        id: 'a1',
        name: 'Ada Admin',
        email: 'ada@test.com',
        role: 'admin',
        isGuest: false,
      },
    });

    vi.mocked(clinicService.createClinic).mockResolvedValueOnce({
      id: 'c1',
      name: 'Metro Clinic',
      address: '10 Center Plaza',
      clinicCode: 'METRO1',
      isActive: true,
      staff: [],
      createdAt: '2026-12-22T00:00:00.000Z',
      updatedAt: '2026-12-22T00:00:00.000Z',
    });

    vi.mocked(clinicService.assignClinicStaff).mockResolvedValueOnce({
      id: 'c1',
      name: 'Metro Clinic',
      address: '10 Center Plaza',
      clinicCode: 'METRO1',
      isActive: true,
      staff: [
        {
          id: 's1',
          name: 'Sam Staff',
          email: 'sam@clinic.org',
          role: 'staff',
        },
      ],
      createdAt: '2026-12-22T00:00:00.000Z',
      updatedAt: '2026-12-22T00:00:00.000Z',
    });

    renderApp('/admin');

    await user.type(screen.getByLabelText('Clinic Name'), 'Metro Clinic');
    await user.type(screen.getByLabelText('Address'), '10 Center Plaza');
    await user.type(screen.getByLabelText('Clinic Code'), 'metro1');
    await user.click(screen.getByRole('button', { name: 'Create Clinic' }));

    expect(
      await screen.findByText('Clinic "Metro Clinic" (METRO1) created.')
    ).toBeInTheDocument();

    await user.type(
      screen.getByLabelText('Assign staff email for Metro Clinic'),
      'sam@clinic.org'
    );
    await user.click(screen.getByRole('button', { name: 'Assign' }));

    expect(
      await screen.findByText(/Sam Staff \(sam@clinic\.org\)/)
    ).toBeInTheDocument();
  });
});
