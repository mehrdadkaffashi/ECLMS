"""Redis-backed distributed fixed-window rate limiting."""

from __future__ import annotations

import hashlib
import time
from typing import Any

from redis.exceptions import RedisError
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request

from backend.api.middleware.limits import _error_response

_INCREMENT_WINDOW = """
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end
return count
"""


class DistributedRateLimitMiddleware(BaseHTTPMiddleware):
  """Fail-closed Redis fixed-window rate limiter for multi-replica deployments."""

  def __init__(
    self,
    app,
    *,
    limit: int = 100,
    window_seconds: int = 60,
    login_limit: int = 10,
    login_window_seconds: int = 60,
    redis_url: str,
    trusted_proxy: bool = False,
  ) -> None:
    super().__init__(app)
    self._limit = limit
    self._window = window_seconds
    self._login_limit = login_limit
    self._login_window = login_window_seconds
    self._redis_url = redis_url
    self._trusted_proxy = trusted_proxy
    self._redis: Any | None = None

  async def _get_redis(self) -> Any:
    if self._redis is None:
      import redis.asyncio as aioredis

      self._redis = aioredis.from_url(self._redis_url, decode_responses=True)
    return self._redis

  def _client_key(self, request: Request) -> str:
    if self._trusted_proxy:
      forwarded = request.headers.get('x-forwarded-for')
      if forwarded:
        return forwarded.split(',', maxsplit=1)[0].strip()
    return request.client.host if request.client else 'unknown'

  async def dispatch(self, request: Request, call_next):
    now = time.time()
    is_login = request.url.path.endswith('/auth/login')
    limit = self._login_limit if is_login else self._limit
    window = self._login_window if is_login else self._window
    window_start = int(now // window) * window
    client_fingerprint = hashlib.sha256(self._client_key(request).encode()).hexdigest()
    bucket = 'login' if is_login else 'general'
    key = f'eclms:rate-limit:{bucket}:{window_start}:{client_fingerprint}'
    try:
      redis = await self._get_redis()
      count = await redis.eval(_INCREMENT_WINDOW, 1, key, window + 1)
    except (RedisError, OSError, ValueError):
      return _error_response(503, 'RATE_LIMITER_UNAVAILABLE', 'Distributed rate limiter unavailable')

    if int(count) > limit:
      retry_after = max(1, window - int(now - window_start))
      response = _error_response(429, 'RATE_LIMITED', f'Too many requests — retry in {retry_after}s')
      response.headers['Retry-After'] = str(retry_after)
      return response
    return await call_next(request)

  async def close(self) -> None:
    if self._redis is not None:
      await self._redis.aclose()
      self._redis = None
