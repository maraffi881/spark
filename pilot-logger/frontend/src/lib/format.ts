export const EAT_TIMEZONE = "Africa/Nairobi";

export function formatKES(value: number | null | undefined, decimals = 0): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return `KES ${value.toLocaleString("en-KE", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatKESCompact(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(1)}k`;
  return `${sign}${abs.toFixed(0)}`;
}

export function formatUSD(value: number | null | undefined, decimals = 2): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  const sign = value < 0 ? "-" : "";
  return `${sign}$${Math.abs(value).toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatNumber(value: number | null | undefined, decimals = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return value.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatPct(value: number | null | undefined, decimals = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return `${value.toFixed(decimals)}%`;
}

export function formatEATTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-KE", {
    timeZone: EAT_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

export function formatEATDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-KE", {
    timeZone: EAT_TIMEZONE,
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

export function formatShortDate(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
  }).format(dt);
}

/** Today's YYYY-MM-DD in Nairobi (EAT, UTC+3) */
export function todayEAT(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: EAT_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === "year")?.value ?? "2026";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${y}-${m}-${d}`;
}

export function daysAgoEAT(days: number): string {
  const today = todayEAT();
  const [y, m, d] = today.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d - days));
  return dt.toISOString().slice(0, 10);
}

/** Returns current local EAT time formatted for <input type="datetime-local"> */
export function nowEATInput(): string {
  const dt = new Date(Date.now() + 3 * 60 * 60 * 1000);
  return dt.toISOString().slice(0, 16);
}

/** Converts an EAT datetime-local string ("YYYY-MM-DDTHH:mm") to UTC ISO string */
export function eatInputToUTCISO(eatLocal: string): string {
  return new Date(`${eatLocal}:00+03:00`).toISOString();
}

export function elapsedMinutes(startIso: string, nowMs = Date.now()): number {
  const diff = nowMs - new Date(startIso).getTime();
  return Math.max(0, Math.round(diff / 60000));
}

export function formatDuration(minutes: number): string {
  const m = Math.round(minutes);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem === 0 ? `${h}h` : `${h}h ${rem}m`;
}

export function formatMonthLabel(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, 1));
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    year: "numeric",
  }).format(dt);
}

export const BIKE_MODELS = [
  "Roam Air",
  "Spiro EK1",
  "Ampersand",
  "Arc Ride",
  "BasiGo E-Boda",
  "Other",
];

export const BATTERY_MODELS = [
  "2.2 kWh LFP",
  "Dual 2.2 kWh",
  "3.24 kWh Li-ion",
  "2.4 kWh LFP",
  "2.6 kWh Li-ion",
  "2.8 kWh LFP",
  "Other",
];

export const EXPENSE_CATEGORY_OPTIONS: { value: string; label: string }[] = [
  { value: "ATTENDANT_WAGES", label: "Attendant Wages" },
  { value: "SITE_RENT", label: "Site / School Rent" },
  { value: "SECURITY", label: "Security" },
  { value: "INTERNET", label: "Internet / Wi-Fi" },
  { value: "MAINTENANCE", label: "Charger & Site Maintenance" },
  { value: "CLEANING_WATER", label: "Cleaning & Water" },
  { value: "GENERATOR_BACKUP", label: "Generator / Backup Fuel" },
  { value: "CONSUMABLES", label: "Consumables & Signage" },
  { value: "OTHER", label: "Other Operating Cost" },
];
