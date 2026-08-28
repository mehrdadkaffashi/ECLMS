# ADR-008 — Error Envelope: One Response Shape, Correct HTTP Status Codes

**Project:** Enterprise Contract Lifecycle Management System (ECLMS)

**Document ID:** ADR-008

**Title:** API Error Representation — Envelope Plus Accurate Status Codes

**Status:** Accepted

**Date:** 2026-08-28

---

# Context

Every ECLMS response is wrapped in a uniform envelope:

```json
{ "success": true|false, "data": {...}|null, "error": {"code","message","details"}|null, "trace_id": "..." }
```

The envelope itself is settled and valuable: a client always parses one shape,
and `trace_id` correlates a failure with the JSON log line that recorded it.

What was never decided is **what HTTP status accompanies a failure**, and the
codebase answers it three different ways at once:

1. `backend/api/middleware/errors.py:23` maps `ECLMSError` to `exc.http_status`,
   producing correct 401/403/404/409/422/503.
2. Approximately **70 route handlers** wrap their body in
   `try: ... except ECLMSError as exc: return err(...)`, which returns
   **HTTP 200** with `success: false`. These blocks are redundant — the global
   handler already produces the same envelope with the right status — and they
   pre-empt it.
3. `RequestValidationError` returns 422 (`errors.py:37`), and
   `backend/modules/audit/interfaces/routes.py` omits the try/except entirely,
   so both correctly return 4xx.

The documentation is equally split. `standards/API_Standards.md:31` requires
"appropriate HTTP status codes". `DEPLOYMENT.md:226-228` states the opposite:
"Errors are **not** returned as HTTP 4xx/5xx statuses from business endpoints".
Neither cites a decision.

# Problem

Returning HTTP 200 for failures breaks every layer that reads status codes and
cannot read the body:

- **Clients.** `frontend/src/download.ts:6` performs no `res.ok` check, so an
  authorization failure is downloaded as a `.csv` or `.docx` file containing the
  error JSON.
- **Tests.** `assert res.status_code == 200` proves nothing when success and
  failure share a status. Roughly 100 assertions in the suite are weaker than
  they appear.
- **Proxies, load balancers, and monitoring.** nginx access logs, the
  `eclms_http_errors_total` counter, and any future alert rule all classify a
  failed request as successful. Error rate is unmeasurable.
- **Retry logic.** `WebhookDeliveryService` retries on `{429,500,502,503,504}`.
  A downstream ECLMS instance returning 200-with-error would never be retried.
- **OpenAPI.** The generated schema cannot describe error responses, because
  from FastAPI's perspective there are none.

Inconsistency is worse than either choice. A client cannot tell which regime a
given endpoint follows without reading its source.

# Decision

**The envelope is retained. HTTP status codes must be accurate.**

1. `ECLMSError` and its subclasses carry an `http_status`, and that status is
   what the response uses. The mapping stays as defined in
   `backend/core/exceptions/`:

   | Exception | Status | Envelope `error.code` |
   |---|---|---|
   | `UnauthorizedError` | 401 | `UNAUTHORIZED` |
   | `ForbiddenError` | 403 | `FORBIDDEN` |
   | `NotFoundError` | 404 | `NOT_FOUND` |
   | `ConflictError`, `StateTransitionError` | 409 | `CONFLICT`, `INVALID_STATE_TRANSITION` |
   | `ValidationError`, `DomainError` | 422 | `VALIDATION_ERROR` |
   | `RequestValidationError` (FastAPI) | 422 | `VALIDATION_ERROR` |
   | `InfrastructureError` and subclasses | 503 | `DATABASE_ERROR`, `STORAGE_ERROR`, `EXTERNAL_SERVICE_ERROR` |
   | anything unhandled | 500 | `INTERNAL_ERROR` |

2. **Route handlers do not catch `ECLMSError`.** The registered exception
   handler is the single place that renders a domain failure. The ~70 local
   try/except blocks are removed.

3. **A failure body is always the envelope**, with `success: false`,
   `data: null`, a populated `error`, and a `trace_id`. Status and body carry
   the same information at different fidelities: the status is coarse and
   machine-routable, `error.code` is precise and stable.

4. **`error.code` is the contract, not `error.message`.** Codes are stable
   identifiers clients may branch on. Messages are human-readable and may be
   reworded or localized.

5. **`error.details` never contains submitted values.** The current validation
   handler logs `exc.errors()`, which includes offending input; that is a PII
   leak into logs and is corrected alongside this change.

# Rationale

- The envelope solves a real problem (uniform parsing, trace correlation) and
  costs nothing. Status codes solve a different problem (machine routing at
  layers that never see the body). They are not alternatives.
- The global handler already implements this correctly. Adopting it is deletion,
  not construction: ~70 blocks removed, no new abstraction.
- Two files (`audit/interfaces/routes.py` and the validation path) already behave
  this way, so the target state is proven inside the codebase.
- Ambiguity has a measurable cost: the download bug and the ~100 weak assertions
  both trace directly to it.

# Consequences

## Positive

- Error rate becomes observable in proxy logs and metrics.
- Test assertions on status become meaningful; negative-path tests get sharper.
- `download.ts` can check `res.ok` and stop saving error bodies as documents.
- OpenAPI can document error responses per route.
- ~70 blocks of duplicated code disappear.

## Negative

- **Breaking change for any existing client** that treats non-200 as a transport
  failure. The frontend is the only known client and is maintained in this
  repository, but the change must land as one commit across all routes rather
  than route by route.
- Tests asserting `status_code == 200` on failure paths must be updated. That is
  desirable — those assertions were wrong — but it is churn.
- Interpreting 503 for `InfrastructureError` may cause upstream proxies to retry
  or circuit-break. That is correct behaviour and worth being explicit about.

## Migration

Executed as roadmap item 8.7, in one commit:

1. Delete every `except ECLMSError: return err(...)` block in
   `backend/modules/**/interfaces/routes.py`.
2. Remove PII from the validation-error log line.
3. Add a contract test asserting the envelope shape and status for each error
   class.
4. Update the affected test assertions.
5. Add `response_model` to routes so OpenAPI describes both paths.
6. Correct `DEPLOYMENT.md:226-228` and remove the contradiction with
   `standards/API_Standards.md:31`.

Until then, the API remains inconsistent, and this ADR is the statement of which
behaviour is correct.

# Alternatives Considered

## Keep HTTP 200 for all business errors (the status quo in most routes)

Rejected. It is the source of the download bug, the untrustworthy assertions,
and the unmeasurable error rate. The usual argument — "the client only needs to
parse one shape" — is satisfied by the envelope, which is retained. Nothing is
gained by also flattening the status.

## Drop the envelope and use bare RFC 9457 problem details

Rejected for this release. RFC 9457 (`application/problem+json`) is a good
standard, but the envelope is already relied on for `trace_id` propagation and
uniform success parsing, and 84 routes plus the whole frontend assume it.
Switching format and switching status semantics at once doubles the blast radius
for no additional benefit. Worth revisiting if a public API is ever exposed.

## Signal severity through a header instead of the status line

Rejected: proxies, load balancers, and metrics libraries route on status, not on
custom headers. It would preserve the problem while adding a mechanism.

## Fix status codes route by route, incrementally

Rejected: an incrementally-correct API is still an inconsistent API, and clients
cannot detect which regime a route follows. The change is mechanical and should
be atomic.

# Related ADRs

- ADR-003 — Why API First (the envelope is part of the API contract)
- ADR-007 — Organization Scoping (cross-tenant access returns `NOT_FOUND`/404,
  never `FORBIDDEN`/403, so existence is not disclosed)

# Corrections Required by This ADR

- `DEPLOYMENT.md:226-228` — states errors are not returned as 4xx/5xx.
- `standards/API_Standards.md:31` — correct as written; the contradiction is on
  the `DEPLOYMENT.md` side.
- `backend/api/responses.py:1` cites "EXEC-006 section 5" for the envelope; that
  document defines the shape but not the status policy, which is this ADR.

# Review

Revisit if a public or partner-facing API is introduced, at which point RFC 9457
problem details should be reconsidered.

# Status

Accepted — 2026-08-28
