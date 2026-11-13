"""Document application service (Phase 1 document attachment).

Coordinates attachment uploads: validates the target contract exists,
stores the blob via the storage provider, records content hashes, and
publishes domain events.
"""

from __future__ import annotations

import hashlib
import logging
from pathlib import PurePath
from typing import TYPE_CHECKING

from backend.core.events import Event
from backend.core.exceptions import NotFoundError
from backend.core.utils import new_id
from backend.modules.contracts.application.contract_service import ContractService
from infrastructure.database.repositories import SqlDocumentRepository

logger = logging.getLogger(__name__)

if TYPE_CHECKING:
  from backend.core.events import EventBus
  from infrastructure.storage.provider import StorageProvider


class DocumentService:
  def __init__(
    self,
    repository: SqlDocumentRepository,
    storage: StorageProvider,
    contracts: ContractService,
    event_bus: EventBus,
  ) -> None:
    self._repository = repository
    self._storage = storage
    self._contracts = contracts
    self._event_bus = event_bus

  async def upload(
    self,
    *,
    contract_id: str,
    file_name: str,
    content: bytes,
    organization_id: str,
    created_by: str,
    doc_type: str = 'attachment',
  ) -> dict:
    # Validate the contract exists and belongs to the caller's org.
    await self._contracts.get_contract(contract_id, organization_id=organization_id)

    # Treat the client-provided name as metadata only; never allow it to add
    # path components to a storage key.
    safe_file_name = PurePath(str(file_name).replace('\\', '/')).name
    safe_file_name = safe_file_name.replace('\x00', '').strip()[:255] or 'unnamed'
    storage_key = f'contracts/{contract_id}/{new_id()}-{safe_file_name}'
    content_hash = hashlib.sha256(content).hexdigest()
    await self._storage.put(storage_key, content)

    try:
      document = await self._repository.create_document(
        contract_id=contract_id,
        doc_type=doc_type,
        title=safe_file_name,
        created_by=created_by,
      )
      await self._repository.add_version(
        document.id,
        storage_path=storage_key,
        content_hash=content_hash,
        file_name=safe_file_name,
      )
    except Exception:
      # Storage and the database cannot share a transaction.  Remove the
      # object when persistence fails so retries do not accumulate orphaned
      # documents.  Preserve the original database exception if cleanup also
      # fails; the orphan is observable and can be reconciled separately.
      try:
        await self._storage.delete(storage_key)
      except Exception:
        logger.exception('Failed to clean up orphaned document object %s', storage_key)
      raise
    await self._event_bus.publish(
      Event(
        event_type='document.uploaded',
        source_module='documents',
        payload={
          'document_id': document.id,
          'contract_id': contract_id,
          'file_name': safe_file_name,
          'content_hash': content_hash,
        },
        metadata={'entity_type': 'document', 'entity_id': document.id, 'actor_id': created_by, 'organization_id': organization_id},
      )
    )
    return {'id': document.id, 'contract_id': contract_id, 'file_name': safe_file_name, 'content_hash': content_hash}

  async def list_for_contract(self, contract_id: str, *, organization_id: str) -> list[dict]:
    await self._contracts.get_contract(contract_id, organization_id=organization_id)
    documents = await self._repository.list_by_contract(contract_id)
    return [
      {
        'id': d.id,
        'contract_id': d.contract_id,
        'doc_type': d.doc_type,
        'title': d.title,
        'created_at': d.created_at,
        'version_count': len(d.versions),
      }
      for d in documents
    ]

  async def get_content(self, document_id: str, *, organization_id: str) -> tuple[bytes, str]:
    """Return the latest version's bytes and original filename for download.

    Verifies the owning contract belongs to the caller's organization so
    documents remain org-scoped (ADR-007).
    """
    document = await self._repository.get_by_id(document_id)
    if document is None:
      raise NotFoundError(f'Document not found: {document_id}')
    await self._contracts.get_contract(document.contract_id, organization_id=organization_id)

    versions = sorted(document.versions, key=lambda v: v.version_number)
    if not versions:
      raise NotFoundError(f'Document has no versions: {document_id}')
    latest = versions[-1]
    content = await self._storage.get(latest.storage_path)
    return content, latest.file_name
