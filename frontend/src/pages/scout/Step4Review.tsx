import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  CloudUpload,
  HardDrive,
  Loader2,
  MapPin,
  Mic,
} from "lucide-react";
import type { LocalScoutPhoto, LocalVoiceNote, ScoutPhotoSlotTag, ScoutQuickFields } from "./db";
import type { GpsLockState } from "./Step1GpsRing";
import { SCOUT_PHOTO_SLOTS } from "./Step2Photos";
import { QUICK_KNOCKOUT_FLAGS } from "./Step3VoiceNotes";

interface Step4ReviewProps {
  clientLocalId: string;
  isOnline: boolean;
  submitting: boolean;
  siteName: string;
  addressDescription: string;
  selectedRingLabel: string | null;
  gps: GpsLockState;
  photos: Partial<Record<ScoutPhotoSlotTag, LocalScoutPhoto>>;
  voiceNote: LocalVoiceNote | null;
  quickFields: ScoutQuickFields;
  onSaveOfflineOnly: () => Promise<void>;
  onSubmitAndSync: () => Promise<void>;
}

export function Step4Review({
  clientLocalId,
  isOnline,
  submitting,
  siteName,
  addressDescription,
  selectedRingLabel,
  gps,
  photos,
  voiceNote,
  quickFields,
  onSaveOfflineOnly,
  onSubmitAndSync,
}: Step4ReviewProps) {
  const missingPhotos = SCOUT_PHOTO_SLOTS.filter((slot) => !photos[slot.tag]);
  const flaggedRisks = QUICK_KNOCKOUT_FLAGS.filter(
    (f) => quickFields.knockout_flags[f.code]
  );

  return (
    <div className="space-y-4">
      <section className="rounded-xl border-2 border-edge-strong bg-surface p-4">
        <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
          Step 4 · Review &amp; Queue
        </p>
        <h2 className="mt-0.5 text-lg font-bold text-primary">Confirm Field Submission</h2>
        <p className="mt-1 font-mono text-[11px] text-secondary">
          Idempotency Key: <span className="text-emerald-800 dark:text-emerald-300">{clientLocalId}</span>
        </p>

        {/* GPS & Ring Summary */}
        <div className="mt-4 space-y-2 rounded-lg border border-edge-strong bg-surface-input p-3.5 text-xs">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-sm font-bold text-primary">{siteName || "Unnamed Scout Pin"}</p>
              {addressDescription && (
                <p className="mt-0.5 text-secondary">{addressDescription}</p>
              )}
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 rounded bg-surface-subtle px-2 py-0.5 font-mono text-[11px] text-emerald-800 dark:text-emerald-300">
              <MapPin className="h-3 w-3" />±{gps.accuracyM?.toFixed(1) ?? "—"} m
            </span>
          </div>
          <p className="font-mono text-[11px] text-secondary">
            GPS: {gps.lat?.toFixed(6)}, {gps.lng?.toFixed(6)}
          </p>
          <p className="text-secondary">
            Search Ring:{" "}
            <strong className="text-primary">
              {selectedRingLabel ?? "Auto-assign nearest active ring on sync"}
            </strong>
          </p>
        </div>

        {/* Photos Summary */}
        <div className="mt-3 rounded-lg border border-edge-strong bg-surface-input p-3.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-bold text-primary">
              <Camera className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
              Site Photos Captured
            </span>
            <span className="font-mono font-bold text-emerald-800 dark:text-emerald-300">
              {5 - missingPhotos.length} / 5
            </span>
          </div>

          {missingPhotos.length > 0 ? (
            <div className="mt-2 rounded border border-amber-300 dark:border-amber-500/50 bg-amber-50 dark:bg-amber-950/50 px-2.5 py-2 text-[11px] text-amber-900 dark:text-amber-100">
              <div className="flex items-center gap-1.5 font-bold">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-700 dark:text-amber-400" />
                Missing slots will be flagged on submission:
              </div>
              <p className="mt-0.5">{missingPhotos.map((m) => m.label).join(", ")}</p>
            </div>
          ) : (
            <p className="mt-1.5 inline-flex items-center gap-1 text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              All 5 standardized photo slots captured and compressed.
            </p>
          )}
        </div>

        {/* Voice Note & Quick Fields Summary */}
        <div className="mt-3 space-y-2 rounded-lg border border-edge-strong bg-surface-input p-3.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-bold text-primary">
              <Mic className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
              Voice Memo &amp; Quick Fields
            </span>
            <span className="font-mono text-[11px] text-secondary">
              {voiceNote ? `${voiceNote.duration_sec}s recorded` : "No audio"}
            </span>
          </div>

          <dl className="grid grid-cols-2 gap-2 pt-1 text-[11px]">
            <div>
              <dt className="text-muted">Landlord</dt>
              <dd className="font-semibold text-primary">{quickFields.landlord_name || "—"}</dd>
            </div>
            <div>
              <dt className="text-muted">Phone</dt>
              <dd className="font-mono text-primary">{quickFields.landlord_phone || "—"}</dd>
            </div>
            <div>
              <dt className="text-muted">Asking Rent</dt>
              <dd className="font-mono text-primary">
                {quickFields.asking_rent_kes
                  ? `KES ${Number(quickFields.asking_rent_kes).toLocaleString()}/mo`
                  : "—"}
              </dd>
            </div>
            <div>
              <dt className="text-muted">Rough Area</dt>
              <dd className="font-mono text-primary">
                {quickFields.estimated_sqm ? `${quickFields.estimated_sqm} m²` : "—"}
              </dd>
            </div>
          </dl>

          {quickFields.quick_notes && (
            <p className="border-t border-edge pt-2 text-primary">
              {quickFields.quick_notes}
            </p>
          )}

          {flaggedRisks.length > 0 && (
            <div className="flex flex-wrap gap-1.5 border-t border-edge pt-2">
              {flaggedRisks.map((flag) => (
                <span
                  key={flag.code}
                  className="rounded bg-rose-600/90 px-2 py-0.5 text-[11px] font-bold text-white"
                >
                  ⚑ {flag.label}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Submit / Offline Queue Actions */}
        <div className="mt-5 space-y-2.5">
          {isOnline ? (
            <>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void onSubmitAndSync()}
                className="flex min-h-14 w-full items-center justify-center gap-2.5 rounded-xl bg-emerald-500 px-4 py-3 text-base font-extrabold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" />
                    Saving &amp; Syncing...
                  </>
                ) : (
                  <>
                    <CloudUpload className="h-5 w-5" />
                    Submit &amp; Sync Now
                  </>
                )}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void onSaveOfflineOnly()}
                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border-2 border-edge-strong bg-surface-input px-4 py-2.5 text-sm font-bold text-primary hover:border-edge-strong disabled:opacity-60"
              >
                <HardDrive className="h-4 w-4 text-amber-700 dark:text-amber-400" />
                Save to Offline Queue (Sync Later)
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={submitting}
              onClick={() => void onSaveOfflineOnly()}
              className="flex min-h-14 w-full items-center justify-center gap-2.5 rounded-xl bg-amber-400 px-4 py-3 text-base font-extrabold text-slate-950 hover:bg-amber-300 disabled:opacity-60"
            >
              <HardDrive className="h-5 w-5" />
              Save Offline (Auto-Sync When Online)
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
