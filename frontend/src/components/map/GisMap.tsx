import { useEffect, useMemo, useRef } from "react";
import * as maplibregl from "maplibre-gl";
import type {
  GeoJSONSource,
  MapLayerMouseEvent,
  MapMouseEvent,
  StyleSpecification,
} from "maplibre-gl";
import {
  createGeodesicCircle,
  formatShortDate,
  NAIROBI_CENTER,
  NAIROBI_DEFAULT_ZOOM,
  RING_STATUS_COLORS,
  TIER_HEX,
} from "../../lib/domain";
import { useTheme } from "../../context/ThemeContext";
import type {
  DecisionTier,
  GeoJsonFeature,
  MapGeoJsonResponse,
  MapLayerName,
  SearchRingStatus,
} from "../../types/api";

export type BasemapStyle = "osm" | "satellite";
export type MapInteractionMode = "view" | "drop_pin" | "create_ring" | "create_lead";

export interface MapSelection {
  layer: MapLayerName;
  entityId: string;
  properties: Record<string, unknown>;
  lngLat: [number, number];
}

export interface PreviewOverlay {
  mode: "drop_pin" | "create_ring" | "create_lead";
  lat: number;
  lng: number;
  radiusMeters?: number;
  bufferMeters?: number;
}

interface GisMapProps {
  geojson: MapGeoJsonResponse | null;
  visibleLayers: Record<MapLayerName, boolean>;
  basemap: BasemapStyle;
  mode?: MapInteractionMode;
  selectedEntityId?: string | null;
  preview?: PreviewOverlay | null;
  focusTarget?: { lng: number; lat: number; zoom?: number; key: number } | null;
  onSelectFeature?: (selection: MapSelection) => void;
  onMapClickCoordinate?: (coords: { lat: number; lng: number }) => void;
  className?: string;
}

function buildInitialStyle(basemap: BasemapStyle): StyleSpecification {
  return {
    version: 8,
    sources: {
      osm: {
        type: "raster",
        tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
        tileSize: 256,
        attribution: "© OpenStreetMap contributors",
      },
      satellite: {
        type: "raster",
        tiles: [
          "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        ],
        tileSize: 256,
        attribution: "Imagery © Esri, Maxar, Earthstar Geographics",
      },
      satellite_labels: {
        type: "raster",
        tiles: [
          "https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}",
        ],
        tileSize: 256,
      },
    },
    layers: [
      {
        id: "basemap-osm",
        type: "raster",
        source: "osm",
        layout: { visibility: basemap === "osm" ? "visible" : "none" },
        paint: {
          "raster-brightness-max": 0.92,
          "raster-saturation": -0.12,
        },
      },
      {
        id: "basemap-satellite",
        type: "raster",
        source: "satellite",
        layout: { visibility: basemap === "satellite" ? "visible" : "none" },
      },
      {
        id: "basemap-satellite-labels",
        type: "raster",
        source: "satellite_labels",
        layout: { visibility: basemap === "satellite" ? "visible" : "none" },
        paint: { "raster-opacity": 0.85 },
      },
    ],
  };
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function getPointCoords(feature: GeoJsonFeature): [number, number] | null {
  if (feature.geometry.type === "Point") {
    const coords = feature.geometry.coordinates as number[];
    if (Array.isArray(coords) && coords.length >= 2) {
      return [Number(coords[0]), Number(coords[1])];
    }
  }
  const lng = Number(feature.properties.center_lng);
  const lat = Number(feature.properties.center_lat);
  if (Number.isFinite(lng) && Number.isFinite(lat)) {
    return [lng, lat];
  }
  return null;
}

export function GisMap({
  geojson,
  visibleLayers,
  basemap,
  mode = "view",
  selectedEntityId = null,
  preview = null,
  focusTarget = null,
  onSelectFeature,
  onMapClickCoordinate,
  className = "h-full w-full",
}: GisMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const loadedRef = useRef(false);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const previewMarkerRef = useRef<maplibregl.Marker | null>(null);
  const hoverPopupRef = useRef<maplibregl.Popup | null>(null);

  const modeRef = useRef(mode);
  modeRef.current = mode;
  const onSelectRef = useRef(onSelectFeature);
  onSelectRef.current = onSelectFeature;
  const onMapClickRef = useRef(onMapClickCoordinate);
  onMapClickRef.current = onMapClickCoordinate;

  const featuresByLayer = useMemo(() => {
    const grouped: Record<MapLayerName, GeoJsonFeature[]> = {
      demand_leads: [],
      search_rings: [],
      active_candidates: [],
      graveyard_lots: [],
      operational_sites: [],
    };
    for (const f of geojson?.features ?? []) {
      const layer = f.properties.layer as MapLayerName | undefined;
      if (layer && grouped[layer]) {
        grouped[layer].push(f);
      }
    }
    return grouped;
  }, [geojson]);

  // Initialize MapLibre instance once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: buildInitialStyle(basemap),
      center: NAIROBI_CENTER,
      zoom: NAIROBI_DEFAULT_ZOOM,
      attributionControl: { compact: true },
    });

    map.addControl(new maplibregl.NavigationControl({ visualizePitch: false }), "bottom-right");
    map.addControl(new maplibregl.ScaleControl({ maxWidth: 120, unit: "metric" }), "bottom-left");

    map.on("load", () => {
      loadedRef.current = true;

      // Search Ring polygons source + layers
      map.addSource("voltbay-search-rings", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: "voltbay-rings-fill",
        type: "fill",
        source: "voltbay-search-rings",
        paint: {
          "fill-color": ["get", "_fillColor"],
          "fill-opacity": ["case", ["==", ["get", "_selected"], true], 0.28, 0.14],
        },
      });
      map.addLayer({
        id: "voltbay-rings-outline",
        type: "line",
        source: "voltbay-search-rings",
        paint: {
          "line-color": ["get", "_strokeColor"],
          "line-width": ["case", ["==", ["get", "_selected"], true], 3.2, 2.1],
          "line-dasharray": [2.5, 1.5],
        },
      });

      // Demand lead polygon source
      map.addSource("voltbay-demand-polygons", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: "voltbay-demand-polygons-fill",
        type: "fill",
        source: "voltbay-demand-polygons",
        paint: {
          "fill-color": "#38bdf8",
          "fill-opacity": 0.16,
        },
      });
      map.addLayer({
        id: "voltbay-demand-polygons-line",
        type: "line",
        source: "voltbay-demand-polygons",
        paint: {
          "line-color": "#38bdf8",
          "line-width": 1.6,
        },
      });

      // Preview ring & cannibalization buffer source
      map.addSource("voltbay-preview-shapes", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: "voltbay-preview-buffer-fill",
        type: "fill",
        source: "voltbay-preview-shapes",
        filter: ["==", ["get", "kind"], "buffer"],
        paint: {
          "fill-color": "#f59e0b",
          "fill-opacity": 0.06,
        },
      });
      map.addLayer({
        id: "voltbay-preview-buffer-line",
        type: "line",
        source: "voltbay-preview-shapes",
        filter: ["==", ["get", "kind"], "buffer"],
        paint: {
          "line-color": "#f59e0b",
          "line-width": 1.5,
          "line-dasharray": [4, 3],
        },
      });
      map.addLayer({
        id: "voltbay-preview-ring-fill",
        type: "fill",
        source: "voltbay-preview-shapes",
        filter: ["==", ["get", "kind"], "ring"],
        paint: {
          "fill-color": "#10b981",
          "fill-opacity": 0.22,
        },
      });
      map.addLayer({
        id: "voltbay-preview-ring-line",
        type: "line",
        source: "voltbay-preview-shapes",
        filter: ["==", ["get", "kind"], "ring"],
        paint: {
          "line-color": "#34d399",
          "line-width": 2.5,
        },
      });

      // Click handler on search ring polygon
      map.on("click", "voltbay-rings-fill", (e: MapLayerMouseEvent) => {
        if (modeRef.current !== "view") return;
        const feat = e.features?.[0];
        if (!feat || !feat.properties) return;
        const entityId = String(feat.properties.entity_id ?? "");
        const lng = Number(feat.properties.center_lng ?? e.lngLat.lng);
        const lat = Number(feat.properties.center_lat ?? e.lngLat.lat);
        onSelectRef.current?.({
          layer: "search_rings",
          entityId,
          properties: { ...feat.properties },
          lngLat: [lng, lat],
        });
      });

      map.on("mouseenter", "voltbay-rings-fill", () => {
        if (modeRef.current === "view") {
          map.getCanvas().style.cursor = "pointer";
        }
      });
      map.on("mouseleave", "voltbay-rings-fill", () => {
        map.getCanvas().style.cursor = modeRef.current === "view" ? "" : "crosshair";
      });

      // General map click for Drop Pin / Create Ring mode
      map.on("click", (e: MapMouseEvent) => {
        if (modeRef.current !== "view") {
          onMapClickRef.current?.({
            lat: Number(e.lngLat.lat.toFixed(6)),
            lng: Number(e.lngLat.lng.toFixed(6)),
          });
        }
      });
    });

    mapRef.current = map;

    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      previewMarkerRef.current?.remove();
      previewMarkerRef.current = null;
      hoverPopupRef.current?.remove();
      hoverPopupRef.current = null;
      map.remove();
      mapRef.current = null;
      loadedRef.current = false;
    };
  }, []);

  const { resolved: theme } = useTheme();
  const isDark = theme === "dark";

  // Toggle basemap visibility smoothly without rebuilding style
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => {
      if (!map.getLayer("basemap-osm")) return;
      map.setLayoutProperty("basemap-osm", "visibility", basemap === "osm" ? "visible" : "none");
      map.setLayoutProperty(
        "basemap-satellite",
        "visibility",
        basemap === "satellite" ? "visible" : "none"
      );
      map.setLayoutProperty(
        "basemap-satellite-labels",
        "visibility",
        basemap === "satellite" ? "visible" : "none"
      );
      map.setPaintProperty("basemap-osm", "raster-brightness-max", isDark ? 0.92 : 1.0);
      map.setPaintProperty("basemap-osm", "raster-saturation", isDark ? -0.12 : -0.04);
    };
    if (loadedRef.current) apply();
    else map.once("load", apply);
  }, [basemap, isDark]);

  // Update cursor when switching between view and drop/create modes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.getCanvas().style.cursor = mode === "view" ? "" : "crosshair";
  }, [mode]);

  // Sync polygon GeoJSON sources (Search Rings + Demand Lead polygons)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const updateSources = () => {
      const ringsSource = map.getSource("voltbay-search-rings") as GeoJSONSource | undefined;
      if (ringsSource) {
        const ringFeatures = visibleLayers.search_rings
          ? featuresByLayer.search_rings.map((f) => {
              const status = (f.properties.status as SearchRingStatus) ?? "PROPOSED";
              const colors = RING_STATUS_COLORS[status] ?? RING_STATUS_COLORS.PROPOSED;
              const centerLng = Number(f.properties.center_lng);
              const centerLat = Number(f.properties.center_lat);
              const radiusMeters = Number(f.properties.radius_meters ?? 750);
              const geometry =
                f.geometry.type === "Polygon" || f.geometry.type === "MultiPolygon"
                  ? f.geometry
                  : createGeodesicCircle(centerLng, centerLat, radiusMeters);
              return {
                type: "Feature" as const,
                id: f.id,
                geometry,
                properties: {
                  ...f.properties,
                  _strokeColor: colors.stroke,
                  _fillColor: colors.fill,
                  _selected: String(f.properties.entity_id) === selectedEntityId,
                },
              };
            })
          : [];
        ringsSource.setData({
          type: "FeatureCollection",
          features: ringFeatures as GeoJSON.Feature[],
        });
      }

      const demandPolySource = map.getSource("voltbay-demand-polygons") as GeoJSONSource | undefined;
      if (demandPolySource) {
        const polyFeatures = visibleLayers.demand_leads
          ? featuresByLayer.demand_leads.filter(
              (f) => f.geometry.type === "Polygon" || f.geometry.type === "MultiPolygon"
            )
          : [];
        demandPolySource.setData({
          type: "FeatureCollection",
          features: polyFeatures as unknown as GeoJSON.Feature[],
        });
      }
    };

    if (loadedRef.current) updateSources();
    else map.once("load", updateSources);
  }, [featuresByLayer, visibleLayers, selectedEntityId, isDark]);

  // Sync crisp DOM markers for Operational Sites, Demand Leads, Search Ring labels, Candidates, Graveyard
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    // Clean old markers & popup
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];
    hoverPopupRef.current?.remove();

    const showPopup = (lngLat: [number, number], html: string) => {
      hoverPopupRef.current?.remove();
      hoverPopupRef.current = new maplibregl.Popup({
        closeButton: false,
        closeOnClick: false,
        offset: 16,
        maxWidth: "280px",
      })
        .setLngLat(lngLat)
        .setHTML(html)
        .addTo(map);
    };
    const hidePopup = () => {
      hoverPopupRef.current?.remove();
      hoverPopupRef.current = null;
    };

    // 1. Search Ring Rim Label Pills (placed on north rim so they never collide with interior pins)
    if (visibleLayers.search_rings) {
      for (const f of featuresByLayer.search_rings) {
        const lng = Number(f.properties.center_lng);
        const lat = Number(f.properties.center_lat);
        const radiusMeters = Number(f.properties.radius_meters ?? 750);
        if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
        const rimLat = lat + radiusMeters / 111320;
        const status = (f.properties.status as SearchRingStatus) ?? "PROPOSED";
        const color = RING_STATUS_COLORS[status]?.stroke ?? "#10b981";
        const isSelected = String(f.properties.entity_id) === selectedEntityId;
        const el = document.createElement("button");
        el.type = "button";
        el.setAttribute(
          "aria-label",
          `Search Ring ${String(f.properties.ring_code)} ${String(f.properties.name)}`
        );
        el.style.cssText = `
          display:flex; align-items:center; gap:5px;
          padding:2px 7px; border-radius:4px;
          background:${isDark ? "rgba(9,13,22,0.92)" : "rgba(255,255,255,0.94)"};
          border:1.5px solid ${color};
          color:${isDark ? "#f8fafc" : "#141c28"}; font-size:10px; font-weight:700;
          letter-spacing:0.03em; white-space:nowrap; cursor:pointer;
          box-shadow:${isSelected ? `0 0 0 3px ${color}55` : isDark ? "0 2px 6px rgba(0,0,0,0.5)" : "0 2px 6px rgba(15,23,42,0.16)"};
        `;
        el.innerHTML = `<span style="width:6px;height:6px;border-radius:999px;background:${color};display:inline-block;"></span>${escapeHtml(
          String(f.properties.ring_code ?? "RING")
        )}`;
        el.addEventListener("click", (ev) => {
          if (modeRef.current !== "view") return;
          ev.stopPropagation();
          onSelectRef.current?.({
            layer: "search_rings",
            entityId: String(f.properties.entity_id),
            properties: f.properties,
            lngLat: [lng, lat],
          });
        });
        markersRef.current.push(
          new maplibregl.Marker({ element: el, anchor: "bottom", offset: [0, -6] })
            .setLngLat([lng, rimLat])
            .addTo(map)
        );
      }
    }

    // 2. Demand Leads
    if (visibleLayers.demand_leads) {
      for (const f of featuresByLayer.demand_leads) {
        const coords = getPointCoords(f);
        if (!coords) continue;
        const riders = f.properties.estimated_daily_riders;
        const isSelected = String(f.properties.entity_id) === selectedEntityId;
        const el = document.createElement("button");
        el.type = "button";
        el.setAttribute("aria-label", `Demand Lead ${String(f.properties.title)}`);
        el.style.cssText = `
          width:24px; height:24px; border-radius:6px; transform:rotate(45deg);
          background:#0284c7; border:2px solid #e0f2fe;
          display:flex; align-items:center; justify-content:center;
          cursor:pointer; box-shadow:${isSelected ? "0 0 0 4px rgba(56,189,248,0.5)" : "0 2px 8px rgba(0,0,0,0.55)"};
        `;
        el.innerHTML = `<span style="transform:rotate(-45deg);color:#fff;font-size:9px;font-weight:800;font-family:monospace;">${
          riders ? String(riders) : "D"
        }</span>`;
        el.addEventListener("mouseenter", () => {
          showPopup(
            coords,
            `<div style="font-size:11px;">
              <div style="color:${isDark ? "#38bdf8" : "#0369a1"};font-weight:700;text-transform:uppercase;font-size:10px;">Demand Lead · ${escapeHtml(
                String(f.properties.source_type ?? "")
              )}</div>
              <div style="font-weight:600;color:var(--text-primary);margin-top:2px;">${escapeHtml(
                String(f.properties.title ?? "")
              )}</div>
              <div style="color:var(--text-secondary);margin-top:4px;font-family:monospace;font-size:10px;">
                08:00: ${f.properties.bike_count_0800 ?? "—"} · 13:00: ${
                  f.properties.bike_count_1300 ?? "—"
                } · 18:00: ${f.properties.bike_count_1800 ?? "—"}
              </div>
              <div style="color:${isDark ? "#7dd3fc" : "#0284c7"};margin-top:2px;font-size:10px;font-weight:600;">Est. ${
                riders ?? "—"
              } daily riders</div>
            </div>`
          );
        });
        el.addEventListener("mouseleave", hidePopup);
        el.addEventListener("click", (ev) => {
          if (modeRef.current !== "view") return;
          ev.stopPropagation();
          onSelectRef.current?.({
            layer: "demand_leads",
            entityId: String(f.properties.entity_id),
            properties: f.properties,
            lngLat: coords,
          });
        });
        markersRef.current.push(
          new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat(coords).addTo(map)
        );
      }
    }

    // 3. Operational Sites (Live / Building)
    if (visibleLayers.operational_sites) {
      for (const f of featuresByLayer.operational_sites) {
        const coords = getPointCoords(f);
        if (!coords) continue;
        const opStatus = String(f.properties.operational_status ?? "LIVE");
        const bg = opStatus === "LIVE" ? "#059669" : "#d97706";
        const isSelected = String(f.properties.entity_id) === selectedEntityId;
        const el = document.createElement("button");
        el.type = "button";
        el.setAttribute("aria-label", `Operational Station ${String(f.properties.name)}`);
        el.style.cssText = `
          padding:3px 7px; border-radius:6px;
          background:${bg}; border:2px solid #ecfdf5; color:#fff;
          font-size:10px; font-weight:800; letter-spacing:0.04em;
          display:flex; align-items:center; gap:4px; cursor:pointer;
          box-shadow:${isSelected ? "0 0 0 4px rgba(16,185,129,0.5)" : "0 3px 10px rgba(0,0,0,0.6)"};
        `;
        el.innerHTML = `⚡ ${escapeHtml(opStatus)}`;
        el.addEventListener("mouseenter", () => {
          showPopup(
            coords,
            `<div style="font-size:11px;">
              <div style="color:${isDark ? "#34d399" : "#047857"};font-weight:700;font-size:10px;">${escapeHtml(
                String(f.properties.inventory_site_id ?? "")
              )} · ${escapeHtml(opStatus)}</div>
              <div style="font-weight:600;color:var(--text-primary);margin-top:2px;">${escapeHtml(
                String(f.properties.name ?? "")
              )}</div>
              <div style="color:var(--text-secondary);margin-top:4px;font-family:monospace;font-size:10px;">
                ${f.properties.charging_bays ?? "—"} bays · Util ${
                  f.properties.avg_daily_utilization_pct ?? "—"
                }% · ${f.properties.avg_daily_kwh ?? "—"} kWh/day
              </div>
            </div>`
          );
        });
        el.addEventListener("mouseleave", hidePopup);
        el.addEventListener("click", (ev) => {
          if (modeRef.current !== "view") return;
          ev.stopPropagation();
          onSelectRef.current?.({
            layer: "operational_sites",
            entityId: String(f.properties.entity_id),
            properties: f.properties,
            lngLat: coords,
          });
        });
        markersRef.current.push(
          new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat(coords).addTo(map)
        );
      }
    }

    // 4. Graveyard Lots (muted skull/X pin + hover tooltip showing rejection reason & date)
    if (visibleLayers.graveyard_lots) {
      for (const f of featuresByLayer.graveyard_lots) {
        const coords = getPointCoords(f);
        if (!coords) continue;
        const isSelected = String(f.properties.entity_id) === selectedEntityId;
        const reasons = Array.isArray(f.properties.graveyard_reason_codes)
          ? (f.properties.graveyard_reason_codes as string[])
          : [];
        const rejectedDate = formatShortDate(f.properties.rejected_at as string | null);
        const notes = String(f.properties.graveyard_notes ?? "");

        const el = document.createElement("button");
        el.type = "button";
        el.setAttribute(
          "aria-label",
          `Graveyard Lot ${String(f.properties.candidate_code)} ${String(f.properties.name)}`
        );
        el.style.cssText = `
          width:28px; height:28px; border-radius:999px;
          background:#1e293b; border:2px dashed #f43f5e; color:#fda4af;
          display:flex; align-items:center; justify-content:center;
          font-size:13px; font-weight:800; cursor:pointer; opacity:0.92;
          box-shadow:${isSelected ? "0 0 0 4px rgba(244,63,94,0.45)" : "0 2px 8px rgba(0,0,0,0.6)"};
        `;
        el.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><path d="M8 20v2h8v-2"/><path d="m12.5 17-.5-1-.5 1h1z"/><path d="M16 20a2 2 0 0 0 1.56-3.25 8 8 0 1 0-11.12 0A2 2 0 0 0 8 20"/></svg>`;
        el.addEventListener("mouseenter", () => {
          showPopup(
            coords,
            `<div style="font-size:11px;">
              <div style="display:flex;justify-content:space-between;gap:8px;color:${isDark ? "#fda4af" : "#be123c"};font-weight:700;font-size:10px;">
                <span>☠ GRAVEYARD · ${escapeHtml(String(f.properties.candidate_code ?? ""))}</span>
                <span style="color:var(--text-muted);">${escapeHtml(rejectedDate)}</span>
              </div>
              <div style="font-weight:600;color:var(--text-primary);margin-top:2px;">${escapeHtml(
                String(f.properties.name ?? "")
              )}</div>
              <div style="margin-top:5px;display:flex;flex-wrap:wrap;gap:4px;">
                ${reasons
                  .map(
                    (r) =>
                      `<span style="background:${isDark ? "rgba(244,63,94,0.18)" : "#fff1f2"};border:1px solid ${isDark ? "rgba(244,63,94,0.4)" : "#fecdd3"};color:${isDark ? "#fecdd3" : "#be123c"};padding:1px 5px;border-radius:3px;font-size:9px;font-family:monospace;">${escapeHtml(
                        r
                      )}</span>`
                  )
                  .join("")}
              </div>
              ${
                notes
                  ? `<div style="margin-top:5px;color:var(--text-secondary);font-size:10px;line-height:1.35;">${escapeHtml(
                      notes.slice(0, 140)
                    )}${notes.length > 140 ? "…" : ""}</div>`
                  : ""
              }
            </div>`
          );
        });
        el.addEventListener("mouseleave", hidePopup);
        el.addEventListener("click", (ev) => {
          if (modeRef.current !== "view") return;
          ev.stopPropagation();
          onSelectRef.current?.({
            layer: "graveyard_lots",
            entityId: String(f.properties.entity_id),
            properties: f.properties,
            lngLat: coords,
          });
        });
        markersRef.current.push(
          new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat(coords).addTo(map)
        );
      }
    }

    // 5. Active Candidates (colored by Decision Tier: Green / Amber / Red / Unscored)
    if (visibleLayers.active_candidates) {
      for (const f of featuresByLayer.active_candidates) {
        const coords = getPointCoords(f);
        if (!coords) continue;
        const tier = (f.properties.decision_tier as DecisionTier) ?? "UNSCORED";
        const fill = TIER_HEX[tier] ?? TIER_HEX.UNSCORED;
        const isSelected = String(f.properties.entity_id) === selectedEntityId;
        const scoreVal = f.properties.final_score ?? f.properties.provisional_score;
        const scoreLabel =
          typeof scoreVal === "number" ? String(Math.round(scoreVal)) : "—";
        const suffix = String(f.properties.candidate_code ?? "").split("-").pop() ?? "";

        const el = document.createElement("button");
        el.type = "button";
        el.setAttribute(
          "aria-label",
          `Candidate ${String(f.properties.candidate_code)} ${String(f.properties.name)} tier ${tier}`
        );
        el.style.cssText = `
          min-width:30px; height:30px; padding:0 6px; border-radius:999px;
          background:${fill}; border:2.5px solid #090d16; color:#090d16;
          font-size:11px; font-weight:800; font-family:ui-monospace,monospace;
          display:flex; align-items:center; justify-content:center; cursor:pointer;
          box-shadow:${
            isSelected
              ? `0 0 0 4px #ffffff, 0 4px 12px rgba(0,0,0,0.7)`
              : `0 0 0 1.5px rgba(255,255,255,0.65), 0 3px 10px rgba(0,0,0,0.65)`
          };
        `;
        el.textContent = scoreLabel !== "—" ? scoreLabel : suffix || "?";

        el.addEventListener("mouseenter", () => {
          const codeColor =
            tier === "GREEN"
              ? isDark
                ? "#34d399"
                : "#047857"
              : tier === "AMBER"
                ? isDark
                  ? "#fbbf24"
                  : "#b45309"
                : tier === "RED"
                  ? isDark
                    ? "#fb7185"
                    : "#be123c"
                  : isDark
                    ? "#94a3b8"
                    : "#475569";
          showPopup(
            coords,
            `<div style="font-size:11px;">
              <div style="display:flex;justify-content:space-between;gap:8px;font-size:10px;font-weight:700;">
                <span style="color:${codeColor};">${escapeHtml(
                  String(f.properties.candidate_code ?? "")
                )}</span>
                <span style="color:var(--text-muted);">${escapeHtml(tier)}</span>
              </div>
              <div style="font-weight:600;color:var(--text-primary);margin-top:2px;">${escapeHtml(
                String(f.properties.name ?? "")
              )}</div>
              <div style="color:var(--text-secondary);margin-top:4px;font-family:monospace;font-size:10px;">
                Score: ${
                  typeof scoreVal === "number" ? scoreVal.toFixed(1) : "Unscored"
                } (${Math.round(Number(f.properties.score_completeness_pct ?? 0))}%) · ${escapeHtml(
                  String(f.properties.stage ?? "")
                )}
              </div>
            </div>`
          );
        });
        el.addEventListener("mouseleave", hidePopup);
        el.addEventListener("click", (ev) => {
          if (modeRef.current !== "view") return;
          ev.stopPropagation();
          onSelectRef.current?.({
            layer: "active_candidates",
            entityId: String(f.properties.entity_id),
            properties: f.properties,
            lngLat: coords,
          });
        });

        markersRef.current.push(
          new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat(coords).addTo(map)
        );
      }
    }
  }, [featuresByLayer, visibleLayers, selectedEntityId, isDark]);

  // Sync live placement preview (Drop Pin or Create Ring)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    previewMarkerRef.current?.remove();
    previewMarkerRef.current = null;

    const updatePreviewShapes = () => {
      const src = map.getSource("voltbay-preview-shapes") as GeoJSONSource | undefined;
      if (!src) return;
      if (!preview || preview.mode !== "create_ring") {
        src.setData({ type: "FeatureCollection", features: [] });
        return;
      }
      const shapes: GeoJSON.Feature[] = [
        {
          type: "Feature",
          geometry: createGeodesicCircle(preview.lng, preview.lat, preview.radiusMeters ?? 750),
          properties: { kind: "ring" },
        },
      ];
      if (preview.bufferMeters && preview.bufferMeters > (preview.radiusMeters ?? 750)) {
        shapes.push({
          type: "Feature",
          geometry: createGeodesicCircle(preview.lng, preview.lat, preview.bufferMeters),
          properties: { kind: "buffer" },
        });
      }
      src.setData({ type: "FeatureCollection", features: shapes });
    };

    if (loadedRef.current) updatePreviewShapes();
    else map.once("load", updatePreviewShapes);

    if (preview) {
      const el = document.createElement("div");
      const previewColor =
        preview.mode === "create_ring"
          ? "#10b981"
          : preview.mode === "create_lead"
            ? "#0ea5e9"
            : "#f59e0b";
      el.style.cssText = `
        width:18px; height:18px; border-radius:999px;
        background:${previewColor};
        border:3px solid #ffffff;
        box-shadow:0 0 0 5px rgba(16,185,129,0.35), 0 4px 12px rgba(0,0,0,0.7);
      `;
      previewMarkerRef.current = new maplibregl.Marker({ element: el, anchor: "center" })
        .setLngLat([preview.lng, preview.lat])
        .addTo(map);
    }
  }, [preview]);

  // Fly to requested focusTarget
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusTarget) return;
    map.flyTo({
      center: [focusTarget.lng, focusTarget.lat],
      zoom: focusTarget.zoom ?? 14.5,
      duration: 750,
    });
  }, [focusTarget]);

  return <div ref={containerRef} className={className} />;
}
