import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  CheckSquare,
  ClipboardCheck,
  ClipboardList,
  FileSignature,
  FolderOpen,
  GitCompare,
  LayoutDashboard,
  MapPin,
  Mic,
  Rocket,
  Sparkles,
  Wrench,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { api } from "../lib/api";
import { formatCurrency, formatShortDate, toNum } from "../lib/domain";
import type {
  AuditLogOut,
  CandidateKnockoutsResponse,
  CandidateScoresResponse,
  ContractLeaseResponse,
  HandoffReadinessResponse,
  InventoryHandoffSnapshotResponse,
  OrganizationResponse,
  PermitUtilityTaskResponse,
  RubricVersionOut,
  ScoutSubmissionResponse,
  SearchRingResponse,
  SiteCandidateResponse,
  SiteMediaResponse,
  TechnicalSiteSurveyResponse,
} from "../types/api";
import {
  CompletenessBar,
  DecisionTierPill,
  KnockoutStatusBadge,
  StageBadge,
} from "../components/common/Badges";
import { ErrorBanner, LoadingBlock } from "../components/common/EmptyErrorState";
import { RejectModal } from "../components/common/RejectModal";
import { ReopenModal } from "../components/common/ReopenModal";
import { ContractsTab } from "../components/workspace/ContractsTab";
import { DocumentVaultTab } from "../components/workspace/DocumentVaultTab";
import { HandoffTab } from "../components/workspace/HandoffTab";
import { KnockoutsTab } from "../components/workspace/KnockoutsTab";
import { OverviewTab } from "../components/workspace/OverviewTab";
import { PermitsTab } from "../components/workspace/PermitsTab";
import { RingComparator } from "../components/workspace/RingComparator";
import { RubricTab } from "../components/workspace/RubricTab";
import { ScoutAiDraftPanel } from "../components/workspace/ScoutAiDraftPanel";
import { StageStepper } from "../components/workspace/StageStepper";
import { TssTab } from "../components/workspace/TssTab";

type WorkspaceTab =
  | "scout_ai"
  | "knockouts"
  | "rubric"
  | "compare"
  | "tss"
  | "contracts"
  | "permits"
  | "vault"
  | "handoff"
  | "overview";

export function CandidateDetailPage() {
  const { candidateId } = useParams<{ candidateId: string }>();
  const { user } = useAuth();
  const isScout = user?.role === "FIELD_SCOUT";

  const [candidate, setCandidate] = useState<SiteCandidateResponse | null>(null);
  const [ring, setRing] = useState<SearchRingResponse | null>(null);
  const [allRings, setAllRings] = useState<SearchRingResponse[]>([]);
  const [knockouts, setKnockouts] = useState<CandidateKnockoutsResponse | null>(null);
  const [rubric, setRubric] = useState<RubricVersionOut | null>(null);
  const [scores, setScores] = useState<CandidateScoresResponse | null>(null);
  const [landlord, setLandlord] = useState<OrganizationResponse | null>(null);
  const [organizations, setOrganizations] = useState<OrganizationResponse[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogOut[]>([]);
  const [tss, setTss] = useState<TechnicalSiteSurveyResponse | null>(null);
  const [contracts, setContracts] = useState<ContractLeaseResponse[]>([]);
  const [permits, setPermits] = useState<PermitUtilityTaskResponse[]>([]);
  const [media, setMedia] = useState<SiteMediaResponse[]>([]);
  const [submissions, setSubmissions] = useState<ScoutSubmissionResponse[]>([]);
  const [readiness, setReadiness] = useState<HandoffReadinessResponse | null>(null);
  const [snapshot, setSnapshot] = useState<InventoryHandoffSnapshotResponse | null>(null);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>("rubric");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const loadedCandidateIdRef = useRef<string | null>(null);

  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectDefaultCodes, setRejectDefaultCodes] = useState<string[]>([]);
  const [reopenOpen, setReopenOpen] = useState(false);

  const loadWorkspace = useCallback(async () => {
    if (!candidateId) return;
    const isInitialLoad = loadedCandidateIdRef.current !== candidateId;
    if (isInitialLoad) {
      setLoading(true);
    }
    setError(null);
    try {
      const [
        cand,
        ko,
        activeRubric,
        candScores,
        ringsList,
        logs,
        orgsList,
        tssData,
        contractsList,
        permitsList,
        mediaList,
        submissionsList,
        readinessData,
        snapshotData,
      ] = await Promise.all([
        api.getCandidate(candidateId),
        api.getKnockouts(candidateId),
        api.getActiveRubric(),
        api.getCandidateScores(candidateId),
        api.listSearchRings(),
        isScout
          ? Promise.resolve([] as AuditLogOut[])
          : api.listAuditLogs({ entity_type: "site_candidate", entity_id: candidateId, limit: 25 }),
        isScout ? Promise.resolve([] as OrganizationResponse[]) : api.listOrganizations(),
        api.getTss(candidateId),
        isScout ? Promise.resolve([] as ContractLeaseResponse[]) : api.listContracts(candidateId),
        api.listPermits(candidateId),
        api.listCandidateMedia(candidateId),
        api.listCandidateSubmissions(candidateId),
        isScout
          ? Promise.resolve(null as HandoffReadinessResponse | null)
          : api.getHandoffReadiness(candidateId),
        isScout
          ? Promise.resolve(null as InventoryHandoffSnapshotResponse | null)
          : api.getHandoffSnapshot(candidateId),
      ]);
      setCandidate(cand);
      setKnockouts(ko);
      setRubric(activeRubric);
      setScores(candScores);
      setAllRings(ringsList);
      setAuditLogs(logs);
      setOrganizations(orgsList);
      setTss(tssData);
      setContracts(contractsList);
      setPermits(permitsList);
      setMedia(mediaList);
      setSubmissions(submissionsList);
      setReadiness(readinessData);
      setSnapshot(snapshotData);
      setRing(ringsList.find((r) => r.id === cand.search_ring_id) ?? null);
      setLandlord(
        cand.landlord_org_id
          ? orgsList.find((o) => o.id === cand.landlord_org_id) ?? null
          : null
      );

      // Default to Knockouts tab on initial load if knockouts are still pending or failed
      if (isInitialLoad && ko.knockout_status !== "PASSED") {
        setActiveTab((prev) => (prev === "rubric" ? "knockouts" : prev));
      }
      loadedCandidateIdRef.current = candidateId;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load candidate workspace");
    } finally {
      setLoading(false);
    }
  }, [candidateId, isScout, user?.id]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-6">
        <LoadingBlock rows={6} label="Loading candidate workspace" />
      </div>
    );
  }

  if (error || !candidate || !knockouts || !rubric || !scores) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-8">
        <ErrorBanner
          message={error ?? "Candidate not found"}
          onRetry={() => void loadWorkspace()}
        />
        <Link
          to="/candidates"
          className="mt-4 inline-flex items-center gap-1.5 text-xs text-emerald-700 hover:underline dark:text-emerald-400"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Candidates Pipeline
        </Link>
      </div>
    );
  }

  const headlineScore = toNum(candidate.final_score) ?? toNum(candidate.provisional_score);
  const completeness = toNum(candidate.score_completeness_pct) ?? 0;

  return (
    <div className="mx-auto max-w-7xl space-y-5 px-4 py-5 lg:px-6">
      {/* Breadcrumb */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        <div className="flex items-center gap-2">
          <Link to="/candidates" className="inline-flex items-center gap-1 hover:text-primary">
            <ArrowLeft className="h-3.5 w-3.5" />
            Candidates
          </Link>
          <span>/</span>
          {ring && (
            <>
              <Link
                to="/rings"
                className="font-mono hover:text-emerald-700 dark:hover:text-emerald-300"
              >
                {ring.ring_code}
              </Link>
              <span>/</span>
            </>
          )}
          <span className="font-mono text-primary">{candidate.candidate_code}</span>
        </div>

        <Link
          to={`/?lat=${candidate.lat}&lng=${candidate.lng}`}
          className="inline-flex items-center gap-1 rounded-md border border-edge-strong bg-surface px-2.5 py-1 text-xs font-medium text-secondary hover:border-emerald-500/60 hover:text-emerald-700 dark:hover:text-emerald-300"
        >
          <MapPin className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
          Locate on GIS Map
        </Link>
      </div>

      {/* Workspace Header Card */}
      <header className="space-y-4 rounded-xl border border-edge bg-surface p-5 shadow-xs dark:shadow-none">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400">
                {candidate.candidate_code}
              </span>
              <StageBadge stage={candidate.stage} />
              <KnockoutStatusBadge status={candidate.knockout_status} />
              {candidate.is_host_site_partner && (
                <span className="rounded border border-cyan-200 bg-cyan-50 px-2 py-0.5 text-[10px] font-semibold uppercase text-cyan-800 dark:border-cyan-500/35 dark:bg-cyan-500/10 dark:text-cyan-300">
                  Host Partner
                </span>
              )}
            </div>
            <h1 className="mt-1.5 text-xl font-bold text-primary">{candidate.name}</h1>
            <p className="mt-0.5 text-xs text-muted">
              {candidate.address_description ?? "No address description"}
              {ring && (
                <span className="ml-2 text-faint">
                  · Ring: <strong className="text-secondary">{ring.name}</strong>
                </span>
              )}
            </p>
          </div>

          {/* Score Badge + Completeness + Decision Tier + 3-Yr Cost Delta */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="rounded-lg border border-edge bg-surface-subtle/60 px-3.5 py-2">
              <div className="flex items-center justify-between gap-4">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-muted">
                  {candidate.final_score !== null ? "Final Score" : "Provisional Score"}
                </span>
                <DecisionTierPill tier={candidate.decision_tier} size="xs" />
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="font-mono text-2xl font-bold text-primary tabular-nums">
                  {headlineScore !== null ? headlineScore.toFixed(2) : "—"}
                </span>
                <span className="font-mono text-[11px] text-muted">
                  / 100 · {Math.round(completeness)}% scored
                </span>
              </div>
              <div className="mt-1.5 w-48">
                <CompletenessBar pct={completeness} tier={candidate.decision_tier} />
              </div>
            </div>

            <div className="rounded-lg border border-edge bg-surface-subtle/60 px-3.5 py-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-muted">
                3-Yr Cost Delta
              </span>
              <div className="mt-1 font-mono text-base font-bold text-primary tabular-nums">
                {formatCurrency(candidate.cost_delta_3yr_local, candidate.currency_code, true)}
              </div>
              <div className="font-mono text-xs text-emerald-700 dark:text-emerald-400 tabular-nums">
                {formatCurrency(candidate.cost_delta_3yr_usd, "USD")}
              </div>
            </div>
          </div>
        </div>

        {/* 50m Graveyard Proximity Alert */}
        {candidate.graveyard_warnings.length > 0 && (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900 dark:border-rose-500/50 dark:bg-rose-950/45 dark:text-rose-100"
          >
            <div className="flex items-center gap-2 font-semibold text-rose-900 dark:text-rose-200">
              <AlertTriangle className="h-4 w-4 text-rose-600 dark:text-rose-400" />
              50 m Graveyard Proximity Warning
            </div>
            <div className="mt-1 flex flex-wrap gap-3 text-[11px]">
              {candidate.graveyard_warnings.map((w) => (
                <span key={w.candidate_id}>
                  <strong className="font-mono">{w.candidate_code}</strong> (
                  {Math.round(w.distance_m)} m): {w.graveyard_reason_codes.join(", ")} ·{" "}
                  {formatShortDate(w.rejected_at)}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Pending Scout Voice AI Draft Banner */}
        {submissions.some(
          (s) => s.review_status === "RAW" || s.review_status === "NEEDS_FOLLOWUP"
        ) && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900 dark:border-emerald-500/45 dark:bg-emerald-950/35 dark:text-emerald-100">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>
                <strong>Mobile Scout AI Draft ready for review</strong> — transcript and extracted
                landlord/rent/area fields awaiting Acquisition Manager verification.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab("scout_ai")}
              className="cursor-pointer rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 dark:hover:bg-emerald-500"
            >
              Review &amp; Apply AI Draft
            </button>
          </div>
        )}

        {/* Stage Stepper & Gate Advance Controls */}
        <StageStepper
          candidate={candidate}
          onTransitioned={(updated) => {
            setCandidate(updated);
            void loadWorkspace();
          }}
          onOpenReject={() => {
            setRejectDefaultCodes([]);
            setRejectOpen(true);
          }}
          onOpenReopen={() => setReopenOpen(true)}
        />
      </header>

      {/* Workspace Tabs */}
      <div
        className="flex flex-wrap gap-1 border-b border-edge"
        role="tablist"
        aria-label="Candidate workspace sections"
      >
        {(
          [
            {
              id: "scout_ai" as WorkspaceTab,
              label: "Scout AI Draft",
              icon: Mic,
              badge:
                submissions.length > 0
                  ? submissions.some((s) => s.review_status === "RAW")
                    ? "DRAFT"
                    : String(submissions.length)
                  : undefined,
            },
            {
              id: "knockouts" as WorkspaceTab,
              label: "Knockouts (7 Rules)",
              icon: CheckSquare,
              badge: candidate.knockout_status,
            },
            {
              id: "rubric" as WorkspaceTab,
              label: "100-Point Rubric",
              icon: ClipboardList,
              badge: `${scores.scored_criteria_count}/${scores.total_criteria_count}`,
            },
            {
              id: "compare" as WorkspaceTab,
              label: "Ring Comparator",
              icon: GitCompare,
              badge: ring ? `${ring.candidate_count} lots` : undefined,
            },
            {
              id: "tss" as WorkspaceTab,
              label: "TSS",
              icon: Wrench,
              badge: tss ? tss.tss_status : undefined,
            },
            {
              id: "contracts" as WorkspaceTab,
              label: "Contracts & KYC",
              icon: FileSignature,
              badge: contracts.length > 0 ? String(contracts.length) : undefined,
            },
            {
              id: "permits" as WorkspaceTab,
              label: "Permits",
              icon: ClipboardCheck,
              badge: permits.length > 0
                ? `${permits.filter((p) => p.is_mandatory_for_ntp && p.status === "APPROVED").length}/${permits.filter((p) => p.is_mandatory_for_ntp).length}`
                : undefined,
            },
            {
              id: "vault" as WorkspaceTab,
              label: "Documents",
              icon: FolderOpen,
              badge: media.length > 0 ? String(media.length) : undefined,
            },
            {
              id: "handoff" as WorkspaceTab,
              label: "NTP & Handoff",
              icon: Rocket,
              badge: snapshot
                ? "LOCKED"
                : readiness?.ready_for_ntp
                  ? "READY"
                  : undefined,
            },
            {
              id: "overview" as WorkspaceTab,
              label: "Economics & Overview",
              icon: LayoutDashboard,
              badge: undefined,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex cursor-pointer items-center gap-2 border-b-2 px-4 py-2.5 text-xs font-semibold transition ${
                active
                  ? "border-emerald-600 text-emerald-800 dark:border-emerald-400 dark:text-emerald-300"
                  : "border-transparent text-muted hover:border-edge-strong hover:text-primary"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
              {tab.badge && (
                <span className="rounded bg-surface-subtle px-1.5 py-0.5 font-mono text-[10px] text-secondary ring-1 ring-inset ring-edge">
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      <div role="tabpanel">
        {activeTab === "scout_ai" && (
          <ScoutAiDraftPanel
            candidate={candidate}
            submissions={submissions}
            onApplied={loadWorkspace}
          />
        )}

        {activeTab === "knockouts" && (
          <KnockoutsTab
            candidateId={candidate.id}
            knockouts={knockouts}
            isGraveyard={candidate.stage === "REJECTED_GRAVEYARD"}
            onUpdated={(updatedKo) => {
              setKnockouts(updatedKo);
              setCandidate((prev) =>
                prev ? { ...prev, knockout_status: updatedKo.knockout_status } : prev
              );
            }}
            onOpenRejectWithReasons={(codes) => {
              setRejectDefaultCodes(codes);
              setRejectOpen(true);
            }}
          />
        )}

        {activeTab === "rubric" && (
          <RubricTab
            candidateId={candidate.id}
            rubric={rubric}
            scoresResponse={scores}
            onSaved={(updatedScores) => {
              setScores(updatedScores);
              setCandidate((prev) =>
                prev
                  ? {
                      ...prev,
                      provisional_score: updatedScores.provisional_score,
                      score_completeness_pct: updatedScores.score_completeness_pct,
                      final_score: updatedScores.final_score,
                      decision_tier: updatedScores.decision_tier,
                    }
                  : prev
              );
            }}
          />
        )}

        {activeTab === "compare" && (
          <RingComparator
            ringId={candidate.search_ring_id}
            ringCode={ring?.ring_code}
            ringName={ring?.name}
            highlightCandidateId={candidate.id}
          />
        )}

        {activeTab === "tss" && (
          <TssTab
            candidate={candidate}
            tss={tss}
            media={media}
            onSaved={async () => {
              await loadWorkspace();
            }}
            onMediaChanged={loadWorkspace}
          />
        )}

        {activeTab === "contracts" && (
          <ContractsTab
            candidate={candidate}
            contracts={contracts}
            landlord={landlord}
            organizations={organizations}
            media={media}
            onChanged={loadWorkspace}
          />
        )}

        {activeTab === "permits" && (
          <PermitsTab
            candidate={candidate}
            permits={permits}
            media={media}
            onChanged={loadWorkspace}
          />
        )}

        {activeTab === "vault" && (
          <DocumentVaultTab
            candidateId={candidate.id}
            media={media}
            readOnly={candidate.stage === "GRADUATED_TO_INVENTORY"}
            onChanged={loadWorkspace}
          />
        )}

        {activeTab === "handoff" && (
          <HandoffTab
            candidate={candidate}
            readiness={readiness}
            snapshot={snapshot}
            onGraduated={loadWorkspace}
          />
        )}

        {activeTab === "overview" && (
          <OverviewTab
            candidate={candidate}
            landlord={landlord}
            auditLogs={auditLogs}
            onUpdated={(updated) => {
              setCandidate(updated);
              void loadWorkspace();
            }}
          />
        )}
      </div>

      <RejectModal
        open={rejectOpen}
        candidate={candidate}
        defaultReasonCodes={rejectDefaultCodes}
        onClose={() => setRejectOpen(false)}
        onRejected={(updated) => {
          setRejectOpen(false);
          setCandidate(updated);
          void loadWorkspace();
        }}
      />

      <ReopenModal
        open={reopenOpen}
        candidate={candidate}
        rings={allRings}
        onClose={() => setReopenOpen(false)}
        onReopened={(updated) => {
          setReopenOpen(false);
          setCandidate(updated);
          void loadWorkspace();
        }}
      />
    </div>
  );
}
