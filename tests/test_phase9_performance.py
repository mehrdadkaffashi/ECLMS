"""Phase 9.8: list bounds, totals, vector-index eviction, alert cap."""

from __future__ import annotations

from backend.modules.intelligence.domain.semantic import IndexedDocument, InMemoryVectorIndex, embed


def test_finance_list_limit_is_clamped(authed_client):
  client, headers = authed_client
  res = client.get('/api/v1/finances/commitments?limit=999999999', headers=headers)
  data = res.json()['data']
  assert data['limit'] == 200
  assert 'total' in data
  assert data['offset'] == 0


def test_finance_payments_list_limit_is_clamped(authed_client):
  client, headers = authed_client
  res = client.get('/api/v1/finances/payments?limit=9999', headers=headers)
  data = res.json()['data']
  assert data['limit'] == 200
  assert 'total' in data


def test_identity_users_list_is_bounded(authed_client):
  client, headers = authed_client
  res = client.get('/api/v1/identity/users?limit=9999', headers=headers)
  data = res.json()['data']
  assert data['limit'] == 200
  assert data['total'] >= 1
  assert 'admin' in {u['username'] for u in data['items']}


def test_workflow_list_includes_total(authed_client):
  client, headers = authed_client
  res = client.get('/api/v1/workflows?limit=9999', headers=headers)
  data = res.json()['data']
  assert data['limit'] == 200
  assert 'total' in data


def test_obligation_list_includes_total(authed_client):
  client, headers = authed_client
  res = client.get('/api/v1/obligations?limit=9999', headers=headers)
  data = res.json()['data']
  assert data['limit'] == 200
  assert 'total' in data


def test_alerts_endpoint_is_bounded(authed_client):
  client, headers = authed_client
  res = client.get('/api/v1/intelligence/alerts?horizon_days=9999', headers=headers)
  assert res.json()['success'] is True
  data = res.json()['data']
  assert data['total'] == len(data['alerts'])
  assert data['total'] <= 100


def test_vector_index_evicts_oldest_when_full():
  index = InMemoryVectorIndex(max_documents=2)
  for i in range(3):
    index.upsert(
      IndexedDocument(
        document_id=f'd{i}',
        contract_id=f'c{i}',
        title=f'Doc {i}',
        text=f'token{i} unique content',
        organization_id='org-a',
        vector=embed(f'token{i} unique content'),
      )
    )
  assert index.size == 2
  assert index.search('token0', organization_id='org-a') == []
  assert index.search('token2', organization_id='org-a')[0]['document_id'] == 'd2'
