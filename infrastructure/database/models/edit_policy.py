"""Role ceilings and contract-specific edit scopes."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Index, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from infrastructure.database.session import Base


class RoleEditPolicyModel(Base):
  __tablename__ = 'role_edit_policies'

  id: Mapped[str] = mapped_column(String(32), primary_key=True)
  role_id: Mapped[str] = mapped_column(String(32), ForeignKey('roles.id'), nullable=False)
  organization_id: Mapped[str] = mapped_column(String(32), index=True, nullable=False)
  policy_json: Mapped[str] = mapped_column(Text, nullable=False)
  updated_by: Mapped[str] = mapped_column(String(32), nullable=False)
  updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
  __table_args__ = (UniqueConstraint('organization_id', 'role_id', name='uq_role_edit_policy_org_role'),)


class ContractEditScopeModel(Base):
  __tablename__ = 'contract_edit_scopes'

  id: Mapped[str] = mapped_column(String(32), primary_key=True)
  contract_id: Mapped[str] = mapped_column(String(32), ForeignKey('contracts.id'), nullable=False)
  organization_id: Mapped[str] = mapped_column(String(32), index=True, nullable=False)
  subject_type: Mapped[str] = mapped_column(String(10), nullable=False)  # ROLE or USER
  subject_id: Mapped[str] = mapped_column(String(32), nullable=False)
  scope_json: Mapped[str] = mapped_column(Text, nullable=False)
  granted_by: Mapped[str] = mapped_column(String(32), nullable=False)
  created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
  __table_args__ = (
    UniqueConstraint('contract_id', 'subject_type', 'subject_id', name='uq_contract_edit_scope_subject'),
    Index('ix_contract_edit_scopes_contract', 'organization_id', 'contract_id'),
  )
