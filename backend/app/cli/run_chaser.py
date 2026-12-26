"""CLI / cron runner for VoltBay Site Planner Pipeline Chaser.

Usage:
    python -m app.cli.run_chaser
    python -m app.cli.run_chaser --send-email
    python -m app.cli.run_chaser --dry-run --json

Example daily cron (07:30 EAT / 04:30 UTC):
    30 4 * * * cd /app/backend && .venv/bin/python -m app.cli.run_chaser --send-email >> /var/log/voltbay-chaser.log 2>&1
"""

from __future__ import annotations

import argparse
import asyncio
import json

from app.db import async_session_factory, engine
from app.services.chaser import run_pipeline_chaser


async def _main_async(args: argparse.Namespace) -> int:
    try:
        async with async_session_factory() as session:
            result = await run_pipeline_chaser(
                session,
                actor_user_id=None,
                send_email=args.send_email,
                dry_run=args.dry_run,
                stalled_days=args.stalled_days,
                permit_expiry_days=args.permit_expiry_days,
                ring_scouting_days=args.ring_scouting_days,
                min_viable_candidates=args.min_viable_candidates,
            )
    finally:
        await engine.dispose()

    if args.json:
        print(result.model_dump_json(indent=2))
    else:
        print(
            f"[VoltBay Pipeline Chaser] ran_at={result.ran_at.isoformat()} "
            f"dry_run={result.dry_run} detected={result.total_detected} "
            f"created={result.created_count} updated={result.updated_count} "
            f"resolved={result.resolved_count} email={result.email_status}"
        )
        if result.email_detail:
            print(f"  email_detail: {result.email_detail}")
        if result.by_type:
            print(f"  by_type: {json.dumps(result.by_type)}")
        for alert in result.alerts:
            print(f"  - [{alert.severity.value}] {alert.title}: {alert.message}")

    return 0


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Run VoltBay Site Planner Pipeline Chaser and optional SMTP email digest."
    )
    parser.add_argument("--send-email", action="store_true", help="Send SMTP digest if configured")
    parser.add_argument("--dry-run", action="store_true", help="Scan without persisting alerts")
    parser.add_argument("--json", action="store_true", help="Output full JSON report")
    parser.add_argument("--stalled-days", type=int, default=None)
    parser.add_argument("--permit-expiry-days", type=int, default=None)
    parser.add_argument("--ring-scouting-days", type=int, default=None)
    parser.add_argument("--min-viable-candidates", type=int, default=None)
    args = parser.parse_args()
    raise SystemExit(asyncio.run(_main_async(args)))


if __name__ == "__main__":
    main()
