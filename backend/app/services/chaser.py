from __future__ import annotations

import asyncio
import logging
import smtplib
import uuid
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from email.message import EmailMessage
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, get_settings
from app.models.enums import (
    AlertSeverity,
    AlertStatus,
    AlertType,
    AuditActorType,
    CandidateStage,
    ContractStatus,
    DecisionTier,
    KnockoutStatus,
    KycStatus,
    PermitCategory,
    PermitStatus,
    SearchRingStatus,
)
from app.models.site_planner import (
    ActivityAuditLog,
    Alert,
    ContractLease,
    Organization,
    PermitUtilityTask,
    SearchRing,
    SiteCandidate,
)
from app.schemas.phase6 import AlertResponse, RunChaserResponse
from app.services.audit import record_audit_log

logger = logging.getLogger(__name__)

TERMINAL_OR_PASSIVE_CANDIDATE_STAGES = {
    CandidateStage.GRADUATED_TO_INVENTORY,
    CandidateStage.REJECTED_GRAVEYARD,
    CandidateStage.RESERVE_BACKUP,
}

STAGE_CHANGE_AUDIT_ACTIONS = (
    "STAGE_TRANSITION",
    "CANDIDATE_CREATED",
    "CANDIDATE_REOPENED",
    "NTP_GRADUATED",
)

STAGE_4A_DUE_DILIGENCE_STAGES = {
    CandidateStage.SITE_LOCKED_4A,
    CandidateStage.RTB_NTP_4B,
}


@dataclass(frozen=True)
class DetectedAlert:
    dedup_key: str
    alert_type: AlertType
    severity: AlertSeverity
    entity_type: str
    entity_id: uuid.UUID
    title: str
    message: str
    metadata_json: dict[str, Any]
    due_date: date | None = None


def _ensure_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


async def detect_pipeline_alerts(
    db: AsyncSession,
    *,
    now: datetime | None = None,
    stalled_days: int = 14,
    permit_expiry_days: int = 14,
    ring_scouting_days: int = 21,
    min_viable_candidates: int = 2,
) -> list[DetectedAlert]:
    """Run all 4 deterministic Pipeline Chaser checks against PostgreSQL."""
    ref_now = _ensure_utc(now) or datetime.now(UTC)
    today = ref_now.date()
    detected: list[DetectedAlert] = []

    # ------------------------------------------------------------------
    # Load active candidates
    # ------------------------------------------------------------------
    candidates = (await db.execute(select(SiteCandidate))).scalars().all()
    cand_by_id = {c.id: c for c in candidates}
    active_candidates = [
        c for c in candidates if c.stage not in TERMINAL_OR_PASSIVE_CANDIDATE_STAGES
    ]

    # ------------------------------------------------------------------
    # Rule 1: Candidates stalled in the same stage > stalled_days
    # ------------------------------------------------------------------
    if active_candidates:
        active_ids = [c.id for c in active_candidates]
        last_stage_rows = (
            await db.execute(
                select(
                    ActivityAuditLog.entity_id,
                    func.max(ActivityAuditLog.created_at),
                )
                .where(
                    ActivityAuditLog.entity_type == "site_candidate",
                    ActivityAuditLog.entity_id.in_(active_ids),
                    ActivityAuditLog.action.in_(STAGE_CHANGE_AUDIT_ACTIONS),
                )
                .group_by(ActivityAuditLog.entity_id)
            )
        ).all()
        last_stage_by_cand = {eid: _ensure_utc(ts) for eid, ts in last_stage_rows}

        for cand in active_candidates:
            entered_at = (
                last_stage_by_cand.get(cand.id)
                or _ensure_utc(cand.updated_at)
                or _ensure_utc(cand.created_at)
            )
            if entered_at is None:
                continue
            age_days = (ref_now - entered_at).days
            if age_days > stalled_days:
                severity = (
                    AlertSeverity.CRITICAL
                    if age_days >= stalled_days * 2
                    else AlertSeverity.WARNING
                )
                detected.append(
                    DetectedAlert(
                        dedup_key=f"candidate_stalled:{cand.id}:{cand.stage.value}",
                        alert_type=AlertType.CANDIDATE_STALLED,
                        severity=severity,
                        entity_type="site_candidate",
                        entity_id=cand.id,
                        title=f"Stalled {age_days}d: {cand.candidate_code}",
                        message=(
                            f"{cand.candidate_code} ({cand.name}) has been in "
                            f"{cand.stage.value} for {age_days} days (threshold: >{stalled_days}d)."
                        ),
                        metadata_json={
                            "candidate_code": cand.candidate_code,
                            "candidate_name": cand.name,
                            "stage": cand.stage.value,
                            "days_in_stage": age_days,
                            "threshold_days": stalled_days,
                            "stage_entered_at": entered_at.isoformat(),
                            "link_path": f"/candidates/{cand.id}",
                        },
                    )
                )

    # ------------------------------------------------------------------
    # Rule 2: Missing Ardhisasa title check or Landlord KYC in Stage 4A
    # ------------------------------------------------------------------
    stage_4a_candidates = [
        c for c in candidates if c.stage in STAGE_4A_DUE_DILIGENCE_STAGES
    ]
    if stage_4a_candidates:
        s4a_ids = [c.id for c in stage_4a_candidates]
        contract_rows = (
            await db.execute(
                select(ContractLease).where(
                    ContractLease.candidate_id.in_(s4a_ids),
                    ContractLease.status.notin_(
                        [ContractStatus.EXPIRED, ContractStatus.TERMINATED]
                    ),
                )
            )
        ).scalars().all()
        contracts_by_cand: dict[uuid.UUID, list[ContractLease]] = {cid: [] for cid in s4a_ids}
        for ct in contract_rows:
            contracts_by_cand[ct.candidate_id].append(ct)

        org_ids = {c.landlord_org_id for c in stage_4a_candidates if c.landlord_org_id} | {
            ct.landlord_org_id for ct in contract_rows if ct.landlord_org_id
        }
        orgs_by_id: dict[uuid.UUID, Organization] = {}
        if org_ids:
            org_rows = (
                await db.execute(select(Organization).where(Organization.id.in_(org_ids)))
            ).scalars().all()
            orgs_by_id = {o.id: o for o in org_rows}

        for cand in stage_4a_candidates:
            cand_contracts = contracts_by_cand.get(cand.id, [])
            ardhisasa_verified = any(ct.ardhisasa_title_verified for ct in cand_contracts)
            linked_org_ids = [
                oid
                for oid in [cand.landlord_org_id] + [ct.landlord_org_id for ct in cand_contracts]
                if oid is not None
            ]
            kyc_verified = any(
                (org := orgs_by_id.get(oid)) is not None
                and org.kyc_status == KycStatus.VERIFIED
                for oid in linked_org_ids
            )
            missing_items: list[str] = []
            if not ardhisasa_verified:
                missing_items.append("Ardhisasa title verification")
            if not kyc_verified:
                missing_items.append("Landlord KYC verification")

            if missing_items:
                detected.append(
                    DetectedAlert(
                        dedup_key=f"missing_title_kyc_4a:{cand.id}",
                        alert_type=AlertType.MISSING_TITLE_OR_KYC_4A,
                        severity=AlertSeverity.CRITICAL,
                        entity_type="site_candidate",
                        entity_id=cand.id,
                        title=f"Stage 4A DD Gap: {cand.candidate_code}",
                        message=(
                            f"{cand.candidate_code} ({cand.name}) is in {cand.stage.value} "
                            f"without {' and '.join(missing_items)}."
                        ),
                        metadata_json={
                            "candidate_code": cand.candidate_code,
                            "candidate_name": cand.name,
                            "stage": cand.stage.value,
                            "ardhisasa_title_verified": ardhisasa_verified,
                            "landlord_kyc_verified": kyc_verified,
                            "missing_items": missing_items,
                            "link_path": f"/candidates/{cand.id}",
                        },
                    )
                )

    # ------------------------------------------------------------------
    # Rule 3: KPLC quotes or permits expiring within permit_expiry_days
    # ------------------------------------------------------------------
    expiry_cutoff = today + timedelta(days=permit_expiry_days)
    permits = (
        await db.execute(
            select(PermitUtilityTask).where(
                PermitUtilityTask.due_or_expiry_date.is_not(None),
                PermitUtilityTask.due_or_expiry_date <= expiry_cutoff,
                PermitUtilityTask.status.notin_([PermitStatus.APPROVED, PermitStatus.REJECTED]),
            )
        )
    ).scalars().all()

    for task in permits:
        cand = cand_by_id.get(task.candidate_id)
        if cand is None or cand.stage in {
            CandidateStage.REJECTED_GRAVEYARD,
            CandidateStage.GRADUATED_TO_INVENTORY,
        }:
            continue
        assert task.due_or_expiry_date is not None
        days_remaining = (task.due_or_expiry_date - today).days
        is_kplc_quote = (
            task.category == PermitCategory.DSO_GRID_INTERCONNECTION
            and task.status == PermitStatus.QUOTED_AWAITING_PAYMENT
        )
        label = "KPLC Quote" if is_kplc_quote else task.authority_name
        if days_remaining < 0:
            severity = AlertSeverity.CRITICAL
            timing_text = f"expired {abs(days_remaining)}d ago ({task.due_or_expiry_date.isoformat()})"
        elif days_remaining <= 7:
            severity = AlertSeverity.CRITICAL
            timing_text = f"expires in {days_remaining}d ({task.due_or_expiry_date.isoformat()})"
        else:
            severity = AlertSeverity.WARNING
            timing_text = f"expires in {days_remaining}d ({task.due_or_expiry_date.isoformat()})"

        detected.append(
            DetectedAlert(
                dedup_key=f"permit_expiring:{task.id}",
                alert_type=AlertType.PERMIT_OR_QUOTE_EXPIRING,
                severity=severity,
                entity_type="permit_utility_task",
                entity_id=task.id,
                title=f"{label} {timing_text.split(' (')[0]}: {cand.candidate_code}",
                message=(
                    f"{cand.candidate_code} ({cand.name}) — {label} "
                    f"({task.category.value}, status {task.status.value}) {timing_text}."
                ),
                due_date=task.due_or_expiry_date,
                metadata_json={
                    "candidate_id": str(cand.id),
                    "candidate_code": cand.candidate_code,
                    "candidate_name": cand.name,
                    "permit_id": str(task.id),
                    "category": task.category.value,
                    "authority_name": task.authority_name,
                    "status": task.status.value,
                    "reference_number": task.reference_number,
                    "days_remaining": days_remaining,
                    "link_path": f"/candidates/{cand.id}",
                },
            )
        )

    # ------------------------------------------------------------------
    # Rule 4: Approved Search Rings in SCOUTING > ring_scouting_days
    #         with < min_viable_candidates viable candidates
    # ------------------------------------------------------------------
    scouting_rings = (
        await db.execute(
            select(SearchRing).where(SearchRing.status == SearchRingStatus.SCOUTING)
        )
    ).scalars().all()

    for ring in scouting_rings:
        started_at = _ensure_utc(ring.approved_at) or _ensure_utc(ring.created_at)
        if started_at is None:
            continue
        age_days = (ref_now - started_at).days
        if age_days <= ring_scouting_days:
            continue

        ring_candidates = [c for c in candidates if c.search_ring_id == ring.id]
        viable = [
            c
            for c in ring_candidates
            if c.stage not in TERMINAL_OR_PASSIVE_CANDIDATE_STAGES
            and c.knockout_status != KnockoutStatus.FAILED
            and c.decision_tier != DecisionTier.RED
        ]
        if len(viable) < min_viable_candidates:
            severity = AlertSeverity.CRITICAL if len(viable) == 0 else AlertSeverity.WARNING
            detected.append(
                DetectedAlert(
                    dedup_key=f"ring_scouting_low:{ring.id}",
                    alert_type=AlertType.RING_SCOUTING_LOW_CANDIDATES,
                    severity=severity,
                    entity_type="search_ring",
                    entity_id=ring.id,
                    title=f"Low Pipeline ({len(viable)} viable): {ring.ring_code}",
                    message=(
                        f"Search Ring {ring.ring_code} ({ring.name}) has been in SCOUTING for "
                        f"{age_days} days (>{ring_scouting_days}d) with only {len(viable)} viable "
                        f"candidate(s) (minimum target: {min_viable_candidates})."
                    ),
                    metadata_json={
                        "ring_code": ring.ring_code,
                        "ring_name": ring.name,
                        "city_county": ring.city_county,
                        "days_in_scouting": age_days,
                        "threshold_days": ring_scouting_days,
                        "viable_count": len(viable),
                        "total_candidates": len(ring_candidates),
                        "min_viable_candidates": min_viable_candidates,
                        "link_path": f"/rings/{ring.id}/compare",
                    },
                )
            )

    # Sort critical first, then due_date ascending, then title
    severity_rank = {
        AlertSeverity.CRITICAL: 0,
        AlertSeverity.WARNING: 1,
        AlertSeverity.INFO: 2,
    }
    detected.sort(
        key=lambda a: (
            severity_rank[a.severity],
            a.due_date.isoformat() if a.due_date else "9999-12-31",
            a.title,
        )
    )
    return detected


def render_email_digest(
    alerts: list[DetectedAlert] | list[Alert],
    *,
    ran_at: datetime,
) -> tuple[str, str]:
    crit_count = sum(1 for a in alerts if a.severity == AlertSeverity.CRITICAL)
    warn_count = sum(1 for a in alerts if a.severity == AlertSeverity.WARNING)
    subject = (
        f"[VoltBay Site Planner] Pipeline Digest — "
        f"{len(alerts)} active alert(s) ({crit_count} critical, {warn_count} warning)"
    )
    lines: list[str] = [
        f"VoltBay Site Planner — Pipeline Chaser Digest ({ran_at.strftime('%d %b %Y %H:%M UTC')})",
        f"Total active alerts: {len(alerts)} | Critical: {crit_count} | Warning: {warn_count}",
        "",
    ]
    for idx, alert in enumerate(alerts, start=1):
        due = f" [Due: {alert.due_date.isoformat()}]" if alert.due_date else ""
        lines.append(f"{idx}. [{alert.severity.value}] {alert.title}{due}")
        lines.append(f"   {alert.message}")
    lines.append("")
    lines.append("Open the VoltBay Site Planner Notification Center to acknowledge or resolve alerts.")
    return subject, "\n".join(lines)


def _send_smtp_sync(
    *,
    settings: Settings,
    subject: str,
    body_text: str,
    recipients: list[str],
) -> None:
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = settings.smtp_from_email
    msg["To"] = ", ".join(recipients)
    msg.set_content(body_text)

    with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as server:
        if settings.smtp_use_tls:
            server.starttls()
        if settings.smtp_username:
            server.login(settings.smtp_username, settings.smtp_password)
        server.send_message(msg)


async def send_email_digest_if_configured(
    *,
    subject: str,
    body_text: str,
    settings: Settings | None = None,
) -> tuple[str, str | None]:
    cfg = settings or get_settings()
    recipients = cfg.alert_digest_recipient_list
    if not (cfg.smtp_host or "").strip() or not recipients:
        return (
            "skipped_unconfigured",
            "SMTP_HOST or ALERT_DIGEST_RECIPIENTS not configured",
        )
    try:
        await asyncio.to_thread(
            _send_smtp_sync,
            settings=cfg,
            subject=subject,
            body_text=body_text,
            recipients=recipients,
        )
        return "sent", f"Sent digest to {len(recipients)} recipient(s)"
    except Exception as exc:  # noqa: BLE001
        logger.warning("Failed to send SMTP alert digest: %s", exc)
        return "failed", f"SMTP send failed: {type(exc).__name__}: {exc}"


async def run_pipeline_chaser(
    db: AsyncSession,
    *,
    actor_user_id: uuid.UUID | None = None,
    send_email: bool = False,
    dry_run: bool = False,
    stalled_days: int | None = None,
    permit_expiry_days: int | None = None,
    ring_scouting_days: int | None = None,
    min_viable_candidates: int | None = None,
    now: datetime | None = None,
    settings: Settings | None = None,
) -> RunChaserResponse:
    """Detect pipeline alerts, persist/dedup/auto-resolve them, and optionally email digest."""
    cfg = settings or get_settings()
    ref_now = _ensure_utc(now) or datetime.now(UTC)

    eff_stalled = stalled_days if stalled_days is not None else cfg.chaser_stalled_days
    eff_expiry = (
        permit_expiry_days if permit_expiry_days is not None else cfg.chaser_permit_expiry_days
    )
    eff_ring_days = (
        ring_scouting_days if ring_scouting_days is not None else cfg.chaser_ring_scouting_days
    )
    eff_min_viable = (
        min_viable_candidates
        if min_viable_candidates is not None
        else cfg.chaser_min_viable_candidates
    )

    detected = await detect_pipeline_alerts(
        db,
        now=ref_now,
        stalled_days=eff_stalled,
        permit_expiry_days=eff_expiry,
        ring_scouting_days=eff_ring_days,
        min_viable_candidates=eff_min_viable,
    )

    by_type: dict[str, int] = {}
    for d in detected:
        by_type[d.alert_type.value] = by_type.get(d.alert_type.value, 0) + 1

    created_count = 0
    updated_count = 0
    resolved_count = 0
    persisted_alerts: list[Alert] = []

    if not dry_run:
        existing_rows = (await db.execute(select(Alert))).scalars().all()
        existing_by_key = {row.dedup_key: row for row in existing_rows}
        seen_keys: set[str] = set()

        for d in detected:
            seen_keys.add(d.dedup_key)
            existing = existing_by_key.get(d.dedup_key)
            if existing is None:
                alert = Alert(
                    dedup_key=d.dedup_key,
                    alert_type=d.alert_type,
                    severity=d.severity,
                    status=AlertStatus.OPEN,
                    entity_type=d.entity_type,
                    entity_id=d.entity_id,
                    title=d.title,
                    message=d.message,
                    metadata_json=d.metadata_json,
                    due_date=d.due_date,
                    detected_at=ref_now,
                    last_seen_at=ref_now,
                )
                db.add(alert)
                persisted_alerts.append(alert)
                created_count += 1
            else:
                # Re-open if condition reappeared after resolution; preserve ACKNOWLEDGED
                if existing.status == AlertStatus.RESOLVED:
                    existing.status = AlertStatus.OPEN
                    existing.resolved_at = None
                    existing.acknowledged_by = None
                    existing.acknowledged_at = None
                    existing.detected_at = ref_now
                existing.severity = d.severity
                existing.title = d.title
                existing.message = d.message
                existing.metadata_json = d.metadata_json
                existing.due_date = d.due_date
                existing.last_seen_at = ref_now
                persisted_alerts.append(existing)
                updated_count += 1

        # Auto-resolve alerts whose condition cleared
        for row in existing_rows:
            if row.dedup_key not in seen_keys and row.status != AlertStatus.RESOLVED:
                row.status = AlertStatus.RESOLVED
                row.resolved_at = ref_now
                resolved_count += 1

        await db.flush()

        # Audit log entry for the chaser run
        await record_audit_log(
            db,
            entity_type="pipeline_chaser",
            entity_id=uuid.uuid5(uuid.NAMESPACE_DNS, "voltbay.site-planner.pipeline-chaser"),
            action="CHASER_RUN",
            actor_user_id=actor_user_id,
            actor_type=AuditActorType.HUMAN if actor_user_id else AuditActorType.SYSTEM,
            after={
                "total_detected": len(detected),
                "created_count": created_count,
                "updated_count": updated_count,
                "resolved_count": resolved_count,
                "by_type": by_type,
                "send_email": send_email,
            },
        )

    # Render digest text (useful for preview even without SMTP)
    digest_subject, digest_text = render_email_digest(
        persisted_alerts if not dry_run else detected,
        ran_at=ref_now,
    )

    email_status = "not_requested"
    email_detail: str | None = None
    if send_email:
        if dry_run:
            email_status = "skipped_dry_run"
            email_detail = "Dry run enabled; email not sent"
        elif not detected:
            email_status = "skipped_no_alerts"
            email_detail = "No active alerts detected; email skipped"
        else:
            email_status, email_detail = await send_email_digest_if_configured(
                subject=digest_subject,
                body_text=digest_text,
                settings=cfg,
            )
            if email_status == "sent":
                for alert in persisted_alerts:
                    alert.email_sent_at = ref_now

    if not dry_run:
        await db.commit()
        for alert in persisted_alerts:
            await db.refresh(alert)

    if dry_run:
        response_alerts = [
            AlertResponse(
                id=uuid.uuid5(uuid.NAMESPACE_URL, d.dedup_key),
                dedup_key=d.dedup_key,
                alert_type=d.alert_type,
                severity=d.severity,
                status=AlertStatus.OPEN,
                entity_type=d.entity_type,
                entity_id=d.entity_id,
                title=d.title,
                message=d.message,
                metadata_json=d.metadata_json,
                due_date=d.due_date,
                detected_at=ref_now,
                last_seen_at=ref_now,
            )
            for d in detected
        ]
    else:
        response_alerts = [AlertResponse.model_validate(a) for a in persisted_alerts]

    return RunChaserResponse(
        ran_at=ref_now,
        dry_run=dry_run,
        thresholds={
            "stalled_days": eff_stalled,
            "permit_expiry_days": eff_expiry,
            "ring_scouting_days": eff_ring_days,
            "min_viable_candidates": eff_min_viable,
        },
        total_detected=len(detected),
        created_count=created_count,
        updated_count=updated_count,
        resolved_count=resolved_count,
        by_type=by_type,
        email_status=email_status,
        email_detail=email_detail,
        digest_subject=digest_subject if detected else None,
        digest_text=digest_text if detected else None,
        alerts=response_alerts,
    )
