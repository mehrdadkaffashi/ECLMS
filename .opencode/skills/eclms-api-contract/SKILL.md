---
name: eclms-api-contract
description: Use when adding or changing any FastAPI route in the ECLMS project (backend/modules/*/interfaces/routes.py), or when reviewing an endpoint diff. Enforces the authorization guard, the response envelope, correct HTTP status codes per ADR-008, pagination bounds, and secret handling.
---

# ECLMS API contract

Two of 101 routes shipped with no authorization guard at all, and one of them
returned an API key in plaintext to anonymous callers. RBAC here is **per route
with no default-deny**, so a forgotten guard is a silent auth bypass.

## 1. Authorization first, always

Every route body opens with a guard:

```python
@router.post('/things')
async def create_thing(payload: CreateThingRequest, request: Request):
  actor = await require_permission(request, 'thing.create')
```

- Use the actor's `organization_id` for scoping — never a value from the request.
- Reads use the module's `*.read` permission, mutations the `*.create`/`*.update`
  permission, administrative operations `user.manage`.
- A genuinely public endpoint must be added to `PUBLIC_PATHS` in
  `tests/test_phase69_hardening.py` in the same commit, deliberately.

`test_every_route_is_authenticated_or_explicitly_public` walks the live route
table and will fail otherwise.

## 2. Envelope and status codes (ADR-008)

Success:

```python
return ok({'id': thing.id, 'status': thing.status}, get_trace_id())
```

Failure: **do not catch `ECLMSError`.** The registered handler in
`backend/api/middleware/errors.py` renders it with the correct HTTP status.

```python
# Correct - let it propagate:
actor = await require_permission(request, 'thing.update')
await service.update(thing_id, organization_id=actor.organization_id)
return ok({...}, get_trace_id())
```

```python
# Wrong - returns HTTP 200 for a failure and pre-empts the global handler:
try:
  ...
except ECLMSError as exc:
  return err(exc.code, exc.message, get_trace_id(), exc.details)
```

Roughly 70 existing routes still have the wrong pattern; removing them is roadmap
item 8.7. **Do not add a 71st.** The consequence is concrete: `download.ts` has no
`res.ok` check, so a 200-with-error is saved to disk as a `.csv` or `.docx`.

Status mapping (from the exception class, not chosen per route):

| Exception | Status |
|---|---|
| `UnauthorizedError` | 401 |
| `ForbiddenError` | 403 |
| `NotFoundError` | 404 |
| `ConflictError`, `StateTransitionError` | 409 |
| `ValidationError`, `DomainError` | 422 |
| `InfrastructureError` | 503 |

## 3. Cross-tenant is NOT_FOUND

Never `ForbiddenError` for another tenant's record — 403 discloses existence.
Load `eclms-tenancy-check` for the full rule.

## 4. Bound every list

```python
limit = max(1, min(limit, 200))
offset = max(0, offset)
```

Return `total` alongside `items` so a client can page. Three finance routes
currently accept an unbounded `limit` (roadmap item 9.8) — do not copy them.

## 5. Never return a secret

A credential endpoint reports presence and a masked hint, never the value:

```python
return ok({
  'llm_api_url': settings.llm_api_url,
  'llm_api_key_set': bool(settings.llm_api_key),
  'llm_api_key_hint': _mask_secret(settings.llm_api_key),
}, get_trace_id())
```

A write that changes a security-relevant setting emits an audit event with the
actor and the changed field names — not the values.

## 6. Route ordering

A literal path declared **after** a parameterized sibling is unreachable.
`/contracts/review-queue` must precede `/contracts/{contract_id}`, and
`/contracts/guarantees/warnings` must precede `/contracts/{contract_id}/guarantees`.
Both currently work by declaration order alone; a reorder silently breaks them.

Put literal segments first and add a comment saying why the order matters.

## 7. Prefix matches the module name

`APIGateway.add_health` keys off `module.name`, so a module named `workflow`
mounting at `workflows` produces a health endpoint at `/api/v1/workflow/health`
with no sibling API. That mismatch already exists; do not add another.

## 8. Validate input with Pydantic

Request bodies are Pydantic models, not `dict`. FastAPI then returns a proper 422
through the validation handler. A `payload: dict` route validates nothing.

## Verify

```bash
pytest tests/test_phase69_hardening.py -q     # route guard enumeration
pytest tests/test_api.py -q
ruff check backend
```

Then confirm the new route appears in the OpenAPI schema and that an
unauthenticated call to it is refused.
