import axios, { AxiosError } from 'axios';
import type { ApiErrorResponse, ValidationDetail } from '../types/api';
import { loadAuthSession } from '../utils/storage';

export class ApiClientError extends Error {
  status: number;
  details?: ValidationDetail[];

  constructor(message: string, status: number, details?: ValidationDetail[]) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.details = details;
  }
}

const baseURL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

let onUnauthorizedCallback: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorizedCallback = handler;
}

export const apiClient = axios.create({
  baseURL,
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use((config) => {
  const session = loadAuthSession();
  if (session?.token) {
    config.headers.Authorization = `Bearer ${session.token}`;
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error: AxiosError<ApiErrorResponse>) => {
    const status = error.response?.status ?? 0;
    const data = error.response?.data;
    const message =
      data?.message ||
      (status === 0
        ? 'Unable to reach the server. Please check your connection.'
        : 'An unexpected error occurred.');

    if (status === 401 && onUnauthorizedCallback) {
      const requestUrl = error.config?.url || '';
      const isAuthAttempt =
        requestUrl.includes('/auth/login') ||
        requestUrl.includes('/auth/register') ||
        requestUrl.includes('/auth/guest');

      if (!isAuthAttempt) {
        onUnauthorizedCallback();
      }
    }

    return Promise.reject(new ApiClientError(message, status, data?.details));
  }
);
