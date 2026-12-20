"""Lightweight async HTTP load & smoke test for ECLMS API endpoints.

Usage:
  python scripts/load_test.py --base-url http://localhost:8000 --concurrency 20 --requests 200
  python scripts/load_test.py --base-url http://localhost:8000 --endpoint /api/v1/contracts --username admin --password admin
"""

from __future__ import annotations

import argparse
import asyncio
import statistics
import time
from collections import Counter

import httpx


def _percentile(sorted_values: list[float], pct: float) -> float:
  if not sorted_values:
    return 0.0
  idx = min(len(sorted_values) - 1, max(0, round((pct / 100.0) * (len(sorted_values) - 1))))
  return sorted_values[idx]


async def _authenticate(client: httpx.AsyncClient, username: str, password: str) -> dict[str, str]:
  resp = await client.post('/api/v1/identity/auth/login', json={'username': username, 'password': password})
  resp.raise_for_status()
  payload = resp.json()
  token = (payload.get('data') or payload).get('access_token')
  if not token:
    raise RuntimeError('Login response did not include access_token')
  return {'Authorization': f'Bearer {token}'}


async def run_load_test(
  *,
  base_url: str,
  endpoint: str,
  concurrency: int,
  total_requests: int,
  username: str | None,
  password: str | None,
  timeout: float,
) -> int:
  latencies_ms: list[float] = []
  statuses: Counter[int | str] = Counter()
  sem = asyncio.Semaphore(max(1, concurrency))

  async with httpx.AsyncClient(base_url=base_url.rstrip('/'), timeout=timeout) as client:
    headers: dict[str, str] = {}
    if username and password:
      headers = await _authenticate(client, username, password)

    async def _one() -> None:
      async with sem:
        t0 = time.perf_counter()
        try:
          resp = await client.get(endpoint, headers=headers)
          statuses[resp.status_code] += 1
        except httpx.HTTPError as exc:
          statuses[type(exc).__name__] += 1
        finally:
          latencies_ms.append((time.perf_counter() - t0) * 1000.0)

    started = time.perf_counter()
    await asyncio.gather(*(_one() for _ in range(total_requests)))
    elapsed = max(time.perf_counter() - started, 1e-6)

  latencies_ms.sort()
  print(f'Target:       {base_url.rstrip("/")}{endpoint}')
  print(f'Requests:     {total_requests} (concurrency={concurrency}) in {elapsed:.2f}s ({total_requests / elapsed:.1f} req/s)')
  print(f'Status codes: {dict(statuses)}')
  print(
    f'Latency (ms): min={latencies_ms[0]:.1f}  p50={statistics.median(latencies_ms):.1f}  '
    f'p95={_percentile(latencies_ms, 95):.1f}  p99={_percentile(latencies_ms, 99):.1f}  max={latencies_ms[-1]:.1f}'
  )
  failures = sum(v for k, v in statuses.items() if not isinstance(k, int) or k >= 500)
  return 1 if failures else 0


def main() -> int:
  parser = argparse.ArgumentParser(description='Run async HTTP smoke/load test against ECLMS.')
  parser.add_argument('--base-url', default='http://localhost:8000', help='ECLMS API base URL')
  parser.add_argument('--endpoint', default='/health', help='Relative GET endpoint to benchmark')
  parser.add_argument('--concurrency', type=int, default=10, help='Concurrent in-flight requests')
  parser.add_argument('--requests', type=int, default=100, help='Total requests to issue')
  parser.add_argument('--username', default=None, help='Optional login username for authenticated endpoints')
  parser.add_argument('--password', default=None, help='Optional login password for authenticated endpoints')
  parser.add_argument('--timeout', type=float, default=10.0, help='Per-request timeout in seconds')
  args = parser.parse_args()
  return asyncio.run(
    run_load_test(
      base_url=args.base_url,
      endpoint=args.endpoint,
      concurrency=args.concurrency,
      total_requests=args.requests,
      username=args.username,
      password=args.password,
      timeout=args.timeout,
    )
  )


if __name__ == '__main__':
  raise SystemExit(main())
