import type {
  AdminClinicDto,
  ApiSuccessResponse,
  ClinicDiscoveryDto,
  CreateClinicPayload,
  UpdateClinicPayload,
} from '../types/api';
import { apiClient } from './api';

export async function discoverClinicByCode(
  clinicCode: string
): Promise<ClinicDiscoveryDto> {
  const { data } = await apiClient.get<ApiSuccessResponse<ClinicDiscoveryDto>>(
    `/clinics/code/${encodeURIComponent(clinicCode.trim().toUpperCase())}`
  );
  return data.data;
}

export async function listClinics(): Promise<AdminClinicDto[]> {
  const { data } = await apiClient.get<ApiSuccessResponse<AdminClinicDto[]>>(
    '/clinics'
  );
  return data.data;
}

export async function createClinic(
  payload: CreateClinicPayload
): Promise<AdminClinicDto> {
  const { data } = await apiClient.post<ApiSuccessResponse<AdminClinicDto>>(
    '/clinics',
    payload
  );
  return data.data;
}

export async function updateClinic(
  clinicId: string,
  payload: UpdateClinicPayload
): Promise<AdminClinicDto> {
  const { data } = await apiClient.patch<ApiSuccessResponse<AdminClinicDto>>(
    `/clinics/${encodeURIComponent(clinicId)}`,
    payload
  );
  return data.data;
}

export async function updateClinicStatus(
  clinicId: string,
  isActive: boolean
): Promise<AdminClinicDto> {
  const { data } = await apiClient.patch<ApiSuccessResponse<AdminClinicDto>>(
    `/clinics/${encodeURIComponent(clinicId)}/status`,
    { isActive }
  );
  return data.data;
}

export async function assignClinicStaff(
  clinicId: string,
  email: string
): Promise<AdminClinicDto> {
  const { data } = await apiClient.post<ApiSuccessResponse<AdminClinicDto>>(
    `/clinics/${encodeURIComponent(clinicId)}/staff`,
    { email }
  );
  return data.data;
}

export async function removeClinicStaff(
  clinicId: string,
  staffId: string
): Promise<AdminClinicDto> {
  const { data } = await apiClient.delete<ApiSuccessResponse<AdminClinicDto>>(
    `/clinics/${encodeURIComponent(clinicId)}/staff/${encodeURIComponent(staffId)}`
  );
  return data.data;
}
