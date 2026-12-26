# VoltBay Site Planner — Software Requirements Specification (SRS)

**Version:** 1.1 *(Mobile PWA–Only Field Intake)*  
**Status:** Draft for Team Review  
**Source Material:** [Site Planner.docx](file:///Users/marttiylikoski/web-projects/agy2-projects/SPARK/Site%20Planner.docx)  
**Related Document:** [Site Planner Data Model](file:///Users/marttiylikoski/web-projects/agy2-projects/SPARK/docs/site-planner-data-model.md)

---

## 1. Purpose & Scope

The **Site Planner** is VoltBay's internal geospatial site-acquisition and pre-construction planning application. Modeled on telecom/TowerCo network rollout workflows (Search Ring → Parallel Candidate Acquisition → Technical & Legal Due Diligence → Ready-to-Build Handoff), it enables the team to systematically discover, score, negotiate, permit, and approve high-ROI e-bike charging and **Pumzika Zone** driver-hub locations—starting in Nairobi, Kenya, and expanding across emerging markets.

### Architectural Boundary (Critical Principle)
- **Inside Site Planner (`site_planner` DB/schema):** Demand Leads, Search Rings, Candidate Lots (A/B/C), Scout Submissions, Hard Knockouts, Rejected/Graveyard Layer, Weighted Scoring, 3-Year Cost Delta, Technical Site Surveys (TSS), Landlord LOIs/Leases, and Regulatory/Utility (DSO) Permit Tracking.
- **Outside Site Planner (Operational `inventory` / Rollout / OSS):** Once a winning candidate clears legal, commercial, and technical gates and receives **Notice to Proceed (NTP)**, Site Planner emits a frozen **Site Handoff Snapshot** into the operational **Site Inventory (Asset Registry)**. Rejected and in-flight leads never pollute operational inventory.

---

## 2. Fixes & Completions Applied to Original Draft

Reviewing [Site Planner.docx](file:///Users/marttiylikoski/web-projects/agy2-projects/SPARK/Site%20Planner.docx) surfaced several mathematical, lifecycle, and structural gaps that are resolved in this specification:

1. **Scoring Math Formula Corrected:** The original draft stated *"Score each criterion from 1 (Poor) to 5 (Ideal), then multiply by its weight"* while expecting a **0–100** total (`80–100 Green`, `65–79 Amber`, `<65 Red`). Multiplying `1–5` directly by weights summing to `100` yields `20–500` (or `1.0–5.0` with percentages).  
   - **Fix:** Normalized formula:  
     $$\text{Score} = \sum_{i=1}^{14} \left(\frac{s_i}{5} \times w_i\right), \quad \text{where } s_i \in \{1,2,3,4,5\},\ \sum w_i = 100$$
     This produces a score in `[20, 100]`, where an all-`3` (Acceptable) site scores `60` (Red), `3.25` avg hits `65` (Amber floor), and `4.0` avg hits `80` (Green floor).
2. **Staged Provisional vs. Final Scoring Added:** Because data is collected in 3 stages (Auto-Enriched → 10-min First Visit → Engineer TSS), candidates cannot have all 14 scores on Day 1. The system now calculates a **Provisional Score** (normalized across scored criteria only, paired with `completeness_pct`) and requires `100%` completeness for a **Final Score** before LOI/RTB sign-off.
3. **Lease vs. RTB Inventory Graduation Timing Resolved:** The draft had a conflict between *Inventory graduation at Stage 4 RTB (after permits & KPLC)* vs. *graduation when lease is signed*. In Kenya, **KPLC** and **NEMA** require proof of site tenure/landlord consent *before* processing interconnection or environmental approvals.  
   - **Fix:** Split Stage 4 cleanly into **4A: Conditional Lease / Site Lock** (lease executed with KPLC/permit escape clause + rent-free permitting grace period) and **4B: Ready-to-Build / NTP Issued** (TSS + KPLC quote/approval + permits complete → **Graduates to Operational Inventory**).
4. **Stubbed `Contracts` & `Inventory` Sections Completed:** Added full requirements for Landlord KYC, Ardhisasa title verification, conditional lease clauses, rent escalations, sub-letting clauses, Kenya permitting (KPLC, EPRA, NEMA, County Zoning/SBP, Public Health for **Pumzika Zone** café/showers, Fire Safety for lithium charging), and the Inventory Handoff API/contract.
5. **Additional Kenya Knockout Added:** Added **High-Voltage Power Line / Utility Wayleave Encroachment** alongside Road Reserve Encroachment (building solar canopies under KPLC HV lines is prohibited).
6. **Multi-Currency Cost Delta:** Extended the **3-Year Site Cost Delta** formula to support native local currency (**KES**) plus **USD** FX conversion snapshot, and optionally include solar/BESS resilience CapEx delta and upfront permitting fees.
7. **Rubric Versioning:** Pilot #1 will teach you which criteria truly drive revenue. Rubric weights and thresholds are data-driven and versioned so you can tune weights without corrupting historical candidate scores.

---

## 3. User Roles & Access Control

Intended initially as an **internal backend/web system accessed over Tailscale** (with an authenticated Mobile PWA `/scout` interface for field scouts and an optional read-only Investor View):

| Role | Primary Responsibilities | Permissions |
| :--- | :--- | :--- |
| **Admin / Leadership** | Configure rubric versions, approve Search Rings, approve LOI/Lease & NTP/RTB graduation, manage users. | Full read/write + gate approval + config. |
| **Site Acquisition Manager** | Manage Demand Leads, Search Rings, Candidate pipeline, landlord negotiations, and host-site partnerships. | Create/edit leads, rings, candidates, contracts, scores; request gate approvals. |
| **Field Scout** | Log boda stages, drop candidate pins, capture 5 standardized photos + voice note + landlord contact. | Submit via Guided Offline-First Mobile PWA (`/scout`); view assigned rings/candidates only. |
| **Technical Engineer (Electrical/Civil)** | Perform Technical Site Survey (TSS), evaluate KPLC transformer headroom, soil/civil, solar canopy & CapEx quote. | Edit TSS, technical rubric criteria, utility/permit engineering fields. |
| **Legal & Permitting Officer** | Verify title (Ardhisasa), draft/track LOI & leases, manage NEMA/EPRA/County/Public Health permits. | Edit contracts, legal knockouts, permits, document vault. |
| **Investor / Executive Viewer** | Inspect Nairobi expansion pipeline, map coverage, scored candidates, unit-economics readiness. | Read-only dashboards, map view, comparison memos (sensitive landlord PII masked if desired). |

---

## 4. Functional Requirements

### FR-1: Demand Leads, Partner Data & Host-Site Portfolios
- **FR-1.1 Demand Signal Ingestion:** Store geospatial demand signals (`Point` or `Polygon`) from multiple sources:
  - Rider association inputs (e.g., BAK, UBTA, VICBOSA SACCO).
  - Scouted boda-boda/tuk-tuk stages with timed bike counts (08:00, 13:00, 18:00) and chairman interview notes.
  - Shadowing points (high-queue petrol stations, competitor swap cabinets, EV repair hubs).
  - Trip anchors (transit termini, open-air markets, hospitals, industrial zones, delivery pickup clusters).
  - Anonymized EV financier / fleet telematics heatmaps (dwell-time and low-SoC clusters).
- **FR-1.2 Host-Site Portfolio Accounts:** Support multi-site property partners (supermarket chains, fuel station groups, churches/community compounds, logistics yards) so multiple candidate lots link to a single parent commercial partner and master agreement.

### FR-2: Search Ring Management (Two-Level Hierarchy)
- **FR-2.1 Search Ring Creation:** Define a geographic **Search Ring** (center coordinate + configurable radius, default `500 m–1,000 m`, or custom polygon) linked to one or more Demand Leads.
- **FR-2.2 Cannibalization Check:** Automatically measure distance from the Search Ring center to all existing Live Stations, Build-stage sites, and Approved Search Rings; flag overlap if within a configurable buffer radius (default `1.5 km`, tunable by urban density).
- **FR-2.3 Ring Approval Gate:** Require Acquisition Manager / Leadership approval (`Proposed` → `Approved`) based on validated rider demand, grid viability, and non-cannibalization before authorizing paid scouting/TSS spend.
- **FR-2.4 Multi-Candidate Competition:** Track `3–5` competing Candidate Lots (`A, B, C...`) inside each Search Ring to maintain landlord negotiating leverage until one winner is locked.

### FR-3: Field Scouting Intake (Mobile PWA) & Auto-Enrichment
- **FR-3.1 Guided Offline-First Mobile PWA (`/scout`):**
  - Installable Android/iOS Progressive Web App (no App Store review required; zero Meta/Twilio messaging dependencies, zero 24-hour window limits, and zero per-message fees).
  - Step-by-step guided capture flow that prevents incomplete surveys:
    1. **Live GPS Lock:** Captures high-accuracy coordinates + accuracy radius (`m`) and immediately displays nearby Search Ring assignment (when online).
    2. **5 Labeled Photo Slots:** Prompts explicitly for `street_access`, `lot_interior`, `sky_view_shading`, `nearest_transformer_pole`, and `neighboring_buildings`, compressing client-side while preserving exact GPS coordinates and capture timestamp.
    3. **1-Tap Voice Note + Quick Structured Fields:** Records a 60-second audio note (English or Swahili via browser `MediaRecorder`) alongside optional quick inputs (landlord name/phone, asking rent, rough dimensions, visible knockout flags).
    4. **Offline Queue & Idempotent Sync:** Stores drafts, compressed photos, and audio locally in `IndexedDB` when cellular coverage drops, showing sync status badges and automatically uploading with a `client_local_id` once back online.
  - On upload, the backend AI intake pipeline transcribes the audio, extracts structured landlord/rent/site notes, and creates a `Draft` Candidate Card for Acquisition Manager verification.
- **FR-3.2 Instant Auto-Enrichment (Triggered on GPS Pin):**
  - Query **PVGIS** API for annual/monthly solar irradiance (`kWh/m²/yr`) and optimal tilt.
  - Query **OpenStreetMap (Overpass)** for nearby boda stages, markets, transit stops, fuel stations, and road classification.
  - Compute distance to nearest Live/Build/Approved VoltBay sites.
  - Check **Flood-Plain / Wetland GIS overlay** (where available) and **Graveyard Layer proximity check** (alert if within `50 m` of a previously rejected plot and display historical rejection reason & date).

### FR-4: Stage 0 Hard Knockouts & Graveyard Layer
- **FR-4.1 Mandatory Pass/Fail Gates:** Every candidate must pass all **7 Hard Knockouts** before advancing to detailed scoring or LOI:
  1. `title_authority`: Landlord can prove legal ownership or authority to lease.
  2. `road_reserve`: Plot does not encroach on a gazetted highway or municipal road reserve.
  3. `hv_wayleave`: Plot/canopy area does not sit under KPLC high-voltage power line wayleaves. *(Added)*
  4. `min_footprint`: Usable clear space $\ge 250\ \text{m}^2$ (target `350–500 m²` for 18–24 bays, inverter/battery cabinet, repair stall, **Pumzika Zone** café kiosk, showers, and 3-wheeler turning radius).
  5. `flood_risk`: Not in a low-lying drainage basin or seasonal wetland.
  6. `permanent_shading`: Existing or approved adjacent structures do not block >25% of peak sun hours (`09:00–15:00`).
  7. `commercial_subletting`: Lease/zoning permits commercial EV charging and sub-letting space to **Pumzika Zone** ecosystem micro-tenants (café, bike repair, shower).
- **FR-4.2 Rejected / Graveyard Layer:** Failing any knockout (or scoring `<65` Red, or failing negotiations) transitions the candidate to `Rejected (Graveyard)` with mandatory structured **Rejection Reason Code(s)** (e.g., `RENT_TOO_HIGH`, `TITLE_UNCLEAR`, `FLOOD_ZONE`, `TRANSFORMER_OVERLOADED`, `ROAD_RESERVE`, `NO_SUBLETTING`) and free-text notes.
- **FR-4.3 Re-Evaluation Support:** Graveyard plots remain visible as a toggleable map layer and can be reopened into a new Search Ring if underlying facts change (e.g., KPLC upgrades a transformer or landlord lowers rent), preserving full historical rejection records.

### FR-5: 100-Point Weighted Scoring Matrix & Cost Delta
- **FR-5.1 Configurable Versioned Rubric:** Store the 14 scoring criteria across 5 categories summing to `100%`:
  - **A. Rider Demand & Access (30%):** Proximity to Rider Hubs (`12%`), Ingress/Egress & Visibility (`10%`), 24/7 Security & Lighting (`8%`).
  - **B. Solar & Physical Footprint (25%):** Solar Horizon & Future Shading (`10%`), Layout & Circulation (`8%`), Ground & Civil Conditions (`7%`).
  - **C. Grid & Utility Readiness (20%):** 3-Phase Power & Transformer (`12%`), Grid Stability (`4%`), Water & Sanitation (`4%`).
  - **D. Commercial & Legal Terms (15%):** Rent vs. Target Economics (`7%`), Lease Tenure & Protection (`5%`), Permitting Friction (`3%`).
  - **E. Ecosystem Partner Viability (10%):** Café Walk-In Potential (`5%`), Repair Bay Suitability (`5%`).
- **FR-5.2 Scoring Rules:**
  - Each criterion scored integer `1` (Poor) to `5` (Ideal), with anchor guidance shown for `1`, `3`, and `5`.
  - **Provisional Score** (during Stage 1–2 data capture):
    $$\text{Provisional Score} = 100 \times \frac{\sum_{i \in \text{scored}} (s_i / 5) \cdot w_i}{\sum_{i \in \text{scored}} w_i}$$
    Displayed alongside `completeness_pct` (e.g., `78.4 / 100 — 65% scored`).
  - **Final Score** (all 14 criteria scored): automatically assigns Decision Tier:
    - `80–100`: **Green (Priority)** — Advance to LOI & TSS if Cost Delta fits unit economics.
    - `65–79`: **Amber (Backup / Negotiate)** — Hold as leverage or advance only on rent/term concessions.
    - `< 65`: **Red (Reject)** — Move to Graveyard layer with reason codes.
- **FR-5.3 3-Year Site Cost Delta:** Automatically computed in local currency (**KES**) and **USD** (with FX rate snapshot) for side-by-side finalist comparison:
  $$\text{Site Cost Delta}_{3\text{yr}} = \text{Extra Civil/Grading} + \text{Grid Tie-In CapEx} + \text{Extra Solar/BESS Delta} + \sum_{m=1}^{36} \text{Net Monthly Rent}_m$$
  *(Accounts for rent-free grace months and contractual rent escalations; simple `36 × Monthly Rent` used prior to lease structuring.)*

### FR-6: Site Acquisition Funnel & Stage-Gate Workflow
Enforce explicit stage transitions with auditable exit gates:

| Stage | Entity | Exit Gate Required to Advance |
| :--- | :--- | :--- |
| **1. Demand Lead** | Lead Polygon/Point | Demand signal logged with source & rider density estimate. |
| **2. Discovery (Search Ring)** | Search Ring | Rider traffic validated, grid plausibility checked, cannibalization clear, **Ring Approved** by Leadership. |
| **3. Planning (Site Acquisition)** | 3–5 Candidates per Ring | Knockouts passed, First Visit complete, Provisional/Final Score calculated, 3-Year Cost Delta compared; **Winning Candidate Selected & LOI Signed** (backups held as `Reserve`). |
| **4A. Site Lock & Due Diligence** | Winning Candidate | Ardhisasa title verified, Landlord KYC complete, **Conditional Lease Signed** (with KPLC/permit escape clause & rent-free grace period), **Full Technical Site Survey (TSS)** approved. |
| **4B. Ready-to-Build (RTB / NTP)** | Winning Candidate | Utility (KPLC) interconnection quote approved, required permits (NEMA, EPRA, County, Public Health, Fire) secured, binding CapEx approved → **NTP Issued & Graduated to Site Inventory**. |
| *(Downstream — Out of Scope)* | *5. Build → 6. Operations* | *Tracked in Rollout/Inventory & OSS; live site status & utilization KPIs sync back to Site Planner map as read-only overlay + infill feedback.* |

### FR-7: Contracts, Landlord KYC & Lease Management *(Completing Draft Stub)*
- **FR-7.1 Landlord & Title Verification:** Track landlord legal entity/individual details, national ID/KRA PIN/CR12 (company search), Land Reference (LR) / Parcel Number, official **Ardhisasa** title search status/date, encumbrance/dispute flags, and proof of authority to lease.
- **FR-7.2 LOI & Lease Lifecycle:** Track status (`Draft` → `Negotiating` → `LOI_Signed` → `Conditional_Lease_Signed` → `Unconditional_Active` → `Terminated/Expired`).
- **FR-7.3 Commercial & Risk Clauses:** Structured fields for:
  - Monthly base rent, currency (`KES`/`USD`), security deposit, payment frequency & M-Pesa/bank instructions.
  - Lease duration (target `5–10 years`), renewal options, escalation rate & frequency (e.g., `7.5% every 2 years`).
  - **Rent-free mobilization/permitting grace period** (days/months).
  - **Conditional Escape Clause** flag (right to exit penalty-free if KPLC power or permits fail within `N` days).
  - **Sub-letting / Ecosystem Partner Clause** (explicitly permitting **Pumzika Zone** café, repair, shower micro-tenants).
  - **Equipment Removal / Modular Skid Exit Rights** (right to remove solar canopy, chargers, and cabinets at end of term).
- **FR-7.4 Document Vault:** Secure versioned file storage (local volume behind pluggable S3/R2 storage interface) for scanned titles, IDs, signed LOIs, leases, utility bills, and TSS CAD/PDF layouts.

### FR-8: Regulatory & Utility (DSO) Readiness Tracker *(Completing Draft Stub)*
Track per-candidate pre-construction approvals as structured work items with agency reference numbers, fees, owner, SLA due dates, and blockers:
- **DSO / Grid Interconnection (Kenya: KPLC):** Transformer ID/GPS, existing vs. new 3-phase supply, load application ref, site inspection date, quotation amount & validity, payment status, wayleave/trenching permit, energization date.
- **Energy Regulator (Kenya: EPRA):** Electrical installation compliance, licensed electrical contractor sign-off, EV charging tariff/station authorization.
- **Environmental (Kenya: NEMA):** Summary Project Report (SPR) / EIA submission, drainage/septic & repair-bay waste oil compliance, license number.
- **Municipal / County Government (e.g., Nairobi City County):** Land-use/zoning confirmation, canopy/civil building plan approval, Single Business Permit (SBP), **Public Health Certificate** (mandatory for **Pumzika Zone** café & shower/restroom facilities), and **Fire Safety Clearance** (mandatory for commercial lithium battery charging & storage).

### FR-9: Map View, Operational Inventory Handoff & Agentic Workflows
- **FR-9.1 Interactive GIS Map View:** Single map interface with toggleable layers:
  - Demand Leads / Stages / Financier Heatmaps
  - Search Rings (Proposed, Approved, Fulfilled)
  - Candidate Lots colored by Decision Tier (Green / Amber / Red)
  - Rejected / Graveyard Layer (with hover/click rejection reasons)
  - Read-only **Sites Under Construction** & **Live Operational Stations** (synced from Inventory/OSS)
  - Spatial overlays (OSM POIs, KPLC transformers if mapped, flood zones).
- **FR-9.2 Operational Inventory Handoff *(Completing Draft Stub)*:** When a candidate reaches `4B Ready-to-Build (NTP Issued)`:
  - Generate an immutable `InventoryHandoffSnapshot` containing site coordinates, parcel polygon, lease summary, approved bay/canopy/power capacity, TSS specs, KPLC meter/account refs, permit numbers, and document URLs.
  - Expose via REST API / webhook (and downloadable JSON/PDF pack for Phase 1 manual handoff) and store the returned `inventory_site_id` on the candidate record.
  - Automatically transition competing backup candidates in the same Search Ring to `Reserve` or `Archived_Ring_Filled`.
- **FR-9.3 Agentic AI Workflows (Layered on Deterministic Core):**
  1. **Mobile PWA Voice-to-Field Intake Agent:** On PWA submission sync, transcribes voice notes (English/Swahili), extracts structured landlord/rent/site observations, triggers PVGIS/OSM/Graveyard auto-enrichment, populates a draft Candidate Card, and flags any missing or low-confidence fields for review.
  2. **Candidate Comparison Memo Generator:** Given a Search Ring with 2–5 scored candidates, generates a 1-page executive side-by-side comparison memo (Score breakdown, 3-Year Cost Delta, CapEx/KPLC risks, recommendation) for 10-minute leadership review.
  3. **Pipeline Chaser & Due-Diligence Agent:** Scheduled daily/weekly check that flags stalled negotiations (`>14 days` without update), missing KYC/title documents, expiring KPLC quotes, or Search Rings stuck in `Planning` without a viable backup candidate, surfacing actionable alerts via **in-app notification center, PWA Web Push, and email digest**.

---

## 5. Non-Functional Requirements & Recommended Stack

- **Security & Network Access:** Deploy as a private internal web app behind **Tailscale** (private mesh VPN + Tailscale identity headers or invite-only JWT/OIDC auth). No public unauthenticated messaging webhooks are exposed, eliminating messaging DDoS and SMS-pumping billing risks. *(If contracted scouts do not join the main Tailscale tailnet, expose only the authenticated `/scout` API behind Cloudflare Access / Tailscale Funnel with strict invite-only JWT tokens and per-user upload quotas.)*
- **Auditability & Anti-Fraud:** Every score change, knockout override (Admin-only with mandatory justification), contract term edit, and stage-gate transition must be written to an immutable `activity_audit_log`.
- **Offline & Low-Bandwidth Resilience:** Photos are compressed client-side in the PWA; drafts, photos, and audio recordings persist in `IndexedDB` and sync idempotently when 3G/4G returns; map tiles cache cleanly.
- **Multi-Country Readiness:** Keep `country_code`, `currency_code`, `dso_name`, and `permit_type` data-driven (not hardcoded to Kenya) so expanding to Uganda, Rwanda, or Tanzania requires configuration, not rewrites.
- **Recommended Tech Stack (Optimized for Fast Agentic Development):**
  - **Database:** PostgreSQL 16 + **PostGIS** (deterministic spatial queries, distances, polygons, Graveyard proximity checks).
  - **Backend:** Python (**FastAPI** + SQLAlchemy/GeoAlchemy2 + Alembic — strong fit for PostGIS, PVGIS/OSM enrichment, and AI audio/memo pipelines).
  - **Frontend, Map & Mobile PWA:** **Vite + React + TypeScript** (SPA + `vite-plugin-pwa`, no SSR overhead) + **MapLibre GL JS** (free, open-source vector maps with OSM/satellite imagery) + Tailwind CSS + `IndexedDB` (Dexie.js).
  - **File Storage:** Local disk volume behind a pluggable `StorageBackend` interface (`local` for V1 single-VPS simplicity, swappable to Cloudflare R2 / AWS S3 via env vars with zero code changes) for site photos, voice notes, and legal PDFs.
  - **AI / Transcription:** Gemini API (native audio transcription for Swahili/English, structured extraction, and executive memo generation).

---

## 6. Phased Delivery Plan

| Phase | Target Effort (Agentic Build) | Included Scope |
| :--- | :--- | :--- |
| **Phase 1 — Repo, PostGIS Schema & Auth** | **1–2 days** | Monorepo setup, Docker Compose (Postgres/PostGIS + media volume), Alembic migrations for full schema, Rubric v1.0 + Nairobi sample seed data, Tailscale/JWT RBAC auth. |
| **Phase 2 — Core API, Spatial & Scoring Engine** | **2–3 days** | FastAPI CRUD for Leads, Rings, Candidates, Knockouts, Rubric Scoring (Provisional + Final), 3-Year Cost Delta (KES/USD), PostGIS 50 m Graveyard & Cannibalization checks, Stage-Gate state machine, Audit log + pytest suite. |
| **Phase 3 — Desktop Web App & Map View** | **3–4 days** | Vite/React + MapLibre GL JS multi-layer map, Search Ring & Candidate Workspace, Knockout Panel, 14-Criterion Scorer, Side-by-Side Cost Delta Comparator, Read-Only Investor View. |
| **Phase 4 — Contracts, Permits & Inventory Handoff** | **2–3 days** | Landlord KYC/Ardhisasa, Conditional Lease clauses, KPLC/EPRA/NEMA/County/Public Health/Fire permit checklists, Document Vault (local/S3), Stage 4B NTP Graduation & immutable JSON/PDF Handoff Export. |
| **Phase 5 — Offline Mobile PWA (`/scout`) & Auto-Enrichment** | **3–4 days** | Installable `/scout` PWA with GPS lock, 5 guided photo slots, 1-tap voice memo, IndexedDB offline sync, Gemini Swahili/English transcription & field extraction, PVGIS + OSM + Graveyard auto-enrichment. |
| **Phase 6 — AI Memo, Pipeline Chaser & Hardening** | **2–3 days** | 1-Page Executive Comparison Memo generator, scheduled Pipeline Chaser (in-app/email/Web Push), security & edge-case audit, Tailscale production deployment guide. |
