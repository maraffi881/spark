from __future__ import annotations

from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import ALL_AUTHENTICATED, require_roles
from app.db import get_db
from app.models.enums import RubricCategoryCode
from app.models.site_planner import RubricCriterion, User
from app.schemas.domain import RubricCriterionOut, RubricVersionOut
from app.services.scoring import get_active_rubric

router = APIRouter(prefix="/api/v1/rubrics", tags=["rubrics"])

_CATEGORY_ORDER = {
    RubricCategoryCode.DEMAND_ACCESS: 1,
    RubricCategoryCode.SOLAR_FOOTPRINT: 2,
    RubricCategoryCode.GRID_UTILITY: 3,
    RubricCategoryCode.COMMERCIAL_LEGAL: 4,
    RubricCategoryCode.ECOSYSTEM_PARTNER: 5,
}


@router.get("/active", response_model=RubricVersionOut)
async def get_active_rubric_endpoint(
    _user: User = Depends(require_roles(*ALL_AUTHENTICATED)),
    db: AsyncSession = Depends(get_db),
) -> RubricVersionOut:
    rubric = await get_active_rubric(db)
    if rubric is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No active rubric version found",
        )

    criteria = (
        await db.execute(
            select(RubricCriterion).where(RubricCriterion.rubric_version_id == rubric.id)
        )
    ).scalars().all()
    criteria.sort(
        key=lambda c: (
            _CATEGORY_ORDER.get(c.category_code, 99),
            -c.weight_points,
            c.criterion_code,
        )
    )
    total_weight = sum((c.weight_points for c in criteria), Decimal("0.00"))

    return RubricVersionOut(
        id=rubric.id,
        version_label=rubric.version_label,
        is_active=rubric.is_active,
        green_threshold=rubric.green_threshold,
        amber_threshold=rubric.amber_threshold,
        total_weight=total_weight,
        created_at=rubric.created_at,
        criteria=[RubricCriterionOut.model_validate(c) for c in criteria],
    )
