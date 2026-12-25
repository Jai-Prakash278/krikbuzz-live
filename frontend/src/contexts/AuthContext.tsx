import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { normalizeApiError } from '../lib/apiError';
import {
  fetchCurrentUser,
  loginRequest,
  signupRequest,
} from '../services/authService';
import type { LoginPayload, SafeUser, SignupPayload } from '../types/auth';

const TOKEN_STORAGE_KEY = 'krikbuzz_live_token';

/**
 * NOTE: JWT is persisted in localStorage to survive browser reloads without a backend
 * cookie/refresh-token endpoint. Because localStorage is readable by same-origin JS,
 * all user-generated and AI-generated content MUST be rendered strictly as plain text
 * (never dangerouslySetInnerHTML).
 */
function readStoredToken(): string | null {
  try {
    const val = window.localStorage.getItem(TOKEN_STORAGE_KEY);
    return val && val.trim().length > 0 ? val : null;
  } catch {
    return null;
  }
}

function writeStoredToken(token: string | null): void {
  try {
    if (token) {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors (private browsing / restricted storage)
  }
}

export interface AuthContextValue {
  user: SafeUser | null;
  token: string | null;
  isAuthenticated: boolean;
  isAdmin: boolean;
  isInitializing: boolean;
  sessionNotice: string | null;
  clearSessionNotice: () => void;
  login: (payload: LoginPayload) => Promise<SafeUser>;
  signup: (payload: SignupPayload) => Promise<SafeUser>;
  logout: () => void;
  handleUnauthorized: (notice?: string) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

interface AuthProviderProps {
  children: ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [token, setToken] = useState<string | null>(() => readStoredToken());
  const [user, setUser] = useState<SafeUser | null>(null);
  const [isInitializing, setIsInitializing] = useState<boolean>(() => readStoredToken() !== null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const logout = useCallback(() => {
    writeStoredToken(null);
    setToken(null);
    setUser(null);
    setSessionNotice(null);
  }, []);

  const handleUnauthorized = useCallback((notice?: string) => {
    writeStoredToken(null);
    setToken(null);
    setUser(null);
    setSessionNotice(notice ?? 'Your session expired. Please sign in again.');
  }, []);

  const clearSessionNotice = useCallback(() => {
    setSessionNotice(null);
  }, []);

  useEffect(() => {
    let active = true;
    const stored = readStoredToken();
    if (!stored) {
      setIsInitializing(false);
      return;
    }

    fetchCurrentUser(stored)
      .then((me) => {
        if (!active) return;
        setToken(stored);
        setUser(me);
        setSessionNotice(null);
      })
      .catch((error: unknown) => {
        if (!active) return;
        const normalized = normalizeApiError(error);
        if (normalized.isUnauthorized) {
          writeStoredToken(null);
          setToken(null);
          setUser(null);
          setSessionNotice('Your previous session expired. Please sign in again.');
        }
      })
      .finally(() => {
        if (active) {
          setIsInitializing(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (payload: LoginPayload): Promise<SafeUser> => {
    const auth = await loginRequest(payload);
    writeStoredToken(auth.token);
    setToken(auth.token);
    setUser(auth.user);
    setSessionNotice(null);
    return auth.user;
  }, []);

  const signup = useCallback(async (payload: SignupPayload): Promise<SafeUser> => {
    const auth = await signupRequest(payload);
    writeStoredToken(auth.token);
    setToken(auth.token);
    setUser(auth.user);
    setSessionNotice(null);
    return auth.user;
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      token,
      isAuthenticated: Boolean(user && token),
      isAdmin: user?.role === 'ADMIN',
      isInitializing,
      sessionNotice,
      clearSessionNotice,
      login,
      signup,
      logout,
      handleUnauthorized,
    }),
    [
      user,
      token,
      isInitializing,
      sessionNotice,
      clearSessionNotice,
      login,
      signup,
      logout,
      handleUnauthorized,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider');
  }
  return ctx;
}
