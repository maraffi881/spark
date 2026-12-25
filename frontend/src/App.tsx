import { Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { AppShell } from "./components/layout/AppShell";
import { LoginScreen } from "./components/layout/LoginScreen";
import { CandidateDetailPage } from "./pages/CandidateDetailPage";
import { CandidatesPage } from "./pages/CandidatesPage";
import { GraveyardPage } from "./pages/GraveyardPage";
import { HandoffPrintPage } from "./pages/HandoffPrintPage";
import { InvestorSummaryPage } from "./pages/InvestorSummaryPage";
import { MapViewPage } from "./pages/MapViewPage";
import { RingComparePage } from "./pages/RingComparePage";
import { ScoutPlaceholderPage } from "./pages/ScoutPlaceholderPage";
import { SearchRingsPage } from "./pages/SearchRingsPage";

function AuthenticatedRouter() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#090d16] text-slate-300">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-emerald-500 border-t-transparent" />
          <p className="font-mono text-xs text-slate-400">Connecting to SPARK Site Planner API...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginScreen />;
  }

  return (
    <Routes>
      <Route path="/candidates/:candidateId/handoff-print" element={<HandoffPrintPage />} />
      <Route
        path="/*"
        element={
          <AppShell>
            <Routes>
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
    <AuthProvider>
      <Routes>
        <Route path="/scout" element={<ScoutPlaceholderPage />} />
        <Route path="/*" element={<AuthenticatedRouter />} />
      </Routes>
    </AuthProvider>
  );
}
