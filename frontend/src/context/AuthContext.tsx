import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { api, ApiError, getStoredToken, setStoredToken } from "../lib/api";
import { getCapabilities } from "../lib/permissions";
import type { RoleCapabilities } from "../lib/permissions";
import type { HealthResponse, UserResponse } from "../types/api";

const DEV_DEFAULT_PASSWORD = "voltbay-dev-pass";
const CACHED_USER_KEY = "voltbay_site_planner_cached_user";

function getCachedUser(): UserResponse | null {
  try {
    const raw = localStorage.getItem(CACHED_USER_KEY);
    return raw ? (JSON.parse(raw) as UserResponse) : null;
  } catch {
    return null;
  }
}

function setCachedUser(user: UserResponse | null): void {
  try {
    if (user) {
      localStorage.setItem(CACHED_USER_KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(CACHED_USER_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

interface AuthContextValue {
  user: UserResponse | null;
  health: HealthResponse | null;
  devUsers: UserResponse[];
  authMode: string;
  loading: boolean;
  switchingRole: boolean;
  error: string | null;
  capabilities: RoleCapabilities;
  loginWithCredentials: (email: string, password: string) => Promise<void>;
  switchDevUser: (email: string) => Promise<void>;
  logout: () => void;
  refreshAuth: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserResponse | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [devUsers, setDevUsers] = useState<UserResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [switchingRole, setSwitchingRole] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const authMode = health?.auth_mode ?? "jwt_dev";

  const bootstrap = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const h = await api.health();
      setHealth(h);

      if (h.auth_mode === "jwt_dev") {
        api
          .devUsers()
          .then(setDevUsers)
          .catch(() => setDevUsers([]));
      }

      const token = getStoredToken();
      if (token || h.auth_mode === "tailscale") {
        try {
          const me = await api.me();
          setUser(me);
          setCachedUser(me);
        } catch (err) {
          if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
            setStoredToken(null);
            setCachedUser(null);
            setUser(null);
          } else {
            // Network glitch while holding a valid token — fall back to cached user
            setUser(getCachedUser());
          }
        }
      } else {
        setUser(null);
      }
    } catch (err) {
      const cached = getStoredToken() ? getCachedUser() : null;
      if (cached) {
        // Offline-first PWA: preserve signed-in scout session when API is unreachable
        setUser(cached);
      } else {
        setError(
          err instanceof Error
            ? err.message
            : "Unable to connect to VoltBay Site Planner API"
        );
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  const loginWithCredentials = useCallback(async (email: string, password: string) => {
    const res = await api.login(email, password);
    setStoredToken(res.access_token);
    setCachedUser(res.user);
    setUser(res.user);
  }, []);

  const switchDevUser = useCallback(async (email: string) => {
    setSwitchingRole(true);
    try {
      const res = await api.login(email, DEV_DEFAULT_PASSWORD);
      setStoredToken(res.access_token);
      setCachedUser(res.user);
      setUser(res.user);
    } finally {
      setSwitchingRole(false);
    }
  }, []);

  const logout = useCallback(() => {
    setStoredToken(null);
    setCachedUser(null);
    setUser(null);
  }, []);

  const capabilities = useMemo(() => getCapabilities(user?.role), [user?.role]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      health,
      devUsers,
      authMode,
      loading,
      switchingRole,
      error,
      capabilities,
      loginWithCredentials,
      switchDevUser,
      logout,
      refreshAuth: bootstrap,
    }),
    [
      user,
      health,
      devUsers,
      authMode,
      loading,
      switchingRole,
      error,
      capabilities,
      loginWithCredentials,
      switchDevUser,
      logout,
      bootstrap,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
