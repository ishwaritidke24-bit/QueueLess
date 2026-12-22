import type {
  ApiSuccessResponse,
  CreateQueuePayload,
  QueueDto,
  QueueEntryDto,
  QueueSnapshotDto,
  QueueStatsDto,
  QueueStatus,
} from '../types/api';
import { apiClient } from './api';

export async function createQueue(
  clinicId: string,
  payload: CreateQueuePayload
): Promise<QueueDto> {
  const { data } = await apiClient.post<ApiSuccessResponse<QueueDto>>(
    `/queues/clinics/${encodeURIComponent(clinicId)}/queues`,
    payload
  );
  return data.data;
}

export async function getQueueSnapshot(
  queueId: string,
  page = 1,
  limit = 50
): Promise<QueueSnapshotDto> {
  const { data } = await apiClient.get<ApiSuccessResponse<QueueSnapshotDto>>(
    `/queues/${encodeURIComponent(queueId)}`,
    { params: { page, limit } }
  );
  return data.data;
}

export async function getQueueStats(queueId: string): Promise<QueueStatsDto> {
  const { data } = await apiClient.get<ApiSuccessResponse<QueueStatsDto>>(
    `/queues/${encodeURIComponent(queueId)}/stats`
  );
  return data.data;
}

export async function updateQueueStatus(
  queueId: string,
  status: QueueStatus
): Promise<QueueDto> {
  const { data } = await apiClient.patch<ApiSuccessResponse<QueueDto>>(
    `/queues/${encodeURIComponent(queueId)}/status`,
    { status }
  );
  return data.data;
}

export async function joinQueue(
  queueId: string,
  idempotencyKey: string
): Promise<QueueEntryDto> {
  const { data } = await apiClient.post<ApiSuccessResponse<QueueEntryDto>>(
    `/queues/${encodeURIComponent(queueId)}/entries`,
    { idempotencyKey }
  );
  return data.data;
}

export async function getQueueEntry(
  queueId: string,
  entryId: string
): Promise<QueueEntryDto> {
  const { data } = await apiClient.get<ApiSuccessResponse<QueueEntryDto>>(
    `/queues/${encodeURIComponent(queueId)}/entries/${encodeURIComponent(entryId)}`
  );
  return data.data;
}

export async function callNextPatient(queueId: string): Promise<QueueEntryDto> {
  const { data } = await apiClient.post<ApiSuccessResponse<QueueEntryDto>>(
    `/queues/${encodeURIComponent(queueId)}/next`
  );
  return data.data;
}

export async function markEntryServing(
  queueId: string,
  entryId: string
): Promise<QueueEntryDto> {
  const { data } = await apiClient.patch<ApiSuccessResponse<QueueEntryDto>>(
    `/queues/${encodeURIComponent(queueId)}/entries/${encodeURIComponent(entryId)}/serving`
  );
  return data.data;
}

export async function completeEntryService(
  queueId: string,
  entryId: string
): Promise<QueueEntryDto> {
  const { data } = await apiClient.patch<ApiSuccessResponse<QueueEntryDto>>(
    `/queues/${encodeURIComponent(queueId)}/entries/${encodeURIComponent(entryId)}/complete`
  );
  return data.data;
}

export async function markEntryNoShow(
  queueId: string,
  entryId: string
): Promise<QueueEntryDto> {
  const { data } = await apiClient.patch<ApiSuccessResponse<QueueEntryDto>>(
    `/queues/${encodeURIComponent(queueId)}/entries/${encodeURIComponent(entryId)}/no-show`
  );
  return data.data;
}

export async function cancelQueueEntry(
  queueId: string,
  entryId: string
): Promise<QueueEntryDto> {
  const { data } = await apiClient.patch<ApiSuccessResponse<QueueEntryDto>>(
    `/queues/${encodeURIComponent(queueId)}/entries/${encodeURIComponent(entryId)}/cancel`
  );
  return data.data;
}
