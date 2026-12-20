"""Regression tests for Phase 3 Slice 1: merge_feedback structure sync and AI multi-edit chaining."""


def test_merge_feedback_clears_stale_structure(authed_client):
  client, headers = authed_client
  created = client.post(
    '/api/v1/contracts',
    json={
      'title': 'Structured Contract',
      'reference_number': 'STR-MERGE-1',
      'counterparty': 'Acme',
      'structure': [{'id': 'art-1', 'title': 'Article 1', 'body': '<p>Old term 30 days</p>', 'children': []}],
    },
    headers=headers,
  )
  assert created.status_code == 200, created.text
  cid = created.json()['data']['id']
  version_id = client.get(f'/api/v1/contracts/{cid}/versions', headers=headers).json()['data']['items'][-1]['id']

  fb = client.post(
    f'/api/v1/contracts/{cid}/feedback',
    json={'version_id': version_id, 'reviewer_role': 'LEGAL', 'kind': 'SUGGESTION', 'body': 'Extend notice to 60 days'},
    headers=headers,
  )
  assert fb.status_code == 200, fb.text
  fb_id = fb.json()['data']['id']

  merged = client.post(
    f'/api/v1/contracts/{cid}/feedback/{fb_id}/merge',
    json={'new_content': '<p>New term 60 days</p>'},
    headers=headers,
  )
  assert merged.status_code == 200, merged.text

  versions = client.get(f'/api/v1/contracts/{cid}/versions', headers=headers).json()['data']['items']
  active = next(item for item in versions if item['is_active'])
  assert 'New term 60 days' in (active['content'] or '')
  assert active.get('structure') == []


def test_apply_ai_suggestions_chains_multiple_edits_on_same_article(authed_client):
  client, headers = authed_client
  created = client.post(
    '/api/v1/contracts',
    json={
      'title': 'Multi Edit AI',
      'reference_number': 'AI-CHAIN-1',
      'counterparty': 'Acme',
      'structure': [{'id': 'art-1', 'title': 'Article 1', 'body': '<p>Payment in 10 days. Penalty is 50 percent.</p>', 'children': []}],
    },
    headers=headers,
  )
  assert created.status_code == 200, created.text
  cid = created.json()['data']['id']

  applied = client.post(
    f'/api/v1/intelligence/apply-suggestion/{cid}',
    json={
      'reason': 'Apply both revisions',
      'suggestions': [
        {
          'finding_title': 'Payment window',
          'severity': 'MEDIUM',
          'article_id': 'art-1',
          'original_text': 'Payment in 10 days.',
          'suggested_text': 'Payment in 30 days.',
        },
        {
          'finding_title': 'Penalty cap',
          'severity': 'HIGH',
          'article_id': 'art-1',
          'original_text': 'Penalty is 50 percent.',
          'suggested_text': 'Penalty is 10 percent.',
        },
      ],
    },
    headers=headers,
  )
  assert applied.status_code == 200, applied.text
  body = applied.json()['data']['structure'][0]['body']
  assert 'Payment in 30 days.' in body
  assert 'Penalty is 10 percent.' in body
