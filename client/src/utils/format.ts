import type { EntryStatus, QueueStatus } from '../types/api';

const OBJECT_ID_REGEX = /^[a-f\d]{24}$/i;

export function isValidObjectId(value: string): boolean {
  return OBJECT_ID_REGEX.test(value.trim());
}

export function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ql-${crypto.randomUUID()}`;
  }
  return `ql-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export function formatEta(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined) {
    return 'Not applicable';
  }
  if (minutes === 0) {
    return 'Up next (~0 min)';
  }
  return `~${minutes} min`;
}

export function formatUtcDate(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }
  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatTime(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const ENTRY_STATUS_META: Record<
  EntryStatus,
  { label: string; badgeClass: string }
> = {
  waiting: {
    label: 'Waiting',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  called: {
    label: 'Called',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  serving: {
    label: 'Serving',
    badgeClass: 'bg-teal-50 text-teal-800 border-teal-200',
  },
  completed: {
    label: 'Completed',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  cancelled: {
    label: 'Cancelled',
    badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
  },
  no_show: {
    label: 'No-Show',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
  },
};

export const QUEUE_STATUS_META: Record<
  QueueStatus,
  { label: string; badgeClass: string }
> = {
  active: {
    label: 'Active',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  paused: {
    label: 'Paused',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  closed: {
    label: 'Closed',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
};
