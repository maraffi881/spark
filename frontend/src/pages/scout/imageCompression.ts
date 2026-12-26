import type { LocalScoutPhoto, ScoutPhotoSlotTag } from "./db";

const DEFAULT_MAX_DIMENSION = 1600;
const DEFAULT_JPEG_QUALITY = 0.8;

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not decode image for compression"));
    };
    img.src = url;
  });
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error("Canvas JPEG compression returned empty blob"));
        }
      },
      "image/jpeg",
      quality
    );
  });
}

/**
 * Compress a scout camera image client-side to ~1600px max edge JPEG while preserving
 * captured GPS coordinates and capture timestamp for backend anti-fraud verification.
 */
export async function compressScoutPhoto(
  file: File,
  slotTag: ScoutPhotoSlotTag,
  coords: { lat: number | null; lng: number | null },
  options?: { maxDimension?: number; quality?: number }
): Promise<LocalScoutPhoto> {
  const maxDimension = options?.maxDimension ?? DEFAULT_MAX_DIMENSION;
  const quality = options?.quality ?? DEFAULT_JPEG_QUALITY;
  const capturedAt = new Date().toISOString();
  const baseName = `${slotTag.toLowerCase()}_${Date.now()}.jpg`;

  try {
    const img = await loadImageFromFile(file);
    const naturalW = img.naturalWidth || img.width || 1;
    const naturalH = img.naturalHeight || img.height || 1;
    const scale = Math.min(1, maxDimension / Math.max(naturalW, naturalH));
    const targetW = Math.max(1, Math.round(naturalW * scale));
    const targetH = Math.max(1, Math.round(naturalH * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("2D canvas context unavailable");
    }
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const compressedBlob = await canvasToJpegBlob(canvas, quality);

    return {
      media_tag: slotTag,
      blob: compressedBlob,
      filename: baseName,
      mime_type: "image/jpeg",
      original_size_bytes: file.size,
      compressed_size_bytes: compressedBlob.size,
      width: targetW,
      height: targetH,
      captured_at: capturedAt,
      exif_lat: coords.lat,
      exif_lng: coords.lng,
    };
  } catch {
    // Graceful fallback if browser cannot decode synthetic/HEIC blob on canvas
    const fallbackType =
      file.type && file.type.startsWith("image/") ? file.type : "image/jpeg";
    const fallbackName = file.name || baseName;
    return {
      media_tag: slotTag,
      blob: file,
      filename: fallbackName,
      mime_type: fallbackType,
      original_size_bytes: file.size,
      compressed_size_bytes: file.size,
      width: 0,
      height: 0,
      captured_at: capturedAt,
      exif_lat: coords.lat,
      exif_lng: coords.lng,
    };
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
