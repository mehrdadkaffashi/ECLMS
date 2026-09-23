"""Identity & Access module (execution priority #1).

Phase 0 scope: basic authentication skeleton (login + current user).
Phase 1 scope: full user management and RBAC/ABAC authorization.
"""

from __future__ import annotations

from typing import TYPE_CHECKING

from backend.core.base.module import Module
from backend.modules.identity.application.auth_service import AuthService
from backend.modules.identity.application.authorization_service import AuthorizationService
from backend.modules.identity.application.offboarding_service import OffboardingService
from backend.modules.identity.application.user_service import UserService
from backend.modules.identity.interfaces import router
from backend.modules.identity.interfaces.offboarding_routes import router as offboarding_router

if TYPE_CHECKING:
  from backend.api.gateway import APIGateway
  from backend.bootstrap.container import ModuleContainer
  from backend.core.events import EventBus


class IdentityModule(Module):
  name = 'identity'
  version = '0.1.0'

  def initialize(self, container: ModuleContainer) -> None:
    from infrastructure.database.repositories import SqlRefreshTokenRepository, SqlUserRepository
    from infrastructure.database.repositories.offboarding_repository import SqlOffboardingRepository

    self._repositories = {
      'users': SqlUserRepository(),
      'refresh_tokens': SqlRefreshTokenRepository(),
      'offboarding': SqlOffboardingRepository(),
    }

  def register_services(self, container: ModuleContainer) -> None:
    repository = self._repositories['users']
    offboarding_repo = self._repositories['offboarding']
    event_bus = container.get_service('event_bus')
    auth_service = AuthService(repository, event_bus, self._repositories['refresh_tokens'])
    container.register_service('identity.auth', auth_service)
    container.register_service('identity.users', repository)
    container.register_service('identity.users.service', UserService(repository, event_bus))
    container.register_service('identity.authz', AuthorizationService(repository))
    # Offboarding depends on domain services that are registered by later
    # modules (contracts, documents, finances, obligations, workflow). Those
    # collaborators are optional here; the service resolves what is available
    # at call time.
    container.register_service(
      'identity.offboarding',
      OffboardingService(offboarding_repo, event_bus),
    )

  def register_routes(self, gateway: APIGateway) -> None:
    gateway.mount('identity', router)
    gateway.mount('identity', offboarding_router)

  def register_events(self, bus: EventBus) -> None:
    return None

  def health_check(self) -> dict:
    return {'name': self.name, 'version': self.version, 'status': 'ok'}
