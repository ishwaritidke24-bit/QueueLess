import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Building2,
  Pencil,
  PlusCircle,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { FeedbackBanner } from '../components/FeedbackBanner';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { QueueStatusBadge } from '../components/StatusBadge';
import { ApiClientError } from '../services/api';
import {
  assignClinicStaff,
  createClinic,
  listClinics,
  removeClinicStaff,
  updateClinic,
  updateClinicStatus,
} from '../services/clinic.service';
import { createQueue } from '../services/queue.service';
import type { AdminClinicDto, QueueDto } from '../types/api';
import { formatUtcDate, isValidObjectId } from '../utils/format';

export function AdminDashboardPage() {
  const [clinics, setClinics] = useState<AdminClinicDto[]>([]);
  const [isLoadingClinics, setIsLoadingClinics] = useState(true);

  const [newName, setNewName] = useState('');
  const [newAddress, setNewAddress] = useState('');
  const [newCode, setNewCode] = useState('');
  const [isCreatingClinic, setIsCreatingClinic] = useState(false);

  const [editingClinicId, setEditingClinicId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editCode, setEditCode] = useState('');

  const [staffEmails, setStaffEmails] = useState<Record<string, string>>({});

  const [selectedClinicId, setSelectedClinicId] = useState('');
  const [averageServiceDuration, setAverageServiceDuration] = useState('10');
  const [maxCapacity, setMaxCapacity] = useState('100');
  const [tokenPrefix, setTokenPrefix] = useState('');
  const [allowGuestJoin, setAllowGuestJoin] = useState(true);
  const [createdQueue, setCreatedQueue] = useState<QueueDto | null>(null);
  const [isCreatingQueue, setIsCreatingQueue] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadClinics = useCallback(async () => {
    setIsLoadingClinics(true);
    try {
      const data = await listClinics();
      setClinics(data);
      setSelectedClinicId((prev) => prev || data[0]?.id || '');
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to load clinics.'
      );
    } finally {
      setIsLoadingClinics(false);
    }
  }, []);

  useEffect(() => {
    void loadClinics();
  }, [loadClinics]);

  async function handleCreateClinic(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    if (newName.trim().length < 2 || newAddress.trim().length < 3) {
      setError('Please enter a valid clinic name and address.');
      return;
    }
    if (newCode.trim().length < 2) {
      setError('Clinic code must be at least 2 characters.');
      return;
    }

    setIsCreatingClinic(true);
    try {
      const created = await createClinic({
        name: newName.trim(),
        address: newAddress.trim(),
        clinicCode: newCode.trim().toUpperCase(),
      });
      setClinics((prev) => [created, ...prev]);
      setSelectedClinicId((prev) => prev || created.id);
      setNewName('');
      setNewAddress('');
      setNewCode('');
      setSuccess(`Clinic "${created.name}" (${created.clinicCode}) created.`);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to create clinic.'
      );
    } finally {
      setIsCreatingClinic(false);
    }
  }

  function startEditing(clinic: AdminClinicDto) {
    setEditingClinicId(clinic.id);
    setEditName(clinic.name);
    setEditAddress(clinic.address);
    setEditCode(clinic.clinicCode);
  }

  async function handleSaveEdit(clinicId: string) {
    setError(null);
    setSuccess(null);
    try {
      const updated = await updateClinic(clinicId, {
        name: editName.trim(),
        address: editAddress.trim(),
        clinicCode: editCode.trim().toUpperCase(),
      });
      setClinics((prev) => prev.map((c) => (c.id === clinicId ? updated : c)));
      setEditingClinicId(null);
      setSuccess(`Clinic "${updated.name}" updated.`);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to update clinic.'
      );
    }
  }

  async function handleToggleActive(clinic: AdminClinicDto) {
    setError(null);
    setSuccess(null);
    try {
      const updated = await updateClinicStatus(clinic.id, !clinic.isActive);
      setClinics((prev) =>
        prev.map((c) => (c.id === clinic.id ? updated : c))
      );
      setSuccess(
        `Clinic "${updated.name}" ${
          updated.isActive ? 'activated' : 'deactivated'
        }.`
      );
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to change clinic status.'
      );
    }
  }

  async function handleAssignStaff(clinicId: string, event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    const email = (staffEmails[clinicId] || '').trim();
    if (!email) {
      setError('Please enter a staff member email address.');
      return;
    }

    try {
      const updated = await assignClinicStaff(clinicId, email);
      setClinics((prev) =>
        prev.map((c) => (c.id === clinicId ? updated : c))
      );
      setStaffEmails((prev) => ({ ...prev, [clinicId]: '' }));
      setSuccess(`Assigned ${email} to ${updated.name}.`);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to assign staff member.'
      );
    }
  }

  async function handleRemoveStaff(clinicId: string, staffId: string) {
    setError(null);
    setSuccess(null);
    try {
      const updated = await removeClinicStaff(clinicId, staffId);
      setClinics((prev) =>
        prev.map((c) => (c.id === clinicId ? updated : c))
      );
      setSuccess('Staff assignment removed.');
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to remove staff member.'
      );
    }
  }

  async function handleCreateQueue(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    setCreatedQueue(null);

    if (!isValidObjectId(selectedClinicId)) {
      setError('Please select or enter a valid Clinic ID.');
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

    setIsCreatingQueue(true);
    try {
      const queue = await createQueue(selectedClinicId, {
        averageServiceDuration: avg,
        config: {
          maxCapacity: cap,
          allowGuestJoin,
          tokenPrefix: tokenPrefix.trim(),
        },
      });
      setCreatedQueue(queue);
      setSuccess('Daily queue created.');
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to create queue.'
      );
    } finally {
      setIsCreatingQueue(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Admin Console</h1>
        <p className="text-sm text-slate-600">
          Create and manage your clinics, assign staff, and open daily queues.
        </p>
      </div>

      {error && (
        <FeedbackBanner
          variant="error"
          message={error}
          onDismiss={() => setError(null)}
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
            <Building2 className="h-5 w-5 text-teal-600" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-slate-900">
              Create Clinic
            </h2>
          </div>

          <form onSubmit={handleCreateClinic} className="space-y-4">
            <div>
              <label
                htmlFor="clinic-name"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Clinic Name
              </label>
              <input
                id="clinic-name"
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Sunrise Medical Centre"
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>

            <div>
              <label
                htmlFor="clinic-address"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Address
              </label>
              <input
                id="clinic-address"
                type="text"
                value={newAddress}
                onChange={(e) => setNewAddress(e.target.value)}
                placeholder="100 Health Way"
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>

            <div>
              <label
                htmlFor="clinic-code"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Clinic Code
              </label>
              <input
                id="clinic-code"
                type="text"
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                placeholder="SUN01"
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm uppercase text-slate-900 placeholder:normal-case focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>

            <button
              type="submit"
              disabled={isCreatingClinic}
              className="w-full rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-700 disabled:opacity-60"
            >
              {isCreatingClinic ? 'Creating...' : 'Create Clinic'}
            </button>
          </form>
        </section>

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
                htmlFor="admin-clinic-select"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Clinic
              </label>
              {clinics.length > 0 ? (
                <select
                  id="admin-clinic-select"
                  value={selectedClinicId}
                  onChange={(e) => setSelectedClinicId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                >
                  {clinics.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.clinicCode})
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id="admin-clinic-select"
                  type="text"
                  value={selectedClinicId}
                  onChange={(e) => setSelectedClinicId(e.target.value)}
                  placeholder="Create a clinic first or enter Clinic ID"
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-mono text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                />
              )}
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
              disabled={isCreatingQueue}
              className="rounded-lg bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-700 disabled:opacity-60"
            >
              {isCreatingQueue ? 'Creating queue...' : 'Create Queue'}
            </button>
          </form>

          {createdQueue && (
            <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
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
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <h2 className="mb-4 text-lg font-semibold text-slate-900">
          Your Clinics ({clinics.length})
        </h2>

        {isLoadingClinics ? (
          <LoadingSkeleton rows={3} />
        ) : clinics.length === 0 ? (
          <p className="text-sm text-slate-600">
            No clinics yet. Use the Create Clinic form above to add your first
            clinic.
          </p>
        ) : (
          <div className="space-y-4">
            {clinics.map((clinic) => (
              <div
                key={clinic.id}
                className="rounded-xl border border-slate-200 p-5"
              >
                {editingClinicId === clinic.id ? (
                  <div className="space-y-3">
                    <div className="grid gap-3 sm:grid-cols-3">
                      <input
                        type="text"
                        aria-label="Edit clinic name"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                      <input
                        type="text"
                        aria-label="Edit clinic address"
                        value={editAddress}
                        onChange={(e) => setEditAddress(e.target.value)}
                        className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                      <input
                        type="text"
                        aria-label="Edit clinic code"
                        value={editCode}
                        onChange={(e) => setEditCode(e.target.value)}
                        className="rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase"
                      />
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void handleSaveEdit(clinic.id)}
                        className="rounded-lg bg-teal-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingClinicId(null)}
                        className="rounded-lg border border-slate-300 px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2.5">
                        <h3 className="text-base font-semibold text-slate-900">
                          {clinic.name}
                        </h3>
                        <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-medium text-slate-700">
                          {clinic.clinicCode}
                        </span>
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                            clinic.isActive
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                              : 'border-slate-200 bg-slate-100 text-slate-600'
                          }`}
                        >
                          {clinic.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-slate-600">
                        {clinic.address}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => startEditing(clinic)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleActive(clinic)}
                        className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        {clinic.isActive ? 'Deactivate' : 'Activate'}
                      </button>
                    </div>
                  </div>
                )}

                <div className="mt-4 border-t border-slate-100 pt-4">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Assigned Staff ({clinic.staff.length})
                  </p>

                  {clinic.staff.length > 0 && (
                    <ul className="mb-3 space-y-1.5">
                      {clinic.staff.map((member) => (
                        <li
                          key={member.id}
                          className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs"
                        >
                          <span className="text-slate-800">
                            {member.name || member.id}{' '}
                            {member.email ? `(${member.email})` : ''}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              void handleRemoveStaff(clinic.id, member.id)
                            }
                            aria-label={`Remove ${member.email || member.id}`}
                            className="inline-flex items-center gap-1 text-rose-600 hover:text-rose-800"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Remove
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}

                  <form
                    onSubmit={(e) => void handleAssignStaff(clinic.id, e)}
                    className="flex gap-2"
                  >
                    <input
                      type="email"
                      value={staffEmails[clinic.id] || ''}
                      onChange={(e) =>
                        setStaffEmails((prev) => ({
                          ...prev,
                          [clinic.id]: e.target.value,
                        }))
                      }
                      placeholder="Assign staff by email"
                      aria-label={`Assign staff email for ${clinic.name}`}
                      className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                      Assign
                    </button>
                  </form>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
