"""Tests for V1 roles and self-service contract intake requests."""

from fastapi.testclient import TestClient

from backend.main import app


def _login(client: TestClient, username: str, password: str) -> dict[str, str]:
  res = client.post('/api/v1/identity/auth/login', json={'username': username, 'password': password})
  assert res.status_code == 200 and res.json()['success'] is True
  return {'Authorization': f"Bearer {res.json()['data']['access_token']}"}


def _create_user(client: TestClient, admin_headers: dict[str, str], username: str, role: str) -> None:
  res = client.post(
    '/api/v1/identity/users',
    json={
      'username': username,
      'email': f'{username}@eclms.local',
      'full_name': f'User {username}',
      'password': 'password123',
      'role': role,
    },
    headers=admin_headers,
  )
  assert res.status_code == 200 and res.json()['success'] is True


def test_v1_roles_are_seeded():
  with TestClient(app) as client:
    admin_headers = _login(client, 'admin', 'admin')
    roles_res = client.get('/api/v1/identity/roles', headers=admin_headers)
    assert roles_res.status_code == 200
    role_names = {role['name'] for role in roles_res.json()['data']['roles']}
    assert {'CONTRACT_REQUESTER', 'TECHNICAL_REVIEWER', 'COMPLIANCE', 'AUDITOR'} <= role_names


def test_contract_request_intake_triage_and_conversion():
  with TestClient(app) as client:
    admin_headers = _login(client, 'admin', 'admin')
    _create_user(client, admin_headers, 'req-one', 'CONTRACT_REQUESTER')
    _create_user(client, admin_headers, 'req-two', 'CONTRACT_REQUESTER')
    _create_user(client, admin_headers, 'req-mgr', 'CONTRACT_MANAGER')

    req1_headers = _login(client, 'req-one', 'password123')
    req2_headers = _login(client, 'req-two', 'password123')
    mgr_headers = _login(client, 'req-mgr', 'password123')

    # Invalid file extension rejected cleanly.
    bad = client.post(
      '/api/v1/contracts/requests',
      data={'title': 'Bad Upload', 'counterparty': 'Vendor X'},
      files={'file': ('notes.txt', b'hello world', 'text/plain')},
      headers=req1_headers,
    )
    assert bad.status_code == 422

    # Requester submits a request with a valid DOCX header.
    docx_bytes = b'PK\x03\x04fake-docx-content'
    created = client.post(
      '/api/v1/contracts/requests',
      data={
        'title': 'Network Maintenance Agreement',
        'counterparty': 'Pars Telecom',
        'department': 'IT',
        'contract_type': 'SERVICE',
        'estimated_value': '250000000',
        'currency': 'IRR',
        'desired_effective_date': '2026-04-01',
        'desired_expiry_date': '2027-03-31',
        'urgency': 'HIGH',
        'justification': 'Annual core network support.',
      },
      files={'file': ('scope.docx', docx_bytes, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')},
      headers=req1_headers,
    )
    assert created.status_code == 200
    body = created.json()['data']
    request_id = body['id']
    assert body['request_number'].startswith('REQ-')
    assert body['has_attachment'] is True
    assert body['attachment_name'] == 'scope.docx'
    assert body['status'] == 'SUBMITTED'

    # Second requester cannot see or download first requester's request.
    other_list = client.get('/api/v1/contracts/requests', headers=req2_headers)
    assert other_list.status_code == 200
    assert all(item['id'] != request_id for item in other_list.json()['data']['items'])

    forbidden_get = client.get(f'/api/v1/contracts/requests/{request_id}', headers=req2_headers)
    assert forbidden_get.status_code == 403

    forbidden_triage = client.post(
      f'/api/v1/contracts/requests/{request_id}/triage',
      json={'status': 'IN_TRIAGE'},
      headers=req1_headers,
    )
    assert forbidden_triage.status_code == 403

    # Manager sees request, downloads attachment, triages, and converts to a linked contract.
    mgr_list = client.get('/api/v1/contracts/requests', headers=mgr_headers)
    assert mgr_list.status_code == 200
    assert mgr_list.json()['data']['can_triage'] is True
    assert any(item['id'] == request_id for item in mgr_list.json()['data']['items'])

    dl = client.get(f'/api/v1/contracts/requests/{request_id}/attachment', headers=mgr_headers)
    assert dl.status_code == 200
    assert dl.content == docx_bytes
    assert dl.headers.get('x-content-type-options') == 'nosniff'

    triaged = client.post(
      f'/api/v1/contracts/requests/{request_id}/triage',
      json={'status': 'IN_TRIAGE', 'triage_notes': 'Assigned for legal intake.'},
      headers=mgr_headers,
    )
    assert triaged.status_code == 200
    assert triaged.json()['data']['status'] == 'IN_TRIAGE'

    converted = client.post(
      f'/api/v1/contracts/requests/{request_id}/convert',
      json={'triage_notes': 'Launched draft contract.'},
      headers=mgr_headers,
    )
    assert converted.status_code == 200
    conv_data = converted.json()['data']
    assert conv_data['request']['status'] == 'CONVERTED'
    contract_id = conv_data['contract']['id']
    assert conv_data['request']['linked_contract_id'] == contract_id
    assert conv_data['contract']['reference_number'].startswith('CNT-')

    # Linked contract actually exists and preserves dates.
    contract_res = client.get(f'/api/v1/contracts/{contract_id}', headers=mgr_headers)
    assert contract_res.status_code == 200
    assert contract_res.json()['data']['title'] == 'Network Maintenance Agreement'
    assert contract_res.json()['data']['effective_date'].startswith('2026-04-01')

    # Double conversion rejected.
    dup = client.post(f'/api/v1/contracts/requests/{request_id}/convert', json={}, headers=mgr_headers)
    assert dup.status_code == 409
