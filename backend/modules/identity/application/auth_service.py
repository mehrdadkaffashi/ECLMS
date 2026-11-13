"""Authentication service (sequence/10_User_Authentication.md).

Coordinates login and user-context resolution.  Phase 0 uses JWT tokens
signed with the configured secret; external IdP/OAuth flows are added in
Phase 1/Phase 3.

OIDC hardening (roadmap item 9.2): the ``state`` parameter is a short-lived
JWT signed with our own secret, binding an opaque nonce that must round-trip
through the IdP inside a valid ``id_token``.  A callback that arrives without
a state we signed (CSRF), with a replayed/expired state, or with an ``id_token``
whose signature, issuer, audience, expiry, or nonce does not check out is
rejected.  Endpoints are resolved from the IdP's discovery document with a
fallback to the Keycloak path layout.
"""

from __future__ import annotations

import secrets
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from typing import TYPE_CHECKING
from urllib.parse import urlencode, urlsplit

import bcrypt
import httpx

from backend.config import get_settings
from backend.core.exceptions import UnauthorizedError
from backend.core.security.tokens import create_jwt, decode_jwt
from backend.modules.identity.domain.user import User

if TYPE_CHECKING:
  from backend.core.events import EventBus

#: How long an OIDC ``state`` JWT remains valid.  The flow is a browser
#: redirect; ten minutes covers a user reading the IdP's login page.
STATE_TTL_MINUTES = 10
STATE_PURPOSE = 'oidc-login'


def hash_password(password: str) -> str:
  return bcrypt.hashpw(password.encode('utf-8'), bcrypt.gensalt()).decode('utf-8')


def verify_password(password: str, password_hash: str) -> bool:
  try:
    return bcrypt.checkpw(password.encode('utf-8'), password_hash.encode('utf-8'))
  except ValueError:
    return False


def _token_digest(token: str) -> str:
  """SHA-256 of an opaque token; only this digest is persisted."""
  return sha256(token.encode('utf-8')).hexdigest()


class AuthService:
  """Issues and validates JWT sessions (roadmap item 9.1: refresh + revocation)."""

  def __init__(self, user_repository, event_bus: EventBus | None = None, token_repository=None) -> None:
    self._users = user_repository
    self._event_bus = event_bus
    self._tokens = token_repository

  async def authenticate(self, username: str, password: str) -> User:
    user = await self._users.get_by_username(username)
    if user is None or not user.is_active:
      raise UnauthorizedError('Invalid credentials')
    if not verify_password(password, user.password_hash):
      raise UnauthorizedError('Invalid credentials')
    return user

  async def login(self, username: str, password: str) -> dict:
    from backend.core.events import Event

    settings = get_settings()
    try:
      user = await self.authenticate(username, password)
    except UnauthorizedError:
      if self._event_bus is not None:
        # If the username matches a real user, the record carries that user's
        # tenant; an unknown username leaves an infrastructure-level row.
        known = await self._users.get_by_username(username)
        metadata = {'entity_type': 'user', 'entity_id': known.id} if known is not None else {}
        if known is not None:
          metadata['organization_id'] = known.organization_id
        await self._event_bus.publish(
          Event('identity.login_failed', 'identity', payload={'username': username}, metadata=metadata)
        )
      raise
    access, refresh = await self._issue_tokens(user, settings)
    if self._event_bus is not None:
      await self._event_bus.publish(
        Event('identity.login', 'identity', payload={'username': username},
              metadata={'entity_type': 'user', 'entity_id': user.id, 'actor_id': user.id, 'organization_id': user.organization_id})
      )
    return {'access_token': access, 'refresh_token': refresh, 'token_type': 'bearer', 'user': self._public(user)}

  async def _issue_tokens(self, user: User, settings) -> tuple[str, str]:
    """Create an access token and a persisted, opaque refresh token."""
    access = self._create_token(user, settings)
    refresh = secrets.token_urlsafe(48)
    if self._tokens is not None:
      await self._tokens.save(
        _token_digest(refresh),
        user_id=user.id,
        organization_id=user.organization_id,
        expires_at=datetime.now(UTC) + timedelta(days=settings.refresh_token_expire_days),
      )
    return access, refresh

  async def refresh_token(self, refresh_token: str) -> dict:
    """Rotate a refresh token: validate, revoke the old, issue a new pair."""
    from backend.core.events import Event

    settings = get_settings()
    if self._tokens is None:
      raise UnauthorizedError('Refresh tokens are not enabled')
    digest = _token_digest(refresh_token)
    now = datetime.now(UTC)
    record = await self._tokens.consume(digest, now=now)
    if record is None:
      raise UnauthorizedError('Invalid, expired, or already-used refresh token')

    user = await self.resolve_user_by_id(record.user_id)
    # The old token was already atomically consumed above; issue the successor.
    access, new_refresh = await self._issue_tokens(user, settings)
    if self._event_bus is not None:
      await self._event_bus.publish(
        Event('identity.token_refreshed', 'identity',
              payload={'user_id': user.id},
              metadata={'entity_type': 'user', 'entity_id': user.id, 'actor_id': user.id, 'organization_id': user.organization_id})
      )
    return {'access_token': access, 'refresh_token': new_refresh, 'token_type': 'bearer', 'user': self._public(user)}

  async def revoke_token(self, refresh_token: str) -> None:
    """Revoke a refresh token immediately (logout)."""
    if self._tokens is None:
      return
    digest = _token_digest(refresh_token)
    record = await self._tokens.get(digest)
    if record is not None and record.revoked_at is None:
      await self._tokens.revoke(digest)

  async def revoke_all_for_user(self, user_id: str) -> int:
    if self._tokens is None:
      return 0
    return await self._tokens.revoke_all_for_user(user_id)

  def _create_token(self, user: User, settings) -> str:
    now = datetime.now(UTC)
    payload = {
      'sub': user.id,
      'username': user.username,
      'org': user.organization_id,
      'type': 'access',
      'jti': secrets.token_urlsafe(24),
      'iat': now,
      'exp': now + timedelta(minutes=settings.access_token_expire_minutes),
    }
    return create_jwt(payload, settings.jwt_secret, settings.jwt_algorithm)

  async def resolve_user(self, token: str) -> User:
    settings = get_settings()
    try:
      payload = decode_jwt(token, settings.jwt_secret, (settings.jwt_algorithm,))
    except Exception as exc:
      raise UnauthorizedError('Invalid or expired token') from exc
    if payload.get('type') not in (None, 'access'):
      raise UnauthorizedError('Invalid token type')
    return await self.resolve_user_by_id(payload.get('sub', ''))

  async def resolve_user_by_id(self, user_id: str) -> User:
    user = await self._users.get_by_id(user_id)
    if user is None or not user.is_active:
      raise UnauthorizedError('User no longer active')
    return user

  # OIDC methods
  def create_oidc_state(self) -> tuple[str, str]:
    """Return ``(state, nonce)`` for a new login attempt.

    ``state`` is a short-lived JWT signed with the ECLMS secret carrying the
    nonce and a purpose claim, so the callback can prove the redirect came
    from a flow we started - without server-side session storage.
    """
    settings = get_settings()
    nonce = secrets.token_urlsafe(16)
    now = datetime.now(UTC)
    state = create_jwt(
      {'purpose': STATE_PURPOSE, 'nonce': nonce, 'iat': now, 'exp': now + timedelta(minutes=STATE_TTL_MINUTES)},
      settings.jwt_secret,
      settings.jwt_algorithm,
    )
    return state, nonce

  def _verify_oidc_state(self, state: str) -> str:
    """Validate the callback ``state``; return the bound nonce.

    Rejects states we did not sign, that expired, were minted for another
    purpose, or were already consumed. The latter check makes callback-state
    replay fail without introducing a server-side browser session.
    """
    settings = get_settings()
    try:
      payload = decode_jwt(state, settings.jwt_secret, (settings.jwt_algorithm,))
    except Exception as exc:
      raise UnauthorizedError('Invalid OIDC state') from exc
    if payload.get('purpose') != STATE_PURPOSE:
      raise UnauthorizedError('Invalid OIDC state')
    nonce = payload.get('nonce')
    if not nonce:
      raise UnauthorizedError('Invalid OIDC state')
    consumed = getattr(self, '_consumed_oidc_states', set())
    state_id = sha256(state.encode('utf-8')).hexdigest()
    if state_id in consumed:
      raise UnauthorizedError('OIDC state already used')
    consumed.add(state_id)
    self._consumed_oidc_states = consumed
    return nonce

  async def _discovered_endpoints(self, settings) -> dict[str, str]:
    """Resolve IdP endpoints from the discovery document.

    Falls back to the Keycloak path layout (``.../protocol/openid-connect/*``)
    when the IdP publishes no document or is unreachable at startup of a flow,
    so a missing ``.well-known`` never blocks login on a Keycloak that keeps
    the standard layout.
    """
    base = self._internal_issuer(settings)
    fallback = {
      'authorization_endpoint': f'{settings.oidc_issuer.rstrip("/")}/protocol/openid-connect/auth',
      'token_endpoint': f'{base}/protocol/openid-connect/token',
      'userinfo_endpoint': f'{base}/protocol/openid-connect/userinfo',
      'jwks_uri': f'{base}/protocol/openid-connect/certs',
    }
    cached = getattr(self, '_oidc_endpoints', None)
    if cached is not None:
      return cached
    document_url = f'{settings.oidc_issuer.rstrip("/")}/.well-known/openid-configuration'
    try:
      async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.get(document_url, follow_redirects=False)
        resp.raise_for_status()
        document = resp.json()
      endpoints = {
        name: self._safe_oidc_endpoint(document.get(name), fallback[name])
        for name in fallback
      }
    except Exception:  # noqa: BLE001 - degrade to the Keycloak layout
      endpoints = fallback
    self._oidc_endpoints = endpoints
    return endpoints

  @staticmethod
  def _safe_oidc_endpoint(value: object, fallback: str) -> str:
    """Accept only absolute HTTP(S) discovery endpoints without credentials."""
    if not isinstance(value, str):
      return fallback
    parsed = urlsplit(value)
    if parsed.scheme not in {'http', 'https'} or not parsed.netloc:
      return fallback
    if parsed.username or parsed.password or '\r' in value or '\n' in value:
      return fallback
    return value

  async def oidc_authorization_url(self, state: str, nonce: str | None = None) -> str:
    """Build the OIDC authorization URL for redirecting the user to the IdP."""
    settings = get_settings()
    if not settings.oidc_enabled:
      raise UnauthorizedError('OIDC is not enabled')
    endpoints = await self._discovered_endpoints(settings)
    params = {
      'response_type': 'code',
      'client_id': settings.oidc_client_id,
      'redirect_uri': settings.oidc_redirect_uri,
      'scope': ' '.join(settings.oidc_scopes),
      'state': state,
    }
    if nonce:
      params['nonce'] = nonce
    return f"{endpoints['authorization_endpoint']}?{urlencode(params)}"

  def _internal_issuer(self, settings) -> str:
    """Base issuer for server-to-server calls (falls back to the public issuer)."""
    return (settings.oidc_internal_issuer or settings.oidc_issuer).rstrip('/')

  async def oidc_exchange_code(self, code: str, state: str) -> dict:
    """Exchange authorization code for tokens and return user info + internal JWT.

    Security checks, in order (roadmap item 9.2):
    1. ``state`` must be a JWT we signed for this purpose, unexpired.
    2. The code is exchanged for tokens at the discovered token endpoint.
    3. When the IdP returns an ``id_token``, its signature is verified against
       the published JWKS, and ``iss``, ``aud``, ``exp``, and the bound ``nonce``
       must all match.  Previously the id_token was accepted unvalidated.
    4. Userinfo is fetched and remains authoritative for the local user upsert.
    """
    settings = get_settings()
    if not settings.oidc_enabled:
      raise UnauthorizedError('OIDC is not enabled')
    nonce = self._verify_oidc_state(state)

    endpoints = await self._discovered_endpoints(settings)
    token_url = endpoints['token_endpoint']
    data = {
      'grant_type': 'authorization_code',
      'code': code,
      'redirect_uri': settings.oidc_redirect_uri,
      'client_id': settings.oidc_client_id,
      'client_secret': settings.oidc_client_secret,
    }
    async with httpx.AsyncClient(timeout=10.0) as client:
      resp = await client.post(token_url, data=data, follow_redirects=False)
      resp.raise_for_status()
      tokens = resp.json()

    access_token = tokens.get('access_token')
    if not access_token:
      raise UnauthorizedError('No access token returned from IdP')

    id_token = tokens.get('id_token')
    if id_token:
      self._verify_id_token(id_token, settings, endpoints, nonce)

    # Fetch user info from IdP
    userinfo = await self._fetch_oidc_userinfo(access_token, settings)
    return await self._upsert_oidc_user(userinfo, settings)

  def _verify_id_token(self, id_token: str, settings, endpoints: dict[str, str], expected_nonce: str) -> None:
    """Verify the id_token signature against the IdP's JWKS plus its claims.

    Verification is best-effort-but-strict: any failure rejects the token.
    The signature is checked with ``PyJWKClient`` against the discovered
    ``jwks_uri``; HS256 (symmetric) IdP tokens are rejected because a client
    must never verify a shared-secret signature it could mint itself.
    """
    import jwt as pyjwt

    try:
      from jwt import PyJWKClient

      jwks_client = PyJWKClient(endpoints['jwks_uri'], timeout=10)
      signing_key = jwks_client.get_signing_key_from_jwt(id_token)
      claims = pyjwt.decode(
        id_token,
        signing_key.key,
        algorithms=['RS256', 'ES256', 'RS384', 'RS512', 'ES384', 'ES512', 'PS256', 'PS384', 'PS512'],
        audience=settings.oidc_client_id,
        issuer=settings.oidc_issuer,
      )
    except Exception as exc:
      raise UnauthorizedError('IdP id_token failed verification') from exc
    if expected_nonce is not None and claims.get('nonce') != expected_nonce:
      raise UnauthorizedError('IdP id_token nonce mismatch')

  async def _fetch_oidc_userinfo(self, access_token: str, settings) -> dict:
    endpoints = await self._discovered_endpoints(settings)
    async with httpx.AsyncClient(timeout=10.0) as client:
      resp = await client.get(
        endpoints['userinfo_endpoint'],
        headers={'Authorization': f'Bearer {access_token}'},
        follow_redirects=False,
      )
      resp.raise_for_status()
      return resp.json()

  @staticmethod
  def _mapped_oidc_roles(userinfo: dict, settings) -> list[str]:
    """Map validated IdP group/role claims to known local RBAC roles."""
    claim = userinfo.get(settings.oidc_role_claim, [])
    if isinstance(claim, str):
      claim = [claim]
    if not isinstance(claim, list):
      return []
    mapping = settings.oidc_role_mapping
    roles = [mapping[group] for group in claim if isinstance(group, str) and group in mapping]
    if not roles and settings.oidc_default_role:
      roles = [settings.oidc_default_role]
    return list(dict.fromkeys(roles))

  async def _upsert_oidc_user(self, userinfo: dict, settings) -> dict:
    """Provision an IdP identity and issue normal rotating ECLMS sessions.

    New identities remain inactive by default. A deployment can opt into JIT
    activation only with an explicit IdP-group-to-local-role mapping; this
    prevents a newly discovered external account from receiving an unscoped,
    role-less, or immediately unusable token.
    """
    email = userinfo.get('email')
    sub = userinfo.get('sub')
    if not email or not sub:
      raise UnauthorizedError('Insufficient claims from IdP')

    user = await self._users.get_by_email(email)
    if user is None:
      mapped_roles = self._mapped_oidc_roles(userinfo, settings)
      should_activate = settings.oidc_auto_activate and bool(mapped_roles)
      user = User(
        username=f'oidc_{sub[:8]}',
        email=email,
        full_name=userinfo.get('name', email.split('@')[0]),
        password_hash=hash_password(secrets.token_urlsafe(32)),
        organization_id=settings.oidc_default_org,
        is_active=should_activate,
      )
      await self._users.save(user)
      if mapped_roles:
        from infrastructure.database.seed import assign_role

        for role in mapped_roles:
          await assign_role(user.id, role)
        user.roles = mapped_roles

    if not user.is_active:
      raise UnauthorizedError('OIDC user is pending administrator activation')

    access, refresh = await self._issue_tokens(user, settings)
    if self._event_bus is not None:
      from backend.core.events import Event

      await self._event_bus.publish(
        Event(
          'identity.oidc_login',
          'identity',
          payload={'username': user.username},
          metadata={
            'entity_type': 'user',
            'entity_id': user.id,
            'actor_id': user.id,
            'organization_id': user.organization_id,
          },
        )
      )
    return {'access_token': access, 'refresh_token': refresh, 'token_type': 'bearer', 'user': self._public(user)}

  @staticmethod
  def _public(user: User) -> dict:
    return {
      'id': user.id,
      'username': user.username,
      'email': user.email,
      'full_name': user.full_name,
      'organization_id': user.organization_id,
    }
