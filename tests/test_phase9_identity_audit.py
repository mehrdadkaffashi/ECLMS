"""Phase 9.3: the identity module publishes audit events.

The evaluation found that identity actions were entirely unaudited - the
module published zero events, so no login, failed login, user creation, or
permission denial left any trace, against Constitution Article VIII.  These
tests prove each event lands in the tenant-scoped audit trail.
"""

import asyncio

from backend.core.utils import utc_now
from infrastructure.database.models.identity import OrganizationModel
from infrastructure.database.repositories import SqlUserRepository
from infrastructure.database.seed import assign_role
from infrastructure.database.session import get_session_factory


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


def _login(client, username: str, password: str = 'admin'):
  return client.post('/api/v1/identity/auth/login', json={'username': username, 'password': password})


def _headers(client, username: str, password: str = 'password123') -> dict:
  login = _login(client, username, password)
  assert login.json()['success'] is True, login.text
  return {'Authorization': f"Bearer {login.json()['data']['access_token']}"}


def _audit_types(client, headers) -> list[str]:
  listed = client.get('/api/v1/audit', headers=headers)
  assert listed.json()['success'] is True
  return [item['event_type'] for item in listed.json()['data']['items']]


def test_login_and_failed_login_are_audited(authed_client):
  """identity.login and identity.login_failed both reach the audit trail."""
  client, admin = authed_client

  ok_login = _login(client, 'admin')
  assert ok_login.json()['success'] is True

  bad_login = _login(client, 'admin', password='wrong')
  assert bad_login.json()['success'] is False

  types = _audit_types(client, admin)
  assert 'identity.login' in types
  assert 'identity.login_failed' in types


def test_user_creation_and_role_assignment_are_audited(authed_client):
  """identity.user_created and identity.role_assigned reach the audit trail."""
  client, admin = authed_client

  created = client.post(
    '/api/v1/identity/users',
    headers=admin,
    json={
      'username': 'audited-user',
      'email': 'audited@example.local',
      'full_name': 'Audited User',
      'password': 'password123',
      'role': 'VIEWER',
    },
  )
  assert created.json()['success'] is True, created.text

  types = _audit_types(client, admin)
  assert 'identity.user_created' in types
  assert 'identity.role_assigned' in types


def test_permission_denial_is_audited(authed_client):
  """identity.authz_denied reaches the audit trail when RBAC rejects a caller.

  The row is scoped to the denied caller's tenant, so it is asserted directly
  against the store.
  """
  client, _admin = authed_client
  _seed_org('org-audit-viewer', 'Audit Viewer Org')
  _seed_user('audit-viewer', 'org-audit-viewer', 'VIEWER')
  viewer = _headers(client, 'audit-viewer')

  # VIEWER holds no user.manage; this must be denied and audited.
  denied = client.post(
    '/api/v1/identity/users',
    headers=viewer,
    json={
      'username': 'should-not-exist',
      'email': 'nope@example.local',
      'full_name': 'Nope',
      'password': 'password123',
    },
  )
  assert denied.json()['success'] is False

  types = _unscoped_audit_types()
  assert 'identity.authz_denied' in types


def _unscoped_audit_types() -> list[str]:
  """Read audit rows directly, ignoring tenant scope (infrastructure rows)."""
  from infrastructure.database.models.documents_audit import AuditEventModel

  async def _run():
    from sqlalchemy import select

    async with get_session_factory()() as session:
      rows = (await session.execute(select(AuditEventModel).limit(500))).scalars().all()
      return [row.event_type for row in rows]

  return asyncio.run(_run())


def test_unauthenticated_request_denial_is_audited(authed_client):
  """A missing bearer token is denied and audited.

  The denial row is infrastructure-level (no tenant), so it is asserted
  against the store directly rather than through the org-scoped API.
  """
  client, _admin = authed_client

  anonymous = client.get('/api/v1/contracts')
  assert anonymous.json()['error']['code'] == 'UNAUTHORIZED'

  types = _unscoped_audit_types()
  assert 'identity.authz_denied' in types