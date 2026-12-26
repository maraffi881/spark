export type AppMode = "live" | "playground";

export type UserRole =
  | "ADMIN"
  | "ACQUISITION_MGR"
  | "FIELD_SCOUT"
  | "ENGINEER"
  | "LEGAL"
  | "VIEWER";

export type OrganizationType =
  | "LANDLORD_INDIVIDUAL"
  | "LANDLORD_CORPORATE"
  | "HOST_SITE_CHAIN"
  | "RIDER_ASSOCIATION"
  | "EV_FINANCIER"
  | "UTILITY_DSO"
  | "REGULATOR"
  | "CONTRACTOR";

export type KycStatus = "UNVERIFIED" | "PENDING" | "VERIFIED" | "FLAGGED";

export type DemandSourceType =
  | "RIDER_ASSOCIATION"
  | "SCOUT_STAGE_COUNT"
  | "SHADOW_PETROL_SWAP"
  | "TRIP_ANCHOR"
  | "FINANCIER_HEATMAP"
  | "HOST_SITE_OFFER"
  | "LIVE_STATION_SPILLOVER";

export type DemandLeadStatus = "NEW" | "VALIDATED" | "ASSIGNED_TO_RING" | "DISMISSED";

export type SearchRingStatus =
  | "PROPOSED"
  | "APPROVED"
  | "SCOUTING"
  | "SITE_LOCKED"
  | "FULFILLED"
  | "ON_HOLD"
  | "CANCELLED";

export type CandidateStage =
  | "DRAFT_INTAKE"
  | "KNOCKOUT_REVIEW"
  | "SCORING_FIRST_VISIT"
  | "SHORTLISTED"
  | "LOI_SIGNED"
  | "SITE_LOCKED_4A"
  | "RTB_NTP_4B"
  | "GRADUATED_TO_INVENTORY"
  | "RESERVE_BACKUP"
  | "REJECTED_GRAVEYARD";

export type KnockoutStatus = "PENDING" | "PASSED" | "FAILED";
export type DecisionTier = "UNSCORED" | "GREEN" | "AMBER" | "RED";

export type KnockoutRuleCode =
  | "TITLE_AUTHORITY"
  | "ROAD_RESERVE"
  | "HV_WAYLEAVE"
  | "MIN_FOOTPRINT_250SQM"
  | "SEVERE_FLOOD_RISK"
  | "PERMANENT_SHADING_25PCT"
  | "NO_SUBLETTING_COMMERCIAL";

export type KnockoutCheckResult = "PENDING" | "PASS" | "FAIL" | "WAIVED_BY_ADMIN";

export type RubricCategoryCode =
  | "DEMAND_ACCESS"
  | "SOLAR_FOOTPRINT"
  | "GRID_UTILITY"
  | "COMMERCIAL_LEGAL"
  | "ECOSYSTEM_PARTNER";

export type CollectionStage = "AUTO_ENRICHED" | "FIRST_VISIT" | "TSS";
export type OperationalSiteStatus = "BUILDING" | "LIVE" | "DECOMMISSIONED";
export type MapLayerName =
  | "demand_leads"
  | "search_rings"
  | "active_candidates"
  | "graveyard_lots"
  | "operational_sites";

export interface HealthResponse {
  status: string;
  app: string;
  version: string;
  auth_mode: string;
  mode?: AppMode;
  database: string;
  postgis_version: string | null;
  storage: {
    backend: string;
    status: string;
  };
}

export interface PlaygroundCountsOut {
  demand_leads: number;
  search_rings: number;
  site_candidates: number;
  operational_sites: number;
}

export interface PlaygroundStatusResponse {
  active_mode: AppMode;
  playground_counts: PlaygroundCountsOut;
}

export interface PlaygroundResetResponse {
  status: string;
  mode: AppMode;
  counts: Record<string, number>;
}

export interface UserResponse {
  id: string;
  email: string;
  full_name: string;
  phone_e164: string | null;
  role: UserRole;
  is_active: boolean;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  user: UserResponse;
}

export interface OrganizationResponse {
  id: string;
  name: string;
  org_type: OrganizationType;
  country_code: string;
  primary_contact_name: string | null;
  primary_phone_e164: string | null;
  primary_email: string | null;
  tax_or_reg_id: string | null;
  kyc_status: KycStatus;
  notes: string | null;
  created_at: string;
}

export interface DemandLeadCreate {
  title: string;
  country_code?: string;
  city_county: string;
  source_type: DemandSourceType;
  source_org_id?: string | null;
  lat?: number | null;
  lng?: number | null;
  bike_count_0800?: number | null;
  bike_count_1300?: number | null;
  bike_count_1800?: number | null;
  estimated_daily_riders?: number | null;
  interview_notes?: string | null;
  status?: DemandLeadStatus;
}

export interface DemandLeadResponse {
  id: string;
  title: string;
  country_code: string;
  city_county: string;
  source_type: DemandSourceType;
  source_org_id: string | null;
  lat: number | null;
  lng: number | null;
  area_polygon: Record<string, unknown> | null;
  bike_count_0800: number | null;
  bike_count_1300: number | null;
  bike_count_1800: number | null;
  estimated_daily_riders: number | null;
  interview_notes: string | null;
  status: DemandLeadStatus;
  created_by: string | null;
  created_at: string;
}

export interface OperationalSiteConflictOut {
  inventory_site_id: string;
  name: string;
  operational_status: string;
  distance_m: number;
}

export interface ApprovedRingConflictOut {
  ring_id: string;
  ring_code: string;
  name: string;
  status: string;
  distance_m: number;
}

export interface CannibalizationCheckOut {
  buffer_meters: number;
  has_conflict: boolean;
  nearest_live_site_m: number | null;
  operational_site_conflicts: OperationalSiteConflictOut[];
  approved_ring_conflicts: ApprovedRingConflictOut[];
}

export interface SearchRingCreate {
  ring_code: string;
  name: string;
  country_code?: string;
  city_county: string;
  center_lat: number;
  center_lng: number;
  radius_meters?: number;
  priority_rank?: number;
  min_buffer_meters?: number;
  target_monthly_rent_cap?: number | null;
  currency_code?: string;
  demand_lead_ids?: string[];
}

export interface SearchRingResponse {
  id: string;
  ring_code: string;
  name: string;
  country_code: string;
  city_county: string;
  center_lat: number;
  center_lng: number;
  radius_meters: number;
  custom_boundary: Record<string, unknown> | null;
  status: SearchRingStatus;
  priority_rank: number;
  min_buffer_meters: number;
  nearest_live_site_m: number | null;
  target_monthly_rent_cap: string | number | null;
  currency_code: string;
  owner_user_id: string | null;
  approved_by: string | null;
  approved_at: string | null;
  created_at: string;
  demand_lead_ids: string[];
  candidate_count: number;
  cannibalization_check: CannibalizationCheckOut | null;
}

export interface GraveyardProximityHitOut {
  candidate_id: string;
  candidate_code: string;
  name: string;
  distance_m: number;
  graveyard_reason_codes: string[];
  graveyard_notes: string | null;
  rejected_at: string | null;
}

export interface CostDeltaBreakdownOut {
  currency_code: string;
  extra_civil_capex: string | number;
  grid_tiein_capex: string | number;
  solar_bess_delta_capex: string | number;
  rent_36m_local: string | number;
  rent_source: string;
  monthly_base_rent: string | number | null;
  rent_free_grace_months: number;
  escalation_pct: string | number | null;
  escalation_interval_months: number | null;
  cost_delta_3yr_local: string | number;
  cost_delta_3yr_usd: string | number;
  fx_rate_to_usd: string | number;
}

export interface SiteCandidateCreate {
  candidate_code: string;
  search_ring_id: string;
  name: string;
  lat: number;
  lng: number;
  address_description?: string | null;
  parcel_lr_number?: string | null;
  landlord_org_id?: string | null;
  is_host_site_partner?: boolean;
  usable_area_sqm?: number | null;
  asking_rent_monthly?: number | null;
  currency_code?: string;
  est_civil_capex_delta?: number | null;
  est_grid_tiein_capex?: number | null;
  est_solar_bess_delta?: number | null;
  fx_rate_to_usd?: number | null;
}

export interface SiteCandidateUpdate {
  name?: string;
  lat?: number;
  lng?: number;
  address_description?: string | null;
  parcel_lr_number?: string | null;
  landlord_org_id?: string | null;
  is_host_site_partner?: boolean;
  usable_area_sqm?: number | null;
  asking_rent_monthly?: number | null;
  currency_code?: string;
  est_civil_capex_delta?: number | null;
  est_grid_tiein_capex?: number | null;
  est_solar_bess_delta?: number | null;
  fx_rate_to_usd?: number | null;
}

export interface RejectionHistoryEntry {
  rejected_at?: string | null;
  rejected_by?: string | null;
  previous_stage?: string | null;
  search_ring_id?: string | null;
  reason_codes?: string[];
  notes?: string | null;
  reopened_at?: string | null;
  reopened_by?: string | null;
  reopen_notes?: string | null;
  reopened_into_ring_id?: string | null;
}

export interface SiteCandidateResponse {
  id: string;
  candidate_code: string;
  search_ring_id: string;
  name: string;
  lat: number;
  lng: number;
  parcel_polygon: Record<string, unknown> | null;
  address_description: string | null;
  parcel_lr_number: string | null;
  landlord_org_id: string | null;
  is_host_site_partner: boolean;
  usable_area_sqm: string | number | null;
  stage: CandidateStage;
  knockout_status: KnockoutStatus;
  graveyard_reason_codes: string[] | null;
  graveyard_notes: string | null;
  rejected_at: string | null;
  rejection_history: RejectionHistoryEntry[];
  rubric_version_id: string | null;
  provisional_score: string | number | null;
  score_completeness_pct: string | number | null;
  final_score: string | number | null;
  decision_tier: DecisionTier;
  asking_rent_monthly: string | number | null;
  currency_code: string;
  est_civil_capex_delta: string | number | null;
  est_grid_tiein_capex: string | number | null;
  est_solar_bess_delta: string | number | null;
  cost_delta_3yr_local: string | number | null;
  cost_delta_3yr_usd: string | number | null;
  fx_rate_to_usd: string | number | null;
  auto_enrichment_json: Record<string, unknown> | null;
  inventory_site_id: string | null;
  scouted_by: string | null;
  created_at: string;
  updated_at: string;
  graveyard_warnings: GraveyardProximityHitOut[];
  cost_delta_breakdown: CostDeltaBreakdownOut | null;
}

export interface KnockoutCheckOut {
  id: string | null;
  candidate_id: string;
  rule_code: KnockoutRuleCode;
  result: KnockoutCheckResult;
  evidence_note: string | null;
  checked_by: string | null;
  checked_at: string | null;
}

export interface CandidateKnockoutsResponse {
  candidate_id: string;
  knockout_status: KnockoutStatus;
  checks: KnockoutCheckOut[];
}

export interface RubricCriterionOut {
  id: string;
  rubric_version_id: string;
  category_code: RubricCategoryCode;
  criterion_code: string;
  display_name: string;
  weight_points: string | number;
  collection_stage: CollectionStage;
  anchor_1_desc: string;
  anchor_3_desc: string;
  anchor_5_desc: string;
}

export interface RubricVersionOut {
  id: string;
  version_label: string;
  is_active: boolean;
  green_threshold: string | number;
  amber_threshold: string | number;
  total_weight: string | number;
  created_at: string;
  criteria: RubricCriterionOut[];
}

export interface CandidateScoreOut {
  id: string;
  candidate_id: string;
  criterion_id: string;
  criterion_code: string;
  category_code: RubricCategoryCode;
  display_name: string;
  weight_points: string | number;
  score_1_to_5: number;
  weighted_points: string | number;
  source_stage: CollectionStage;
  rationale: string | null;
  scored_by: string | null;
  scored_at: string;
}

export interface CandidateScoresResponse {
  candidate_id: string;
  rubric_version_id: string;
  rubric_version_label: string;
  green_threshold: string | number;
  amber_threshold: string | number;
  scored_criteria_count: number;
  total_criteria_count: number;
  provisional_score: string | number | null;
  score_completeness_pct: string | number;
  final_score: string | number | null;
  decision_tier: DecisionTier;
  scores: CandidateScoreOut[];
}

export interface CandidateTransitionResponse {
  candidate_id: string;
  candidate_code: string;
  previous_stage: CandidateStage;
  current_stage: CandidateStage;
  knockout_status: KnockoutStatus;
  decision_tier: DecisionTier;
  inventory_site_id: string | null;
  candidate: SiteCandidateResponse;
}

export interface GeoJsonFeature {
  type: "Feature";
  id: string;
  geometry: {
    type: string;
    coordinates: unknown;
  };
  properties: Record<string, unknown>;
}

export interface MapGeoJsonResponse {
  type: "FeatureCollection";
  features: GeoJsonFeature[];
  metadata: {
    active_layers: MapLayerName[];
    counts_by_layer: Record<string, number>;
    total_features: number;
  };
}

export interface AuditLogOut {
  id: string;
  entity_type: string;
  entity_id: string;
  action: string;
  actor_user_id: string | null;
  actor_type: "HUMAN" | "AI_AGENT" | "SYSTEM";
  before_json: Record<string, unknown> | null;
  after_json: Record<string, unknown> | null;
  created_at: string;
}

// ---------------------------------------------------------------------------
// Phase 4: Document Vault, TSS, Contracts, Permits & Inventory Handoff
// ---------------------------------------------------------------------------

export type MediaTag =
  | "STREET_ACCESS"
  | "LOT_INTERIOR"
  | "SKY_VIEW_SHADING"
  | "TRANSFORMER_POLE"
  | "NEIGHBORS"
  | "TSS_DRAWING"
  | "TITLE_DOC"
  | "LEASE_PDF"
  | "PERMIT_PDF"
  | "OTHER";

export interface SiteMediaResponse {
  id: string;
  candidate_id: string;
  submission_id: string | null;
  media_tag: MediaTag;
  filename: string;
  storage_key: string;
  mime_type: string;
  size_bytes: number | null;
  download_url: string;
  exif_lat: number | null;
  exif_lng: number | null;
  captured_at: string | null;
  uploaded_by: string | null;
  created_at: string;
}

export type SoilType =
  | "PAVED"
  | "COMPACTED_MURRAM"
  | "RED_SOIL"
  | "ROCKY"
  | "BLACK_COTTON";

export type TssStatus =
  | "SCHEDULED"
  | "IN_PROGRESS"
  | "SUBMITTED"
  | "APPROVED"
  | "FAILED_TECHNICAL";

export interface EcosystemStallsBreakdown {
  cafe_sqm?: number | null;
  repair_sqm?: number | null;
  shower_sqm?: number | null;
  restroom_sqm?: number | null;
  shower_restroom_sqm?: number | null;
  notes?: string | null;
}

export interface TechnicalSiteSurveyPayload {
  survey_date?: string | null;
  kplc_transformer_id?: string | null;
  distance_to_3phase_m?: number | null;
  transformer_headroom_kva?: number | null;
  soil_type?: SoilType | null;
  drainage_plan?: string | null;
  planned_charging_bays?: number | null;
  planned_solar_kwp?: number | null;
  planned_bess_kwh?: number | null;
  ecosystem_stalls_json?: EcosystemStallsBreakdown | null;
  binding_capex_civil?: number | null;
  binding_capex_grid?: number | null;
  binding_capex_solar_power?: number | null;
  apply_solar_capex_to_delta?: boolean;
  currency_code?: string;
  tss_status?: TssStatus;
}

export interface TechnicalSiteSurveyResponse {
  id: string;
  candidate_id: string;
  engineer_id: string | null;
  survey_date: string | null;
  kplc_transformer_id: string | null;
  distance_to_3phase_m: number | null;
  transformer_headroom_kva: string | number | null;
  soil_type: SoilType | null;
  drainage_plan: string | null;
  planned_charging_bays: number | null;
  planned_solar_kwp: string | number | null;
  planned_bess_kwh: string | number | null;
  ecosystem_stalls_json: EcosystemStallsBreakdown | null;
  binding_capex_civil: string | number | null;
  binding_capex_grid: string | number | null;
  binding_capex_solar_power: string | number | null;
  currency_code: string;
  tss_status: TssStatus;
  approved_by: string | null;
  approved_at: string | null;
  cost_delta_breakdown: CostDeltaBreakdownOut | null;
}

export type ContractType =
  | "LOI"
  | "CONDITIONAL_LEASE"
  | "FULL_LEASE"
  | "HOST_SITE_REV_SHARE";

export type ContractStatus =
  | "DRAFT"
  | "IN_NEGOTIATION"
  | "SIGNED_CONDITIONAL"
  | "ACTIVE"
  | "EXPIRED"
  | "TERMINATED";

export interface ContractLeasePayload {
  landlord_org_id?: string | null;
  contract_type?: ContractType;
  status?: ContractStatus;
  ardhisasa_title_verified?: boolean;
  title_search_date?: string | null;
  monthly_base_rent?: number | null;
  revenue_share_pct?: number | null;
  security_deposit?: number | null;
  currency_code?: string;
  term_months?: number | null;
  rent_free_grace_months?: number;
  escalation_pct?: number | null;
  escalation_interval_months?: number | null;
  has_permit_escape_clause?: boolean;
  permits_subletting_ecosystem?: boolean;
  has_equipment_removal_right?: boolean;
  signed_date?: string | null;
  commencement_date?: string | null;
  expiry_date?: string | null;
  document_media_id?: string | null;
}

export interface ContractLeaseResponse {
  id: string;
  candidate_id: string;
  landlord_org_id: string | null;
  landlord_org_name: string | null;
  landlord_kyc_status: KycStatus | null;
  contract_type: ContractType;
  status: ContractStatus;
  ardhisasa_title_verified: boolean;
  title_search_date: string | null;
  monthly_base_rent: string | number | null;
  revenue_share_pct: string | number | null;
  security_deposit: string | number | null;
  currency_code: string;
  term_months: number | null;
  rent_free_grace_months: number | null;
  escalation_pct: string | number | null;
  escalation_interval_months: number | null;
  has_permit_escape_clause: boolean;
  permits_subletting_ecosystem: boolean;
  has_equipment_removal_right: boolean;
  signed_date: string | null;
  commencement_date: string | null;
  expiry_date: string | null;
  document_media_id: string | null;
  clause_warnings: string[];
  cost_delta_breakdown: CostDeltaBreakdownOut | null;
}

export type PermitCategory =
  | "DSO_GRID_INTERCONNECTION"
  | "ENERGY_REGULATOR_EPRA"
  | "ENVIRONMENTAL_NEMA"
  | "COUNTY_ZONING_CHANGE_OF_USER"
  | "COUNTY_BUILDING_CANOPY"
  | "COUNTY_SBP"
  | "PUBLIC_HEALTH_CAFE_SHOWER"
  | "FIRE_SAFETY_BATTERY"
  | "WAYLEAVE_TRENCHING";

export type PermitStatus =
  | "NOT_STARTED"
  | "DOCS_PREPARING"
  | "SUBMITTED"
  | "INSPECTION_SCHEDULED"
  | "QUOTED_AWAITING_PAYMENT"
  | "APPROVED"
  | "REJECTED"
  | "BLOCKED";

export interface PermitUtilityTaskPayload {
  category?: PermitCategory;
  authority_name?: string;
  reference_number?: string | null;
  status?: PermitStatus;
  is_mandatory_for_ntp?: boolean;
  quoted_fee_amount?: number | null;
  currency_code?: string;
  submitted_at?: string | null;
  due_or_expiry_date?: string | null;
  approved_at?: string | null;
  owner_user_id?: string | null;
  blocker_notes?: string | null;
  certificate_media_id?: string | null;
}

export interface PermitUtilityTaskResponse {
  id: string;
  candidate_id: string;
  category: PermitCategory;
  authority_name: string;
  reference_number: string | null;
  status: PermitStatus;
  is_mandatory_for_ntp: boolean;
  quoted_fee_amount: string | number | null;
  currency_code: string;
  submitted_at: string | null;
  due_or_expiry_date: string | null;
  approved_at: string | null;
  owner_user_id: string | null;
  blocker_notes: string | null;
  certificate_media_id: string | null;
}

export interface ProvisionChecklistResponse {
  candidate_id: string;
  created_count: number;
  skipped_count: number;
  created_categories: PermitCategory[];
  permits: PermitUtilityTaskResponse[];
}

export type HandoffSyncStatus =
  | "EXPORTED_MANUAL"
  | "WEBHOOK_PENDING"
  | "SYNCED"
  | "SYNC_FAILED";

export interface HandoffGateCheckItem {
  key: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface SiblingCandidateOut {
  id: string;
  candidate_code: string;
  name: string;
  stage: CandidateStage;
  decision_tier: string;
}

export interface HandoffReadinessResponse {
  candidate_id: string;
  candidate_code: string;
  current_stage: CandidateStage;
  ready_for_ntp: boolean;
  already_graduated: boolean;
  suggested_inventory_site_id: string;
  checks: HandoffGateCheckItem[];
  gate_failures: string[];
  mandatory_permits_total: number;
  mandatory_permits_approved: number;
  sibling_candidates: SiblingCandidateOut[];
}

export interface InventoryHandoffSnapshotResponse {
  id: string;
  candidate_id: string;
  inventory_site_id: string;
  ntp_issued_by: string | null;
  ntp_issued_at: string;
  snapshot_payload: Record<string, unknown>;
  sync_status: HandoffSyncStatus;
  synced_at: string | null;
}

export interface GraduateNtpResponse {
  candidate_id: string;
  candidate_code: string;
  inventory_site_id: string;
  previous_stage: CandidateStage;
  current_stage: CandidateStage;
  ring_status: string;
  siblings_moved_to_reserve: string[];
  snapshot: InventoryHandoffSnapshotResponse;
}

// ---------------------------------------------------------------------------
// Phase 5: Mobile Scout PWA Intake, Voice AI Extraction & GIS Auto-Enrichment
// ---------------------------------------------------------------------------

export type SubmissionChannel = "MOBILE_PWA" | "WEB_MANUAL";
export type SubmissionReviewStatus = "RAW" | "NEEDS_FOLLOWUP" | "VERIFIED" | "DISCARDED";

export interface ScoutPhotoMetadataIn {
  media_tag: MediaTag;
  captured_at?: string | null;
  exif_lat?: number | null;
  exif_lng?: number | null;
}

export interface ScoutSubmissionCreatePayload {
  client_local_id: string;
  search_ring_id?: string | null;
  candidate_id?: string | null;
  name?: string | null;
  address_description?: string | null;
  lat: number;
  lng: number;
  gps_accuracy_m?: number | null;
  captured_offline_at?: string | null;
  channel?: SubmissionChannel;
  landlord_name?: string | null;
  landlord_phone?: string | null;
  asking_rent_kes?: number | null;
  estimated_sqm?: number | null;
  quick_notes?: string | null;
  knockout_flags?: Record<string, boolean>;
  transcript_hint?: string | null;
  photo_metadata?: ScoutPhotoMetadataIn[];
}

export interface AiExtractedPayload {
  landlord_name?: string | null;
  landlord_phone?: string | null;
  asking_rent_kes?: number | null;
  estimated_sqm?: number | null;
  observations?: string | null;
  risk_flags?: string[];
  language_detected?: string;
  confidence?: number;
  provider?: string;
  missing_or_low_confidence?: string[];
  error_note?: string | null;
  applied_by?: string | null;
  applied_at?: string | null;
  scout_quick_fields?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface ScoutSubmissionResponse {
  id: string;
  client_local_id: string;
  candidate_id: string | null;
  candidate_code: string | null;
  candidate_name: string | null;
  channel: SubmissionChannel;
  submitted_by: string;
  submitted_by_name: string | null;
  lat: number | null;
  lng: number | null;
  gps_accuracy_m: string | number | null;
  captured_offline_at: string | null;
  voice_note_url: string | null;
  voice_media_id: string | null;
  voice_transcript: string | null;
  ai_extracted_payload: AiExtractedPayload | null;
  missing_items: string[];
  review_status: SubmissionReviewStatus;
  synced_at: string;
  created_at: string;
  media: SiteMediaResponse[];
}

export interface ScoutSubmissionIngestResponse {
  idempotent_replay: boolean;
  submission: ScoutSubmissionResponse;
  candidate: SiteCandidateResponse;
  graveyard_warnings: GraveyardProximityHitOut[];
}

export interface ApplyAiDraftRequest {
  name?: string | null;
  address_description?: string | null;
  landlord_name?: string | null;
  landlord_phone?: string | null;
  asking_rent_kes?: number | null;
  estimated_sqm?: number | null;
  observations?: string | null;
  risk_flags?: string[];
  apply_risk_flags_to_knockouts?: boolean;
  advance_to_knockout_review?: boolean;
}

export interface ApplyAiDraftResponse {
  submission: ScoutSubmissionResponse;
  candidate: SiteCandidateResponse;
  landlord_org_id: string | null;
  landlord_org_created: boolean;
  knockouts_flagged: string[];
}

// ---------------------------------------------------------------------------
// Phase 6: Executive Comparison Memo & Pipeline Chaser Alerts
// ---------------------------------------------------------------------------

export interface MemoCategoryBreakdown {
  category_code: string;
  category_label: string;
  earned_points: number;
  max_weight: number;
  attainment_pct: number;
}

export interface MemoCandidateSummary {
  candidate_id: string;
  candidate_code: string;
  name: string;
  stage: string;
  knockout_status: string;
  decision_tier: string;
  score_type: "FINAL" | "PROVISIONAL" | "UNSCORED" | string;
  effective_score: number | null;
  completeness_pct: number;
  cost_delta_3yr_local: number;
  cost_delta_3yr_usd: number;
  currency_code: string;
  cost_vs_lowest_local: number;
  cost_vs_lowest_usd: number;
  rent_source: string;
  monthly_base_rent: number | null;
  rent_free_grace_months: number;
  escalation_pct: number | null;
  usable_area_sqm: number | null;
  strengths: string[];
  weaknesses: string[];
  categories: MemoCategoryBreakdown[];
  tss_summary: Record<string, unknown>;
  kplc_summary: Record<string, unknown>;
  lease_risks: string[];
  ardhisasa_title_verified: boolean;
  landlord_kyc_status: string | null;
  landlord_name: string | null;
}

export interface ComparisonMemoResponse {
  search_ring_id: string;
  ring_code: string;
  ring_name: string;
  city_county: string;
  rubric_version: string | null;
  generated_at: string;
  provider: "gemini" | "template_fallback" | string;
  model: string | null;
  fallback_reason: string | null;
  recommended_candidate_id: string | null;
  recommended_candidate_code: string | null;
  runner_up_candidate_code: string | null;
  pii_masked: boolean;
  memo_markdown: string;
  candidates: MemoCandidateSummary[];
}

export type AlertSeverity = "INFO" | "WARNING" | "CRITICAL";

export type AlertType =
  | "CANDIDATE_STALLED"
  | "MISSING_TITLE_OR_KYC_4A"
  | "PERMIT_OR_QUOTE_EXPIRING"
  | "RING_SCOUTING_LOW_CANDIDATES";

export type AlertStatus = "OPEN" | "ACKNOWLEDGED" | "RESOLVED";

export interface AlertResponse {
  id: string;
  dedup_key: string;
  alert_type: AlertType;
  severity: AlertSeverity;
  status: AlertStatus;
  entity_type: string;
  entity_id: string;
  title: string;
  message: string;
  metadata_json: Record<string, unknown> | null;
  due_date: string | null;
  detected_at: string;
  last_seen_at: string;
  acknowledged_by: string | null;
  acknowledged_at: string | null;
  resolved_at: string | null;
  email_sent_at: string | null;
}

export interface AlertSummaryResponse {
  open_count: number;
  acknowledged_count: number;
  critical_open_count: number;
  warning_open_count: number;
  info_open_count: number;
  by_type_open: Record<string, number>;
}

export interface RunChaserRequest {
  send_email?: boolean;
  dry_run?: boolean;
  stalled_days?: number;
  permit_expiry_days?: number;
  ring_scouting_days?: number;
  min_viable_candidates?: number;
}

export interface RunChaserResponse {
  ran_at: string;
  dry_run: boolean;
  thresholds: Record<string, number>;
  total_detected: number;
  created_count: number;
  updated_count: number;
  resolved_count: number;
  by_type: Record<string, number>;
  email_status: string;
  email_detail: string | null;
  digest_subject: string | null;
  digest_text: string | null;
  alerts: AlertResponse[];
}
