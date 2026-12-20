"""Regression test for org-scoped guarantees list endpoint."""


def test_list_org_guarantees_returns_single_org_results(authed_client):
  client, headers = authed_client
  cid = client.post(
    '/api/v1/contracts',
    json={'title': 'Bonded Contract', 'reference_number': 'GR-ORG-1', 'counterparty': 'BankCo'},
    headers=headers,
  ).json()['data']['id']

  created = client.post(
    f'/api/v1/contracts/{cid}/guarantees',
    json={
      'guarantee_type': 'performance',
      'direction': 'RECEIVED',
      'amount': 500000,
      'currency': 'IRR',
      'issuer': 'National Bank',
      'beneficiary': 'Demo Org',
      'serial_number': 'SN-GR-ORG-1',
      'valid_from': '2026-01-01',
      'expires_on': '2027-01-01',
    },
    headers=headers,
  )
  assert created.status_code == 200, created.text

  listed = client.get('/api/v1/contracts/guarantees', headers=headers)
  assert listed.status_code == 200, listed.text
  items = listed.json()['data']['items']
  assert any(item['serial_number'] == 'SN-GR-ORG-1' for item in items)
