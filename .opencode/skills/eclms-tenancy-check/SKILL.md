---
name: eclms-tenancy-check
description: Use when adding or changing any database query, repository method, service method, or API route that reads or writes tenant-owned data in the ECLMS project. Enforces organization scoping per ADR-007. Also use when reviewing a diff that touches infrastructure/database/repositories/ or any backend/modules/*/application/ service.
---

# ECLMS tenancy check

ECLMS is multi-tenant on a **shared schema** (ADR-007). One missing
`organization_id` predicate is a data breach, not a bug. Three such omissions
shipped and were found only by audit — including one table with no tenant column
at all, which exposed every tenant's audit trail.

Run this checklist before any data-access change is considered complete.

## 1. Does the table carry a tenant column?

```
Grep infrastructure/database/models/ for the model class
```

If a tenant-owned table lacks `organization_id`, that is the defect. Add the
column, an index on it, a migration, and a backfill. Do not compensate in the
service layer.

Exception: a table reachable **only** through an already-scoped parent (for
example `documents` through `contracts`) may omit the column. State that
reasoning in the code comment, because the guarantee then lives in the caller and
the next person needs to know.

## 2. Does the repository method take `organization_id`?

Required shape:

```python
async def list_all(self, organization_id: str, *, limit: int = 100) -> list[dict]:
  stmt = select(Model).where(Model.organization_id == organization_id)
```

Make it a **required positional** parameter, not a keyword with a default. An
unscoped call then fails at import/type-check time rather than silently returning
another tenant's rows. `SqlAuditStore.list_all` is the reference.

Reject: `organization_id: str | None = None`. That is the shape that produced the
audit leak.

## 3. Is the predicate actually applied?

Read the query. A parameter that is accepted and unused is worse than one that is
absent, because the signature implies safety.

For joined queries, scope through the owning table:

```python
.join(ContractModel, WorkflowModel.contract_id == ContractModel.id)
.where(ContractModel.organization_id == organization_id)
```

## 4. Does the service take it from the actor, never the request?

```python
actor = await require_permission(request, 'contract.update')
await service.do_thing(thing_id, organization_id=actor.organization_id)
```

A tenant identifier in a request body, query string, or header is ignored. If you
find one being read, that is a privilege escalation.

## 5. Does a cross-tenant access return NOT_FOUND?

Never `ForbiddenError` — 403 tells the caller the record exists in another
tenant, which is an enumeration oracle. `ContractService._require_scoped` is the
pattern:

```python
if record.organization_id != organization_id:
  raise NotFoundError(f'Contract not found: {contract_id}')
```

## 6. Is there a cross-tenant denial test?

Not optional. Add to `tests/test_phase1_org_scoping.py` or a module test, using
the existing two-tenant helpers:

```python
def test_thing_is_org_scoped(authed_client):
  client, admin = authed_client
  acme = _second_tenant(client)          # seeds org-acme + an ADMIN there
  created = ... # create as admin
  cross = client.get(f"/api/v1/things/{created['id']}", headers=acme).json()
  assert cross['error']['code'] == 'NOT_FOUND'
```

Also assert the **list** path does not leak:

```python
assert not (default_ids & acme_ids)
```

## 7. Is it a global sweep?

A cross-tenant sweep is legitimate for a scheduled job and illegitimate for an
HTTP caller. If you are exposing one over HTTP, scope it to the caller's
organization. The finance, obligation, and workflow sweeps are currently
unscoped over HTTP — roadmap item 8.6. Do not add a fourth.

## Verify

```bash
pytest tests/test_phase1_org_scoping.py tests/test_phase69_hardening.py -q
```

## Known standing risks

Repositories that still rely on their caller rather than enforcing scope
themselves — treat any change here with extra care:

- `SqlGuaranteeRepository` — `contract_guarantees` has no tenant column;
  `list_expiring` loads every tenant's rows and filters in Python
- `SqlDocumentRepository` — scoping lives entirely in `DocumentService`
- `SqlContractReviewRepository` — most methods are contract-id or PK scoped;
  `list_open_assignments` is the only one that filters on organization
