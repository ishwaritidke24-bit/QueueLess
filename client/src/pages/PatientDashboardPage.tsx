import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Clock, History, RefreshCw, Ticket, Wifi, WifiOff } from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { FeedbackBanner } from '../components/FeedbackBanner';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { EntryStatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useQueueSocket } from '../hooks/useQueueSocket';
import { ApiClientError } from '../services/api';
import {
  cancelQueueEntry,
  getQueueEntry,
  joinQueue,
} from '../services/queue.service';
import type { QueueEntryDto } from '../types/api';
import {
  formatEta,
  formatTime,
  generateIdempotencyKey,
  isValidObjectId,
} from '../utils/format';
import { loadActiveEntryRef, saveActiveEntryRef } from '../utils/storage';

export function PatientDashboardPage() {
  const { user, token } = useAuth();
  const [queueIdInput, setQueueIdInput] = useState('');
  const [activeQueueId, setActiveQueueId] = useState<string | null>(null);
  const [entry, setEntry] = useState<QueueEntryDto | null>(null);
  const [isJoining, setIsJoining] = useState(false);
  const [isLoadingEntry, setIsLoadingEntry] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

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
  }, [refreshEntry]);

  const handleSocketEvent = useCallback(() => {
    if (activeQueueId && entry?.id) {
      void refreshEntry(activeQueueId, entry.id);
    }
  }, [activeQueueId, entry?.id, refreshEntry]);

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

  async function handleJoin(event: FormEvent) {
    event.preventDefault();
    if (isJoining) {
      return;
    }

    setError(null);
    setSuccess(null);
    const trimmed = queueIdInput.trim();
    if (!isValidObjectId(trimmed)) {
      setError('Please enter a valid 24-character Queue ID.');
      return;
    }

    setIsJoining(true);
    try {
      const idempotencyKey = generateIdempotencyKey();
      const joined = await joinQueue(trimmed, idempotencyKey);
      setActiveQueueId(trimmed);
      setEntry(joined);
      saveActiveEntryRef({ queueId: trimmed, entryId: joined.id });
      setSuccess(`Joined queue successfully. Your token is #${joined.tokenNumber}.`);
      setQueueIdInput('');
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">
            Welcome, {user?.name}
          </h1>
          <p className="text-sm text-slate-600">
            {user?.isGuest
              ? 'Guest session — join a queue and track your token in real time.'
              : 'Registered patient — join a clinic queue and monitor your waiting time.'}
          </p>
        </div>

        {activeQueueId && (
          <div className="inline-flex items-center gap-2 self-start rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700">
            {connectionState === 'connected' ? (
              <>
                <Wifi className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                <span>Live updates connected</span>
              </>
            ) : (
              <>
                <WifiOff className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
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
        <FeedbackBanner variant="info" message={`Real-time notice: ${socketError}`} />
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
            <h2 className="text-lg font-semibold text-slate-900">Join a Queue</h2>
          </div>

          <form onSubmit={handleJoin} className="space-y-4">
            <div>
              <label
                htmlFor="join-queue-id"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Queue ID
              </label>
              <input
                id="join-queue-id"
                type="text"
                value={queueIdInput}
                onChange={(e) => setQueueIdInput(e.target.value)}
                placeholder="24-character queue identifier"
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm font-mono text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
              <p className="mt-1.5 text-xs text-slate-500">
                Enter the Queue ID provided by the clinic. Lookup by clinic code
                requires a clinic-lookup endpoint not yet available in the API.
              </p>
            </div>

            <button
              type="submit"
              disabled={isJoining}
              className="w-full rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isJoining ? 'Joining queue...' : 'Join Queue'}
            </button>
          </form>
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
                  className={`h-3.5 w-3.5 ${isLoadingEntry ? 'animate-spin' : ''}`}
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

              <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-8 text-center">
              <p className="text-sm font-medium text-slate-700">
                No active queue entry
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Join a queue using its Queue ID to receive a token number and live
                waiting updates.
              </p>
            </div>
          )}
        </section>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="mb-2 flex items-center gap-2">
          <History className="h-5 w-5 text-slate-500" aria-hidden="true" />
          <h2 className="text-base font-semibold text-slate-900">
            Queue History
          </h2>
        </div>
        <p className="text-sm text-slate-600">
          Cross-session patient queue history is not yet available because the
          backend does not expose a patient history listing endpoint.
        </p>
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
