"""Tests for OIDC integration in AuthService (backend/modules/identity/application/auth_service.py).

Phase 9.2: the flow now binds a signed ``state`` (CSRF protection) and a
nonce, verifies the ``id_token`` against the IdP's JWKS, and resolves
endpoints from the discovery document.
"""

from __future__ import annotations

from typing import ClassVar

import pytest

from backend.core.exceptions import UnauthorizedError
from backend.modules.identity.application.auth_service import AuthService


class FakeUser:
  def __init__(self, username, email, full_name, password_hash, organization_id, is_active=True):
    self.id = f'id_{username}'
    self.username = username
    self.email = email
    self.full_name = full_name
    self.password_hash = password_hash
    self.organization_id = organization_id
    self.is_active = is_active
    self.roles = []

  def deactivate(self):
    pass


class FakeUserRepository:
  def __init__(self):
    self.users = []
    self.saved = []

  async def get_by_email(self, email):
    for u in self.users:
      if u.email == email:
        return u
    return None

  async def save(self, user):
    self.saved.append(user)
    if user not in self.users:
      self.users.append(user)


class FakeResponse:
  status_code = 200

  def __init__(self, payload):
    self._payload = payload

  def json(self):
    return self._payload

  def raise_for_status(self):
    return None


class FakeClient:
  def __init__(self, responses):
    self._responses = list(responses)
    self._calls = []

  async def __aenter__(self):
    return self

  async def __aexit__(self, *exc):
    return False

  async def post(self, url, **kwargs):
    self._calls.append(('post', url, kwargs))
    return self._responses.pop(0)

  async def get(self, url, **kwargs):
    self._calls.append(('get', url, kwargs))
    return self._responses.pop(0)


class FakeSettings:
  jwt_secret = 'test-secret-that-is-at-least-thirty-two-bytes-long'
  jwt_algorithm = 'HS256'
  jwt_expire_minutes = 30
  access_token_expire_minutes = 15
  refresh_token_expire_days = 14
  oidc_enabled = True
  oidc_issuer = 'https://idp.example.com'
  oidc_client_id = 'client-123'
  oidc_client_secret = 'sec'
  oidc_redirect_uri = 'https://api.example.com/oidc/callback'
  oidc_scopes: ClassVar[list[str]] = ['openid', 'email', 'profile']
  oidc_default_org = 'org-default'
  oidc_internal_issuer = ''
  oidc_auto_activate = False
  oidc_role_claim = 'roles'
  oidc_role_mapping: ClassVar[dict[str, str]] = {}
  oidc_default_role = ''


def discovery_payload():
  return {
    'authorization_endpoint': 'https://idp.example.com/protocol/openid-connect/auth',
    'token_endpoint': 'https://idp.example.com/protocol/openid-connect/token',
    'userinfo_endpoint': 'https://idp.example.com/protocol/openid-connect/userinfo',
    'jwks_uri': 'https://idp.example.com/protocol/openid-connect/certs',
  }


def test_oidc_discovery_endpoint_validation_rejects_unsafe_metadata():
  fallback = 'https://idp.example.com/fallback'
  assert AuthService._safe_oidc_endpoint('https://idp.example.com/token', fallback) == 'https://idp.example.com/token'
  assert AuthService._safe_oidc_endpoint('http://user:pass@idp.example.com/token', fallback) == fallback
  assert AuthService._safe_oidc_endpoint('javascript:alert(1)', fallback) == fallback
  assert AuthService._safe_oidc_endpoint('https://idp.example.com/token\r\nX-Header: value', fallback) == fallback


@pytest.fixture(autouse=True)
def _clear_settings_cache():
  from backend.config import get_settings

  get_settings.cache_clear()
  yield
  get_settings.cache_clear()


@pytest.fixture(autouse=True)
def _patch_settings(monkeypatch):
  """Default settings patch for every test in this module."""
  from backend.modules.identity.application import auth_service as mod

  monkeypatch.setattr(mod, 'get_settings', lambda: FakeSettings())


def _signed_state(service: AuthService) -> str:
  """A state JWT exactly as ``oidc_start`` mints one."""
  state, _nonce = service.create_oidc_state()
  return state


def _skip_discovery(service: AuthService) -> None:
  """Pre-cache endpoints so the exchange makes no discovery HTTP call."""
  service._oidc_endpoints = discovery_payload()


@pytest.mark.asyncio
async def test_oidc_authorization_url(monkeypatch):
  service = AuthService(FakeUserRepository())
  shared = FakeClient([FakeResponse(discovery_payload())])
  monkeypatch.setattr(
    'backend.modules.identity.application.auth_service.httpx.AsyncClient',
    lambda *a, **k: shared,
  )

  url = await service.oidc_authorization_url('abc123', nonce='n-1')
  assert url.startswith('https://idp.example.com/protocol/openid-connect/auth?')
  assert 'client_id=client-123' in url
  assert 'scope=openid+email+profile' in url
  assert 'state=abc123' in url
  assert 'nonce=n-1' in url


@pytest.mark.asyncio
async def test_oidc_authorization_url_disabled(monkeypatch):
  from backend.modules.identity.application import auth_service as mod

  settings = FakeSettings()
  settings.oidc_enabled = False
  monkeypatch.setattr(mod, 'get_settings', lambda: settings)
  service = AuthService(FakeUserRepository())
  with pytest.raises(UnauthorizedError):
    await service.oidc_authorization_url('state')


@pytest.mark.asyncio
async def test_oidc_exchange_happy_path(monkeypatch):
  fake = FakeUserRepository()
  service = AuthService(fake)
  _skip_discovery(service)
  # Note: a signed state is used, not an arbitrary string.
  state = _signed_state(service)

  shared = FakeClient([
    FakeResponse(token_payload()),
    FakeResponse(userinfo_payload()),
  ])
  monkeypatch.setattr(
    'backend.modules.identity.application.auth_service.httpx.AsyncClient',
    lambda *a, **k: shared,
  )

  with pytest.raises(UnauthorizedError, match='pending administrator activation'):
    await service.oidc_exchange_code('code', state)
  assert fake.users[0].email == 'user@example.com'
  assert fake.users[0].username == 'oidc_12345678'
  assert fake.users[0].organization_id == 'org-default'
  assert fake.users[0].is_active is False


@pytest.mark.asyncio
async def test_oidc_exchange_auto_activates_only_mapped_roles(monkeypatch):
  from backend.modules.identity.application import auth_service as mod

  settings = FakeSettings()
  settings.oidc_auto_activate = True
  settings.oidc_role_mapping = {'eclms-contract-managers': 'CONTRACT_MANAGER'}
  monkeypatch.setattr(mod, 'get_settings', lambda: settings)

  fake = FakeUserRepository()
  service = AuthService(fake)
  _skip_discovery(service)
  state = _signed_state(service)
  shared = FakeClient([
    FakeResponse(token_payload()),
    FakeResponse({**userinfo_payload(), 'roles': ['eclms-contract-managers']}),
  ])
  monkeypatch.setattr(mod.httpx, 'AsyncClient', lambda *a, **k: shared)

  assigned: list[tuple[str, str]] = []

  async def assign_role(user_id: str, role: str) -> None:
    assigned.append((user_id, role))

  monkeypatch.setattr('infrastructure.database.seed.assign_role', assign_role)
  result = await service.oidc_exchange_code('code', state)

  assert result['token_type'] == 'bearer'
  assert result['refresh_token']
  assert fake.users[0].is_active is True
  assert assigned == [(fake.users[0].id, 'CONTRACT_MANAGER')]


@pytest.mark.asyncio
async def test_oidc_exchange_rejects_replayed_state(monkeypatch):
  repository = FakeUserRepository()
  repository.users.append(FakeUser('oidc_12345678', 'user@example.com', 'Example User', 'hash', 'org-default'))
  service = AuthService(repository)
  _skip_discovery(service)
  state = _signed_state(service)
  shared = FakeClient([
    FakeResponse(token_payload()),
    FakeResponse(userinfo_payload()),
  ])
  monkeypatch.setattr(
    'backend.modules.identity.application.auth_service.httpx.AsyncClient',
    lambda *a, **k: shared,
  )

  await service.oidc_exchange_code('code', state)
  with pytest.raises(UnauthorizedError, match='already used'):
    await service.oidc_exchange_code('code', state)


@pytest.mark.asyncio
async def test_oidc_exchange_rejects_foreign_state(monkeypatch):
  """A state we did not sign must be rejected (CSRF)."""
  service = AuthService(FakeUserRepository())

  shared = FakeClient([])
  monkeypatch.setattr(
    'backend.modules.identity.application.auth_service.httpx.AsyncClient',
    lambda *a, **k: shared,
  )

  with pytest.raises(UnauthorizedError):
    await service.oidc_exchange_code('code', 'attacker-supplied-state')
  assert shared._calls == [], 'no IdP call may happen before the state check passes'


@pytest.mark.asyncio
async def test_oidc_exchange_rejects_expired_state(monkeypatch):
  """An expired state JWT is rejected even if we signed it."""
  from datetime import UTC, datetime, timedelta

  from backend.core.security.tokens import create_jwt

  service = AuthService(FakeUserRepository())
  settings = FakeSettings()
  now = datetime.now(UTC) - timedelta(minutes=60)
  stale = create_jwt(
    {'purpose': 'oidc-login', 'nonce': 'n', 'iat': now, 'exp': now + timedelta(minutes=10)},
    settings.jwt_secret,
    settings.jwt_algorithm,
  )

  shared = FakeClient([])
  monkeypatch.setattr(
    'backend.modules.identity.application.auth_service.httpx.AsyncClient',
    lambda *a, **k: shared,
  )

  with pytest.raises(UnauthorizedError):
    await service.oidc_exchange_code('code', stale)
  assert shared._calls == []


@pytest.mark.asyncio
async def test_oidc_exchange_rejects_mis_purposed_state(monkeypatch):
  """A valid JWT minted for something else must not open the OIDC flow."""
  from datetime import UTC, datetime, timedelta

  from backend.core.security.tokens import create_jwt

  service = AuthService(FakeUserRepository())
  settings = FakeSettings()
  now = datetime.now(UTC)
  other = create_jwt(
    {'purpose': 'session', 'nonce': 'n', 'iat': now, 'exp': now + timedelta(minutes=10)},
    settings.jwt_secret,
    settings.jwt_algorithm,
  )

  shared = FakeClient([])
  monkeypatch.setattr(
    'backend.modules.identity.application.auth_service.httpx.AsyncClient',
    lambda *a, **k: shared,
  )

  with pytest.raises(UnauthorizedError):
    await service.oidc_exchange_code('code', other)
  assert shared._calls == []


@pytest.mark.asyncio
async def test_oidc_exchange_insufficient_claims(monkeypatch):
  service = AuthService(FakeUserRepository())
  _skip_discovery(service)
  state = _signed_state(service)

  shared = FakeClient([
    FakeResponse(token_payload()),
    FakeResponse({'sub': '12345678'}),  # no email
  ])
  monkeypatch.setattr(
    'backend.modules.identity.application.auth_service.httpx.AsyncClient',
    lambda *a, **k: shared,
  )

  with pytest.raises(UnauthorizedError):
    await service.oidc_exchange_code('code', state)


@pytest.mark.asyncio
async def test_oidc_exchange_uses_internal_issuer(monkeypatch):
  from backend.modules.identity.application import auth_service as mod

  settings = FakeSettings()
  settings.oidc_internal_issuer = 'http://keycloak.internal:8080/realms/eclms'
  monkeypatch.setattr(mod, 'get_settings', lambda: settings)

  repository = FakeUserRepository()
  repository.users.append(FakeUser('oidc_12345678', 'user@example.com', 'Example User', 'hash', 'org-default'))
  service = AuthService(repository)
  state = _signed_state(service)
  service._oidc_endpoints = {  # skip discovery; assert the fallback layout
    'authorization_endpoint': 'https://idp.example.com/protocol/openid-connect/auth',
    'token_endpoint': 'http://keycloak.internal:8080/realms/eclms/protocol/openid-connect/token',
    'userinfo_endpoint': 'http://keycloak.internal:8080/realms/eclms/protocol/openid-connect/userinfo',
    'jwks_uri': 'http://keycloak.internal:8080/realms/eclms/protocol/openid-connect/certs',
  }

  shared = FakeClient([
    FakeResponse(token_payload()),
    FakeResponse(userinfo_payload()),
  ])
  monkeypatch.setattr(
    'backend.modules.identity.application.auth_service.httpx.AsyncClient',
    lambda *a, **k: shared,
  )

  await service.oidc_exchange_code('code', state)

  post_url = next(url for method, url, _ in shared._calls if method == 'post')
  get_url = next(url for method, url, _ in shared._calls if method == 'get')
  assert post_url == 'http://keycloak.internal:8080/realms/eclms/protocol/openid-connect/token'
  assert get_url == 'http://keycloak.internal:8080/realms/eclms/protocol/openid-connect/userinfo'


@pytest.mark.asyncio
async def test_oidc_exchange_disabled(monkeypatch):
  from backend.modules.identity.application import auth_service as mod

  settings = FakeSettings()
  settings.oidc_enabled = False
  monkeypatch.setattr(mod, 'get_settings', lambda: settings)
  service = AuthService(FakeUserRepository())
  with pytest.raises(UnauthorizedError):
    await service.oidc_exchange_code('code', 'state')


@pytest.mark.asyncio
async def test_oidc_exchange_no_access_token(monkeypatch):
  service = AuthService(FakeUserRepository())
  _skip_discovery(service)
  state = _signed_state(service)

  shared = FakeClient([FakeResponse({})])  # no access_token, no userinfo call
  monkeypatch.setattr(
    'backend.modules.identity.application.auth_service.httpx.AsyncClient',
    lambda *a, **k: shared,
  )
  with pytest.raises(UnauthorizedError):
    await service.oidc_exchange_code('code', state)


@pytest.mark.asyncio
async def test_oidc_exchange_rejects_invalid_id_token(monkeypatch):
  """An id_token that fails verification must abort the flow.

  The fake HTTP client returns a garbage id_token; the real verifier must
  reject it before any user is upserted.
  """
  service = AuthService(FakeUserRepository())
  _skip_discovery(service)
  state = _signed_state(service)

  tokens = {'access_token': 'token-1', 'id_token': 'not-a-real-jwt'}
  shared = FakeClient([FakeResponse(tokens)])
  monkeypatch.setattr(
    'backend.modules.identity.application.auth_service.httpx.AsyncClient',
    lambda *a, **k: shared,
  )

  with pytest.raises(UnauthorizedError):
    await service.oidc_exchange_code('code', state)
  assert service._users.users == [], 'no user may be created from an unverified id_token'


@pytest.mark.asyncio
async def test_id_token_nonce_mismatch_rejected():
  """An id_token signed with the wrong key is rejected by the verifier."""
  import jwt as pyjwt

  service = AuthService(FakeUserRepository())
  settings = FakeSettings()

  # HS256 with a foreign symmetric key: PyJWKClient cannot match it against a
  # published asymmetric JWKS, and symmetric verification must be refused
  # anyway - a client must never verify a signature it could mint itself.
  forged = pyjwt.encode(
    {'iss': settings.oidc_issuer, 'aud': settings.oidc_client_id, 'nonce': 'wrong', 'exp': 9999999999},
    'some-other-key',
    algorithm='HS256',
  )
  with pytest.raises(UnauthorizedError):
    service._verify_id_token(forged, settings, discovery_payload(), 'expected')


async def _static_endpoints(self, settings):
  return discovery_payload()


# FakeResponse handled by FakeClient above


def token_payload():
  return {'access_token': 'token-1'}


def userinfo_payload():
  return {
    'sub': '12345678',
    'email': 'user@example.com',
    'name': 'Example User',
  }
