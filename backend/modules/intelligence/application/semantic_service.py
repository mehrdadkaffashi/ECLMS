"""Semantic Search Service (Phase 4 Intelligence).

Indexes contract version text into an in-memory vector store and ranks
matches by cosine similarity against a query.  The index is built
lazily per organization and refreshed in a single pass whenever version
fingerprints change.  When ``snapshot_dir`` (or ``ECLMS_SEMANTIC_SNAPSHOT_DIR``)
is configured, org-scoped vector snapshots are persisted to disk so cold
restarts hydrate directly when fingerprints match.
"""

from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import TYPE_CHECKING

from backend.core.utils import utc_now_iso
from backend.modules.intelligence.domain.semantic import IndexedDocument, InMemoryVectorIndex, embed

if TYPE_CHECKING:
  from backend.modules.contracts.application.contract_service import ContractService

_SAFE_ORG_RE = re.compile(r'[^A-Za-z0-9_.-]+')


class SemanticSearchService:
  def __init__(
    self,
    contracts: ContractService,
    index: InMemoryVectorIndex | None = None,
    *,
    snapshot_dir: str | Path | None = None,
  ) -> None:
    self._contracts = contracts
    self._index = index or InMemoryVectorIndex()
    self._fingerprints: dict[str, tuple] = {}
    self._indexed_at: str | None = None
    configured = snapshot_dir if snapshot_dir is not None else os.getenv('ECLMS_SEMANTIC_SNAPSHOT_DIR')
    self._snapshot_dir = Path(configured) if configured else None

  def _snapshot_path(self, organization_id: str) -> Path | None:
    if self._snapshot_dir is None:
      return None
    safe_org = _SAFE_ORG_RE.sub('_', organization_id) or 'default'
    return self._snapshot_dir / f'{safe_org}.json'

  def _try_load_snapshot(self, organization_id: str, expected_fingerprint: tuple) -> bool:
    path = self._snapshot_path(organization_id)
    if path is None or not path.is_file():
      return False
    try:
      payload = json.loads(path.read_text(encoding='utf-8'))
      saved_fp = tuple(tuple(pair) for pair in payload.get('fingerprint', []))
      if saved_fp != expected_fingerprint:
        return False
      self._index.load_documents(organization_id, payload.get('documents', []))
      self._fingerprints[organization_id] = expected_fingerprint
      self._indexed_at = payload.get('indexed_at') or utc_now_iso()
      return True
    except (OSError, ValueError, KeyError, TypeError):
      return False

  def _save_snapshot(self, organization_id: str, fingerprint: tuple) -> None:
    path = self._snapshot_path(organization_id)
    if path is None:
      return
    try:
      path.parent.mkdir(parents=True, exist_ok=True)
      tmp_path = path.with_suffix('.json.tmp')
      payload = {
        'organization_id': organization_id,
        'fingerprint': [list(pair) for pair in fingerprint],
        'indexed_at': self._indexed_at,
        'documents': self._index.export_documents(organization_id),
      }
      tmp_path.write_text(json.dumps(payload), encoding='utf-8')
      os.replace(tmp_path, path)
    except OSError:
      return

  def invalidate(self, organization_id: str | None = None) -> None:
    """Clear cached fingerprints, vectors, and disk snapshots for one or all orgs."""
    if organization_id is None:
      for org_id in list(self._fingerprints):
        self._index.clear(org_id)
        snap = self._snapshot_path(org_id)
        if snap and snap.is_file():
          snap.unlink(missing_ok=True)
      self._fingerprints.clear()
      return
    self._fingerprints.pop(organization_id, None)
    self._index.clear(organization_id)
    snap = self._snapshot_path(organization_id)
    if snap and snap.is_file():
      snap.unlink(missing_ok=True)

  async def _rebuild_for_org(self, organization_id: str) -> None:
    contracts = await self._contracts.list_contracts(organization_id=organization_id, limit=5000)
    fingerprint: list[tuple[str, str | None]] = []
    active_by_contract: list[tuple[object, dict | None]] = []

    for contract in contracts:
      versions = await self._contracts.list_versions(contract.id, organization_id=organization_id)
      active = next((v for v in versions if v.get('is_active')), None)
      fingerprint.append((contract.id, (active or {}).get('id')))
      active_by_contract.append((contract, active))

    current = tuple(fingerprint)
    if self._fingerprints.get(organization_id) == current:
      return

    if organization_id not in self._fingerprints and self._try_load_snapshot(organization_id, current):
      return

    self._index.clear(organization_id)
    for contract, active in active_by_contract:
      version_id = (active or {}).get('id') or contract.id
      text = (active or {}).get('content') or ''
      self._index.upsert(
        IndexedDocument(
          document_id=version_id,
          contract_id=contract.id,
          title=contract.title,
          text=text or contract.title,
          organization_id=organization_id,
          vector=embed(f'{contract.title}\n{text}'),
        )
      )
    self._fingerprints[organization_id] = current
    self._indexed_at = utc_now_iso()
    self._save_snapshot(organization_id, current)

  async def search(self, query: str, *, organization_id: str, limit: int = 10) -> list[dict]:
    """Return ranked matches for a natural-language query."""
    if not query or not query.strip():
      return []
    await self._rebuild_for_org(organization_id)
    return self._index.search(query, organization_id=organization_id, limit=limit)

  @property
  def indexed_at(self) -> str | None:
    return self._indexed_at
