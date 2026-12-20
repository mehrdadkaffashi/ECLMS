"""SQLAlchemy ORM model for Legal/Admin-managed Clause Library."""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from infrastructure.database.session import Base


class ClauseModel(Base):
  __tablename__ = 'clauses'

  id: Mapped[str] = mapped_column(String(32), primary_key=True)
  organization_id: Mapped[str] = mapped_column(String(32), ForeignKey('organizations.id'), index=True, nullable=False)
  title: Mapped[str] = mapped_column(String(300), nullable=False)
  category: Mapped[str] = mapped_column(String(64), nullable=False, default='LEGAL')
  body: Mapped[str] = mapped_column(Text, nullable=False)
  is_mandatory: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
  is_locked: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
  created_by: Mapped[str] = mapped_column(String(32), nullable=False)
  created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
  updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

  __table_args__ = (Index('ix_clauses_org_category', 'organization_id', 'category'),)
