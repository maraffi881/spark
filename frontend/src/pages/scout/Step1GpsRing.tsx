import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Compass,
  Crosshair,
  Loader2,
  MapPin,
  RefreshCw,
} from "lucide-react";
import { haversineMeters } from "../../lib/domain";
import type { CachedSearchRing } from "./db";

export interface GpsLockState {
  lat: number | null;
  lng: number | null;
  accuracyM: number | null;
  capturedOfflineAt: string | null;
}

interface Step1GpsRingProps {
  gps: GpsLockState;
  rings: CachedSearchRing[];
  selectedRingId: string | null;
  siteName: string;
  addressDescription: string;
  overrideLowAccuracy: boolean;
  onGpsChange: (next: GpsLockState) => void;
  onSelectRing: (ringId: string, label: string) => void;
  onSiteNameChange: (val: string) => void;
  onAddressChange: (val: string) => void;
  onOverrideLowAccuracyChange: (val: boolean) => void;
}

export function Step1GpsRing({
  gps,
  rings,
  selectedRingId,
  siteName,
  addressDescription,
  overrideLowAccuracy,
  onGpsChange,
  onSelectRing,
  onSiteNameChange,
  onAddressChange,
  onOverrideLowAccuracyChange,
}: Step1GpsRingProps) {
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [showManual, setShowManual] = useState(false);
  const [manualLat, setManualLat] = useState(gps.lat?.toFixed(6) ?? "-1.221500");
  const [manualLng, setManualLng] = useState(gps.lng?.toFixed(6) ?? "36.899200");

  const sortedRings = useMemo(() => {
    const activeRings = rings.filter(
      (r) => r.status !== "CANCELLED" && r.status !== "FULFILLED"
    );
    const list = activeRings.length > 0 ? activeRings : rings;
    return list
      .map((ring) => {
        const distM =
          gps.lat !== null && gps.lng !== null
            ? Math.round(haversineMeters(gps.lat, gps.lng, ring.center_lat, ring.center_lng))
            : null;
        return { ...ring, distM };
      })
      .sort((a, b) => (a.distM ?? 999999) - (b.distM ?? 999999));
  }, [rings, gps.lat, gps.lng]);

  const handleLockGps = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGeoError("Device geolocation API is unavailable. Use manual coordinates below.");
      setShowManual(true);
      return;
    }

    setLocating(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextLat = Number(pos.coords.latitude.toFixed(6));
        const nextLng = Number(pos.coords.longitude.toFixed(6));
        const nextAcc = Number(pos.coords.accuracy.toFixed(1));
        const nowIso = new Date().toISOString();
        onGpsChange({
          lat: nextLat,
          lng: nextLng,
          accuracyM: nextAcc,
          capturedOfflineAt: nowIso,
        });
        setManualLat(nextLat.toFixed(6));
        setManualLng(nextLng.toFixed(6));
        if (nextAcc <= 50) {
          onOverrideLowAccuracyChange(false);
        }
        // Auto-select nearest ring if none picked yet
        if (!selectedRingId && rings.length > 0) {
          const nearest = [...rings].sort(
            (a, b) =>
              haversineMeters(nextLat, nextLng, a.center_lat, a.center_lng) -
              haversineMeters(nextLat, nextLng, b.center_lat, b.center_lng)
          )[0];
          if (nearest) {
            onSelectRing(nearest.id, `${nearest.ring_code} — ${nearest.name}`);
          }
        }
        setLocating(false);
      },
      (err) => {
        setGeoError(
          err.code === err.PERMISSION_DENIED
            ? "Location permission denied. Enable GPS in browser settings or enter coordinates manually."
            : `GPS lock failed (${err.message}). Move outdoors for clear sky view and retry.`
        );
        setLocating(false);
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 0,
      }
    );
  };

  const handleApplyManual = () => {
    const latNum = Number(manualLat);
    const lngNum = Number(manualLng);
    if (
      !Number.isFinite(latNum) ||
      !Number.isFinite(lngNum) ||
      latNum < -90 ||
      latNum > 90 ||
      lngNum < -180 ||
      lngNum > 180
    ) {
      setGeoError("Enter valid WGS84 coordinates (lat -90..90, lng -180..180).");
      return;
    }
    setGeoError(null);
    onGpsChange({
      lat: Number(latNum.toFixed(6)),
      lng: Number(lngNum.toFixed(6)),
      accuracyM: 12.0,
      capturedOfflineAt: new Date().toISOString(),
    });
    onOverrideLowAccuracyChange(false);
    setShowManual(false);
  };

  const accuracyM = gps.accuracyM;
  const isLocked = gps.lat !== null && gps.lng !== null;
  const isWeakAccuracy = accuracyM !== null && accuracyM > 50;
  const isStrongAccuracy = accuracyM !== null && accuracyM <= 20;

  return (
    <div className="space-y-4">
      {/* GPS Lock Card — High-contrast outdoor design */}
      <section className="rounded-xl border-2 border-edge-strong bg-surface p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              Step 1 · Live GPS Lock
            </p>
            <h2 className="mt-0.5 text-lg font-bold text-primary">Capture Plot Coordinates</h2>
            <p className="mt-0.5 text-xs text-secondary">
              Stand near the lot entrance with clear sky view. Target accuracy ≤ 50 m.
            </p>
          </div>
          <Compass className="h-6 w-6 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
        </div>

        <button
          type="button"
          onClick={handleLockGps}
          disabled={locating}
          className="mt-4 flex min-h-14 w-full items-center justify-center gap-2.5 rounded-xl bg-emerald-500 px-4 py-3 text-base font-extrabold text-slate-950 shadow-sm active:scale-[0.99] hover:bg-emerald-400 disabled:opacity-60"
        >
          {locating ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin" />
              Locking GPS Satellites...
            </>
          ) : isLocked ? (
            <>
              <RefreshCw className="h-5 w-5" />
              Re-lock High-Accuracy GPS
            </>
          ) : (
            <>
              <Crosshair className="h-5 w-5" />
              Lock Current GPS Position
            </>
          )}
        </button>

        {geoError && (
          <div
            role="alert"
            className="mt-3 rounded-lg border-2 border-rose-500 bg-rose-50 dark:bg-rose-950/80 px-3.5 py-2.5 text-xs font-medium text-rose-800 dark:text-rose-100"
          >
            {geoError}
          </div>
        )}

        {/* GPS Readout */}
        {isLocked && (
          <div
            className={`mt-3 rounded-lg border-2 p-3.5 ${
              isWeakAccuracy
                ? "border-rose-500 bg-rose-50 dark:bg-rose-950/60"
                : isStrongAccuracy
                  ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50"
                  : "border-amber-400 bg-amber-50 dark:bg-amber-950/50"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-primary">
                {isWeakAccuracy ? (
                  <AlertTriangle className="h-4 w-4 text-rose-700 dark:text-rose-400" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                )}
                {isWeakAccuracy
                  ? "Accuracy Too Low (>50 m)"
                  : isStrongAccuracy
                    ? "Strong GPS Lock"
                    : "Acceptable GPS Lock"}
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 font-mono text-xs font-extrabold ${
                  isWeakAccuracy
                    ? "bg-rose-500 text-white"
                    : isStrongAccuracy
                      ? "bg-emerald-400 text-slate-950"
                      : "bg-amber-400 text-slate-950"
                }`}
              >
                ±{accuracyM !== null ? `${accuracyM.toFixed(1)} m` : "—"}
              </span>
            </div>

            <div className="mt-2 grid grid-cols-2 gap-2 font-mono text-xs text-primary">
              <div className="rounded bg-surface-subtle px-2.5 py-1.5">
                <span className="block text-[10px] text-muted">LATITUDE</span>
                {gps.lat?.toFixed(6)}
              </div>
              <div className="rounded bg-surface-subtle px-2.5 py-1.5">
                <span className="block text-[10px] text-muted">LONGITUDE</span>
                {gps.lng?.toFixed(6)}
              </div>
            </div>

            {gps.capturedOfflineAt && (
              <p className="mt-2 font-mono text-[11px] text-secondary">
                Captured offline at: {new Date(gps.capturedOfflineAt).toLocaleString()}
              </p>
            )}

            {isWeakAccuracy && (
              <div className="mt-3 space-y-2 border-t border-rose-300 dark:border-rose-500/40 pt-2.5">
                <p className="text-xs font-semibold text-rose-800 dark:text-rose-100">
                  GPS accuracy is {accuracyM?.toFixed(0)} m (exceeds 50 m limit). Step away from
                  roofs or tall buildings and tap &ldquo;Re-lock High-Accuracy GPS&rdquo;.
                </p>
                <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-rose-300 dark:border-rose-400/50 bg-surface-subtle px-3 py-2 text-xs font-medium text-rose-800 dark:text-rose-100">
                  <input
                    type="checkbox"
                    checked={overrideLowAccuracy}
                    onChange={(e) => onOverrideLowAccuracyChange(e.target.checked)}
                    className="h-4 w-4 accent-rose-500"
                  />
                  Override &gt;50 m warning and continue anyway (flagged for manager review)
                </label>
              </div>
            )}
          </div>
        )}

        {/* Manual fallback for indoor / weak GPS hardware */}
        <div className="mt-3">
          <button
            type="button"
            onClick={() => setShowManual((v) => !v)}
            className="text-xs font-semibold text-secondary underline decoration-slate-600 underline-offset-4 hover:text-primary"
          >
            {showManual ? "Hide manual GPS entry" : "GPS blocked indoors? Enter coordinates manually"}
          </button>

          {showManual && (
            <div className="mt-2.5 space-y-2.5 rounded-lg border border-edge-strong bg-surface-input p-3">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="scout-manual-lat" className="block text-[11px] font-semibold text-secondary">
                    Latitude
                  </label>
                  <input
                    id="scout-manual-lat"
                    type="number"
                    step="0.000001"
                    value={manualLat}
                    onChange={(e) => setManualLat(e.target.value)}
                    className="mt-1 min-h-11 w-full rounded-lg border border-edge-strong bg-surface px-3 font-mono text-sm text-primary focus:border-emerald-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="scout-manual-lng" className="block text-[11px] font-semibold text-secondary">
                    Longitude
                  </label>
                  <input
                    id="scout-manual-lng"
                    type="number"
                    step="0.000001"
                    value={manualLng}
                    onChange={(e) => setManualLng(e.target.value)}
                    className="mt-1 min-h-11 w-full rounded-lg border border-edge-strong bg-surface px-3 font-mono text-sm text-primary focus:border-emerald-400 focus:outline-none"
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={handleApplyManual}
                className="min-h-11 w-full rounded-lg bg-surface-subtle px-3 text-xs font-bold text-emerald-800 dark:text-emerald-300 ring-1 ring-emerald-500/40 hover:bg-surface-hover"
              >
                Use These Coordinates
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Plot Label & Address */}
      <section className="space-y-3 rounded-xl border-2 border-edge-strong bg-surface p-4">
        <div>
          <label htmlFor="scout-site-name" className="block text-xs font-bold uppercase tracking-wide text-primary">
            Plot / Landmark Name *
          </label>
          <input
            id="scout-site-name"
            type="text"
            placeholder="e.g., Mwiki Stage Corner Vacant Plot"
            value={siteName}
            onChange={(e) => onSiteNameChange(e.target.value)}
            className="mt-1.5 min-h-12 w-full rounded-lg border-2 border-edge-strong bg-surface-input px-3.5 text-base font-medium text-primary placeholder:text-faint focus:border-emerald-400 focus:outline-none"
          />
        </div>
        <div>
          <label htmlFor="scout-address-desc" className="block text-xs font-bold uppercase tracking-wide text-primary">
            Street / Landmark Directions
          </label>
          <input
            id="scout-address-desc"
            type="text"
            placeholder="e.g., 80m east of Naivas opposite KPLC pole"
            value={addressDescription}
            onChange={(e) => onAddressChange(e.target.value)}
            className="mt-1.5 min-h-12 w-full rounded-lg border-2 border-edge-strong bg-surface-input px-3.5 text-sm text-primary placeholder:text-faint focus:border-emerald-400 focus:outline-none"
          />
        </div>
      </section>

      {/* Search Ring Picker (Offline-Cached) */}
      <section className="rounded-xl border-2 border-edge-strong bg-surface p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-primary">Assign Search Ring</h3>
            <p className="text-xs text-secondary">
              {rings.length > 0
                ? "Sorted nearest to your locked GPS pin (cached for offline use)."
                : "No rings cached yet — server will auto-match nearest ring on sync."}
            </p>
          </div>
          <MapPin className="h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
        </div>

        {sortedRings.length > 0 && (
          <div className="mt-3 space-y-2" role="radiogroup" aria-label="Search Ring selection">
            {sortedRings.map((ring) => {
              const selected = selectedRingId === ring.id;
              const insideRing = ring.distM !== null && ring.distM <= ring.radius_meters;
              return (
                <button
                  key={ring.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => onSelectRing(ring.id, `${ring.ring_code} — ${ring.name}`)}
                  className={`flex min-h-14 w-full items-center justify-between gap-3 rounded-xl border-2 px-3.5 py-2.5 text-left transition ${
                    selected
                      ? "border-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 text-primary"
                      : "border-edge-strong bg-surface-input text-primary hover:border-edge-strong"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-extrabold text-emerald-800 dark:text-emerald-300">
                        {ring.ring_code}
                      </span>
                      <span className="rounded bg-surface-subtle px-1.5 py-0.5 text-[10px] font-bold uppercase text-secondary">
                        {ring.status}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-sm font-bold text-primary">{ring.name}</p>
                    <p className="text-[11px] text-muted">
                      {ring.city_county} · Radius {ring.radius_meters} m
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    {ring.distM !== null && (
                      <span
                        className={`block font-mono text-xs font-bold ${
                          insideRing ? "text-emerald-800 dark:text-emerald-300" : "text-secondary"
                        }`}
                      >
                        {ring.distM >= 1000
                          ? `${(ring.distM / 1000).toFixed(1)} km`
                          : `${ring.distM} m`}
                      </span>
                    )}
                    {insideRing && (
                      <span className="mt-0.5 inline-block rounded bg-emerald-50 dark:bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:text-emerald-300">
                        IN RING
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
