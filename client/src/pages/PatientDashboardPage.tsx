import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Building2,
  Clock,
  History,
  RefreshCw,
  Search,
  Ticket,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { FeedbackBanner } from '../components/FeedbackBanner';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { EntryStatusBadge, QueueStatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useQueueSocket } from '../hooks/useQueueSocket';
import { ApiClientError } from '../services/api';
import { discoverClinicByCode } from '../services/clinic.service';
import { getMyQueueHistory } from '../services/patient.service';
import {
  cancelQueueEntry,
  getQueueEntry,
  joinQueue,
} from '../services/queue.service';
import type {
  ClinicDiscoveryDto,
  PatientHistoryResponseDto,
  QueueEntryDto,
} from '../types/api';
import {
  formatEta,
  formatTime,
  formatUtcDate,
  generateIdempotencyKey,
} from '../utils/format';
import { loadActiveEntryRef, saveActiveEntryRef } from '../utils/storage';

export function PatientDashboardPage() {
  const { user, token } = useAuth();
  const [clinicCodeInput, setClinicCodeInput] = useState('');
  const [discovered, setDiscovered] = useState<ClinicDiscoveryDto | null>(null);
  const [isSearching, setIsSearching] = useState(false);

  const [activeQueueId, setActiveQueueId] = useState<string | null>(null);
  const [entry, setEntry] = useState<QueueEntryDto | null>(null);
  const [isJoining, setIsJoining] = useState(false);
  const [isLoadingEntry, setIsLoadingEntry] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);

  const [history, setHistory] = useState<PatientHistoryResponseDto | null>(
    null
  );
  const [historyPage, setHistoryPage] = useState(1);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadHistory = useCallback(
    async (page: number) => {
      if (!user || user.isGuest) {
        return;
      }
      setIsLoadingHistory(true);
      setHistoryError(null);
      try {
        const data = await getMyQueueHistory(page, 5);
        setHistory(data);
        setHistoryPage(page);
      } catch (err) {
        setHistoryError(
          err instanceof ApiClientError
            ? err.message
            : 'Unable to load queue history.'
        );
      } finally {
        setIsLoadingHistory(false);
      }
    },
    [user]
  );

  const refreshEntry = useCallback(
    async (queueId: string, entryId: string) => {
      setIsLoadingEntry(true);
      try {
        const latest = await getQueueEntry(queueId, entryId);
        setEntry(latest);
      } catch (err) {
        if (err instanceof ApiClientError && err.status === 404) {
          saveActiveEntryRef(null);
          setActiveQueueId(null);
          setEntry(null);
        } else if (err instanceof ApiClientError) {
          setError(err.message);
        }
      } finally {
        setIsLoadingEntry(false);
      }
    },
    []
  );

  useEffect(() => {
    const saved = loadActiveEntryRef();
    if (saved) {
      setActiveQueueId(saved.queueId);
      void refreshEntry(saved.queueId, saved.entryId);
    }
    void loadHistory(1);
  }, [refreshEntry, loadHistory]);

  const handleSocketEvent = useCallback(() => {
    if (activeQueueId && entry?.id) {
      void refreshEntry(activeQueueId, entry.id);
    }
    if (user && !user.isGuest) {
      void loadHistory(historyPage);
    }
  }, [activeQueueId, entry?.id, refreshEntry, user, loadHistory, historyPage]);

  const handleReconnectSync = useCallback(() => {
    if (activeQueueId && entry?.id) {
      void refreshEntry(activeQueueId, entry.id);
    }
  }, [activeQueueId, entry?.id, refreshEntry]);

  const { connectionState, socketError } = useQueueSocket({
    token,
    queueId: activeQueueId,
    onEvent: handleSocketEvent,
    onReconnectSync: handleReconnectSync,
  });

  async function handleClinicLookup(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    const code = clinicCodeInput.trim().toUpperCase();
    if (code.length < 2) {
      setError('Please enter a valid clinic code.');
      return;
    }

    setIsSearching(true);
    try {
      const result = await discoverClinicByCode(code);
      setDiscovered(result);
    } catch (err) {
      setDiscovered(null);
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to look up clinic code.'
      );
    } finally {
      setIsSearching(false);
    }
  }

  async function handleJoinDiscoveredQueue() {
    if (!discovered?.activeQueue || isJoining) {
      return;
    }

    setError(null);
    setSuccess(null);
    setIsJoining(true);
    try {
      const queueId = discovered.activeQueue.id;
      const joined = await joinQueue(queueId, generateIdempotencyKey());
      setActiveQueueId(queueId);
      setEntry(joined);
      saveActiveEntryRef({ queueId, entryId: joined.id });
      setSuccess(
        `Joined ${discovered.clinic.name}. Your token is #${joined.tokenNumber}.`
      );
      if (user && !user.isGuest) {
        void loadHistory(1);
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to join the queue.'
      );
    } finally {
      setIsJoining(false);
    }
  }

  async function handleConfirmCancel() {
    if (!activeQueueId || !entry) {
      return;
    }
    setIsCancelling(true);
    setError(null);
    try {
      const updated = await cancelQueueEntry(activeQueueId, entry.id);
      setEntry(updated);
      setSuccess('Your queue entry has been cancelled.');
      setShowCancelConfirm(false);
      if (user && !user.isGuest) {
        void loadHistory(historyPage);
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to cancel queue entry.'
      );
    } finally {
      setIsCancelling(false);
    }
  }

  const guestBlockedByQueue =
    Boolean(user?.isGuest) &&
    discovered?.activeQueue?.allowGuestJoin === false;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">
            Welcome, {user?.name}
          </h1>
          <p className="text-sm text-slate-600">
            {user?.isGuest
              ? 'Guest session — find a clinic by code and track your token in real time.'
              : 'Registered patient — join a clinic queue, track your position, and review past visits.'}
          </p>
        </div>

        {activeQueueId && (
          <div className="inline-flex items-center gap-2 self-start rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700">
            {connectionState === 'connected' ? (
              <>
                <Wifi
                  className="h-3.5 w-3.5 text-emerald-600"
                  aria-hidden="true"
                />
                <span>Live updates connected</span>
              </>
            ) : (
              <>
                <WifiOff
                  className="h-3.5 w-3.5 text-amber-600"
                  aria-hidden="true"
                />
                <span className="capitalize">{connectionState}</span>
              </>
            )}
          </div>
        )}
      </div>

      {error && (
        <FeedbackBanner
          variant="error"
          message={error}
          onDismiss={() => setError(null)}
        />
      )}
      {socketError && (
        <FeedbackBanner
          variant="info"
          message={`Real-time notice: ${socketError}`}
        />
      )}
      {success && (
        <FeedbackBanner
          variant="success"
          message={success}
          onDismiss={() => setSuccess(null)}
        />
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs lg:col-span-5">
          <div className="mb-4 flex items-center gap-2">
            <Ticket className="h-5 w-5 text-teal-600" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-slate-900">
              Find Clinic & Join Queue
            </h2>
          </div>

          <form onSubmit={handleClinicLookup} className="space-y-3">
            <label
              htmlFor="clinic-code-input"
              className="block text-sm font-medium text-slate-700"
            >
              Clinic Code
            </label>
            <div className="flex gap-2">
              <input
                id="clinic-code-input"
                type="text"
                value={clinicCodeInput}
                onChange={(e) => setClinicCodeInput(e.target.value)}
                placeholder="e.g. SUN01"
                className="flex-1 rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm uppercase text-slate-900 placeholder:normal-case placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
              <button
                type="submit"
                disabled={isSearching}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                <Search className="h-4 w-4" aria-hidden="true" />
                {isSearching ? 'Finding...' : 'Find'}
              </button>
            </div>
          </form>

          {discovered && (
            <div className="mt-5 space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <Building2
                    className="mt-0.5 h-4 w-4 text-teal-600"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      {discovered.clinic.name}
                    </p>
                    <p className="text-xs text-slate-600">
                      {discovered.clinic.address}
                    </p>
                  </div>
                </div>
                <span className="rounded bg-white px-2 py-0.5 font-mono text-xs font-medium text-slate-700 ring-1 ring-slate-200">
                  {discovered.clinic.clinicCode}
                </span>
              </div>

              {discovered.activeQueue ? (
                <div className="space-y-3 border-t border-slate-200 pt-3">
                  <div className="flex items-center justify-between text-xs text-slate-600">
                    <span>
                      Queue Date: {formatUtcDate(discovered.activeQueue.queueDate)}
                    </span>
                    <QueueStatusBadge status={discovered.activeQueue.status} />
                  </div>

                  {guestBlockedByQueue && (
                    <p className="text-xs text-amber-700">
                      This queue requires a registered patient account.
                    </p>
                  )}

                  <button
                    type="button"
                    disabled={
                      isJoining ||
                      discovered.activeQueue.status !== 'active' ||
                      guestBlockedByQueue
                    }
                    onClick={() => void handleJoinDiscoveredQueue()}
                    className="w-full rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {isJoining
                      ? 'Joining queue...'
                      : discovered.activeQueue.status === 'paused'
                      ? 'Queue is Paused'
                      : 'Join Active Queue'}
                  </button>
                </div>
              ) : (
                <p className="border-t border-slate-200 pt-3 text-xs text-slate-600">
                  No active queue is currently open at this clinic.
                </p>
              )}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs lg:col-span-7">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Clock className="h-5 w-5 text-teal-600" aria-hidden="true" />
              <h2 className="text-lg font-semibold text-slate-900">
                Active Queue Entry
              </h2>
            </div>

            {activeQueueId && entry && (
              <button
                type="button"
                onClick={() => void refreshEntry(activeQueueId, entry.id)}
                disabled={isLoadingEntry}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${
                    isLoadingEntry ? 'animate-spin' : ''
                  }`}
                  aria-hidden="true"
                />
                Refresh
              </button>
            )}
          </div>

          {isLoadingEntry && !entry ? (
            <LoadingSkeleton rows={3} />
          ) : entry ? (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50 p-5">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
                    Token Number
                  </p>
                  <p className="mt-1 text-4xl font-bold tracking-tight text-slate-900">
                    #{entry.tokenNumber}
                  </p>
                </div>
                <div className="text-right">
                  <p className="mb-1.5 text-xs font-medium uppercase tracking-wider text-slate-500">
                    Status
                  </p>
                  <EntryStatusBadge status={entry.status} />
                </div>
              </div>

              <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="rounded-xl border border-slate-200 p-4">
                  <dt className="text-xs font-medium text-slate-500">
                    Patients Ahead
                  </dt>
                  <dd className="mt-1 text-lg font-semibold text-slate-900">
                    {entry.patientsAhead !== null ? entry.patientsAhead : '—'}
                  </dd>
                </div>
                <div className="rounded-xl border border-slate-200 p-4">
                  <dt className="text-xs font-medium text-slate-500">
                    Estimated Wait Time
                  </dt>
                  <dd className="mt-1 text-lg font-semibold text-slate-900">
                    {formatEta(entry.estimatedWaitMinutes)}
                  </dd>
                </div>
                <div className="rounded-xl border border-slate-200 p-4">
                  <dt className="text-xs font-medium text-slate-500">
                    Joined At
                  </dt>
                  <dd className="mt-1 text-lg font-semibold text-slate-900">
                    {formatTime(entry.createdAt)}
                  </dd>
                </div>
              </dl>

              <p className="rounded-lg bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                Note: Waiting time is an estimate based on{' '}
                {entry.estimateSource === 'recent-completed-services'
                  ? 'recent completed services'
                  : 'configured average service duration'}{' '}
                and is not a guarantee.
              </p>

              {entry.status === 'waiting' && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setShowCancelConfirm(true)}
                    className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-sm font-medium text-rose-700 transition hover:bg-rose-100"
                  >
                    Cancel Queue Entry
                  </button>
                </div>
              )}

              {(entry.status === 'completed' ||
                entry.status === 'cancelled' ||
                entry.status === 'no_show') && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      saveActiveEntryRef(null);
                      setActiveQueueId(null);
                      setEntry(null);
                    }}
                    className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                  >
                    Clear Entry
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-8 text-center">
              <p className="text-sm font-medium text-slate-700">
                No active queue entry
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Look up a clinic by its code to join an active queue.
              </p>
            </div>
          )}
        </section>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <History className="h-5 w-5 text-teal-600" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-900">
              Queue History
            </h2>
          </div>
          {!user?.isGuest && (
            <button
              type="button"
              onClick={() => void loadHistory(historyPage)}
              disabled={isLoadingHistory}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${
                  isLoadingHistory ? 'animate-spin' : ''
                }`}
                aria-hidden="true"
              />
              Refresh
            </button>
          )}
        </div>

        {user?.isGuest ? (
          <p className="text-sm text-slate-600">
            Queue history is saved for registered patient accounts. Create an
            account to retain your visit history.
          </p>
        ) : historyError ? (
          <FeedbackBanner variant="error" message={historyError} />
        ) : isLoadingHistory && !history ? (
          <LoadingSkeleton rows={3} />
        ) : history && history.entries.length > 0 ? (
          <div className="space-y-4">
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead className="bg-slate-50 text-xs font-medium uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Clinic</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Token</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Joined</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {history.entries.map((item) => (
                    <tr key={item.id}>
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {item.clinicName}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {item.queueDate ? formatUtcDate(item.queueDate) : '—'}
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-900">
                        #{item.tokenNumber}
                      </td>
                      <td className="px-4 py-3">
                        <EntryStatusBadge status={item.status} />
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {formatTime(item.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {history.pagination.pages > 1 && (
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>
                  Page {history.pagination.page} of {history.pagination.pages} (
                  {history.pagination.total} total)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={historyPage <= 1 || isLoadingHistory}
                    onClick={() => void loadHistory(historyPage - 1)}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={
                      historyPage >= history.pagination.pages ||
                      isLoadingHistory
                    }
                    onClick={() => void loadHistory(historyPage + 1)}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <p className="text-sm text-slate-600">No past queue visits found.</p>
        )}
      </section>

      <ConfirmDialog
        open={showCancelConfirm}
        title="Cancel your queue entry?"
        description="You will lose your current token position and will need to rejoin if you still need service."
        confirmLabel="Yes, cancel entry"
        destructive
        isLoading={isCancelling}
        onConfirm={() => void handleConfirmCancel()}
        onCancel={() => setShowCancelConfirm(false)}
      />
    </div>
  );
}
