import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, CheckCircle2, CircleDot, Crosshair, MapPin, Users, X } from "lucide-react";
import { api } from "../../lib/api";
import { formatDistance, formatShortDate, haversineMeters } from "../../lib/domain";
import type {
  DemandLeadResponse,
  DemandSourceType,
  MapGeoJsonResponse,
  SearchRingResponse,
  SiteCandidateResponse,
} from "../../types/api";
import { ErrorBanner } from "../common/EmptyErrorState";

const DEMAND_SOURCE_OPTIONS: { value: DemandSourceType; label: string }[] = [
  { value: "SCOUT_STAGE_COUNT", label: "Scout Stage Count (Boda/Tuk-Tuk)" },
  { value: "RIDER_ASSOCIATION", label: "Rider Association (BAK / SACCO)" },
  { value: "TRIP_ANCHOR", label: "Trip Anchor (Market / Hub / Hospital)" },
  { value: "SHADOW_PETROL_SWAP", label: "Shadow Petrol / Competitor Swap" },
  { value: "HOST_SITE_OFFER", label: "Host-Site Partner Offer" },
  { value: "FINANCIER_HEATMAP", label: "EV Financier / Telematics Heatmap" },
  { value: "LIVE_STATION_SPILLOVER", label: "Live Station Spillover" },
];

interface MapCreateDrawerProps {
  mode: "drop_pin" | "create_ring" | "create_lead";
  pickedCoords: { lat: number; lng: number } | null;
  geojson: MapGeoJsonResponse | null;
  rings: SearchRingResponse[];
  radiusMeters: number;
  bufferMeters: number;
  onRadiusChange: (val: number) => void;
  onBufferChange: (val: number) => void;
  onSwitchMode?: (nextMode: "drop_pin" | "create_ring" | "create_lead") => void;
  onClose: () => void;
  onCreated: (result: {
    kind: "candidate" | "ring" | "lead";
    candidate?: SiteCandidateResponse;
    ring?: SearchRingResponse;
    lead?: DemandLeadResponse;
  }) => void;
}

export function MapCreateDrawer({
  mode,
  pickedCoords,
  geojson,
  rings,
  radiusMeters,
  bufferMeters,
  onRadiusChange,
  onBufferChange,
  onSwitchMode,
  onClose,
  onCreated,
}: MapCreateDrawerProps) {
  const navigate = useNavigate();

  // Candidate fields
  const [searchRingId, setSearchRingId] = useState(rings[0]?.id ?? "");
  const [candCode, setCandCode] = useState("");
  const [candName, setCandName] = useState("");
  const [addressDesc, setAddressDesc] = useState("");
  const [usableArea, setUsableArea] = useState("");
  const [askingRent, setAskingRent] = useState("");

  // Ring fields
  const [ringCode, setRingCode] = useState("");
  const [ringName, setRingName] = useState("");
  const [cityCounty, setCityCounty] = useState("Nairobi");
  const [priorityRank, setPriorityRank] = useState(2);
  const [rentCap, setRentCap] = useState("110000");

  // Demand Lead fields
  const [leadTitle, setLeadTitle] = useState("");
  const [leadCity, setLeadCity] = useState("Nairobi");
  const [leadSource, setLeadSource] = useState<DemandSourceType>("SCOUT_STAGE_COUNT");
  const [bike0800, setBike0800] = useState("");
  const [bike1300, setBike1300] = useState("");
  const [bike1800, setBike1800] = useState("");
  const [estDailyRiders, setEstDailyRiders] = useState("");
  const [leadNotes, setLeadNotes] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdNotice, setCreatedNotice] = useState<{
    title: string;
    detail: string;
    link?: string;
    warnings?: string[];
  } | null>(null);

  useEffect(() => {
    if (!searchRingId && rings.length > 0) {
      setSearchRingId(rings[0].id);
    }
  }, [rings, searchRingId]);

  // Auto-suggest candidate / ring code when mode switches
  useEffect(() => {
    setError(null);
    setCreatedNotice(null);
    if (mode === "drop_pin") {
      const ring = rings.find((r) => r.id === searchRingId) ?? rings[0];
      const prefix = ring ? ring.ring_code : "KE-NBO-R001";
      const suffix = String.fromCharCode(65 + Math.min(25, (ring?.candidate_count ?? 0) + 1));
      setCandCode(`${prefix}-${suffix}${Math.floor(Math.random() * 9 + 1)}`);
    } else {
      const nextNum = String(rings.length + 1).padStart(3, "0");
      setRingCode(`KE-NBO-R${nextNum}`);
    }
  }, [mode, rings.length]);

  // Live 50 m Graveyard proximity check from map GeoJSON features
  const liveGraveyardHits = useMemo(() => {
    if (!pickedCoords || !geojson) return [];
    const hits: {
      code: string;
      name: string;
      distanceM: number;
      reasons: string[];
      rejectedAt: string | null;
    }[] = [];
    for (const f of geojson.features) {
      if (f.properties.layer !== "graveyard_lots") continue;
      if (f.geometry.type !== "Point") continue;
      const [lng, lat] = f.geometry.coordinates as number[];
      const dist = haversineMeters(pickedCoords.lat, pickedCoords.lng, lat, lng);
      if (dist <= 50) {
        hits.push({
          code: String(f.properties.candidate_code ?? ""),
          name: String(f.properties.name ?? ""),
          distanceM: dist,
          reasons: Array.isArray(f.properties.graveyard_reason_codes)
            ? (f.properties.graveyard_reason_codes as string[])
            : [],
          rejectedAt: (f.properties.rejected_at as string | null) ?? null,
        });
      }
    }
    return hits.sort((a, b) => a.distanceM - b.distanceM);
  }, [pickedCoords, geojson]);

  // Live Cannibalization check against operational stations & approved rings
  const liveCannibalization = useMemo(() => {
    if (!pickedCoords || !geojson) {
      return { stationConflicts: [], ringConflicts: [], nearestStationM: null as number | null };
    }
    const stationConflicts: { id: string; name: string; status: string; distanceM: number }[] = [];
    const ringConflicts: { code: string; name: string; status: string; distanceM: number }[] = [];
    let nearestStationM: number | null = null;

    for (const f of geojson.features) {
      if (f.properties.layer === "operational_sites" && f.geometry.type === "Point") {
        const status = String(f.properties.operational_status ?? "");
        if (status !== "LIVE" && status !== "BUILDING") continue;
        const [lng, lat] = f.geometry.coordinates as number[];
        const dist = haversineMeters(pickedCoords.lat, pickedCoords.lng, lat, lng);
        if (nearestStationM === null || dist < nearestStationM) nearestStationM = dist;
        if (dist <= bufferMeters) {
          stationConflicts.push({
            id: String(f.properties.inventory_site_id ?? ""),
            name: String(f.properties.name ?? ""),
            status,
            distanceM: dist,
          });
        }
      } else if (f.properties.layer === "search_rings") {
        const status = String(f.properties.status ?? "");
        if (!["APPROVED", "SCOUTING", "SITE_LOCKED"].includes(status)) continue;
        const lng = Number(f.properties.center_lng);
        const lat = Number(f.properties.center_lat);
        if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
        const dist = haversineMeters(pickedCoords.lat, pickedCoords.lng, lat, lng);
        if (dist <= bufferMeters) {
          ringConflicts.push({
            code: String(f.properties.ring_code ?? ""),
            name: String(f.properties.name ?? ""),
            status,
            distanceM: dist,
          });
        }
      }
    }
    return {
      stationConflicts: stationConflicts.sort((a, b) => a.distanceM - b.distanceM),
      ringConflicts: ringConflicts.sort((a, b) => a.distanceM - b.distanceM),
      nearestStationM,
    };
  }, [pickedCoords, geojson, bufferMeters]);

  const hasCannibalization =
    liveCannibalization.stationConflicts.length > 0 ||
    liveCannibalization.ringConflicts.length > 0;

  const handleSubmitCandidate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pickedCoords) {
      setError("Click on the map to place the candidate pin first.");
      return;
    }
    if (!searchRingId) {
      setError("Select a parent Search Ring.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const created = await api.createCandidate({
        candidate_code: candCode.trim(),
        search_ring_id: searchRingId,
        name: candName.trim(),
        lat: pickedCoords.lat,
        lng: pickedCoords.lng,
        address_description: addressDesc.trim() || null,
        usable_area_sqm: usableArea ? Number(usableArea) : null,
        asking_rent_monthly: askingRent ? Number(askingRent) : null,
        currency_code: "KES",
      });
      onCreated({ kind: "candidate", candidate: created });
      setCreatedNotice({
        title: `Created ${created.candidate_code}`,
        detail: `${created.name} added to Draft Intake.`,
        link: `/candidates/${created.id}`,
        warnings: created.graveyard_warnings.map(
          (w) =>
            `PostGIS 50m Graveyard alert: ${w.candidate_code} (${Math.round(w.distance_m)}m) — ${w.graveyard_reason_codes.join(", ")}`
        ),
      });
      setCandName("");
      setAddressDesc("");
      setUsableArea("");
      setAskingRent("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create candidate");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitRing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pickedCoords) {
      setError("Click on the map to place the Search Ring center first.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const created = await api.createSearchRing({
        ring_code: ringCode.trim(),
        name: ringName.trim(),
        city_county: cityCounty.trim() || "Nairobi",
        center_lat: pickedCoords.lat,
        center_lng: pickedCoords.lng,
        radius_meters: radiusMeters,
        priority_rank: priorityRank,
        min_buffer_meters: bufferMeters,
        target_monthly_rent_cap: rentCap ? Number(rentCap) : null,
        currency_code: "KES",
      });
      onCreated({ kind: "ring", ring: created });
      const warnings: string[] = [];
      if (created.cannibalization_check?.has_conflict) {
        created.cannibalization_check.operational_site_conflicts.forEach((c) =>
          warnings.push(`Station conflict: ${c.inventory_site_id} (${formatDistance(c.distance_m)})`)
        );
        created.cannibalization_check.approved_ring_conflicts.forEach((c) =>
          warnings.push(`Approved Ring conflict: ${c.ring_code} (${formatDistance(c.distance_m)})`)
        );
      }
      setCreatedNotice({
        title: `Created Ring ${created.ring_code}`,
        detail: `${created.name} saved as PROPOSED (awaiting Admin approval).`,
        warnings,
      });
      setRingName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create search ring");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pickedCoords) {
      setError("Click on the map to place the Demand Lead cluster first.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const created = await api.createDemandLead({
        title: leadTitle.trim(),
        city_county: leadCity.trim() || "Nairobi",
        source_type: leadSource,
        lat: pickedCoords.lat,
        lng: pickedCoords.lng,
        bike_count_0800: bike0800 ? Number(bike0800) : null,
        bike_count_1300: bike1300 ? Number(bike1300) : null,
        bike_count_1800: bike1800 ? Number(bike1800) : null,
        estimated_daily_riders: estDailyRiders ? Number(estDailyRiders) : null,
        interview_notes: leadNotes.trim() || null,
        status: "VALIDATED",
      });
      onCreated({ kind: "lead", lead: created });
      setCreatedNotice({
        title: `Logged Demand Lead`,
        detail: `${created.title} saved on the map. Next step: draw a Search Ring around this cluster.`,
        link: "/rings",
      });
      setLeadTitle("");
      setBike0800("");
      setBike1300("");
      setBike1800("");
      setEstDailyRiders("");
      setLeadNotes("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create demand lead");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <aside
      aria-label={
        mode === "drop_pin"
          ? "Drop new candidate pin"
          : mode === "create_lead"
            ? "Log geospatial demand lead"
            : "Create search ring"
      }
      style={{ backgroundColor: "var(--overlay-bg)", boxShadow: "var(--modal-shadow)" }}
      className="absolute right-0 top-0 z-20 flex h-full w-full max-w-md flex-col border-l border-edge backdrop-blur-md"
    >
      <div className="flex items-center justify-between border-b border-edge px-4 py-3">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
          {mode === "drop_pin" ? (
            <>
              <MapPin className="h-4 w-4" />
              Drop New Candidate Pin
            </>
          ) : mode === "create_lead" ? (
            <>
              <Users className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <span className="text-sky-700 dark:text-sky-300">Log Demand Lead</span>
            </>
          ) : (
            <>
              <CircleDot className="h-4 w-4" />
              Create New Search Ring
            </>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close creation drawer"
          className="cursor-pointer rounded p-1 text-muted hover:bg-surface-hover hover:text-primary"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {/* Coordinate Picker Status */}
        <div
          className={`rounded-md border p-3 text-xs ${
            pickedCoords
              ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-950/30 dark:text-emerald-100"
              : "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/30 dark:text-amber-100"
          }`}
        >
          <div className="flex items-center gap-2 font-semibold">
            <Crosshair className="h-4 w-4 shrink-0" />
            {pickedCoords
              ? "Map Coordinate Locked (Click map again to adjust)"
              : "Click anywhere on the map to drop pin"}
          </div>
          {pickedCoords && (
            <p className="mt-1 font-mono text-[11px] text-emerald-700 dark:text-emerald-300">
              Lat {pickedCoords.lat.toFixed(6)}, Lng {pickedCoords.lng.toFixed(6)}
            </p>
          )}
        </div>

        {/* LIVE 50 m GRAVEYARD WARNING BANNER */}
        {pickedCoords && liveGraveyardHits.length > 0 && (
          <div
            role="alert"
            className="rounded-md border border-rose-300 bg-rose-50 p-3 text-xs text-rose-900 dark:border-rose-500/60 dark:bg-rose-950/60 dark:text-rose-100"
          >
            <div className="flex items-center gap-1.5 font-bold text-rose-900 dark:text-rose-200">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
              50 m Graveyard Proximity Warning ({liveGraveyardHits.length} hit
              {liveGraveyardHits.length > 1 ? "s" : ""})
            </div>
            <p className="mt-1 text-[11px] text-rose-800/90 dark:text-rose-200/90">
              This coordinate sits within 50 m of a previously rejected plot. Verify underlying
              facts have changed before spending scouting/TSS budget:
            </p>
            <ul className="mt-2 space-y-1.5">
              {liveGraveyardHits.map((hit) => (
                <li
                  key={hit.code}
                  className="rounded bg-white/80 p-2 text-[11px] dark:bg-rose-950/80"
                >
                  <div className="font-mono font-semibold text-primary">
                    {hit.code} ({Math.round(hit.distanceM)} m) — {hit.name}
                  </div>
                  <div className="mt-0.5 text-rose-700 dark:text-rose-300">
                    {hit.reasons.join(", ")} · Rejected {formatShortDate(hit.rejectedAt)}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* LIVE CANNIBALIZATION WARNING BANNER */}
        {pickedCoords && (mode === "create_ring" || hasCannibalization) && (
          <div
            role={hasCannibalization ? "alert" : "status"}
            className={`rounded-md border p-3 text-xs ${
              hasCannibalization
                ? "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/60 dark:bg-amber-950/50 dark:text-amber-100"
                : "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-500/35 dark:bg-emerald-950/25 dark:text-emerald-200"
            }`}
          >
            <div className="flex items-center gap-1.5 font-semibold">
              {hasCannibalization ? (
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              ) : (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              )}
              {hasCannibalization
                ? `Cannibalization Warning (within ${formatDistance(bufferMeters)} buffer)`
                : `No Cannibalization Conflicts (${formatDistance(bufferMeters)} buffer clear)`}
            </div>
            {liveCannibalization.nearestStationM !== null && (
              <p className="mt-1 font-mono text-[11px] opacity-90">
                Nearest live/building station: {formatDistance(liveCannibalization.nearestStationM)}
              </p>
            )}
            {liveCannibalization.stationConflicts.map((s) => (
              <p key={s.id} className="mt-1 font-mono text-[11px] text-amber-800 dark:text-amber-200">
                • Station {s.id} ({s.status}): {formatDistance(s.distanceM)}
              </p>
            ))}
            {liveCannibalization.ringConflicts.map((r) => (
              <p key={r.code} className="mt-1 font-mono text-[11px] text-amber-800 dark:text-amber-200">
                • Active Ring {r.code} ({r.status}): {formatDistance(r.distanceM)}
              </p>
            ))}
          </div>
        )}

        {error && <ErrorBanner message={error} />}

        {createdNotice && (
          <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 dark:border-emerald-500/45 dark:bg-emerald-950/40 dark:text-emerald-100">
            <p className="font-semibold">{createdNotice.title}</p>
            <p className="mt-0.5 text-emerald-800/90 dark:text-emerald-200/90">
              {createdNotice.detail}
            </p>
            {createdNotice.warnings && createdNotice.warnings.length > 0 && (
              <ul className="mt-2 list-disc space-y-1 pl-4 text-[11px] text-amber-800 dark:text-amber-200">
                {createdNotice.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            )}
            {createdNotice.link && (
              <button
                type="button"
                onClick={() => navigate(createdNotice.link!)}
                className="mt-2 inline-flex cursor-pointer items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 dark:hover:bg-emerald-500"
              >
                Open Workspace →
              </button>
            )}
          </div>
        )}

        {/* DROP CANDIDATE FORM */}
        {mode === "drop_pin" && (
          <form onSubmit={handleSubmitCandidate} className="space-y-3">
            {rings.length === 0 && (
              <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-500/50 dark:bg-amber-950/40 dark:text-amber-100">
                <p className="font-semibold">No Search Rings exist yet</p>
                <p className="mt-0.5 text-[11px] opacity-90">
                  Every Candidate Pin belongs to a parent Search Ring. Create your first Search Ring
                  before dropping candidate lots.
                </p>
                {onSwitchMode && (
                  <button
                    type="button"
                    onClick={() => onSwitchMode("create_ring")}
                    className="mt-2 inline-flex cursor-pointer items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                  >
                    <CircleDot className="h-3 w-3" />
                    Switch to Create Ring
                  </button>
                )}
              </div>
            )}
            <div>
              <label htmlFor="pin-ring" className="block text-xs font-medium text-secondary">
                Parent Search Ring *
              </label>
              <select
                id="pin-ring"
                required
                value={searchRingId}
                onChange={(e) => setSearchRingId(e.target.value)}
                className="mt-1 w-full rounded-md border border-edge-strong bg-surface-input px-3 py-2 text-xs text-primary focus:border-emerald-500 focus:outline-none"
              >
                {rings.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.ring_code} — {r.name} ({r.status})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="pin-code" className="block text-xs font-medium text-secondary">
                  Candidate Code *
                </label>
                <input
                  id="pin-code"
                  type="text"
                  required
                  value={candCode}
                  onChange={(e) => setCandCode(e.target.value)}
                  className="mt-1 w-full rounded-md border border-edge-strong bg-surface-input px-2.5 py-2 font-mono text-xs text-primary focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="pin-area" className="block text-xs font-medium text-secondary">
                  Usable Area (m²)
                </label>
                <input
                  id="pin-area"
                  type="number"
                  min={0}
                  value={usableArea}
                  onChange={(e) => setUsableArea(e.target.value)}
                  placeholder="380"
                  className="mt-1 w-full rounded-md border border-edge-strong bg-surface-input px-2.5 py-2 font-mono text-xs text-primary focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="pin-name" className="block text-xs font-medium text-secondary">
                Site / Plot Name *
              </label>
              <input
                id="pin-name"
                type="text"
                required
                value={candName}
                onChange={(e) => setCandName(e.target.value)}
                placeholder="e.g. Kasarani Clayworks Corner Plot"
                className="mt-1 w-full rounded-md border border-edge-strong bg-surface-input px-3 py-2 text-xs text-primary placeholder:text-faint focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="pin-rent" className="block text-xs font-medium text-secondary">
                Asking Monthly Rent (KES)
              </label>
              <input
                id="pin-rent"
                type="number"
                min={0}
                value={askingRent}
                onChange={(e) => setAskingRent(e.target.value)}
                placeholder="90000"
                className="mt-1 w-full rounded-md border border-edge-strong bg-surface-input px-3 py-2 font-mono text-xs text-primary focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="pin-address" className="block text-xs font-medium text-secondary">
                Location / Access Description
              </label>
              <textarea
                id="pin-address"
                rows={2}
                value={addressDesc}
                onChange={(e) => setAddressDesc(e.target.value)}
                placeholder="Road frontage, nearby landmark, transformer visibility..."
                className="mt-1 w-full rounded-md border border-edge-strong bg-surface-input px-3 py-2 text-xs text-primary placeholder:text-faint focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={submitting || !pickedCoords}
              className="w-full cursor-pointer rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 dark:hover:bg-emerald-500 disabled:opacity-50"
            >
              {submitting ? "Creating Candidate..." : "Create Candidate Pin"}
            </button>
          </form>
        )}

        {/* CREATE RING FORM */}
        {mode === "create_ring" && (
          <form onSubmit={handleSubmitRing} className="space-y-3">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="ring-code" className="block text-xs font-medium text-secondary">
                  Ring Code *
                </label>
                <input
                  id="ring-code"
                  type="text"
                  required
                  value={ringCode}
                  onChange={(e) => setRingCode(e.target.value)}
                  className="mt-1 w-full rounded-md border border-edge-strong bg-surface-input px-2.5 py-2 font-mono text-xs text-primary focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="ring-city" className="block text-xs font-medium text-secondary">
                  City / County *
                </label>
                <input
                  id="ring-city"
                  type="text"
                  required
                  value={cityCounty}
                  onChange={(e) => setCityCounty(e.target.value)}
                  className="mt-1 w-full rounded-md border border-edge-strong bg-surface-input px-2.5 py-2 text-xs text-primary focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="ring-name" className="block text-xs font-medium text-secondary">
                Search Ring Name *
              </label>
              <input
                id="ring-name"
                type="text"
                required
                value={ringName}
                onChange={(e) => setRingName(e.target.value)}
                placeholder="e.g. Embakasi Pipeline Outering Ring"
                className="mt-1 w-full rounded-md border border-edge-strong bg-surface-input px-3 py-2 text-xs text-primary placeholder:text-faint focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs">
                <label htmlFor="ring-radius" className="font-medium text-secondary">
                  Search Radius
                </label>
                <span className="font-mono text-emerald-700 dark:text-emerald-400">
                  {radiusMeters} m
                </span>
              </div>
              <input
                id="ring-radius"
                type="range"
                min={250}
                max={2000}
                step={50}
                value={radiusMeters}
                onChange={(e) => onRadiusChange(Number(e.target.value))}
                className="mt-1 w-full accent-emerald-600 dark:accent-emerald-500"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs">
                <label htmlFor="ring-buffer" className="font-medium text-secondary">
                  Cannibalization Buffer
                </label>
                <span className="font-mono text-amber-700 dark:text-amber-400">
                  {formatDistance(bufferMeters)}
                </span>
              </div>
              <input
                id="ring-buffer"
                type="range"
                min={500}
                max={5000}
                step={100}
                value={bufferMeters}
                onChange={(e) => onBufferChange(Number(e.target.value))}
                className="mt-1 w-full accent-amber-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="ring-priority" className="block text-xs font-medium text-secondary">
                  Priority Rank (1–5)
                </label>
                <select
                  id="ring-priority"
                  value={priorityRank}
                  onChange={(e) => setPriorityRank(Number(e.target.value))}
                  className="mt-1 w-full rounded-md border border-edge-strong bg-surface-input px-2.5 py-2 text-xs text-primary focus:border-emerald-500 focus:outline-none"
                >
                  {[1, 2, 3, 4, 5].map((p) => (
                    <option key={p} value={p}>
                      P{p} {p === 1 ? "(Highest)" : p === 5 ? "(Lowest)" : ""}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="ring-rent-cap" className="block text-xs font-medium text-secondary">
                  Rent Cap (KES/mo)
                </label>
                <input
                  id="ring-rent-cap"
                  type="number"
                  min={0}
                  value={rentCap}
                  onChange={(e) => setRentCap(e.target.value)}
                  className="mt-1 w-full rounded-md border border-edge-strong bg-surface-input px-2.5 py-2 font-mono text-xs text-primary focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || !pickedCoords}
              className="w-full cursor-pointer rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 dark:hover:bg-emerald-500 disabled:opacity-50"
            >
              {submitting ? "Creating Search Ring..." : "Create Search Ring (Proposed)"}
            </button>
          </form>
        )}

        {/* CREATE DEMAND LEAD FORM */}
        {mode === "create_lead" && (
          <form onSubmit={handleSubmitLead} className="space-y-3">
            <div>
              <label htmlFor="lead-title" className="block text-xs font-medium text-secondary">
                Demand Cluster Title *
              </label>
              <input
                id="lead-title"
                type="text"
                required
                value={leadTitle}
                onChange={(e) => setLeadTitle(e.target.value)}
                placeholder="e.g. Githurai 45 Market Boda & Tuk-Tuk Stage"
                className="mt-1 w-full rounded-md border border-edge-strong bg-surface-input px-3 py-2 text-xs text-primary placeholder:text-faint focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="lead-source" className="block text-xs font-medium text-secondary">
                  Signal Source *
                </label>
                <select
                  id="lead-source"
                  value={leadSource}
                  onChange={(e) => setLeadSource(e.target.value as DemandSourceType)}
                  className="mt-1 w-full rounded-md border border-edge-strong bg-surface-input px-2 py-2 text-xs text-primary focus:border-sky-500 focus:outline-none"
                >
                  {DEMAND_SOURCE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="lead-city" className="block text-xs font-medium text-secondary">
                  City / County *
                </label>
                <input
                  id="lead-city"
                  type="text"
                  required
                  value={leadCity}
                  onChange={(e) => setLeadCity(e.target.value)}
                  className="mt-1 w-full rounded-md border border-edge-strong bg-surface-input px-2.5 py-2 text-xs text-primary focus:border-sky-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-secondary">
                Timed Bike Counts (08:00 / 13:00 / 18:00)
              </span>
              <div className="mt-1 grid grid-cols-3 gap-2">
                <input
                  type="number"
                  min={0}
                  value={bike0800}
                  onChange={(e) => setBike0800(e.target.value)}
                  placeholder="08:00"
                  aria-label="Bike count at 08:00"
                  className="w-full rounded-md border border-edge-strong bg-surface-input px-2 py-1.5 font-mono text-xs text-primary focus:border-sky-500 focus:outline-none"
                />
                <input
                  type="number"
                  min={0}
                  value={bike1300}
                  onChange={(e) => setBike1300(e.target.value)}
                  placeholder="13:00"
                  aria-label="Bike count at 13:00"
                  className="w-full rounded-md border border-edge-strong bg-surface-input px-2 py-1.5 font-mono text-xs text-primary focus:border-sky-500 focus:outline-none"
                />
                <input
                  type="number"
                  min={0}
                  value={bike1800}
                  onChange={(e) => setBike1800(e.target.value)}
                  placeholder="18:00"
                  aria-label="Bike count at 18:00"
                  className="w-full rounded-md border border-edge-strong bg-surface-input px-2 py-1.5 font-mono text-xs text-primary focus:border-sky-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="lead-riders" className="block text-xs font-medium text-secondary">
                Estimated Daily Riders
              </label>
              <input
                id="lead-riders"
                type="number"
                min={0}
                value={estDailyRiders}
                onChange={(e) => setEstDailyRiders(e.target.value)}
                placeholder="e.g. 240"
                className="mt-1 w-full rounded-md border border-edge-strong bg-surface-input px-3 py-2 font-mono text-xs text-primary focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="lead-notes" className="block text-xs font-medium text-secondary">
                Stage Chairman / Field Interview Notes
              </label>
              <textarea
                id="lead-notes"
                rows={3}
                value={leadNotes}
                onChange={(e) => setLeadNotes(e.target.value)}
                placeholder="Peak dwell times, battery anxiety reports, café/shower requests..."
                className="mt-1 w-full rounded-md border border-edge-strong bg-surface-input px-3 py-2 text-xs text-primary placeholder:text-faint focus:border-sky-500 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={submitting || !pickedCoords}
              className="w-full cursor-pointer rounded-md bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 dark:hover:bg-sky-500 disabled:opacity-50"
            >
              {submitting ? "Logging Demand Lead..." : "Save Demand Lead"}
            </button>
          </form>
        )}
      </div>
    </aside>
  );
}
