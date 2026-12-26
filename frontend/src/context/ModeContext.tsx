import { createContext, useCallback, useContext, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { api, getApiMode, setApiMode } from "../lib/api";
import type { AppMode } from "../types/api";

interface ModeContextValue {
  mode: AppMode;
  isPlayground: boolean;
  modeVersion: number;
  resettingPlayground: boolean;
  resetError: string | null;
  setMode: (next: AppMode) => void;
  resetPlayground: () => Promise<void>;
  clearResetError: () => void;
}

const ModeContext = createContext<ModeContextValue | null>(null);

export function ModeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<AppMode>(() => getApiMode());
  const [modeVersion, setModeVersion] = useState(0);
  const [resettingPlayground, setResettingPlayground] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  const setMode = useCallback((next: AppMode) => {
    setApiMode(next);
    setModeState(next);
    setResetError(null);
    setModeVersion((v) => v + 1);
  }, []);

  const resetPlayground = useCallback(async () => {
    setResettingPlayground(true);
    setResetError(null);
    try {
      await api.resetPlayground();
      setModeVersion((v) => v + 1);
    } catch (err) {
      setResetError(err instanceof Error ? err.message : "Failed to reset Playground sample data");
    } finally {
      setResettingPlayground(false);
    }
  }, []);

  const clearResetError = useCallback(() => setResetError(null), []);

  const value = useMemo<ModeContextValue>(
    () => ({
      mode,
      isPlayground: mode === "playground",
      modeVersion,
      resettingPlayground,
      resetError,
      setMode,
      resetPlayground,
      clearResetError,
    }),
    [mode, modeVersion, resettingPlayground, resetError, setMode, resetPlayground, clearResetError]
  );

  return <ModeContext.Provider value={value}>{children}</ModeContext.Provider>;
}

export function useMode(): ModeContextValue {
  const ctx = useContext(ModeContext);
  if (!ctx) {
    throw new Error("useMode must be used inside ModeProvider");
  }
  return ctx;
}
