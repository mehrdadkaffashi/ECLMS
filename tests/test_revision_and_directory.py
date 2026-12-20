"""Regression tests for workflow Return for Revision and colleague directory."""

from fastapi.testclient import TestClient

from backend.main import app


def _login(client: TestClient, username: str, password: str) -> dict[str, str]:
  res = client.post('/api/v1/identity/auth/login', json={'username': username, 'password': password})
  assert res.status_code == 200 and res.json()['success'] is True
  return {'Authorization': f"Bearer {res.json()['data']['access_token']}"}


def test_workflow_return_for_revision_and_resubmit():
  with TestClient(app) as client:
    admin_headers = _login(client, 'admin', 'admin')
    client.post(
      '/api/v1/identity/users',
      json={
        'username': 'rev-mgr',
        'email': 'rev-mgr@eclms.local',
        'full_name': 'Revision Manager',
        'password': 'password123',
        'role': 'CONTRACT_MANAGER',
      },
      headers=admin_headers,
    )
    mgr_headers = _login(client, 'rev-mgr', 'password123')

    # Non-admin colleague directory works with contract.read and omits emails.
    dir_res = client.get('/api/v1/identity/directory', headers=mgr_headers)
    assert dir_res.status_code == 200
    items = dir_res.json()['data']['items']
    assert any(item['username'] == 'rev-mgr' for item in items)
    assert all('email' not in item for item in items)

    created = client.post(
      '/api/v1/contracts',
      json={'title': 'SLA Draft', 'reference_number': 'CNT-REV-001', 'counterparty': 'Vendor A'},
      headers=mgr_headers,
    )
    contract_id = created.json()['data']['id']

    started = client.post(
      '/api/v1/workflows/start',
      json={'contract_id': contract_id, 'definition_id': 'contract-approval'},
      headers=mgr_headers,
    )
    assert started.status_code == 200
    wf_id = started.json()['data']['id']

    returned = client.post(
      f'/api/v1/workflows/{wf_id}/transition',
      json={'decision': 'RETURN', 'comment': 'Please clarify indemnity cap.'},
      headers=mgr_headers,
    )
    assert returned.status_code == 200
    assert returned.json()['data']['status'] == 'REVISION_REQUIRED'

    contract = client.get(f'/api/v1/contracts/{contract_id}', headers=mgr_headers).json()['data']
    assert contract['state'] == 'REVISION_REQUIRED'

    # Resubmitting by starting a new workflow succeeds cleanly.
    restarted = client.post(
      '/api/v1/workflows/start',
      json={'contract_id': contract_id, 'definition_id': 'contract-approval'},
      headers=mgr_headers,
    )
    assert restarted.status_code == 200
    assert restarted.json()['data']['status'] == 'RUNNING'
