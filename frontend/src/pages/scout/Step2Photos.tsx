import { useEffect, useMemo, useState } from "react";
import { Camera, CheckCircle2, Loader2, MapPin, Trash2 } from "lucide-react";
import type { LocalScoutPhoto, ScoutPhotoSlotTag } from "./db";
import { compressScoutPhoto, formatBytes } from "./imageCompression";

export interface PhotoSlotSpec {
  tag: ScoutPhotoSlotTag;
  label: string;
  guidance: string;
}

export const SCOUT_PHOTO_SLOTS: PhotoSlotSpec[] = [
  {
    tag: "STREET_ACCESS",
    label: "1. Street Access",
    guidance: "Road entrance, visibility & 3-wheeler turning access",
  },
  {
    tag: "LOT_INTERIOR",
    label: "2. Lot Interior",
    guidance: "Full ground surface, slope, drainage & clear width",
  },
  {
    tag: "SKY_VIEW_SHADING",
    label: "3. Sky View / Shading",
    guidance: "Point up to check trees & tall buildings blocking sun",
  },
  {
    tag: "TRANSFORMER_POLE",
    label: "4. Nearest Transformer Pole",
    guidance: "Nearest KPLC 3-phase lines & transformer pole tag",
  },
  {
    tag: "NEIGHBORS",
    label: "5. Neighboring Buildings",
    guidance: "Adjacent shops, walls, lighting & security context",
  },
];

interface Step2PhotosProps {
  photos: Partial<Record<ScoutPhotoSlotTag, LocalScoutPhoto>>;
  gpsLat: number | null;
  gpsLng: number | null;
  onPhotoCaptured: (tag: ScoutPhotoSlotTag, photo: LocalScoutPhoto) => void;
  onPhotoRemoved: (tag: ScoutPhotoSlotTag) => void;
}

export function Step2Photos({
  photos,
  gpsLat,
  gpsLng,
  onPhotoCaptured,
  onPhotoRemoved,
}: Step2PhotosProps) {
  const [compressingTag, setCompressingTag] = useState<ScoutPhotoSlotTag | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Create object URLs for thumbnails and revoke on unmount/change
  const previewUrls = useMemo(() => {
    const map: Partial<Record<ScoutPhotoSlotTag, string>> = {};
    for (const slot of SCOUT_PHOTO_SLOTS) {
      const p = photos[slot.tag];
      if (p) {
        map[slot.tag] = URL.createObjectURL(p.blob);
      }
    }
    return map;
  }, [photos]);

  useEffect(() => {
    return () => {
      Object.values(previewUrls).forEach((url) => {
        if (url) URL.revokeObjectURL(url);
      });
    };
  }, [previewUrls]);

  const capturedCount = SCOUT_PHOTO_SLOTS.filter((s) => Boolean(photos[s.tag])).length;

  const handleFileChange = async (
    tag: ScoutPhotoSlotTag,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setCompressingTag(tag);
    setErrorMsg(null);
    try {
      const compressed = await compressScoutPhoto(file, tag, { lat: gpsLat, lng: gpsLng });
      onPhotoCaptured(tag, compressed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to process photo");
    } finally {
      setCompressingTag(null);
    }
  };

  return (
    <div className="space-y-4">
      <section className="rounded-xl border-2 border-edge-strong bg-surface p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              Step 2 · Standardized Photos
            </p>
            <h2 className="mt-0.5 text-lg font-bold text-primary">5 Labeled Site Photos</h2>
            <p className="mt-0.5 text-xs text-secondary">
              Auto-compressed to ~1600px JPEG for 3G uploads while preserving GPS lock.
            </p>
          </div>
          <span
            className={`shrink-0 rounded-full px-3 py-1 font-mono text-sm font-extrabold ${
              capturedCount === 5
                ? "bg-emerald-400 text-slate-950"
                : "bg-surface-subtle text-emerald-800 dark:text-emerald-300 ring-1 ring-emerald-500/40"
            }`}
          >
            {capturedCount} / 5
          </span>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="mt-3 rounded-lg border-2 border-rose-500 bg-rose-50 dark:bg-rose-950/70 px-3 py-2 text-xs text-rose-800 dark:text-rose-100"
          >
            {errorMsg}
          </div>
        )}

        <div className="mt-4 space-y-3">
          {SCOUT_PHOTO_SLOTS.map((slot) => {
            const photo = photos[slot.tag];
            const previewUrl = previewUrls[slot.tag];
            const isBusy = compressingTag === slot.tag;
            const inputId = `photo-slot-${slot.tag}`;

            return (
              <div
                key={slot.tag}
                className={`rounded-xl border-2 p-3.5 transition ${
                  photo
                    ? "border-emerald-300 dark:border-emerald-500/80 bg-emerald-50 dark:bg-emerald-950/25"
                    : "border-edge-strong bg-surface-input"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      {photo ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
                      ) : (
                        <Camera className="h-4 w-4 shrink-0 text-muted" />
                      )}
                      <h3 className="text-sm font-bold text-primary">{slot.label}</h3>
                    </div>
                    <p className="mt-0.5 text-xs text-secondary">{slot.guidance}</p>

                    {photo && (
                      <div className="mt-2 flex flex-wrap items-center gap-2 font-mono text-[11px] text-secondary">
                        <span className="rounded bg-surface px-2 py-0.5 text-emerald-800 dark:text-emerald-300">
                          {formatBytes(photo.original_size_bytes)} →{" "}
                          {formatBytes(photo.compressed_size_bytes)}
                        </span>
                        {photo.width > 0 && (
                          <span className="rounded bg-surface px-2 py-0.5">
                            {photo.width}×{photo.height}
                          </span>
                        )}
                        {photo.exif_lat !== null && (
                          <span className="inline-flex items-center gap-1 rounded bg-surface px-2 py-0.5 text-sky-800 dark:text-sky-300">
                            <MapPin className="h-3 w-3" />
                            GPS tagged
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {previewUrl && (
                    <img
                      src={previewUrl}
                      alt={slot.label}
                      className="h-16 w-16 shrink-0 rounded-lg border border-edge-strong object-cover"
                    />
                  )}
                </div>

                <div className="mt-3 flex items-center gap-2">
                  <label
                    htmlFor={inputId}
                    className={`flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg px-3 text-xs font-extrabold transition ${
                      photo
                        ? "border border-edge-strong bg-surface text-primary hover:bg-surface-hover"
                        : "bg-emerald-500 text-slate-950 hover:bg-emerald-400"
                    }`}
                  >
                    {isBusy ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Compressing...
                      </>
                    ) : (
                      <>
                        <Camera className="h-4 w-4" />
                        {photo ? "Retake Photo" : `Capture ${slot.label.replace(/^\d+\.\s*/, "")}`}
                      </>
                    )}
                  </label>
                  <input
                    id={inputId}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={(e) => void handleFileChange(slot.tag, e)}
                    className="sr-only"
                    aria-label={slot.label}
                  />

                  {photo && (
                    <button
                      type="button"
                      onClick={() => onPhotoRemoved(slot.tag)}
                      aria-label={`Remove ${slot.label} photo`}
                      className="flex min-h-11 items-center justify-center rounded-lg border border-rose-300 dark:border-rose-500/50 bg-rose-50 dark:bg-rose-950/50 px-3 text-rose-800 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-900/60"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
