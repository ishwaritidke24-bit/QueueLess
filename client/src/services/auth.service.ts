import type {
  ApiSuccessResponse,
  AuthResponseDto,
  AuthSession,
  GuestPayload,
  GuestResponseDto,
  LoginPayload,
  RegisterPayload,
} from '../types/api';
import { apiClient } from './api';

export async function registerPatient(
  payload: RegisterPayload
): Promise<AuthSession> {
  const { data } = await apiClient.post<ApiSuccessResponse<AuthResponseDto>>(
    '/auth/register',
    payload
  );

  return {
    token: data.data.token,
    user: {
      id: data.data.user._id || data.data.user.id || '',
      name: data.data.user.name,
      email: data.data.user.email,
      role: data.data.user.role,
      isGuest: false,
    },
  };
}

export async function loginUser(payload: LoginPayload): Promise<AuthSession> {
  const { data } = await apiClient.post<ApiSuccessResponse<AuthResponseDto>>(
    '/auth/login',
    payload
  );

  return {
    token: data.data.token,
    user: {
      id: data.data.user._id || data.data.user.id || '',
      name: data.data.user.name,
      email: data.data.user.email,
      role: data.data.user.role,
      isGuest: false,
    },
  };
}

export async function createGuestSession(
  payload: GuestPayload
): Promise<AuthSession> {
  const { data } = await apiClient.post<ApiSuccessResponse<GuestResponseDto>>(
    '/auth/guest',
    payload
  );

  return {
    token: data.data.token,
    user: {
      id: data.data.guest.id,
      name: data.data.guest.displayName,
      role: data.data.guest.role,
      isGuest: true,
    },
  };
}
