"""SQLAlchemy ORM models for the contracts module.

Implements the contract data model from DATA-019:
- Contract (with CurrentVersionId)
- ContractVersion (immutable, one active version per contract)
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from infrastructure.database.session import Base


class ContractModel(Base):
  __tablename__ = 'contracts'

  id: Mapped[str] = mapped_column(String(32), primary_key=True)
  title: Mapped[str] = mapped_column(String(300), nullable=False)
  reference_number: Mapped[str] = mapped_column(String(64), nullable=False)
  counterparty: Mapped[str] = mapped_column(String(200), nullable=False)
  tags_json: Mapped[str | None] = mapped_column(Text, nullable=True)
  state: Mapped[str] = mapped_column(String(30), nullable=False, default='DRAFT', index=True)
  organization_id: Mapped[str] = mapped_column(String(32), index=True, nullable=False)
  owner_id: Mapped[str] = mapped_column(String(32), index=True, nullable=False)
  current_version_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
  template_key: Mapped[str | None] = mapped_column(String(64), nullable=True)
  template_fields_json: Mapped[str | None] = mapped_column(Text, nullable=True)
  effective_date: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
  expiry_date: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
  created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
  updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

  versions: Mapped[list[ContractVersionModel]] = relationship(
    back_populates='contract', lazy='selectin'
  )

  __table_args__ = (Index('ix_contracts_org_created_at', 'organization_id', 'created_at'),)


class ContractVersionModel(Base):
  __tablename__ = 'contract_versions'

  id: Mapped[str] = mapped_column(String(32), primary_key=True)
  contract_id: Mapped[str] = mapped_column(String(32), ForeignKey('contracts.id'), index=True, nullable=False)
  version_number: Mapped[int] = mapped_column(Integer, nullable=False)
  title: Mapped[str] = mapped_column(String(300), nullable=False)
  counterparty: Mapped[str] = mapped_column(String(200), nullable=False)
  content: Mapped[str | None] = mapped_column(Text, nullable=True)
  structure_json: Mapped[str | None] = mapped_column(Text, nullable=True)
  is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
  created_by: Mapped[str] = mapped_column(String(32), nullable=False)
  created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
  # AI-review provenance: which provider/finding/user produced this version.
  # Null on hand-authored versions; populated when a version is created by
  # applying AI suggestions. Never stores provider credentials.
  ai_metadata_json: Mapped[str | None] = mapped_column(Text, nullable=True)

  contract: Mapped[ContractModel] = relationship(back_populates='versions')


class ContractTemplateModel(Base):
  __tablename__ = 'contract_templates'

  id: Mapped[str] = mapped_column(String(32), primary_key=True)
  organization_id: Mapped[str] = mapped_column(String(32), ForeignKey('organizations.id'), index=True, nullable=False)
  name: Mapped[str] = mapped_column(String(200), nullable=False)
  contract_type: Mapped[str] = mapped_column(String(80), nullable=False, default='GENERAL')
  description: Mapped[str | None] = mapped_column(Text, nullable=True)
  storage_path: Mapped[str] = mapped_column(String(500), nullable=False)
  file_name: Mapped[str] = mapped_column(String(300), nullable=False)
  is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
  created_by: Mapped[str] = mapped_column(String(32), nullable=False)
  created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class ContractDraftModel(Base):
  __tablename__ = 'contract_drafts'

  id: Mapped[str] = mapped_column(String(32), primary_key=True)
  organization_id: Mapped[str] = mapped_column(String(32), index=True, nullable=False)
  owner_id: Mapped[str] = mapped_column(String(32), index=True, nullable=False)
  template_key: Mapped[str] = mapped_column(String(64), nullable=False)
  payload_json: Mapped[str] = mapped_column(Text, nullable=False)
  version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
  created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
  updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
