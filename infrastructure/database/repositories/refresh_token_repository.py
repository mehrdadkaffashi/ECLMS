"""SQLAlchemy-backed refresh token repository (roadmap item 9.1)."""

from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy import select, update

from infrastructure.database.models.identity import RefreshTokenModel
from infrastructure.database.session import unit_of_work


class SqlRefreshTokenRepository:
  async def save(self, token_hash: str, *, user_id: str, organization_id: str, expires_at: datetime) -> None:
    async with unit_of_work() as session:
      session.add(
        RefreshTokenModel(
          id=token_hash,
          user_id=user_id,
          organization_id=organization_id,
          expires_at=expires_at,
          created_at=datetime.now(UTC),
          revoked_at=None,
          replaced_by=None,
        )
      )
      await session.flush()

  async def get(self, token_hash: str) -> RefreshTokenModel | None:
    async with unit_of_work() as session:
      return await session.get(RefreshTokenModel, token_hash)

  async def consume(self, token_hash: str, *, now: datetime) -> RefreshTokenModel | None:
    """Atomically revoke a live token and return it for one-time rotation."""
    async with unit_of_work() as session:
      result = await session.execute(
        update(RefreshTokenModel)
        .where(
          RefreshTokenModel.id == token_hash,
          RefreshTokenModel.revoked_at.is_(None),
          RefreshTokenModel.expires_at > now,
        )
        .values(revoked_at=now)
      )
      if result.rowcount != 1:
        return None
      return (await session.execute(
        select(RefreshTokenModel).where(RefreshTokenModel.id == token_hash)
      )).scalar_one()

  async def revoke(self, token_hash: str, *, replaced_by: str | None = None) -> None:
    async with unit_of_work() as session:
      now = datetime.now(UTC)
      await session.execute(
        update(RefreshTokenModel)
        .where(RefreshTokenModel.id == token_hash)
        .values(revoked_at=now, replaced_by=replaced_by)
      )

  async def revoke_all_for_user(self, user_id: str) -> int:
    """Revoke every live token for a user (e.g. logout-all, password change)."""
    async with unit_of_work() as session:
      now = datetime.now(UTC)
      result = await session.execute(
        update(RefreshTokenModel)
        .where(
          RefreshTokenModel.user_id == user_id,
          RefreshTokenModel.revoked_at.is_(None),
        )
        .values(revoked_at=now)
      )
      return result.rowcount or 0
