import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../App';
import { AuthProvider } from '../context/AuthContext';
import { ApiClientError } from '../services/api';
import * as authService from '../services/auth.service';
import * as queueService from '../services/queue.service';
import * as socketService from '../services/socket';
import { saveAuthSession } from '../utils/storage';

vi.mock('../services/auth.service');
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
  });

  it('validates login and registration forms and displays API errors', async () => {
    const user = userEvent.setup();
    renderApp('/login');

    // Empty login submit
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(
      screen.getByText('Please enter both your email and password.')
    ).toBeInTheDocument();

    // Switch to Register tab and test invalid email / short password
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

    // Valid login with server error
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
    // Unauthenticated user redirected to /login
    const { unmount } = renderApp('/staff');
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    unmount();

    // Patient trying to visit /staff is redirected to /patient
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

    // Admin sees Admin Console and Queue Desk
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

  it('allows patient to join a queue, displays token & ETA, and updates on Socket.IO event', async () => {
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

    vi.mocked(queueService.joinQueue).mockResolvedValueOnce({
      id: 'entry-1',
      tokenNumber: 12,
      displayName: 'Pat Patient',
      status: 'waiting',
      createdAt: '2026-12-22T10:00:00.000Z',
      estimatedWaitMinutes: 15,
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
      estimatedWaitMinutes: null,
      estimateSource: 'configured-average',
      isEstimate: true,
      guaranteed: false,
    });

    renderApp('/patient');

    // Invalid Queue ID validation
    await user.type(screen.getByLabelText('Queue ID'), 'bad-id');
    await user.click(screen.getByRole('button', { name: 'Join Queue' }));
    expect(
      screen.getByText('Please enter a valid 24-character Queue ID.')
    ).toBeInTheDocument();

    // Valid Queue ID join
    await user.clear(screen.getByLabelText('Queue ID'));
    await user.type(screen.getByLabelText('Queue ID'), queueId);
    await user.click(screen.getByRole('button', { name: 'Join Queue' }));

    expect(await screen.findByText('#12')).toBeInTheDocument();
    expect(screen.getByText('Waiting')).toBeInTheDocument();
    expect(screen.getByText('~15 min')).toBeInTheDocument();
    expect(
      screen.getByText(/is not a guarantee/i)
    ).toBeInTheDocument();

    // Simulate Socket.IO connect + queue:updated event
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

  it('supports staff queue loading, calling next patient, and error handling', async () => {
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
            estimatedWaitMinutes: null,
            estimateSource: 'configured-average',
            isEstimate: true,
            guaranteed: false,
          },
        ],
        pagination: { page: 1, limit: 50, total: 1, pages: 1 },
        estimate: { source: 'configured-average', guaranteed: false },
      });

    vi.mocked(queueService.callNextPatient).mockResolvedValueOnce({
      id: 'entry-1',
      tokenNumber: 1,
      displayName: 'John Doe',
      status: 'called',
      createdAt: '2026-12-22T09:00:00.000Z',
      estimatedWaitMinutes: null,
      estimateSource: 'configured-average',
      isEstimate: true,
      guaranteed: false,
    });

    renderApp(`/staff?queueId=${queueId}`);

    expect(await screen.findByText('John Doe')).toBeInTheDocument();
    expect(screen.getByText('Waiting Patients (1)')).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Call Next Patient' })
    );

    await waitFor(() => {
      expect(queueService.callNextPatient).toHaveBeenCalledWith(queueId);
    });
    expect(await screen.findByText('Next patient called.')).toBeInTheDocument();
    expect(await screen.findByText('Start Serving')).toBeInTheDocument();

    // Error state when a mutation fails
    vi.mocked(queueService.markEntryServing).mockRejectedValueOnce(
      new ApiClientError('Invalid queue entry state', 409)
    );
    await user.click(screen.getByRole('button', { name: 'Start Serving' }));
    expect(
      await screen.findByText('Invalid queue entry state')
    ).toBeInTheDocument();
  });
});
