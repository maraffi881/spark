import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { AppShell, type AppTab } from "./components/AppShell";
import { SettingsModal } from "./components/SettingsModal";
import { AttendantDeskPage } from "./pages/AttendantDeskPage";
import { DailyLogsPage } from "./pages/DailyLogsPage";
import { DashboardPage } from "./pages/DashboardPage";
import type { StationSettings } from "./types";

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>(() => {
    const hash = window.location.hash.replace("#", "");
    if (hash === "logs" || hash === "dashboard" || hash === "desk") return hash;
    return "desk";
  });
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
  }, []);

  const handleDataChanged = useCallback((count: number) => {
    setActiveCount(count);
    setRefreshKey((k) => k + 1);
  }, []);

  return (
    <AppShell
      activeTab={activeTab}
      onTabChange={setActiveTab}
      station={station}
      activeCount={activeCount}
      actor={actor}
      onOpenSettings={() => setSettingsOpen(true)}
    >
      {activeTab === "desk" && (
        <AttendantDeskPage station={station} onDataChanged={handleDataChanged} />
      )}
      {activeTab === "logs" && <DailyLogsPage station={station} />}
      {activeTab === "dashboard" && <DashboardPage refreshKey={refreshKey} />}

      <SettingsModal
        open={settingsOpen}
        station={station}
        onClose={() => setSettingsOpen(false)}
        onSaved={(next) => {
          setStation(next);
          setRefreshKey((k) => k + 1);
        }}
      />
    </AppShell>
  );
}
