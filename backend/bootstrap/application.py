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
from typing import Any

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware

from backend.api.gateway import APIGateway
from backend.api.middleware.errors import register_exception_handlers
from backend.api.middleware.limits import BodySizeLimitMiddleware, RateLimitMiddleware
from backend.api.middleware.metrics import MetricsMiddleware, render_metrics
from backend.api.middleware.security import SecurityHeadersMiddleware
from backend.api.middleware.trace import TraceContextMiddleware
from backend.bootstrap.container import ModuleContainer
from backend.config import get_settings
from backend.core.events import DurableEventBus, EventBus
from backend.core.logging import configure_logging, get_logger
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


def _start_scheduler(container: ModuleContainer, settings) -> Any:
  """Start the escalation sweep scheduler when enabled.

  Uses APScheduler's AsyncIOScheduler on the current (uvicorn) event
  loop.  Disabled by default so tests and simple deployments do not
  spawn background jobs.
  """
  if not settings.scheduler_enabled:
    return None
  try:
    from apscheduler.schedulers.asyncio import AsyncIOScheduler
    from apscheduler.triggers.interval import IntervalTrigger
  except ImportError:
    logger.warning('APScheduler not installed; escalation sweep scheduler disabled')
    return None

  service = container.get_service('workflow.service')
  scheduler = AsyncIOScheduler()

  async def run_sweep() -> None:
    try:
      await service.escalate_overdue()
    except Exception:
      logger.exception('Escalation sweep failed')

  scheduler.add_job(
    run_sweep,
    trigger=IntervalTrigger(minutes=settings.escalation_interval_minutes),
    id='workflow-escalation-sweep',
    replace_existing=True,
    max_instances=1,
    coalesce=True,
  )
  scheduler.start()
  logger.info('Started escalation sweep scheduler (every %s min)', settings.escalation_interval_minutes)
  return scheduler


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
  from infrastructure.database.seed import assign_role, seed_roles_permissions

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


def create_app() -> FastAPI:
  """Build and wire the ECLMS application."""
  settings = get_settings()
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
    db_ok = await check_database_health()
    if db_ok:
      # Alembic is the sole schema authority in any deployed environment
      # (ADR-001, roadmap item 8.5). Running Base.metadata.create_all alongside
      # migrations produced two model/migration divergences documented in the
      # migration files. Tests opt into a fast in-memory schema via
      # ECLMS_AUTO_CREATE_SCHEMA; a deployment starts after `alembic upgrade
      # head`.
      runtime_settings = get_settings()
      if runtime_settings.auto_create_schema:
        await create_schema()
      await _seed_dev_admin(runtime_settings)
    logger.info('Database health: %s', 'ok' if db_ok else 'unavailable')
    if isinstance(event_bus, DurableEventBus):
      await event_bus.start()
    scheduler = _start_scheduler(container, settings)
    yield
    if scheduler is not None:
      scheduler.shutdown(wait=False)
    if isinstance(event_bus, DurableEventBus):
      await event_bus.stop()
    logger.info('Shutting down %s', settings.app_name)
    container.shutdown_all()
    await dispose_database()

  # 4. API layer initialization
  app = FastAPI(title=settings.app_name, version=settings.app_version, lifespan=lifespan)
  app.add_middleware(MetricsMiddleware)
  app.add_middleware(TraceContextMiddleware)
  app.add_middleware(SecurityHeadersMiddleware, trusted_proxy=settings.trusted_proxy)
  if settings.rate_limit_enabled:
    app.add_middleware(
      RateLimitMiddleware,
      limit=settings.rate_limit_requests,
      window_seconds=settings.rate_limit_window_seconds,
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

    await require_permission(request, 'user.manage')
    return ok({
      'llm_api_url': settings.llm_api_url,
      'llm_api_key_set': bool(settings.llm_api_key),
      'llm_api_key_hint': _mask_secret(settings.llm_api_key),
      'llm_model': settings.llm_model,
      'llm_timeout_seconds': settings.llm_timeout_seconds
    }, get_trace_id())

  @app.patch('/api/v1/config/llm-settings')
  async def update_llm_settings(request: Request, payload: dict):
    """Update the LLM configuration (admin only, audited).

    Changing ``llm_api_url`` redirects contract text to a third party, so the
    change is validated, permission-guarded, and emitted as an audit event.
    """
    from backend.api.middleware.context import get_trace_id
    from backend.api.responses import ok
    from backend.api.security import require_permission
    from backend.core.events import Event
    from backend.core.exceptions import ValidationError

    actor = await require_permission(request, 'user.manage')

    changed: list[str] = []
    if payload.get('llm_api_url') is not None:
      url = str(payload['llm_api_url']).strip()
      if url and not url.startswith(('http://', 'https://')):
        raise ValidationError('llm_api_url must be an absolute http(s) URL')
      settings.llm_api_url = url
      changed.append('llm_api_url')
    if payload.get('llm_api_key') is not None:
      settings.llm_api_key = str(payload['llm_api_key'])
      changed.append('llm_api_key')
    if payload.get('llm_model') is not None:
      settings.llm_model = str(payload['llm_model'])
      changed.append('llm_model')
    if payload.get('llm_timeout_seconds') is not None:
      try:
        timeout = int(payload['llm_timeout_seconds'])
      except (TypeError, ValueError) as exc:
        raise ValidationError('llm_timeout_seconds must be an integer') from exc
      if not 1 <= timeout <= 300:
        raise ValidationError('llm_timeout_seconds must be between 1 and 300')
      settings.llm_timeout_seconds = timeout
      changed.append('llm_timeout_seconds')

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
      'llm_timeout_seconds': settings.llm_timeout_seconds
    }, get_trace_id())

  return app


app = create_app()
