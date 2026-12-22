import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { setUnauthorizedHandler } from '../services/api';
import {
  createGuestSession,
  loginUser,
  registerPatient,
} from '../services/auth.service';
import type {
  AuthSession,
  AuthUser,
  GuestPayload,
  LoginPayload,
  RegisterPayload,
} from '../types/api';
import {
  clearAuthSession,
  loadAuthSession,
  saveAuthSession,
} from '../utils/storage';

interface AuthContextValue {
  user: AuthUser | null;
  token: string | null;
  isAuthenticated: boolean;
  login: (payload: LoginPayload) => Promise<AuthSession>;
  register: (payload: RegisterPayload) => Promise<AuthSession>;
  startGuest: (payload: GuestPayload) => Promise<AuthSession>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(() =>
    loadAuthSession()
  );

  const logout = useCallback(() => {
    clearAuthSession();
    setSession(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(logout);
    return () => setUnauthorizedHandler(null);
  }, [logout]);

  const applySession = useCallback((nextSession: AuthSession) => {
    saveAuthSession(nextSession);
    setSession(nextSession);
    return nextSession;
  }, []);

  const login = useCallback(
    async (payload: LoginPayload) => {
      const next = await loginUser(payload);
      return applySession(next);
    },
    [applySession]
  );

  const register = useCallback(
    async (payload: RegisterPayload) => {
      const next = await registerPatient(payload);
      return applySession(next);
    },
    [applySession]
  );

  const startGuest = useCallback(
    async (payload: GuestPayload) => {
      const next = await createGuestSession(payload);
      return applySession(next);
    },
    [applySession]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user: session?.user ?? null,
      token: session?.token ?? null,
      isAuthenticated: Boolean(session?.token && session?.user),
      login,
      register,
      startGuest,
      logout,
    }),
    [session, login, register, startGuest, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
