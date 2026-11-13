from __future__ import annotations

from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from infrastructure.database.session import Base


class ContractReviewFeedbackModel(Base):
  __tablename__ = 'contract_review_feedback'

  id: Mapped[str] = mapped_column(String(32), primary_key=True)
  contract_id: Mapped[str] = mapped_column(String(32), ForeignKey('contracts.id'), index=True, nullable=False)
  organization_id: Mapped[str] = mapped_column(String(32), index=True, nullable=False)
  version_id: Mapped[str] = mapped_column(String(32), ForeignKey('contract_versions.id'), index=True, nullable=False)
  reviewer_id: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
  reviewer_role: Mapped[str] = mapped_column(String(32), nullable=False)
  kind: Mapped[str] = mapped_column(String(24), nullable=False)
  body: Mapped[str] = mapped_column(Text, nullable=False)
  proposed_text: Mapped[str | None] = mapped_column(Text, nullable=True)
  assignment_id: Mapped[str | None] = mapped_column(String(32), ForeignKey('contract_review_assignments.id'), nullable=True, index=True)
  status: Mapped[str] = mapped_column(String(24), nullable=False, default='OPEN', index=True)
  created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class ContractReviewAssignmentModel(Base):
  __tablename__ = 'contract_review_assignments'

  id: Mapped[str] = mapped_column(String(32), primary_key=True)
  contract_id: Mapped[str] = mapped_column(String(32), ForeignKey('contracts.id'), index=True, nullable=False)
  version_id: Mapped[str] = mapped_column(String(32), ForeignKey('contract_versions.id'), index=True, nullable=False)
  reviewer_role: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
  assignee_id: Mapped[str | None] = mapped_column(String(32), nullable=True, index=True)
  status: Mapped[str] = mapped_column(String(24), nullable=False, default='OPEN', index=True)
  sla_hours: Mapped[int] = mapped_column(Integer, nullable=False, default=48)
  due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
  submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
  organization_id: Mapped[str] = mapped_column(String(32), index=True, nullable=False)
  created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
