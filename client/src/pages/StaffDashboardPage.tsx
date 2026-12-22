import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  UserCheck,
  UserX,
  Users,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { FeedbackBanner } from '../components/FeedbackBanner';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { EntryStatusBadge, QueueStatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useQueueSocket } from '../hooks/useQueueSocket';
import { ApiClientError } from '../services/api';
import {
  callNextPatient,
  completeEntryService,
  getQueueSnapshot,
  getQueueStats,
  markEntryNoShow,
  markEntryServing,
  updateQueueStatus,
} from '../services/queue.service';
import type {
  QueueEntryDto,
  QueueSnapshotDto,
  QueueStatsDto,
} from '../types/api';
import { formatEta, formatUtcDate, isValidObjectId } from '../utils/format';

type PendingConfirm =
  | { type: 'close' }
  | { type: 'no_show'; entry: QueueEntryDto }
  | null;

export function StaffDashboardPage() {
  const { token } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialQueueId = searchParams.get('queueId') || '';

  const [queueIdInput, setQueueIdInput] = useState(initialQueueId);
  const [activeQueueId, setActiveQueueId] = useState<string | null>(
    isValidObjectId(initialQueueId) ? initialQueueId : null
  );
  const [snapshot, setSnapshot] = useState<QueueSnapshotDto | null>(null);
  const [stats, setStats] = useState<QueueStatsDto | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isMutating, setIsMutating] = useState(false);
  const [confirmAction, setConfirmAction] = useState<PendingConfirm>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadSnapshot = useCallback(async (queueId: string) => {
    setIsLoading(true);
    setError(null);
    try {
      const [snapshotData, statsData] = await Promise.all([
        getQueueSnapshot(queueId),
        getQueueStats(queueId),
      ]);
      setSnapshot(snapshotData);
      setStats(statsData);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to load queue snapshot.'
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeQueueId) {
      void loadSnapshot(activeQueueId);
    }
  }, [activeQueueId, loadSnapshot]);

  const handleRealtimeRefresh = useCallback(() => {
    if (activeQueueId) {
      void loadSnapshot(activeQueueId);
    }
  }, [activeQueueId, loadSnapshot]);

  const { connectionState, socketError } = useQueueSocket({
    token,
    queueId: activeQueueId,
    onEvent: handleRealtimeRefresh,
    onReconnectSync: handleRealtimeRefresh,
  });

  function handleLoadSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    const trimmed = queueIdInput.trim();
    if (!isValidObjectId(trimmed)) {
      setError('Please enter a valid 24-character Queue ID.');
      return;
    }
    setSearchParams({ queueId: trimmed });
    setActiveQueueId(trimmed);
  }

  async function runMutation(
    action: () => Promise<unknown>,
    successMessage: string
  ) {
    if (!activeQueueId) {
      return;
    }
    setIsMutating(true);
    setError(null);
    setSuccess(null);
    try {
      await action();
      setSuccess(successMessage);
      await loadSnapshot(activeQueueId);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Action could not be completed.'
      );
    } finally {
      setIsMutating(false);
    }
  }

  const queue = snapshot?.queue;
  const entries = snapshot?.entries ?? [];
  const calledEntry = entries.find((e) => e.status === 'called') ?? null;
  const servingEntry = entries.find((e) => e.status === 'serving') ?? null;
  const activePatient = servingEntry ?? calledEntry;
  const waitingEntries = entries.filter((e) => e.status === 'waiting');

  const canCallNext =
    Boolean(queue && queue.status === 'active') &&
    !activePatient &&
    waitingEntries.length > 0 &&
    !isMutating;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">
            Staff Queue Desk
          </h1>
          <p className="text-sm text-slate-600">
            Call patients, monitor queue metrics, and control queue availability.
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
                <span>Live sync active</span>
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

      <form
        onSubmit={handleLoadSubmit}
        className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:flex-row sm:items-end"
      >
        <div className="flex-1">
          <label
            htmlFor="staff-queue-id"
            className="mb-1.5 block text-sm font-medium text-slate-700"
          >
            Queue ID
          </label>
          <input
            id="staff-queue-id"
            type="text"
            value={queueIdInput}
            onChange={(e) => setQueueIdInput(e.target.value)}
            placeholder="Enter 24-character Queue ID"
            className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-mono text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
          />
        </div>
        <button
          type="submit"
          disabled={isLoading}
          className="rounded-lg bg-teal-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-teal-700 disabled:opacity-60"
        >
          {isLoading ? 'Loading...' : 'Load Queue'}
        </button>
      </form>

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

      {isLoading && !snapshot ? (
        <LoadingSkeleton rows={4} />
      ) : queue ? (
        <>
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-3">
                  <h2 className="text-lg font-semibold text-slate-900">
                    Queue Overview
                  </h2>
                  <QueueStatusBadge status={queue.status} />
                </div>
                <p className="text-xs text-slate-500">
                  Date: {formatUtcDate(queue.queueDate)} • Avg service:{' '}
                  {queue.averageServiceDuration} min • Max capacity:{' '}
                  {queue.config.maxCapacity}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void loadSnapshot(queue._id)}
                  disabled={isLoading}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  Refresh
                </button>

                {queue.status === 'active' && (
                  <button
                    type="button"
                    disabled={isMutating}
                    onClick={() =>
                      void runMutation(
                        () => updateQueueStatus(queue._id, 'paused'),
                        'Queue paused.'
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-sm font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                  >
                    <PauseCircle className="h-4 w-4" aria-hidden="true" />
                    Pause Queue
                  </button>
                )}

                {queue.status === 'paused' && (
                  <button
                    type="button"
                    disabled={isMutating}
                    onClick={() =>
                      void runMutation(
                        () => updateQueueStatus(queue._id, 'active'),
                        'Queue resumed.'
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-sm font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                  >
                    <PlayCircle className="h-4 w-4" aria-hidden="true" />
                    Resume Queue
                  </button>
                )}

                {queue.status !== 'closed' && (
                  <button
                    type="button"
                    disabled={isMutating}
                    onClick={() => setConfirmAction({ type: 'close' })}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-sm font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                  >
                    <XCircle className="h-4 w-4" aria-hidden="true" />
                    Close Queue
                  </button>
                )}
              </div>
            </div>

            {stats && (
              <dl className="mt-5 grid grid-cols-2 gap-3 border-t border-slate-100 pt-5 sm:grid-cols-5">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <dt className="text-xs font-medium text-slate-500">Waiting</dt>
                  <dd className="mt-1 text-xl font-semibold text-slate-900">
                    {stats.counts.waiting}
                  </dd>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <dt className="text-xs font-medium text-slate-500">
                    Called / Serving
                  </dt>
                  <dd className="mt-1 text-xl font-semibold text-slate-900">
                    {stats.counts.called + stats.counts.serving}
                  </dd>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <dt className="text-xs font-medium text-slate-500">
                    Completed
                  </dt>
                  <dd className="mt-1 text-xl font-semibold text-emerald-700">
                    {stats.counts.completed}
                  </dd>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <dt className="text-xs font-medium text-slate-500">
                    Cancelled
                  </dt>
                  <dd className="mt-1 text-xl font-semibold text-slate-700">
                    {stats.counts.cancelled}
                  </dd>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <dt className="text-xs font-medium text-slate-500">No-Show</dt>
                  <dd className="mt-1 text-xl font-semibold text-rose-700">
                    {stats.counts.no_show}
                  </dd>
                </div>
              </dl>
            )}
          </section>

          <div className="grid gap-6 lg:grid-cols-12">
            <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs lg:col-span-5">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-base font-semibold text-slate-900">
                  Current Patient
                </h2>
                <button
                  type="button"
                  disabled={!canCallNext}
                  onClick={() =>
                    void runMutation(
                      () => callNextPatient(queue._id),
                      'Next patient called.'
                    )
                  }
                  className="rounded-lg bg-teal-600 px-3.5 py-2 text-sm font-semibold text-white transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Call Next Patient
                </button>
              </div>

              {activePatient ? (
                <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-5">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
                        Token #{activePatient.tokenNumber}
                      </p>
                      <p className="mt-1 text-xl font-semibold text-slate-900">
                        {activePatient.displayName}
                      </p>
                    </div>
                    <EntryStatusBadge status={activePatient.status} />
                  </div>

                  <div className="flex flex-wrap gap-2 pt-2">
                    {activePatient.status === 'called' && (
                      <>
                        <button
                          type="button"
                          disabled={isMutating}
                          onClick={() =>
                            void runMutation(
                              () =>
                                markEntryServing(queue._id, activePatient.id),
                              `Token #${activePatient.tokenNumber} is now being served.`
                            )
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-teal-700 disabled:opacity-50"
                        >
                          <UserCheck className="h-4 w-4" aria-hidden="true" />
                          Start Serving
                        </button>
                        <button
                          type="button"
                          disabled={isMutating}
                          onClick={() =>
                            setConfirmAction({
                              type: 'no_show',
                              entry: activePatient,
                            })
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-sm font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                        >
                          <UserX className="h-4 w-4" aria-hidden="true" />
                          Mark No-Show
                        </button>
                      </>
                    )}

                    {activePatient.status === 'serving' && (
                      <button
                        type="button"
                        disabled={isMutating}
                        onClick={() =>
                          void runMutation(
                            () =>
                              completeEntryService(queue._id, activePatient.id),
                            `Service completed for token #${activePatient.tokenNumber}.`
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        Complete Service
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-6 text-center">
                  <p className="text-sm font-medium text-slate-700">
                    No patient currently called or serving
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {waitingEntries.length > 0
                      ? 'Click "Call Next Patient" to call the next waiting token.'
                      : 'Waiting list is currently empty.'}
                  </p>
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs lg:col-span-7">
              <div className="mb-4 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Users className="h-5 w-5 text-teal-600" aria-hidden="true" />
                  <h2 className="text-base font-semibold text-slate-900">
                    Waiting Patients ({waitingEntries.length})
                  </h2>
                </div>
              </div>

              {waitingEntries.length > 0 ? (
                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {waitingEntries.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-4 px-4 py-3"
                    >
                      <div className="flex items-center gap-3">
                        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-sm font-bold text-slate-800">
                          #{item.tokenNumber}
                        </span>
                        <div>
                          <p className="text-sm font-medium text-slate-900">
                            {item.displayName}
                          </p>
                          <p className="text-xs text-slate-500">
                            Est. wait: {formatEta(item.estimatedWaitMinutes)}
                          </p>
                        </div>
                      </div>
                      <EntryStatusBadge status={item.status} />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-8 text-center">
                  <p className="text-sm font-medium text-slate-700">
                    No waiting patients
                  </p>
                </div>
              )}
            </section>
          </div>
        </>
      ) : (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <p className="text-sm font-medium text-slate-700">
            Enter a Queue ID above to open the queue desk.
          </p>
        </div>
      )}

      <ConfirmDialog
        open={confirmAction?.type === 'close'}
        title="Close this queue?"
        description="Closing a queue is permanent and cannot be reopened. New patients will no longer be able to join."
        confirmLabel="Close Queue"
        destructive
        isLoading={isMutating}
        onConfirm={() => {
          if (queue) {
            void runMutation(
              () => updateQueueStatus(queue._id, 'closed'),
              'Queue closed.'
            ).finally(() => setConfirmAction(null));
          }
        }}
        onCancel={() => setConfirmAction(null)}
      />

      <ConfirmDialog
        open={confirmAction?.type === 'no_show'}
        title="Mark patient as no-show?"
        description={
          confirmAction?.type === 'no_show'
            ? `Token #${confirmAction.entry.tokenNumber} (${confirmAction.entry.displayName}) will be marked as no-show.`
            : ''
        }
        confirmLabel="Mark No-Show"
        destructive
        isLoading={isMutating}
        onConfirm={() => {
          if (queue && confirmAction?.type === 'no_show') {
            const target = confirmAction.entry;
            void runMutation(
              () => markEntryNoShow(queue._id, target.id),
              `Token #${target.tokenNumber} marked as no-show.`
            ).finally(() => setConfirmAction(null));
          }
        }}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
}
