"""User management application service (Phase 1 RBAC).

Provides user administration use cases (create, list, role assignment).
Authorization checks are performed by the RBAC middleware against the
permission codes held by the caller's roles.

Every mutation publishes an identity event (roadmap item 9.3): the module
previously published zero events, so logins, user creation, and role or
permission changes left no audit trail.
"""

from __future__ import annotations

from typing import TYPE_CHECKING

from backend.core.events import Event
from backend.core.exceptions import ConflictError, NotFoundError
from backend.modules.identity.application.auth_service import hash_password
from backend.modules.identity.domain.user import User

if TYPE_CHECKING:
  from backend.core.events import EventBus
  from infrastructure.database.repositories.user_repository import SqlUserRepository


class UserService:
  def __init__(self, repository: SqlUserRepository, event_bus: EventBus | None = None) -> None:
    self._repository = repository
    self._event_bus = event_bus

  async def create_user(
    self,
    *,
    username: str,
    email: str,
    full_name: str,
    password: str,
    organization_id: str = 'org-default',
    role: str | None = None,
    actor_id: str = 'system',
  ) -> User:
    existing = await self._repository.get_by_username(username)
    if existing is not None:
      raise ConflictError(f'Username already exists: {username}')
    if await self._repository.get_by_email(email) is not None:
      raise ConflictError(f'Email already exists: {email}')

    user = User(
      username=username,
      email=email,
      full_name=full_name,
      password_hash=hash_password(password),
      organization_id=organization_id,
    )
    await self._repository.save(user)
    await self._publish(
      Event('identity.user_created', 'identity', payload={'username': username, 'email': email},
            metadata={'entity_type': 'user', 'entity_id': user.id, 'actor_id': actor_id, 'organization_id': organization_id})
    )

    if role is not None:
      role_row = await self._repository.get_role_by_name(role)
      if role_row is None:
        raise NotFoundError(f'Role not found: {role}')
      await self._repository.assign_role(user.id, role_row['id'])
      await self._publish(
        Event('identity.role_assigned', 'identity', payload={'user_id': user.id, 'role': role},
              metadata={'entity_type': 'user', 'entity_id': user.id, 'actor_id': actor_id, 'organization_id': organization_id})
      )
    return user

  async def list_users(self, *, organization_id: str, limit: int = 100, offset: int = 0) -> list[User]:
    return await self._repository.list_all(organization_id=organization_id, limit=limit, offset=offset)

  async def count_users(self, *, organization_id: str) -> int:
    return await self._repository.count_users(organization_id=organization_id)

  async def list_roles(self) -> list[dict]:
    return await self._repository.list_roles()

  async def list_permissions(self) -> list[dict]:
    return await self._repository.list_permissions()

  async def role_permissions(self, role_name: str) -> set[str]:
    return await self._repository.role_permissions(role_name)

  async def replace_role_permissions(self, role_name: str, permissions: set[str]) -> bool:
    changed = await self._repository.replace_role_permissions(role_name, permissions)
    if changed:
      await self._publish(
        Event('identity.permission_changed', 'identity',
              payload={'role': role_name, 'permissions': sorted(permissions)},
              metadata={'entity_type': 'role', 'entity_id': role_name, 'actor_id': 'system'})
      )
    return changed

  async def user_permission_overrides(self, user_id: str) -> set[str]:
    return await self._repository.user_permission_overrides(user_id)

  async def effective_permissions(self, user_id: str) -> set[str]:
    return await self._repository.permissions_for_user(user_id)

  async def replace_user_permissions(self, user_id: str, permissions: dict[str, bool]) -> bool:
    changed = await self._repository.replace_user_permissions(user_id, permissions)
    if changed:
      await self._publish(
        Event('identity.permission_changed', 'identity',
              payload={'user_id': user_id, 'overrides': {k: v for k, v in sorted(permissions.items())}},
              metadata={'entity_type': 'user', 'entity_id': user_id, 'actor_id': 'system'})
      )
    return changed

  async def _target(self, user_id: str, organization_id: str) -> User:
    user = await self._repository.get_by_id(user_id)
    if user is None or user.organization_id != organization_id:
      raise NotFoundError('User not found')
    return user

  async def update_user(self, *, user_id: str, organization_id: str, actor_id: str, full_name: str | None = None, email: str | None = None) -> User:
    user = await self._target(user_id, organization_id)
    if email is not None and email != user.email:
      existing = await self._repository.get_by_email(email)
      if existing is not None and existing.id != user.id:
        raise ConflictError(f'Email already exists: {email}')
      user.email = email
    if full_name is not None:
      user.full_name = full_name
    await self._repository.save(user)
    await self._publish(Event('identity.user_updated', 'identity', payload={'user_id': user_id}, metadata={'entity_type': 'user', 'entity_id': user_id, 'actor_id': actor_id, 'organization_id': organization_id}))
    return user

  async def set_password(self, *, user_id: str, organization_id: str, actor_id: str, password: str) -> User:
    user = await self._target(user_id, organization_id)
    user.password_hash = hash_password(password)
    await self._repository.save(user)
    await self._publish(Event('identity.password_reset', 'identity', payload={'user_id': user_id}, metadata={'entity_type': 'user', 'entity_id': user_id, 'actor_id': actor_id, 'organization_id': organization_id}))
    return user

  async def set_active(self, *, user_id: str, organization_id: str, actor_id: str, is_active: bool) -> User:
    user = await self._target(user_id, organization_id)
    if is_active:
      user.activate()
    else:
      user.deactivate()
    await self._repository.save(user)
    await self._publish(Event('identity.user_status_changed', 'identity', payload={'user_id': user_id, 'is_active': is_active}, metadata={'entity_type': 'user', 'entity_id': user_id, 'actor_id': actor_id, 'organization_id': organization_id}))
    return user

  async def replace_roles(self, *, user_id: str, organization_id: str, actor_id: str, roles: list[str]) -> User:
    user = await self._target(user_id, organization_id)
    if not await self._repository.replace_roles(user_id, roles):
      raise NotFoundError('One or more roles not found')
    user.roles = roles
    await self._publish(Event('identity.roles_replaced', 'identity', payload={'user_id': user_id, 'roles': roles}, metadata={'entity_type': 'user', 'entity_id': user_id, 'actor_id': actor_id, 'organization_id': organization_id}))
    return user

  async def _publish(self, event: Event) -> None:
    if self._event_bus is not None:
      await self._event_bus.publish(event)
