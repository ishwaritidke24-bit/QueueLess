import type { AuthSession } from '../types/api';

const USER_SESSION_KEY = 'queueless_auth_session';
const GUEST_SESSION_KEY = 'queueless_guest_session';
const ACTIVE_ENTRY_KEY = 'queueless_active_entry';

export interface ActiveEntryRef {
  queueId: string;
  entryId: string;
}

export function saveAuthSession(session: AuthSession): void {
  if (session.user.isGuest) {
    sessionStorage.setItem(GUEST_SESSION_KEY, JSON.stringify(session));
    localStorage.removeItem(USER_SESSION_KEY);
    return;
  }
  localStorage.setItem(USER_SESSION_KEY, JSON.stringify(session));
  sessionStorage.removeItem(GUEST_SESSION_KEY);
}

export function loadAuthSession(): AuthSession | null {
  try {
    const guestRaw = sessionStorage.getItem(GUEST_SESSION_KEY);
    if (guestRaw) {
      return JSON.parse(guestRaw) as AuthSession;
    }
    const userRaw = localStorage.getItem(USER_SESSION_KEY);
    if (userRaw) {
      return JSON.parse(userRaw) as AuthSession;
    }
    return null;
  } catch {
    return null;
  }
}

export function clearAuthSession(): void {
  localStorage.removeItem(USER_SESSION_KEY);
  sessionStorage.removeItem(GUEST_SESSION_KEY);
  sessionStorage.removeItem(ACTIVE_ENTRY_KEY);
}

export function saveActiveEntryRef(ref: ActiveEntryRef | null): void {
  if (!ref) {
    sessionStorage.removeItem(ACTIVE_ENTRY_KEY);
    return;
  }
  sessionStorage.setItem(ACTIVE_ENTRY_KEY, JSON.stringify(ref));
}

export function loadActiveEntryRef(): ActiveEntryRef | null {
  try {
    const raw = sessionStorage.getItem(ACTIVE_ENTRY_KEY);
    return raw ? (JSON.parse(raw) as ActiveEntryRef) : null;
  } catch {
    return null;
  }
}
