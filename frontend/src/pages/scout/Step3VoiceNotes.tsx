import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Mic, Square, Trash2, Upload } from "lucide-react";
import type { LocalVoiceNote, ScoutQuickFields } from "./db";

const MAX_RECORDING_SECONDS = 90;

export const QUICK_KNOCKOUT_FLAGS: { code: string; label: string }[] = [
  { code: "SEVERE_FLOOD_RISK", label: "Flooding / Low Drainage" },
  { code: "ROAD_RESERVE", label: "Road Reserve Encroachment" },
  { code: "HV_WAYLEAVE", label: "Under HV Power Lines" },
  { code: "PERMANENT_SHADING_25PCT", label: "Heavy Permanent Shading" },
  { code: "MIN_FOOTPRINT_250SQM", label: "Under 250 m² Space" },
  { code: "TITLE_AUTHORITY", label: "Unclear Title / Broker Only" },
  { code: "NO_SUBLETTING_COMMERCIAL", label: "No Pumzika Zone / Subletting Allowed" },
];

interface Step3VoiceNotesProps {
  voiceNote: LocalVoiceNote | null;
  quickFields: ScoutQuickFields;
  onVoiceNoteChange: (next: LocalVoiceNote | null) => void;
  onQuickFieldsChange: (next: ScoutQuickFields) => void;
}

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === "undefined") return "audio/webm";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return "";
}

export function Step3VoiceNotes({
  voiceNote,
  quickFields,
  onVoiceNoteChange,
  onQuickFieldsChange,
}: Step3VoiceNotesProps) {
  const [isRecording, setIsRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef<number>(0);

  const audioUrl = useMemo(() => {
    if (!voiceNote) return null;
    return URL.createObjectURL(voiceNote.blob);
  }, [voiceNote]);

  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.stop();
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const stopRecording = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
    setIsRecording(false);
  };

  const startRecording = async () => {
    setMicError(null);
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      typeof MediaRecorder === "undefined"
    ) {
      setMicError(
        "Browser audio recording is unavailable here. Use 'Upload Audio Note' or type notes below."
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const chosenMime = pickSupportedAudioMime();
      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const duration = Math.max(
          1,
          Math.min(MAX_RECORDING_SECONDS, Math.round((Date.now() - startedAtRef.current) / 1000))
        );
        const rawMime = (recorder.mimeType || chosenMime || "audio/webm").split(";", 1)[0];
        const ext = rawMime.includes("mp4")
          ? "m4a"
          : rawMime.includes("ogg")
            ? "ogg"
            : "webm";
        const blob = new Blob(chunksRef.current, { type: rawMime });
        if (blob.size > 0) {
          onVoiceNoteChange({
            blob,
            filename: `scout_voice_${Date.now()}.${ext}`,
            mime_type: rawMime,
            duration_sec: duration,
            captured_at: new Date().toISOString(),
          });
        }
      };

      recorderRef.current = recorder;
      startedAtRef.current = Date.now();
      setElapsedSec(0);
      recorder.start(250);
      setIsRecording(true);

      timerRef.current = window.setInterval(() => {
        const secs = Math.floor((Date.now() - startedAtRef.current) / 1000);
        setElapsedSec(secs);
        if (secs >= MAX_RECORDING_SECONDS) {
          stopRecording();
        }
      }, 250);
    } catch (err) {
      setMicError(
        err instanceof Error
          ? `Microphone error: ${err.message}. You can upload an audio clip or type notes below.`
          : "Unable to access microphone."
      );
    }
  };

  const handleUploadAudioFallback = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setMicError(null);
    onVoiceNoteChange({
      blob: file,
      filename: file.name || `scout_voice_${Date.now()}.webm`,
      mime_type: file.type || "audio/webm",
      duration_sec: 15,
      captured_at: new Date().toISOString(),
    });
  };

  const updateField = <K extends keyof ScoutQuickFields>(key: K, value: ScoutQuickFields[K]) => {
    onQuickFieldsChange({ ...quickFields, [key]: value });
  };

  const toggleKnockoutFlag = (code: string) => {
    onQuickFieldsChange({
      ...quickFields,
      knockout_flags: {
        ...quickFields.knockout_flags,
        [code]: !quickFields.knockout_flags[code],
      },
    });
  };

  return (
    <div className="space-y-4">
      {/* 1-Tap Voice Note Recorder */}
      <section className="rounded-xl border-2 border-edge-strong bg-surface p-4">
        <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
          Step 3 · Voice Note (English / Swahili)
        </p>
        <h2 className="mt-0.5 text-lg font-bold text-primary">1-Tap Voice Field Memo</h2>
        <p className="mt-1 text-xs text-secondary">
          Speak up to 90s in English or Swahili: mention landlord name &amp; phone, asking rent in
          KES, rough m², 3-phase transformer, and any flood or shading risks.
        </p>

        <div className="mt-4">
          {!isRecording ? (
            <button
              type="button"
              onClick={() => void startRecording()}
              className="flex min-h-16 w-full items-center justify-center gap-3 rounded-xl bg-emerald-500 px-4 py-3 text-base font-extrabold text-slate-950 hover:bg-emerald-400 active:scale-[0.99]"
            >
              <Mic className="h-6 w-6" />
              {voiceNote ? "Re-Record Voice Note (Max 90s)" : "Tap to Record Voice Note"}
            </button>
          ) : (
            <button
              type="button"
              onClick={stopRecording}
              className="flex min-h-16 w-full items-center justify-center gap-3 rounded-xl bg-rose-600 px-4 py-3 text-base font-extrabold text-white hover:bg-rose-500"
            >
              <span className="h-3 w-3 animate-pulse rounded-full bg-white" />
              <Square className="h-5 w-5 fill-current" />
              Stop Recording · {formatTimer(elapsedSec)} / 01:30
            </button>
          )}
        </div>

        {isRecording && (
          <div className="mt-3">
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface-subtle">
              <div
                className="h-full bg-rose-500 transition-all duration-200"
                style={{ width: `${Math.min(100, (elapsedSec / MAX_RECORDING_SECONDS) * 100)}%` }}
              />
            </div>
            <p className="mt-1.5 text-center font-mono text-xs font-semibold text-rose-800 dark:text-rose-300">
              Recording audio locally... auto-stops at 90 seconds
            </p>
          </div>
        )}

        {micError && (
          <div
            role="alert"
            className="mt-3 rounded-lg border border-amber-300 dark:border-amber-500/60 bg-amber-50 dark:bg-amber-950/60 px-3 py-2 text-xs text-amber-900 dark:text-amber-100"
          >
            {micError}
          </div>
        )}

        {voiceNote && audioUrl && !isRecording && (
          <div className="mt-3 rounded-lg border-2 border-emerald-300 dark:border-emerald-500/70 bg-emerald-50 dark:bg-emerald-950/30 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-xs font-bold text-emerald-800 dark:text-emerald-300">
                Voice memo saved ({formatTimer(voiceNote.duration_sec)})
              </span>
              <button
                type="button"
                onClick={() => onVoiceNoteChange(null)}
                aria-label="Delete recorded voice note"
                className="inline-flex items-center gap-1 rounded border border-rose-300 dark:border-rose-500/50 bg-rose-50 dark:bg-rose-950/60 px-2.5 py-1 text-xs font-semibold text-rose-800 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-900/60"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
            </div>
            <audio controls src={audioUrl} className="mt-2.5 w-full" />
          </div>
        )}

        <div className="mt-3 flex items-center justify-end">
          <label
            htmlFor="scout-audio-upload"
            className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-secondary underline decoration-slate-600 underline-offset-4 hover:text-primary"
          >
            <Upload className="h-3.5 w-3.5" />
            Or attach pre-recorded audio clip
          </label>
          <input
            id="scout-audio-upload"
            type="file"
            accept="audio/*"
            onChange={handleUploadAudioFallback}
            className="sr-only"
          />
        </div>
      </section>

      {/* Optional Quick Structured Fields */}
      <section className="space-y-3 rounded-xl border-2 border-edge-strong bg-surface p-4">
        <div>
          <h3 className="text-sm font-bold text-primary">Optional Quick Structured Fields</h3>
          <p className="text-xs text-secondary">
            Fill what you know now — Voice AI will also extract missing fields on sync.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="qf-landlord" className="block text-xs font-bold text-primary">
              Landlord / Contact Name
            </label>
            <input
              id="qf-landlord"
              type="text"
              placeholder="e.g., Josephine Wambui"
              value={quickFields.landlord_name}
              onChange={(e) => updateField("landlord_name", e.target.value)}
              className="mt-1 min-h-12 w-full rounded-lg border-2 border-edge-strong bg-surface-input px-3 text-sm text-primary placeholder:text-faint focus:border-emerald-400 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="qf-phone" className="block text-xs font-bold text-primary">
              Landlord Phone (KE)
            </label>
            <input
              id="qf-phone"
              type="tel"
              placeholder="+254 712 345 678"
              value={quickFields.landlord_phone}
              onChange={(e) => updateField("landlord_phone", e.target.value)}
              className="mt-1 min-h-12 w-full rounded-lg border-2 border-edge-strong bg-surface-input px-3 font-mono text-sm text-primary placeholder:text-faint focus:border-emerald-400 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="qf-rent" className="block text-xs font-bold text-primary">
              Asking Rent (KES / month)
            </label>
            <input
              id="qf-rent"
              type="number"
              inputMode="numeric"
              min={0}
              placeholder="85000"
              value={quickFields.asking_rent_kes}
              onChange={(e) => updateField("asking_rent_kes", e.target.value)}
              className="mt-1 min-h-12 w-full rounded-lg border-2 border-edge-strong bg-surface-input px-3 font-mono text-sm text-primary placeholder:text-faint focus:border-emerald-400 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="qf-sqm" className="block text-xs font-bold text-primary">
              Rough Usable Area (m²)
            </label>
            <input
              id="qf-sqm"
              type="number"
              inputMode="numeric"
              min={0}
              placeholder="400"
              value={quickFields.estimated_sqm}
              onChange={(e) => updateField("estimated_sqm", e.target.value)}
              className="mt-1 min-h-12 w-full rounded-lg border-2 border-edge-strong bg-surface-input px-3 font-mono text-sm text-primary placeholder:text-faint focus:border-emerald-400 focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label htmlFor="qf-notes" className="block text-xs font-bold text-primary">
            Typed Field Notes (English / Swahili)
          </label>
          <textarea
            id="qf-notes"
            rows={3}
            placeholder="e.g., Shamba iko karibu na stage, KPLC 3-phase pole 25m away, no shade..."
            value={quickFields.quick_notes}
            onChange={(e) => updateField("quick_notes", e.target.value)}
            className="mt-1 w-full rounded-lg border-2 border-edge-strong bg-surface-input p-3 text-sm text-primary placeholder:text-faint focus:border-emerald-400 focus:outline-none"
          />
        </div>

        {/* Quick Knockout Red Flags */}
        <div className="pt-1">
          <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900 dark:text-amber-300">
            <AlertTriangle className="h-4 w-4" />
            Quick Knockout Warning Flags (Tap any visible red flags)
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {QUICK_KNOCKOUT_FLAGS.map((flag) => {
              const active = Boolean(quickFields.knockout_flags[flag.code]);
              return (
                <button
                  key={flag.code}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleKnockoutFlag(flag.code)}
                  className={`min-h-10 rounded-lg border-2 px-3 py-1.5 text-xs font-bold transition ${
                    active
                      ? "border-rose-400 bg-rose-600 text-white"
                      : "border-edge-strong bg-surface-input text-primary hover:border-edge-strong"
                  }`}
                >
                  {active ? "⚑ " : "+ "}
                  {flag.label}
                </button>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
