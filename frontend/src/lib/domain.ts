import type {
  CandidateStage,
  DecisionTier,
  KnockoutRuleCode,
  RubricCategoryCode,
  RubricCriterionOut,
  SearchRingStatus,
  UserRole,
} from "../types/api";

export const NAIROBI_CENTER: [number, number] = [36.845, -1.26];
export const NAIROBI_DEFAULT_ZOOM = 11.4;

export function toNum(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

export function formatCurrency(
  amount: string | number | null | undefined,
  currency = "KES",
  compact = false
): string {
  const n = toNum(amount);
  if (n === null) return "—";
  if (compact) {
    const abs = Math.abs(n);
    const sign = n < 0 ? "-" : "";
    if (abs >= 1_000_000) {
      return `${sign}${currency === "USD" ? "$" : `${currency} `}${(abs / 1_000_000).toFixed(2)}M`;
    }
    if (abs >= 1_000) {
      return `${sign}${currency === "USD" ? "$" : `${currency} `}${(abs / 1_000).toFixed(0)}k`;
    }
  }
  if (currency === "USD") {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 0,
    }).format(n);
  }
  return `${currency} ${new Intl.NumberFormat("en-KE", {
    maximumFractionDigits: 0,
  }).format(n)}`;
}

export function formatDistance(meters: number | null | undefined): string {
  if (meters === null || meters === undefined || !Number.isFinite(meters)) return "—";
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(2)} km`;
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export const ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: "Admin / Leadership",
  ACQUISITION_MGR: "Acquisition Manager",
  FIELD_SCOUT: "Field Scout",
  ENGINEER: "Technical Engineer",
  LEGAL: "Legal & Permitting",
  VIEWER: "Investor (Read-Only)",
};

export const LINEAR_STAGES: { stage: CandidateStage; shortLabel: string; label: string }[] = [
  { stage: "DRAFT_INTAKE", shortLabel: "Draft", label: "Draft Intake" },
  { stage: "KNOCKOUT_REVIEW", shortLabel: "Knockouts", label: "Knockout Review" },
  { stage: "SCORING_FIRST_VISIT", shortLabel: "Scoring", label: "Scoring & First Visit" },
  { stage: "SHORTLISTED", shortLabel: "Shortlisted", label: "Shortlisted" },
  { stage: "LOI_SIGNED", shortLabel: "LOI", label: "LOI Signed" },
  { stage: "SITE_LOCKED_4A", shortLabel: "4A Lock", label: "4A Site Lock" },
  { stage: "RTB_NTP_4B", shortLabel: "4B RTB", label: "4B RTB / NTP" },
  { stage: "GRADUATED_TO_INVENTORY", shortLabel: "Inventory", label: "Graduated to Inventory" },
];

export const STAGE_LABELS: Record<CandidateStage, string> = {
  DRAFT_INTAKE: "Draft Intake",
  KNOCKOUT_REVIEW: "Knockout Review",
  SCORING_FIRST_VISIT: "Scoring (1st Visit)",
  SHORTLISTED: "Shortlisted",
  LOI_SIGNED: "LOI Signed",
  SITE_LOCKED_4A: "4A Site Lock",
  RTB_NTP_4B: "4B RTB / NTP",
  GRADUATED_TO_INVENTORY: "Inventory",
  RESERVE_BACKUP: "Reserve Backup",
  REJECTED_GRAVEYARD: "Graveyard",
};

export const ALLOWED_NEXT_STAGES: Record<CandidateStage, CandidateStage[]> = {
  DRAFT_INTAKE: ["KNOCKOUT_REVIEW"],
  KNOCKOUT_REVIEW: ["SCORING_FIRST_VISIT"],
  SCORING_FIRST_VISIT: ["SHORTLISTED", "RESERVE_BACKUP"],
  SHORTLISTED: ["LOI_SIGNED", "RESERVE_BACKUP"],
  LOI_SIGNED: ["SITE_LOCKED_4A", "RESERVE_BACKUP"],
  SITE_LOCKED_4A: ["RTB_NTP_4B"],
  RTB_NTP_4B: ["GRADUATED_TO_INVENTORY"],
  RESERVE_BACKUP: ["SHORTLISTED", "LOI_SIGNED"],
  GRADUATED_TO_INVENTORY: [],
  REJECTED_GRAVEYARD: [],
};

export const RING_STATUS_LABELS: Record<SearchRingStatus, string> = {
  PROPOSED: "Proposed",
  APPROVED: "Approved",
  SCOUTING: "Scouting",
  SITE_LOCKED: "Site Locked",
  FULFILLED: "Fulfilled",
  ON_HOLD: "On Hold",
  CANCELLED: "Cancelled",
};

export const RING_STATUS_COLORS: Record<SearchRingStatus, { stroke: string; fill: string }> = {
  PROPOSED: { stroke: "#f59e0b", fill: "#f59e0b" },
  APPROVED: { stroke: "#10b981", fill: "#10b981" },
  SCOUTING: { stroke: "#38bdf8", fill: "#38bdf8" },
  SITE_LOCKED: { stroke: "#6366f1", fill: "#6366f1" },
  FULFILLED: { stroke: "#14b8a6", fill: "#14b8a6" },
  ON_HOLD: { stroke: "#94a3b8", fill: "#94a3b8" },
  CANCELLED: { stroke: "#64748b", fill: "#64748b" },
};

export const TIER_HEX: Record<DecisionTier, string> = {
  GREEN: "#10b981",
  AMBER: "#f59e0b",
  RED: "#ef4444",
  UNSCORED: "#94a3b8",
};

export const KNOCKOUT_RULE_META: Record<
  KnockoutRuleCode,
  { title: string; description: string; target: string }
> = {
  TITLE_AUTHORITY: {
    title: "Title & Authority to Lease",
    description:
      "Landlord can prove legal ownership (Ardhisasa / title deed) or formal power of attorney to lease.",
    target: "Verified ownership or signed authority letter",
  },
  ROAD_RESERVE: {
    title: "No Road Reserve Encroachment",
    description:
      "Plot and proposed canopy footprint sit completely outside gazetted highway (KeNHA/KURA) or municipal road reserves.",
    target: "Clear setback from road reserve boundary",
  },
  HV_WAYLEAVE: {
    title: "No High-Voltage Wayleave",
    description:
      "Plot and solar canopy zone do not sit beneath KPLC high-voltage power lines or utility wayleaves.",
    target: "Zero overhead HV conductor encroachment",
  },
  MIN_FOOTPRINT_250SQM: {
    title: "Minimum Usable Footprint (≥ 250 m²)",
    description:
      "Clear usable area is at least 250 m² (target 350–500 m²) for charging bays, inverter/BESS cabinet, Pumzika Zone café, repair bay, and 3-wheeler turning.",
    target: "≥ 250 m² contiguous clear space",
  },
  SEVERE_FLOOD_RISK: {
    title: "No Severe Flood / Wetland Risk",
    description:
      "Plot is not inside a low-lying stormwater drainage basin, riparian buffer, or seasonal wetland.",
    target: "Positive stormwater drainage away from electrical gear",
  },
  PERMANENT_SHADING_25PCT: {
    title: "No Permanent Shading (>25% Peak Sun)",
    description:
      "Existing or approved adjacent structures do not shade >25% of peak solar window (09:00–15:00).",
    target: "≥ 75% unobstructed solar canopy harvest",
  },
  NO_SUBLETTING_COMMERCIAL: {
    title: "Commercial EV & Ecosystem Sub-Letting Allowed",
    description:
      "Zoning and landlord allow commercial EV charging plus sub-letting space to Pumzika Zone micro-tenants (café, bike repair, shower).",
    target: "Commercial use + micro-tenant sub-letting clause permitted",
  },
};

export const STANDARD_GRAVEYARD_REASON_CODES: { code: string; label: string }[] = [
  { code: "RENT_TOO_HIGH", label: "Rent Too High" },
  { code: "TITLE_UNCLEAR", label: "Title / Authority Unclear" },
  { code: "SEVERE_FLOOD_RISK", label: "Flood / Drainage Basin" },
  { code: "ROAD_RESERVE", label: "Road Reserve Encroachment" },
  { code: "HV_WAYLEAVE", label: "HV Power Line Wayleave" },
  { code: "TRANSFORMER_OVERLOADED", label: "KPLC Transformer Overloaded / Far" },
  { code: "PERMANENT_SHADING", label: "Excessive Permanent Shading" },
  { code: "FOOTPRINT_TOO_SMALL", label: "Usable Area < 250 m²" },
  { code: "NO_SUBLETTING", label: "No Sub-Letting / Zoning Restriction" },
  { code: "RED_SCORE_BELOW_65", label: "Rubric Score < 65 (Red Tier)" },
  { code: "LANDLORD_WALKED", label: "Landlord Negotiation Failed" },
];

export const RUBRIC_CATEGORY_META: Record<
  RubricCategoryCode,
  { letter: string; label: string; targetWeight: number; accent: string }
> = {
  DEMAND_ACCESS: {
    letter: "A",
    label: "Rider Demand & Access",
    targetWeight: 30,
    accent: "text-emerald-700 dark:text-emerald-400",
  },
  SOLAR_FOOTPRINT: {
    letter: "B",
    label: "Solar & Physical Footprint",
    targetWeight: 25,
    accent: "text-amber-700 dark:text-amber-400",
  },
  GRID_UTILITY: {
    letter: "C",
    label: "Grid & Utility Readiness",
    targetWeight: 20,
    accent: "text-sky-700 dark:text-sky-400",
  },
  COMMERCIAL_LEGAL: {
    letter: "D",
    label: "Commercial & Legal Terms",
    targetWeight: 15,
    accent: "text-cyan-700 dark:text-cyan-400",
  },
  ECOSYSTEM_PARTNER: {
    letter: "E",
    label: "Ecosystem Partner Viability",
    targetWeight: 10,
    accent: "text-teal-700 dark:text-teal-400",
  },
};

export const RUBRIC_CATEGORY_ORDER: RubricCategoryCode[] = [
  "DEMAND_ACCESS",
  "SOLAR_FOOTPRINT",
  "GRID_UTILITY",
  "COMMERCIAL_LEGAL",
  "ECOSYSTEM_PARTNER",
];

/**
 * Deterministic client-side score preview matching backend scoring.py formula:
 * Provisional = 100 * sum((s_i / 5) * w_i) / sum(w_i_scored)
 * Final = Provisional when completeness == 100%
 */
export function computeScorePreview(
  criteria: RubricCriterionOut[],
  scoreMap: Record<string, number>,
  greenThreshold = 80,
  amberThreshold = 65
): {
  scoredCount: number;
  totalCount: number;
  completenessPct: number;
  provisionalScore: number | null;
  finalScore: number | null;
  tier: DecisionTier;
  categoryTotals: Record<
    RubricCategoryCode,
    { earned: number; maxScored: number; maxCategory: number }
  >;
} {
  const categoryTotals: Record<
    RubricCategoryCode,
    { earned: number; maxScored: number; maxCategory: number }
  > = {
    DEMAND_ACCESS: { earned: 0, maxScored: 0, maxCategory: 0 },
    SOLAR_FOOTPRINT: { earned: 0, maxScored: 0, maxCategory: 0 },
    GRID_UTILITY: { earned: 0, maxScored: 0, maxCategory: 0 },
    COMMERCIAL_LEGAL: { earned: 0, maxScored: 0, maxCategory: 0 },
    ECOSYSTEM_PARTNER: { earned: 0, maxScored: 0, maxCategory: 0 },
  };

  let totalWeight = 0;
  let scoredWeight = 0;
  let weightedSum = 0;
  let scoredCount = 0;

  for (const crit of criteria) {
    const w = toNum(crit.weight_points) ?? 0;
    totalWeight += w;
    categoryTotals[crit.category_code].maxCategory += w;
    const s = scoreMap[crit.id];
    if (s !== undefined && s >= 1 && s <= 5) {
      scoredCount += 1;
      scoredWeight += w;
      const pts = (s / 5) * w;
      weightedSum += pts;
      categoryTotals[crit.category_code].earned += pts;
      categoryTotals[crit.category_code].maxScored += w;
    }
  }

  const completenessPct = totalWeight > 0 ? Math.round((scoredWeight / totalWeight) * 10000) / 100 : 0;
  if (scoredWeight === 0) {
    return {
      scoredCount: 0,
      totalCount: criteria.length,
      completenessPct: 0,
      provisionalScore: null,
      finalScore: null,
      tier: "UNSCORED",
      categoryTotals,
    };
  }

  const provisionalScore = Math.round(((100 * weightedSum) / scoredWeight) * 100) / 100;
  const finalScore = completenessPct >= 99.99 ? provisionalScore : null;
  const evalScore = finalScore ?? provisionalScore;
  const tier: DecisionTier =
    evalScore >= greenThreshold ? "GREEN" : evalScore >= amberThreshold ? "AMBER" : "RED";

  return {
    scoredCount,
    totalCount: criteria.length,
    completenessPct,
    provisionalScore,
    finalScore,
    tier,
    categoryTotals,
  };
}

/**
 * Create a true-scale geodesic circle polygon (GeoJSON Polygon) around [lng, lat] with radiusMeters.
 */
export function createGeodesicCircle(
  centerLng: number,
  centerLat: number,
  radiusMeters: number,
  steps = 64
): { type: "Polygon"; coordinates: number[][][] } {
  const earthRadius = 6371008.8;
  const latRad = (centerLat * Math.PI) / 180;
  const lngRad = (centerLng * Math.PI) / 180;
  const angDist = radiusMeters / earthRadius;

  const coords: number[][] = [];
  for (let i = 0; i <= steps; i++) {
    const bearing = (i * 2 * Math.PI) / steps;
    const destLat = Math.asin(
      Math.sin(latRad) * Math.cos(angDist) +
        Math.cos(latRad) * Math.sin(angDist) * Math.cos(bearing)
    );
    const destLng =
      lngRad +
      Math.atan2(
        Math.sin(bearing) * Math.sin(angDist) * Math.cos(latRad),
        Math.cos(angDist) - Math.sin(latRad) * Math.sin(destLat)
      );
    coords.push([(destLng * 180) / Math.PI, (destLat * 180) / Math.PI]);
  }
  return {
    type: "Polygon",
    coordinates: [coords],
  };
}

/**
 * Great-circle Haversine distance in meters between two WGS84 coordinates.
 */
export function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371008.8;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function maskLandlordPii(
  value: string | null | undefined,
  isViewer: boolean,
  fallbackLabel = "Restricted (Investor View)"
): string {
  if (!value) return "—";
  if (isViewer) return fallbackLabel;
  return value;
}

// ---------------------------------------------------------------------------
// Phase 4 Labels & Display Metadata
// ---------------------------------------------------------------------------

export const MEDIA_TAG_META: Record<
  import("../types/api").MediaTag,
  { label: string; group: "DOC" | "PHOTO" }
> = {
  TITLE_DOC: { label: "Title / Ardhisasa Doc", group: "DOC" },
  LEASE_PDF: { label: "LOI / Lease PDF", group: "DOC" },
  PERMIT_PDF: { label: "Permit / Certificate", group: "DOC" },
  TSS_DRAWING: { label: "TSS Drawing / CAD", group: "DOC" },
  OTHER: { label: "Other Document", group: "DOC" },
  STREET_ACCESS: { label: "Street Access Photo", group: "PHOTO" },
  LOT_INTERIOR: { label: "Lot Interior Photo", group: "PHOTO" },
  SKY_VIEW_SHADING: { label: "Sky View / Shading", group: "PHOTO" },
  TRANSFORMER_POLE: { label: "Transformer / Pole", group: "PHOTO" },
  NEIGHBORS: { label: "Neighboring Buildings", group: "PHOTO" },
};

export const SOIL_TYPE_LABELS: Record<import("../types/api").SoilType, string> = {
  PAVED: "Paved / Asphalt / Concrete",
  COMPACTED_MURRAM: "Compacted Murram / Gravel",
  RED_SOIL: "Red Soil (Nairobi Standard)",
  ROCKY: "Rocky / Outcrop",
  BLACK_COTTON: "Black Cotton Soil (High Civil Risk)",
};

export const TSS_STATUS_LABELS: Record<import("../types/api").TssStatus, string> = {
  SCHEDULED: "Scheduled",
  IN_PROGRESS: "In Progress",
  SUBMITTED: "Submitted for Review",
  APPROVED: "Approved",
  FAILED_TECHNICAL: "Failed Technical",
};

export const CONTRACT_TYPE_LABELS: Record<import("../types/api").ContractType, string> = {
  LOI: "Letter of Intent (LOI)",
  CONDITIONAL_LEASE: "Conditional Lease",
  FULL_LEASE: "Full Active Lease",
  HOST_SITE_REV_SHARE: "Host-Site Rev Share",
};

export const CONTRACT_STATUS_LABELS: Record<import("../types/api").ContractStatus, string> = {
  DRAFT: "Draft",
  IN_NEGOTIATION: "In Negotiation",
  SIGNED_CONDITIONAL: "Signed (Conditional)",
  ACTIVE: "Active",
  EXPIRED: "Expired",
  TERMINATED: "Terminated",
};

export const CLAUSE_WARNING_LABELS: Record<string, string> = {
  MISSING_PERMIT_ESCAPE_CLAUSE: "Missing Permit / KPLC Escape Clause",
  MISSING_ECOSYSTEM_SUBLETTING: "Missing Pumzika Zone Sub-Letting Clause",
  MISSING_EQUIPMENT_REMOVAL_RIGHT: "Missing Equipment Removal Right",
};

export const PERMIT_CATEGORY_LABELS: Record<import("../types/api").PermitCategory, string> = {
  DSO_GRID_INTERCONNECTION: "KPLC Grid Interconnection (DSO)",
  ENERGY_REGULATOR_EPRA: "EPRA EV Charging Authorization",
  ENVIRONMENTAL_NEMA: "NEMA Environmental / SPR Approval",
  COUNTY_ZONING_CHANGE_OF_USER: "County Zoning / Change of User",
  COUNTY_BUILDING_CANOPY: "County Building & Canopy Plan",
  COUNTY_SBP: "County Single Business Permit (SBP)",
  PUBLIC_HEALTH_CAFE_SHOWER: "Public Health (Pumzika Zone Café / Shower)",
  FIRE_SAFETY_BATTERY: "Fire Safety (Lithium Charging)",
  WAYLEAVE_TRENCHING: "Wayleave / Trenching Permit",
};

export const PERMIT_STATUS_LABELS: Record<import("../types/api").PermitStatus, string> = {
  NOT_STARTED: "Not Started",
  DOCS_PREPARING: "Docs Preparing",
  SUBMITTED: "Submitted",
  INSPECTION_SCHEDULED: "Inspection Scheduled",
  QUOTED_AWAITING_PAYMENT: "Quoted — Awaiting Payment",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  BLOCKED: "Blocked",
};

export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
