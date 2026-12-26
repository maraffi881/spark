import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  CircleDot,
  Compass,
  FlaskConical,
  Layers,
  Map as MapIcon,
  MapPin,
  RefreshCw,
  Satellite,
  Skull,
  Users,
  X,
  Zap,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useMode } from "../context/ModeContext";
import { api } from "../lib/api";
import { NAIROBI_CENTER, NAIROBI_DEFAULT_ZOOM } from "../lib/domain";
import type {
  MapGeoJsonResponse,
  MapLayerName,
  OrganizationResponse,
  SearchRingResponse,
} from "../types/api";
import { ViewerReadOnlyNotice } from "../components/common/Badges";
import { ErrorBanner } from "../components/common/EmptyErrorState";
import { GisMap } from "../components/map/GisMap";
import type { BasemapStyle, MapInteractionMode, MapSelection } from "../components/map/GisMap";
import { MapCreateDrawer } from "../components/map/MapCreateDrawer";
import { MapInspectorDrawer } from "../components/map/MapInspectorDrawer";

const LAYER_CONFIG: {
  key: MapLayerName;
  label: string;
  dotColor: string;
  description: string;
}[] = [
  {
    key: "operational_sites",
    label: "Live / Building Stations",
    dotColor: "bg-emerald-500",
    description: "Operational sites mirror",
  },
  {
    key: "demand_leads",
    label: "Demand Leads",
    dotColor: "bg-sky-400",
    description: "Stages & timed bike counts",
  },
  {
    key: "search_rings",
    label: "Search Rings",
    dotColor: "bg-teal-400",
    description: "True-scale radius zones",
  },
  {
    key: "active_candidates",
    label: "Candidate Pins",
    dotColor: "bg-amber-400",
    description: "Green / Amber / Red / Unscored",
  },
  {
    key: "graveyard_lots",
    label: "Rejected / Graveyard",
    dotColor: "bg-rose-500",
    description: "Hover for rejection reason & date",
  },
];

export function MapViewPage() {
  const { capabilities } = useAuth();
  const { isPlayground, setMode: setAppMode } = useMode();
  const [searchParams, setSearchParams] = useSearchParams();

  const [geojson, setGeojson] = useState<MapGeoJsonResponse | null>(null);
  const [rings, setRings] = useState<SearchRingResponse[]>([]);
  const [organizations, setOrganizations] = useState<OrganizationResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [emptyBannerDismissed, setEmptyBannerDismissed] = useState(false);

  const [basemap, setBasemap] = useState<BasemapStyle>("osm");
  const [layersOpen, setLayersOpen] = useState(true);
  const [visibleLayers, setVisibleLayers] = useState<Record<MapLayerName, boolean>>({
    operational_sites: true,
    demand_leads: true,
    search_rings: true,
    active_candidates: true,
    graveyard_lots: true,
  });

  const [mode, setMode] = useState<MapInteractionMode>("view");
  const [selection, setSelection] = useState<MapSelection | null>(null);
  const [pickedCoords, setPickedCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [newRingRadius, setNewRingRadius] = useState(750);
  const [newRingBuffer, setNewRingBuffer] = useState(1500);
  const [focusTarget, setFocusTarget] = useState<{
    lng: number;
    lat: number;
    zoom?: number;
    key: number;
  } | null>(null);

  const loadMapData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [geo, ringList, orgList] = await Promise.all([
        api.getMapGeoJson(),
        api.listSearchRings(),
        api.listOrganizations(),
      ]);
      setGeojson(geo);
      setRings(ringList);
      setOrganizations(orgList);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load GIS layers");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMapData();
  }, [loadMapData]);

  // Honor URL focus params (e.g. /?lat=-1.22&lng=36.89&mode=create_ring)
  useEffect(() => {
    const lat = Number(searchParams.get("lat"));
    const lng = Number(searchParams.get("lng"));
    const requestedMode = searchParams.get("mode");
    if (Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0 && lng !== 0) {
      setFocusTarget({ lat, lng, zoom: 15, key: Date.now() });
    }
    if (requestedMode === "create_ring" && capabilities.canCreateRing) {
      setMode("create_ring");
      setSelection(null);
      setSearchParams({}, { replace: true });
    } else if (requestedMode === "drop_pin" && capabilities.canDropCandidate) {
      setMode("drop_pin");
      setSelection(null);
      setSearchParams({}, { replace: true });
    } else if (requestedMode === "create_lead" && capabilities.canDropCandidate) {
      setMode("create_lead");
      setSelection(null);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams, capabilities.canCreateRing, capabilities.canDropCandidate]);

  // Exit create mode automatically if role switches to VIEWER
  useEffect(() => {
    if (capabilities.isViewer && mode !== "view") {
      setMode("view");
      setPickedCoords(null);
    }
  }, [capabilities.isViewer, mode]);

  const toggleLayer = (key: MapLayerName) => {
    setVisibleLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const enterCreateMode = (nextMode: "drop_pin" | "create_ring" | "create_lead") => {
    if (mode === nextMode) {
      setMode("view");
      setPickedCoords(null);
      return;
    }
    setSelection(null);
    setPickedCoords(null);
    setMode(nextMode);
  };

  const counts = geojson?.metadata.counts_by_layer ?? {};
  const isWorkspaceEmpty = !loading && !error && (geojson?.metadata.total_features ?? 0) === 0;

  return (
    <div className="relative h-full w-full overflow-hidden bg-canvas">
      {/* Full-bleed MapLibre GL JS Canvas */}
      <GisMap
        geojson={geojson}
        visibleLayers={visibleLayers}
        basemap={basemap}
        mode={mode}
        selectedEntityId={selection?.entityId ?? null}
        preview={
          mode !== "view" && pickedCoords
            ? {
                mode,
                lat: pickedCoords.lat,
                lng: pickedCoords.lng,
                radiusMeters: newRingRadius,
                bufferMeters: newRingBuffer,
              }
            : null
        }
        focusTarget={focusTarget}
        onSelectFeature={(sel) => {
          setMode("view");
          setPickedCoords(null);
          setSelection(sel);
        }}
        onMapClickCoordinate={(coords) => setPickedCoords(coords)}
      />

      {/* Top-Left Floating Toolbar: Basemap Toggle + Drop Pin / Create Ring + Recenter */}
      <div className="pointer-events-none absolute left-3 top-3 z-10 flex flex-wrap items-center gap-2 pr-14">
        {/* Basemap Switcher */}
        <div
          style={{ backgroundColor: "var(--overlay-bg)", boxShadow: "var(--overlay-shadow)" }}
          className="pointer-events-auto inline-flex overflow-hidden rounded-lg border border-edge-strong backdrop-blur-md"
          role="group"
          aria-label="Basemap style toggle"
        >
          <button
            type="button"
            onClick={() => setBasemap("osm")}
            className={`inline-flex cursor-pointer items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium transition ${
              basemap === "osm"
                ? "bg-emerald-600 text-white"
                : "text-secondary hover:bg-surface-hover hover:text-primary"
            }`}
          >
            <MapIcon className="h-3.5 w-3.5" />
            OSM
          </button>
          <button
            type="button"
            onClick={() => setBasemap("satellite")}
            className={`inline-flex cursor-pointer items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium transition ${
              basemap === "satellite"
                ? "bg-emerald-600 text-white"
                : "text-secondary hover:bg-surface-hover hover:text-primary"
            }`}
          >
            <Satellite className="h-3.5 w-3.5" />
            Satellite
          </button>
        </div>

        {/* Mutation Actions (hidden for VIEWER) */}
        {capabilities.canDropCandidate && (
          <button
            type="button"
            onClick={() => enterCreateMode("create_lead")}
            style={
              mode === "create_lead"
                ? undefined
                : { backgroundColor: "var(--overlay-bg)", boxShadow: "var(--overlay-shadow)" }
            }
            className={`pointer-events-auto inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold backdrop-blur-md transition ${
              mode === "create_lead"
                ? "border-sky-400 bg-sky-600 text-white shadow-lg"
                : "border-edge-strong text-primary hover:border-sky-500/70 hover:text-sky-700 dark:hover:text-sky-300"
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            {mode === "create_lead" ? "Cancel Lead" : "Log Demand Lead"}
          </button>
        )}

        {capabilities.canCreateRing && (
          <button
            type="button"
            onClick={() => enterCreateMode("create_ring")}
            style={
              mode === "create_ring"
                ? undefined
                : { backgroundColor: "var(--overlay-bg)", boxShadow: "var(--overlay-shadow)" }
            }
            className={`pointer-events-auto inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold backdrop-blur-md transition ${
              mode === "create_ring"
                ? "border-emerald-400 bg-emerald-600 text-white shadow-lg"
                : "border-edge-strong text-primary hover:border-emerald-500/70 hover:text-emerald-700 dark:hover:text-emerald-300"
            }`}
          >
            <CircleDot className="h-3.5 w-3.5" />
            {mode === "create_ring" ? "Cancel Ring" : "Create Ring"}
          </button>
        )}

        {capabilities.canDropCandidate && (
          <button
            type="button"
            onClick={() => enterCreateMode("drop_pin")}
            style={
              mode === "drop_pin"
                ? undefined
                : { backgroundColor: "var(--overlay-bg)", boxShadow: "var(--overlay-shadow)" }
            }
            className={`pointer-events-auto inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold backdrop-blur-md transition ${
              mode === "drop_pin"
                ? "border-amber-400 bg-amber-500 text-slate-950 shadow-lg"
                : "border-edge-strong text-primary hover:border-emerald-500/70 hover:text-emerald-700 dark:hover:text-emerald-300"
            }`}
          >
            <MapPin className="h-3.5 w-3.5" />
            {mode === "drop_pin" ? "Cancel Pin Drop" : "Drop New Pin"}
          </button>
        )}

        <button
          type="button"
          onClick={() =>
            setFocusTarget({
              lng: NAIROBI_CENTER[0],
              lat: NAIROBI_CENTER[1],
              zoom: NAIROBI_DEFAULT_ZOOM,
              key: Date.now(),
            })
          }
          title="Recenter on Nairobi"
          style={{ backgroundColor: "var(--overlay-bg)", boxShadow: "var(--overlay-shadow)" }}
          className="pointer-events-auto inline-flex cursor-pointer items-center gap-1 rounded-lg border border-edge-strong px-2.5 py-1.5 text-xs font-medium text-primary backdrop-blur-md hover:bg-surface-hover"
        >
          <Compass className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
          <span className="hidden sm:inline">Nairobi</span>
        </button>

        <button
          type="button"
          onClick={() => void loadMapData()}
          title="Refresh GIS layers"
          aria-label="Refresh GIS layers"
          style={{ backgroundColor: "var(--overlay-bg)", boxShadow: "var(--overlay-shadow)" }}
          className="pointer-events-auto inline-flex cursor-pointer items-center rounded-lg border border-edge-strong p-1.5 text-secondary backdrop-blur-md hover:bg-surface-hover hover:text-primary"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loading ? "animate-spin text-emerald-600 dark:text-emerald-400" : ""}`}
          />
        </button>

        {capabilities.isViewer && (
          <div className="pointer-events-auto">
            <ViewerReadOnlyNotice compact />
          </div>
        )}
      </div>

      {/* Left Floating Layer Toggle & Legend Card */}
      <div
        style={{ backgroundColor: "var(--overlay-bg)", boxShadow: "var(--overlay-shadow)" }}
        className="absolute left-3 top-16 z-10 w-64 rounded-xl border border-edge-strong backdrop-blur-md"
      >
        <button
          type="button"
          onClick={() => setLayersOpen((o) => !o)}
          className="flex w-full cursor-pointer items-center justify-between px-3 py-2 text-xs font-semibold uppercase tracking-wider text-primary"
        >
          <span className="inline-flex items-center gap-1.5">
            <Layers className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            GIS Layers
          </span>
          <span className="font-mono text-[10px] text-muted">
            {geojson?.metadata.total_features ?? 0} objs {layersOpen ? "▾" : "▸"}
          </span>
        </button>

        {layersOpen && (
          <div className="border-t border-edge px-2.5 py-2">
            <ul className="space-y-1">
              {LAYER_CONFIG.map((layer) => {
                const checked = visibleLayers[layer.key];
                const count = counts[layer.key] ?? 0;
                return (
                  <li key={layer.key}>
                    <label className="flex cursor-pointer items-center justify-between gap-2 rounded px-1.5 py-1 hover:bg-surface-hover">
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleLayer(layer.key)}
                          className="h-3.5 w-3.5 rounded border-edge-strong bg-surface-input accent-emerald-600 dark:accent-emerald-500"
                        />
                        <span className={`h-2 w-2 rounded-full ${layer.dotColor}`} />
                        <span className="text-xs font-medium text-primary">{layer.label}</span>
                      </span>
                      <span className="font-mono text-[11px] text-muted">{count}</span>
                    </label>
                  </li>
                );
              })}
            </ul>

            {/* Compact Tier Legend */}
            <div className="mt-2.5 border-t border-edge pt-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-faint">
                Candidate Tiers & Pins
              </p>
              <div className="mt-1.5 grid grid-cols-2 gap-1 text-[10px] text-secondary">
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                  Green (≥80)
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                  Amber (65–79)
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
                  Red (&lt;65)
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-slate-400" />
                  Unscored
                </span>
                <span className="flex items-center gap-1.5">
                  <Skull className="h-3 w-3 text-rose-600 dark:text-rose-400" />
                  Graveyard
                </span>
                <span className="flex items-center gap-1.5">
                  <Zap className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                  Live Station
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Mode Instruction Pill */}
      {mode !== "view" && (
        <div
          style={{ backgroundColor: "var(--overlay-bg)", boxShadow: "var(--overlay-shadow)" }}
          className="pointer-events-none absolute bottom-6 left-1/2 z-10 -translate-x-1/2 rounded-full border border-emerald-400/70 px-4 py-1.5 text-xs font-medium text-emerald-800 backdrop-blur-md dark:border-emerald-400/50 dark:text-emerald-200"
        >
          {mode === "drop_pin"
            ? "Click anywhere on the map to place the new Candidate Pin"
            : mode === "create_lead"
              ? "Click anywhere on the map to log a Demand Lead cluster"
              : "Click anywhere on the map to place the Search Ring center"}
        </div>
      )}

      {/* Empty Live Workspace Quick-Start Card */}
      {isWorkspaceEmpty && !isPlayground && mode === "view" && !emptyBannerDismissed && (
        <div
          style={{ backgroundColor: "var(--overlay-bg)", boxShadow: "var(--overlay-shadow)" }}
          className="absolute bottom-5 left-1/2 z-10 w-[calc(100%-1.5rem)] max-w-xl -translate-x-1/2 rounded-xl border border-edge-strong p-4 backdrop-blur-md"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-700 dark:text-emerald-400">
                Live Operational Workspace
              </p>
              <h2 className="mt-0.5 text-sm font-bold text-primary">
                Your live rollout map is clean and ready
              </h2>
              <p className="mt-1 text-xs text-muted">
                Start by logging a real rider Demand Lead or drawing your first Search Ring — or
                switch to Playground Mode to explore the full Nairobi sample walkthrough safely.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setEmptyBannerDismissed(true)}
              aria-label="Dismiss quick-start card"
              className="cursor-pointer rounded p-1 text-muted hover:bg-surface-hover hover:text-primary"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {capabilities.canDropCandidate && (
              <button
                type="button"
                onClick={() => enterCreateMode("create_lead")}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700"
              >
                <Users className="h-3.5 w-3.5" />
                Log Demand Lead
              </button>
            )}
            {capabilities.canCreateRing && (
              <button
                type="button"
                onClick={() => enterCreateMode("create_ring")}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <CircleDot className="h-3.5 w-3.5" />
                Create Search Ring
              </button>
            )}
            <button
              type="button"
              onClick={() => setAppMode("playground")}
              className="accent-violet-soft inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold transition hover:brightness-95"
            >
              <FlaskConical className="h-3.5 w-3.5" />
              Try Playground Sample Data
            </button>
          </div>
        </div>
      )}

      {/* Error overlay */}
      {error && (
        <div className="absolute bottom-4 left-4 z-20 max-w-md">
          <ErrorBanner message={error} onRetry={() => void loadMapData()} />
        </div>
      )}

      {/* Slide-over Inspector Drawer */}
      {mode === "view" && (
        <MapInspectorDrawer
          selection={selection}
          rings={rings}
          organizations={organizations}
          onClose={() => setSelection(null)}
          onDataChanged={() => void loadMapData()}
        />
      )}

      {/* Slide-over Creation Drawer (Drop Pin / Create Ring / Log Demand Lead) */}
      {mode !== "view" && (
        <MapCreateDrawer
          mode={mode}
          pickedCoords={pickedCoords}
          geojson={geojson}
          rings={rings}
          radiusMeters={newRingRadius}
          bufferMeters={newRingBuffer}
          onRadiusChange={setNewRingRadius}
          onBufferChange={setNewRingBuffer}
          onSwitchMode={(nextMode) => {
            setMode(nextMode);
            setPickedCoords(null);
          }}
          onClose={() => {
            setMode("view");
            setPickedCoords(null);
          }}
          onCreated={() => {
            void loadMapData();
          }}
        />
      )}
    </div>
  );
}
