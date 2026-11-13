"""Review providers (Phase 4 Intelligence, AI-assisted contract review).

Two pluggable implementations mirror the storage-provider pattern:

  - ``RuleBasedReviewProvider`` — deterministic, in-process, zero external
    dependencies.  The default and always-available fallback.
  - ``LlmReviewProvider`` — calls an OpenAI-compatible ``/chat/completions``
    endpoint when ``ECLMS_AI_REVIEW_PROVIDER=llm`` and an API URL/key are
    configured.

Both produce a list of :class:`ReviewFinding` so callers are provider-agnostic.
"""

from __future__ import annotations

import json
import re
from abc import ABC, abstractmethod
from urllib.parse import urlsplit, urlunsplit

import httpx

from backend.core.logging import get_logger
from backend.modules.intelligence.domain.clause import CLAUSE_TYPE_LIABILITY, CLAUSE_TYPE_PAYMENT
from backend.modules.intelligence.domain.review import RISK_CRITICAL, RISK_HIGH, RISK_LOW, RISK_MEDIUM, ReviewFinding

logger = get_logger('eclms.intelligence.review')

_RISK_RANK = {RISK_LOW: 1, RISK_MEDIUM: 2, RISK_HIGH: 3, RISK_CRITICAL: 4}

DEGRADATION_CATEGORY = 'AI_REVIEW_DEGRADED'
MAX_PROVIDER_RESPONSE_BYTES = 2 * 1024 * 1024


def _chat_completions_url(api_url: str) -> str:
  """Accept either an OpenAI-compatible base URL or a full endpoint URL."""
  value = api_url.strip().rstrip('/')
  if not value or value.endswith('/chat/completions'):
    return value
  parts = urlsplit(value)
  path = parts.path.rstrip('/')
  if path.endswith('/v1'):
    path += '/chat/completions'
  else:
    path += '/chat/completions'
  return urlunsplit((parts.scheme, parts.netloc, path, parts.query, parts.fragment))


def _degradation_finding(reason: str) -> ReviewFinding:
  """Marker finding so the caller can detect an LLM outage vs a clean contract."""
  return ReviewFinding(
    category=DEGRADATION_CATEGORY,
    severity=RISK_LOW,
    title='AI reviewer unavailable',
    message='The language-model reviewer could not be reached. These findings are from the deterministic rules engine.',
    suggestion='Retry the review shortly, or check the LLM service API key and rate limits.',
    provider='llm',
  )


def _worst_level(findings: list[ReviewFinding]) -> str:
  if not findings:
    return RISK_LOW
  return max(findings, key=lambda f: _RISK_RANK[f.severity]).severity


async def probe_llm_connection(
  *,
  api_url: str,
  api_key: str,
  model: str,
  timeout_seconds: int = 15,
  http_client=None,
) -> dict:
  """Send a minimal ``chat/completions`` ping to verify URL/key/model.

  Used by the "test connection" button so operators verify an endpoint
  before saving it. Returns ``{'ok': True, ...}`` on success and
  ``{'ok': False, 'error': ...}`` otherwise; never includes the key.
  """
  import time

  endpoint = _chat_completions_url(api_url or '')
  if not endpoint:
    return {'ok': False, 'error': 'No API URL configured'}
  timeout = max(1, min(int(timeout_seconds or 15), 60))
  payload = {
    'model': model or 'unknown',
    'max_tokens': 8,
    'temperature': 0,
    'messages': [{'role': 'user', 'content': 'Reply with the single word: ok'}],
  }
  headers = {'Authorization': f'Bearer {api_key}', 'Content-Type': 'application/json'}
  owns_client = http_client is None
  client = http_client or httpx.AsyncClient(timeout=timeout)
  started = time.monotonic()
  try:
    response = await client.post(endpoint, json=payload, headers=headers, follow_redirects=False)
    if len(response.content) > MAX_PROVIDER_RESPONSE_BYTES:
      return {'ok': False, 'endpoint': endpoint, 'model': model, 'error': 'Provider response exceeded the allowed size'}
    latency_ms = int((time.monotonic() - started) * 1000)
    if response.status_code == 401:
      return {'ok': False, 'endpoint': endpoint, 'model': model, 'error': 'Authentication rejected (401): check the API key'}
    if response.status_code == 404:
      return {'ok': False, 'endpoint': endpoint, 'model': model, 'error': 'Endpoint not found (404): check the API URL'}
    if response.status_code == 429:
      return {'ok': False, 'endpoint': endpoint, 'model': model, 'error': 'Rate limited (429): the endpoint is reachable but throttled'}
    response.raise_for_status()
    return {'ok': True, 'endpoint': endpoint, 'model': model, 'latency_ms': latency_ms}
  except httpx.HTTPStatusError as exc:
    status = exc.response.status_code if exc.response is not None else 0
    return {'ok': False, 'endpoint': endpoint, 'model': model, 'error': f'Provider error (HTTP {status})'}
  except Exception as exc:  # noqa: BLE001 - probe failures are data, not crashes
    return {'ok': False, 'endpoint': endpoint, 'model': model, 'error': f'Unreachable: {type(exc).__name__}'}
  finally:
    if owns_client:
      await client.aclose()


class ReviewProvider(ABC):
  name: str = ''

  @abstractmethod
  async def review(self, text: str, *, context: dict | None = None) -> list[ReviewFinding]:
    """Analyze contract text and return findings."""

  async def clarify(self, text: str, *, context: dict | None = None) -> list[str]:
    """Ask the author targeted questions to resolve ambiguity.

    Default: no questions.  Providers that support interactive
    clarification (e.g. LLM) override this.
    """
    return []


class RuleBasedReviewProvider(ReviewProvider):
  name = 'rules'

  async def review(self, text: str, *, context: dict | None = None) -> list[ReviewFinding]:
    context = context or {}
    # Article-level reviews must consider the WHOLE contract: contract-scoped
    # "absence" rules (governing law, confidentiality) must not fire on every
    # article individually, or the panel degenerates into repetitious noise.
    is_article = bool(context.get('article_title'))
    full_text = (context.get('full_contract_context') or '').lower()
    lowered = text.lower()
    findings: list[ReviewFinding] = []

    seen: set[str] = set()

    def add(category: str, severity: str, title: str, message: str, suggestion: str, provider: str = 'rules') -> None:
      if title in seen:
        return
      seen.add(title)
      findings.append(
        ReviewFinding(category=category, severity=severity, title=title, message=message, suggestion=suggestion, provider=provider)
      )

    if 'unlimited liability' in lowered:
      add(
        CLAUSE_TYPE_LIABILITY,
        RISK_CRITICAL,
        'Unlimited liability',
        'This article does not appear to cap the liability of the parties.',
        'Add an explicit aggregate liability cap (e.g. 100% of fees paid).',
      )
    elif 'liability' in lowered or 'liable' in lowered:
      capped = any(w in lowered for w in ('cap', 'limited to', 'maximum liability'))
      add(
        CLAUSE_TYPE_LIABILITY,
        RISK_LOW if capped else RISK_MEDIUM,
        'Liability clause',
        'Liability is capped or limited.' if capped else 'Liability is mentioned but no explicit cap was detected.',
        'Confirm the liability cap is explicit and mutually agreed.',
      )

    if any(w in lowered for w in ('indemnif', 'indemnity')):
      mutual = any(w in lowered for w in ('mutual', 'reciprocal'))
      add(
        'INDEMNIFICATION',
        RISK_LOW if mutual else RISK_MEDIUM,
        'Indemnification',
        'Indemnification is mutual.' if mutual else 'One-sided indemnification may increase exposure.',
        'Negotiate mutual/reciprocal indemnification where possible.',
      )

    if any(w in lowered for w in ('terminat', 'notice period', 'right to terminate')):
      # Match a countdown notice such as "7 days notice" / "14-day notice".
      # Using an adjacency-aware regex avoids flagging "net 30 days from
      # invoice" (a payment term) as a short notice period.
      notice_re = r'\b(?:7|14|30)\s*-?\s*days?\s+notice\b'
      short_notice = re.search(notice_re, lowered) is not None
      add(
        'TERMINATION',
        RISK_MEDIUM if short_notice else RISK_LOW,
        'Termination terms',
        'Short termination notice period detected.' if short_notice else 'Termination provisions are present with a reasonable notice period.',
        'Ensure the notice period is sufficient for operational wind-down.',
      )

    # Contract-wide absence rules (governing law, confidentiality) are a
    # property of the WHOLE contract, so they belong to the full-contract
    # review — not to per-article review. In article mode we never broadcast
    # them (that was the "repetitive suggestion" defect: every article got
    # the same re-flag). The full-contract context is still used by the other
    # rules so an article with, say, termination terms is not falsely flagged
    # when the contract spells out notice periods elsewhere.
    governs_in_article = any(w in lowered for w in ('governing law', 'governed by', 'jurisdiction', 'laws of'))
    governs_in_contract = governs_in_article or any(w in full_text for w in ('governing law', 'governed by', 'jurisdiction', 'laws of'))
    if not is_article and not governs_in_contract:
      add(
        'GOVERNING_LAW',
        RISK_MEDIUM,
        'Governing law not specified',
        'No governing law or jurisdiction clause was detected in the contract.',
        'Add a governing law and jurisdiction clause to remove legal ambiguity.',
      )

    confd_in_article = any(w in lowered for w in ('confidential', 'non-disclosure', 'non-disclos'))
    confd_in_contract = confd_in_article or any(w in full_text for w in ('confidential', 'non-disclosure', 'non-disclos'))
    if not is_article and not confd_in_contract:
      add(
        'CONFIDENTIALITY',
        RISK_MEDIUM,
        'Confidentiality not specified',
        'No confidentiality or non-disclosure provisions were detected in the contract.',
        'Add a mutual confidentiality clause covering shared information.',
      )

    if any(w in lowered for w in ('payment', 'payable', 'invoice')):
      extended = any(w in lowered for w in ('net 60', 'net-60', 'net 90', 'net-90'))
      add(
        CLAUSE_TYPE_PAYMENT,
        RISK_MEDIUM if extended else RISK_LOW,
        'Payment terms',
        'Extended payment terms increase cash-flow risk.' if extended else 'Standard payment terms are specified.',
        'Confirm payment schedule and late-payment remedies.',
      )

    findings.sort(key=lambda f: _RISK_RANK[f.severity], reverse=True)
    return findings


class LlmReviewProvider(ReviewProvider):
  name = 'llm'

  def __init__(self, *, api_url: str, api_key: str, model: str, timeout_seconds: int = 30, http_client=None) -> None:
    self._api_url = _chat_completions_url(api_url)
    self._api_key = api_key
    self._model = model
    self._timeout = timeout_seconds
    self._owns_http_client = http_client is None
    self._http_client = http_client or httpx.AsyncClient(timeout=timeout_seconds)

  async def aclose(self) -> None:
    if self._owns_http_client:
      await self._http_client.aclose()

  async def review(self, text: str, *, context: dict | None = None) -> list[ReviewFinding]:
    if not self._api_url:
      logger.warning('LLM review provider selected but ECLMS_LLM_API_URL is empty')
      return []

    context = context or {}
    is_article = bool(context.get('article_title'))
    full_contract = (context.get('full_contract_context') or '').strip()

    system_prompt = (
      'You are an expert commercial contract reviewer. You analyze contract clauses '
      'and return a JSON array of findings. '
      'Each item must have exactly: category, severity ("LOW"/"MEDIUM"/"HIGH"/"CRITICAL"), '
      'title, message, suggestion. '
      'The `suggestion` field must be a complete replacement passage for the clause under '
      'review (ready to be appended as the revised wording), never a generic instruction. '
      'Do not repeat an issue that a previous finding already covers, and do not invent '
      'issues that have no basis in the supplied text. Do not include any text outside the JSON array.'
    )
    if is_article:
      system_prompt = (
        system_prompt
        + ' You are reviewing ONE article of a contract, not the whole document. '
        'Evaluate this article against the governing spirit and content of the entire contract '
        '(provided below as FULL CONTRACT CONTEXT). Only raise findings that concretely apply to '
        'this article. If the full contract already addresses an issue (e.g. governing law), do not '
        'raise it for this article. Prefer 1-3 high-value findings over many trivial ones.'
      )
    user_prompt = f'ARTICLE TO REVIEW:\n{text[:12000]}'
    if is_article and full_contract:
      user_prompt += f'\n\nFULL CONTRACT CONTEXT:\n{full_contract[:10000]}'

    payload = {
      'model': self._model,
      'temperature': 0.2,
      'messages': [
        {'role': 'system', 'content': system_prompt},
        {'role': 'user', 'content': user_prompt},
      ],
    }
    headers = {'Authorization': f'Bearer {self._api_key}', 'Content-Type': 'application/json'}

    try:
      response = await self._http_client.post(
        self._api_url, json=payload, headers=headers, follow_redirects=False,
      )
      if len(response.content) > MAX_PROVIDER_RESPONSE_BYTES:
        logger.warning('LLM review response exceeded configured size limit')
        return [_degradation_finding('provider_response_too_large')]
      response.raise_for_status()
      body = response.json()
      content = body['choices'][0]['message']['content']
      findings = self._parse_findings(content)
      return self._dedupe(findings)
    except httpx.HTTPStatusError as exc:
      # Providers degrade gracefully, but the caller must be able to
      # distinguish "genuinely nothing wrong" from "could not call the LLM".
      # Record the reason so the UI can show an honest message.
      status = exc.response.status_code if exc.response is not None else 0
      reason = f'provider_http_{status}' if status else 'provider_error'
      logger.warning('LLM review failed with provider HTTP status %s', status)
      logger.debug('LLM review provider exception', exc_info=True)
      return [_degradation_finding(reason)]
    except Exception:
      logger.warning('LLM review failed with an unexpected provider error')
      logger.debug('LLM review provider exception', exc_info=True)
      return [_degradation_finding('provider_error')]

  @staticmethod
  def _dedupe(findings: list[ReviewFinding]) -> list[ReviewFinding]:
    """Drop near-identical findings so the panel never shows the same
    suggestion twice, regardless of provider phrasing."""
    from difflib import SequenceMatcher

    unique: list[ReviewFinding] = []
    def norm(f: ReviewFinding) -> str:
      return f.suggestion.strip().lower()
    for finding in findings:
      key_norm = norm(finding)
      if any(SequenceMatcher(None, key_norm, norm(existing)).ratio() > 0.9 for existing in unique):
        continue
      unique.append(finding)
    return unique

  async def clarify(self, text: str, *, context: dict | None = None) -> list[str]:
    """Ask the author targeted questions to resolve ambiguity in a clause.

    Used when the source text leaves material terms open (amounts, dates,
    obligations).  Answers help the reviewer produce a concrete replacement.
    """
    if not self._api_url:
      logger.warning('LLM clarify requested but ECLMS_LLM_API_URL is empty')
      return []

    context = context or {}
    is_article = bool(context.get('article_title'))
    system_prompt = (
      'You are an expert commercial contract reviewer. Given a passage that '
      'contains ambiguity or missing material terms, return a JSON array of '
      'the questions you would ask the contract author so the passage can be '
      'rewritten unambiguously. '
      'Each question must be a short, specific string. '
      'Return only the JSON array, no prose, no markdown.'
    )
    user_prompt = f'PASSAGE:\n{text[:8000]}'
    if is_article and context.get('full_contract_context'):
      user_prompt += f'\n\nFULL CONTRACT CONTEXT:\n{context["full_contract_context"][:6000]}'

    payload = {
      'model': self._model,
      'temperature': 0.2,
      'messages': [
        {'role': 'system', 'content': system_prompt},
        {'role': 'user', 'content': user_prompt},
      ],
    }
    headers = {'Authorization': f'Bearer {self._api_key}', 'Content-Type': 'application/json'}

    try:
      response = await self._http_client.post(
        self._api_url, json=payload, headers=headers, follow_redirects=False,
      )
      if len(response.content) > MAX_PROVIDER_RESPONSE_BYTES:
        logger.warning('LLM clarify response exceeded configured size limit')
        return []
      response.raise_for_status()
      body = response.json()
      content = body['choices'][0]['message']['content']
      return self._parse_questions(content)
    except Exception:
      logger.warning('LLM clarify failed with a provider error')
      logger.debug('LLM clarify provider exception', exc_info=True)
      return []

  @staticmethod
  def _parse_questions(content: str) -> list[str]:
    text = content.strip()
    if text.startswith('```'):
      text = re.sub(r'^```(?:json)?\s*', '', text)
      text = re.sub(r'\s*```$', '', text)
    try:
      items = json.loads(text)
    except json.JSONDecodeError:
      match = re.search(r'\[.*\]', text, re.DOTALL)
      if not match:
        return []
      items = json.loads(match.group(0))
    if not isinstance(items, list):
      return []
    return [str(item) for item in items if isinstance(item, str) and item.strip()][:6]

  @staticmethod
  def _parse_findings(content: str) -> list[ReviewFinding]:
    text = content.strip()
    if text.startswith('```'):
      text = re.sub(r'^```(?:json)?\s*', '', text)
      text = re.sub(r'\s*```$', '', text)
    try:
      items = json.loads(text)
    except json.JSONDecodeError:
      match = re.search(r'\[.*\]', text, re.DOTALL)
      if not match:
        return []
      items = json.loads(match.group(0))

    findings: list[ReviewFinding] = []
    for item in items if isinstance(items, list) else []:
      severity = str(item.get('severity', RISK_MEDIUM)).upper()
      if severity not in _RISK_RANK:
        severity = RISK_MEDIUM
      findings.append(
        ReviewFinding(
          category=str(item.get('category', 'GENERAL')),
          severity=severity,
          title=str(item.get('title', 'Finding')),
          message=str(item.get('message', '')),
          suggestion=str(item.get('suggestion', '')),
          provider='llm',
        )
      )
    return findings
