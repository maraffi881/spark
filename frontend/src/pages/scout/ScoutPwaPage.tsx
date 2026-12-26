import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Download,
  FlaskConical,
  ListChecks,
  LogOut,
  PlusCircle,
  Radio,
  Wifi,
  WifiOff,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useMode } from "../../context/ModeContext";
import { ThemeCycleButton } from "../../components/common/ThemeSwitcher";
import { api } from "../../lib/api";
import {
  deleteLocalSubmission,
  generateClientLocalId,
  getCachedRings,
  listLocalSubmissions,
  saveCachedRings,
  upsertLocalSubmission,
  type CachedSearchRing,
  type LocalScoutPhoto,
  type LocalScoutSubmission,
  type LocalVoiceNote,
  type ScoutPhotoSlotTag,
  type ScoutQuickFields,
} from "./db";
import { Step1GpsRing, type GpsLockState } from "./Step1GpsRing";
import { Step2Photos } from "./Step2Photos";
import { Step3VoiceNotes } from "./Step3VoiceNotes";
import { Step4Review } from "./Step4Review";
import { syncAllPendingSubmissions, syncLocalSubmission } from "./syncEngine";
import { SyncQueueView } from "./SyncQueueView";

type ScoutTab = "capture" | "queue";
type WizardStep = 1 | 2 | 3 | 4;

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const EMPTY_QUICK_FIELDS: ScoutQuickFields = {
  landlord_name: "",
  landlord_phone: "",
  asking_rent_kes: "",
  estimated_sqm: "",
  quick_notes: "",
  knockout_flags: {},
};

const EMPTY_GPS: GpsLockState = {
  lat: null,
  lng: null,
  accuracyM: null,
  capturedOfflineAt: null,
};

export function ScoutPwaPage() {
  const { user, loading, authMode, devUsers, loginWithCredentials, switchDevUser, logout } =
    useAuth();
  const { mode, isPlayground, modeVersion, setMode } = useMode();

  const [activeTab, setActiveTab] = useState<ScoutTab>("capture");
  const [step, setStep] = useState<WizardStep>(1);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  // Offline-cached Search Rings & Queue items from IndexedDB
  const [rings, setRings] = useState<CachedSearchRing[]>([]);
  const [queueItems, setQueueItems] = useState<LocalScoutSubmission[]>([]);
  const [syncingAll, setSyncingAll] = useState(false);

  // Current 4-step survey draft state
  const [clientLocalId, setClientLocalId] = useState<string>(() => generateClientLocalId());
  const [gps, setGps] = useState<GpsLockState>(EMPTY_GPS);
  const [overrideLowAccuracy, setOverrideLowAccuracy] = useState(false);
  const [selectedRingId, setSelectedRingId] = useState<string | null>(null);
  const [selectedRingLabel, setSelectedRingLabel] = useState<string | null>(null);
  const [siteName, setSiteName] = useState("");
  const [addressDescription, setAddressDescription] = useState("");
  const [photos, setPhotos] = useState<Partial<Record<ScoutPhotoSlotTag, LocalScoutPhoto>>>({});
  const [voiceNote, setVoiceNote] = useState<LocalVoiceNote | null>(null);
  const [quickFields, setQuickFields] = useState<ScoutQuickFields>(EMPTY_QUICK_FIELDS);
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Inline login state for unauthenticated scouts
  const [loginEmail, setLoginEmail] = useState("scout@voltbay.ke");
  const [loginPassword, setLoginPassword] = useState("voltbay-dev-pass");
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  const refreshQueue = useCallback(async () => {
    const rows = await listLocalSubmissions(mode);
    setQueueItems(rows);
  }, [mode]);

  const refreshRings = useCallback(async () => {
    const cached = await getCachedRings(mode);
    setRings(cached);
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    if (!user) return;
    try {
      const liveRings = await api.listSearchRings();
      const mapped = liveRings.map((r) => ({
        id: r.id,
        ring_code: r.ring_code,
        name: r.name,
        city_county: r.city_county,
        center_lat: r.center_lat,
        center_lng: r.center_lng,
        radius_meters: r.radius_meters,
        status: r.status,
      }));
      await saveCachedRings(mapped, mode);
      setRings(await getCachedRings(mode));
    } catch {
      // Offline or unreachable — keep IndexedDB cache
    }
  }, [user, mode]);

  useEffect(() => {
    void refreshQueue();
  }, [refreshQueue, modeVersion]);

  useEffect(() => {
    void refreshRings();
  }, [refreshRings, modeVersion]);

  // Listen for PWA beforeinstallprompt
  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  // Listen for online/offline transitions and auto-sync queued items when back online
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      void refreshRings();
      if (user) {
        setSyncingAll(true);
        void syncAllPendingSubmissions(mode)
          .then(async (summary) => {
            await refreshQueue();
            if (summary.synced > 0) {
              setToast(`Back online — synced ${summary.synced} offline survey(s).`);
            }
          })
          .finally(() => setSyncingAll(false));
      }
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [user, mode, refreshQueue, refreshRings]);

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  };

  const resetDraft = () => {
    setClientLocalId(generateClientLocalId());
    setGps(EMPTY_GPS);
    setOverrideLowAccuracy(false);
    setSelectedRingId(null);
    setSelectedRingLabel(null);
    setSiteName("");
    setAddressDescription("");
    setPhotos({});
    setVoiceNote(null);
    setQuickFields(EMPTY_QUICK_FIELDS);
    setStep(1);
  };

  const buildLocalSubmissionRecord = (): LocalScoutSubmission => {
    const nowIso = new Date().toISOString();
    return {
      client_local_id: clientLocalId,
      app_mode: mode,
      sync_status: "SAVED_OFFLINE",
      site_name: siteName.trim() || `Scout Pin (${gps.lat?.toFixed(4)}, ${gps.lng?.toFixed(4)})`,
      address_description: addressDescription.trim(),
      search_ring_id: selectedRingId,
      search_ring_label: selectedRingLabel,
      lat: gps.lat ?? -1.2215,
      lng: gps.lng ?? 36.8992,
      gps_accuracy_m: gps.accuracyM,
      captured_offline_at: gps.capturedOfflineAt ?? nowIso,
      quick_fields: quickFields,
      photos,
      voice_note: voiceNote,
      retry_count: 0,
      last_error: null,
      server_submission_id: null,
      server_candidate_id: null,
      server_candidate_code: null,
      idempotent_replay: false,
      created_at: nowIso,
      updated_at: nowIso,
      synced_at: null,
    };
  };

  const handleSaveOfflineOnly = async () => {
    setSubmitting(true);
    try {
      const record = buildLocalSubmissionRecord();
      await upsertLocalSubmission(record);
      await refreshQueue();
      resetDraft();
      setActiveTab("queue");
      setToast("Saved offline to IndexedDB queue.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitAndSync = async () => {
    setSubmitting(true);
    try {
      const record = buildLocalSubmissionRecord();
      await upsertLocalSubmission(record);
      await refreshQueue();
      const result = await syncLocalSubmission(record.client_local_id);
      await refreshQueue();
      resetDraft();
      setActiveTab("queue");
      if (result?.sync_status === "SYNCED") {
        setToast(`Synced as draft candidate ${result.server_candidate_code}.`);
      } else {
        setToast("Saved locally — tap Retry when connection stabilizes.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSyncAll = async () => {
    setSyncingAll(true);
    try {
      const res = await syncAllPendingSubmissions(mode);
      await refreshQueue();
      if (res.synced > 0) {
        setToast(`Synced ${res.synced} queued submission(s).`);
      } else if (res.failed > 0) {
        setToast(`${res.failed} submission(s) still awaiting connection.`);
      }
    } finally {
      setSyncingAll(false);
    }
  };

  const handleRetryOne = async (id: string) => {
    const res = await syncLocalSubmission(id);
    await refreshQueue();
    if (res?.sync_status === "SYNCED") {
      setToast(`Synced as ${res.server_candidate_code}.`);
    }
  };

  const handleDeleteOne = async (id: string) => {
    await deleteLocalSubmission(id);
    await refreshQueue();
  };

  const handleScoutLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoggingIn(true);
    setLoginError(null);
    try {
      await loginWithCredentials(loginEmail, loginPassword);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : "Sign-in failed");
    } finally {
      setLoggingIn(false);
    }
  };

  // Step 1 validation gate
  const hasGpsLock = gps.lat !== null && gps.lng !== null;
  const accuracyBlocked =
    gps.accuracyM !== null && gps.accuracyM > 50 && !overrideLowAccuracy;
  const canProceedFromStep1 = hasGpsLock && !accuracyBlocked && siteName.trim().length > 0;

  const pendingQueueCount = queueItems.filter((i) => i.sync_status !== "SYNCED").length;

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas text-primary">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-emerald-400 border-t-transparent" />
          <p className="font-mono text-xs">Loading VoltBay Scout PWA...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center bg-canvas px-4 py-8 text-primary">
        <div className="rounded-2xl border-2 border-edge-strong bg-surface p-6 shadow-sm dark:shadow-none">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <img
                src="/icons/pwa-192x192.png"
                alt="VoltBay"
                className="h-11 w-11 rounded-xl border border-edge-strong object-cover"
              />
              <div>
                <p className="text-[11px] font-bold uppercase tracking-widest text-emerald-700 dark:text-emerald-400">
                  Offline-First Mobile PWA
                </p>
                <h1 className="text-xl font-extrabold text-primary">VoltBay Field Scout</h1>
              </div>
            </div>
            <ThemeCycleButton />
          </div>

          <p className="mt-3 text-xs text-secondary">
            Sign in once before heading into the field. Your session and Search Rings stay cached
            offline in IndexedDB.
          </p>

          {loginError && (
            <div
              role="alert"
              className="mt-3 rounded-lg border border-rose-500 bg-rose-50 dark:bg-rose-950/70 px-3 py-2 text-xs text-rose-800 dark:text-rose-100"
            >
              {loginError}
            </div>
          )}

          <form onSubmit={handleScoutLogin} className="mt-4 space-y-3">
            <div>
              <label htmlFor="scout-email" className="block text-xs font-bold text-primary">
                Email
              </label>
              <input
                id="scout-email"
                type="email"
                required
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                className="mt-1 min-h-12 w-full rounded-lg border-2 border-edge-strong bg-surface-input px-3 text-sm text-primary focus:border-emerald-400 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="scout-password" className="block text-xs font-bold text-primary">
                Password
              </label>
              <input
                id="scout-password"
                type="password"
                required
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                className="mt-1 min-h-12 w-full rounded-lg border-2 border-edge-strong bg-surface-input px-3 text-sm text-primary focus:border-emerald-400 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loggingIn}
              className="min-h-12 w-full rounded-xl bg-emerald-500 text-sm font-extrabold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
            >
              {loggingIn ? "Signing in..." : "Sign In to VoltBay Scout"}
            </button>
          </form>

          {authMode === "jwt_dev" && devUsers.length > 0 && (
            <div className="mt-5 border-t border-edge pt-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted">
                Dev Quick Sign-In
              </p>
              <div className="mt-2 grid grid-cols-1 gap-2">
                {devUsers
                  .filter((u) => ["FIELD_SCOUT", "ACQUISITION_MGR", "ADMIN"].includes(u.role))
                  .map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => void switchDevUser(u.email)}
                      className="flex min-h-11 items-center justify-between rounded-lg border border-edge-strong bg-surface-input px-3 py-2 text-left text-xs hover:border-emerald-400"
                    >
                      <span className="font-bold text-primary">{u.full_name}</span>
                      <span className="font-mono text-[10px] font-bold text-emerald-800 dark:text-emerald-300">
                        {u.role}
                      </span>
                    </button>
                  ))}
              </div>
            </div>
          )}
        </div>
      </main>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-primary">
      {/* Sticky High-Contrast Mobile Header */}
      <header className="sticky top-0 z-30 border-b-2 border-edge bg-surface-input px-3 py-2.5">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <img
              src="/icons/pwa-192x192.png"
              alt="VoltBay"
              className="h-9 w-9 shrink-0 rounded-lg border border-edge-strong object-cover"
            />
            <div className="min-w-0 leading-tight">
              <h1 className="truncate text-sm font-extrabold tracking-tight text-primary">
                VoltBay Scout
              </h1>
              <p className="truncate text-[11px] text-secondary">{user.full_name}</p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {/* Online/Offline Pill */}
            <span
              role="status"
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-extrabold ${
                isOnline
                  ? "border-emerald-300 dark:border-emerald-400/70 bg-emerald-50 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-200"
                  : "border-amber-400 bg-amber-50 dark:bg-amber-500/25 text-amber-900 dark:text-amber-100"
              }`}
            >
              {isOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
              {isOnline ? "Online" : "Offline"}
            </span>

            {installPrompt && (
              <button
                type="button"
                onClick={() => void handleInstallPwa()}
                className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-emerald-500 px-2.5 text-[11px] font-extrabold text-slate-950"
              >
                <Download className="h-3.5 w-3.5" />
                Install
              </button>
            )}

            {user.role !== "FIELD_SCOUT" && (
              <Link
                to="/"
                title="Back to Desktop GIS Console"
                className="rounded-lg border border-edge-strong bg-surface px-2 py-1.5 text-[11px] font-bold text-primary hover:border-emerald-400"
              >
                GIS
              </Link>
            )}

            <ThemeCycleButton />

            <button
              type="button"
              onClick={logout}
              aria-label="Sign out"
              className="rounded-lg border border-edge-strong bg-surface p-1.5 text-secondary hover:text-primary"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Workspace Mode Bar (Live vs Playground) */}
        <div className="mx-auto mt-2 flex max-w-lg items-center justify-between gap-2 rounded-lg border border-edge bg-surface px-2.5 py-1.5">
          <span className="text-[11px] font-semibold text-muted">Target Workspace</span>
          <div
            role="group"
            aria-label="Scout workspace mode"
            className="inline-flex items-center rounded-md border border-edge-strong bg-surface-subtle p-0.5"
          >
            <button
              type="button"
              onClick={() => {
                setSelectedRingId(null);
                setSelectedRingLabel(null);
                setMode("live");
              }}
              aria-pressed={!isPlayground}
              className={`inline-flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[11px] font-bold ${
                !isPlayground ? "bg-surface text-primary shadow-xs" : "text-muted"
              }`}
            >
              <Radio
                className="h-3 w-3"
                style={{ color: !isPlayground ? "var(--emerald-text)" : undefined }}
              />
              Live
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedRingId(null);
                setSelectedRingLabel(null);
                setMode("playground");
              }}
              aria-pressed={isPlayground}
              className={`inline-flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[11px] font-bold ${
                isPlayground ? "accent-violet-soft border shadow-xs" : "text-muted"
              }`}
            >
              <FlaskConical className="h-3 w-3" />
              Playground
            </button>
          </div>
        </div>

        {/* Top Mode Tabs: New Survey vs Sync Queue */}
        <div
          className="mx-auto mt-2.5 grid max-w-lg grid-cols-2 gap-2"
          role="tablist"
          aria-label="Scout PWA views"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "capture"}
            onClick={() => setActiveTab("capture")}
            className={`flex min-h-11 items-center justify-center gap-2 rounded-xl border-2 text-xs font-extrabold transition ${
              activeTab === "capture"
                ? "border-emerald-400 bg-emerald-50 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-200"
                : "border-edge bg-surface text-secondary"
            }`}
          >
            <PlusCircle className="h-4 w-4" />
            New Survey
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "queue"}
            onClick={() => setActiveTab("queue")}
            className={`flex min-h-11 items-center justify-center gap-2 rounded-xl border-2 text-xs font-extrabold transition ${
              activeTab === "queue"
                ? "border-emerald-400 bg-emerald-50 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-200"
                : "border-edge bg-surface text-secondary"
            }`}
          >
            <ListChecks className="h-4 w-4" />
            Sync Queue
            <span className="rounded-full bg-surface-subtle px-2 py-0.5 font-mono text-[11px] text-primary">
              {pendingQueueCount > 0 ? `${pendingQueueCount} pending` : queueItems.length}
            </span>
          </button>
        </div>
      </header>

      {isPlayground && (
        <div
          role="status"
          aria-label="Scout Playground mode active"
          className="playground-banner border-b px-3 py-1.5 text-center text-[11px] font-semibold"
        >
          <FlaskConical className="mr-1 inline h-3.5 w-3.5 align-text-bottom" />
          Playground Mode — Offline queue &amp; uploads are isolated from Live records.
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className="mx-auto mt-3 w-full max-w-lg px-3"
        >
          <div className="flex items-center justify-between gap-2 rounded-xl border-2 border-emerald-300 dark:border-emerald-400/70 bg-emerald-50 dark:bg-emerald-950/90 px-3.5 py-2.5 text-xs font-bold text-emerald-800 dark:text-emerald-100">
            <span>{toast}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-emerald-800 dark:text-emerald-300 underline"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="mx-auto w-full max-w-lg flex-1 px-3 pb-28 pt-3">
        {activeTab === "capture" ? (
          <>
            {/* 4-Step Progress Indicator */}
            <nav aria-label="Survey steps" className="mb-4 grid grid-cols-4 gap-1.5">
              {(
                [
                  { num: 1 as WizardStep, label: "1. GPS" },
                  { num: 2 as WizardStep, label: "2. Photos" },
                  { num: 3 as WizardStep, label: "3. Voice" },
                  { num: 4 as WizardStep, label: "4. Review" },
                ] as const
              ).map((item) => {
                const isCurrent = step === item.num;
                const isDone = step > item.num;
                const disabled = item.num > 1 && !canProceedFromStep1;
                return (
                  <button
                    key={item.num}
                    type="button"
                    disabled={disabled}
                    onClick={() => setStep(item.num)}
                    className={`min-h-10 rounded-lg border-2 px-1 text-[11px] font-extrabold transition ${
                      isCurrent
                        ? "border-emerald-400 bg-emerald-500 text-slate-950"
                        : isDone
                          ? "border-emerald-300 dark:border-emerald-500/60 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200"
                          : "border-edge bg-surface text-muted"
                    } disabled:opacity-40`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>

            {step === 1 && (
              <Step1GpsRing
                gps={gps}
                rings={rings}
                selectedRingId={selectedRingId}
                siteName={siteName}
                addressDescription={addressDescription}
                overrideLowAccuracy={overrideLowAccuracy}
                onGpsChange={setGps}
                onSelectRing={(id, label) => {
                  setSelectedRingId(id);
                  setSelectedRingLabel(label);
                }}
                onSiteNameChange={setSiteName}
                onAddressChange={setAddressDescription}
                onOverrideLowAccuracyChange={setOverrideLowAccuracy}
              />
            )}

            {step === 2 && (
              <Step2Photos
                photos={photos}
                gpsLat={gps.lat}
                gpsLng={gps.lng}
                onPhotoCaptured={(tag, photo) =>
                  setPhotos((prev) => ({ ...prev, [tag]: photo }))
                }
                onPhotoRemoved={(tag) =>
                  setPhotos((prev) => {
                    const next = { ...prev };
                    delete next[tag];
                    return next;
                  })
                }
              />
            )}

            {step === 3 && (
              <Step3VoiceNotes
                voiceNote={voiceNote}
                quickFields={quickFields}
                onVoiceNoteChange={setVoiceNote}
                onQuickFieldsChange={setQuickFields}
              />
            )}

            {step === 4 && (
              <Step4Review
                clientLocalId={clientLocalId}
                isOnline={isOnline}
                submitting={submitting}
                siteName={siteName}
                addressDescription={addressDescription}
                selectedRingLabel={selectedRingLabel}
                gps={gps}
                photos={photos}
                voiceNote={voiceNote}
                quickFields={quickFields}
                onSaveOfflineOnly={handleSaveOfflineOnly}
                onSubmitAndSync={handleSubmitAndSync}
              />
            )}
          </>
        ) : (
          <SyncQueueView
            items={queueItems}
            isOnline={isOnline}
            syncingAll={syncingAll}
            onSyncAll={handleSyncAll}
            onRetryOne={handleRetryOne}
            onDeleteOne={handleDeleteOne}
          />
        )}
      </main>

      {/* Sticky Thumb-Friendly Step Navigation Footer (Steps 1–3) */}
      {activeTab === "capture" && step < 4 && (
        <footer className="fixed inset-x-0 bottom-0 z-30 border-t-2 border-edge bg-surface-subtle px-3 py-3 backdrop-blur-xs">
          <div className="mx-auto flex max-w-lg items-center gap-2.5">
            {step > 1 && (
              <button
                type="button"
                onClick={() => setStep((s) => (s - 1) as WizardStep)}
                className="flex min-h-12 items-center justify-center gap-1.5 rounded-xl border-2 border-edge-strong bg-surface px-4 text-sm font-bold text-primary"
              >
                <ArrowLeft className="h-4 w-4" />
                Back
              </button>
            )}
            <button
              type="button"
              disabled={step === 1 && !canProceedFromStep1}
              onClick={() => setStep((s) => (s + 1) as WizardStep)}
              className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 text-sm font-extrabold text-slate-950 hover:bg-emerald-400 disabled:bg-surface-subtle disabled:text-faint"
            >
              {step === 1 && !hasGpsLock
                ? "Lock GPS to Continue"
                : step === 1 && accuracyBlocked
                  ? "Re-lock GPS (≤50 m required)"
                  : step === 1 && !siteName.trim()
                    ? "Enter Plot Name to Continue"
                    : step === 1
                      ? "Next: 5 Site Photos"
                      : step === 2
                        ? "Next: Voice Note & Details"
                        : "Next: Review & Queue"}
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </footer>
      )}
    </div>
  );
}
