import { api } from "../../lib/api";
import type { AppMode } from "../../types/api";
import type { ScoutPhotoSlotTag, LocalScoutSubmission } from "./db";
import { listLocalSubmissions, scoutDb } from "./db";

const PHOTO_SLOT_ORDER: ScoutPhotoSlotTag[] = [
  "STREET_ACCESS",
  "LOT_INTERIOR",
  "SKY_VIEW_SHADING",
  "TRANSFORMER_POLE",
  "NEIGHBORS",
];

const inFlightSyncs = new Set<string>();

function parseOptionalNumber(raw: string): number | null {
  const cleaned = raw.replace(/,/g, "").trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * Sync a single queued submission from IndexedDB to POST /api/v1/scout/submissions.
 * Safe to retry infinitely: keyed idempotently on (submitted_by, client_local_id).
 */
export async function syncLocalSubmission(
  clientLocalId: string
): Promise<LocalScoutSubmission | null> {
  if (inFlightSyncs.has(clientLocalId)) {
    return (await scoutDb.submissions.get(clientLocalId)) ?? null;
  }
  const existing = await scoutDb.submissions.get(clientLocalId);
  if (!existing) return null;
  if (existing.sync_status === "SYNCED") return existing;

  inFlightSyncs.add(clientLocalId);
  const syncingRecord: LocalScoutSubmission = {
    ...existing,
    sync_status: "SYNCING",
    last_error: null,
    updated_at: new Date().toISOString(),
  };
  await scoutDb.submissions.put(syncingRecord);

  try {
    const photosList: { file: File; media_tag: ScoutPhotoSlotTag; captured_at: string; exif_lat: number | null; exif_lng: number | null }[] = [];
    for (const tag of PHOTO_SLOT_ORDER) {
      const p = existing.photos[tag];
      if (p) {
        const file = new File([p.blob], p.filename, { type: p.mime_type });
        photosList.push({
          file,
          media_tag: tag,
          captured_at: p.captured_at,
          exif_lat: p.exif_lat,
          exif_lng: p.exif_lng,
        });
      }
    }

    const voiceFile = existing.voice_note
      ? new File([existing.voice_note.blob], existing.voice_note.filename, {
          type: existing.voice_note.mime_type,
        })
      : null;

    const payload = {
      client_local_id: existing.client_local_id,
      search_ring_id: existing.search_ring_id,
      name: existing.site_name.trim() || null,
      address_description: existing.address_description.trim() || null,
      lat: existing.lat,
      lng: existing.lng,
      gps_accuracy_m: existing.gps_accuracy_m,
      captured_offline_at: existing.captured_offline_at,
      channel: "MOBILE_PWA" as const,
      landlord_name: existing.quick_fields.landlord_name.trim() || null,
      landlord_phone: existing.quick_fields.landlord_phone.trim() || null,
      asking_rent_kes: parseOptionalNumber(existing.quick_fields.asking_rent_kes),
      estimated_sqm: parseOptionalNumber(existing.quick_fields.estimated_sqm),
      quick_notes: existing.quick_fields.quick_notes.trim() || null,
      knockout_flags: existing.quick_fields.knockout_flags,
      photo_metadata: photosList.map((p) => ({
        media_tag: p.media_tag,
        captured_at: p.captured_at,
        exif_lat: p.exif_lat,
        exif_lng: p.exif_lng,
      })),
    };

    const res = await api.submitScoutSubmission({
      payload,
      photos: photosList.map((p) => p.file),
      voiceNote: voiceFile,
      appMode: existing.app_mode ?? "live",
    });

    const syncedRecord: LocalScoutSubmission = {
      ...existing,
      sync_status: "SYNCED",
      last_error: null,
      server_submission_id: res.submission.id,
      server_candidate_id: res.candidate.id,
      server_candidate_code: res.candidate.candidate_code,
      idempotent_replay: res.idempotent_replay,
      synced_at: res.submission.synced_at,
      updated_at: new Date().toISOString(),
    };
    await scoutDb.submissions.put(syncedRecord);
    return syncedRecord;
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : typeof navigator !== "undefined" && !navigator.onLine
          ? "Device is offline. Saved locally for retry."
          : "Network or server error during sync";

    const failedRecord: LocalScoutSubmission = {
      ...existing,
      sync_status:
        typeof navigator !== "undefined" && !navigator.onLine ? "SAVED_OFFLINE" : "FAILED",
      retry_count: existing.retry_count + 1,
      last_error: message,
      updated_at: new Date().toISOString(),
    };
    await scoutDb.submissions.put(failedRecord);
    return failedRecord;
  } finally {
    inFlightSyncs.delete(clientLocalId);
  }
}

export async function syncAllPendingSubmissions(mode?: AppMode): Promise<{
  attempted: number;
  synced: number;
  failed: number;
}> {
  const all = await listLocalSubmissions(mode);
  const pending = all.filter(
    (item) => item.sync_status === "SAVED_OFFLINE" || item.sync_status === "FAILED"
  );
  let synced = 0;
  let failed = 0;

  for (const item of pending) {
    const updated = await syncLocalSubmission(item.client_local_id);
    if (updated?.sync_status === "SYNCED") {
      synced += 1;
    } else {
      failed += 1;
    }
  }

  return { attempted: pending.length, synced, failed };
}
