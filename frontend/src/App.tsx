import { useEffect, useState } from "react";
import { Link, Route, Routes } from "react-router-dom";

interface HealthPayload {
  status: string;
  app: string;
  version: string;
  auth_mode: string;
  database: string;
  postgis_version: string | null;
  storage: {
    backend: string;
    status: string;
  };
}

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000";

function HealthShell() {
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`${API_BASE}/api/health`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.detail?.status ?? `HTTP ${res.status}`);
        }
        setHealth(data);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Unable to reach backend API");
      })
      .finally(() => setLoading(false));
  }, []);

  return (
    <main className="mx-auto max-w-3xl px-6 py-12">
      <div className="mb-8 flex items-center justify-between border-b border-slate-800 pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-emerald-400">
            SPARK Infrastructure
          </p>
          <h1 className="mt-1 text-2xl font-bold text-white">Site Planner — Phase 1 Shell</h1>
        </div>
        <span className="rounded-full bg-slate-800 px-3 py-1 text-xs font-medium text-slate-300">
          Nairobi Beachhead
        </span>
      </div>

      <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-6">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-400">
          Backend & PostGIS Health
        </h2>

        {loading && <p className="mt-4 text-sm text-slate-400">Checking {API_BASE}/api/health...</p>}

        {error && (
          <div className="mt-4 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-200">
            Backend not reachable at <code>{API_BASE}</code>: {error}
          </div>
        )}

        {health && (
          <dl className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-lg bg-slate-950/70 p-3">
              <dt className="text-xs text-slate-400">Overall Status</dt>
              <dd className="mt-1 font-mono text-sm font-semibold text-emerald-400">
                {health.status}
              </dd>
            </div>
            <div className="rounded-lg bg-slate-950/70 p-3">
              <dt className="text-xs text-slate-400">Auth Mode</dt>
              <dd className="mt-1 font-mono text-sm text-slate-100">{health.auth_mode}</dd>
            </div>
            <div className="rounded-lg bg-slate-950/70 p-3">
              <dt className="text-xs text-slate-400">Database / PostGIS</dt>
              <dd className="mt-1 font-mono text-xs text-slate-100">
                {health.database} — {health.postgis_version ?? "unknown"}
              </dd>
            </div>
            <div className="rounded-lg bg-slate-950/70 p-3">
              <dt className="text-xs text-slate-400">Storage Backend</dt>
              <dd className="mt-1 font-mono text-sm text-slate-100">
                {health.storage.backend} ({health.storage.status})
              </dd>
            </div>
          </dl>
        )}

        <div className="mt-6 flex items-center gap-4 text-xs text-slate-400">
          <span>Phase 3 adds MapLibre GIS & Candidate Workspace.</span>
          <Link to="/scout" className="text-emerald-400 hover:underline">
            Scout PWA Placeholder →
          </Link>
        </div>
      </section>
    </main>
  );
}

function ScoutPlaceholder() {
  return (
    <main className="mx-auto max-w-md px-6 py-12">
      <h1 className="text-xl font-bold text-white">SPARK Mobile Scout PWA</h1>
      <p className="mt-2 text-sm text-slate-400">
        Offline-first field intake (GPS lock, 5 guided photos, voice note) will be implemented in
        Phase 5.
      </p>
      <Link to="/" className="mt-6 inline-block text-sm text-emerald-400 hover:underline">
        ← Back to Health Shell
      </Link>
    </main>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<HealthShell />} />
      <Route path="/scout" element={<ScoutPlaceholder />} />
    </Routes>
  );
}
