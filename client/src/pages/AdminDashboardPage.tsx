import { useState, type FormEvent } from 'react';
import { ArrowRight, Info, PlusCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { FeedbackBanner } from '../components/FeedbackBanner';
import { QueueStatusBadge } from '../components/StatusBadge';
import { ApiClientError } from '../services/api';
import { createQueue } from '../services/queue.service';
import type { QueueDto } from '../types/api';
import { formatUtcDate, isValidObjectId } from '../utils/format';

export function AdminDashboardPage() {
  const [clinicId, setClinicId] = useState('');
  const [averageServiceDuration, setAverageServiceDuration] = useState('10');
  const [maxCapacity, setMaxCapacity] = useState('100');
  const [tokenPrefix, setTokenPrefix] = useState('');
  const [allowGuestJoin, setAllowGuestJoin] = useState(true);
  const [createdQueue, setCreatedQueue] = useState<QueueDto | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCreateQueue(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setCreatedQueue(null);

    const trimmedClinicId = clinicId.trim();
    if (!isValidObjectId(trimmedClinicId)) {
      setError('Please enter a valid 24-character Clinic ID.');
      return;
    }

    const avg = Number(averageServiceDuration);
    const cap = Number(maxCapacity);
    if (!Number.isFinite(avg) || avg < 1 || avg > 1440) {
      setError('Average service duration must be between 1 and 1440 minutes.');
      return;
    }
    if (!Number.isInteger(cap) || cap < 1 || cap > 10000) {
      setError('Max capacity must be a whole number between 1 and 10000.');
      return;
    }

    setIsSubmitting(true);
    try {
      const queue = await createQueue(trimmedClinicId, {
        averageServiceDuration: avg,
        config: {
          maxCapacity: cap,
          allowGuestJoin,
          tokenPrefix: tokenPrefix.trim(),
        },
      });
      setCreatedQueue(queue);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to create queue.'
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">
          Admin Console
        </h1>
        <p className="text-sm text-slate-600">
          Create clinic queues and manage operations using supported backend
          endpoints.
        </p>
      </div>

      {error && (
        <FeedbackBanner
          variant="error"
          message={error}
          onDismiss={() => setError(null)}
        />
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs lg:col-span-7">
          <div className="mb-4 flex items-center gap-2">
            <PlusCircle className="h-5 w-5 text-teal-600" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-slate-900">
              Create Daily Queue
            </h2>
          </div>

          <form onSubmit={handleCreateQueue} className="space-y-4">
            <div>
              <label
                htmlFor="admin-clinic-id"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Clinic ID
              </label>
              <input
                id="admin-clinic-id"
                type="text"
                value={clinicId}
                onChange={(e) => setClinicId(e.target.value)}
                placeholder="24-character clinic identifier"
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm font-mono text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="admin-avg-duration"
                  className="mb-1.5 block text-sm font-medium text-slate-700"
                >
                  Avg duration (min)
                </label>
                <input
                  id="admin-avg-duration"
                  type="number"
                  min={1}
                  max={1440}
                  value={averageServiceDuration}
                  onChange={(e) => setAverageServiceDuration(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                />
              </div>

              <div>
                <label
                  htmlFor="admin-max-capacity"
                  className="mb-1.5 block text-sm font-medium text-slate-700"
                >
                  Max capacity
                </label>
                <input
                  id="admin-max-capacity"
                  type="number"
                  min={1}
                  max={10000}
                  value={maxCapacity}
                  onChange={(e) => setMaxCapacity(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                />
              </div>

              <div>
                <label
                  htmlFor="admin-token-prefix"
                  className="mb-1.5 block text-sm font-medium text-slate-700"
                >
                  Token prefix
                </label>
                <input
                  id="admin-token-prefix"
                  type="text"
                  maxLength={10}
                  value={tokenPrefix}
                  onChange={(e) => setTokenPrefix(e.target.value)}
                  placeholder="Optional"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                />
              </div>
            </div>

            <label className="flex items-center gap-2.5 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={allowGuestJoin}
                onChange={(e) => setAllowGuestJoin(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-600"
              />
              Allow guest patients to join this queue
            </label>

            <button
              type="submit"
              disabled={isSubmitting}
              className="rounded-lg bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-700 disabled:opacity-60"
            >
              {isSubmitting ? 'Creating queue...' : 'Create Queue'}
            </button>
          </form>

          {createdQueue && (
            <div className="mt-6 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-emerald-900">
                    Queue Created
                  </p>
                  <p className="mt-0.5 font-mono text-xs text-emerald-800">
                    ID: {createdQueue._id}
                  </p>
                  <p className="mt-0.5 text-xs text-emerald-800">
                    Date: {formatUtcDate(createdQueue.queueDate)}
                  </p>
                </div>
                <QueueStatusBadge status={createdQueue.status} />
              </div>

              <Link
                to={`/staff?queueId=${createdQueue._id}`}
                className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-teal-800 hover:underline"
              >
                Open in Queue Desk
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs lg:col-span-5">
          <div className="mb-3 flex items-center gap-2">
            <Info className="h-5 w-5 text-sky-600" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-900">
              Available Admin Capabilities
            </h2>
          </div>
          <p className="text-sm text-slate-600">
            This console integrates directly with the implemented backend queue
            APIs. The following administrative endpoints are not yet implemented in
            the backend:
          </p>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-slate-600">
            <li>Clinic creation, listing, and editing</li>
            <li>Staff assignment to clinics</li>
            <li>Clinic-wide service analytics</li>
          </ul>
          <div className="mt-5">
            <Link
              to="/staff"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Go to Queue Desk
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
