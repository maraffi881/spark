# VoltBay Site Planner — Data Model Specification

**Version:** 1.1 *(Mobile PWA–Only Field Intake)*  
**Target Engine:** PostgreSQL 16 + PostGIS (`EPSG:4326` / WGS84)  
**Related Document:** [Site Planner Requirements Specification](file:///Users/marttiylikoski/web-projects/agy2-projects/SPARK/docs/site-planner-requirements.md)

---

## 1. Core Architectural Separation

To keep operational systems lean and avoid polluting live station records with hundreds of unvetted leads, data is strictly partitioned into two boundaries:

1. **`site_planner` schema (Owned by this app):** Demand Leads, Search Rings, Candidate Lots, Scout Submissions, Knockouts, Graveyard Layer, Scores, Technical Site Surveys, Leases/Contracts, and Permits.
2. **Operational `inventory` boundary (External / Downstream):** Site Planner never directly mutates live operational assets. Upon **Stage 4B Ready-to-Build (NTP Issued)**, Site Planner writes an immutable record to `inventory_handoff_snapshots`, dispatches it to the Inventory/Rollout service, and stores the returned `inventory_site_id`. A lightweight read-only mirror table (`operational_sites_mirror`) stores live/under-construction coordinates and utilization metrics for map overlays and cannibalization checks.

---

## 2. Entity-Relationship Diagram

```mermaid
erDiagram
    users ||--o{ search_rings : owns
    users ||--o{ site_candidates : scouts_or_manages
    users ||--o{ activity_audit_log : performs

    organizations ||--o{ demand_leads : sources
    organizations ||--o{ site_candidates : landlord_or_host
    organizations ||--o{ contracts_leases : counterparty

    demand_leads }o--o{ search_rings : justifies
    search_rings ||--o{ site_candidates : contains

    site_candidates ||--o{ scout_submissions : receives
    site_candidates ||--o{ site_media : attaches
    site_candidates ||--o{ knockout_checks : evaluates
    site_candidates ||--o{ candidate_scores : scored_by
    site_candidates ||--o| technical_site_surveys : surveyed_by
    site_candidates ||--o{ contracts_leases : governed_by
    site_candidates ||--o{ permit_utility_tasks : requires
    site_candidates ||--o| inventory_handoff_snapshots : graduates_via

    rubric_versions ||--o{ rubric_criteria : defines
    rubric_criteria ||--o{ candidate_scores : rates
    rubric_versions ||--o{ site_candidates : evaluated_under
```

---

## 3. Core Tables & Schema Details

### 3.1 `users` & `organizations`

**`users`** — Internal staff, scouts, engineers, legal officers, and read-only viewers.
| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `email` | `TEXT` | Unique, maps to Tailscale / SSO login |
| `full_name` | `TEXT` | NOT NULL |
| `phone_e164` | `TEXT` | Optional contact phone for field coordination |
| `role` | `ENUM` | `ADMIN`, `ACQUISITION_MGR`, `FIELD_SCOUT`, `ENGINEER`, `LEGAL`, `VIEWER` |
| `is_active` | `BOOLEAN` | Default `true` |
| `created_at` | `TIMESTAMPTZ` | Default `now()` |

**`organizations`** — Landlords, multi-site host partners, rider associations (BAK/SACCOs), EV financiers, and regulatory agencies.
| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `name` | `TEXT` | NOT NULL |
| `org_type` | `ENUM` | `LANDLORD_INDIVIDUAL`, `LANDLORD_CORPORATE`, `HOST_SITE_CHAIN`, `RIDER_ASSOCIATION`, `EV_FINANCIER`, `UTILITY_DSO`, `REGULATOR`, `CONTRACTOR` |
| `country_code` | `CHAR(2)` | Default `'KE'` |
| `primary_contact_name` | `TEXT` | |
| `primary_phone_e164` | `TEXT` | |
| `primary_email` | `TEXT` | |
| `tax_or_reg_id` | `TEXT` | KRA PIN, CR12 number, or National ID ref |
| `kyc_status` | `ENUM` | `UNVERIFIED`, `PENDING`, `VERIFIED`, `FLAGGED` |
| `notes` | `TEXT` | |
| `created_at` | `TIMESTAMPTZ` | Default `now()` |

---

### 3.2 Stage 1 & 2: `demand_leads` & `search_rings`

**`demand_leads`** — Stage 1 raw demand signals (boda stages, trip anchors, financier heatmaps, partner requests).
| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `title` | `TEXT` | e.g., `"Kawangware Stage 56 — Market Cluster"` |
| `country_code` | `CHAR(2)` | Default `'KE'` |
| `city_county` | `TEXT` | e.g., `"Nairobi"` |
| `source_type` | `ENUM` | `RIDER_ASSOCIATION`, `SCOUT_STAGE_COUNT`, `SHADOW_PETROL_SWAP`, `TRIP_ANCHOR`, `FINANCIER_HEATMAP`, `HOST_SITE_OFFER`, `LIVE_STATION_SPILLOVER` |
| `source_org_id` | `UUID` | FK → `organizations.id` (nullable) |
| `location_point` | `GEOGRAPHY(POINT, 4326)` | GIST indexed |
| `area_polygon` | `GEOGRAPHY(POLYGON, 4326)` | Optional catchment polygon; GIST indexed |
| `bike_count_0800` | `INT` | Morning peak count |
| `bike_count_1300` | `INT` | Midday dwell count |
| `bike_count_1800` | `INT` | Evening peak count |
| `estimated_daily_riders` | `INT` | Derived or estimated active rider pool |
| `interview_notes` | `TEXT` | Stage chairman feedback (tea/lunch habits, safety, pain points) |
| `status` | `ENUM` | `NEW`, `VALIDATED`, `ASSIGNED_TO_RING`, `DISMISSED` |
| `created_by` | `UUID` | FK → `users.id` |
| `created_at` | `TIMESTAMPTZ` | Default `now()` |

**`search_rings`** — Stage 2 target zones (`500 m–1 km` radius) approved for parallel candidate scouting.
| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `ring_code` | `TEXT` | Unique human code, e.g., `"KE-NBO-R004"` |
| `name` | `TEXT` | e.g., `"Kasarani Mwiki Junction Ring"` |
| `country_code` | `CHAR(2)` | Default `'KE'` |
| `city_county` | `TEXT` | NOT NULL |
| `center_point` | `GEOGRAPHY(POINT, 4326)` | NOT NULL, GIST indexed |
| `radius_meters` | `INT` | Default `750`, CHECK (`radius_meters BETWEEN 100 AND 5000`) |
| `custom_boundary` | `GEOGRAPHY(POLYGON, 4326)` | Optional override for roads/rivers/barriers |
| `status` | `ENUM` | `PROPOSED`, `APPROVED`, `SCOUTING`, `SITE_LOCKED`, `FULFILLED`, `ON_HOLD`, `CANCELLED` |
| `priority_rank` | `SMALLINT` | `1` (Highest) to `5` |
| `min_buffer_meters` | `INT` | Cannibalization check radius, default `1500` |
| `nearest_live_site_m` | `INT` | Auto-computed distance to nearest live/build site |
| `target_monthly_rent_cap` | `NUMERIC(12,2)` | Budget ceiling in local currency |
| `currency_code` | `CHAR(3)` | Default `'KES'` |
| `owner_user_id` | `UUID` | FK → `users.id` |
| `approved_by` | `UUID` | FK → `users.id` (nullable) |
| `approved_at` | `TIMESTAMPTZ` | |
| `created_at` | `TIMESTAMPTZ` | Default `now()` |

**`search_ring_leads`** (Join table) — `(search_ring_id UUID, demand_lead_id UUID)` PK.

---

### 3.3 Stage 3 & 4: `site_candidates`, `scout_submissions`, `site_media`

**`site_candidates`** — Individual competing lots (`A, B, C...`) inside a Search Ring. Also powers the **Rejected / Graveyard Layer**.
| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `candidate_code` | `TEXT` | Unique, e.g., `"KE-NBO-R004-A"` |
| `search_ring_id` | `UUID` | FK → `search_rings.id` (NOT NULL) |
| `name` | `TEXT` | Landmark/plot label |
| `location_point` | `GEOGRAPHY(POINT, 4326)` | NOT NULL, GIST indexed |
| `parcel_polygon` | `GEOGRAPHY(POLYGON, 4326)` | Optional surveyed lot boundary |
| `address_description` | `TEXT` | Road/landmark description (informal addressing common in KE) |
| `parcel_lr_number` | `TEXT` | Official Land Reference / Title number |
| `landlord_org_id` | `UUID` | FK → `organizations.id` (landlord or host-site chain) |
| `is_host_site_partner` | `BOOLEAN` | `true` if supermarket/fuel station/church compound |
| `usable_area_sqm` | `NUMERIC(8,2)` | Floor `250`, target `350–500` |
| `stage` | `ENUM` | `DRAFT_INTAKE`, `KNOCKOUT_REVIEW`, `SCORING_FIRST_VISIT`, `SHORTLISTED`, `LOI_SIGNED`, `SITE_LOCKED_4A`, `RTB_NTP_4B`, `GRADUATED_TO_INVENTORY`, `RESERVE_BACKUP`, `REJECTED_GRAVEYARD` |
| `knockout_status` | `ENUM` | `PENDING`, `PASSED`, `FAILED` |
| `graveyard_reason_codes` | `TEXT[]` | Array of codes when rejected (e.g., `{'FLOOD_ZONE','RENT_TOO_HIGH'}`) |
| `graveyard_notes` | `TEXT` | Free-text explanation for future re-scouting |
| `rejected_at` | `TIMESTAMPTZ` | |
| `rubric_version_id` | `UUID` | FK → `rubric_versions.id` |
| `provisional_score` | `NUMERIC(5,2)` | Normalized `0–100` across scored criteria |
| `score_completeness_pct` | `NUMERIC(5,2)` | `%` of total rubric weight scored so far |
| `final_score` | `NUMERIC(5,2)` | Populated only when `score_completeness_pct = 100` |
| `decision_tier` | `ENUM` | `UNSCORED`, `GREEN` (`80–100`), `AMBER` (`65–79`), `RED` (`<65`) |
| `asking_rent_monthly` | `NUMERIC(12,2)` | Initial scouted asking rent |
| `currency_code` | `CHAR(3)` | Default `'KES'` |
| `est_civil_capex_delta` | `NUMERIC(14,2)` | Extra grading/black-cotton-soil/drainage CapEx |
| `est_grid_tiein_capex` | `NUMERIC(14,2)` | Transformer / 3-phase trenching CapEx |
| `est_solar_bess_delta` | `NUMERIC(14,2)` | Extra BESS/canopy CapEx if grid/shading weak |
| `cost_delta_3yr_local` | `NUMERIC(14,2)` | Computed 3-Year Site Cost Delta (KES) |
| `cost_delta_3yr_usd` | `NUMERIC(14,2)` | Snapshot USD equivalent for investor comparison |
| `fx_rate_to_usd` | `NUMERIC(10,4)` | FX rate used at calculation time |
| `auto_enrichment_json` | `JSONB` | PVGIS `kwh_m2_yr`, nearby OSM POIs, flood layer flag, distance to nearest live site & graveyard hits |
| `inventory_site_id` | `TEXT` | External ID populated upon graduation (`NULL` before RTB/NTP) |
| `scouted_by` | `UUID` | FK → `users.id` |
| `created_at` | `TIMESTAMPTZ` | Default `now()` |
| `updated_at` | `TIMESTAMPTZ` | Default `now()` |

**`scout_submissions`** — Raw Mobile PWA or Web field capture log (offline-sync idempotency & auditable AI extraction trail).
| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `client_local_id` | `UUID` | Unique per `submitted_by`; guarantees idempotent offline PWA retry sync |
| `candidate_id` | `UUID` | FK → `site_candidates.id` (nullable until linked/created) |
| `channel` | `ENUM` | `MOBILE_PWA`, `WEB_MANUAL` |
| `submitted_by` | `UUID` | FK → `users.id` |
| `raw_gps_point` | `GEOGRAPHY(POINT, 4326)` | Captured from device Geolocation API |
| `gps_accuracy_m` | `NUMERIC(6,2)` | Reported GPS horizontal accuracy in meters |
| `captured_offline_at` | `TIMESTAMPTZ` | Original on-device capture timestamp before upload |
| `voice_note_url` | `TEXT` | Object storage key (WebM/M4A recorded via PWA) |
| `voice_transcript` | `TEXT` | Swahili/English transcript |
| `ai_extracted_payload` | `JSONB` | Structured fields extracted by intake pipeline |
| `missing_items` | `TEXT[]` | Validation warnings flagged client-side or on review |
| `review_status` | `ENUM` | `RAW`, `NEEDS_FOLLOWUP`, `VERIFIED`, `DISCARDED` |
| `synced_at` | `TIMESTAMPTZ` | Server receipt timestamp (Default `now()`) |
| `created_at` | `TIMESTAMPTZ` | Default `now()` |

**`site_media`** — Standardized photos and documents linked to candidates/submissions.
| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `candidate_id` | `UUID` | FK → `site_candidates.id` |
| `submission_id` | `UUID` | FK → `scout_submissions.id` (nullable) |
| `media_tag` | `ENUM` | `STREET_ACCESS`, `LOT_INTERIOR`, `SKY_VIEW_SHADING`, `TRANSFORMER_POLE`, `NEIGHBORS`, `TSS_DRAWING`, `TITLE_DOC`, `LEASE_PDF`, `PERMIT_PDF`, `OTHER` |
| `storage_key` | `TEXT` | Relative object key (local volume or S3/R2 bucket path) |
| `mime_type` | `TEXT` | |
| `exif_gps_point` | `GEOGRAPHY(POINT, 4326)` | Anti-fraud check against candidate pin |
| `captured_at` | `TIMESTAMPTZ` | |
| `uploaded_by` | `UUID` | FK → `users.id` |

---

### 3.4 Knockouts & Versioned Scoring Rubric

**`knockout_checks`** — Explicit audit trail for the 7 Stage-0 Hard Knockouts per candidate.
| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `candidate_id` | `UUID` | FK → `site_candidates.id` |
| `rule_code` | `ENUM` | `TITLE_AUTHORITY`, `ROAD_RESERVE`, `HV_WAYLEAVE`, `MIN_FOOTPRINT_250SQM`, `SEVERE_FLOOD_RISK`, `PERMANENT_SHADING_25PCT`, `NO_SUBLETTING_COMMERCIAL` |
| `result` | `ENUM` | `PENDING`, `PASS`, `FAIL`, `WAIVED_BY_ADMIN` |
| `evidence_note` | `TEXT` | Required on `FAIL` or `WAIVED_BY_ADMIN` |
| `checked_by` | `UUID` | FK → `users.id` |
| `checked_at` | `TIMESTAMPTZ` | Default `now()` |
| *Unique constraint* | | `(candidate_id, rule_code)` |

**`rubric_versions`** & **`rubric_criteria`** — Data-driven 100-point matrix (versionable post-Pilot).
- `rubric_versions`: `id (UUID PK)`, `version_label (TEXT, e.g. 'v1.0-kenya')`, `is_active (BOOLEAN)`, `green_threshold (NUMERIC, 80)`, `amber_threshold (NUMERIC, 65)`, `created_at`.
- `rubric_criteria`:
  - `id (UUID PK)`, `rubric_version_id (FK)`
  - `category_code (ENUM: DEMAND_ACCESS, SOLAR_FOOTPRINT, GRID_UTILITY, COMMERCIAL_LEGAL, ECOSYSTEM_PARTNER)`
  - `criterion_code (TEXT, e.g. 'PROXIMITY_RIDER_HUBS')`
  - `display_name (TEXT)`
  - `weight_points (NUMERIC(5,2))` — constraint/app check: sum per active version = `100.00`
  - `collection_stage (ENUM: AUTO_ENRICHED, FIRST_VISIT, TSS)`
  - `anchor_1_desc (TEXT)`, `anchor_3_desc (TEXT)`, `anchor_5_desc (TEXT)`

**`candidate_scores`** — Individual criterion ratings (`1–5`) for each candidate.
| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `candidate_id` | `UUID` | FK → `site_candidates.id` |
| `criterion_id` | `UUID` | FK → `rubric_criteria.id` |
| `score_1_to_5` | `SMALLINT` | CHECK (`score_1_to_5 BETWEEN 1 AND 5`) |
| `weighted_points` | `NUMERIC(5,2)` | `(score_1_to_5 / 5.0) * criterion.weight_points` |
| `source_stage` | `ENUM` | `AUTO_ENRICHED`, `FIRST_VISIT`, `TSS` |
| `rationale` | `TEXT` | Evidence supporting the score |
| `scored_by` | `UUID` | FK → `users.id` |
| `scored_at` | `TIMESTAMPTZ` | Default `now()` |
| *Unique constraint* | | `(candidate_id, criterion_id)` |

---

### 3.5 Technical Site Survey, Contracts & Permits (Stage 4A → 4B)

**`technical_site_surveys`** — Deep engineering survey performed on Top 1–2 finalists only.
| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `candidate_id` | `UUID` | Unique FK → `site_candidates.id` |
| `engineer_id` | `UUID` | FK → `users.id` |
| `survey_date` | `DATE` | |
| `kplc_transformer_id` | `TEXT` | Utility transformer tag/pole ref |
| `distance_to_3phase_m` | `INT` | Exact measured tie-in distance |
| `transformer_headroom_kva` | `NUMERIC(8,2)` | Verified available load capacity |
| `soil_type` | `ENUM` | `PAVED`, `COMPACTED_MURRAM`, `RED_SOIL`, `ROCKY`, `BLACK_COTTON` |
| `drainage_plan` | `TEXT` | Stormwater & septic/sewer plan |
| `planned_charging_bays` | `INT` | Target `18–24` |
| `planned_solar_kwp` | `NUMERIC(6,2)` | Canopy PV sizing |
| `planned_bess_kwh` | `NUMERIC(6,2)` | On-site battery buffer sizing |
| `ecosystem_stalls_json` | `JSONB` | Planned **Pumzika Zone** m² allocation (`cafe`, `repair`, `shower`, `restroom`) |
| `binding_capex_civil` | `NUMERIC(14,2)` | |
| `binding_capex_grid` | `NUMERIC(14,2)` | |
| `binding_capex_solar_power` | `NUMERIC(14,2)` | |
| `currency_code` | `CHAR(3)` | Default `'KES'` |
| `tss_status` | `ENUM` | `SCHEDULED`, `IN_PROGRESS`, `SUBMITTED`, `APPROVED`, `FAILED_TECHNICAL` |
| `approved_by` | `UUID` | FK → `users.id` |
| `approved_at` | `TIMESTAMPTZ` | |

**`contracts_leases`** — Completing the draft's `Contracts` section (LOI → Conditional Lease → Active Lease).
| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `candidate_id` | `UUID` | FK → `site_candidates.id` |
| `landlord_org_id` | `UUID` | FK → `organizations.id` |
| `contract_type` | `ENUM` | `LOI`, `CONDITIONAL_LEASE`, `FULL_LEASE`, `HOST_SITE_REV_SHARE` |
| `status` | `ENUM` | `DRAFT`, `IN_NEGOTIATION`, `SIGNED_CONDITIONAL`, `ACTIVE`, `EXPIRED`, `TERMINATED` |
| `ardhisasa_title_verified` | `BOOLEAN` | Default `false` |
| `title_search_date` | `DATE` | |
| `monthly_base_rent` | `NUMERIC(12,2)` | |
| `revenue_share_pct` | `NUMERIC(5,2)` | Nullable; used for host-site/stepped models |
| `security_deposit` | `NUMERIC(12,2)` | |
| `currency_code` | `CHAR(3)` | Default `'KES'` |
| `term_months` | `INT` | Target `60–120` |
| `rent_free_grace_months` | `INT` | Covers KPLC + permitting + build ramp-up |
| `escalation_pct` | `NUMERIC(5,2)` | e.g., `7.5` |
| `escalation_interval_months` | `INT` | e.g., `24` |
| `has_permit_escape_clause` | `BOOLEAN` | Critical risk gate: exit if KPLC/NEMA fails |
| `permits_subletting_ecosystem` | `BOOLEAN` | Required for **Pumzika Zone** café/repair/shower tenants |
| `has_equipment_removal_right` | `BOOLEAN` | Protects modular skid & solar CapEx |
| `signed_date` | `DATE` | |
| `commencement_date` | `DATE` | |
| `expiry_date` | `DATE` | |
| `document_media_id` | `UUID` | FK → `site_media.id` |

**`permit_utility_tasks`** — Structured tracking for DSO (KPLC) & Kenyan/regional regulatory approvals.
| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `candidate_id` | `UUID` | FK → `site_candidates.id` |
| `category` | `ENUM` | `DSO_GRID_INTERCONNECTION`, `ENERGY_REGULATOR_EPRA`, `ENVIRONMENTAL_NEMA`, `COUNTY_ZONING_CHANGE_OF_USER`, `COUNTY_BUILDING_CANOPY`, `COUNTY_SBP`, `PUBLIC_HEALTH_CAFE_SHOWER`, `FIRE_SAFETY_BATTERY`, `WAYLEAVE_TRENCHING` |
| `authority_name` | `TEXT` | e.g., `"KPLC"`, `"NEMA"`, `"EPRA"`, `"Nairobi City County"` |
| `reference_number` | `TEXT` | Official application/quote/license ID |
| `status` | `ENUM` | `NOT_STARTED`, `DOCS_PREPARING`, `SUBMITTED`, `INSPECTION_SCHEDULED`, `QUOTED_AWAITING_PAYMENT`, `APPROVED`, `REJECTED`, `BLOCKED` |
| `is_mandatory_for_ntp` | `BOOLEAN` | Default `true`; blocks Stage 4B graduation if incomplete |
| `quoted_fee_amount` | `NUMERIC(12,2)` | |
| `currency_code` | `CHAR(3)` | Default `'KES'` |
| `submitted_at` | `DATE` | |
| `due_or_expiry_date` | `DATE` | Drives Pipeline Chaser alerts (e.g., KPLC quote validity) |
| `approved_at` | `DATE` | |
| `owner_user_id` | `UUID` | FK → `users.id` |
| `blocker_notes` | `TEXT` | |
| `certificate_media_id` | `UUID` | FK → `site_media.id` |

---

### 3.6 Inventory Handoff, Read-Only Mirror & Audit Log

**`inventory_handoff_snapshots`** — Completing the draft's `Inventory` section. Written once when Stage 4B NTP is approved.
| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `candidate_id` | `UUID` | Unique FK → `site_candidates.id` |
| `inventory_site_id` | `TEXT` | Unique operational ID (e.g., `"VB-KE-NBO-002"`) |
| `ntp_issued_by` | `UUID` | FK → `users.id` |
| `ntp_issued_at` | `TIMESTAMPTZ` | Default `now()` |
| `snapshot_payload` | `JSONB` | Immutable bundle: coordinates, polygon, lease summary, approved TSS power/bay/solar specs, KPLC & permit refs, media URLs |
| `sync_status` | `ENUM` | `EXPORTED_MANUAL`, `WEBHOOK_PENDING`, `SYNCED`, `SYNC_FAILED` |
| `synced_at` | `TIMESTAMPTZ` | |

**`operational_sites_mirror`** — Read-only projection of Build & Live stations (for Map View, cannibalization checks, and infill planning).
- Columns: `inventory_site_id (PK)`, `name`, `location_point (GEOGRAPHY)`, `operational_status (BUILDING | LIVE | DECOMMISSIONED)`, `charging_bays (INT)`, `avg_daily_utilization_pct (NUMERIC)`, `avg_daily_kwh (NUMERIC)`, `last_synced_at (TIMESTAMPTZ)`.

**`activity_audit_log`** — Immutable compliance & anti-fraud trail.
- Columns: `id (UUID PK)`, `entity_type (TEXT)`, `entity_id (UUID)`, `action (TEXT)`, `actor_user_id (UUID, nullable for AI agent)`, `actor_type (HUMAN | AI_AGENT | SYSTEM)`, `before_json (JSONB)`, `after_json (JSONB)`, `created_at (TIMESTAMPTZ)`.

---

## 4. Key PostGIS & Business Logic Queries

### A. Graveyard Proximity Check (Triggered on New Scout Pin)
Instantly warns if a newly scouted pin is within `50 m` of a previously rejected lot:
```sql
SELECT
  c.candidate_code,
  c.name,
  c.graveyard_reason_codes,
  c.graveyard_notes,
  c.rejected_at,
  ROUND(ST_Distance(c.location_point, ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography)) AS distance_m
FROM site_candidates c
WHERE c.stage = 'REJECTED_GRAVEYARD'
  AND ST_DWithin(c.location_point, ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography, 50)
ORDER BY distance_m ASC;
```

### B. Search Ring Cannibalization Check
Checks if a proposed Search Ring overlaps any existing live/build station or approved ring:
```sql
SELECT
  o.inventory_site_id,
  o.name,
  o.operational_status,
  ROUND(ST_Distance(o.location_point, ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography)) AS distance_m
FROM operational_sites_mirror o
WHERE o.operational_status IN ('BUILDING', 'LIVE')
  AND ST_DWithin(o.location_point, ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography, :buffer_meters)
ORDER BY distance_m ASC;
```

### C. Provisional & Final 100-Point Score Computation
```sql
SELECT
  cs.candidate_id,
  ROUND(SUM(rc.weight_points), 2) AS completeness_pct,
  ROUND(
    100.0 * SUM((cs.score_1_to_5 / 5.0) * rc.weight_points) / NULLIF(SUM(rc.weight_points), 0),
    2
  ) AS provisional_score,
  CASE
    WHEN SUM(rc.weight_points) = 100.0 THEN
      ROUND(SUM((cs.score_1_to_5 / 5.0) * rc.weight_points), 2)
    ELSE NULL
  END AS final_score
FROM candidate_scores cs
JOIN rubric_criteria rc ON rc.id = cs.criterion_id
WHERE cs.candidate_id = :candidate_id
GROUP BY cs.candidate_id;
```
