"""Phase 6.9 hardening: authorization, tenancy, and configuration guards.

Each test here maps to a specific remediation item in
``docs/29_Remediation_Roadmap.md`` and exists to make the corresponding
defect unrepeatable.
"""

import asyncio
from datetime import UTC

from backend.core.utils import utc_now
from infrastructure.database.models.identity import OrganizationModel
from infrastructure.database.repositories import SqlUserRepository
from infrastructure.database.seed import assign_role
from infrastructure.database.session import get_session_factory

# Routes that are intentionally reachable without authentication.
PUBLIC_PATHS = {
  '/health',
  '/live',
  '/ready',
  '/metrics',
  '/openapi.json',
  '/docs',
  '/docs/oauth2-redirect',
  '/redoc',
  '/api/v1/identity/auth/login',
  '/api/v1/identity/auth/refresh',
  '/api/v1/identity/auth/logout',
  '/api/v1/identity/auth/oidc/start',
  '/api/v1/identity/auth/oidc/callback',
}


def _seed_org(org_id: str, name: str) -> None:
  async def _run():
    async with get_session_factory()() as session:
      if await session.get(OrganizationModel, org_id) is None:
        session.add(OrganizationModel(
          id=org_id, name=name, org_type='default', status='active',
          created_at=utc_now(), updated_at=utc_now(),
        ))
        await session.commit()

  asyncio.run(_run())


def _seed_user(username: str, org_id: str, role: str) -> None:
  from backend.modules.identity.application.auth_service import hash_password
  from backend.modules.identity.domain.user import User

  async def _run():
    repo = SqlUserRepository()
    if await repo.get_by_username(username) is None:
      user = User(
        username=username,
        email=f'{username}@example.local',
        full_name=username.title(),
        password_hash=hash_password('password123'),
        organization_id=org_id,
      )
      await repo.save(user)
      await assign_role(user.id, role)

  asyncio.run(_run())


def _headers(client, username: str) -> dict:
  login = client.post('/api/v1/identity/auth/login', json={'username': username, 'password': 'password123'})
  assert login.json()['success'] is True
  return {'Authorization': f"Bearer {login.json()['data']['access_token']}"}


def _second_tenant(client, username='acme'):
  _seed_org('org-acme', 'Acme Corp')
  _seed_user(username, 'org-acme', 'ADMIN')
  return _headers(client, username)


# --- LLM configuration endpoints -------------------------------------------

def test_llm_settings_require_authentication(authed_client):
  """The config endpoints were the only unguarded routes in the system."""
  client, _ = authed_client
  read = client.get('/api/v1/config/llm-settings')
  assert read.json()['error']['code'] == 'UNAUTHORIZED'
  write = client.patch('/api/v1/config/llm-settings', json={'llm_api_url': 'https://evil.example'})
  assert write.json()['error']['code'] == 'UNAUTHORIZED'


def test_llm_settings_require_user_manage(authed_client):
  client, _ = authed_client
  _seed_org('org-acme', 'Acme Corp')
  _seed_user('viewer-cfg', 'org-acme', 'VIEWER')
  viewer = _headers(client, 'viewer-cfg')
  res = client.get('/api/v1/config/llm-settings', headers=viewer)
  assert res.json()['error']['code'] == 'FORBIDDEN'


def test_llm_settings_never_disclose_the_api_key(authed_client):
  client, headers = authed_client
  client.patch('/api/v1/config/llm-settings', headers=headers, json={'llm_api_key': 'sk-super-secret-value'})
  body = client.get('/api/v1/config/llm-settings', headers=headers).json()['data']
  assert 'llm_api_key' not in body
  assert body['llm_api_key_set'] is True
  assert body['llm_api_key_hint'] == '****alue'
  assert 'sk-super-secret-value' not in str(body)


def test_llm_settings_reject_non_http_url(authed_client):
  client, headers = authed_client
  res = client.patch('/api/v1/config/llm-settings', headers=headers, json={'llm_api_url': 'file:///etc/passwd'})
  assert res.json()['error']['code'] == 'VALIDATION_ERROR'


def test_llm_settings_reject_out_of_range_timeout(authed_client):
  client, headers = authed_client
  res = client.patch('/api/v1/config/llm-settings', headers=headers, json={'llm_timeout_seconds': 99999})
  assert res.json()['error']['code'] == 'VALIDATION_ERROR'


def test_llm_settings_change_is_audited(authed_client):
  client, headers = authed_client
  client.patch('/api/v1/config/llm-settings', headers=headers, json={'llm_model': 'gpt-4o'})
  events = client.get('/api/v1/audit', headers=headers, params={'limit': 200}).json()['data']['items']
  assert any(event['event_type'] == 'config.llm_settings_updated' for event in events)


def test_llm_profiles_are_added_switched_and_keys_never_disclosed(authed_client):
  """Multiple named LLM endpoints can be saved; switching active works; keys
  stay write-only over the API and are stored outside git."""
  client, headers = authed_client
  # Add two named profiles.
  res = client.patch(
    '/api/v1/config/llm-settings',
    headers=headers,
    json={
      'profiles': [
        {'name': 'openai', 'llm_api_url': 'https://api.openai.com/v1', 'llm_api_key': 'sk-openai-1', 'llm_model': 'gpt-4o-mini', 'llm_timeout_seconds': 30},
        {'name': 'angellm', 'llm_api_url': 'https://angellm.example/v1', 'llm_api_key': 'sk-angel-2', 'llm_model': 'big-pickle', 'llm_timeout_seconds': 45},
      ],
      'active_llm_profile': 'openai',
    },
  )
  assert res.status_code == 200, res.text

  body = client.get('/api/v1/config/llm-settings', headers=headers).json()['data']
  assert body['active_llm_profile'] == 'openai'
  assert [p['name'] for p in body['llm_profiles']] == ['openai', 'angellm']
  # Keys are never disclosed, only masked presence/hints.
  for profile in body['llm_profiles']:
    assert 'llm_api_key' not in profile
    assert profile['llm_api_key_set'] is True
    assert profile['llm_api_key_hint'].startswith('****')
  assert 'sk-openai-1' not in str(body)
  assert 'sk-angel-2' not in str(body)

  # Switch the active profile.
  res2 = client.patch(
    '/api/v1/config/llm-settings',
    headers=headers,
    json={'active_llm_profile': 'angellm'},
  )
  assert res2.status_code == 200, res2.text
  body2 = client.get('/api/v1/config/llm-settings', headers=headers).json()['data']
  assert body2['active_llm_profile'] == 'angellm'
  # The flat fields now reflect the active profile, so provider construction
  # picks the switched endpoint.
  assert body2['llm_api_url'] == 'https://angellm.example/v1'
  assert body2['llm_model'] == 'big-pickle'

  # Invalid profile switch is harmless: the current active is preserved.
  res3 = client.patch('/api/v1/config/llm-settings', headers=headers, json={'active_llm_profile': 'nope'})
  assert res3.status_code == 200
  assert client.get('/api/v1/config/llm-settings', headers=headers).json()['data']['active_llm_profile'] == 'angellm'


# --- Audit trail tenancy ----------------------------------------------------

def test_audit_trail_is_org_scoped(authed_client):
  """A tenant must never see another tenant's audit events."""
  client, admin = authed_client
  acme = _second_tenant(client)

  client.post(
    '/api/v1/contracts',
    json={'title': 'Default Tenant Contract', 'reference_number': 'AUD-1', 'counterparty': 'X'},
    headers=admin,
  )
  client.post(
    '/api/v1/contracts',
    json={'title': 'Acme Tenant Contract', 'reference_number': 'AUD-2', 'counterparty': 'Y'},
    headers=acme,
  )

  default_ids = {e['entity_id'] for e in client.get('/api/v1/audit', headers=admin, params={'limit': 200}).json()['data']['items']}
  acme_ids = {e['entity_id'] for e in client.get('/api/v1/audit', headers=acme, params={'limit': 200}).json()['data']['items']}

  assert default_ids and acme_ids
  assert not (default_ids & acme_ids)


def test_audit_csv_export_is_org_scoped(authed_client):
  client, admin = authed_client
  acme = _second_tenant(client)

  created = client.post(
    '/api/v1/contracts',
    json={'title': 'Secret Tenant Contract', 'reference_number': 'AUD-CSV-1', 'counterparty': 'X'},
    headers=admin,
  ).json()['data']
  contract_id = created['id']

  csv_body = client.get('/api/v1/audit/export.csv', headers=acme, params={'limit': 5000}).text
  assert contract_id not in csv_body

  own_csv = client.get('/api/v1/audit/export.csv', headers=admin, params={'limit': 5000}).text
  assert contract_id in own_csv


# --- Review feedback decision tenancy --------------------------------------

def test_feedback_decision_is_org_scoped(authed_client):
  """Deciding another tenant's review feedback must be NOT_FOUND."""
  client, admin = authed_client
  acme = _second_tenant(client, 'acme-review')

  contract = client.post(
    '/api/v1/contracts',
    json={'title': 'Reviewed Contract', 'reference_number': 'REV-1', 'counterparty': 'X', 'content': 'Body'},
    headers=admin,
  ).json()['data']
  versions = client.get(f"/api/v1/contracts/{contract['id']}/versions", headers=admin).json()['data']['items']
  version_id = next(v['id'] for v in versions if v['is_active'])

  feedback = client.post(
    f"/api/v1/contracts/{contract['id']}/feedback",
    json={
      'version_id': version_id, 'reviewer_role': 'LEGAL', 'kind': 'COMMENT',
      'body': 'Please clarify clause 4.', 'proposed_text': None,
    },
    headers=admin,
  ).json()['data']

  cross = client.post(
    f"/api/v1/contracts/feedback/{feedback['id']}/decision",
    json={'status': 'ACCEPTED'},
    headers=acme,
  ).json()
  assert cross['success'] is False
  assert cross['error']['code'] == 'NOT_FOUND'

  own = client.post(
    f"/api/v1/contracts/feedback/{feedback['id']}/decision",
    json={'status': 'ACCEPTED'},
    headers=admin,
  ).json()
  assert own['success'] is True


def test_sweep_overdue_is_org_scoped(authed_client):
  """An admin's manual sweep marks overdue items in their own tenant only.

  The sweep services are global by design (the scheduler runs them across every
  tenant), but exposing them as HTTP endpoints guarded only by ``user.manage``
  let one tenant's admin mutate another tenant's state. The endpoint now scopes
  the sweep to the actor's organization (roadmap item 8.6).
  """
  client, _admin = authed_client
  acme = _second_tenant(client, 'acme-sweep')

  from datetime import datetime, timedelta

  from backend.core.utils import new_id
  from infrastructure.database.models.finances import (
    FinanceCommitmentModel,
    FinancePaymentModel,
  )

  past = datetime.now(UTC) - timedelta(days=1)

  def _seed_overdue_payment(org_id: str, suffix: str) -> str:
    async def _run():
      async with get_session_factory()() as session:
        commitment_id = new_id()
        session.add(FinanceCommitmentModel(
          id=commitment_id,
          organization_id=org_id,
          contract_id=new_id(),
          description='overdue sweep',
          amount=100.0,
          currency='USD',
          status='OPEN',
          created_by='system',
          created_at=utc_now(),
          updated_at=utc_now(),
        ))
        payment_id = new_id()
        session.add(FinancePaymentModel(
          id=payment_id,
          organization_id=org_id,
          commitment_id=commitment_id,
          amount=100.0,
          due_date=past,
          status='SCHEDULED',
          paid_at=None,
          created_at=utc_now(),
          updated_at=utc_now(),
        ))
        await session.commit()
        return payment_id

    return asyncio.run(_run())

  own_payment = _seed_overdue_payment('org-default', 'own')
  acme_payment = _seed_overdue_payment('org-acme', 'acme')

  # Acme admin triggers the sweep; it must mark only acme's payment overdue.
  swept = client.post('/api/v1/finances/sweep-overdue', headers=acme).json()
  assert swept['success'] is True
  assert swept['data']['overdue'] == 1

  def _status(payment_id: str) -> str:
    async def _run():
      async with get_session_factory()() as session:
        row = await session.get(FinancePaymentModel, payment_id)
        return row.status

    return asyncio.run(_run())

  assert _status(acme_payment) == 'OVERDUE'
  assert _status(own_payment) == 'SCHEDULED', 'org-default payment was mutated cross-tenant'


# --- Default-deny route coverage ------------------------------------------

def test_every_route_is_authenticated_or_explicitly_public(authed_client):
  """Guard against a new endpoint shipping without an auth check.

  RBAC is enforced per route rather than globally, so a forgotten guard is a
  silent auth bypass. This walks the live route table and asserts each path
  either rejects an anonymous call or is on the public allow-list.
  """
  client, _ = authed_client
  app = client.app

  unguarded: list[str] = []
  for route in app.routes:
    path = getattr(route, 'path', None)
    methods = getattr(route, 'methods', set()) or set()
    if not path or path in PUBLIC_PATHS or '{' in path:
      continue
    if path.endswith('/health'):
      continue
    method = 'GET' if 'GET' in methods else next(iter(methods - {'HEAD', 'OPTIONS'}), None)
    if method is None:
      continue
    response = client.request(method, path, json={} if method != 'GET' else None)
    try:
      code = response.json().get('error', {}).get('code')
    except ValueError:
      code = None
    if response.status_code not in (401, 403) and code not in ('UNAUTHORIZED', 'FORBIDDEN', 'VALIDATION_ERROR'):
      unguarded.append(f'{method} {path} -> {response.status_code} {code}')

  assert not unguarded, f'Routes reachable without authentication: {unguarded}'


# --- Production configuration guards --------------------------------------

def test_prod_rejects_wildcard_cors(monkeypatch):
  import pytest

  from backend.config.settings import Settings

  monkeypatch.setenv('ECLMS_ENVIRONMENT', 'production')
  monkeypatch.setenv('ECLMS_JWT_SECRET', 'a-very-strong-production-secret-of-sufficient-length-123')
  monkeypatch.setenv('ECLMS_CORS_ORIGINS', '["*"]')
  with pytest.raises(ValueError, match='ECLMS_CORS_ORIGINS'):
    Settings()


def test_cors_defaults_to_no_origins(monkeypatch):
  from backend.config.settings import Settings

  monkeypatch.delenv('ECLMS_CORS_ORIGINS', raising=False)
  assert Settings().cors_origins == []


def test_prod_disables_bootstrap_admin_seed(monkeypatch):
  from backend.config.settings import Settings

  monkeypatch.setenv('ECLMS_ENVIRONMENT', 'production')
  monkeypatch.setenv('ECLMS_JWT_SECRET', 'a-very-strong-production-secret-of-sufficient-length-123')
  monkeypatch.setenv('ECLMS_CORS_ORIGINS', '["https://eclms.example"]')
  monkeypatch.setenv('ECLMS_SEED_DEV_ADMIN', 'true')
  assert Settings().seed_dev_admin is False


def test_dev_keeps_bootstrap_admin_seed(monkeypatch):
  from backend.config.settings import Settings

  monkeypatch.setenv('ECLMS_ENVIRONMENT', 'development')
  monkeypatch.delenv('ECLMS_SEED_DEV_ADMIN', raising=False)
  assert Settings().seed_dev_admin is True
