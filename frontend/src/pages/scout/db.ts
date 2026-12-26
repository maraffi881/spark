import Dexie, { type Table } from "dexie";
import type { MediaTag } from "../../types/api";

export type LocalSyncStatus = "SAVED_OFFLINE" | "SYNCING" | "SYNCED" | "FAILED";

export type ScoutPhotoSlotTag = Extract<
  MediaTag,
  "STREET_ACCESS" | "LOT_INTERIOR" | "SKY_VIEW_SHADING" | "TRANSFORMER_POLE" | "NEIGHBORS"
>;

export interface LocalScoutPhoto {
  media_tag: ScoutPhotoSlotTag;
  blob: Blob;
  filename: string;
  mime_type: string;
  original_size_bytes: number;
  compressed_size_bytes: number;
  width: number;
  height: number;
  captured_at: string;
  exif_lat: number | null;
  exif_lng: number | null;
}

export interface LocalVoiceNote {
  blob: Blob;
  filename: string;
  mime_type: string;
  duration_sec: number;
  captured_at: string;
}

export interface ScoutQuickFields {
  landlord_name: string;
  landlord_phone: string;
  asking_rent_kes: string;
  estimated_sqm: string;
  quick_notes: string;
  knockout_flags: Record<string, boolean>;
}

export interface LocalScoutSubmission {
  client_local_id: string;
  sync_status: LocalSyncStatus;
  site_name: string;
  address_description: string;
  search_ring_id: string | null;
  search_ring_label: string | null;
  lat: number;
  lng: number;
  gps_accuracy_m: number | null;
  captured_offline_at: string;
  quick_fields: ScoutQuickFields;
  photos: Partial<Record<ScoutPhotoSlotTag, LocalScoutPhoto>>;
  voice_note: LocalVoiceNote | null;
  retry_count: number;
  last_error: string | null;
  server_submission_id: string | null;
  server_candidate_id: string | null;
  server_candidate_code: string | null;
  idempotent_replay: boolean;
  created_at: string;
  updated_at: string;
  synced_at: string | null;
}

export interface CachedSearchRing {
  id: string;
  ring_code: string;
  name: string;
  city_county: string;
  center_lat: number;
  center_lng: number;
  radius_meters: number;
  status: string;
  cached_at: string;
}

export class VoltBayScoutDatabase extends Dexie {
  submissions!: Table<LocalScoutSubmission, string>;
  cachedRings!: Table<CachedSearchRing, string>;

  constructor() {
    super("voltbay_scout_pwa_v1");
    this.version(1).stores({
      submissions: "client_local_id, sync_status, created_at, updated_at, search_ring_id",
      cachedRings: "id, ring_code, status",
    });
  }
}

export const scoutDb = new VoltBayScoutDatabase();

export function generateClientLocalId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  // Fallback RFC4122 v4 UUID
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export async function saveCachedRings(rings: Omit<CachedSearchRing, "cached_at">[]): Promise<void> {
  const now = new Date().toISOString();
  await scoutDb.transaction("rw", scoutDb.cachedRings, async () => {
    await scoutDb.cachedRings.clear();
    await scoutDb.cachedRings.bulkPut(rings.map((r) => ({ ...r, cached_at: now })));
  });
}

export async function getCachedRings(): Promise<CachedSearchRing[]> {
  return scoutDb.cachedRings.toArray();
}

export async function listLocalSubmissions(): Promise<LocalScoutSubmission[]> {
  return scoutDb.submissions.orderBy("created_at").reverse().toArray();
}

export async function upsertLocalSubmission(record: LocalScoutSubmission): Promise<void> {
  await scoutDb.submissions.put(record);
}

export async function deleteLocalSubmission(clientLocalId: string): Promise<void> {
  await scoutDb.submissions.delete(clientLocalId);
}
