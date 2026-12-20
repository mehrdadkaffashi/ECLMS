"""Application bootstrap (BACKEND_BOOTSTRAP_ARCHITECTURE.md).

Implements the deterministic startup sequence:

    1. Core initialization (logging, config, exceptions)
    2. Infrastructure layer (database)
    3. Domain module loading (in dependency order)
    4. API layer initialization (gateway, middleware, versioning)
    5. Event system activation
    6. System health validation

Module wiring happens at app-construction time so routes are available
before the event loop starts; the lifespan context owns only
infrastructure lifecycle (database connect/dispose).
"""

from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator

from backend.api.gateway import APIGateway
from backend.api.middleware.distributed_rate_limit import DistributedRateLimitMiddleware
from backend.api.middleware.errors import register_exception_handlers
from backend.api.middleware.limits import BodySizeLimitMiddleware, RateLimitMiddleware
from backend.api.middleware.metrics import MetricsMiddleware, render_metrics
from backend.api.middleware.security import SecurityHeadersMiddleware
from backend.api.middleware.trace import TraceContextMiddleware
from backend.bootstrap.container import ModuleContainer
from backend.bootstrap.scheduler import start_scheduler
from backend.config import get_settings
from backend.core.events import DurableEventBus, EventBus
from backend.core.logging import configure_logging, get_logger
from backend.core.observability import configure_tracing
from backend.modules.registry import get_modules
from infrastructure.database import (
  check_database_health,
  create_schema,
  database_pool_stats,
  dispose_database,
  init_database,
)
from infrastructure.messaging import RedisBroker

logger = get_logger('eclms.bootstrap')


class LLMProfilePayload(BaseModel):
  """Validated operator-managed LLM profile input."""

  model_config = ConfigDict(extra='forbid')

  name: str = Field(min_length=1, max_length=100)
  llm_api_url: str = Field(default='', max_length=2048)
  llm_api_key: str | None = Field(default=None, max_length=4096)
  llm_model: str = Field(default='', max_length=200)
  llm_timeout_seconds: int = Field(default=30, ge=1, le=300)

  @field_validator('llm_api_url')
  @classmethod
  def validate_url(cls, value: str) -> str:
    value = value.strip()
    if value:
      from backend.core.security.url_safety import is_safe_outbound_url
      if not is_safe_outbound_url(value, allow_private=True):
        raise ValueError('llm_api_url must be a valid http(s) URL and must not target metadata/link-local addresses')
    return value


class LLMTestConnectionRequest(BaseModel):
  model_config = ConfigDict(extra='forbid')

  profile_name: str | None = Field(default=None, max_length=100)
  llm_api_url: str = Field(default='', max_length=2048)
  llm_api_key: str = Field(default='', max_length=4096)
  llm_model: str = Field(default='', max_length=200)
  llm_timeout_seconds: int = Field(default=15, ge=1, le=60)

  @field_validator('llm_api_url')
  @classmethod
  def validate_url(cls, value: str) -> str:
    value = value.strip()
    if value:
      from backend.core.security.url_safety import is_safe_outbound_url
      if not is_safe_outbound_url(value, allow_private=True):
        raise ValueError('llm_api_url must be a valid http(s) URL and must not target metadata/link-local addresses')
    return value


class LLMSettingsPatch(BaseModel):
  model_config = ConfigDict(extra='forbid')

  profiles: list[LLMProfilePayload] | None = None
  active_llm_profile: str | None = Field(default=None, max_length=100)
  llm_api_url: str | None = Field(default=None, max_length=2048)
  llm_api_key: str | None = Field(default=None, max_length=4096)
  llm_model: str | None = Field(default=None, max_length=200)
  llm_timeout_seconds: int | None = Field(default=None, ge=1, le=300)

  @field_validator('llm_api_url')
  @classmethod
  def validate_url(cls, value: str | None) -> str | None:
    if value is None:
      return None
    value = value.strip()
    if value:
      from backend.core.security.url_safety import is_safe_outbound_url
      if not is_safe_outbound_url(value, allow_private=True):
        raise ValueError('llm_api_url must be a valid http(s) URL and must not target metadata/link-local addresses')
    return value


def _mask_secret(value: str) -> str | None:
  """Return a non-reversible hint for a configured secret, or None."""
  if not value:
    return None
  return f'****{value[-4:]}' if len(value) > 4 else '****'


def _build_event_bus(settings) -> DurableEventBus | EventBus:
  """Select the event bus based on configured transport.

  ``memory`` (default) uses the in-process bus.  ``redis`` persists every
  event to a Redis stream for at-least-once delivery and crash recovery.

  The after-commit deferral hook is installed either way so an event published
  inside a unit of work is dispatched only once the transaction is durable.
  """
  from backend.core.events import set_transaction_hooks
  from infrastructure.database import after_commit

  set_transaction_hooks(after_commit)

  if settings.event_transport == 'redis':
    broker = RedisBroker(
      url=settings.redis_url,
      stream=settings.redis_event_stream,
      group=settings.redis_consumer_group,
      consumer=settings.redis_consumer_name,
    )
    logger.info('Event transport: durable (Redis)')
    return DurableEventBus(broker)
  logger.info('Event transport: memory')
  return EventBus()


async def _seed_dev_admin(settings) -> None:
  """Seed RBAC roles/permissions and, in development only, a bootstrap admin.

  Roles and permissions are always seeded — they are part of the schema
  contract, not test data.  The bootstrap ``admin`` account is created only
  when ``settings.seed_dev_admin`` is true; ``Settings`` forces that flag
  off for production/staging so a real deployment can never start with a
  known password.  Production provisions its first administrator out of
  band (see DEPLOYMENT.md).
  """
  from backend.modules.identity.application.auth_service import hash_password
  from backend.modules.identity.domain.user import User
  from infrastructure.database import unit_of_work
  from infrastructure.database.repositories import SqlUserRepository
  from infrastructure.database.seed import assign_role, seed_demo_contracts, seed_roles_permissions

  # Roles/permissions, the admin row, and its role link are one transaction:
  # an admin account that exists without the ADMIN role is a footgun, and a
  # half-seeded role catalog breaks the RBAC guards on every request.
  async with unit_of_work():
    await seed_roles_permissions()

    if not settings.seed_dev_admin:
      return

    username = settings.dev_admin_username
    repository = SqlUserRepository()
    if await repository.get_by_username(username) is None:
      admin = User(
        username=username,
        email=f'{username}@eclms.local',
        full_name='System Administrator',
        password_hash=hash_password(settings.dev_admin_password),
        organization_id='org-default',
      )
      await repository.save(admin)
      await assign_role(admin.id, 'ADMIN')
      logger.warning('Seeded development admin user %r - do not use this in a real deployment', username)

    admin = await repository.get_by_username(username)
    if admin is not None and settings.seed_demo_data:
      await seed_demo_contracts(owner_id=admin.id)


def create_app() -> FastAPI:
  """Build and wire the ECLMS application."""
  settings = get_settings()
  from backend.config.llm_persistence import load_llm_settings
  load_llm_settings(settings)
  configure_logging(settings.log_level, json_output=settings.json_logs)

  # 1. Core initialization
  container = ModuleContainer()
  event_bus = _build_event_bus(settings)
  container.register_service('event_bus', event_bus)
  container.register_service('settings', settings)

  # 3. Domain module loading (in dependency order)
  for module in get_modules():
    container.register(module)
  container.initialize()
  container.register_all_services()

  # 2/6. Infrastructure lifecycle
  @asynccontextmanager
  async def lifespan(application: FastAPI):
    logger.info('Starting %s v%s (%s)', settings.app_name, settings.app_version, settings.environment)
    init_database()
    runtime_settings = get_settings()
    # Test-only SQLite runs start with an empty database.  Create the ORM
    # schema before probing health so the probe does not prevent the schema
    # bootstrap from running.  Deployed environments keep Alembic as the
    # sole schema authority and leave this disabled.
    if runtime_settings.auto_create_schema:
      await create_schema()
    db_ok = await check_database_health()
    if db_ok:
      # Alembic is the sole schema authority in any deployed environment
      # (ADR-001, roadmap item 8.5). Running Base.metadata.create_all alongside
      # migrations produced two model/migration divergences documented in the
      # migration files. Tests opt into a fast in-memory schema via
      # ECLMS_AUTO_CREATE_SCHEMA; a deployment starts after `alembic upgrade
      # head`.
      await _seed_dev_admin(runtime_settings)
    logger.info('Database health: %s', 'ok' if db_ok else 'unavailable')
    if isinstance(event_bus, DurableEventBus):
      await event_bus.start()
    scheduler = start_scheduler(container, settings)
    yield
    if scheduler is not None:
      scheduler.shutdown(wait=False)
    if isinstance(event_bus, DurableEventBus):
      await event_bus.stop()
    logger.info('Shutting down %s', settings.app_name)
    for service_name in ('integration.webhooks', 'integration.connectors', 'integration.sms'):
      try:
        service = container.get_service(service_name)
      except KeyError:
        continue
      close = getattr(service, 'aclose', None)
      if close is not None:
        await close()
    container.shutdown_all()
    await dispose_database()

  # 4. API layer initialization
  app = FastAPI(title=settings.app_name, version=settings.app_version, lifespan=lifespan)
  configure_tracing(app, settings)
  app.add_middleware(MetricsMiddleware)
  app.add_middleware(TraceContextMiddleware)
  app.add_middleware(SecurityHeadersMiddleware, trusted_proxy=settings.trusted_proxy)
  if settings.rate_limit_distributed:
    app.add_middleware(
      DistributedRateLimitMiddleware,
      limit=settings.rate_limit_requests,
      window_seconds=settings.rate_limit_window_seconds,
      login_limit=settings.login_rate_limit_requests,
      login_window_seconds=settings.login_rate_limit_window_seconds,
      redis_url=settings.rate_limit_redis_url or settings.redis_url,
      trusted_proxy=settings.trusted_proxy,
    )
  elif settings.rate_limit_enabled:
    app.add_middleware(
      RateLimitMiddleware,
      limit=settings.rate_limit_requests,
      window_seconds=settings.rate_limit_window_seconds,
      login_limit=settings.login_rate_limit_requests,
      login_window_seconds=settings.login_rate_limit_window_seconds,
      trusted_proxy=settings.trusted_proxy,
    )
  if settings.max_request_bytes > 0:
    app.add_middleware(BodySizeLimitMiddleware, max_bytes=settings.max_request_bytes)
  app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=['*'],
    allow_headers=['*'],
  )
  register_exception_handlers(app)

  gateway = APIGateway(app)
  for module in container.modules():
    gateway.register_module(module)
    gateway.add_health(module)
  gateway.activate()

  # 5. Event system activation
  container.register_all_events()

  app.state.container = container
  app.state.event_bus = event_bus

  @app.get('/health')
  async def health():
    return {
      'status': 'ok',
      'app': settings.app_name,
      'version': settings.app_version,
      'database': 'ok' if await check_database_health() else 'unavailable',
      'database_pool': database_pool_stats(),
      'modules': container.health_checks(),
    }

  @app.get('/live')
  async def live():
    """Liveness: the process is up and accepting requests (no external checks)."""
    return {'status': 'alive'}

  @app.get('/ready')
  async def ready():
    """Readiness: the app can serve traffic (database reachable, modules healthy)."""
    db_ok = await check_database_health()
    return JSONResponse(
      status_code=200 if db_ok else 503,
      content={'status': 'ready' if db_ok else 'not_ready', 'database': 'ok' if db_ok else 'unavailable'},
    )

  @app.get('/metrics', response_class=Response)
  async def metrics():
    from fastapi.responses import PlainTextResponse
    return PlainTextResponse(render_metrics())

  @app.get('/api/v1/config/llm-settings')
  async def get_llm_settings(request: Request):
    """Return the LLM configuration without ever disclosing the secret.

    The API key is write-only: callers receive presence and a masked hint so
    the UI can show whether a key is configured, never the key itself
    (Security_Standards.md - secrets are not readable over the API).
    """
    from backend.api.middleware.context import get_trace_id
    from backend.api.responses import ok
    from backend.api.security import require_permission
    from backend.config.llm_persistence import get_active_profile, get_profiles

    await require_permission(request, 'user.manage')
    return ok({
      'llm_api_url': settings.llm_api_url,
      'llm_api_key_set': bool(settings.llm_api_key),
      'llm_api_key_hint': _mask_secret(settings.llm_api_key),
      'llm_model': settings.llm_model,
      'llm_timeout_seconds': settings.llm_timeout_seconds,
      'active_llm_profile': get_active_profile(settings),
      'llm_profiles': get_profiles(settings),
    }, get_trace_id())

  @app.post('/api/v1/config/llm-test-connection')
  async def test_llm_connection(request: Request, payload: LLMTestConnectionRequest):
    """Ping an LLM endpoint to verify URL/key/model before saving.

    Accepts either a stored ``profile_name`` (credentials resolved
    server-side, never echoed) or explicit ``llm_api_url``/``llm_api_key``/
    ``llm_model``/``llm_timeout_seconds`` fields for an unsaved draft.
    Nothing is persisted and nothing secret is returned.
    """
    from backend.api.middleware.context import get_trace_id
    from backend.api.responses import ok
    from backend.api.security import require_permission
    from backend.config.llm_persistence import get_profile_credentials
    from backend.core.exceptions import ValidationError
    from backend.modules.intelligence.application.review_provider import probe_llm_connection

    await require_permission(request, 'user.manage')

    url = payload.llm_api_url
    key = payload.llm_api_key
    model = payload.llm_model.strip()
    timeout = payload.llm_timeout_seconds
    profile_name = payload.profile_name

    if profile_name:
      stored = get_profile_credentials(settings, str(profile_name))
      if stored is None:
        raise ValidationError(f'Unknown LLM profile: {profile_name}')
      url = url or stored['llm_api_url']
      key = key or stored['llm_api_key']
      model = model or stored['llm_model']
      if timeout is None:
        timeout = stored['llm_timeout_seconds']

    timeout_value = timeout

    result = await probe_llm_connection(api_url=url, api_key=key, model=model, timeout_seconds=timeout_value)
    return ok(result, get_trace_id())

  @app.patch('/api/v1/config/llm-settings')
  async def update_llm_settings(request: Request, payload: LLMSettingsPatch):
    """Update the LLM configuration (admin only, audited).

    Changing ``llm_api_url`` redirects contract text to a third party, so the
    change is validated, permission-guarded, and emitted as an audit event.

    ``payload`` accepts either the legacy flat fields OR a set of named
    profiles plus an ``active_llm_profile`` selector:
      {
        "profiles": [{"name": "openai", "llm_api_url": "...", "llm_api_key": "...", "llm_model": "...", "llm_timeout_seconds": 30}],
        "active_llm_profile": "openai"
      }
    """
    from backend.api.middleware.context import get_trace_id
    from backend.api.responses import ok
    from backend.api.security import require_permission
    from backend.config.llm_persistence import get_active_profile, get_profiles
    from backend.core.events import Event
    actor = await require_permission(request, 'user.manage')
    changed: list[str] = []

    # New-style: named LLM profiles (selectable endpoints).
    if payload.profiles is not None or payload.active_llm_profile is not None:
      from backend.config.llm_persistence import save_llm_settings

      profiles = [profile.model_dump() for profile in payload.profiles] if payload.profiles is not None else None
      if profiles is not None:
        for profile in profiles:
          profile['name'] = profile['name'].strip()
          url = str(profile.get('llm_api_url') or '').strip()
          profile['llm_api_url'] = url
      active = payload.active_llm_profile
      save_llm_settings(settings, profiles=profiles, active_profile=active)
      changed = ['llm_profiles'] if profiles is not None else []
      if active:
        changed.append('active_llm_profile')
      settings.ai_review_provider = 'llm'
    else:
      # Legacy flat-style update.
      if payload.llm_api_url is not None:
        url = payload.llm_api_url
        settings.llm_api_url = url
        changed.append('llm_api_url')
      if payload.llm_api_key is not None:
        settings.llm_api_key = payload.llm_api_key
        changed.append('llm_api_key')
      if payload.llm_model is not None:
        settings.llm_model = payload.llm_model
        changed.append('llm_model')
      if payload.llm_timeout_seconds is not None:
        timeout = payload.llm_timeout_seconds
        settings.llm_timeout_seconds = timeout
        changed.append('llm_timeout_seconds')
      if changed:
        from backend.config.llm_persistence import save_llm_settings
        save_llm_settings(settings)

    if changed:
      await event_bus.publish(Event(
        event_type='config.llm_settings_updated',
        source_module='config',
        payload={'fields': changed, 'llm_api_url': settings.llm_api_url, 'llm_model': settings.llm_model},
        metadata={
          'entity_type': 'config',
          'entity_id': 'llm-settings',
          'actor_id': actor.id,
          'organization_id': actor.organization_id,
        },
      ))

    return ok({
      'llm_api_url': settings.llm_api_url,
      'llm_api_key_set': bool(settings.llm_api_key),
      'llm_api_key_hint': _mask_secret(settings.llm_api_key),
      'llm_model': settings.llm_model,
      'llm_timeout_seconds': settings.llm_timeout_seconds,
      'active_llm_profile': get_active_profile(settings),
      'llm_profiles': get_profiles(settings),
    }, get_trace_id())

  return app


app = create_app()
