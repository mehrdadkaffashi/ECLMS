"""Tests for the ABAC-protected demo contract route (/contracts/{id}/abac-demo).

The demo ABAC policy ('contract-read-owner', registered in CommonModule)
allows the 'contract:read' action only for the contract's owner.  RBAC only
proves the user holds ``contract.read``; the ABAC engine additionally requires
ownership.  So an authenticated VIEWER with read permission is denied, while
the owner (admin) is granted.
"""

from fastapi.testclient import TestClient

from backend.main import app


def _create_contract(client, headers) -> str:
  r = client.post(
    '/api/v1/contracts',
    json={'title': 'ABAC Demo', 'reference_number': 'ABAC-1', 'counterparty': 'ACME'},
    headers=headers,
  )
  assert r.status_code == 200, r.text
  return r.json()['data']['id']


def test_owner_is_granted_by_abac(authed_client):
  client, admin_headers = authed_client
  contract_id = _create_contract(client, admin_headers)

  r = client.get(f'/api/v1/contracts/{contract_id}/abac-demo', headers=admin_headers)
  assert r.status_code == 200, r.text
  body = r.json()
  assert body['success'] is True
  assert body['data']['access'] == 'granted_by_abac'
  assert body['data']['contract']['owner_id']


def test_non_owner_viewer_is_denied_by_abac(authed_client):
  client, admin_headers = authed_client
  contract_id = _create_contract(client, admin_headers)

  # Create a VIEWER user with contract.read (but not owner of the contract).
  create = client.post(
    '/api/v1/identity/users',
    json={'username': 'viewer1', 'email': 'viewer1@eclms.local', 'full_name': 'Viewer One', 'password': 'viewerpass', 'role': 'VIEWER'},
    headers=admin_headers,
  )
  assert create.status_code == 200, create.text

  login = client.post('/api/v1/identity/auth/login', json={'username': 'viewer1', 'password': 'viewerpass'})
  viewer_headers = {'Authorization': f"Bearer {login.json()['data']['access_token']}"}

  # VIEWER passes the RBAC check (has contract.read) but the ABAC policy
  # denies the read because they are not the owner.
  r = client.get(f'/api/v1/contracts/{contract_id}/abac-demo', headers=viewer_headers)
  assert r.status_code == 403, r.text
  body = r.json()
  assert body['success'] is False
  assert body['error']['code'] == 'FORBIDDEN'


def test_abac_demo_requires_authentication():
  with TestClient(app) as client:
    r = client.get('/api/v1/contracts/unknown/abac-demo')
    assert r.json()['error']['code'] == 'UNAUTHORIZED'


def test_abac_demo_disabled_in_production(authed_client, monkeypatch):
  from backend.config import get_settings

  client, admin_headers = authed_client
  contract_id = _create_contract(client, admin_headers)
  monkeypatch.setattr(get_settings(), 'environment', 'production')

  r = client.get(f'/api/v1/contracts/{contract_id}/abac-demo', headers=admin_headers)
  assert r.status_code == 404, r.text
  assert r.json()['success'] is False


def test_list_contracts_remains_available_in_production(authed_client, monkeypatch):
  from backend.config import get_settings

  client, admin_headers = authed_client
  _create_contract(client, admin_headers)
  monkeypatch.setattr(get_settings(), 'environment', 'production')

  r = client.get('/api/v1/contracts', headers=admin_headers)
  assert r.status_code == 200, r.text
  assert r.json()['success'] is True


def test_identity_guardrails_return_403_instead_of_500(authed_client):
  client, admin_headers = authed_client
  me = client.get('/api/v1/identity/auth/me', headers=admin_headers).json()['data']

  r_role = client.put('/api/v1/identity/roles/ADMIN/permissions', json={'permissions': []}, headers=admin_headers)
  assert r_role.status_code == 403, r_role.text
  assert r_role.json()['error']['code'] == 'ROLE_PROTECTED'

  r_status = client.post(f"/api/v1/identity/users/{me['id']}/status", json={'is_active': False}, headers=admin_headers)
  assert r_status.status_code == 403, r_status.text
  assert r_status.json()['error']['code'] == 'SELF_DEACTIVATION'

  r_del = client.delete(f"/api/v1/identity/users/{me['id']}", headers=admin_headers)
  assert r_del.status_code == 403, r_del.text
  assert r_del.json()['error']['code'] == 'SELF_DEACTIVATION'

  r_demote = client.put(f"/api/v1/identity/users/{me['id']}/roles", json={'roles': ['VIEWER']}, headers=admin_headers)
  assert r_demote.status_code == 403, r_demote.text
  assert r_demote.json()['error']['code'] == 'SELF_DEMOTION'


def test_cookie_refresh_and_logout_accept_empty_body(authed_client):
  client, admin_headers = authed_client
  r_refresh = client.post('/api/v1/identity/auth/refresh')
  assert r_refresh.status_code == 200, r_refresh.text
  assert r_refresh.json()['success'] is True

  r_logout = client.post('/api/v1/identity/auth/logout', headers=admin_headers)
  assert r_logout.status_code == 200, r_logout.text
  assert r_logout.json()['success'] is True
