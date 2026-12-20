"""Intelligence API routes (Phase 4).

    GET  /api/v1/intelligence/risk/contracts/{contract_id}   (intelligence.read)
    GET  /api/v1/intelligence/risk/overview                 (intelligence.read)
    GET  /api/v1/intelligence/clauses/{contract_id}         (intelligence.read)
    GET  /api/v1/intelligence/search                        (intelligence.read)
    GET  /api/v1/intelligence/alerts                        (intelligence.read)
    GET  /api/v1/intelligence/review/{contract_id}          (intelligence.read)
    POST /api/v1/intelligence/review/{contract_id}/article  (intelligence.read)
    POST /api/v1/intelligence/apply-suggestion/{id}        (contract.update)
    GET  /api/v1/intelligence/diff/{id}/{version_a}/{version_b} (contract.read)

All endpoints are org-scoped and guarded by RBAC.  Literal paths
(`/search`, `/alerts`) are declared before parameterized siblings so
they stay reachable.
"""

from __future__ import annotations

import json

from fastapi import APIRouter, Query, Request
from pydantic import BaseModel, Field

from backend.api.middleware.context import get_trace_id
from backend.api.responses import ok
from backend.api.security import require_permission

router = APIRouter(tags=['intelligence'])


class ArticleReviewRequest(BaseModel):
  article_text: str = Field(min_length=1, max_length=200_000)
  article_title: str = Field(min_length=1, max_length=500)


class SuggestionItem(BaseModel):
  original_text: str = Field(min_length=1, max_length=200_000)
  suggested_text: str = Field(min_length=1, max_length=200_000)
  finding_title: str = Field(min_length=1, max_length=500)
  severity: str = Field(min_length=1, max_length=20)
  article_id: str | None = Field(default=None, max_length=100)


class ApplySuggestionsRequest(BaseModel):
  """One or more AI suggestions to apply as a single new immutable version."""

  suggestions: list[SuggestionItem] = Field(min_length=1, max_length=50)
  reason: str = Field(min_length=1, max_length=2000)


def _service(request: Request, key: str):
  return request.app.state.container.get_service(key)


@router.get('/review/{contract_id}')
async def review_contract(request: Request, contract_id: str, provider: str | None = None):
  """Run AI-assisted review on a contract's active version text.

  ``provider`` optionally overrides the configured reviewer: ``rules``
  (deterministic) or ``llm`` (external model).  When omitted, the
  configured default is used.
  """
  actor = await require_permission(request, 'intelligence.read')
  review_service = _service(request, 'intelligence.review')
  selected = _select_provider(request, provider) if provider else None
  result = await review_service.review_contract(
    contract_id, organization_id=actor.organization_id, provider=selected
  )
  return ok(
    {
      'contract_id': result.contract_id,
      'version_number': result.version_number,
      'provider': result.provider,
      'overall_risk_level': result.overall_risk_level,
      'high_or_critical_count': result.high_or_critical_count,
      'warnings': result.warnings,
      'findings': [f.__dict__ for f in result.findings],
    },
    get_trace_id(),
  )


def _select_provider(request: Request, provider: str):
  """Build a review provider on demand for a per-request override."""
  from backend.config import get_settings
  from backend.modules.intelligence.application.review_provider import (
    LlmReviewProvider,
    RuleBasedReviewProvider,
  )

  settings = get_settings()
  if provider == 'llm':
    return LlmReviewProvider(
      api_url=settings.llm_api_url,
      api_key=settings.llm_api_key,
      model=settings.llm_model,
      timeout_seconds=settings.llm_timeout_seconds,
    )
  return RuleBasedReviewProvider()


@router.get('/risk/contracts/{contract_id}')
async def assess_contract_risk(request: Request, contract_id: str):
  """Return the multi-dimensional risk profile for a single contract."""
  actor = await require_permission(request, 'intelligence.read')
  assessment = await _service(request, 'intelligence.risk').assess_contract_risk(
    contract_id, organization_id=actor.organization_id
  )
  return ok(assessment.__dict__, get_trace_id())


@router.get('/risk/overview')
async def assess_organization_risk(request: Request):
  """Return the aggregate portfolio risk profile for the organization."""
  actor = await require_permission(request, 'intelligence.read')
  report = await _service(request, 'intelligence.risk').assess_organization_risk(
    organization_id=actor.organization_id
  )
  return ok(report, get_trace_id())


@router.get('/clauses/{contract_id}')
async def analyze_clauses(request: Request, contract_id: str):
  """Return typed-clause analysis for a contract's active version text."""
  actor = await require_permission(request, 'intelligence.read')
  result = await _service(request, 'intelligence.clauses').analyze_contract(
    contract_id, organization_id=actor.organization_id
  )
  return ok(result.__dict__, get_trace_id())


@router.get('/search')
async def semantic_search(
  request: Request,
  q: str = Query(..., min_length=1, max_length=500),
  limit: int = Query(default=10, ge=1, le=50),
):
  """Return contracts ranked by semantic similarity to the query text."""
  actor = await require_permission(request, 'intelligence.read')
  results = await _service(request, 'intelligence.search').search(
    q, organization_id=actor.organization_id, limit=limit
  )
  return ok({'query': q, 'results': results}, get_trace_id())


@router.post('/review/{contract_id}/article')
async def review_article(contract_id: str, payload: ArticleReviewRequest, request: Request, provider: str | None = None):
  """Run AI-assisted review on a single article with the full contract in context.

  Mirrors the full-contract review: ``provider`` (``rules``/``llm``) selects
  the engine, matching the quality the user already sees for whole-contract
  review.  Defaults to the configured reviewer.
  """
  actor = await require_permission(request, 'intelligence.read')
  review_service = _service(request, 'intelligence.review')
  selected = _select_provider(request, provider) if provider else None
  result = await review_service.review_article(
    contract_id,
    article_text=payload.article_text,
    article_title=payload.article_title,
    organization_id=actor.organization_id,
    provider=selected,
  )
  return ok(
    {
      'contract_id': result.contract_id,
      'version_number': result.version_number,
      'provider': result.provider,
      'overall_risk_level': result.overall_risk_level,
      'high_or_critical_count': result.high_or_critical_count,
      'warnings': result.warnings,
      'findings': [f.__dict__ for f in result.findings],
    },
    get_trace_id(),
  )


@router.post('/review/{contract_id}/article/clarify')
async def clarify_article(contract_id: str, payload: ArticleReviewRequest, request: Request):
  """Ask the LLM targeted clarifying questions about one article.

  Only meaningful with the ``llm`` provider; with ``rules`` it returns an
  empty list.  Answers help the reviewer produce concrete replacement text.
  """
  actor = await require_permission(request, 'intelligence.read')
  review_service = _service(request, 'intelligence.review')
  questions = await review_service.clarify_article(
    contract_id,
    article_text=payload.article_text,
    article_title=payload.article_title,
    organization_id=actor.organization_id,
  )
  return ok({'questions': questions}, get_trace_id())


@router.post('/apply-suggestion/{contract_id}')
async def apply_ai_suggestions(contract_id: str, payload: ApplySuggestionsRequest, request: Request):
  """Apply a confirmed AI suggestion as a new immutable contract version.

  The user reviews the exact before/after diff in the UI and confirms; then
  this replaces the flagged passage with the revision.  The PREVIOUS version
  is never touched (immutable), so the original text always survives in
  version history.  Stale reviews (text changed since review) are rejected.
  The new version carries AI provenance metadata and the application is
  audited.
  """
  from backend.modules.contracts.domain.rich_text import rich_text_to_plain
  from backend.modules.contracts.domain.structure import render_structure

  actor = await require_permission(request, 'contract.update')
  policy_repository = request.app.state.container.get_service('contracts.edit-policy.repository')
  edit_policy = await policy_repository.effective_policy(contract_id=contract_id, organization_id=actor.organization_id, user_id=actor.id)
  if not edit_policy.get('can_edit'):
    from backend.core.exceptions import ForbiddenError
    raise ForbiddenError('This role has no edit permission for this contract')
  contract_service = _service(request, 'contracts.service')
  versions = await contract_service.list_versions(contract_id, organization_id=actor.organization_id)
  active = next((v for v in versions if v.get('is_active')), None)
  current_content = (active or {}).get('content') or ''
  active_structure = (active or {}).get('structure') or []
  has_structure = bool(active_structure)

  originals: dict[str, str] = {}
  new_structure: list[dict] = json.loads(json.dumps(active_structure)) if has_structure else []
  new_content = current_content
  applied: list[dict] = []

  for suggestion in payload.suggestions:
    metadata: dict = {
      'finding_title': suggestion.finding_title,
      'severity': suggestion.severity,
      'article_id': suggestion.article_id,
    }
    node = _find_structure_node(new_structure, suggestion.article_id) if has_structure and suggestion.article_id else None

    if node is not None:
      original_body = originals.setdefault(node['id'], node['body'])
      if suggestion.original_text and not (_bodies_match(suggestion.original_text, original_body) or _content_contains(original_body, suggestion.original_text)):
        raise _stale_text_error(suggestion.finding_title)
      before = rich_text_to_plain(node['body'])
      node['body'] = _replace_in_body(node['body'], suggestion.original_text, suggestion.suggested_text)
      metadata['original_text'] = original_body
      metadata['applied_text'] = suggestion.suggested_text
      metadata['before'] = before
      metadata['after'] = rich_text_to_plain(node['body'])
      new_content = render_structure(new_structure)
    else:
      # Legacy content-only contract (no structure): each suggestion is
      # verified against the ACTIVE version's original text, then the
      # replacement is applied to the RUNNING result so multiple suggestions
      # chain into one coherent version.
      if not _content_contains(current_content, suggestion.original_text):
        raise _stale_text_error(suggestion.finding_title)
      before = suggestion.original_text
      new_content = _replace_span(new_content, suggestion.original_text, suggestion.suggested_text)
      metadata['original_text'] = suggestion.original_text
      metadata['applied_text'] = suggestion.suggested_text
      metadata['before'] = rich_text_to_plain(before)
      metadata['after'] = rich_text_to_plain(suggestion.suggested_text)
    applied.append(metadata)

  if has_structure and not edit_policy.get('can_publish'):
    changed_ids = policy_repository.changed_node_ids(active_structure, new_structure)
    if not policy_repository.allows_structure(edit_policy, new_structure, changed_ids, before=active_structure):
      from backend.core.exceptions import ForbiddenError
      raise ForbiddenError('This role may edit only explicitly classified and governed articles')

  updated = await contract_service.update_contract(
    contract_id,
    content=new_content,
    structure=new_structure if has_structure else None,
    organization_id=actor.organization_id,
    ai_metadata={
      'applied_by': actor.id,
      'reason': payload.reason,
      'base_version_number': (active or {}).get('version_number'),
      'suggestions': applied,
    },
    event_type='contract.ai_suggestion_applied',
    actor_id=actor.id,
  )
  return ok(
    {
      'id': updated.id,
      'version_id': updated.current_version_id,
      'applied_count': len(applied),
      'structure': new_structure if has_structure else None,
      'content': new_content,
    },
    get_trace_id(),
  )


def _replace_in_body(body_html: str, original_text: str, suggested_text: str) -> str:
  """Replace the flagged passage inside a structured article's rich body.

  When the original covers (nearly) the whole article, the whole body is
  replaced with the revision; otherwise the flagged span is swapped inside
  the existing body.  Output is always valid sanitized rich text so the
  editor and the immutable snapshot stay in agreement.
  """
  from backend.modules.contracts.domain.rich_text import rich_text_to_plain, sanitize_rich_text

  suggestion = sanitize_rich_text(f'<p>{suggested_text}</p>' if not suggested_text.startswith('<') else suggested_text)
  plain = rich_text_to_plain(body_html)
  original = original_text.strip()
  # Whole-article replacement (the common case for a rewritten clause).
  if not original or plain == rich_text_to_plain(original) or (original and original in plain and len(original) >= 0.8 * len(plain)):
    return suggestion
  # Targeted span replacement inside the existing body.
  if original in plain:
    updated = plain.replace(original, suggested_text, 1)
    paragraphs = [p.strip() for p in updated.split('\n') if p.strip()]
    return ''.join(f'<p>{sanitize_rich_text(p)}</p>' for p in paragraphs)
  return body_html


def _replace_span(content: str, original_text: str, suggested_text: str) -> str:
  """Replace a flagged span in legacy (non-structured) contract content."""
  return content.replace(original_text, suggested_text, 1) if original_text in content else content


def _find_structure_node(nodes: list[dict], article_id: str | None):
  if not article_id:
    return None
  for node in nodes:
    if node.get('id') == article_id:
      return node
    hit = _find_structure_node(node.get('children') or [], article_id)
    if hit:
      return hit
  return None


def _bodies_match(client_text: str, server_body: str) -> bool:
  """HTML from the live editor vs the sanitized stored body must not false-409.

  Exact match wins; otherwise compare their plain-text renderings so
  browser re-serialization of the rich-text editor doesn't manufacture a
  stale conflict.
  """
  from backend.modules.contracts.domain.rich_text import rich_text_to_plain

  if client_text.strip() == server_body.strip():
    return True
  try:
    return rich_text_to_plain(client_text) == rich_text_to_plain(server_body)
  except Exception:  # noqa: BLE001 - a parse hiccup must not block the apply
    return False


def _content_contains(content: str, original_text: str) -> bool:
  """Membership check tolerant of whitespace/HTML drift for legacy content."""
  from backend.modules.contracts.domain.rich_text import rich_text_to_plain

  if original_text in content:
    return True
  try:
    return rich_text_to_plain(original_text) in rich_text_to_plain(content)
  except Exception:  # noqa: BLE001
    return False


def _stale_text_error(finding_title: str):
  from backend.core.exceptions import ConflictError

  return ConflictError(
    'The article text has changed since the review; re-run the AI review before applying.',
    details={'finding_title': finding_title},
  )


@router.get('/diff/{contract_id}/{version_a}/{version_b}')
async def version_diff(contract_id: str, version_a: str, version_b: str, request: Request):
  """Return two versions' content for an Advanced before/after comparison."""
  from backend.core.exceptions import NotFoundError

  actor = await require_permission(request, 'contract.read')
  contract_service = _service(request, 'contracts.service')
  await contract_service.get_contract(contract_id, organization_id=actor.organization_id)
  versions = await contract_service.list_versions(contract_id, organization_id=actor.organization_id)
  va = next((v for v in versions if v['id'] == version_a), None)
  vb = next((v for v in versions if v['id'] == version_b), None)
  if not va or not vb:
    raise NotFoundError('One or both versions were not found for this contract')
  return ok(
    {
      'contract_id': contract_id,
      'version_a': {'id': va['id'], 'version_number': va['version_number'], 'content': va.get('content')},
      'version_b': {'id': vb['id'], 'version_number': vb['version_number'], 'content': vb.get('content')},
    },
    get_trace_id(),
  )


@router.get('/alerts')
async def predictive_alerts(request: Request, horizon_days: int = 30):
  """Return forward-looking alerts for the organization portfolio."""
  actor = await require_permission(request, 'intelligence.read')
  alerts = await _service(request, 'intelligence.alerts').generate_alerts(
    organization_id=actor.organization_id, horizon_days=max(1, min(horizon_days, 365))
  )
  return ok({'alerts': alerts, 'total': len(alerts)}, get_trace_id())
