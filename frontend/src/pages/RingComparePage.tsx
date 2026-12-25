import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { api } from "../lib/api";
import type { SearchRingResponse } from "../types/api";
import { RingStatusBadge } from "../components/common/Badges";
import { ErrorBanner, LoadingBlock } from "../components/common/EmptyErrorState";
import { RingComparator } from "../components/workspace/RingComparator";

export function RingComparePage() {
  const { ringId } = useParams<{ ringId: string }>();
  const navigate = useNavigate();
  const [rings, setRings] = useState<SearchRingResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .listSearchRings()
      .then(setRings)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load search rings"))
      .finally(() => setLoading(false));
  }, []);

  const currentRing = rings.find((r) => r.id === ringId) ?? rings[0];

  return (
    <div className="mx-auto max-w-7xl space-y-5 px-4 py-6 lg:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div>
          <Link
            to="/rings"
            className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Search Rings
          </Link>
          <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-bold text-white">Candidate Decision Comparator</h1>
            {currentRing && <RingStatusBadge status={currentRing.status} />}
          </div>
        </div>

        {rings.length > 0 && currentRing && (
          <div className="flex items-center gap-2">
            <label htmlFor="compare-ring-select" className="text-xs text-slate-400">
              Search Ring:
            </label>
            <select
              id="compare-ring-select"
              value={currentRing.id}
              onChange={(e) => navigate(`/rings/${e.target.value}/compare`)}
              className="rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-white focus:border-emerald-500 focus:outline-none"
            >
              {rings.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.ring_code} — {r.name} ({r.candidate_count} lots)
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {error && <ErrorBanner message={error} />}
      {loading ? (
        <LoadingBlock rows={4} />
      ) : currentRing ? (
        <RingComparator
          ringId={currentRing.id}
          ringCode={currentRing.ring_code}
          ringName={currentRing.name}
        />
      ) : (
        <ErrorBanner message="No Search Rings available." />
      )}
    </div>
  );
}
