from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.enums import (
    CandidateStage,
    ContractStatus,
    ContractType,
    DecisionTier,
    KnockoutCheckResult,
    KnockoutRuleCode,
    KnockoutStatus,
    KycStatus,
    PermitStatus,
    SearchRingStatus,
    TssStatus,
    UserRole,
)
from app.models.site_planner import (
    ContractLease,
    InventoryHandoffSnapshot,
    KnockoutCheck,
    Organization,
    PermitUtilityTask,
    SearchRing,
    SiteCandidate,
    TechnicalSiteSurvey,
    User,
)

ALL_KNOCKOUT_RULES: tuple[KnockoutRuleCode, ...] = tuple(KnockoutRuleCode)

# Allowed direct state transitions via POST /candidates/{id}/transition
ALLOWED_STAGE_TRANSITIONS: dict[CandidateStage, set[CandidateStage]] = {
    CandidateStage.DRAFT_INTAKE: {
        CandidateStage.KNOCKOUT_REVIEW,
    },
    CandidateStage.KNOCKOUT_REVIEW: {
        CandidateStage.SCORING_FIRST_VISIT,
    },
    CandidateStage.SCORING_FIRST_VISIT: {
        CandidateStage.SHORTLISTED,
        CandidateStage.RESERVE_BACKUP,
    },
    CandidateStage.SHORTLISTED: {
        CandidateStage.LOI_SIGNED,
        CandidateStage.RESERVE_BACKUP,
    },
    CandidateStage.LOI_SIGNED: {
        CandidateStage.SITE_LOCKED_4A,
        CandidateStage.RESERVE_BACKUP,
    },
    CandidateStage.SITE_LOCKED_4A: {
        CandidateStage.RTB_NTP_4B,
    },
    CandidateStage.RTB_NTP_4B: {
        CandidateStage.GRADUATED_TO_INVENTORY,
    },
    CandidateStage.RESERVE_BACKUP: {
        CandidateStage.SHORTLISTED,
        CandidateStage.LOI_SIGNED,
    },
    CandidateStage.GRADUATED_TO_INVENTORY: set(),
    CandidateStage.REJECTED_GRAVEYARD: set(),
}

# Roles permitted to execute each target transition
STAGE_TRANSITION_ROLES: dict[CandidateStage, set[UserRole]] = {
    CandidateStage.KNOCKOUT_REVIEW: {UserRole.ADMIN, UserRole.ACQUISITION_MGR},
    CandidateStage.SCORING_FIRST_VISIT: {UserRole.ADMIN, UserRole.ACQUISITION_MGR},
    CandidateStage.SHORTLISTED: {UserRole.ADMIN, UserRole.ACQUISITION_MGR},
    CandidateStage.LOI_SIGNED: {UserRole.ADMIN, UserRole.ACQUISITION_MGR},
    CandidateStage.SITE_LOCKED_4A: {UserRole.ADMIN, UserRole.ACQUISITION_MGR, UserRole.LEGAL},
    CandidateStage.RTB_NTP_4B: {UserRole.ADMIN},
    CandidateStage.GRADUATED_TO_INVENTORY: {UserRole.ADMIN},
    CandidateStage.RESERVE_BACKUP: {UserRole.ADMIN, UserRole.ACQUISITION_MGR},
}


def compute_knockout_status(checks: list[KnockoutCheck]) -> KnockoutStatus:
    """Derive aggregate candidate knockout status from its 7 rule checks."""
    by_rule = {c.rule_code: c for c in checks}
    if any(c.result == KnockoutCheckResult.FAIL for c in by_rule.values()):
        return KnockoutStatus.FAILED
    if len(by_rule) == len(ALL_KNOCKOUT_RULES) and all(
        by_rule[rule].result in (KnockoutCheckResult.PASS, KnockoutCheckResult.WAIVED_BY_ADMIN)
        for rule in ALL_KNOCKOUT_RULES
    ):
        return KnockoutStatus.PASSED
    return KnockoutStatus.PENDING


@dataclass(frozen=True)
class GateEvaluation:
    allowed: bool
    reasons: list[str]
    status_code: int = 409


async def _verify_knockouts_passed(db: AsyncSession, candidate: SiteCandidate) -> list[str]:
    checks = (
        await db.execute(
            select(KnockoutCheck).where(KnockoutCheck.candidate_id == candidate.id)
        )
    ).scalars().all()
    by_rule = {c.rule_code: c for c in checks}

    reasons: list[str] = []
    failed_rules = [
        r.value for r in ALL_KNOCKOUT_RULES
        if r in by_rule and by_rule[r].result == KnockoutCheckResult.FAIL
    ]
    if failed_rules:
        reasons.append(
            f"Candidate has FAILED hard knockout rule(s): {', '.join(failed_rules)}. "
            "Must be resolved or WAIVED_BY_ADMIN with rationale."
        )

    pending_or_missing = [
        r.value for r in ALL_KNOCKOUT_RULES
        if r not in by_rule or by_rule[r].result == KnockoutCheckResult.PENDING
    ]
    if pending_or_missing:
        reasons.append(
            f"All 7 hard knockout checks must be PASS or WAIVED_BY_ADMIN; "
            f"incomplete rules: {', '.join(pending_or_missing)}."
        )

    if candidate.knockout_status != KnockoutStatus.PASSED and not reasons:
        reasons.append(f"Candidate knockout_status is {candidate.knockout_status.value}, expected PASSED.")

    return reasons


async def evaluate_stage_transition(
    db: AsyncSession,
    *,
    candidate: SiteCandidate,
    target_stage: CandidateStage,
    actor: User,
    inventory_site_id: str | None = None,
) -> GateEvaluation:
    """Validate transition graph, RBAC, and domain exit gates for a candidate stage move."""
    current = candidate.stage

    if target_stage == CandidateStage.REJECTED_GRAVEYARD:
        return GateEvaluation(
            allowed=False,
            reasons=[
                (
                    "Use POST /api/v1/candidates/{id}/reject with structured "
                    "graveyard_reason_codes and graveyard_notes to move a candidate "
                    "to REJECTED_GRAVEYARD."
                )
            ],
            status_code=409,
        )

    if current == CandidateStage.REJECTED_GRAVEYARD:
        return GateEvaluation(
            allowed=False,
            reasons=[
                (
                    "Candidate is in REJECTED_GRAVEYARD. Use POST "
                    "/api/v1/candidates/{id}/reopen to reactivate it while "
                    "preserving rejection history."
                )
            ],
            status_code=409,
        )

    if target_stage == current:
        return GateEvaluation(
            allowed=False,
            reasons=[f"Candidate is already in stage {current.value}."],
            status_code=409,
        )

    allowed_targets = ALLOWED_STAGE_TRANSITIONS.get(current, set())
    if target_stage not in allowed_targets:
        allowed_list = sorted(s.value for s in allowed_targets)
        return GateEvaluation(
            allowed=False,
            reasons=[
                (
                    f"Invalid stage transition: {current.value} -> {target_stage.value}. "
                    f"Allowed next stage(s): {allowed_list or ['none']}."
                )
            ],
            status_code=409,
        )

    allowed_roles = STAGE_TRANSITION_ROLES.get(target_stage, {UserRole.ADMIN})
    if actor.role not in allowed_roles:
        return GateEvaluation(
            allowed=False,
            reasons=[
                (
                    f"Role '{actor.role.value}' is not authorized to transition to "
                    f"{target_stage.value}. Required: {sorted(r.value for r in allowed_roles)}."
                )
            ],
            status_code=403,
        )

    reasons: list[str] = []

    # Check parent search ring is not cancelled
    ring = await db.get(SearchRing, candidate.search_ring_id)
    if ring is None:
        reasons.append("Parent search ring not found.")
    elif ring.status == SearchRingStatus.CANCELLED:
        reasons.append("Cannot advance candidate while parent search ring is CANCELLED.")

    # Gate: DRAFT_INTAKE -> KNOCKOUT_REVIEW
    if target_stage == CandidateStage.KNOCKOUT_REVIEW:
        if not candidate.name or not candidate.name.strip():
            reasons.append("Candidate name is required before knockout review.")

    # Gate: KNOCKOUT_REVIEW -> SCORING_FIRST_VISIT
    elif target_stage == CandidateStage.SCORING_FIRST_VISIT:
        reasons.extend(await _verify_knockouts_passed(db, candidate))

    # Gate: SCORING_FIRST_VISIT / RESERVE_BACKUP -> SHORTLISTED
    elif target_stage == CandidateStage.SHORTLISTED:
        reasons.extend(await _verify_knockouts_passed(db, candidate))
        if candidate.provisional_score is None or (candidate.score_completeness_pct or 0) <= 0:
            reasons.append("At least one rubric criterion must be scored before shortlisting.")
        elif candidate.decision_tier == DecisionTier.RED:
            reasons.append(
                f"Candidate is RED tier (provisional_score={candidate.provisional_score}); "
                "must reach AMBER (>=65) or GREEN (>=80) to be shortlisted."
            )

    # Gate: SHORTLISTED / RESERVE_BACKUP -> LOI_SIGNED
    elif target_stage == CandidateStage.LOI_SIGNED:
        reasons.extend(await _verify_knockouts_passed(db, candidate))
        if ring is not None and ring.status not in (
            SearchRingStatus.APPROVED,
            SearchRingStatus.SCOUTING,
            SearchRingStatus.SITE_LOCKED,
        ):
            reasons.append(
                f"Parent search ring '{ring.ring_code}' must be APPROVED/SCOUTING/SITE_LOCKED "
                f"(currently {ring.status.value}) before signing LOI."
            )
        if candidate.final_score is None or (candidate.score_completeness_pct or 0) < 100:
            reasons.append(
                f"100% rubric score completeness and a Final Score are required before LOI_SIGNED "
                f"(currently {candidate.score_completeness_pct or 0}%)."
            )
        elif candidate.decision_tier not in (DecisionTier.GREEN, DecisionTier.AMBER):
            reasons.append(
                f"Candidate decision_tier must be GREEN or AMBER for LOI_SIGNED "
                f"(currently {candidate.decision_tier.value})."
            )

    # Gate: LOI_SIGNED -> SITE_LOCKED_4A
    elif target_stage == CandidateStage.SITE_LOCKED_4A:
        reasons.extend(await _verify_knockouts_passed(db, candidate))
        if candidate.final_score is None or (candidate.score_completeness_pct or 0) < 100:
            reasons.append("100% scored Final Score is required for SITE_LOCKED_4A.")

        tss = await db.scalar(
            select(TechnicalSiteSurvey).where(TechnicalSiteSurvey.candidate_id == candidate.id)
        )
        if tss is None or tss.tss_status != TssStatus.APPROVED:
            reasons.append("Approved Technical Site Survey (TSS) is required for SITE_LOCKED_4A.")

        contracts = (
            await db.execute(
                select(ContractLease).where(ContractLease.candidate_id == candidate.id)
            )
        ).scalars().all()
        valid_lease = next(
            (
                c
                for c in contracts
                if c.contract_type
                in (
                    ContractType.CONDITIONAL_LEASE,
                    ContractType.FULL_LEASE,
                    ContractType.HOST_SITE_REV_SHARE,
                )
                and c.status in (ContractStatus.SIGNED_CONDITIONAL, ContractStatus.ACTIVE)
                and c.ardhisasa_title_verified
                and c.permits_subletting_ecosystem
                and (
                    c.has_permit_escape_clause
                    or c.status == ContractStatus.ACTIVE
                    or c.contract_type == ContractType.FULL_LEASE
                )
            ),
            None,
        )
        if valid_lease is None:
            reasons.append(
                "A signed Conditional/Full Lease with Ardhisasa title verification, "
                "ecosystem subletting clause, and permit escape clause is required for SITE_LOCKED_4A."
            )

        if candidate.landlord_org_id is not None:
            landlord = await db.get(Organization, candidate.landlord_org_id)
            if landlord is not None and landlord.kyc_status != KycStatus.VERIFIED:
                reasons.append(
                    f"Landlord organization '{landlord.name}' KYC must be VERIFIED "
                    f"(currently {landlord.kyc_status.value})."
                )

    # Gate: SITE_LOCKED_4A -> RTB_NTP_4B
    elif target_stage == CandidateStage.RTB_NTP_4B:
        reasons.extend(await _verify_knockouts_passed(db, candidate))

        tss = await db.scalar(
            select(TechnicalSiteSurvey).where(TechnicalSiteSurvey.candidate_id == candidate.id)
        )
        if tss is None or tss.tss_status != TssStatus.APPROVED:
            reasons.append("Approved Technical Site Survey (TSS) is required for RTB_NTP_4B.")

        contracts = (
            await db.execute(
                select(ContractLease).where(ContractLease.candidate_id == candidate.id)
            )
        ).scalars().all()
        signed_lease = next(
            (
                c
                for c in contracts
                if c.status in (ContractStatus.SIGNED_CONDITIONAL, ContractStatus.ACTIVE)
                and c.ardhisasa_title_verified
            ),
            None,
        )
        if signed_lease is None:
            reasons.append("Signed lease with Ardhisasa verification is required for RTB_NTP_4B.")

        mandatory_permits = (
            await db.execute(
                select(PermitUtilityTask).where(
                    PermitUtilityTask.candidate_id == candidate.id,
                    PermitUtilityTask.is_mandatory_for_ntp.is_(True),
                )
            )
        ).scalars().all()
        if not mandatory_permits:
            reasons.append(
                "At least one mandatory regulatory/utility permit task must be tracked and APPROVED "
                "before issuing RTB/NTP."
            )
        else:
            incomplete = [
                f"{p.category.value} ({p.status.value})"
                for p in mandatory_permits
                if p.status != PermitStatus.APPROVED
            ]
            if incomplete:
                reasons.append(
                    f"All mandatory permits must be APPROVED before RTB_NTP_4B; "
                    f"incomplete: {', '.join(incomplete)}."
                )

    # Gate: RTB_NTP_4B -> GRADUATED_TO_INVENTORY
    elif target_stage == CandidateStage.GRADUATED_TO_INVENTORY:
        snapshot = await db.scalar(
            select(InventoryHandoffSnapshot).where(
                InventoryHandoffSnapshot.candidate_id == candidate.id
            )
        )
        effective_inv_id = (
            inventory_site_id
            or candidate.inventory_site_id
            or (snapshot.inventory_site_id if snapshot else None)
        )
        if not effective_inv_id:
            reasons.append(
                "An inventory_site_id (or InventoryHandoffSnapshot) is required to graduate "
                "a candidate to GRADUATED_TO_INVENTORY."
            )

    return GateEvaluation(allowed=len(reasons) == 0, reasons=reasons)
