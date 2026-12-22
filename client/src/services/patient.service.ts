import type {
  ApiSuccessResponse,
  PatientHistoryResponseDto,
} from '../types/api';
import { apiClient } from './api';

export async function getMyQueueHistory(
  page = 1,
  limit = 10
): Promise<PatientHistoryResponseDto> {
  const { data } = await apiClient.get<
    ApiSuccessResponse<PatientHistoryResponseDto>
  >('/patients/me/queue-history', { params: { page, limit } });
  return data.data;
}
