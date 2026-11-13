"""Tests for API hardening middleware (rate limiting + body-size limits)."""

from __future__ import annotations

import asyncio

from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.api.middleware.distributed_rate_limit import DistributedRateLimitMiddleware
from backend.api.middleware.limits import BodySizeLimitMiddleware, RateLimitMiddleware


def _client(
  max_bytes: int = 0,
  limit: int = 100,
  window: int = 60,
  login_limit: int = 10,
  login_window: int = 60,
) -> TestClient:
  app = FastAPI()

  @app.get('/ping')
  async def ping():
    return {'pong': True}

  @app.post('/echo')
  async def echo():
    return {'ok': True}

  @app.post('/api/v1/identity/auth/login')
  async def login():
    return {'ok': True}

  if max_bytes > 0:
    app.add_middleware(BodySizeLimitMiddleware, max_bytes=max_bytes)
  if limit < 1_000_000:
    app.add_middleware(
      RateLimitMiddleware,
      limit=limit,
      window_seconds=window,
      login_limit=login_limit,
      login_window_seconds=login_window,
    )
  return TestClient(app)


def test_body_size_limit_rejects_large_payload():
  client = _client(max_bytes=100)
  resp = client.post('/echo', content=b'x' * 1000)
  assert resp.status_code == 413
  body = resp.json()
  assert body['error']['code'] == 'PAYLOAD_TOO_LARGE'


def test_body_size_limit_allows_small_payload():
  client = _client(max_bytes=100)
  resp = client.post('/echo', content=b'ok')
  assert resp.status_code == 200
  assert resp.json()['ok'] is True


def test_body_size_limit_disabled_by_default():
  client = _client(max_bytes=0)
  resp = client.post('/echo', content=b'x' * 10_000)
  assert resp.status_code == 200


def test_rate_limit_returns_429_after_threshold():
  client = _client(limit=3, window=60)
  statuses = [client.get('/ping').status_code for _ in range(5)]
  assert statuses[:3] == [200, 200, 200]
  assert statuses[3] == 429
  assert statuses[4] == 429
  limited = client.get('/ping')
  assert limited.json()['error']['code'] == 'RATE_LIMITED'
  assert limited.headers['Retry-After'].isdigit()


def test_login_rate_limit_is_stricter_than_general_limit():
  client = _client(limit=5, window=60, login_limit=2, login_window=60)
  statuses = [client.post('/api/v1/identity/auth/login').status_code for _ in range(4)]
  assert statuses == [200, 200, 429, 429]
  assert client.get('/ping').status_code == 200


def test_distributed_rate_limit_fails_closed_when_redis_is_unavailable():
  app = FastAPI()

  @app.get('/ping')
  async def ping():
    return {'pong': True}

  app.add_middleware(
    DistributedRateLimitMiddleware,
    limit=3,
    window_seconds=60,
    redis_url='redis://127.0.0.1:1/0',
  )
  with TestClient(app) as client:
    response = client.get('/ping')

  assert response.status_code == 503
  assert response.json()['error']['code'] == 'RATE_LIMITER_UNAVAILABLE'


def test_body_size_limit_rejects_streamed_body_without_content_length():
  messages = iter([
    {'type': 'http.request', 'body': b'x' * 60, 'more_body': True},
    {'type': 'http.request', 'body': b'y' * 60, 'more_body': False},
  ])
  sent = []

  async def receive():
    return next(messages)

  async def send(message):
    sent.append(message)

  async def app(scope, receive, send):
    while (await receive()).get('more_body'):
      pass

  asyncio.run(BodySizeLimitMiddleware(app, max_bytes=100)({'type': 'http', 'headers': []}, receive, send))
  assert sent[0]['status'] == 413
