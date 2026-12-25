import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { api, getStoredToken, setStoredToken } from "../lib/api";
import { getCapabilities } from "../lib/permissions";
import type { RoleCapabilities } from "../lib/permissions";
import type { HealthResponse, UserResponse } from "../types/api";

const DEV_DEFAULT_PASSWORD = "spark-dev-pass";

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
        } catch {
          setStoredToken(null);
          setUser(null);
        }
      } else {
        setUser(null);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to connect to SPARK Site Planner API"
      );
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
    setUser(res.user);
  }, []);

  const switchDevUser = useCallback(async (email: string) => {
    setSwitchingRole(true);
    try {
      const res = await api.login(email, DEV_DEFAULT_PASSWORD);
      setStoredToken(res.access_token);
      setUser(res.user);
    } finally {
      setSwitchingRole(false);
    }
  }, []);

  const logout = useCallback(() => {
    setStoredToken(null);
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
