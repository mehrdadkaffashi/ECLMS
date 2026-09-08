"""Tests for per-article AI review and AI-suggestion versioning.

Covers the approved AI-review workflow:

- Per-article review runs on one article, not the whole contract.
- Applying suggestions creates exactly one new immutable version with
  AI provenance metadata (who/why/which findings).
- The audit trail records the application with actor, time, and reason.
- Stale reviews (text changed since review) are rejected, never applied.
- Cross-tenant apply/review is NOT_FOUND, per ADR-007.
"""

from __future__ import annotations


def _svc(name: str):
  from backend.main import app

  return app.state.container.get_service(name)


def _create_contract(client, headers, *, content, title='AI Test', ref='AI-1'):
  r = client.post(
    '/api/v1/contracts',
    json={'title': title, 'reference_number': ref, 'counterparty': 'ACME', 'content': content},
    headers=headers,
  )
  assert r.status_code == 200, r.text
  return r.json()['data']['id']


RISKY_ARTICLE = (
  'The contractor accepts unlimited liability for all damages arising from the work.'
)


def test_article_review_returns_findings(authed_client):
  client, headers = authed_client
  contract_id = _create_contract(client, headers, content=RISKY_ARTICLE, ref='AI-ART-1')
  r = client.post(
    f'/api/v1/intelligence/review/{contract_id}/article',
    json={'article_text': RISKY_ARTICLE, 'article_title': 'Liability'},
    headers=headers,
  )
  assert r.status_code == 200, r.text
  data = r.json()['data']
  assert data['provider'] == 'rules'
  titles = {f['title'] for f in data['findings']}
  assert 'Unlimited liability' in titles


def test_apply_suggestion_creates_new_version_with_metadata_and_audit(authed_client):
  client, headers = authed_client
  original = RISKY_ARTICLE
  suggested = 'The contractor accepts liability capped at 100% of the fees paid under this agreement.'
  contract_id = _create_contract(client, headers, content=original, ref='AI-APP-1')

  before = client.get(f'/api/v1/contracts/{contract_id}/versions', headers=headers).json()['data']['items']
  assert len(before) == 1

  r = client.post(
    f'/api/v1/intelligence/apply-suggestion/{contract_id}',
    json={
      'suggestions': [
        {
          'original_text': original,
          'suggested_text': suggested,
          'finding_title': 'Unlimited liability',
          'severity': 'CRITICAL',
          'article_id': 'article-1',
        }
      ],
      'reason': 'Cap liability exposure per legal guidance',
    },
    headers=headers,
  )
  assert r.status_code == 200, r.text
  assert r.json()['data']['applied_count'] == 1

  after = client.get(f'/api/v1/contracts/{contract_id}/versions', headers=headers).json()['data']['items']
  assert len(after) == 2

  # Previous version stays immutable and inactive.
  assert before[0]['content'] == original
  assert after[0]['is_active'] is False
  assert after[0]['content'] == original

  new = after[1]
  assert new['is_active'] is True
  # The flagged passage is REPLACED with the confirmed revision.  The
  # original is NOT lost — it survives in the previous immutable version
  # (asserted above) so the audit trail shows exactly what changed.
  assert original not in new['content']
  assert suggested in new['content']

  # AI provenance metadata travels with the new version.
  meta = new['ai_metadata']
  assert meta is not None
  assert meta['reason'] == 'Cap liability exposure per legal guidance'
  assert meta['base_version_number'] == 1
  assert len(meta['suggestions']) == 1
  assert meta['suggestions'][0]['finding_title'] == 'Unlimited liability'

  # The application is audited with actor and event type.
  events = client.get('/api/v1/audit', headers=headers, params={'limit': 100}).json()['data']['items']
  assert any(e['event_type'] == 'contract.ai_suggestion_applied' for e in events)


def test_apply_multiple_suggestions_in_one_version(authed_client):
  client, headers = authed_client
  part_a = 'Party A accepts unlimited liability.'
  part_b = 'Payment is due net 90 days from invoice.'
  contract_id = _create_contract(client, headers, content=f'{part_a} {part_b}', ref='AI-APP-2')

  r = client.post(
    f'/api/v1/intelligence/apply-suggestion/{contract_id}',
    json={
      'suggestions': [
        {
          'original_text': part_a,
          'suggested_text': 'Party A liability is capped at fees paid.',
          'finding_title': 'Unlimited liability',
          'severity': 'CRITICAL',
          'article_id': 'a1',
        },
        {
          'original_text': part_b,
          'suggested_text': 'Payment is due net 30 days from invoice.',
          'finding_title': 'Extended payment terms',
          'severity': 'MEDIUM',
          'article_id': 'a2',
        },
      ],
      'reason': 'Apply all safe findings at once',
    },
    headers=headers,
  )
  assert r.status_code == 200, r.text
  assert r.json()['data']['applied_count'] == 2

  versions = client.get(f'/api/v1/contracts/{contract_id}/versions', headers=headers).json()['data']['items']
  # Exactly ONE new version holds both edits — not one per suggestion.
  assert len(versions) == 2
  assert 'capped at fees paid' in versions[1]['content']
  assert 'net 30 days' in versions[1]['content']
  assert versions[1]['ai_metadata']['suggestions'][0]['finding_title'] == 'Unlimited liability'


def test_apply_to_structured_contract_keeps_structure_in_sync(authed_client):
  """Applying to a structured article must update BOTH the article body and
  the rendered content; a later save must not revert the AI revision."""
  client, headers = authed_client
  structure = [
    {
      'id': 'art-1',
      'title': 'Liability',
      'body': 'The contractor accepts unlimited liability for damages.',
      'children': [],
      'notes': [],
    },
    {
      'id': 'art-2',
      'title': 'Payment',
      'body': 'Payment is due net 90 days from invoice.',
      'children': [],
      'notes': [],
    },
  ]
  r = client.post(
    '/api/v1/contracts',
    json={'title': 'Structured', 'reference_number': 'AI-STR-1', 'counterparty': 'ACME', 'structure': structure},
    headers=headers,
  )
  assert r.status_code == 200, r.text
  contract_id = r.json()['data']['id']

  apply = client.post(
    f'/api/v1/intelligence/apply-suggestion/{contract_id}',
    json={
      'suggestions': [
        {
          'original_text': structure[0]['body'],
          'suggested_text': 'Liability shall be capped at 100% of fees paid.',
          'finding_title': 'Unlimited liability',
          'severity': 'CRITICAL',
          'article_id': 'art-1',
        }
      ],
      'reason': 'Cap liability',
    },
    headers=headers,
  )
  assert apply.status_code == 200, apply.text
  assert apply.json()['data']['structure'][0]['id'] == 'art-1'
  assert 'Liability shall be capped' in apply.json()['data']['structure'][0]['body']

  versions = client.get(f'/api/v1/contracts/{contract_id}/versions', headers=headers).json()['data']['items']
  assert len(versions) == 2
  new = versions[1]
  # Article body in the structured tree carries the REPLACED text...
  art1 = next(n for n in new['structure'] if n['id'] == 'art-1')
  assert 'Liability shall be capped' in art1['body']
  # ...and the rendered content agrees with the structure.
  assert 'Liability shall be capped' in new['content']
  # AI provenance records before/after per article.
  assert new['ai_metadata']['suggestions'][0]['article_id'] == 'art-1'
  assert new['ai_metadata']['suggestions'][0]['before'] == 'The contractor accepts unlimited liability for damages.'
  assert 'Liability shall be capped' in new['ai_metadata']['suggestions'][0]['after']
  # Original still lives in the immutable previous version.
  previous = versions[0]
  prev_art1 = next(n for n in previous['structure'] if n['id'] == 'art-1')
  assert 'unlimited liability for damages' in prev_art1['body']


def test_apply_all_to_structured_contract_single_version(authed_client):
  """Apply-all on a structured contract lands as ONE version and chains two
  suggestions against the pre-edit bodies (no false stale)."""
  client, headers = authed_client
  structure = [
    {
      'id': 'a1',
      'title': 'Liability',
      'body': 'Party A accepts unlimited liability.',
      'children': [],
      'notes': [],
    },
    {
      'id': 'a2',
      'title': 'Payment',
      'body': 'Payment is due net 90 days from invoice.',
      'children': [],
      'notes': [],
    },
  ]
  r = client.post(
    '/api/v1/contracts',
    json={'title': 'Structured All', 'reference_number': 'AI-STR-2', 'counterparty': 'ACME', 'structure': structure},
    headers=headers,
  )
  contract_id = r.json()['data']['id']

  apply = client.post(
    f'/api/v1/intelligence/apply-suggestion/{contract_id}',
    json={
      'suggestions': [
        {
          'original_text': structure[0]['body'],
          'suggested_text': 'Liability capped at fees paid.',
          'finding_title': 'Unlimited liability',
          'severity': 'CRITICAL',
          'article_id': 'a1',
        },
        {
          'original_text': structure[1]['body'],
          'suggested_text': 'Payment due net 30 days.',
          'finding_title': 'Extended payment terms',
          'severity': 'MEDIUM',
          'article_id': 'a2',
        },
      ],
      'reason': 'Apply all',
    },
    headers=headers,
  )
  assert apply.status_code == 200, apply.text
  assert apply.json()['data']['applied_count'] == 2

  versions = client.get(f'/api/v1/contracts/{contract_id}/versions', headers=headers).json()['data']['items']
  assert len(versions) == 2  # one new version, not two
  new = versions[1]
  a1 = next(n for n in new['structure'] if n['id'] == 'a1')
  a2 = next(n for n in new['structure'] if n['id'] == 'a2')
  assert 'Liability capped' in a1['body']
  assert 'Payment due net 30 days' in a2['body']
  assert 'Liability capped' in new['content']
  assert 'Payment due net 30 days' in new['content']


def test_stale_suggestion_is_rejected_not_applied(authed_client):
  client, headers = authed_client
  contract_id = _create_contract(client, headers, content='Original body text.', ref='AI-STALE-1')
  r = client.post(
    f'/api/v1/intelligence/apply-suggestion/{contract_id}',
    json={
      'suggestions': [
        {
          'original_text': 'Text that no longer exists in the contract',
          'suggested_text': 'Anything',
          'finding_title': 'X',
          'severity': 'LOW',
        }
      ],
      'reason': 'Stale',
    },
    headers=headers,
  )
  assert r.status_code == 409, r.text
  # Nothing was written.
  versions = client.get(f'/api/v1/contracts/{contract_id}/versions', headers=headers).json()['data']['items']
  assert len(versions) == 1
  assert versions[0]['content'] == 'Original body text.'


def test_apply_and_review_are_org_scoped(authed_client):
  """Cross-tenant AI review/apply must be NOT_FOUND (ADR-007)."""
  from tests.test_phase69_hardening import _second_tenant

  client, admin = authed_client
  cross = _second_tenant(client, 'ai-cross')

  contract_id = _create_contract(client, admin, content=RISKY_ARTICLE, ref='AI-SCOPE-1')

  review = client.post(
    f'/api/v1/intelligence/review/{contract_id}/article',
    json={'article_text': RISKY_ARTICLE, 'article_title': 'X'},
    headers=cross,
  )
  assert review.status_code == 404
  assert review.json()['error']['code'] == 'NOT_FOUND'

  apply = client.post(
    f'/api/v1/intelligence/apply-suggestion/{contract_id}',
    json={
      'suggestions': [
        {'original_text': RISKY_ARTICLE, 'suggested_text': 'x', 'finding_title': 'f', 'severity': 'LOW'}
      ],
      'reason': 'cross-tenant',
    },
    headers=cross,
  )
  assert apply.status_code == 404
  assert apply.json()['error']['code'] == 'NOT_FOUND'


def test_unauthenticated_requests_are_refused(authed_client):
  client, _ = authed_client
  contract_id = _create_contract(client, authed_client[1], content=RISKY_ARTICLE, ref='AI-AUTH-1')
  r = client.post(
    f'/api/v1/intelligence/review/{contract_id}/article',
    json={'article_text': RISKY_ARTICLE, 'article_title': 'X'},
  )
  assert r.status_code == 401


def test_diff_endpoint_returns_both_versions(authed_client):
  client, headers = authed_client
  original = 'Base text with unlimited liability.'
  contract_id = _create_contract(client, headers, content=original, ref='AI-DIFF-1')
  client.post(
    f'/api/v1/intelligence/apply-suggestion/{contract_id}',
    json={
      'suggestions': [
        {
          'original_text': original,
          'suggested_text': 'Base text with a liability cap.',
          'finding_title': 'Unlimited liability',
          'severity': 'HIGH',
        }
      ],
      'reason': 'Diff test',
    },
    headers=headers,
  )
  versions = client.get(f'/api/v1/contracts/{contract_id}/versions', headers=headers).json()['data']['items']
  va, vb = versions[0]['id'], versions[1]['id']
  r = client.get(f'/api/v1/intelligence/diff/{contract_id}/{va}/{vb}', headers=headers)
  assert r.status_code == 200, r.text
  data = r.json()['data']
  assert data['version_a']['content'] == original
  assert 'liability cap' in data['version_b']['content']

  # Unknown version id is NOT_FOUND.
  missing = client.get(f'/api/v1/intelligence/diff/{contract_id}/{va}/nope', headers=headers)
  assert missing.status_code == 404


def test_article_review_does_not_repeat_contract_wide_gaps(authed_client):
  """Per-article review must NEVER re-broadcast contract-wide absence gaps
  (governing law, confidentiality) — those belong to the full-contract review."""
  client, headers = authed_client
  contract_text = (
    'This agreement shall be governed by the laws of the State of Delaware. '
    'The parties shall keep all shared information confidential. '
    'Either party may terminate this agreement upon 60 days written notice.'
  )
  contract_id = _create_contract(client, headers, content=contract_text, ref='AI-REP-1')

  articles = [
    ('Article A', 'The contractor shall deliver the software milestones on time.'),
    ('Article B', 'The client shall pay the contractor net 30 days from invoice.'),
    ('Article C', 'Either party may terminate this agreement upon 60 days written notice.'),
  ]
  for title, body in articles:
    r = client.post(
      f'/api/v1/intelligence/review/{contract_id}/article',
      json={'article_text': body, 'article_title': title},
      headers=headers,
    )
    assert r.status_code == 200, r.text
    titles = {f['title'] for f in r.json()['data']['findings']}
    # Whether or not the article mentions them, contract-scoped absence is the
    # full-contract review's job — never per-article.
    assert 'Governing law not specified' not in titles
    assert 'Confidentiality not specified' not in titles


def test_full_contract_review_still_raises_contract_wide_gaps(authed_client):
  """The full-contract review keeps contract-scoped absence rules."""
  client, headers = authed_client
  contract_id = _create_contract(
    client, headers,
    content='The contractor delivers work. The client pays on invoice.',
    ref='AI-GAP-1',
  )
  r = client.get(f'/api/v1/intelligence/review/{contract_id}?provider=rules', headers=headers)
  assert r.status_code == 200, r.text
  titles = [f['title'] for f in r.json()['data']['findings']]
  assert 'Governing law not specified' in titles
  assert 'Confidentiality not specified' in titles
  # And they appear exactly once each.
  assert titles.count('Governing law not specified') == 1
  assert titles.count('Confidentiality not specified') == 1
