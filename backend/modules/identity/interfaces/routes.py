"""Identity API routes (API_CONTRACT_SPECIFICATION section 4.1).

    POST /api/v1/identity/auth/login     (public)
    GET  /api/v1/identity/auth/me        (authenticated)
    GET  /api/v1/identity/auth/oidc/start  (public) - redirect to IdP
    GET  /api/v1/identity/auth/oidc/callback (public) - OIDC callback
    POST /api/v1/identity/users          (user.manage)
    GET  /api/v1/identity/users          (user.manage)
    GET  /api/v1/identity/roles          (authenticated)

Controllers only validate requests and delegate to the application layer.
Authorization is enforced by the shared RBAC guards.
"""

from __future__ import annotations

import httpx
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, RedirectResponse
from pydantic import BaseModel, Field

from backend.api.middleware.context import get_trace_id
from backend.api.responses import ok
from backend.api.security import current_user_id, require_permission
from backend.core.exceptions import ExternalServiceError, ForbiddenError, NotFoundError, UnauthorizedError
from backend.modules.identity.application.auth_service import AuthService
from backend.modules.identity.application.user_service import UserService

router = APIRouter(tags=['identity'])


def _guard_error(code: str, message: str) -> ForbiddenError:
  exc = ForbiddenError(message)
  exc.code = code
  return exc


class LoginRequest(BaseModel):
  username: str = Field(min_length=1)
  password: str = Field(min_length=1)


class RefreshTokenRequest(BaseModel):
  refresh_token: str | None = Field(default=None, min_length=1)


class LogoutRequest(BaseModel):
  refresh_token: str | None = Field(default=None, min_length=1)


def _set_refresh_cookie(response, refresh_token: str, request: Request):
  response.set_cookie('eclms_refresh', refresh_token, httponly=True, secure=request.url.scheme == 'https', samesite='strict', max_age=60 * 60 * 24 * 14, path='/api/v1/identity/auth')
  return response


class CreateUserRequest(BaseModel):
  username: str = Field(min_length=1, max_length=100)
  email: str = Field(min_length=3, max_length=200)
  full_name: str = Field(min_length=1, max_length=200)
  password: str = Field(min_length=8, max_length=128)
  role: str | None = Field(default=None, max_length=100)


class OIDCCallbackRequest(BaseModel):
  code: str
  state: str


class RolePermissionsRequest(BaseModel):
  permissions: list[str]


class UserPermissionsRequest(BaseModel):
  permissions: dict[str, bool]


class UpdateUserRequest(BaseModel):
  full_name: str | None = Field(default=None, min_length=1, max_length=200)
  email: str | None = Field(default=None, min_length=3, max_length=200)


class UserPasswordRequest(BaseModel):
  password: str = Field(min_length=8, max_length=128)


class UserStatusRequest(BaseModel):
  is_active: bool


class UserRolesRequest(BaseModel):
  roles: list[str] = Field(min_length=1, max_length=10)


def _auth(request: Request) -> AuthService:
  return request.app.state.container.get_service('identity.auth')


def _users(request: Request) -> UserService:
  return request.app.state.container.get_service('identity.users.service')


@router.post('/auth/login')
async def login(payload: LoginRequest, request: Request):
  result = await _auth(request).login(payload.username, payload.password)
  response = JSONResponse(content=ok(result, get_trace_id()))
  return _set_refresh_cookie(response, result['refresh_token'], request)


@router.post('/auth/refresh')
async def refresh_token(request: Request, payload: RefreshTokenRequest | None = None):
  """Rotate a refresh token for a fresh access/refresh pair (roadmap item 9.1)."""
  refresh = (payload.refresh_token if payload else None) or request.cookies.get('eclms_refresh')
  if not refresh:
    raise UnauthorizedError('Refresh session is missing')
  result = await _auth(request).refresh_token(refresh)
  response = JSONResponse(content=ok(result, get_trace_id()))
  return _set_refresh_cookie(response, result['refresh_token'], request)


@router.post('/auth/logout')
async def logout(request: Request, payload: LogoutRequest | None = None):
  """Revoke the presented refresh token (roadmap item 9.1)."""
  refresh = (payload.refresh_token if payload else None) or request.cookies.get('eclms_refresh')
  if refresh:
    await _auth(request).revoke_token(refresh)
  response = JSONResponse(content=ok({'success': True}, get_trace_id()))
  response.delete_cookie('eclms_refresh', path='/api/v1/identity/auth')
  return response


@router.get('/auth/me')
async def me(request: Request):
  actor_id = await current_user_id(request)
  user = await _auth(request).resolve_user_by_id(actor_id)
  return ok(AuthService._public(user), get_trace_id())


@router.get('/auth/me/permissions')
async def my_permissions(request: Request):
  """Return the authenticated user's effective permissions for UI gating."""
  actor_id = await current_user_id(request)
  permissions = await _users(request).effective_permissions(actor_id)
  return ok({'permissions': sorted(permissions)}, get_trace_id())


# OIDC endpoints
@router.get('/auth/oidc/start')
async def oidc_start(request: Request):
  """Redirect user to OIDC IdP for authentication.

  The ``state`` is a JWT we sign carrying the nonce; callers cannot supply
  their own, which is what closed the CSRF window (roadmap item 9.2).
  """
  state_value, nonce = _auth(request).create_oidc_state()
  url = await _auth(request).oidc_authorization_url(state_value, nonce)
  return RedirectResponse(url=url)


@router.get('/auth/oidc/callback')
async def oidc_callback(request: Request, code: str, state: str):
  """Handle OIDC callback from IdP, exchange code for tokens, issue internal JWT."""
  try:
    result = await _auth(request).oidc_exchange_code(code, state)
  except httpx.HTTPError:
    # Provider exception text can contain URLs, request details, or upstream
    # response fragments. Keep diagnostics in server logs, not API responses.
    exc = ExternalServiceError('Identity provider token exchange failed')
    exc.code = 'OIDC_EXCHANGE_FAILED'
    raise exc
  return ok(result, get_trace_id())


@router.post('/users')
async def create_user(payload: CreateUserRequest, request: Request):
  actor = await require_permission(request, 'user.manage')
  user = await _users(request).create_user(
    **payload.model_dump(exclude_none=True),
    organization_id=actor.organization_id,
    actor_id=actor.id,
  )
  return ok(AuthService._public(user), get_trace_id())


@router.get('/users')
async def list_users(request: Request, limit: int = 100, offset: int = 0):
  actor = await require_permission(request, 'user.manage')
  limit = max(1, min(limit, 200))
  offset = max(0, offset)
  users = await _users(request).list_users(organization_id=actor.organization_id, limit=limit, offset=offset)
  total = await _users(request).count_users(organization_id=actor.organization_id)
  return ok(
    {
      'items': [
        {**AuthService._public(u), 'roles': u.roles, 'is_active': u.is_active} for u in users
      ],
      'total': total,
      'limit': limit,
      'offset': offset,
    },
    get_trace_id(),
  )


@router.get('/directory')
async def list_directory(request: Request, limit: int = 200):
  """Lightweight active-colleague directory for delegation pickers (no emails)."""
  actor = await require_permission(request, 'contract.read')
  limit = max(1, min(limit, 500))
  users = await _users(request).list_users(organization_id=actor.organization_id, limit=limit, offset=0)
  return ok(
    {
      'items': [
        {'id': u.id, 'username': u.username, 'full_name': u.full_name, 'roles': u.roles}
        for u in users
        if u.is_active is not False
      ]
    },
    get_trace_id(),
  )


@router.get('/roles')
async def list_roles(request: Request):
  await require_permission(request, 'user.manage')
  roles = await _users(request).list_roles()
  permissions = await _users(request).list_permissions()
  return ok({'roles': roles, 'permissions': permissions}, get_trace_id())


@router.get('/roles/{role_name}/permissions')
async def role_permissions(role_name: str, request: Request):
  await require_permission(request, 'user.manage')
  service = _users(request)
  permissions = await service.role_permissions(role_name)
  all_permissions = await service.list_permissions()
  return ok({'role': role_name, 'permissions': sorted(permissions), 'all_permissions': all_permissions}, get_trace_id())


@router.put('/roles/{role_name}/permissions')
async def replace_role_permissions(role_name: str, payload: RolePermissionsRequest, request: Request):
  await require_permission(request, 'user.manage')
  if role_name == 'ADMIN':
    raise _guard_error('ROLE_PROTECTED', 'The ADMIN role cannot be reduced through this screen')
  if not await _users(request).replace_role_permissions(role_name, set(payload.permissions)):
    raise NotFoundError(f'Role not found: {role_name}')
  return ok({'role': role_name, 'permissions': sorted(set(payload.permissions))}, get_trace_id())


@router.get('/users/{user_id}/permissions')
async def user_permissions(user_id: str, request: Request):
  actor = await require_permission(request, 'user.manage')
  await _users(request)._target(user_id, actor.organization_id)
  service = _users(request)
  overrides = await service.user_permission_overrides(user_id)
  effective = await service.effective_permissions(user_id)
  permissions = await service.list_permissions()
  return ok({'user_id': user_id, 'overrides': sorted(overrides), 'effective': sorted(effective), 'all_permissions': permissions}, get_trace_id())


@router.put('/users/{user_id}/permissions')
async def replace_user_permissions(user_id: str, payload: UserPermissionsRequest, request: Request):
  actor = await require_permission(request, 'user.manage')
  await _users(request)._target(user_id, actor.organization_id)
  if not await _users(request).replace_user_permissions(user_id, payload.permissions):
    raise NotFoundError(f'User not found: {user_id}')
  return ok({'user_id': user_id, 'overrides': payload.permissions}, get_trace_id())


@router.patch('/users/{user_id}')
async def update_user(user_id: str, payload: UpdateUserRequest, request: Request):
  actor = await require_permission(request, 'user.manage')
  user = await _users(request).update_user(user_id=user_id, organization_id=actor.organization_id, actor_id=actor.id, **payload.model_dump(exclude_none=True))
  return ok({**AuthService._public(user), 'roles': user.roles, 'is_active': user.is_active}, get_trace_id())


@router.post('/users/{user_id}/password')
async def reset_user_password(user_id: str, payload: UserPasswordRequest, request: Request):
  actor = await require_permission(request, 'user.manage')
  user = await _users(request).set_password(user_id=user_id, organization_id=actor.organization_id, actor_id=actor.id, password=payload.password)
  return ok({'user_id': user.id, 'password_reset': True}, get_trace_id())


@router.post('/users/{user_id}/status')
async def set_user_status(user_id: str, payload: UserStatusRequest, request: Request):
  actor = await require_permission(request, 'user.manage')
  if user_id == actor.id and not payload.is_active:
    raise _guard_error('SELF_DEACTIVATION', 'Administrators cannot deactivate their own account')
  user = await _users(request).set_active(user_id=user_id, organization_id=actor.organization_id, actor_id=actor.id, is_active=payload.is_active)
  return ok({**AuthService._public(user), 'roles': user.roles, 'is_active': user.is_active}, get_trace_id())


@router.delete('/users/{user_id}')
async def deactivate_user(user_id: str, request: Request):
  actor = await require_permission(request, 'user.manage')
  if user_id == actor.id:
    raise _guard_error('SELF_DEACTIVATION', 'Administrators cannot delete their own account')
  user = await _users(request).set_active(user_id=user_id, organization_id=actor.organization_id, actor_id=actor.id, is_active=False)
  return ok({'user_id': user.id, 'deleted': False, 'deactivated': True}, get_trace_id())


@router.post('/users/{user_id}/restore')
async def restore_user(user_id: str, request: Request):
  actor = await require_permission(request, 'user.manage')
  user = await _users(request).set_active(user_id=user_id, organization_id=actor.organization_id, actor_id=actor.id, is_active=True)
  return ok({**AuthService._public(user), 'roles': user.roles, 'is_active': user.is_active}, get_trace_id())


@router.put('/users/{user_id}/roles')
async def replace_user_roles(user_id: str, payload: UserRolesRequest, request: Request):
  actor = await require_permission(request, 'user.manage')
  roles = list(dict.fromkeys(payload.roles))
  if user_id == actor.id and 'ADMIN' not in roles:
    raise _guard_error('SELF_DEMOTION', 'Administrators cannot remove their own ADMIN role')
  user = await _users(request).replace_roles(user_id=user_id, organization_id=actor.organization_id, actor_id=actor.id, roles=roles)
  return ok({**AuthService._public(user), 'roles': user.roles, 'is_active': user.is_active}, get_trace_id())
