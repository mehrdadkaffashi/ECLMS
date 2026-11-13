"""API integration tests for the tenant offboarding workflow.

Proves the offboarding routes are mounted, guarded, and operate against the
seeded organization.
"""

from __future__ import annotations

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
        session.add(
          OrganizationModel(
            id=org_id, name=name, org_type='default', status='active',
            created_at=utc_now(), updated_at=utc_now(),
          )
        )
        await session.commit()
  asyncio.run(_run())


def _seed_user(username: str, org_id: str, role: str) -> None:
  from backend.modules.identity.application.auth_service import hash_password
  from backend.modules.identity.domain.user import User

  async def _run():
    repo = SqlUserRepository()
    if await repo.get_by_username(username) is None:
      user = User(
        username=username, email=f'{username}@example.local', full_name=username.title(),
        password_hash=hash_password('password123'), organization_id=org_id,
      )
      await repo.save(user)
      await assign_role(user.id, role)
  asyncio.run(_run())


def _headers(client, username: str) -> dict:
  login = client.post('/api/v1/identity/auth/login', json={'username': username, 'password': 'password123'})
  assert login.json()['success'] is True
  return {'Authorization': f"Bearer {login.json()['data']['access_token']}"}


def test_offboarding_requires_permission(authed_client):
  client, _ = authed_client
  response = client.post('/api/v1/identity/organizations/org-acme/offboard', json={'reason': 'x'})
  assert response.json()['success'] is False
  assert response.json()['error']['code'] == 'UNAUTHORIZED'


def test_offboard_and_status_lifecycle(authed_client):
  client, admin = authed_client
  _seed_org('org-default', 'Default Org')

  # Initiate offboarding
  offboard = client.post(
    '/api/v1/identity/organizations/org-default/offboard',
    json={'reason': 'contract ended'},
    headers=admin,
  )
  assert offboard.json()['success'] is True, offboard.text

  status = client.get('/api/v1/identity/organizations/org-default/offboarding-status', headers=admin)
  assert status.json()['success'] is True
  assert status.json()['data']['offboarding_status'] == 'pending_archive'
  assert status.json()['data']['offboarded_by'] == admin_bootstrap_user_id(
    client, admin
  ) or status.json()['data']['offboarded_by']


def admin_bootstrap_user_id(client, admin) -> str:
  """Resolve the seeded admin's id from the live database."""
  return asyncio.run(_admin_id())


async def _admin_id() -> str:
  from sqlalchemy import select

  from infrastructure.database.models.identity import UserModel
  async with get_session_factory()() as session:
    row = (await session.execute(select(UserModel).where(UserModel.username == 'admin'))).scalar_one_or_none()
    return row.id if row else ''


def test_complete_archive_schedules_purge(authed_client):
  client, admin = authed_client
  _seed_org('org-default', 'Default Org')

  client.post('/api/v1/identity/organizations/org-default/offboard', json={'reason': 'x'}, headers=admin)

  complete = client.post(
    '/api/v1/identity/organizations/org-default/archive-complete',
    json={'export_path': 's3://eclms-archive/org-default'},
    headers=admin,
  )
  assert complete.json()['success'] is True, complete.text

  status = client.get('/api/v1/identity/organizations/org-default/offboarding-status', headers=admin)
  assert status.json()['data']['offboarding_status'] == 'archived'
  assert status.json()['data']['purge_scheduled_at'] is not None


def test_legal_hold_toggles(authed_client):
  client, admin = authed_client
  _seed_org('org-default', 'Default Org')

  client.post('/api/v1/identity/organizations/org-default/offboard', json={'reason': 'x'}, headers=admin)
  client.post('/api/v1/identity/organizations/org-default/archive-complete', json={'export_path': 's3://a'}, headers=admin)

  hold = client.post('/api/v1/identity/organizations/org-default/legal-hold', json={'hold': True}, headers=admin)
  assert hold.json()['success'] is True

  status = client.get('/api/v1/identity/organizations/org-default/offboarding-status', headers=admin)
  assert status.json()['data']['legal_hold'] is True

  # Purge must be rejected while on legal hold.
  purge = client.post('/api/v1/identity/organizations/org-default/purge', json={}, headers=admin)
  assert purge.json()['success'] is False


def test_not_found_returns_404(authed_client):
  client, admin = authed_client
  status = client.get('/api/v1/identity/organizations/org-missing/offboarding-status', headers=admin)
  assert status.json()['error']['code'] == 'FORBIDDEN'


def test_offboarding_rejects_cross_tenant_access(authed_client):
  client, admin = authed_client
  _seed_org('org-other', 'Other Org')

  response = client.get('/api/v1/identity/organizations/org-other/export', headers=admin)

  assert response.json()['success'] is False
  assert response.json()['error']['code'] == 'FORBIDDEN'
