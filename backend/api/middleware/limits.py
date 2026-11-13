"""API hardening middleware: rate limiting and request body-size limits.

- ``BodySizeLimitMiddleware`` rejects requests whose declared or streamed body
  exceeds ``max_request_bytes`` with ``HTTP 413``.
- ``RateLimitMiddleware`` enforces a simple fixed-window per-client-IP
  counter (honoring ``X-Forwarded-For`` behind a trusted proxy), enabling
  an explicit opt-in (``ECLMS_RATE_LIMIT_ENABLED``) so tests and local
  development are unaffected.
"""

from __future__ import annotations

import json
import threading
import time
from collections import defaultdict, deque

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import Response

_MAX_QUEUE = 4096


class _BodyLimitExceeded(Exception):
  pass


class BodySizeLimitMiddleware:
  """Enforce request size for both Content-Length and streamed bodies."""

  def __init__(self, app, max_bytes: int = 0) -> None:
    self.app = app
    self._max_bytes = max_bytes

  async def __call__(self, scope, receive, send):
    if scope.get('type') != 'http' or self._max_bytes <= 0:
      await self.app(scope, receive, send)
      return

    content_length = scope.get('headers', [])
    declared_length = next(
      (value for name, value in content_length if name.lower() == b'content-length'),
      None,
    )
    if declared_length is not None:
      try:
        if int(declared_length) > self._max_bytes:
          await self._send_rejection(scope, send)
          return
      except ValueError:
        # Let the framework reject malformed Content-Length values normally.
        pass

    received = 0

    async def limited_receive():
      nonlocal received
      message = await receive()
      if message.get('type') == 'http.request':
        received += len(message.get('body', b''))
        if received > self._max_bytes:
          raise _BodyLimitExceeded
      return message

    try:
      await self.app(scope, limited_receive, send)
    except _BodyLimitExceeded:
      await self._send_rejection(scope, send)

  async def _send_rejection(self, scope, send) -> None:
    response = _error_response(
      413,
      'PAYLOAD_TOO_LARGE',
      f'Request body exceeds the {self._max_bytes}-byte limit',
    )
    await response(scope=scope, receive=None, send=send)


class RateLimitMiddleware(BaseHTTPMiddleware):
  def __init__(
    self,
    app,
    *,
    limit: int = 100,
    window_seconds: int = 60,
    login_limit: int = 10,
    login_window_seconds: int = 60,
    trusted_proxy: bool = False,
  ) -> None:
    super().__init__(app)
    self._limit = limit
    self._window = window_seconds
    self._login_limit = login_limit
    self._login_window = login_window_seconds
    self._trusted_proxy = trusted_proxy
    self._hits: dict[str, deque] = defaultdict(deque)
    self._lock = threading.Lock()

  async def dispatch(self, request, call_next):
    is_login = request.url.path.endswith('/auth/login')
    key = f"{'login' if is_login else 'general'}:{self._client_key(request)}"
    limit = self._login_limit if is_login else self._limit
    window_seconds = self._login_window if is_login else self._window
    now = time.monotonic()

    with self._lock:
      window = self._hits[key]
      cutoff = now - window_seconds
      while window and window[0] < cutoff:
        window.popleft()
      if len(window) >= limit:
        retry = window_seconds - int(now - window[0]) if window else window_seconds
        response = _error_response(429, 'RATE_LIMITED', f'Too many requests — retry in {max(retry, 0)}s')
        response.headers['Retry-After'] = str(max(retry, 1))
        return response
      window.append(now)
      if len(self._hits) > _MAX_QUEUE:
        self._hits.clear()

    return await call_next(request)

  def _client_key(self, request) -> str:
    if self._trusted_proxy:
      forwarded = request.headers.get('x-forwarded-for')
      if forwarded:
        return forwarded.split(',')[0].strip()
    host = request.client.host if request.client else 'unknown'
    return host


def _error_response(status_code: int, code: str, message: str) -> Response:
  body = json.dumps({'success': False, 'data': None, 'error': {'code': code, 'message': message}})
  return Response(content=body, status_code=status_code, media_type='application/json')
