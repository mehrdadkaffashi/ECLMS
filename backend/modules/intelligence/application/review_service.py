"""AI-Assisted Contract Review Service (Phase 4 Intelligence).

Loads the active version's text of a contract and runs it through the
configured review provider (deterministic rules by default, optional
external LLM).  Org-scoped through the contracts module.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import TYPE_CHECKING

from backend.core.logging import get_logger
from backend.modules.intelligence.application.review_provider import (
  DEGRADATION_CATEGORY,
  ReviewProvider,
  RuleBasedReviewProvider,
  _worst_level,
)
from backend.modules.intelligence.domain.review import ContractReviewResult

if TYPE_CHECKING:
  from backend.modules.contracts.application.contract_service import ContractService

logger = get_logger('eclms.intelligence.review')


class ReviewService:
  def __init__(
    self,
    contracts: ContractService,
    provider: ReviewProvider,
    provider_factory: Callable[[], ReviewProvider] | None = None,
  ) -> None:
    self._contracts = contracts
    self._provider = provider
    # Runtime LLM settings can change while the application is running. A
    # factory lets the default path build the provider from the current
    # settings instead of retaining the startup-time instance forever.
    self._provider_factory = provider_factory
    self._fallback = RuleBasedReviewProvider()

  def _configured_provider(self) -> ReviewProvider:
    return self._provider_factory() if self._provider_factory else self._provider

  def _run(self, selected: ReviewProvider) -> tuple[ReviewProvider, bool, bool]:
    """Choose the effective provider and signal a degraded fallback.

    Returns (provider, is_llm, fell_back).  When the caller asked for the LLM
    and an outage occurs we retry with the deterministic rules engine so a
    review ALWAYS returns actionable findings, and flag the result.
    """
    if selected.name != 'llm':
      return selected, False, False
    return selected, True, False

  async def review_contract(
    self, contract_id: str, *, organization_id: str, provider: ReviewProvider | None = None
  ) -> ContractReviewResult:
    selected = provider or self._configured_provider()
    ephemeral_provider = (
      provider is None and self._provider_factory is not None
    ) or bool(getattr(selected, '_owns_http_client', False))
    try:
      contract = await self._contracts.get_contract(contract_id, organization_id=organization_id)
      versions = await self._contracts.list_versions(contract_id, organization_id=organization_id)
    except Exception:
      await self._close_ephemeral_provider(selected, ephemeral_provider)
      raise
    active = next((v for v in versions if v.get('is_active')), None)
    text = (active or {}).get('content') or ''
    version_number = (active or {}).get('version_number')

    if not text:
      await self._close_ephemeral_provider(selected, ephemeral_provider)
      return ContractReviewResult(
        contract_id=contract_id,
        version_number=version_number,
        provider=selected.name,
        overall_risk_level='LOW',
        findings=[],
      )

    try:
      findings = await selected.review(text, context={'contract_id': contract_id, 'title': contract.title})
    finally:
      await self._close_ephemeral_provider(selected, ephemeral_provider)
    fell_back = False
    degraded = self._is_degraded(findings)
    if degraded and selected.name == 'llm':
      logger.warning('LLM review degraded; falling back to rules engine')
      findings = await self._fallback.review(text, context={'contract_id': contract_id, 'title': contract.title})
      fell_back = True
    return ContractReviewResult(
      contract_id=contract_id,
      version_number=version_number,
      provider='rules' if fell_back else selected.name,
      overall_risk_level=_worst_level(findings),
      findings=self._clean(findings, fell_back),
      warnings=['llm_unavailable; fell back to rules'] if fell_back else [],
    )

  @staticmethod
  async def _close_ephemeral_provider(provider: ReviewProvider, ephemeral: bool) -> None:
    if not ephemeral:
      return
    close = getattr(provider, 'aclose', None)
    if close is not None:
      await close()

  @staticmethod
  def _is_degraded(findings) -> bool:
    return bool(findings) and all(f.category == DEGRADATION_CATEGORY for f in findings)

  @staticmethod
  def _clean(findings, fell_back: bool):
    """Drop the degradation marker when the rules engine produced real findings."""
    return [f for f in findings if f.category != DEGRADATION_CATEGORY] if fell_back else findings

  async def review_article(
    self,
    contract_id: str,
    *,
    article_text: str,
    article_title: str,
    organization_id: str,
    provider: ReviewProvider | None = None,
  ) -> ContractReviewResult:
    from backend.modules.contracts.domain.rich_text import rich_text_to_plain

    selected = provider or self._configured_provider()
    ephemeral_provider = (
      provider is None and self._provider_factory is not None
    ) or bool(getattr(selected, '_owns_http_client', False))
    try:
      contract = await self._contracts.get_contract(contract_id, organization_id=organization_id)
      versions = await self._contracts.list_versions(contract_id, organization_id=organization_id)
    except Exception:
      await self._close_ephemeral_provider(selected, ephemeral_provider)
      raise
    active = next((v for v in versions if v.get('is_active')), None)
    full_text = (active or {}).get('content') or ''
    version_number = (active or {}).get('version_number')

    # The article body is stored rich text — the reviewer is far more accurate
    # on plain text (no `<p>`, `&amp;` noise). The full contract is already
    # plain rendered text.
    plain_text = rich_text_to_plain(article_text).strip()
    if not plain_text:
      await self._close_ephemeral_provider(selected, ephemeral_provider)
      return ContractReviewResult(
        contract_id=contract_id,
        version_number=version_number,
        provider=selected.name,
        overall_risk_level='LOW',
        findings=[],
      )

    context = {
      'contract_id': contract_id,
      'title': contract.title,
      'article_title': article_title,
      'full_contract_context': full_text[:8000],
    }
    try:
      findings = await selected.review(plain_text, context=context)
    finally:
      await self._close_ephemeral_provider(selected, ephemeral_provider)
    fell_back = False
    degraded = self._is_degraded(findings)
    if degraded and selected.name == 'llm':
      logger.warning('Article LLM review degraded; falling back to rules engine')
      findings = await self._fallback.review(plain_text, context=context)
      fell_back = True
    return ContractReviewResult(
      contract_id=contract_id,
      version_number=version_number,
      provider='rules' if fell_back else selected.name,
      overall_risk_level=_worst_level(findings),
      findings=self._clean(findings, fell_back),
      warnings=['llm_unavailable; fell back to rules'] if fell_back else [],
    )

  async def clarify_article(
    self,
    contract_id: str,
    *,
    article_text: str,
    article_title: str,
    organization_id: str,
  ) -> list[str]:
    """Ask the LLM targeted clarifying questions about one article.

    Uses the configured provider's ``clarify`` (no-op for the rules engine).
    """
    from backend.modules.contracts.domain.rich_text import rich_text_to_plain

    contract = await self._contracts.get_contract(contract_id, organization_id=organization_id)
    versions = await self._contracts.list_versions(contract_id, organization_id=organization_id)
    active = next((v for v in versions if v.get('is_active')), None)
    full_text = (active or {}).get('content') or ''
    plain_text = rich_text_to_plain(article_text).strip()
    if not plain_text:
      return []
    context = {
      'contract_id': contract_id,
      'title': contract.title,
      'article_title': article_title,
      'full_contract_context': full_text[:8000],
    }
    return await self._configured_provider().clarify(plain_text, context=context)
