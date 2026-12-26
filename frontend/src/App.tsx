import { Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { ModeProvider, useMode } from "./context/ModeContext";
import { ThemeProvider } from "./context/ThemeContext";
import { AppShell } from "./components/layout/AppShell";
import { LoginScreen } from "./components/layout/LoginScreen";
import { CandidateDetailPage } from "./pages/CandidateDetailPage";
import { CandidatesPage } from "./pages/CandidatesPage";
import { GraveyardPage } from "./pages/GraveyardPage";
import { HandoffPrintPage } from "./pages/HandoffPrintPage";
import { InvestorSummaryPage } from "./pages/InvestorSummaryPage";
import { MapViewPage } from "./pages/MapViewPage";
import { RingComparePage } from "./pages/RingComparePage";
import { ScoutPwaPage } from "./pages/scout/ScoutPwaPage";
import { SearchRingsPage } from "./pages/SearchRingsPage";

function AuthenticatedRouter() {
  const { user, loading } = useAuth();
  const { mode, modeVersion } = useMode();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas text-secondary">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-emerald-500 border-t-transparent" />
          <p className="font-mono text-xs text-muted">Connecting to VoltBay Site Planner API...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginScreen />;
  }

  const workspaceKey = `${mode}-${modeVersion}`;

  return (
    <Routes>
      <Route
        path="/candidates/:candidateId/handoff-print"
        element={<HandoffPrintPage key={workspaceKey} />}
      />
      <Route
        path="/*"
        element={
          <AppShell>
            <Routes key={workspaceKey}>
              <Route path="/" element={<MapViewPage />} />
              <Route path="/rings" element={<SearchRingsPage />} />
              <Route path="/rings/:ringId/compare" element={<RingComparePage />} />
              <Route path="/candidates" element={<CandidatesPage />} />
              <Route path="/candidates/:candidateId" element={<CandidateDetailPage />} />
              <Route path="/graveyard" element={<GraveyardPage />} />
              <Route path="/investor" element={<InvestorSummaryPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </AppShell>
        }
      />
    </Routes>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <ModeProvider>
        <AuthProvider>
          <Routes>
            <Route path="/scout/*" element={<ScoutPwaPage />} />
            <Route path="/*" element={<AuthenticatedRouter />} />
          </Routes>
        </AuthProvider>
      </ModeProvider>
    </ThemeProvider>
  );
}
