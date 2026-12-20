"""External system connectors (ERP / accounting / webhook I/O) scaffold.

Phase 3 roadmap item: connect the system to external enterprise
ecosystems.  Connectors expose a pluggable ``ExternalConnector`` contract
(organized by gateway architecture).  When an endpoint is unconfigured a
sync is a ``dry_run`` that records the attempt (for auditability) without
transmitting anything; when an endpoint is set the connector POSTs the
org-scoped payload and records the outcome.

Every sync attempt is recorded in ``connector_syncs`` (organization,
connector, status, detail, executed_at).
"""

from __future__ import annotations

import asyncio
import hashlib
import json
from abc import ABC, abstractmethod
from typing import Any

import httpx
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select

from backend.core.logging import get_logger
from backend.core.utils import new_id, utc_now
from infrastructure.database.models.integration import ConnectorSyncModel
from infrastructure.database.session import unit_of_work

logger = get_logger('eclms.integration.connectors')

MAX_SYNC_CONTRACTS = 5_000
CONNECTOR_MAX_ATTEMPTS = 3
CONNECTOR_BACKOFF_SECONDS = 0.25
CONNECTOR_RETRYABLE_STATUSES = frozenset({429, 500, 502, 503, 504})


async def _post_with_retries(
  client: httpx.AsyncClient,
  endpoint: str,
  payload: dict[str, Any],
  *,
  idempotency_key: str,
) -> httpx.Response:
  """Retry only transient connector failures within a bounded time budget."""
  for attempt in range(1, CONNECTOR_MAX_ATTEMPTS + 1):
    try:
      response = await client.post(
        endpoint,
        json=payload,
        headers={'Idempotency-Key': idempotency_key},
        follow_redirects=False,
      )
    except httpx.RequestError:
      if attempt == CONNECTOR_MAX_ATTEMPTS:
        raise
    else:
      if response.status_code not in CONNECTOR_RETRYABLE_STATUSES or attempt == CONNECTOR_MAX_ATTEMPTS:
        return response
    await asyncio.sleep(CONNECTOR_BACKOFF_SECONDS * attempt)
  raise RuntimeError('Connector retry loop exhausted')


class ConnectorSyncPayload(BaseModel):
  """Stable, validated envelope sent to an external connector."""

  model_config = ConfigDict(extra='forbid')

  organization_id: str = Field(min_length=1, max_length=128)
  kind: str = Field(min_length=1, max_length=64)
  contracts: list[dict[str, Any]] = Field(default_factory=list)
  commitments: list[dict[str, Any]] = Field(default_factory=list)
  payments: list[dict[str, Any]] = Field(default_factory=list)
  contracts_truncated: bool = False
  commitments_truncated: bool = False
  payments_truncated: bool = False


class ConnectorSyncResult(BaseModel):
  """Normalized result returned by every connector implementation."""

  model_config = ConfigDict(extra='forbid')

  dry_run: bool = False
  sent: int = Field(default=0, ge=0)
  status_code: int | None = Field(default=None, ge=100, le=599)
  mapped_records: int = Field(default=0, ge=0)
  preview: dict[str, Any] | None = None
  errors: list[str] = Field(default_factory=list)
  idempotency_key: str | None = None


class ExternalConnector(ABC):
  """Contract a connector with an external system must honour."""

  id: str = ''
  display_name: str = ''

  @abstractmethod
  async def sync(self, *, organization_id: str, endpoint: str) -> dict[str, Any]:
    """Push org-scoped data to ``endpoint`` (or a dry-run when empty).

    Returns a result dict with ``sent`` (int) and ``errors`` (list).
    """


class ErpConnector(ExternalConnector):
  """Synchronizes contracts & commitments with an ERP system."""

  id = 'erp'
  display_name = 'ERP (contracts & commitments)'

  def __init__(self, client: httpx.AsyncClient | None = None) -> None:
    self._owns_client = client is None
    self._client = client or httpx.AsyncClient(timeout=10.0)

  async def aclose(self) -> None:
    if self._owns_client:
      await self._client.aclose()

  async def sync(self, *, organization_id: str, endpoint: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    payload_model = ConnectorSyncPayload.model_validate(
      payload or {'organization_id': organization_id, 'kind': 'erp_sync'}
    )
    payload = payload_model.model_dump(mode='json')
    idempotency_key = _idempotency_key(self.id, payload)
    if not endpoint:
      return ConnectorSyncResult(dry_run=True, preview=payload, idempotency_key=idempotency_key).model_dump(mode='json')
    from backend.core.security.url_safety import is_safe_outbound_url
    if not is_safe_outbound_url(endpoint, allow_private=False):
      return ConnectorSyncResult(errors=['ERP_ENDPOINT_BLOCKED'], idempotency_key=idempotency_key).model_dump(mode='json')
    try:
      response = await _post_with_retries(self._client, endpoint, payload, idempotency_key=idempotency_key)
      response.raise_for_status()
      return ConnectorSyncResult(
        sent=1, status_code=response.status_code, mapped_records=_count_records(payload),
        idempotency_key=idempotency_key,
      ).model_dump(mode='json')
    except httpx.HTTPError:
      return ConnectorSyncResult(errors=['ERP_DELIVERY_FAILED'], idempotency_key=idempotency_key).model_dump(mode='json')


class AccountingConnector(ExternalConnector):
  """Synchronizes payments & commitments with an accounting system."""

  id = 'accounting'
  display_name = 'Accounting (payments & commitments)'

  def __init__(self, client: httpx.AsyncClient | None = None) -> None:
    self._owns_client = client is None
    self._client = client or httpx.AsyncClient(timeout=10.0)

  async def aclose(self) -> None:
    if self._owns_client:
      await self._client.aclose()

  async def sync(self, *, organization_id: str, endpoint: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    payload_model = ConnectorSyncPayload.model_validate(
      payload or {'organization_id': organization_id, 'kind': 'accounting_sync'}
    )
    payload = payload_model.model_dump(mode='json')
    idempotency_key = _idempotency_key(self.id, payload)
    if not endpoint:
      return ConnectorSyncResult(dry_run=True, preview=payload, idempotency_key=idempotency_key).model_dump(mode='json')
    from backend.core.security.url_safety import is_safe_outbound_url
    if not is_safe_outbound_url(endpoint, allow_private=False):
      return ConnectorSyncResult(errors=['ACCOUNTING_ENDPOINT_BLOCKED'], idempotency_key=idempotency_key).model_dump(mode='json')
    try:
      response = await _post_with_retries(self._client, endpoint, payload, idempotency_key=idempotency_key)
      response.raise_for_status()
      return ConnectorSyncResult(
        sent=1, status_code=response.status_code, mapped_records=_count_records(payload),
        idempotency_key=idempotency_key,
      ).model_dump(mode='json')
    except httpx.HTTPError:
      return ConnectorSyncResult(errors=['ACCOUNTING_DELIVERY_FAILED'], idempotency_key=idempotency_key).model_dump(mode='json')


def _count_records(payload: dict[str, Any]) -> int:
  return sum(len(value) for key, value in payload.items() if key != 'organization_id' and isinstance(value, list))


def _idempotency_key(connector_id: str, payload: dict[str, Any]) -> str:
  """Return a stable key for one connector and exact payload snapshot.

  Re-running an unchanged sync is therefore deduplicable by an idempotent
  receiver, while any data change naturally produces a new operation key.
  """
  canonical = json.dumps(payload, sort_keys=True, separators=(',', ':'), ensure_ascii=True)
  digest = hashlib.sha256(f'{connector_id}:{canonical}'.encode()).hexdigest()
  return f'eclms-{connector_id}-{digest[:40]}'


def default_connectors() -> list[ExternalConnector]:
  return [ErpConnector(), AccountingConnector()]


class ConnectorService:
  """Registry + orchestration for external system connectors."""

  def __init__(self, settings, connectors: list[ExternalConnector] | None = None, contracts=None, finances=None) -> None:
    self._settings = settings
    self._contracts = contracts
    self._finances = finances
    self._connectors = {c.id: c for c in (connectors or default_connectors())}
    self._endpoints = {
      'erp': settings.erp_endpoint,
      'accounting': settings.accounting_endpoint,
    }

  def list_connectors(self) -> list[dict[str, Any]]:
    return [
      {
        'id': connector.id,
        'display_name': connector.display_name,
        'configured': bool(self._endpoints.get(connector.id)),
      }
      for connector in self._connectors.values()
    ]

  async def sync(self, connector_id: str, *, organization_id: str) -> dict[str, Any]:
    connector = self._connectors.get(connector_id)
    if connector is None:
      raise KeyError(connector_id)
    endpoint = self._endpoints.get(connector_id) or ''
    payload = await self._build_payload(connector_id, organization_id)
    result = await connector.sync(organization_id=organization_id, endpoint=endpoint, payload=payload)
    await self._record_sync(
      connector_id=connector_id,
      organization_id=organization_id,
      detail=result,
    )
    return result

  async def aclose(self) -> None:
    """Close HTTP clients owned by the registered connectors."""
    for connector in self._connectors.values():
      close = getattr(connector, 'aclose', None)
      if close is not None:
        await close()

  async def _build_payload(self, connector_id: str, organization_id: str) -> dict[str, Any]:
    """Map ECLMS entities into stable, organization-scoped connector records."""
    payload: dict[str, Any] = {'organization_id': organization_id, 'kind': f'{connector_id}_sync'}
    if self._contracts:
      # Keep one outbound sync bounded; large tenants should be synchronized
      # through repeated jobs rather than constructing an unbounded payload.
      contracts = await self._contracts.list_contracts(
        organization_id=organization_id,
        limit=MAX_SYNC_CONTRACTS,
      )
      payload['contracts_truncated'] = len(contracts) >= MAX_SYNC_CONTRACTS
      payload['contracts'] = [
        {
          'id': item.id,
          'reference_number': item.reference_number,
          'title': item.title,
          'counterparty': item.counterparty,
          'state': item.state,
        }
        for item in contracts
      ]
    if self._finances and connector_id == 'erp':
      commitments = await self._finances.list_all_commitments(
        organization_id=organization_id, limit=MAX_SYNC_CONTRACTS
      )
      payload['commitments_truncated'] = len(commitments) >= MAX_SYNC_CONTRACTS
      payload['commitments'] = [
        {'id': item.id, 'contract_id': item.contract_id, 'description': item.description, 'amount': item.amount, 'currency': item.currency, 'status': item.status}
        for item in commitments
      ]
    if self._finances and connector_id == 'accounting':
      commitments = await self._finances.list_all_commitments(
        organization_id=organization_id, limit=MAX_SYNC_CONTRACTS
      )
      payments = await self._finances.list_all_payments(
        organization_id=organization_id, limit=MAX_SYNC_CONTRACTS
      )
      payload['commitments_truncated'] = len(commitments) >= MAX_SYNC_CONTRACTS
      payload['payments_truncated'] = len(payments) >= MAX_SYNC_CONTRACTS
      payload['commitments'] = [
        {'id': item.id, 'contract_id': item.contract_id, 'description': item.description, 'amount': item.amount, 'currency': item.currency, 'status': item.status}
        for item in commitments
      ]
      payload['payments'] = [
        {'id': item.id, 'commitment_id': item.commitment_id, 'amount': item.amount, 'due_date': item.due_date.isoformat() if item.due_date else None, 'status': item.status}
        for item in payments
      ]
    return payload

  async def _record_sync(
    self,
    *,
    connector_id: str,
    organization_id: str,
    detail: dict[str, Any],
  ) -> str:
    sync_id = new_id()
    async with unit_of_work() as session:
      session.add(
        ConnectorSyncModel(
          id=sync_id,
          organization_id=organization_id,
          connector_id=connector_id,
          status='failed' if detail.get('errors') else 'ok',
          detail=detail,
          executed_at=utc_now(),
        )
      )
      await session.flush()
    return sync_id

  async def list_syncs(
    self,
    organization_id: str,
    *,
    limit: int = 100,
    offset: int = 0,
  ) -> list[dict[str, Any]]:
    async with unit_of_work() as session:
      stmt = (
        select(ConnectorSyncModel)
        .where(ConnectorSyncModel.organization_id == organization_id)
        .order_by(ConnectorSyncModel.executed_at.desc())
        .limit(limit)
        .offset(offset)
      )
      rows = (await session.execute(stmt)).scalars().all()
      return [
        {
          'id': row.id,
          'connector_id': row.connector_id,
          'status': row.status,
          'detail': row.detail,
          'executed_at': row.executed_at,
        }
        for row in rows
      ]
