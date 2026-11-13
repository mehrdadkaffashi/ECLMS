"""Item-level contract access grants."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Index, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from infrastructure.database.session import Base


class ContractAccessGrantModel(Base):
  __tablename__ = 'contract_access_grants'

  id: Mapped[str] = mapped_column(String(32), primary_key=True)
  contract_id: Mapped[str] = mapped_column(String(32), ForeignKey('contracts.id'), nullable=False)
  organization_id: Mapped[str] = mapped_column(String(32), index=True, nullable=False)
  user_id: Mapped[str] = mapped_column(String(32), ForeignKey('users.id'), nullable=False)
  access_level: Mapped[str] = mapped_column(String(20), nullable=False, default='VIEW')
  granted_by: Mapped[str] = mapped_column(String(32), nullable=False)
  reason: Mapped[str | None] = mapped_column(Text, nullable=True)
  expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
  revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
  created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

  __table_args__ = (
    UniqueConstraint('contract_id', 'user_id', 'access_level', name='uq_contract_access_grant_permission'),
    Index('ix_contract_access_grants_user_active', 'organization_id', 'user_id', 'revoked_at'),
  )
