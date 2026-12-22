import type { EntryStatus, QueueStatus } from '../types/api';
import { ENTRY_STATUS_META, QUEUE_STATUS_META } from '../utils/format';

export function EntryStatusBadge({ status }: { status: EntryStatus }) {
  const meta = ENTRY_STATUS_META[status];
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${meta.badgeClass}`}
    >
      {meta.label}
    </span>
  );
}

export function QueueStatusBadge({ status }: { status: QueueStatus }) {
  const meta = QUEUE_STATUS_META[status];
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${meta.badgeClass}`}
    >
      {meta.label}
    </span>
  );
}
