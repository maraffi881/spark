import { useCallback, useEffect, useState } from "react";
import { api, getAppMode, setAppMode } from "./api";
import { AppShell, type AppTab } from "./components/AppShell";
import { SettingsModal } from "./components/SettingsModal";
import { AttendantDeskPage } from "./pages/AttendantDeskPage";
import { DailyLogsPage } from "./pages/DailyLogsPage";
import { DashboardPage } from "./pages/DashboardPage";
import type { AppMode, StationSettings } from "./types";

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>(() => {
    const hash = window.location.hash.replace("#", "");
    if (hash === "logs" || hash === "dashboard" || hash === "desk") return hash;
    return "desk";
  });
  const [mode, setMode] = useState<AppMode>(getAppMode);
  const [modeVersion, setModeVersion] = useState(0);
  const [resettingPlayground, setResettingPlayground] = useState(false);
  const [station, setStation] = useState<StationSettings | null>(null);
  const [actor, setActor] = useState("attendant@local");
  const [activeCount, setActiveCount] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    window.location.hash = activeTab;
  }, [activeTab]);

  useEffect(() => {
    let alive = true;
    Promise.all([api.getSettings(), api.getMe()])
      .then(([s, me]) => {
        if (!alive) return;
        setStation(s);
        setActor(me.actor);
      })
      .catch(() => {
        // Handled per-page with retry states
      });
    return () => {
      alive = false;
    };
  }, [mode, modeVersion]);

  const handleModeChange = useCallback(
    (next: AppMode) => {
      if (next === mode) return;
      setAppMode(next);
      setMode(next);
      setActiveCount(0);
      setModeVersion((v) => v + 1);
      setRefreshKey((k) => k + 1);
    },
    [mode]
  );

  const handleResetPlayground = useCallback(async () => {
    setResettingPlayground(true);
    try {
      await api.resetPlayground();
      setModeVersion((v) => v + 1);
      setRefreshKey((k) => k + 1);
    } finally {
      setResettingPlayground(false);
    }
  }, []);

  const handleDataChanged = useCallback((count: number) => {
    setActiveCount(count);
    setRefreshKey((k) => k + 1);
  }, []);

  const scopeKey = `${mode}-${modeVersion}`;

  return (
    <AppShell
      activeTab={activeTab}
      onTabChange={setActiveTab}
      mode={mode}
      onModeChange={handleModeChange}
      onResetPlayground={() => void handleResetPlayground()}
      resettingPlayground={resettingPlayground}
      station={station}
      activeCount={activeCount}
      actor={actor}
      onOpenSettings={() => setSettingsOpen(true)}
    >
      {activeTab === "desk" && (
        <AttendantDeskPage
          key={scopeKey}
          mode={mode}
          station={station}
          onDataChanged={handleDataChanged}
          onEnterPlayground={() => handleModeChange("playground")}
        />
      )}
      {activeTab === "logs" && <DailyLogsPage key={scopeKey} station={station} />}
      {activeTab === "dashboard" && (
        <DashboardPage
          key={scopeKey}
          mode={mode}
          refreshKey={refreshKey}
          onEnterPlayground={() => handleModeChange("playground")}
        />
      )}

      <SettingsModal
        open={settingsOpen}
        mode={mode}
        station={station}
        resettingPlayground={resettingPlayground}
        onEnterPlayground={() => {
          handleModeChange("playground");
          setSettingsOpen(false);
        }}
        onResetPlayground={async () => {
          await handleResetPlayground();
        }}
        onClose={() => setSettingsOpen(false)}
        onSaved={(next) => {
          setStation(next);
          setRefreshKey((k) => k + 1);
        }}
      />
    </AppShell>
  );
}
