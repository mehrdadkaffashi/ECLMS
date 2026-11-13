"""Tests for production hardening: secret validation and security headers."""

import pytest


def test_prod_rejects_default_jwt_secret(monkeypatch):
  from backend.config.settings import Settings

  monkeypatch.setenv('ECLMS_ENVIRONMENT', 'production')
  monkeypatch.setenv('ECLMS_AUTO_CREATE_SCHEMA', 'false')
  monkeypatch.setenv('ECLMS_LOCAL_STORAGE_ENCRYPTION_CONFIRMED', 'true')
  monkeypatch.setenv('ECLMS_JWT_SECRET', 'dev-only-insecure-secret-key-please-rotate-0123456789')
  with pytest.raises(ValueError, match='ECLMS_JWT_SECRET'):
    Settings()


def test_prod_rejects_short_jwt_secret(monkeypatch):
  from backend.config.settings import Settings

  monkeypatch.setenv('ECLMS_ENVIRONMENT', 'production')
  monkeypatch.setenv('ECLMS_AUTO_CREATE_SCHEMA', 'false')
  monkeypatch.setenv('ECLMS_LOCAL_STORAGE_ENCRYPTION_CONFIRMED', 'true')
  monkeypatch.setenv('ECLMS_JWT_SECRET', 'short-secret')
  with pytest.raises(ValueError, match='ECLMS_JWT_SECRET'):
    Settings()


def test_prod_accepts_strong_secret(monkeypatch):
  from cryptography.fernet import Fernet

  from backend.config.settings import Settings

  monkeypatch.setenv('ECLMS_ENVIRONMENT', 'production')
  monkeypatch.setenv('ECLMS_JWT_SECRET', 'a-very-strong-production-secret-of-sufficient-length-123')
  monkeypatch.setenv('ECLMS_EVENT_TRANSPORT', 'redis')
  monkeypatch.setenv('ECLMS_LOCAL_STORAGE_ENCRYPTION_CONFIRMED', 'true')
  monkeypatch.delenv('ECLMS_AUTO_CREATE_SCHEMA', raising=False)
  monkeypatch.setenv('ECLMS_WEBHOOK_ENCRYPTION_KEY', Fernet.generate_key().decode())
  settings = Settings()
  assert settings.jwt_secret.startswith('a-very-strong')


def test_prod_rejects_invalid_webhook_encryption_key(monkeypatch):
  from backend.config.settings import Settings

  monkeypatch.setenv('ECLMS_ENVIRONMENT', 'production')
  monkeypatch.setenv('ECLMS_JWT_SECRET', 'a-very-strong-production-secret-of-sufficient-length-123')
  monkeypatch.setenv('ECLMS_EVENT_TRANSPORT', 'redis')
  monkeypatch.setenv('ECLMS_LOCAL_STORAGE_ENCRYPTION_CONFIRMED', 'true')
  monkeypatch.delenv('ECLMS_AUTO_CREATE_SCHEMA', raising=False)
  monkeypatch.setenv('ECLMS_WEBHOOK_ENCRYPTION_KEY', 'not-a-fernet-key')
  with pytest.raises(ValueError, match='WEBHOOK_ENCRYPTION_KEY'):
    Settings()


def test_prod_rejects_unverified_local_storage(monkeypatch):
  from backend.config.settings import Settings

  monkeypatch.setenv('ECLMS_ENVIRONMENT', 'production')
  monkeypatch.setenv('ECLMS_AUTO_CREATE_SCHEMA', 'false')
  monkeypatch.setenv('ECLMS_JWT_SECRET', 'a-very-strong-production-secret-of-sufficient-length-123')
  monkeypatch.setenv('ECLMS_EVENT_TRANSPORT', 'redis')
  monkeypatch.delenv('ECLMS_LOCAL_STORAGE_ENCRYPTION_CONFIRMED', raising=False)
  with pytest.raises(ValueError, match='LOCAL_STORAGE_ENCRYPTION_CONFIRMED'):
    Settings()


def test_prod_rejects_auto_create_schema(monkeypatch):
  from backend.config.settings import Settings

  monkeypatch.setenv('ECLMS_ENVIRONMENT', 'production')
  monkeypatch.setenv('ECLMS_JWT_SECRET', 'a-very-strong-production-secret-of-sufficient-length-123')
  monkeypatch.setenv('ECLMS_EVENT_TRANSPORT', 'redis')
  monkeypatch.setenv('ECLMS_AUTO_CREATE_SCHEMA', 'true')
  with pytest.raises(ValueError, match='AUTO_CREATE_SCHEMA'):
    Settings()


def test_dev_accepts_default_secret(monkeypatch):
  from backend.config.settings import Settings

  monkeypatch.setenv('ECLMS_ENVIRONMENT', 'development')
  monkeypatch.delenv('ECLMS_JWT_SECRET', raising=False)
  settings = Settings()
  assert settings.environment == 'development'


def test_security_headers_present_on_response(authed_client):
  client, _ = authed_client
  res = client.get('/health')
  assert res.headers.get('X-Content-Type-Options') == 'nosniff'
  assert res.headers.get('X-Frame-Options') == 'DENY'
  assert res.headers.get('Referrer-Policy') == 'strict-origin-when-cross-origin'


def test_hsts_only_when_trusted_proxy(monkeypatch):
  import importlib

  from fastapi.testclient import TestClient

  monkeypatch.setenv('ECLMS_TRUSTED_PROXY', 'true')
  monkeypatch.setenv('ECLMS_ENVIRONMENT', 'development')
  monkeypatch.setenv('ECLMS_DATABASE_URL', 'sqlite+aiosqlite:///:memory:')

  # The app singleton is built at import time from cached settings, so clear
  # both before constructing a fresh app.  backend.bootstrap.application must
  # be reloaded as well (its module-level app is cached in sys.modules).
  from backend.config import get_settings

  get_settings.cache_clear()
  import backend.bootstrap.application
  import backend.main

  importlib.reload(backend.bootstrap.application)
  importlib.reload(backend.main)
  app = backend.main.app
  with TestClient(app) as client:
    res = client.get('/health')
    assert res.headers.get('Strict-Transport-Security') == 'max-age=31536000; includeSubDomains'


@pytest.mark.asyncio
async def test_review_feedback_mutations_are_tenant_scoped():
  from backend.core.exceptions import NotFoundError
  from backend.modules.contracts.application.review_service import ContractReviewService

  class FakeRepository:
    def __init__(self):
      self.get_calls = []
      self.decide_calls = []

    async def get(self, feedback_id, *, organization_id):
      self.get_calls.append((feedback_id, organization_id))
      if organization_id != 'org-a':
        return None
      return {'id': feedback_id, 'contract_id': 'contract-a', 'status': 'OPEN', 'version_id': 'version-a'}

    async def decide(self, feedback_id, status, *, organization_id):
      self.decide_calls.append((feedback_id, status, organization_id))
      return True

  class FakeContracts:
    async def get_contract(self, contract_id, *, organization_id):
      assert contract_id == 'contract-a'
      assert organization_id == 'org-a'
      return object()

  repository = FakeRepository()
  service = ContractReviewService(repository, FakeContracts())
  await service.decide('feedback-a', 'ACCEPTED', 'org-a')
  assert repository.get_calls == [('feedback-a', 'org-a')]
  assert repository.decide_calls == [('feedback-a', 'ACCEPTED', 'org-a')]

  with pytest.raises(NotFoundError):
    await service.decide('feedback-a', 'ACCEPTED', 'org-b')
  assert repository.get_calls[-1] == ('feedback-a', 'org-b')


@pytest.mark.asyncio
async def test_import_failure_response_redacts_row_values():
  from backend.modules.data_import.application.import_service import ImportService

  async def fail_row(**kwargs):
    raise ValueError('invalid amount: 123456.78')

  result = await ImportService(None, None, None)._import_csv(
    csv_text='value\nsecret contract terms,123456.78\n',
    headers=('value',),
    organization_id='org-a',
    actor_id='user-a',
    kind='contract',
    row_handler=fail_row,
    max_rows=10,
  )
  assert result['failed_items'] == [{'row': 2, 'reason': 'ROW_VALIDATION_FAILED'}]
  assert '123456.78' not in str(result)
  assert 'secret contract terms' not in str(result)
