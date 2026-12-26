"""Add alerts table and alert enums for Pipeline Chaser.

Revision ID: 0002_add_alerts_table
Revises: 0001_initial_site_planner
Create Date: 2026-12-26
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0002_add_alerts_table"
down_revision: str | None = "0001_initial_site_planner"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "site_planner"


def _enum(name: str, values: list[str]) -> postgresql.ENUM:
    return postgresql.ENUM(*values, name=name, schema=SCHEMA, create_type=False)


ENUM_DEFS: list[tuple[str, list[str]]] = [
    ("alert_severity", ["INFO", "WARNING", "CRITICAL"]),
    (
        "alert_type",
        [
            "CANDIDATE_STALLED",
            "MISSING_TITLE_OR_KYC_4A",
            "PERMIT_OR_QUOTE_EXPIRING",
            "RING_SCOUTING_LOW_CANDIDATES",
        ],
    ),
    ("alert_status", ["OPEN", "ACKNOWLEDGED", "RESOLVED"]),
]


def upgrade() -> None:
    bind = op.get_bind()
    for name, values in ENUM_DEFS:
        enum_type = postgresql.ENUM(*values, name=name, schema=SCHEMA)
        enum_type.create(bind, checkfirst=True)

    op.create_table(
        "alerts",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("dedup_key", sa.Text(), nullable=False),
        sa.Column(
            "alert_type",
            _enum(
                "alert_type",
                [
                    "CANDIDATE_STALLED",
                    "MISSING_TITLE_OR_KYC_4A",
                    "PERMIT_OR_QUOTE_EXPIRING",
                    "RING_SCOUTING_LOW_CANDIDATES",
                ],
            ),
            nullable=False,
        ),
        sa.Column(
            "severity",
            _enum("alert_severity", ["INFO", "WARNING", "CRITICAL"]),
            nullable=False,
            server_default="WARNING",
        ),
        sa.Column(
            "status",
            _enum("alert_status", ["OPEN", "ACKNOWLEDGED", "RESOLVED"]),
            nullable=False,
            server_default="OPEN",
        ),
        sa.Column("entity_type", sa.Text(), nullable=False),
        sa.Column("entity_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("metadata_json", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("due_date", sa.Date(), nullable=True),
        sa.Column(
            "detected_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "last_seen_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "acknowledged_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey(f"{SCHEMA}.users.id"),
            nullable=True,
        ),
        sa.Column("acknowledged_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("email_sent_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("dedup_key", name="uq_alerts_dedup_key"),
        schema=SCHEMA,
    )
    op.create_index(
        "ix_alerts_status_severity",
        "alerts",
        ["status", "severity"],
        schema=SCHEMA,
    )
    op.create_index(
        "ix_alerts_entity",
        "alerts",
        ["entity_type", "entity_id"],
        schema=SCHEMA,
    )


def downgrade() -> None:
    op.drop_index("ix_alerts_entity", table_name="alerts", schema=SCHEMA)
    op.drop_index("ix_alerts_status_severity", table_name="alerts", schema=SCHEMA)
    op.drop_table("alerts", schema=SCHEMA)

    bind = op.get_bind()
    for name, _ in reversed(ENUM_DEFS):
        sa.Enum(name=name, schema=SCHEMA).drop(bind, checkfirst=True)
