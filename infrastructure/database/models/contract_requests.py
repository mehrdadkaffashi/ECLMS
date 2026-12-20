"""SQLAlchemy ORM model for self-service contract intake requests."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import Date, DateTime, ForeignKey, Index, Numeric, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from infrastructure.database.session import Base


class ContractRequestModel(Base):
  __tablename__ = 'contract_requests'

  id: Mapped[str] = mapped_column(String(32), primary_key=True)
  organization_id: Mapped[str] = mapped_column(String(32), ForeignKey('organizations.id'), index=True, nullable=False)
  request_number: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
  title: Mapped[str] = mapped_column(String(300), nullable=False)
  counterparty: Mapped[str] = mapped_column(String(200), nullable=False)
  department: Mapped[str | None] = mapped_column(String(120), nullable=True)
  contract_type: Mapped[str] = mapped_column(String(80), nullable=False, default='GENERAL')
  estimated_value: Mapped[Decimal | None] = mapped_column(Numeric(18, 2), nullable=True)
  currency: Mapped[str] = mapped_column(String(8), nullable=False, default='IRR')
  desired_effective_date: Mapped[date | None] = mapped_column(Date, nullable=True)
  desired_expiry_date: Mapped[date | None] = mapped_column(Date, nullable=True)
  urgency: Mapped[str] = mapped_column(String(16), nullable=False, default='NORMAL')
  justification: Mapped[str | None] = mapped_column(Text, nullable=True)
  status: Mapped[str] = mapped_column(String(24), nullable=False, default='SUBMITTED', index=True)
  requester_id: Mapped[str] = mapped_column(String(32), index=True, nullable=False)
  assigned_manager_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
  linked_contract_id: Mapped[str | None] = mapped_column(String(32), ForeignKey('contracts.id'), nullable=True)
  triage_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
  attachment_name: Mapped[str | None] = mapped_column(String(300), nullable=True)
  attachment_path: Mapped[str | None] = mapped_column(String(500), nullable=True)
  attachment_content_type: Mapped[str | None] = mapped_column(String(120), nullable=True)
  created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
  updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

  __table_args__ = (
    UniqueConstraint('organization_id', 'request_number', name='uq_contract_requests_org_number'),
    Index('ix_contract_requests_org_status', 'organization_id', 'status'),
    Index('ix_contract_requests_org_created_at', 'organization_id', 'created_at'),
  )
