import type {
  AlertResponse,
  AlertSeverity,
  AlertStatus,
  AlertSummaryResponse,
  AlertType,
  AppMode,
  ApplyAiDraftRequest,
  ApplyAiDraftResponse,
  AuditLogOut,
  CandidateKnockoutsResponse,
  CandidateScoresResponse,
  CandidateStage,
  CandidateTransitionResponse,
  CannibalizationCheckOut,
  ComparisonMemoResponse,
  ContractLeasePayload,
  ContractLeaseResponse,
  CostDeltaBreakdownOut,
  DecisionTier,
  DemandLeadCreate,
  DemandLeadResponse,
  GraduateNtpResponse,
  HandoffReadinessResponse,
  HandoffSyncStatus,
  HealthResponse,
  InventoryHandoffSnapshotResponse,
  KnockoutCheckResult,
  KnockoutRuleCode,
  KnockoutStatus,
  KycStatus,
  MapGeoJsonResponse,
  MapLayerName,
  MediaTag,
  OrganizationResponse,
  OrganizationType,
  PermitUtilityTaskPayload,
  PermitUtilityTaskResponse,
  PlaygroundResetResponse,
  PlaygroundStatusResponse,
  ProvisionChecklistResponse,
  RubricVersionOut,
  RunChaserRequest,
  RunChaserResponse,
  ScoutSubmissionCreatePayload,
  ScoutSubmissionIngestResponse,
  ScoutSubmissionResponse,
  SearchRingCreate,
  SearchRingResponse,
  SearchRingStatus,
  SiteCandidateCreate,
  SiteCandidateResponse,
  SiteCandidateUpdate,
  SiteMediaResponse,
  SubmissionReviewStatus,
  TechnicalSiteSurveyPayload,
  TechnicalSiteSurveyResponse,
  TokenResponse,
  UserResponse,
} from "../types/api";

export const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000";
const TOKEN_STORAGE_KEY = "voltbay_site_planner_token";
const MODE_STORAGE_KEY = "voltbay_site_planner_mode";

function readInitialMode(): AppMode {
  try {
    if (typeof window !== "undefined") {
      const qs = new URLSearchParams(window.location.search).get("mode");
      if (qs === "playground" || qs === "live") {
        localStorage.setItem(MODE_STORAGE_KEY, qs);
        return qs;
      }
      const saved = localStorage.getItem(MODE_STORAGE_KEY);
      if (saved === "playground" || saved === "live") {
        return saved;
      }
    }
  } catch {
    // ignore storage errors
  }
  return "live";
}

let activeAppMode: AppMode = readInitialMode();

export function getApiMode(): AppMode {
  return activeAppMode;
}

export function setApiMode(mode: AppMode): void {
  activeAppMode = mode;
  try {
    localStorage.setItem(MODE_STORAGE_KEY, mode);
  } catch {
    // ignore storage errors
  }
}

export class ApiError extends Error {
  status: number;
  gateFailures?: string[];
  rawDetail?: unknown;

  constructor(message: string, status: number, rawDetail?: unknown, gateFailures?: string[]) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.rawDetail = rawDetail;
    this.gateFailures = gateFailures;
  }
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

async function request<T>(
  path: string,
  options: RequestInit & { skipAuth?: boolean; appMode?: AppMode } = {}
): Promise<T> {
  const { skipAuth, appMode, headers, ...rest } = options;
  const reqHeaders = new Headers(headers);
  if (!reqHeaders.has("Content-Type") && rest.body && !(rest.body instanceof FormData)) {
    reqHeaders.set("Content-Type", "application/json");
  }
  reqHeaders.set("X-App-Mode", appMode ?? activeAppMode);
  if (!skipAuth) {
    const token = getStoredToken();
    if (token) {
      reqHeaders.set("Authorization", `Bearer ${token}`);
    }
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...rest,
    headers: reqHeaders,
  });

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    let gateFailures: string[] | undefined;
    if (data && typeof data === "object" && "detail" in data) {
      const detail = (data as { detail: unknown }).detail;
      if (typeof detail === "string") {
        message = detail;
      } else if (Array.isArray(detail)) {
        message = detail
          .map((d) =>
            typeof d === "object" && d && "msg" in d ? String((d as { msg: unknown }).msg) : String(d)
          )
          .join("; ");
      } else if (detail && typeof detail === "object") {
        const obj = detail as { message?: string; gate_failures?: string[]; status?: string };
        message = obj.message ?? obj.status ?? message;
        if (Array.isArray(obj.gate_failures)) {
          gateFailures = obj.gate_failures;
        }
      }
    }
    throw new ApiError(message, res.status, data, gateFailures);
  }

  return data as T;
}

function buildQuery(params: Record<string, string | number | boolean | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") {
      sp.set(key, String(value));
    }
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

export const api = {
  health: () => request<HealthResponse>("/api/health", { skipAuth: true }),

  // Auth
  login: (email: string, password: string) =>
    request<TokenResponse>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
      skipAuth: true,
    }),
  me: () => request<UserResponse>("/api/auth/me"),
  devUsers: () => request<UserResponse[]>("/api/auth/dev-users", { skipAuth: true }),

  // Map
  getMapGeoJson: (params?: {
    layers?: MapLayerName[];
    city_county?: string;
    search_ring_id?: string;
    decision_tier?: DecisionTier;
    stage?: CandidateStage;
    ring_status?: SearchRingStatus;
  }) => {
    const qs = buildQuery({
      layers: params?.layers?.length ? params.layers.join(",") : undefined,
      city_county: params?.city_county,
      search_ring_id: params?.search_ring_id,
      decision_tier: params?.decision_tier,
      stage: params?.stage,
      ring_status: params?.ring_status,
    });
    return request<MapGeoJsonResponse>(`/api/v1/map/geojson${qs}`);
  },

  // Organizations
  listOrganizations: (params?: { org_type?: string; q?: string }) =>
    request<OrganizationResponse[]>(`/api/v1/organizations${buildQuery(params ?? {})}`),

  // Playground sandbox management
  getPlaygroundStatus: () => request<PlaygroundStatusResponse>("/api/v1/playground/status"),
  resetPlayground: () =>
    request<PlaygroundResetResponse>("/api/v1/playground/reset", {
      method: "POST",
      appMode: "playground",
    }),

  // Demand Leads
  listDemandLeads: (params?: { search_ring_id?: string; status?: string }) =>
    request<DemandLeadResponse[]>(`/api/v1/demand-leads${buildQuery(params ?? {})}`),
  createDemandLead: (payload: DemandLeadCreate) =>
    request<DemandLeadResponse>("/api/v1/demand-leads", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  // Search Rings
  listSearchRings: (params?: { status?: SearchRingStatus; city_county?: string }) =>
    request<SearchRingResponse[]>(`/api/v1/search-rings${buildQuery(params ?? {})}`),
  getSearchRing: (ringId: string) => request<SearchRingResponse>(`/api/v1/search-rings/${ringId}`),
  createSearchRing: (payload: SearchRingCreate) =>
    request<SearchRingResponse>("/api/v1/search-rings", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  approveSearchRing: (ringId: string) =>
    request<SearchRingResponse>(`/api/v1/search-rings/${ringId}/approve`, {
      method: "POST",
    }),
  checkRingCannibalization: (ringId: string, bufferMeters?: number) =>
    request<CannibalizationCheckOut>(
      `/api/v1/search-rings/${ringId}/cannibalization-check${buildQuery({
        buffer_meters: bufferMeters,
      })}`
    ),

  // Rubric
  getActiveRubric: () => request<RubricVersionOut>("/api/v1/rubrics/active"),

  // Candidates
  listCandidates: (params?: {
    search_ring_id?: string;
    stage?: CandidateStage;
    decision_tier?: DecisionTier;
    knockout_status?: KnockoutStatus;
    include_graveyard?: boolean;
  }) => request<SiteCandidateResponse[]>(`/api/v1/candidates${buildQuery(params ?? {})}`),

  getCandidate: (candidateId: string) =>
    request<SiteCandidateResponse>(`/api/v1/candidates/${candidateId}`),

  createCandidate: (payload: SiteCandidateCreate) =>
    request<SiteCandidateResponse>("/api/v1/candidates", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateCandidate: (candidateId: string, payload: SiteCandidateUpdate) =>
    request<SiteCandidateResponse>(`/api/v1/candidates/${candidateId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  // Knockouts
  getKnockouts: (candidateId: string) =>
    request<CandidateKnockoutsResponse>(`/api/v1/candidates/${candidateId}/knockouts`),

  upsertKnockouts: (
    candidateId: string,
    checks: { rule_code: KnockoutRuleCode; result: KnockoutCheckResult; evidence_note?: string | null }[]
  ) =>
    request<CandidateKnockoutsResponse>(`/api/v1/candidates/${candidateId}/knockouts`, {
      method: "PUT",
      body: JSON.stringify({ checks }),
    }),

  // Reject & Reopen
  rejectCandidate: (
    candidateId: string,
    payload: { graveyard_reason_codes: string[]; graveyard_notes: string }
  ) =>
    request<SiteCandidateResponse>(`/api/v1/candidates/${candidateId}/reject`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  reopenCandidate: (
    candidateId: string,
    payload: {
      reopen_notes: string;
      target_search_ring_id?: string | null;
      target_stage?: "DRAFT_INTAKE" | "KNOCKOUT_REVIEW";
    }
  ) =>
    request<SiteCandidateResponse>(`/api/v1/candidates/${candidateId}/reopen`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  // Scores
  getCandidateScores: (candidateId: string) =>
    request<CandidateScoresResponse>(`/api/v1/candidates/${candidateId}/scores`),

  upsertCandidateScores: (
    candidateId: string,
    scores: {
      criterion_id?: string;
      criterion_code?: string;
      score_1_to_5: number;
      rationale?: string | null;
    }[]
  ) =>
    request<CandidateScoresResponse>(`/api/v1/candidates/${candidateId}/scores`, {
      method: "PUT",
      body: JSON.stringify({ scores }),
    }),

  // Cost Delta
  getCostDelta: (candidateId: string) =>
    request<CostDeltaBreakdownOut>(`/api/v1/candidates/${candidateId}/cost-delta`),

  recalculateCostDelta: (candidateId: string) =>
    request<CostDeltaBreakdownOut>(`/api/v1/candidates/${candidateId}/cost-delta/recalculate`, {
      method: "POST",
    }),

  // Stage-gate transition
  transitionCandidate: (
    candidateId: string,
    payload: { target_stage: CandidateStage; notes?: string; inventory_site_id?: string }
  ) =>
    request<CandidateTransitionResponse>(`/api/v1/candidates/${candidateId}/transition`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  // Audit logs
  listAuditLogs: (params?: { entity_type?: string; entity_id?: string; limit?: number }) =>
    request<AuditLogOut[]>(`/api/v1/audit-logs${buildQuery(params ?? {})}`),

  // Organizations CRUD (for Landlord KYC updates)
  createOrganization: (payload: {
    name: string;
    org_type: OrganizationType;
    country_code?: string;
    primary_contact_name?: string | null;
    primary_phone_e164?: string | null;
    primary_email?: string | null;
    tax_or_reg_id?: string | null;
    kyc_status?: KycStatus;
    notes?: string | null;
  }) =>
    request<OrganizationResponse>("/api/v1/organizations", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateOrganization: (
    orgId: string,
    payload: {
      name?: string;
      org_type?: OrganizationType;
      primary_contact_name?: string | null;
      primary_phone_e164?: string | null;
      primary_email?: string | null;
      tax_or_reg_id?: string | null;
      kyc_status?: KycStatus;
      notes?: string | null;
    }
  ) =>
    request<OrganizationResponse>(`/api/v1/organizations/${orgId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  // Document Vault / Site Media
  listCandidateMedia: (candidateId: string, mediaTag?: MediaTag) =>
    request<SiteMediaResponse[]>(
      `/api/v1/candidates/${candidateId}/media${buildQuery({ media_tag: mediaTag })}`
    ),

  uploadCandidateMedia: (
    candidateId: string,
    file: File,
    mediaTag: MediaTag,
    opts?: { capturedAt?: string; exifLat?: number; exifLng?: number }
  ) => {
    const form = new FormData();
    form.append("file", file);
    form.append("media_tag", mediaTag);
    if (opts?.capturedAt) form.append("captured_at", opts.capturedAt);
    if (opts?.exifLat !== undefined) form.append("exif_lat", String(opts.exifLat));
    if (opts?.exifLng !== undefined) form.append("exif_lng", String(opts.exifLng));
    return request<SiteMediaResponse>(`/api/v1/candidates/${candidateId}/media`, {
      method: "POST",
      body: form,
    });
  },

  fetchMediaBlob: async (mediaId: string, download = false): Promise<Blob> => {
    const headers = new Headers();
    headers.set("X-App-Mode", activeAppMode);
    const token = getStoredToken();
    if (token) headers.set("Authorization", `Bearer ${token}`);
    const res = await fetch(
      `${API_BASE}/api/v1/media/${mediaId}${download ? "?download=true" : ""}`,
      { headers }
    );
    if (!res.ok) {
      throw new ApiError(`Failed to load media (${res.status})`, res.status);
    }
    return res.blob();
  },

  deleteMedia: (mediaId: string) =>
    request<void>(`/api/v1/media/${mediaId}`, {
      method: "DELETE",
    }),

  // Technical Site Survey (TSS)
  getTss: (candidateId: string) =>
    request<TechnicalSiteSurveyResponse | null>(`/api/v1/candidates/${candidateId}/tss`),

  upsertTss: (candidateId: string, payload: TechnicalSiteSurveyPayload) =>
    request<TechnicalSiteSurveyResponse>(`/api/v1/candidates/${candidateId}/tss`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deleteTss: (candidateId: string) =>
    request<void>(`/api/v1/candidates/${candidateId}/tss`, {
      method: "DELETE",
    }),

  // Contracts & Leases
  listContracts: (candidateId: string) =>
    request<ContractLeaseResponse[]>(`/api/v1/candidates/${candidateId}/contracts`),

  createContract: (candidateId: string, payload: ContractLeasePayload) =>
    request<ContractLeaseResponse>(`/api/v1/candidates/${candidateId}/contracts`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateContract: (
    candidateId: string,
    contractId: string,
    payload: ContractLeasePayload
  ) =>
    request<ContractLeaseResponse>(
      `/api/v1/candidates/${candidateId}/contracts/${contractId}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      }
    ),

  deleteContract: (candidateId: string, contractId: string) =>
    request<void>(`/api/v1/candidates/${candidateId}/contracts/${contractId}`, {
      method: "DELETE",
    }),

  // Regulatory & Utility (DSO) Permits
  listPermits: (candidateId: string) =>
    request<PermitUtilityTaskResponse[]>(`/api/v1/candidates/${candidateId}/permits`),

  createPermit: (candidateId: string, payload: PermitUtilityTaskPayload) =>
    request<PermitUtilityTaskResponse>(`/api/v1/candidates/${candidateId}/permits`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updatePermit: (
    candidateId: string,
    permitId: string,
    payload: PermitUtilityTaskPayload
  ) =>
    request<PermitUtilityTaskResponse>(
      `/api/v1/candidates/${candidateId}/permits/${permitId}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      }
    ),

  deletePermit: (candidateId: string, permitId: string) =>
    request<void>(`/api/v1/candidates/${candidateId}/permits/${permitId}`, {
      method: "DELETE",
    }),

  provisionKenyaPermits: (candidateId: string) =>
    request<ProvisionChecklistResponse>(
      `/api/v1/candidates/${candidateId}/permits/provision-kenya-checklist`,
      { method: "POST" }
    ),

  // Stage 4B NTP Readiness & Immutable Inventory Handoff
  getHandoffReadiness: (candidateId: string) =>
    request<HandoffReadinessResponse>(`/api/v1/candidates/${candidateId}/handoff-readiness`),

  graduateNtp: (
    candidateId: string,
    payload: {
      inventory_site_id?: string | null;
      move_siblings_to_reserve?: boolean;
      notes?: string | null;
      sync_status?: HandoffSyncStatus;
    }
  ) =>
    request<GraduateNtpResponse>(`/api/v1/candidates/${candidateId}/graduate-ntp`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getHandoffSnapshot: (candidateId: string) =>
    request<InventoryHandoffSnapshotResponse | null>(
      `/api/v1/candidates/${candidateId}/handoff-snapshot`
    ),

  fetchHandoffSnapshotJsonBlob: async (candidateId: string): Promise<Blob> => {
    const headers = new Headers();
    headers.set("X-App-Mode", activeAppMode);
    const token = getStoredToken();
    if (token) headers.set("Authorization", `Bearer ${token}`);
    const res = await fetch(`${API_BASE}/api/v1/candidates/${candidateId}/handoff-snapshot/json`, {
      headers,
    });
    if (!res.ok) {
      throw new ApiError(`Failed to download snapshot JSON (${res.status})`, res.status);
    }
    return res.blob();
  },

  // Phase 5: Mobile Scout PWA Intake, Voice AI & GIS Auto-Enrichment
  submitScoutSubmission: (args: {
    payload: ScoutSubmissionCreatePayload;
    photos?: File[];
    voiceNote?: File | null;
    appMode?: AppMode;
  }) => {
    const form = new FormData();
    form.append("payload", JSON.stringify(args.payload));
    if (args.photos) {
      for (const photo of args.photos) {
        form.append("photos", photo);
      }
    }
    if (args.voiceNote) {
      form.append("voice_note", args.voiceNote);
    }
    return request<ScoutSubmissionIngestResponse>("/api/v1/scout/submissions", {
      method: "POST",
      body: form,
      appMode: args.appMode,
    });
  },

  listScoutSubmissions: (params?: {
    candidate_id?: string;
    review_status?: SubmissionReviewStatus;
    limit?: number;
  }) =>
    request<ScoutSubmissionResponse[]>(`/api/v1/scout/submissions${buildQuery(params ?? {})}`),

  listCandidateSubmissions: (candidateId: string) =>
    request<ScoutSubmissionResponse[]>(`/api/v1/candidates/${candidateId}/submissions`),

  reprocessSubmissionAi: (submissionId: string) =>
    request<ScoutSubmissionResponse>(`/api/v1/scout/submissions/${submissionId}/reprocess-ai`, {
      method: "POST",
    }),

  applyAiDraft: (submissionId: string, payload: ApplyAiDraftRequest) =>
    request<ApplyAiDraftResponse>(`/api/v1/scout/submissions/${submissionId}/apply-ai-draft`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateSubmissionStatus: (submissionId: string, reviewStatus: SubmissionReviewStatus) =>
    request<ScoutSubmissionResponse>(`/api/v1/scout/submissions/${submissionId}/status`, {
      method: "PATCH",
      body: JSON.stringify({ review_status: reviewStatus }),
    }),

  enrichCandidate: (candidateId: string) =>
    request<SiteCandidateResponse>(`/api/v1/candidates/${candidateId}/enrich`, {
      method: "POST",
    }),

  // Phase 6: Executive Comparison Memo & Pipeline Chaser Alerts
  generateComparisonMemo: (ringId: string, candidateIds?: string[]) =>
    request<ComparisonMemoResponse>(`/api/v1/search-rings/${ringId}/comparison-memo`, {
      method: "POST",
      body: JSON.stringify(candidateIds?.length ? { candidate_ids: candidateIds } : {}),
    }),

  listAlerts: (params?: {
    status?: AlertStatus;
    severity?: AlertSeverity;
    alert_type?: AlertType;
    entity_type?: string;
    entity_id?: string;
    include_resolved?: boolean;
    limit?: number;
  }) => request<AlertResponse[]>(`/api/v1/alerts${buildQuery(params ?? {})}`),

  getAlertsSummary: () => request<AlertSummaryResponse>("/api/v1/alerts/summary"),

  runPipelineChaser: (payload?: RunChaserRequest) =>
    request<RunChaserResponse>("/api/v1/alerts/run-chaser", {
      method: "POST",
      body: JSON.stringify(payload ?? {}),
    }),

  acknowledgeAlert: (alertId: string) =>
    request<AlertResponse>(`/api/v1/alerts/${alertId}/acknowledge`, {
      method: "POST",
    }),

  resolveAlert: (alertId: string) =>
    request<AlertResponse>(`/api/v1/alerts/${alertId}/resolve`, {
      method: "POST",
    }),
};
