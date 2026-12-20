"""Regression tests for Phase 2 Slice 2 API additions."""


def test_contract_dates_round_trip_and_validation(authed_client):
  client, headers = authed_client
  bad = client.post(
    '/api/v1/contracts',
    json={
      'title': 'Bad Dates',
      'reference_number': 'DATE-BAD-1',
      'counterparty': 'Acme',
      'effective_date': '2027-06-01T00:00:00Z',
      'expiry_date': '2027-01-01T00:00:00Z',
    },
    headers=headers,
  )
  assert bad.status_code == 422, bad.text

  created = client.post(
    '/api/v1/contracts',
    json={
      'title': 'Dated Contract',
      'reference_number': 'DATE-OK-1',
      'counterparty': 'Acme',
      'effective_date': '2027-01-01T00:00:00Z',
      'expiry_date': '2027-12-31T00:00:00Z',
    },
    headers=headers,
  )
  assert created.status_code == 200, created.text
  cid = created.json()['data']['id']

  detail = client.get(f'/api/v1/contracts/{cid}', headers=headers).json()['data']
  assert detail['effective_date'].startswith('2027-01-01')
  assert detail['expiry_date'].startswith('2027-12-31')

  listed = client.get('/api/v1/contracts', headers=headers).json()['data']['items']
  match = next(item for item in listed if item['id'] == cid)
  assert match['expiry_date'].startswith('2027-12-31')


def test_contract_workflow_lookup_and_filtered_workflow_count(authed_client):
  client, headers = authed_client
  cid = client.post(
    '/api/v1/contracts',
    json={'title': 'WF Lookup', 'reference_number': 'WF-LK-1', 'counterparty': 'Acme'},
    headers=headers,
  ).json()['data']['id']

  before = client.get(f'/api/v1/contracts/{cid}/workflow', headers=headers)
  assert before.status_code == 200, before.text
  assert before.json()['data']['workflow'] is None

  started = client.post(
    '/api/v1/workflows/start',
    json={'contract_id': cid, 'definition_id': 'contract-approval'},
    headers=headers,
  )
  assert started.status_code == 200, started.text
  wf_id = started.json()['data']['id']

  after = client.get(f'/api/v1/contracts/{cid}/workflow', headers=headers)
  assert after.status_code == 200, after.text
  assert after.json()['data']['workflow']['id'] == wf_id

  paused = client.get('/api/v1/workflows?status=PAUSED', headers=headers).json()['data']
  assert paused['total'] == 0
  running = client.get('/api/v1/workflows?status=RUNNING', headers=headers).json()['data']
  assert running['total'] >= 1
