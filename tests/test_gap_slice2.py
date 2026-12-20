"""Tests for Gap Slice 2: parent-child amendments and ADR-008 typed HTTP error statuses."""

from fastapi.testclient import TestClient

from backend.main import app


def _login(client: TestClient, username: str, password: str) -> dict[str, str]:
  res = client.post('/api/v1/identity/auth/login', json={'username': username, 'password': password})
  assert res.status_code == 200 and res.json()['success'] is True
  return {'Authorization': f"Bearer {res.json()['data']['access_token']}"}


def test_amendment_creates_linked_child_and_adr008_statuses():
  with TestClient(app) as client:
    admin_headers = _login(client, 'admin', 'admin')

    # Parent contract created & transitioned to ACTIVE.
    created = client.post(
      '/api/v1/contracts',
      json={'title': 'Master Services', 'reference_number': 'CNT-AMD-1', 'counterparty': 'Vendor Z', 'content': 'Original body'},
      headers=admin_headers,
    )
    parent_id = created.json()['data']['id']

    a1 = client.post(f'/api/v1/contracts/{parent_id}/amendment', headers=admin_headers)
    assert a1.status_code == 200
    assert a1.json()['data']['reference_number'] == 'CNT-AMD-1-A1'
    assert f'amendment-of:{parent_id}' in a1.json()['data']['tags']

    a2 = client.post(f'/api/v1/contracts/{parent_id}/amendment', headers=admin_headers)
    assert a2.status_code == 200
    assert a2.json()['data']['reference_number'] == 'CNT-AMD-1-A2'

    # Parent stays untouched.
    parent = client.get(f'/api/v1/contracts/{parent_id}', headers=admin_headers).json()['data']
    assert parent['reference_number'] == 'CNT-AMD-1'

    # ADR-008: routes now return proper 4xx instead of HTTP 200 err().
    bad_export = client.get(f'/api/v1/contracts/{parent_id}/export?format=xml', headers=admin_headers)
    assert bad_export.status_code == 422
    assert bad_export.json()['error']['code'] == 'INVALID_FORMAT'

    bad_conn = client.post('/api/v1/integration/connectors/does-not-exist/sync', headers=admin_headers)
    assert bad_conn.status_code == 404

    empty_csv = client.post('/api/v1/import/contracts', content=b'   ', headers=admin_headers)
    assert empty_csv.status_code == 400

    client.cookies.clear()
    missing_refresh = client.post('/api/v1/identity/auth/refresh')
    assert missing_refresh.status_code == 401
