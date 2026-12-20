"""Tests for Gap Slice 1: Guarantee lifecycle transitions, Wet-ink PDF execution, and Clause Library."""

from fastapi.testclient import TestClient

from backend.main import app


def _login(client: TestClient, username: str, password: str) -> dict[str, str]:
  res = client.post('/api/v1/identity/auth/login', json={'username': username, 'password': password})
  assert res.status_code == 200 and res.json()['success'] is True
  return {'Authorization': f"Bearer {res.json()['data']['access_token']}"}


def test_guarantee_lifecycle_wet_ink_and_clause_library():
  with TestClient(app) as client:
    admin_headers = _login(client, 'admin', 'admin')

    # 1. Clause Library: Legal/Admin can create mandatory & locked clauses; Viewer cannot.
    client.post(
      '/api/v1/identity/users',
      json={'username': 'gap-viewer', 'email': 'gv@eclms.local', 'full_name': 'Gap Viewer', 'password': 'password123', 'role': 'VIEWER'},
      headers=admin_headers,
    )
    viewer_headers = _login(client, 'gap-viewer', 'password123')

    forbidden_clause = client.post(
      '/api/v1/contracts/clauses',
      json={'title': 'Governing Law', 'category': 'LEGAL', 'body': 'Laws of Iran.', 'is_mandatory': True, 'is_locked': True},
      headers=viewer_headers,
    )
    assert forbidden_clause.status_code == 403

    created_clause = client.post(
      '/api/v1/contracts/clauses',
      json={'title': 'Governing Law', 'category': 'LEGAL', 'body': 'Laws of Iran.', 'is_mandatory': True, 'is_locked': True},
      headers=admin_headers,
    )
    assert created_clause.status_code == 200
    clause_id = created_clause.json()['data']['id']
    assert created_clause.json()['data']['is_locked'] is True

    listed_clauses = client.get('/api/v1/contracts/clauses', headers=viewer_headers)
    assert listed_clauses.status_code == 200
    assert any(c['id'] == clause_id for c in listed_clauses.json()['data']['items'])

    # 2. Contract + Guarantee lifecycle transitions.
    contract_res = client.post(
      '/api/v1/contracts',
      json={'title': 'EPC Substation', 'reference_number': 'CNT-GAP-001', 'counterparty': 'PowerGrid Co'},
      headers=admin_headers,
    )
    contract_id = contract_res.json()['data']['id']

    g_res = client.post(
      f'/api/v1/contracts/{contract_id}/guarantees',
      json={
        'guarantee_type': 'performance',
        'direction': 'RECEIVED',
        'amount': 500000000,
        'currency': 'IRR',
        'issuer': 'Bank Melli',
        'beneficiary': 'ECLMS Corp',
        'serial_number': 'BG-2026-88',
        'valid_from': '2026-01-01',
        'expires_on': '2026-12-31',
      },
      headers=admin_headers,
    )
    assert g_res.status_code == 200
    g_id = g_res.json()['data']['id']

    ext = client.post(
      f'/api/v1/contracts/guarantees/{g_id}/transition',
      json={'new_state': 'EXTENDED', 'new_expires_on': '2027-06-30'},
      headers=admin_headers,
    )
    assert ext.status_code == 200
    assert ext.json()['data']['state'] == 'EXTENDED'
    assert ext.json()['data']['expires_on'] == '2027-06-30'

    rel = client.post(
      f'/api/v1/contracts/guarantees/{g_id}/transition',
      json={'new_state': 'RELEASED'},
      headers=admin_headers,
    )
    assert rel.status_code == 200
    assert rel.json()['data']['state'] == 'RELEASED'

    # 3. Wet-ink signed PDF upload transitions APPROVED -> EXECUTED -> ACTIVE.
    client.post(f'/api/v1/contracts/{contract_id}/transition', json={'new_state': 'SUBMITTED'}, headers=admin_headers)
    client.post(f'/api/v1/contracts/{contract_id}/transition', json={'new_state': 'UNDER_REVIEW'}, headers=admin_headers)
    client.post(f'/api/v1/contracts/{contract_id}/transition', json={'new_state': 'APPROVED'}, headers=admin_headers)

    wet_ink = client.post(
      f'/api/v1/contracts/{contract_id}/signature/wet-ink',
      data={'notes': 'Signed at Tehran HQ'},
      files={'file': ('signed.pdf', b'%PDF-1.4\n%wet-ink\n', 'application/pdf')},
      headers=admin_headers,
    )
    assert wet_ink.status_code == 200
    assert wet_ink.json()['data']['package']['provider'] == 'wet-ink'
    assert wet_ink.json()['data']['package']['status'] == 'SIGNED'
    assert wet_ink.json()['data']['state'] == 'ACTIVE'

    del_clause = client.delete(f'/api/v1/contracts/clauses/{clause_id}', headers=admin_headers)
    assert del_clause.status_code == 200
