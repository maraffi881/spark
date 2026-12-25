import { Link } from "react-router-dom";
import { ArrowLeft, Camera, MapPin, Mic, WifiOff } from "lucide-react";

export function ScoutPlaceholderPage() {
  return (
    <main className="mx-auto max-w-md px-6 py-12 text-slate-100">
      <div className="rounded-lg border border-slate-800 bg-slate-900/80 p-6">
        <p className="text-[11px] font-semibold uppercase tracking-widest text-emerald-400">
          Phase 5 — Offline Field Intake
        </p>
        <h1 className="mt-1 text-xl font-bold text-white">SPARK Mobile Scout PWA</h1>
        <p className="mt-2 text-xs text-slate-400">
          Guided offline-first field intake (installable Android/iOS PWA backed by IndexedDB and
          idempotent sync) is scheduled for Phase 5.
        </p>

        <ul className="mt-4 space-y-2 text-xs text-slate-300">
          <li className="flex items-center gap-2">
            <MapPin className="h-3.5 w-3.5 text-emerald-400" />
            Live high-accuracy GPS lock + nearby Search Ring match
          </li>
          <li className="flex items-center gap-2">
            <Camera className="h-3.5 w-3.5 text-emerald-400" />5 labeled photo slots with client-side
            compression
          </li>
          <li className="flex items-center gap-2">
            <Mic className="h-3.5 w-3.5 text-emerald-400" />
            1-tap English/Swahili voice memo + Gemini extraction
          </li>
          <li className="flex items-center gap-2">
            <WifiOff className="h-3.5 w-3.5 text-emerald-400" />
            IndexedDB offline queue with automatic sync
          </li>
        </ul>

        <Link
          to="/"
          className="mt-6 inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Desktop GIS Console
        </Link>
      </div>
    </main>
  );
}
