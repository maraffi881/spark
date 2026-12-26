import { useCallback, useEffect, useRef, useState } from "react";
import {
  Download,
  Eye,
  FileCode2,
  FileText,
  Image as ImageIcon,
  Trash2,
  Upload,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { api } from "../../lib/api";
import { MEDIA_TAG_META, formatBytes, formatDateTime } from "../../lib/domain";
import type { MediaTag, SiteMediaResponse } from "../../types/api";
import { ErrorBanner, LoadingBlock } from "../common/EmptyErrorState";
import { Modal } from "../common/Modal";

const ALL_MEDIA_TAGS: MediaTag[] = [
  "TITLE_DOC",
  "LEASE_PDF",
  "PERMIT_PDF",
  "TSS_DRAWING",
  "OTHER",
  "STREET_ACCESS",
  "LOT_INTERIOR",
  "SKY_VIEW_SHADING",
  "TRANSFORMER_POLE",
  "NEIGHBORS",
];

interface DocumentVaultTabProps {
  candidateId: string;
  media: SiteMediaResponse[];
  loading?: boolean;
  defaultTag?: MediaTag;
  filterTags?: MediaTag[];
  readOnly?: boolean;
  title?: string;
  onChanged: () => Promise<void> | void;
}

function AuthenticatedImage({ mediaId, alt }: { mediaId: string; alt: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    api
      .fetchMediaBlob(mediaId)
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [mediaId]);

  if (failed) {
    return (
      <div className="flex h-36 items-center justify-center bg-surface-input text-xs text-faint">
        Preview unavailable
      </div>
    );
  }
  if (!url) {
    return (
      <div className="flex h-36 items-center justify-center bg-surface-input text-xs text-faint">
        Loading preview...
      </div>
    );
  }
  return <img src={url} alt={alt} className="h-36 w-full object-cover" />;
}

export function DocumentVaultTab({
  candidateId,
  media,
  loading = false,
  defaultTag = "TITLE_DOC",
  filterTags,
  readOnly = false,
  title = "Document Vault & Field Photos",
  onChanged,
}: DocumentVaultTabProps) {
  const { capabilities } = useAuth();
  const canUpload = !readOnly && capabilities.canUploadMedia;
  const canDelete = !readOnly && capabilities.canDeleteMedia;

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedTag, setSelectedTag] = useState<MediaTag>(defaultTag);
  const [activeFilter, setActiveFilter] = useState<MediaTag | "ALL">("ALL");
  const [uploading, setUploading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [previewItem, setPreviewItem] = useState<SiteMediaResponse | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const visibleTags = filterTags ?? ALL_MEDIA_TAGS;
  const baseMedia = filterTags ? media.filter((m) => filterTags.includes(m.media_tag)) : media;
  const filtered =
    activeFilter === "ALL" ? baseMedia : baseMedia.filter((m) => m.media_tag === activeFilter);

  const closePreview = useCallback(() => {
    setPreviewItem(null);
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, []);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleOpenPreview = async (item: SiteMediaResponse) => {
    setPreviewItem(item);
    setPreviewLoading(true);
    setError(null);
    try {
      const blob = await api.fetchMediaBlob(item.id);
      const url = URL.createObjectURL(blob);
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load preview");
      setPreviewItem(null);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleDownload = async (item: SiteMediaResponse) => {
    try {
      const blob = await api.fetchMediaBlob(item.id, true);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = item.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to download file");
    }
  };

  const handleUpload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setError(null);
    setNotice(null);
    try {
      await api.uploadCandidateMedia(candidateId, file, selectedTag);
      setNotice(`Uploaded "${file.name}" tagged as ${MEDIA_TAG_META[selectedTag].label}.`);
      if (fileInputRef.current) fileInputRef.current.value = "";
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to upload document");
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (item: SiteMediaResponse) => {
    setDeletingId(item.id);
    setError(null);
    setNotice(null);
    try {
      await api.deleteMedia(item.id);
      setNotice("Document removed from vault.");
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete document");
    } finally {
      setDeletingId(null);
    }
  };

  if (loading) {
    return <LoadingBlock rows={3} label="Loading document vault" />;
  }

  return (
    <div className="space-y-4">
      <section className="rounded-lg border border-edge bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-primary">{title}</h2>
            <p className="text-xs text-muted">
              Authenticated streaming vault (local volume / S3-compatible). Zero public presigned URLs.
            </p>
          </div>
          <span className="rounded bg-surface-subtle px-2 py-0.5 font-mono text-[11px] text-secondary">
            {baseMedia.length} file{baseMedia.length === 1 ? "" : "s"}
          </span>
        </div>

        {error && (
          <div className="mt-3">
            <ErrorBanner message={error} />
          </div>
        )}
        {notice && (
          <div className="mt-3 rounded border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-1.5 text-xs text-emerald-800 dark:text-emerald-200">
            {notice}
          </div>
        )}

        {/* Upload Bar */}
        {canUpload && (
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-md border border-dashed border-edge-strong bg-surface-subtle p-3">
            <label htmlFor={`vault-tag-${title}`} className="text-[11px] font-medium text-muted">
              Tag:
            </label>
            <select
              id={`vault-tag-${title}`}
              value={selectedTag}
              onChange={(e) => setSelectedTag(e.target.value as MediaTag)}
              className="rounded border border-edge-strong bg-surface px-2.5 py-1.5 text-xs text-primary focus:border-emerald-500 focus:outline-none"
            >
              <optgroup label="Documents & Drawings">
                {visibleTags
                  .filter((t) => MEDIA_TAG_META[t].group === "DOC")
                  .map((t) => (
                    <option key={t} value={t}>
                      {MEDIA_TAG_META[t].label}
                    </option>
                  ))}
              </optgroup>
              {visibleTags.some((t) => MEDIA_TAG_META[t].group === "PHOTO") && (
                <optgroup label="Field Scout Photos">
                  {visibleTags
                    .filter((t) => MEDIA_TAG_META[t].group === "PHOTO")
                    .map((t) => (
                      <option key={t} value={t}>
                        {MEDIA_TAG_META[t].label}
                      </option>
                    ))}
                </optgroup>
              )}
            </select>

            <input
              ref={fileInputRef}
              type="file"
              accept=".jpg,.jpeg,.png,.webp,.heic,.heif,.pdf,.dxf,.dwg,.txt,.webm,.m4a,.mp3,.ogg,.wav"
              onChange={(e) => void handleUpload(e.target.files?.[0])}
              className="hidden"
              aria-label="Upload document file"
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" />
              {uploading ? "Uploading..." : "Upload File"}
            </button>
            <span className="text-[11px] text-faint">
              JPEG, PNG, WebP, PDF, DXF, DWG · Max 25 MB
            </span>
          </div>
        )}

        {/* Filter Chips */}
        {visibleTags.length > 1 && baseMedia.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setActiveFilter("ALL")}
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
                activeFilter === "ALL"
                  ? "bg-emerald-600 text-white"
                  : "border border-edge-strong bg-surface-input text-muted hover:text-primary"
              }`}
            >
              All ({baseMedia.length})
            </button>
            {visibleTags
              .filter((t) => baseMedia.some((m) => m.media_tag === t))
              .map((t) => {
                const count = baseMedia.filter((m) => m.media_tag === t).length;
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setActiveFilter(t)}
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
                      activeFilter === t
                        ? "bg-emerald-600 text-white"
                        : "border border-edge-strong bg-surface-input text-muted hover:text-primary"
                    }`}
                  >
                    {MEDIA_TAG_META[t].label} ({count})
                  </button>
                );
              })}
          </div>
        )}

        {/* Gallery Grid */}
        {filtered.length === 0 ? (
          <div className="mt-4 rounded-md border border-edge bg-surface-subtle px-4 py-8 text-center text-xs text-faint">
            No files uploaded in this vault view yet.
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((item) => {
              const isImage =
                item.mime_type.startsWith("image/") &&
                !item.mime_type.includes("dwg") &&
                !item.mime_type.includes("dxf");
              const isPdf = item.mime_type === "application/pdf";
              const isCad =
                item.mime_type.includes("dwg") ||
                item.mime_type.includes("dxf") ||
                /\.(dwg|dxf)$/i.test(item.filename);

              return (
                <article
                  key={item.id}
                  className="overflow-hidden rounded-lg border border-edge bg-surface-input"
                >
                  {isImage ? (
                    <AuthenticatedImage mediaId={item.id} alt={item.filename} />
                  ) : (
                    <div className="flex h-36 flex-col items-center justify-center gap-2 bg-surface text-muted">
                      {isPdf ? (
                        <FileText className="h-9 w-9 text-rose-700 dark:text-rose-400" />
                      ) : isCad ? (
                        <FileCode2 className="h-9 w-9 text-sky-700 dark:text-sky-400" />
                      ) : (
                        <ImageIcon className="h-9 w-9 text-faint" />
                      )}
                      <span className="font-mono text-[10px] uppercase text-faint">
                        {isPdf ? "PDF Document" : isCad ? "CAD Drawing" : item.mime_type}
                      </span>
                    </div>
                  )}

                  <div className="space-y-2 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="inline-block rounded border border-emerald-300 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-emerald-800 dark:text-emerald-300">
                          {MEDIA_TAG_META[item.media_tag]?.label ?? item.media_tag}
                        </span>
                        <p
                          className="mt-1 truncate text-xs font-medium text-primary"
                          title={item.filename}
                        >
                          {item.filename}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[10px] text-faint">
                      <span>{formatBytes(item.size_bytes)}</span>
                      <span>{formatDateTime(item.created_at)}</span>
                    </div>

                    <div className="flex items-center gap-1.5 pt-1">
                      {(isImage || isPdf) && (
                        <button
                          type="button"
                          onClick={() => void handleOpenPreview(item)}
                          className="inline-flex flex-1 items-center justify-center gap-1 rounded border border-edge-strong bg-surface px-2 py-1 text-[11px] font-medium text-primary hover:border-emerald-500/50 hover:text-emerald-700 dark:hover:text-emerald-300"
                        >
                          <Eye className="h-3 w-3" />
                          Preview
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDownload(item)}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded border border-edge-strong bg-surface px-2 py-1 text-[11px] font-medium text-primary hover:border-sky-500/50 hover:text-sky-700 dark:hover:text-sky-300"
                      >
                        <Download className="h-3 w-3" />
                        Download
                      </button>
                      {canDelete && (
                        <button
                          type="button"
                          disabled={deletingId === item.id}
                          onClick={() => void handleDelete(item)}
                          aria-label={`Delete ${item.filename}`}
                          className="inline-flex items-center justify-center rounded border border-rose-300 dark:border-rose-500/35 bg-rose-50 dark:bg-rose-950/35 p-1.5 text-rose-800 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/70 disabled:opacity-50"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <Modal
        open={previewItem !== null}
        title={previewItem?.filename ?? "Preview"}
        subtitle={
          previewItem
            ? `${MEDIA_TAG_META[previewItem.media_tag]?.label ?? previewItem.media_tag} · ${previewItem.mime_type}`
            : undefined
        }
        onClose={closePreview}
        maxWidthClass="max-w-4xl"
      >
        {previewLoading ? (
          <LoadingBlock rows={4} label="Streaming document" />
        ) : previewItem && previewUrl ? (
          previewItem.mime_type === "application/pdf" ? (
            <iframe
              src={previewUrl}
              title={previewItem.filename}
              className="h-[68vh] w-full rounded border border-edge bg-white"
            />
          ) : (
            <div className="flex justify-center rounded border border-edge bg-surface-input p-2">
              <img
                src={previewUrl}
                alt={previewItem.filename}
                className="max-h-[68vh] w-auto rounded object-contain"
              />
            </div>
          )
        ) : null}
      </Modal>
    </div>
  );
}
