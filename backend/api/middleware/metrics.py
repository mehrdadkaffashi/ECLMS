"""Prometheus-compatible metrics middleware and exporter.

Tracks request counts (per method/route), error counts, and a latency
histogram with fixed buckets.  Rendered by ``render_metrics`` in the
Prometheus text exposition format.

Per-endpoint observability (roadmap item 9.5): counters and latency are also
broken down by method and **route template** (``/api/v1/contracts/{id}``,
not the concrete path), so per-endpoint error rates and latency are visible
without unbounded label cardinality.
"""

from __future__ import annotations

import time
from collections import defaultdict

from fastapi import Request, Response
from starlette.middleware.base import BaseHTTPMiddleware

_REQUEST_COUNT = 0
_ERROR_COUNT = 0
_START_TIME = time.time()

#: Latency histogram buckets (seconds).
_LATENCY_BUCKETS = (0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0, 10.0)
_LATENCY_COUNTS: dict[int, int] = defaultdict(int)
_LATENCY_TOTAL: float = 0.0

#: Per-HTTP-status-class counters (2xx/3xx/4xx/5xx).
_STATUS_COUNTS: dict[int, int] = defaultdict(int)

#: Per-(method, route-template) counters. Keys are ``(method, template)``.
_ROUTE_COUNTS: dict[tuple[str, str], int] = defaultdict(int)
_ROUTE_ERROR_COUNTS: dict[tuple[str, str], int] = defaultdict(int)
#: Per-(method, route-template, bucket) latency counts.
_ROUTE_LATENCY: dict[tuple[str, str, int], int] = defaultdict(int)


def _escape_label(value: str) -> str:
  """Escape a label value per the Prometheus text format."""
  return value.replace('\\', '\\\\').replace('"', '\\"').replace('\n', '\\n')


def _route_template(request: Request) -> str:
  """The full route template, e.g. ``/api/v1/contracts/{contract_id}/versions``.

  FastAPI wraps ``include_router`` results so the route object in the ASGI
  scope carries only the module-router-relative path (``/{contract_id}/versions``
  without ``/api/v1/contracts``).  The mounted prefix is reconstructed by
  aligning the template's segments with the tail of the concrete path - path
  parameters consume exactly one segment on both sides, so the tail always
  lines up.  When no route matched (404) there is no template and the raw
  path is used.
  """
  raw = request.url.path
  route = request.scope.get('route')
  template = getattr(route, 'path', None)
  if not template:
    # Do not use arbitrary 404 paths as metric labels: attackers can create
    # unbounded in-memory cardinality with unique URLs.
    return '__unmatched__'
  raw_segments = [s for s in raw.split('/') if s]
  template_segments = [s for s in template.split('/') if s]
  if not template_segments:
    return raw
  extra = len(raw_segments) - len(template_segments)
  if extra <= 0:
    return template
  prefix = raw_segments[:extra]
  return '/' + '/'.join(prefix + template_segments)


class MetricsMiddleware(BaseHTTPMiddleware):
  async def dispatch(self, request: Request, call_next) -> Response:
    global _REQUEST_COUNT, _ERROR_COUNT, _LATENCY_TOTAL
    method = request.method
    _REQUEST_COUNT += 1
    started = time.perf_counter()
    try:
      response = await call_next(request)
      # The matched route (and its path template) is only in scope after the
      # router ran, inside call_next.
      template = _route_template(request)
      _ROUTE_COUNTS[(method, template)] += 1
      if response.status_code >= 400:
        _ERROR_COUNT += 1
        _ROUTE_ERROR_COUNTS[(method, template)] += 1
      return response
    except Exception:
      # No response: fall back to the raw path for the template.
      template = _route_template(request)
      _ERROR_COUNT += 1
      _ROUTE_ERROR_COUNTS[(method, template)] += 1
      _STATUS_COUNTS[500] += 1
      raise
    finally:
      elapsed = time.perf_counter() - started
      _LATENCY_TOTAL += elapsed
      bucket = _bucket(elapsed)
      _LATENCY_COUNTS[bucket] += 1
      _ROUTE_LATENCY[(method, template, bucket)] += 1
      status = response.status_code if 'response' in locals() else 500
      _STATUS_COUNTS[status // 100 * 100] += 1


def _bucket(seconds: float) -> int:
  for upper in _LATENCY_BUCKETS:
    if seconds <= upper:
      return int(upper * 1000)
  return int(_LATENCY_BUCKETS[-1] * 1000) + 1


def _bucket_label(ms: int) -> str:
  return f'le="{ms / 1000:.3f}"'


def _route_label(method: str, template: str) -> str:
  return f'method="{_escape_label(method)}",route="{_escape_label(template)}"'


def render_metrics() -> str:
  uptime = time.time() - _START_TIME
  lines = [
    '# HELP eclms_uptime_seconds Total uptime in seconds.',
    '# TYPE eclms_uptime_seconds gauge',
    f'eclms_uptime_seconds {uptime:.2f}',
    '',
    '# HELP eclms_http_requests_total Total HTTP requests processed.',
    '# TYPE eclms_http_requests_total counter',
    f'eclms_http_requests_total {_REQUEST_COUNT}',
    '',
    '# HELP eclms_http_errors_total Total HTTP requests resulting in 4xx/5xx.',
    '# TYPE eclms_http_errors_total counter',
    f'eclms_http_errors_total {_ERROR_COUNT}',
    '',
    '# HELP eclms_http_requests_by_status Total HTTP requests by status class.',
    '# TYPE eclms_http_requests_by_status counter',
  ]
  for status_class in sorted(_STATUS_COUNTS):
    lines.append(f'eclms_http_requests_by_status{{status="{status_class}"}} {_STATUS_COUNTS[status_class]}')
  lines += [
    '',
    '# HELP eclms_http_request_duration_seconds HTTP request latency histogram.',
    '# TYPE eclms_http_request_duration_seconds histogram',
  ]
  cumulative = 0
  for upper in _LATENCY_BUCKETS:
    cumulative += _LATENCY_COUNTS.get(int(upper * 1000), 0)
    lines.append(f'eclms_http_request_duration_seconds_bucket{{le="{upper:.3f}"}} {cumulative}')
  total_bucket = cumulative + _LATENCY_COUNTS.get(int(_LATENCY_BUCKETS[-1] * 1000) + 1, 0)
  lines.append(f'eclms_http_request_duration_seconds_bucket{{le="+Inf"}} {total_bucket}')
  lines.append(f'eclms_http_request_duration_seconds_sum {_LATENCY_TOTAL:.6f}')
  lines.append(f'eclms_http_request_duration_seconds_count {_REQUEST_COUNT}')

  # --- Per-endpoint counters (method + route template) ---------------------
  lines += [
    '',
    '# HELP eclms_http_requests_by_route Total HTTP requests by method and route template.',
    '# TYPE eclms_http_requests_by_route counter',
  ]
  for (method, template), count in sorted(_ROUTE_COUNTS.items()):
    lines.append(f'eclms_http_requests_by_route{{{_route_label(method, template)}}} {count}')
  lines += [
    '',
    '# HELP eclms_http_errors_by_route Total 4xx/5xx responses by method and route template.',
    '# TYPE eclms_http_errors_by_route counter',
  ]
  for (method, template), count in sorted(_ROUTE_ERROR_COUNTS.items()):
    lines.append(f'eclms_http_errors_by_route{{{_route_label(method, template)}}} {count}')
  lines += [
    '',
    '# HELP eclms_http_request_duration_by_route Latency histogram by method and route template.',
    '# TYPE eclms_http_request_duration_by_route histogram',
  ]
  routes = sorted({(m, t) for (m, t, _b) in _ROUTE_LATENCY})
  for method, template in routes:
    cumulative = 0
    for upper in _LATENCY_BUCKETS:
      cumulative += _ROUTE_LATENCY.get((method, template, int(upper * 1000)), 0)
      lines.append(
        f'eclms_http_request_duration_by_route_bucket{{{_route_label(method, template)},le="{upper:.3f}"}} {cumulative}'
      )
    overflow = _ROUTE_LATENCY.get((method, template, int(_LATENCY_BUCKETS[-1] * 1000) + 1), 0)
    lines.append(
      f'eclms_http_request_duration_by_route_bucket{{{_route_label(method, template)},le="+Inf"}} {cumulative + overflow}'
    )
  return '\n'.join(lines)
