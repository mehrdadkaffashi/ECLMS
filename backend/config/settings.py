"""Runtime configuration (deployment/09_Runtime_Configuration.md).

Configuration is hierarchical and environment-driven.  Sensitive values
(secrets) must never be defined here; they come from environment
variables, secret stores, or deployment profiles.
"""

from __future__ import annotations

from functools import lru_cache
from urllib.parse import urlsplit

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from backend.core.security.secrets import validate_fernet_key

#: Marker value in .env.example.  Production/staging must supply a real secret.
DEV_SECRET_MARKER = 'dev-only-insecure-secret-key-please-rotate-0123456789'
PROD_ENVIRONMENTS = ('production', 'staging')


class Settings(BaseSettings):
  model_config = SettingsConfigDict(
    env_prefix='ECLMS_',
    env_file='.env',
    env_file_encoding='utf-8',
    extra='ignore',
    case_sensitive=False,
  )

  app_name: str = 'ECLMS'
  app_version: str = '0.1.0'
  environment: str = 'development'

  # Development provisioning
  #: Seed the throwaway ``admin`` account on startup.  Forced off in
  #: production/staging by ``_validate_secrets_for_environment`` so a real
  #: deployment can never come up with a known password.
  seed_dev_admin: bool = True
  #: Optional development portfolio for local demos; disabled by default.
  seed_demo_data: bool = False
  dev_admin_username: str = 'admin'
  dev_admin_password: str = Field(default='admin', repr=False)

  # Logging
  log_level: str = 'INFO'
  json_logs: bool = True

  # OpenTelemetry tracing. Disabled until an operator explicitly enables it.
  otel_enabled: bool = False
  otel_service_name: str = Field(default='eclms-api', min_length=1, max_length=200)
  otel_exporter_endpoint: str = ''
  otel_sample_rate: float = Field(default=1.0, ge=0.0, le=1.0)

  # Security
  jwt_secret: str = Field(default=DEV_SECRET_MARKER, repr=False)
  jwt_algorithm: str = 'HS256'
  jwt_expire_minutes: int = Field(default=60, gt=0, le=1_440)
  #: Access-token lifetime (roadmap item 9.1). Shorter than the historical
  #: default so a leaked access token has a smaller window; refresh tokens
  #: renew it.
  access_token_expire_minutes: int = Field(default=15, gt=0, le=1_440)
  #: Refresh-token lifetime. Longer than the access token; rotation bounds
  #: replay to a single refresh, and the store records every rotation.
  refresh_token_expire_days: int = Field(default=14, gt=0, le=365)

  # Database
  database_url: str = 'postgresql+asyncpg://eclms:eclms@localhost:5432/eclms'
  database_echo: bool = False
  database_pool_size: int = Field(default=10, gt=0, le=100)
  database_max_overflow: int = Field(default=20, ge=0, le=500)
  #: Verify pooled connections are alive before checkout (resilience to
  #: dropped connections / DB restarts behind a proxy).
  database_pool_pre_ping: bool = True
  #: Recycled pooled connections after N seconds to avoid stale sockets
  #: from idle connections killed by the server or a firewall.
  database_pool_recycle: int = Field(default=3600, ge=0, le=86_400)
  #: Test-only: build the schema from ORM metadata at startup. Production must
  #: never set this - `alembic upgrade head` is the sole schema authority
  #: (ADR-001, roadmap item 8.5). Running `create_all` alongside migrations
  #: produced two model/migration divergences that are documented in the
  #: migration files.
  auto_create_schema: bool = False

  # Storage
  storage_root: str = './var/storage'
  storage_backend: str = 'local'  # 'local' or 's3'
  #: Local files are not encrypted by the application. Production may use
  #: local storage only after the operator verifies encrypted volume or
  #: filesystem protection outside ECLMS.
  local_storage_encryption_confirmed: bool = False
  s3_bucket: str = 'eclms-documents'
  s3_region: str = 'us-east-1'
  s3_endpoint_url: str | None = None
  s3_access_key_id: str | None = None
  s3_secret_access_key: str | None = Field(default=None, repr=False)
  #: Server-side encryption for objects stored in S3-compatible storage.
  #: ``aws:kms`` additionally requires ``s3_kms_key_id``.
  s3_server_side_encryption: str = 'AES256'
  s3_kms_key_id: str | None = None

  # Scheduler / background jobs
  scheduler_enabled: bool = False
  escalation_interval_minutes: int = Field(default=30, gt=0, le=1_440)
  #: Interval (minutes) for the finance and obligation overdue sweeps. These
  #: were previously reachable only via the manual HTTP endpoints, so overdue
  #: payments and obligations never flipped status automatically.
  overdue_sweep_interval_minutes: int = Field(default=15, gt=0, le=1_440)
  #: Redis URL used for the distributed sweep lock (SET NX EX). Empty disables
  #: locking; a single-replica deployment does not need it, but multi-replica
  #: prod must set it so the same sweep does not run once per replica.
  scheduler_lock_redis_url: str = ''
  #: How long a sweep lock is held (seconds) before a stale lock may be taken.
  scheduler_lock_ttl_seconds: int = Field(default=120, gt=0, le=86_400)

  # Event transport ('memory' for in-process, 'redis' for durable)
  event_transport: str = 'memory'
  redis_url: str = 'redis://localhost:6379/0'
  redis_event_stream: str = 'eclms:events'
  redis_consumer_group: str = 'eclms:messages'
  #: Per-worker consumer name. Must differ between replicas: two workers sharing
  #: one consumer share a single pending-entries list, which defeats crash
  #: recovery. Defaults to ``<hostname>-<pid>``; set explicitly for a stable
  #: name in a fixed deployment.
  redis_consumer_name: str = ''

  # API
  api_v1_prefix: str = '/api/v1'
  #: Allowed browser origins.  Empty by default: a deployment must state its
  #: origins explicitly.  ``*`` combined with credentialed requests is
  #: rejected in production/staging (Security_Standards.md).
  cors_origins: list[str] = Field(default_factory=list)
  # Honor X-Forwarded-* headers when behind a reverse proxy (TLS).
  trusted_proxy: bool = False

  # API hardening (rate limiting + request body size)
  #: Enable in-process fixed-window rate limiting (default 100 req / 60s per client).
  rate_limit_enabled: bool = False
  rate_limit_requests: int = Field(default=100, gt=0, le=100_000)
  rate_limit_window_seconds: int = Field(default=60, gt=0, le=86_400)
  login_rate_limit_requests: int = Field(default=10, gt=0, le=10_000)
  login_rate_limit_window_seconds: int = Field(default=60, gt=0, le=86_400)
  #: Enable Redis-backed distributed rate limiting for multi-replica deployments.
  #: Requires ``rate_limit_redis_url``. Overrides in-process limiter when set.
  rate_limit_distributed: bool = False
  rate_limit_redis_url: str = ''
  #: Maximum request body size in bytes (0 = unlimited). Applied to the
  #: Content-Length header in a shared middleware.
  max_request_bytes: int = Field(default=0, ge=0, le=100 * 1024 * 1024)
  document_upload_max_bytes: int = Field(default=10 * 1024 * 1024, gt=0, le=100 * 1024 * 1024)
  import_max_bytes: int = Field(default=10 * 1024 * 1024, gt=0, le=100 * 1024 * 1024)
  import_max_rows: int = Field(default=50_000, gt=0, le=1_000_000)
  document_upload_allowed_types: str = 'application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword,image/png,image/jpeg,text/plain'

  # Email / SMTP integration
  email_enabled: bool = False
  smtp_host: str = 'localhost'
  smtp_port: int = Field(default=587, ge=1, le=65_535)
  smtp_user: str = ''
  smtp_password: str = Field(default='', repr=False)
  smtp_from: str = 'eclms@eclms.local'

  # SMS integration (provider 'mock' logs; other providers plug in via the abstraction)
  sms_enabled: bool = False
  sms_provider: str = 'mock'  # 'mock' | 'http'
  #: Comma-separated default recipient phone numbers (E.164) used when an
  #: event carries no explicit recipient.
  sms_recipients: str = ''
  #: HTTP SMS gateway URL/username for the 'http' provider (optional).
  sms_http_url: str = ''
  sms_http_username: str = ''
  sms_http_password: str = Field(default='', repr=False)

  # External system connectors (ERP / accounting).  When the endpoint is
  # empty a dry-run sync returns a result without sending anything.
  erp_endpoint: str = ''
  accounting_endpoint: str = ''

  # E-signature provider. Keep the API token in the deployment secret store.
  documenso_enabled: bool = False
  documenso_base_url: str = 'http://localhost:3002/api/v2'
  documenso_api_token: str = Field(default='', repr=False)
  documenso_webhook_secret: str = Field(default='', repr=False)
  #: Fernet key used to encrypt webhook credentials at rest. Generate with
  #: ``Fernet.generate_key()`` and keep it in the deployment secret store.
  webhook_encryption_key: str = Field(default='', repr=False)

  # OIDC / External Identity Provider
  oidc_enabled: bool = False
  oidc_issuer: str = ''
  oidc_client_id: str = ''
  oidc_client_secret: str = Field(default='', repr=False)
  oidc_scopes: list[str] = Field(default_factory=lambda: ['openid', 'email', 'profile'])
  oidc_redirect_uri: str = ''
  oidc_default_org: str = 'org-default'
  #: Server-to-server base URL used for the token/userinfo endpoints.  When
  #: empty, falls back to ``oidc_issuer``.  In Docker compose the browser
  #: needs ``http://localhost:8080/realms/eclms`` while the API container must
  #: reach Keycloak via the internal name (``http://keycloak:8080/realms/eclms``).
  oidc_internal_issuer: str = ''
  #: Automatically activate new JIT-provisioned OIDC users (default False for manual admin approval).
  oidc_auto_activate: bool = False
  #: Claim name in IdP userinfo / token containing groups or roles.
  oidc_role_claim: str = 'roles'
  #: Mapping from IdP role/group names to ECLMS roles (ADMIN, CONTRACT_MANAGER, VIEWER).
  oidc_role_mapping: dict[str, str] = Field(default_factory=dict)
  #: Default role assigned to newly provisioned OIDC users if none mapped.
  oidc_default_role: str = ''

  # AI-assisted contract review
  #: 'rules' uses the deterministic in-process analyzer; 'llm' calls an
  #: OpenAI-compatible chat completions endpoint.
  ai_review_provider: str = 'rules'
  llm_api_url: str = ''
  llm_api_key: str = Field(default='', repr=False)
  llm_model: str = 'gpt-4o-mini'
  llm_timeout_seconds: int = Field(default=30, gt=0, le=300)

  @model_validator(mode='after')
  def _validate_secrets_for_environment(self) -> Settings:
    if self.storage_backend.lower() not in {'local', 's3'}:
      raise ValueError('ECLMS_STORAGE_BACKEND must be local or s3')
    if self.s3_server_side_encryption not in {'AES256', 'aws:kms'}:
      raise ValueError('ECLMS_S3_SERVER_SIDE_ENCRYPTION must be AES256 or aws:kms')
    if self.s3_server_side_encryption == 'aws:kms' and not self.s3_kms_key_id:
      raise ValueError('ECLMS_S3_KMS_KEY_ID is required when S3 KMS encryption is enabled')
    for name in ('erp_endpoint', 'accounting_endpoint', 'sms_http_url', 'documenso_base_url', 'llm_api_url', 'otel_exporter_endpoint'):
      value = getattr(self, name, '') or ''
      if value:
        parsed = urlsplit(value)
        if parsed.scheme not in {'http', 'https'} or not parsed.netloc or parsed.username or parsed.password:
          raise ValueError(f'ECLMS_{name.upper()} must be an absolute http(s) URL without embedded credentials')

    if self.environment.lower() in PROD_ENVIRONMENTS:
      if self.auto_create_schema:
        raise ValueError('ECLMS_AUTO_CREATE_SCHEMA must be false in production/staging; use Alembic migrations')
      if self.storage_backend.lower() == 'local' and not self.local_storage_encryption_confirmed:
        raise ValueError(
          'ECLMS_LOCAL_STORAGE_ENCRYPTION_CONFIRMED=true is required when local storage is used in production/staging'
        )
      if not self.jwt_secret or self.jwt_secret == DEV_SECRET_MARKER:
        raise ValueError('ECLMS_JWT_SECRET must be set to a strong secret in production/staging')
      if len(self.jwt_secret) < 32:
        raise ValueError('ECLMS_JWT_SECRET must be at least 32 characters in production/staging')
      if not validate_fernet_key(self.webhook_encryption_key):
        raise ValueError('ECLMS_WEBHOOK_ENCRYPTION_KEY must be a valid Fernet key in production/staging')
      if '*' in self.cors_origins:
        raise ValueError('ECLMS_CORS_ORIGINS must list explicit origins in production/staging (wildcard is rejected)')
      if self.rate_limit_distributed and not (self.rate_limit_redis_url or self.redis_url):
        raise ValueError('ECLMS_RATE_LIMIT_REDIS_URL or ECLMS_REDIS_URL is required for distributed rate limiting')
      if self.scheduler_enabled and not self.scheduler_lock_redis_url:
        raise ValueError('ECLMS_SCHEDULER_LOCK_REDIS_URL is required when the scheduler is enabled in production/staging')
      if self.event_transport.lower() != 'redis':
        raise ValueError('ECLMS_EVENT_TRANSPORT=redis is required in production/staging for durable event delivery')
      if self.oidc_enabled and (not self.oidc_issuer or not self.oidc_client_id or not self.oidc_client_secret or not self.oidc_redirect_uri):
        raise ValueError('OIDC issuer, client ID, client secret, and redirect URI are required when OIDC is enabled in production/staging')
      if self.oidc_auto_activate and not self.oidc_role_mapping:
        raise ValueError('ECLMS_OIDC_ROLE_MAPPING is required when OIDC auto-activation is enabled in production/staging')
      # A known-password bootstrap account must never exist outside development.
      self.seed_dev_admin = False
    return self


@lru_cache
def get_settings() -> Settings:
  return Settings()
