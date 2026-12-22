export type UserRole = 'patient' | 'staff' | 'admin' | 'guest';

export type QueueStatus = 'active' | 'paused' | 'closed';

export type EntryStatus =
  | 'waiting'
  | 'called'
  | 'serving'
  | 'completed'
  | 'cancelled'
  | 'no_show';

export interface AuthUser {
  id: string;
  name: string;
  email?: string;
  role: UserRole;
  isGuest: boolean;
}

export interface AuthSession {
  token: string;
  user: AuthUser;
}

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
}

export interface ValidationDetail {
  field: string;
  message: string;
}

export interface ApiErrorResponse {
  success: false;
  message: string;
  details?: ValidationDetail[];
}

export interface RegisterPayload {
  name: string;
  email: string;
  password: string;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface GuestPayload {
  displayName: string;
}

export interface RawUserDto {
  _id?: string;
  id?: string;
  name: string;
  email: string;
  role: 'patient' | 'staff' | 'admin';
}

export interface RawGuestDto {
  id: string;
  displayName: string;
  role: 'guest';
  isGuest: true;
}

export interface AuthResponseDto {
  token: string;
  user: RawUserDto;
}

export interface GuestResponseDto {
  token: string;
  guest: RawGuestDto;
}

export interface QueueConfig {
  maxCapacity: number;
  allowGuestJoin: boolean;
  tokenPrefix: string;
}

export interface QueueDto {
  _id: string;
  clinic: string;
  queueDate: string;
  status: QueueStatus;
  averageServiceDuration: number;
  config: QueueConfig;
  createdAt: string;
  updatedAt: string;
}

export interface QueueEntryDto {
  id: string;
  tokenNumber: number;
  displayName: string;
  status: EntryStatus;
  createdAt: string;
  patientsAhead: number | null;
  estimatedWaitMinutes: number | null;
  estimateSource: 'recent-completed-services' | 'configured-average' | null;
  isEstimate: boolean;
  guaranteed: boolean;
}

export interface QueueSnapshotDto {
  queue: QueueDto;
  entries: QueueEntryDto[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
  estimate: {
    source: 'recent-completed-services' | 'configured-average';
    guaranteed: boolean;
  };
}

export interface CreateQueuePayload {
  queueDate?: string;
  averageServiceDuration?: number;
  config?: {
    maxCapacity?: number;
    allowGuestJoin?: boolean;
    tokenPrefix?: string;
  };
}

export interface QueueSocketEventPayload {
  queueId: string;
  entryId: string | null;
  tokenNumber: number | null;
  displayName: string | null;
  status: EntryStatus | QueueStatus;
  estimatedWaitMinutes: number | null;
  isEstimate: boolean;
  guaranteed: boolean;
  event: string;
  timestamp: string;
}

export interface ClinicDiscoveryDto {
  clinic: {
    id: string;
    name: string;
    address: string;
    clinicCode: string;
    isActive: boolean;
  };
  activeQueue: {
    id: string;
    queueDate: string;
    status: 'active' | 'paused';
    averageServiceDuration: number;
    allowGuestJoin: boolean;
    tokenPrefix: string;
  } | null;
}

export interface PatientHistoryEntryDto {
  id: string;
  tokenNumber: number;
  status: EntryStatus;
  createdAt: string;
  updatedAt: string;
  queueId: string | null;
  queueDate: string | null;
  queueStatus: QueueStatus | null;
  clinicName: string;
  clinicCode: string | null;
}

export interface PatientHistoryResponseDto {
  entries: PatientHistoryEntryDto[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
}

export interface QueueStatsDto {
  queueId: string;
  status: QueueStatus;
  counts: {
    waiting: number;
    called: number;
    serving: number;
    completed: number;
    cancelled: number;
    no_show: number;
    total: number;
  };
  currentlyServing: QueueEntryDto | null;
  currentlyCalled: QueueEntryDto | null;
  nextWaiting: QueueEntryDto | null;
}

export interface ClinicStaffMemberDto {
  id: string;
  name?: string;
  email?: string;
  role?: 'staff';
}

export interface AdminClinicDto {
  id: string;
  name: string;
  address: string;
  clinicCode: string;
  isActive: boolean;
  staff: ClinicStaffMemberDto[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateClinicPayload {
  name: string;
  address: string;
  clinicCode: string;
}

export interface UpdateClinicPayload {
  name?: string;
  address?: string;
  clinicCode?: string;
  isActive?: boolean;
}
