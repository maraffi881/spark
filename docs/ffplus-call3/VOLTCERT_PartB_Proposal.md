# Proposal to FFplus Project Call 3 – Type 1: Business Experiments Addressing the Uptake of HPC by SMEs (Part B — Master Narrative)

> **Call Identifier:** `FFplus_Call-3-Type-1` (EuroHPC Project 101163317)
> **Experiment Title:** VOLTCERT: Physics-Informed Battery Health and Risk-Banded Remaining Useful Life Certification Engine for Extreme-Climate Light Electric Mobility
> **Experiment Acronym:** VOLTCERT
> **Coordinating Person:** Dr. Antti Pinomaa, Karugrid Oy (`[INSERT_COORDINATOR_EMAIL]`)
> **Duration:** 15 Months (M1–M15, planned start 1 August 2027)
> **Consortium:** Karugrid Oy (Main Participant, FI, SME — €120,000) & Talking Agents Oy (Supporting Participant, FI, SME — €80,000) | Total Requested Funding: **€200,000 (100% direct costs, 0% overhead, 0% subcontracting)**

---

## Summary

**VOLTCERT** enables **Karugrid Oy** (a Helsinki-based off-grid energy and e-mobility SME with **no prior High-Performance Computing (HPC) experience**) and **Talking Agents Oy** (an Espoo-based specialist AI/ML engineering SME) to build a **Physics-Informed Battery Health & Certification Engine** for light electric vehicles (LEVs / LMT batteries). Deployed first through Karugrid’s **VoltBay** solar-assisted e-motorcycle charging hubs in Nairobi, Kenya, and expanded as a B2B SaaS API for African EV financiers and European Light Means of Transport (LMT) fleets, VOLTCERT solves a critical commercial bottleneck: today, lenders, insurers, fleets, and used-vehicle buyers lack a fast, low-cost, trustworthy method to verify lithium-ion (LFP and NMC) battery **State of Health (SoH)** and remaining economic life under harsh thermal and irregular charging stress.

Rather than relying on physically invalid single-voltage estimates—which fail on LFP’s flat open-circuit voltage (OCV) plateau and hysteresis—VOLTCERT combines a **controlled 10–15 minute diagnostic charging micro-protocol** (multi-step current pulses + partial constant-current $dQ/dV$ curve + surface thermal sensing + optional passive BMS CAN/UART read) executed on low-cost (~€40–€50 BOM) Karubox-compatible inline hardware with a **Physics-Informed Neural Network (PINN)** trained on **EuroHPC LUMI**. Using **120,000 CPU core-hours on LUMI-C** running coupled Doyle–Fuller–Newman (DFN) / SPMe electro-thermal-degradation and multi-cell pack-imbalance simulations in **PyBaMM**, plus **4,000 GPU-hours (MI250X GCD-hours) on LUMI-G** for PINN pre-training, public-dataset benchmarking (MIT/Stanford, Oxford, NASA, CALCE), and sim-to-real transfer learning, VOLTCERT is calibrated against **30–50 real field-aged Kenyan e-motorcycle packs** undergoing full reference discharge tests at non-funded partner **Triumph Vocational School** (with rider access via non-funded partner **Goldisle**).

Within 15 months, VOLTCERT delivers a production-ready diagnostic engine outputting **Certified SoH** (capacity fade ≤3.5–4.0% MAE for LFP, ≤3.0% for NMC; internal resistance fade ≤6% MAE), **pack-imbalance anomaly flags**, and **conformal risk-banded RUL classes (Green/Amber/Red)**, directly driving VoltBay hub utilization, B2B certification SaaS across Africa, and compliance-ready LMT battery diagnostics for the **EU Battery Regulation (EU 2023/1542)** Digital Battery Passport (mandatory from **18 February 2027**).

---

## Business relevance, potential impact and exploitation plans

### 1. Business Challenge and Commercial Motivation
Light electric vehicles (e-motorcycles, e-bikes, e-cargo fleets) are scaling rapidly across both emerging markets and Europe, yet battery degradation uncertainty remains the single largest commercial barrier to asset financing, fleet scaling, and secondary-market liquidity. A traction battery represents **40–55% of a commercial e-motorcycle’s upfront asset value**. In high-stress tropical markets such as Nairobi, Kenya—where commercial *e-bodaboda* riders operate 1–3 cycles daily in 25–40 °C ambient heat using erratic grid/solar chargers and heterogeneous, poorly documented LFP and NMC packs (including Grade-B and refurbished cells)—unpredictable capacity fade, internal resistance growth, and single-group cell imbalance cause premature pack failures, warranty losses, and elevated credit default rates.

**Karugrid Oy** develops self-installable smart electricity controllers (**Karubox**), private LTE/edge infrastructure, and under its **VoltBay** brand is rolling out solar-assisted e-motorcycle charging hubs in Nairobi (supported by Karugrid’s operational geospatial *VoltBay Site Planner* and *Pilot #1 Session & Unit Economics Logger* deployed at Triumph Vocational School). Karugrid faces two intertwined commercial bottlenecks:
1. **Hub Differentiation & Customer Retention:** Selling raw electricity (kWh) alone is a low-margin commodity exposed to swap-network competition. Riders and fleet owners will preferentially charge at VoltBay hubs if every charging stop provides **battery-preserving adaptive charging plus an automatic, trusted Battery Health Certificate** that protects bike resale value and lowers asset-financing and insurance premiums.
2. **Scalable European & African B2B Software Revenue:** Asset financiers, insurers, fleet operators, and used-EV marketplaces across Africa—and LMT leasing/refurbishing operators in Europe—need an independent, chemistry-agnostic **"Battery Carfax"** verification service that works in **10–15 minutes at a standard charging bay** rather than requiring a 4–6 hour laboratory full-discharge test.

Solving this requires overcoming deep electrochemical barriers: LFP cells exhibit a notoriously flat OCV plateau (~3.25–3.35 V across 20–80% SoC) with path-dependent hysteresis, while real-world e-motorcycle packs frequently fail due to **pack-level cell imbalance, a single weak parallel group, bad welds, or premature BMS cutoff** rather than uniform cell aging. Purely data-driven ML models fail because SMEs cannot collect tens of thousands of destructive run-to-failure pack trajectories across diverse chemistries and climates. Only **EuroHPC-scale physics simulation coupled with physics-informed transfer learning** allows Karugrid to bridge the extreme-stress data gap rapidly and cost-effectively.

### 2. Target Markets, Market Sizing, Regulatory Tailwinds, and Competitive Landscape
VOLTCERT targets a dual-geography market where Nairobi’s extreme operating environment acts as a **natural accelerated-aging testbed** that hardens a European-grade LMT diagnostics product:

* **Beachhead Market — East & Sub-Saharan Africa EV Financing, Fleets & Charging Hubs:** Kenya leads Sub-Saharan Africa’s two-wheeler electrification with >20,000 electric motorcycles deployed and national registrations accelerating rapidly (targeting >200,000 e-two-wheelers across East Africa by 2029, supported by asset financiers, SACCOs, and fleet operators such as Roam, Spiro, Ampersand, Arc Ride, and pay-as-you-go lenders). Across Africa, >25 million commercial motorcycles represent a multi-billion-euro electrification transition where >70% of vehicles are asset-financed. Even a conservative **Serviceable Obtainable Market (SOM)** of 50,000 certified commercial LMT packs across East Africa by 2030 represents **€3M–€6M/year** in recurring diagnostic/certificate and hub-SaaS demand.
* **Primary European Growth Market — EU LMT Battery Passport & Fleet Diagnostics:** Europe sells >5.0 million e-bikes and LMT vehicles annually, with an installed European LMT fleet exceeding **35 million batteries** across personal e-bikes, last-mile cargo fleets, shared micromobility, and corporate leasing programs. Crucially, **EU Battery Regulation (EU) 2023/1542** creates immediate, legally binding demand:
  * **Article 14 & Annex VII (in force since August 2024):** Mandates non-discriminatory read-only access to LMT **State of Health** (remaining capacity, remaining power capability, ohmic resistance) and **expected lifetime** parameters for independent third parties assessing residual value, reuse, and repurposing.
  * **Article 77 (mandatory from 18 February 2027 — not delayed):** Mandates a **Digital Battery Passport** for every LMT battery placed on the EU market. Yet workshops, insurers, leasing firms, and second-life refurbishers cannot rely solely on unverified OEM BMS counters that drift over time or differ across vendors—creating an urgent European market (>€150M/yr addressable EU LMT diagnostics & verification TAM by 2030) for **independent, physics-verified SoH & residual-life certification**.

| Competing Approach / Vendor | Typical Scope & Hardware | Time / Cost per Check | LFP Flat-Plateau & Pack-Imbalance Handling | Suitability for Mixed LMT / Emerging-Market Packs |
| :--- | :--- | :--- | :--- | :--- |
| **Laboratory Full C/3 Discharge** | Dedicated cycler/electronic load | 4–6 hours; €25–€60 labor + downtime | Accurate capacity; misses operational BMS telemetry | Economically unusable for daily rider/fleet operations |
| **OEM BMS Self-Reported SoH** | Built-in pack BMS only | Instant; €0 | Poor on low-cost/LFP packs (Coulomb drift, opaque algorithms) | Zero third-party trust for financiers, insurers, or used-bike buyers |
| **Cloud Fleet Analytics (e.g., TWAICE, ACCURE)** | Continuous high-rate telematics on automotive/BESS OEMs | Requires months of continuous cloud logging | High accuracy on homogeneous automotive packs | Requires deep OEM integration; unaffordable/inaccessible for low-cost heterogeneous LMT packs |
| **Automotive Flash Tests (e.g., Aviloo)** | Passenger EV OBD-II dongle + drive/charge cycle | 15 min – full drive; €60–€120/test | Focused on passenger EVs with standardized OBD-II | Not built for 48–72V LMT packs, non-standard BMSs, or solar-charging micro-hubs |
| **VOLTCERT (Karugrid + TalkingAgents)** | **€40–€50 inline Karubox dongle + 10–15 min hub micro-protocol** | **10–15 min during routine charge; €2–€4/cert or SaaS** | **HPC-trained PINN on pulse + $dQ/dV$ + thermal + multi-cell imbalance physics** | **Purpose-built for heterogeneous LFP/NMC LMT packs; Annex VII & EU Battery Passport aligned** |

### 3. Why EuroHPC Is Strictly Required
A workstation cannot deliver the physics-data foundation VOLTCERT requires. Accurately discriminating subtle LFP staging transitions, thermal gradients, SEI growth, lithium plating, active material loss (LAM), and weak-group pack imbalance across Grade-A, Grade-B, and refurbished cells requires **60,000+ coupled electro-thermal-degradation lifecycle trajectories** (combining full DFN and SPMe + multi-cell pack-network models in PyBaMM) paired with synthetic 10–15 minute diagnostic excitation signatures, consuming **120,000 CPU core-hours** on **LUMI-C**—over **7 months of uninterrupted runtime** on a 16-core SME workstation, preventing iterative physics calibration. Subsequently, pre-training and hyperparameter-sweeping physics-constrained multi-task neural architectures with **domain-adversarial transfer learning** and **5-member conformal ensembles** across synthetic, public, and field datasets requires **4,000 GPU-hours (MI250X GCD-hours)** on **LUMI-G**. Accessing EuroHPC LUMI compresses a multi-year R&D barrier into a **15-month commercial sprint**, creating a durable scientific moat for a European SME with zero prior HPC experience.

### 4. Concrete Exploitation Plan, Business Model, and Quantified 3-Year Impact
Karugrid Oy owns the commercial exploitation of the integrated **VOLTCERT** service and edge hardware; Talking Agents Oy retains background IP in its ML orchestration/evaluation tooling and enters a **commercial technology-licensing & MLOps support agreement** with Karugrid for post-project model retraining, new-chemistry onboarding, and European B2B SaaS scaling (creating direct recurring European service revenue for both SMEs). Exploitation executes in three tightly coupled phases:

* **Engine 1 — Captive VoltBay Hub Wedge (M12–Year 1 post-project, Nairobi):** Embed VOLTCERT natively into Karugrid’s **Karubox** edge controllers and **VoltBay Pilot Logger / Hub Platform** (already operational in this codebase). Every 10–15 minute charging stop at a VoltBay hub executes the diagnostic micro-protocol seamlessly and issues a tamper-evident **VoltBay Battery Health Certificate** (QR/PDF + API JSON) for the rider and their financier. This drives an estimated **+25–35% bay utilization uplift** and rider stickiness while feeding longitudinal telemetry to sharpen risk-banded RUL accuracy.
* **Engine 2 — Africa B2B "Battery Carfax" SaaS & Hardware Kits (Year 1–3 post-project):** Sell directly to the B2B stakeholders who bear battery credit and residual-value risk—**EV asset financiers, micro-insurers, commercial fleet owners, and used-bike marketplaces**—via: (a) **per-inspection certificate fees (€2–€4/cert)** for underwriting/resale verification, and (b) **hub/workshop SaaS subscriptions (€150–€400/site/month + €120–€180 Karubox diagnostic dongle kit)**. Initial validation partners **Goldisle** (~20 riders + local riders’ association) and **Triumph Vocational School** provide immediate launch references in Nairobi.
* **Engine 3 — EU LMT Battery Passport Verification API (Year 2–3 post-project):** Package the field-hardened engine as a **GDPR-compliant, Regulation (EU) 2023/1542 Annex VII-aligned SaaS API** and plug-in workshop dongle for European e-bike/cargo-bike leasing firms, municipal fleets, insurers, and second-life battery refurbishers (starting in Finland, Nordics, and DACH). Pricing: **€3–€6 per verified LMT certificate** or **€250–€500/workshop/month**.

| Post-Project Commercial KPI | Year 1 (2029) | Year 2 (2030) | Year 3 (2031) |
| :--- | ---: | ---: | ---: |
| Active VoltBay / Partner Diagnostic Hubs & Workshops (Africa + EU) | 5 (KE) | 20 (17 Africa + 3 EU) | 60 (45 Africa + 15 EU) |
| B2B Financier / Fleet / Leasing API Clients | 2–3 (KE) | 7–10 (Africa + EU) | 20+ (Africa + EU) |
| Certified Battery Diagnostics Issued / Year | 12,000 | 65,000 | 220,000 |
| Direct VOLTCERT SaaS, API & Diagnostic Hardware Revenue (Karugrid) | €100,000 | €420,000 | €1,250,000 |
| Incremental VoltBay Hub Charging Revenue Lift (+25–35% utilization) | €45,000 | €180,000 | €450,000 |
| Ongoing ML/HPC Model Expansion Revenue (Talking Agents Oy) | €25,000 | €85,000 | €210,000 |
| Cumulative New Skilled Jobs Created in Finland (Karugrid + TalkingAgents) | 2 FTE | 4 FTE | 6 FTE |

### 5. Societal, Environmental, and FFplus Call-3-Type-1 Alignment
* **Societal & Environmental Impact:** Independent diagnostics and adaptive slow/thermal-aware charging extend commercial LMT battery lifespans by an estimated **20–30%**—reducing premature lithium-ion waste in markets with limited recycling infrastructure, lowering financing interest rates for low-income *e-bodaboda* drivers (lifting net daily rider earnings), accelerating replacement of polluting ICE motorcycles (~1.2–1.8 t $\text{CO}_2$/bike/year avoided), and enabling verifiable **second-life stationary storage** (repurposing retired 70–80% SoH e-boda packs into Karugrid off-grid solar microgrids) and EU circular-economy compliance.
* **Alignment with FFplus Call-3-Type-1 Objectives:** VOLTCERT exemplifies Call 3’s core mission: a **first-time HPC-user European SME (Karugrid Oy)** with an immediate industrial product challenge adopts **EuroHPC supercomputing (LUMI)** via an agile, commercial-ready 15-month experiment—not fundamental academic research—generating a concrete European software/hardware product, a publishable **FFplus Success Story**, and sustained post-project HPC usage (periodic EuroHPC / commercial HPC retraining as new LFP/LMFP/Na-ion chemistries enter the market).

---

## Description of the workplan and concept

### Objectives and Experiment Concept
The objective of **VOLTCERT** is to design, train on EuroHPC LUMI, field-calibrate in Nairobi, and integrate into Karugrid’s VoltBay platform a **Physics-Informed Battery Health & Risk-Banded RUL Certification Engine** meeting five measurable technical KPIs within 15 months:
1. **Certified Capacity SoH Accuracy:** Mean Absolute Error (**MAE**) **≤ 3.0% SoH** on NMC packs and **≤ 3.5–4.0% SoH** on LFP packs, validated against full C/3 reference discharge tests on 30–50 field-aged Kenyan packs.
2. **Power Fade / Ohmic Resistance Accuracy:** **MAE ≤ 6.0%** on internal resistance growth ($R_{\text{int}}/R_{0,\text{BOL}}$), directly aligned with EU Battery Regulation Annex VII parameters.
3. **Pack-Level Fault & Imbalance Detection:** **≥ 90% recall** (at ≤ 10% false-positive rate) in flagging severe cell imbalance, single weak parallel groups, high-resistance interconnects, or anomalous BMS cutoffs.
4. **Calibrated Risk-Banded RUL Classification:** **≥ 85% macro-F1** classifying packs into **Green** (>60% remaining economic life, low knee-point hazard), **Amber** (25–60% remaining life / accelerated fade), and **Red** (<25% remaining life / imminent knee-point or imbalance risk) with **≥ 90% conformal coverage**, anchored on public full-lifecycle accelerated-aging benchmarks (Severson MIT/Stanford, Oxford, NASA, CALCE) and progressively tightened via longitudinal Bayesian updates across repeated VoltBay charging sessions.
5. **Operational Deployment Readiness:** End-to-end diagnostic cycle completed within **10–15 minutes** during routine charging via a **~€40–€50 BOM** Karubox-compatible inline hardware module, generating a signed **Battery Health Certificate** in **< 3 minutes** post-session inside the VoltBay hub software.

**Scientific & HPC Concept (3-Tier Sim-to-Real Architecture):**
* **Controlled Diagnostic Micro-Protocol (Hardware-in-the-Loop):** To defeat LFP’s flat OCV plateau and hysteresis, every diagnostic session executes a deterministic 3-step sequence: (i) 2-minute rest + multi-step current excitation pulses (0.2C → 0.8C → 0C → 0.5C) resolving ohmic ($R_0$), charge-transfer ($R_{\text{ct}}$), and diffusion ($R_{\text{diff}}$) polarization plus surface thermal rise ($\Delta T/\Delta t$); (ii) 8–12 minute controlled CC partial charge (0.3C–0.5C sampled at 2–5 Hz, 16-bit ADC) extracting Incremental Capacity ($dQ/dV$) and Differential Voltage ($dV/dQ$) staging peaks; and (iii) optional passive BMS CAN/UART/RS485 read (min/max cell-group voltages and pack metadata).
* **Tier 1 — High-Throughput Electro-Thermal-Degradation Sweeps on LUMI-C:** Containerized **PyBaMM** (BSD-3-Clause) coupled **DFN** and **SPMe** electrochemical-thermal models with **SEI growth, lithium plating, active material loss (LAM), and thermal coupling** run via SLURM job arrays across Sobol/Latin-Hypercube parameter spaces spanning 25–45 °C ambient heat, intermittent solar/grid profiles, Grade-A/B cell parameter dispersion, and a **multi-cell series/parallel pack-network wrapper** simulating weak parallel groups and weld resistance faults.
* **Tier 2 — PINN Pre-Training & Public Benchmark Anchoring on LUMI-G:** Multi-task **Physics-Informed Neural Networks** (1D-CNN + Transformer temporal encoders over pulse/CC/$dQ/dV$/thermal sequences with physics-residual loss penalties enforcing Arrhenius thermal consistency, monotonic capacity/resistance degradation bounds, and $V$–$I$–$T$ energy conservation) are pre-trained on the LUMI-C synthetic library and anchored on public full-aging datasets (**MIT/Stanford Severson 124 LFP cells, Oxford, NASA, CALCE**) using **domain-adversarial adaptation** and **5-member deep ensembles** for conformal uncertainty quantification.
* **Tier 3 — Nairobi Field Calibration (15-Month Validation Bridge):** Because field aging alone cannot validate multi-year RUL in 15 months, Tier 2 validates long-term RUL knee-point classification on public run-to-failure data while **Tier 3 fine-tunes and validates SoH ($Q_{\text{rem}}, R_{\text{int}}$) and imbalance flags on 30–50 field-aged Kenyan e-boda packs** (covering new to heavily degraded packs) via full C/3 reference discharge tests on a programmable DC electronic load at **Triumph Vocational School** with rider access coordinated by **Goldisle**.

---

### Workplan Table

| **VOLTCERT: Physics-Informed Battery Health and Risk-Banded RUL Certification Engine for Extreme-Climate Light Electric Mobility** | | |
| :--- | :--- | :--- |
| **Participant short name** | **Karugrid** | **TalkingAgents** |
| **Role¹** | End-user (Main Participant) | Software developer / Application Expert (Supporting Participant) |

> ¹ Main Participant: End-user; Supporting Participant: engineering/technical roles only (Software developer / Application Expert).

**Description:**
* **Goal:** Deliver a EuroHPC-trained, Nairobi-calibrated **Physics-Informed Battery Health & Risk-Banded RUL Certification Engine** embedded in Karugrid’s Karubox/VoltBay hub platform and exposed as an EU Battery Regulation (Annex VII / Article 77) compliant B2B SaaS API.
* **Approach:** 5 tightly coupled tasks over **15 months** combining controlled 10–15 min edge diagnostic hardware (Task 1), 120,000 CPU core-hours of coupled PyBaMM electro-thermal-degradation & pack-imbalance sweeps on LUMI-C (Task 2), 4,000 GPU-hours of PINN pre-training, public-dataset anchoring, and domain-adversarial transfer learning on LUMI-G (Task 3), real-world calibration against 30–50 reference-tested Nairobi e-boda packs and VoltBay hub integration (Task 4), and EU Battery Passport alignment, commercialization & project coordination led solely by Karugrid (Task 5).

#### Task 1: Diagnostic Micro-Protocol, Edge Hardware Prototyping & Telemetry Data Architecture
* **Duration:** M1 to M4
* **Participants:** Karugrid (lead), TalkingAgents
* **Deliverable:** **D1.1** Diagnostic Micro-Protocol Specification, Karubox Inline Sensor Dongle v1 (15 units) & Standardized Telemetry Schema / Ingestion Pipeline (due M4)
* **Technical description of Task 1:** Karugrid (led by electrical engineering MD Dr. Antti Pinomaa and hardware/software team) specifies the 10–15 minute controlled diagnostic charging protocol (multi-step current excitation pulse train + 0.3C–0.5C CC partial charge window + external NTC thermal probes + optional passive BMS CAN/UART capture) tailored to 48–72 V LFP/NMC e-bodaboda packs (2.2–3.24 kWh). Karugrid builds and bench-tests 15 low-cost (~€40–€50 BOM at volume) Karubox-compatible inline diagnostic dongles (16-bit V/I ADC at 2–5 Hz) and integrates session logging into the VoltBay Pilot #1 Logger. TalkingAgents designs the Parquet/HDF5 telemetry schema, automated signal quality/QA pipeline (noise filtering, $dQ/dV$ / $dV/dQ$ spline extraction, pulse-resistance deconvolution), and ingestion API linking edge units to the HPC training store.
* **Computational resources for Task 1:** 0 HPC CPU/GPU hours (local embedded MCU firmware and standard workstation/CI processing; <16 GB RAM).

#### Task 2: Scalable Coupled Electro-Thermal-Degradation & Pack-Imbalance Simulation Sweeps on LUMI-C
* **Duration:** M2 to M8
* **Participants:** TalkingAgents (HPC workflow lead), Karugrid (electro-thermal & pack physics specification)
* **Deliverable:** **D2.1** Containerized PyBaMM LUMI-C Pipeline & Validated High-Fidelity Synthetic Degradation Library (60,000+ LFP/NMC cell & pack trajectories) (due M8)
* **Technical description of Task 2:** Karugrid defines physically bounded LFP and NMC parameter envelopes representing East African high-heat (25–45 °C ambient, up to 55 °C enclosure), erratic solar/grid CC-CV interruptions, Grade-A/B cell parameter dispersion, and multi-cell series/parallel pack-imbalance failure modes (weak parallel group, elevated tab/weld resistance, BMS voltage cutoff). TalkingAgents packages **PyBaMM** (CasADi/IDAKLU/SUNDIALS solvers, BSD-3-Clause) inside an **Apptainer** container optimized for **LUMI-C** (with non-funded EuroCC Finland / CSC SLURM tuning support) and executes embarrassingly parallel SLURM job-array sweeps using Sobol/Latin-Hypercube sampling: (a) **15,000 high-fidelity coupled DFN + thermal + SEI/plating/LAM trajectories** (~3.0 CPU core-hours each = 45,000 core-h); (b) **30,000 SPMe-thermal-degradation lifecycle trajectories** with embedded synthetic 10–15 min diagnostic protocol segments at 10 SoH checkpoints each (~1.0 CPU core-hour each = 30,000 core-h); and (c) **15,000 coupled 16s–20s pack-network imbalance & fault-injection Monte Carlo runs** (~1.4 CPU core-hours each = 21,000 core-h), producing a curated ~1.2 TB feature/curve dataset.
* **Computational resources for Task 2:** **96,000 CPU core-hours on LUMI-C** (= 750 LUMI-C node-hours across 128-core AMD EPYC 7763 nodes; typical allocation 16–32 concurrent nodes, 2,048–4,096 cores), 2 GB RAM per core (256 GB/node), ~1.2 TB scratch/Parquet output. 0 GPU hours.

#### Task 3: PINN Pre-Training, Public-Dataset Benchmarking & Transfer Learning on LUMI-G
* **Duration:** M6 to M12
* **Participants:** TalkingAgents (lead), Karugrid (physics constraints & evaluation review)
* **Deliverable:** **D3.1** Pre-Trained Multi-Task PINN & Conformal Risk-Banded RUL Engine Benchmarked on Public Aging Datasets (due M12)
* **Technical description of Task 3:** TalkingAgents develops and trains a multi-task **Physics-Informed Neural Network (PINN)** combining 1D-CNN/Transformer encoders over raw pulse/CC/thermal time series and $dQ/dV$–$dV/dQ$ spectral features with soft/hard physics-residual constraints (Arrhenius temperature dependence, non-increasing capacity monotonicity, overpotential-resistance consistency, and energy balance). Using PyTorch (ROCm) DistributedDataParallel (DDP) on **LUMI-G**, TalkingAgents runs multi-stage training: (i) pre-training on the 60,000+ LUMI-C synthetic library (~1,400 GPU-h); (ii) domain-adversarial alignment and hyperparameter optimization (120+ Optuna/ASHA trials across model widths, physics-loss weights, and LFP/NMC heads, ~1,200 GPU-h); and (iii) **5-member deep ensemble training & conformal calibration** anchored on public accelerated-aging datasets (**MIT/Stanford Severson, Oxford, NASA, CALCE**) to validate full-lifecycle RUL knee-point risk-banding (Green/Amber/Red) before field transfer (~600 GPU-h). LUMI-C handles parallel feature extraction, cross-validation splits, and synthetic augmentation (16,000 CPU core-h).
* **Computational resources for Task 3:** **16,000 CPU core-hours on LUMI-C** (125 node-h, 256 GB/node) + **3,200 GPU-hours (AMD MI250X GCD-hours) on LUMI-G** (= 400 LUMI-G node-hours at 8 GCDs/node; 1–4 nodes per DDP run, 64 GB HBM2e per GCD / 512 GB per node).

#### Task 4: Nairobi Field Calibration, Reference Discharge Validation & VoltBay Hub Integration
* **Duration:** M8 to M14
* **Participants:** Karugrid (field & VoltBay integration lead), TalkingAgents (sim-to-real calibration & inference API engineering)
* **Deliverable:** **D4.1** Field-Calibrated VOLTCERT v1.0 Validation Report (30–50 Kenyan Packs) & Live VoltBay Battery Health Certificate Module (due M14)
* **Technical description of Task 4:** Karugrid commissions the 15 diagnostic dongles and programmable DC electronic load bench at non-funded partner **Triumph Vocational School** (Nairobi) and executes structured diagnostic + full C/3 reference capacity and ohmic-resistance tests across **30–50 real field-aged e-bodaboda packs** (LFP and NMC, varying ages/conditions) recruited with non-funded partner **Goldisle** (~20 direct riders + local riders’ association). TalkingAgents performs **Bayesian physics re-calibration** on LUMI-C (8,000 CPU core-h to close sim-to-real residual gaps for Grade-B/refurbished Kenyan packs) and **few-shot transfer fine-tuning & conformal recalibration** on LUMI-G (800 GPU-h) using stratified k-fold pack-level holdouts (strictly zero pack leakage between train and test folds). TalkingAgents delivers the containerized REST/gRPC production inference microservice (<3 min turnaround on CPU edge/cloud), and Karugrid integrates automatic certificate generation (QR/PDF + financier API) into the **VoltBay Hub Platform** (`Pilot #1 Logger` & `Site Planner` ecosystem).
* **Computational resources for Task 4:** **8,000 CPU core-hours on LUMI-C** (62.5 node-h, 256 GB/node) + **800 GPU-hours (MI250X GCD-hours) on LUMI-G** (100 node-h, 64 GB HBM2e/GCD).

#### Task 5: EU Battery Passport Alignment, Commercial Packaging & Project Coordination
* **Duration:** M1 to M15
* **Participants:** **Karugrid ONLY** *(0.0 PM for Supporting Participant — 100% compliant with FFplus engineering-only rule for SPs)*
* **Deliverable:** **D5.1** EU Battery Regulation (2023/1542) Annex VII / Article 77 Certificate Mapping, Commercial Exploitation Package & FFplus Final Success Story (due M15)
* **Technical description of Task 5:** Karugrid leads all project coordination, risk/milestone governance, data-privacy/GDPR compliance, Kenyan non-funded collaborator coordination (Goldisle & Triumph), EU Battery Regulation (EU 2023/1542, Article 14 / Annex VII & Article 77) JSON-LD Battery Passport schema mapping, B2B pricing/pilot onboarding with Kenyan EV financiers and initial European LMT workshop prospects, and FFplus dissemination/Success Story reporting.
* **Computational resources for Task 5:** 0 HPC CPU/GPU hours.

---

#### General Information about Computational Resources
* **Total required CPU/GPU hours:** **120,000 CPU core-hours** (LUMI-C, equivalent to 937.5 node-hours on 128-core nodes) and **4,000 GPU-hours** (LUMI-G AMD MI250X GCD-hours, equivalent to 500 node-hours at 8 GCDs/node). *(All figures explicitly stated in CPU core-hours and GPU/GCD-hours, not node-hours.)*
* **EuroHPC JU Access Plan:** Not yet submitted; immediately upon notification of FFplus funding selection (and supported by **EuroCC Finland / CSC** from Q1 2027), the consortium will apply for **EuroHPC JU Benchmark / Development Access** (M1–M2, for Apptainer/ROCm scaling verification) followed by **EuroHPC JU Regular / FFplus Industrial Access** on **LUMI** (CSC, Kajaani, Finland) covering M3–M14 compute quotas. Peak storage requirement: ~2 TB high-speed scratch/project space.
* **Required Software Stack on LUMI:** 100% open-source, commercial-friendly stack packaged via **Apptainer** containers: Python 3.11, **PyBaMM** (BSD-3-Clause) with CasADi/IDAKLU/SUNDIALS C++ solvers, NumPy/SciPy/SALib, **PyTorch with ROCm** (BSD-3-Clause) for AMD MI250X, Optuna (MIT), and SLURM job-array / MPI4Py orchestration. No proprietary HPC software licenses required.
* **Associated Computing Costs:** **€0** under free-of-charge EuroHPC JU industrial access on LUMI (minor €1,500 pre-flight CI/container staging cost is itemized under TalkingAgents’ Other Direct Costs).

#### Impact and Outputs
* **The output of the experiment will be:**
  * A validated **10–15 minute controlled battery diagnostic micro-protocol** and 15 field-tested **Karubox-compatible inline diagnostic dongles**;
  * An **HPC-generated synthetic degradation dataset** (60,000+ high-heat/solar LFP & NMC cell/pack trajectories) and reusable **LUMI-C/LUMI-G Apptainer workflow**;
  * The **VOLTCERT Physics-Informed SoH, Imbalance & Risk-Banded RUL Engine** (verified on MIT/Oxford/NASA/CALCE benchmarks and 30–50 reference-tested Nairobi e-boda packs);
  * Live **VoltBay Battery Health Certificate integration** + **EU Battery Regulation (2023/1542) Annex VII / Article 77 API** and commercial rollout package + **FFplus Success Story**.
* **The results of the experiment will be:** Directly commercialized by Karugrid Oy across its Nairobi VoltBay hub rollout (boosting bay utilization +25–35%), licensed to African EV financiers/fleets as a "Battery Carfax" SaaS API, and scaled into the European LMT Battery Passport market—targeting **€1.25M+ ARR** and **6 skilled Finnish jobs** within 3 years post-project while establishing lasting HPC capability inside Karugrid Oy.

---

### Participants and Effort Table

| Participant | Karugrid | TalkingAgents | TOTAL |
| :--- | ---: | ---: | ---: |
| **Effort Task 1 (PM)** | 3.0 | 1.5 | **4.5** |
| **Effort Task 2 (PM)** | 2.0 | 3.5 | **5.5** |
| **Effort Task 3 (PM)** | 1.5 | 3.5 | **5.0** |
| **Effort Task 4 (PM)** | 5.0 | 1.5 | **6.5** |
| **Effort Task 5 (PM)** | 2.5 | 0.0 | **2.5** |
| **Total Effort (PM)** | **14.0** | **10.0** | **24.0** |

*PM = Person Months*

### Key Milestones and Technical Risk Mitigation

| Milestone | Month | Verification Criteria | Dependency / HPC Gate |
| :---: | :---: | :--- | :--- |
| **MS1** | M4 | 15× Karubox dongles bench-verified; D1.1 schema & QA live | EuroHPC Benchmark Access verified on LUMI |
| **MS2** | M8 | 60,000+ LUMI-C LFP/NMC trajectories archived (D2.1) | LUMI-C Regular Access quota completed |
| **MS3** | M12 | PINN ≥85% macro-F1 RUL bands on public datasets (D3.1) | LUMI-G DDP & conformal ensembles complete |
| **MS4** | M14 | ≤3.0% NMC / ≤3.5–4.0% LFP SoH MAE on 30–50 packs (D4.1) | Triumph C/3 load tests & VoltBay live cert |
| **MS5** | M15 | EU Annex VII API pack & FFplus Success Story (D5.1) | Commercial launch across VoltBay hubs |

| Key Risk | Severity | Concrete Mitigation Embedded in Workplan |
| :--- | :---: | :--- |
| **LFP flat OCV plateau & hysteresis mask SoH** | High | Controlled 10–15 min multi-step pulse ($R_0/R_{\text{ct}}/R_{\text{diff}}$) + 0.3C–0.5C CC $dQ/dV$ staging peaks + thermal slope rather than single-point OCV. |
| **Cell-vs-pack gap (weak group / bad welds)** | High | Explicit 16s–20s pack-network fault sweeps (15,000 runs) + optional passive BMS cell-delta read flagging imbalance independently of cell PDE. |
| **Sim-to-real drift on Grade-B Kenyan cells** | Medium | Domain-adversarial pre-training on wide Grade-A/B bounds + Bayesian LUMI-C re-calibration & few-shot transfer on 30–50 reference-tested packs. |
| **First-time LUMI / ROCm onboarding delay** | Medium | Portable Apptainer + SLURM job arrays (no custom MPI) + EuroCC Finland (CSC) technical onboarding and €1,500 pre-flight ROCm CI validation. |

---

## Quality of the consortium as a whole and of the individual proposers

### 1. Consortium Structure, Complementarity, and First-Time HPC Onboarding
The VOLTCERT consortium unites two complementary Finnish SMEs with zero functional overlap and strict compliance with FFplus Call-3-Type-1 rules:
* **Karugrid Oy (Main Participant — End-User SME, First-Time HPC User):** Explicitly confirmed as a **first-time HPC user** with zero prior business use of supercomputers or HPC-equivalent cloud services. Karugrid contributes the real industrial challenge, deep electrical/power-systems domain expertise, proprietary solar-battery edge hardware (**Karubox**), operational e-mobility hub software (**VoltBay Site Planner** & **Pilot #1 Logger**), Kenyan field validation network, and commercial ownership.
* **Talking Agents Oy (Supporting Participant — Software Developer & Application Expert):** Performs **exclusively engineering and technical tasks** (Tasks 1–4; **0.0 PM** in coordination, business consultancy, or marketing). TalkingAgents bridges Karugrid’s electrical/hardware domain into scalable **LUMI-C/LUMI-G HPC simulation orchestration, PINN post-training/transfer learning, rigorous ML evaluation harnesses, and production inference deployment**.
* **Transparent HPC Onboarding & Risk Mitigation (EuroCC Finland / CSC):** While Karugrid has no prior HPC experience and TalkingAgents’ core track record is in GPU-accelerated ML post-training and production model fine-tuning rather than legacy supercomputing, the consortium mitigates LUMI adoption risk directly by: (i) standardizing on containerized **Apptainer + SLURM job arrays** (embarrassingly parallel PyBaMM sweeps + standard PyTorch ROCm DDP, avoiding brittle custom MPI PDE solvers); and (ii) engaging Finland’s National Competence Centre **EuroCC Finland (CSC — IT Center for Science)** as a non-funded advisory partner for EuroHPC JU access preparation, SLURM scaling benchmarks, and LUMI-G ROCm optimization.
* **Non-Funded Field Collaborators (Kenya — €0 FFplus Funding, Zero Subcontracting):** Real-world data access and ground-truth reference testing are anchored by two established Kenyan collaborators: **Goldisle** (providing structured access to ~20 active Nairobi *e-bodaboda* drivers directly plus local riders’ association networks; Letter of Support confirmed) and **Triumph Vocational School** (hosting VoltBay Pilot #1’s 6-bay Nairobi charging hub and technician/student workshop bench for full C/3 reference discharge tests on 30–50 packs). Keeping Kenyan collaborators non-funded guarantees 100% Digital Europe Programme geographical compliance.

### 2. Participant 1: Karugrid Oy (Helsinki, Finland — Main Participant SME)
**Karugrid Oy** is a Helsinki-based deep-tech SME developing self-installable smart electricity controllers (**Karubox**), private 4G/LTE edge connectivity, and edge-to-cloud digital energy platforms for off-grid and grid-constrained markets. Karubox integrates solar-battery quota management, priority load balancing, and local payment/IoT portals. Under its **VoltBay** brand, Karugrid has already engineered and tested its geospatial *Site Planner* (PostGIS/FastAPI/PWA) and *Pilot #1 Session & Unit Economics Logger* for Nairobi e-motorcycle hubs. Karugrid’s founding leadership brings rare combined depth across electrical power systems, carrier-grade systems engineering, and human-centered emerging-market deployment:
* **Dr. Antti Pinomaa (Managing Director, Principal Electrical & Battery Systems Lead — 3.5 PM):** Co-founder of Karugrid Oy and **Associate Professor in Electrical Engineering at LUT University**, with deep expertise in smart grids, power electronics/distribution networks, power line communications, and ICT-enabled battery/solar energy systems (co-founder, Zero Hertz Systems). Owns electro-thermal physics parameter envelopes, diagnostic micro-protocol design, and reference testing validation rigor.
* **Martti Ylikoski (Lead Software & Edge Systems Architect — 5.5 PM):** Co-founder of Karugrid Oy and former **Nokia Radio System Evolution Lead** with **30+ years of software engineering experience**. Built the VoltBay software stack (`Site Planner` & `Pilot #1 Logger`); owns Karubox telemetry firmware integration, VoltBay Battery Health Certificate module, and API productionization.
* **Heikki Almay (Chairman & Project Coordinator — 2.5 PM):** Co-founder of Karugrid Oy and former **Head of Nokia Mobile Networks Architecture** (co-founder, SmartPTO & Poutanet). Brings decades of complex systems leadership, international project governance, and commercial execution; owns Task 5 project coordination, Kenyan stakeholder alignment, and B2B/EU commercial exploitation.
* **Prof. Marko Nieminen (UX & Digital Ecosystems Advisor / Edge UX Engineer — 2.5 PM, supported by Karugrid embedded hardware engineering capacity):** Co-founder of Karugrid Oy and **Professor of Computer Science at Aalto University** (leading the STRATUS Strategic Usability Research Group on mobile financial services, HCI, and decentralized peer-to-peer energy communities). Designs rider- and technician-friendly diagnostic workflows and certificate UX for Nairobi hubs and EU workshops.

### 3. Participant 2: Talking Agents Oy (Espoo, Finland — Supporting Participant SME)
**Talking Agents Oy** (founded 2025, Espoo, Finland) is a specialist AI engineering boutique focused on moving advanced machine learning from experimental prototypes to hardened production workflows—including **post-training model fine-tuning, distributed PyTorch pipelines, automated evaluation harnesses, data ingestion architectures, and reliable inference APIs**. Its exclusive technical role covers Tasks 1–4:
* **Michael Malka (Founder & Principal AI/HPC Pipeline Architect — 4.0 PM):** Former CTO/CEO across multiple software startups with **20+ years of technology leadership**, now dedicated exclusively to production AI/ML systems, model fine-tuning, and rigorous evaluation pipelines. Leads LUMI-C/LUMI-G pipeline architecture, PINN/transfer-learning design, domain-adversarial sim-to-real calibration, and EuroCC/CSC technical onboarding.
* **Senior ML & Scientific Computing Engineer (Talking Agents Oy — 6.0 PM):** Dedicated Python/PyTorch/Linux systems engineer responsible for Apptainer container builds (PyBaMM/CasADi/ROCm), SLURM job-array orchestration across 96,000+ LUMI-C core-hours, Optuna hyperparameter sweeps & 5-member ensemble training on LUMI-G, conformal uncertainty calibration, and containerized inference microservice delivery.

---

## Justification of costs and resources

### Cost Breakdown per Participating Organisation and Requested Funding

| Participant Number | Participant short name | Requested Funding rate | Effort (PM) | Personnel Costs (€) | Other Direct costs (€) | Total costs (€) | Requested Funding (€) |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | Karugrid | 100% | 14.0 | 105,000 | 15,000 | 120,000 | 120,000 |
| 2 | TalkingAgents | 100% | 10.0 | 78,000 | 2,000 | 80,000 | 80,000 |
| **Total** | | | **24.0** | **183,000** | **17,000** | **200,000** | **200,000** |

### Justification of Eligible Direct Costs
All requested costs represent **100% eligible direct costs** strictly necessary for executing VOLTCERT over 15 months. **Zero indirect costs (overheads)** and **zero subcontracting costs** are included.

1. **Personnel Costs (€183,000 across 24.0 PM):**
   * **Karugrid Oy (€105,000 for 14.0 PM; avg. €7,500/PM):** Covers direct Finnish gross salaries plus mandatory statutory employer social-security/pension contributions (no overhead) for senior electrical engineering, embedded hardware, software architecture, UX/field commissioning, and project coordination staff across Tasks 1–5.
   * **Talking Agents Oy (€78,000 for 10.0 PM; avg. €7,800/PM):** Covers direct Finnish engineering personnel costs strictly for technical Tasks 1–4 (data/signal pipelines, LUMI-C PyBaMM containerization & parallel sweeps, LUMI-G PINN & transfer-learning training, field sim-to-real calibration & production inference API). Zero non-technical, management, or marketing effort is charged by the supporting participant.

2. **Computing Costs (€0 under EuroHPC JU Access + €1,500 Pre-Flight Dev Staging):**
   * Production HPC compute (**120,000 CPU core-hours on LUMI-C** and **4,000 GPU-hours on LUMI-G**) is accessed **free of charge (€0)** through **EuroHPC JU** (Benchmark/Development + Regular/FFplus access tracks on LUMI, Kajaani, Finland), supported by EuroCC Finland (CSC).
   * **Talking Agents Oy (€1,500 Other Direct Costs):** Modest non-HPC cloud CI/staging object storage and short ROCm container build-test runs to verify Apptainer image integrity prior to LUMI job submission, preventing wasted EuroHPC allocation.

3. **Software Licenses (€0 — 100% Commercial-Friendly Open-Source Stack):**
   * No commercial or restricted academic/research licenses are purchased or used. Every core software component carries a permissive, commercial-exploitation-safe open-source license: **PyBaMM** (BSD-3-Clause), **CasADi** (LGPL-3.0), **SUNDIALS** (BSD-3-Clause), **PyTorch** (BSD-3-Clause), **Optuna** (MIT), **FastAPI** (MIT), **PostgreSQL/PostGIS** (PostgreSQL/GPL server), and **Apptainer** (BSD-3-Clause).

4. **Prototyping Hardware, Field Test Consumables & Essential Travel (€15,500):**
   * **Karugrid Oy — Diagnostic Prototyping & Reference Test Equipment/Consumables (€9,000):**
     * *15× Karubox-compatible inline diagnostic sensor/controller prototype kits (€4,500; ~€300/kit small-batch prototype BOM & enclosures):* 16-bit V/I precision shunts, isolated CAN/UART transceivers, NTC thermal probes, and MCU control boards deployed across Nairobi validation bays.
     * *Reference Discharge Test Bench (€3,000):* Programmable DC electronic load (capable of 48–72 V e-boda packs at C/3 controlled discharge) and calibrated shunt/data logger commissioned at Triumph Vocational School to establish ground-truth SoH capacity and internal resistance across 30–50 field-aged packs (charged strictly at eligible direct cost / depreciation per FFplus rules).
     * *Electrical Safety & Field Consumables (€1,500):* High-current Anderson/XT connectors, thermal fuses, cabling harnesses, and reference calibration cells.
   * **Karugrid Oy — Field Validation & EU Review Travel (€6,000):**
     * *2× Nairobi Field Engineering Trips (€5,000):* Economy flights, accommodation, and local transport for 2 Karugrid engineers across 2 targeted trips (M7–M8 hardware & Triumph load-bench commissioning; M11–M12 field validation campaign with Goldisle riders and VoltBay hub integration).
     * *EU FFplus / Battery Passport Review Travel (€1,000):* Attendance at FFplus review/workshop and European LMT Battery Passport stakeholder session.
   * **Talking Agents Oy — EuroCC / LUMI Technical Onboarding Travel (€500):** Domestic travel within Finland for CSC/LUMI technical onboarding workshop and FFplus technical review.
