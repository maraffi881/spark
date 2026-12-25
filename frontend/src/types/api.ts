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
  database: string;
  postgis_version: string | null;
  storage: {
    backend: string;
    status: string;
  };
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
