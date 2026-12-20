"""Shared API authorization guards (RBAC + ABAC, ADR-002) + org scoping (ADR-007).

Reusable guards so every module enforces authentication, permission, and
organization-scope checks consistently.  Guards raise ECLMSError subclasses
which the central error handler maps to the response envelope:

    UnauthorizedError (401)  - missing/invalid bearer token
    ForbiddenError    (403)  - authenticated but missing permission

The tenant is always derived from the authenticated user, never from
request bodies (org scoping, ADR-007).  Every guard resolves the user once
per request and reads ``organization_id`` from the persisted row, so the JWT
``org`` claim is informational only and a moved or deactivated user takes
effect immediately rather than at token expiry.

Enforcement is per route: there is no global default-deny dependency, so a
route that omits a guard is silently public.  ``tests/test_phase69_hardening.py``
walks the live route table to catch that.

Usage:

    @router.post('/contracts')
    async def create_contract(payload: CreateContractRequest, request: Request):
      actor = await require_permission(request, 'contract.create')
      ...  # actor.id, actor.organization_id
"""

from __future__ import annotations

import logging

from fastapi import Request

from backend.api.abac import Actor, PolicyContext, PolicyEngine
from backend.core.exceptions import ForbiddenError, UnauthorizedError

__all__ = [
  'Actor',
  'current_actor',
  'current_organization_id',
  'current_user_id',
  'require_abac',
  'require_abac_only',
  'require_permission',
]

logger = logging.getLogger('eclms.api.security')


async def _publish_denied(
  request: Request,
  *,
  reason: str,
  actor_id: str | None = None,
  organization_id: str | None = None,
  detail: dict | None = None,
) -> None:
  """Record an authorization denial as an audit event (roadmap item 9.3).

  Best effort: a broken event bus must never change the denial outcome, so a
  publish failure is logged and swallowed.  Actor and organization are absent
  for unauthenticated requests - the audit row is then infrastructure-level
  (``organization_id`` NULL, visible to no tenant list), which is exactly the
  semantics the ``audit_events`` migration documents.
  """
  try:
    import hashlib

    from backend.core.events import Event

    metadata = {
      'entity_type': 'authz_decision',
      # audit_events.entity_id is VARCHAR(32); keep a deterministic digest while
      # the full request path lives in payload['path'].
      'entity_id': hashlib.sha256(request.url.path.encode('utf-8')).hexdigest()[:32],
      **({'actor_id': actor_id} if actor_id else {}),
      **({'organization_id': organization_id} if organization_id else {}),
    }
    bus = request.app.state.container.get_service('event_bus')
    await bus.publish(
      Event(
        'identity.authz_denied',
        'identity',
        payload={'reason': reason, 'path': request.url.path, 'method': request.method, **(detail or {})},
        metadata=metadata,
      )
    )
  except Exception:
    logger.warning('Failed to publish authz_denied event for %s', request.url.path, exc_info=True)


async def current_actor(request: Request) -> Actor:
  """Resolve and return the authenticated user (id + organization).

  Cached on ``request.state`` so a route that calls more than one guard
  does not re-decode the JWT and re-load the user (roadmap item 9.8).
  Raises UnauthorizedError when no valid bearer token is present.
  """
  cached = getattr(request.state, 'eclms_actor', None)
  if cached is not None:
    return cached
  token = request.headers.get('Authorization', '')
  if not token.lower().startswith('bearer '):
    await _publish_denied(request, reason='missing_bearer_token')
    raise UnauthorizedError('Missing bearer token')
  auth = request.app.state.container.get_service('identity.auth')
  try:
    user = await auth.resolve_user(token[7:])
  except UnauthorizedError:
    await _publish_denied(request, reason='invalid_or_expired_token')
    raise
  actor = Actor(id=user.id, organization_id=user.organization_id)
  request.state.eclms_actor = actor
  return actor


async def current_user_id(request: Request) -> str:
  """Resolve and return the authenticated user id."""
  return (await current_actor(request)).id


async def current_organization_id(request: Request) -> str:
  """Resolve and return the authenticated user's organization id."""
  return (await current_actor(request)).organization_id


async def _permissions_for(request: Request, actor: Actor) -> set[str]:
  cached = getattr(request.state, 'eclms_permissions', None)
  if cached is not None:
    return cached
  authz = request.app.state.container.get_service('identity.authz')
  permissions = await authz.permissions_for(actor.id)
  request.state.eclms_permissions = permissions
  return permissions


async def require_permission(request: Request, permission: str) -> Actor:
  """Return the actor, raising Unauthorized/Forbidden as appropriate."""
  actor = await current_actor(request)
  permissions = await _permissions_for(request, actor)
  if permission not in permissions:
    await _publish_denied(
      request,
      reason='missing_permission',
      actor_id=actor.id,
      organization_id=actor.organization_id,
      detail={'permission': permission},
    )
    raise ForbiddenError(f'Missing permission: {permission}')
  return actor


def _get_policy_engine(request: Request) -> PolicyEngine:
  return request.app.state.container.get_service('abac.engine')


async def require_abac(
  request: Request,
  permission: str | None = None,
  *,
  resource: object | None = None,
  action: str | None = None,
) -> Actor:
  """Authorize using RBAC permission and optional ABAC policies.

  - If ``permission`` is given, RBAC check is performed first.
  - ABAC policy engine is evaluated with context (actor, resource, action).
  - With no registered policies, ABAC is a no-op (RBAC-only).
  """
  actor = await current_actor(request)

  if permission:
    permissions = await _permissions_for(request, actor)
    if permission not in permissions:
      await _publish_denied(
        request,
        reason='missing_permission',
        actor_id=actor.id,
        organization_id=actor.organization_id,
        detail={'permission': permission, 'action': action},
      )
      raise ForbiddenError(f'Missing permission: {permission}')

  engine = _get_policy_engine(request)
  if engine._policies:
    ctx = PolicyContext(
      actor=actor,
      resource=resource,
      action=action,
      environment={
        'client_ip': request.client.host if request.client else None,
        'user_agent': request.headers.get('user-agent'),
      },
    )
    if not engine.evaluate(ctx):
      await _publish_denied(
        request,
        reason='abac_policy',
        actor_id=actor.id,
        organization_id=actor.organization_id,
        detail={'action': action},
      )
      raise ForbiddenError('Access denied by ABAC policy')

  return actor


async def require_abac_only(
  request: Request,
  *,
  resource: object | None = None,
  action: str | None = None,
) -> Actor:
  """Authorize using ABAC policies only (no RBAC permission check)."""
  return await require_abac(request, permission=None, resource=resource, action=action)
