"""SQL repository for organization-scoped Clause Library."""

from __future__ import annotations

from sqlalchemy import select

from backend.core.utils import new_id, utc_now
from infrastructure.database.models.clauses import ClauseModel
from infrastructure.database.session import unit_of_work


class SqlClauseRepository:
  async def list(self, organization_id: str) -> list[dict]:
    async with unit_of_work() as session:
      rows = (
        await session.execute(
          select(ClauseModel)
          .where(ClauseModel.organization_id == organization_id)
          .order_by(ClauseModel.is_mandatory.desc(), ClauseModel.category.asc(), ClauseModel.title.asc())
        )
      ).scalars().all()
      return [self._serialize(row) for row in rows]

  async def create(
    self,
    *,
    organization_id: str,
    title: str,
    category: str,
    body: str,
    is_mandatory: bool,
    is_locked: bool,
    created_by: str,
  ) -> dict:
    now = utc_now()
    item = ClauseModel(
      id=new_id(),
      organization_id=organization_id,
      title=title,
      category=category,
      body=body,
      is_mandatory=is_mandatory,
      is_locked=is_locked,
      created_by=created_by,
      created_at=now,
      updated_at=now,
    )
    async with unit_of_work() as session:
      session.add(item)
      await session.flush()
      await session.refresh(item)
    return self._serialize(item)

  async def delete(self, clause_id: str, organization_id: str) -> bool:
    async with unit_of_work() as session:
      item = await session.get(ClauseModel, clause_id)
      if item is None or item.organization_id != organization_id:
        return False
      await session.delete(item)
      await session.flush()
      return True

  @staticmethod
  def _serialize(row: ClauseModel) -> dict:
    return {
      'id': row.id,
      'organization_id': row.organization_id,
      'title': row.title,
      'category': row.category,
      'body': row.body,
      'is_mandatory': row.is_mandatory,
      'is_locked': row.is_locked,
      'created_by': row.created_by,
      'created_at': row.created_at.isoformat() if row.created_at else None,
      'updated_at': row.updated_at.isoformat() if row.updated_at else None,
    }
