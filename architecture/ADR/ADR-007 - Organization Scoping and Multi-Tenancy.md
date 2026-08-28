# ADR-007 — Organization Scoping: Tenant Derived from the Authenticated Principal

**Project:** Enterprise Contract Lifecycle Management System (ECLMS)

**Document ID:** ADR-007

**Title:** Multi-Tenancy via Organization Scoping in a Shared Schema

**Status:** Accepted

**Date:** 2026-08-28

---

# Context

ECLMS is deployed per organization but must support multiple organizations
within one deployment: a holding company with subsidiaries, a municipality with
departments, or a hosted instance serving several tenants. `docs/09_Organizational_Structure.md`
describes this requirement.

The implementation has enforced organization scoping since 2026-08-01. However,
**no ADR ever recorded the decision.** `PROJECT_STATE.md` (lines 87, 170, 295, 302)
and `backend/api/security.py:1` all cite **ADR-003 (Why API First)** as the
authority for organization scoping, and ADR-003 contains no occurrence of
"tenant", "organization", or "scope". Constitution Article XVII requires every
significant architectural decision to be documented; a shipped multi-tenancy
model with no ADR violates it.

This ADR records the decision that was already made, corrects the citation, and
states the invariants that follow from it — one of which was violated in three
places and found only by audit (see *Consequences*).

# Problem

Three questions had to be answered and were answered implicitly:

1. **Isolation model.** Separate database per tenant, separate schema per
   tenant, or a shared schema with a discriminator column?
2. **Where does the tenant identity come from?** The request body, a header, a
   subdomain, or the authenticated principal?
3. **What does a cross-tenant access attempt return?** `403 Forbidden` or
   `404 Not Found`?

Each has a security consequence. Answering (2) with "the request body" is a
trivial privilege escalation. Answering (3) with `403` leaks the existence of
another tenant's records to anyone who can guess an identifier.

# Decision

## 1. Shared schema with an `organization_id` discriminator

All tenants share one database and one schema. Every tenant-owned table carries
an `organization_id` column, and every read and write filters on it.

## 2. The tenant is derived from the authenticated principal, never from the request

`current_actor` (`backend/api/security.py:40`) resolves the bearer token to a
`User` and reads `organization_id` from the persisted user row. Services take
`organization_id` as an explicit parameter supplied by the route from
`actor.organization_id`.

A tenant identifier appearing in a request body, query string, or header is
**ignored**. The JWT does carry an `org` claim, but it is informational: the
authoritative value is the database row, re-read on every request, so
deactivating or moving a user takes effect immediately rather than at token
expiry.

## 3. Cross-tenant access returns `NOT_FOUND`, not `FORBIDDEN`

`ContractService._require_scoped` (`contract_service.py:28`) raises
`NotFoundError` when a record exists but belongs to another organization. A
caller cannot distinguish "does not exist" from "exists in another tenant", so
identifier enumeration reveals nothing.

## 4. Scoping is enforced in the repository, not only in the service

A repository method that reads or writes tenant-owned rows **must** accept
`organization_id` and apply it as a predicate. Where the parameter is required
positionally, an unscoped call becomes a type error rather than a silent
cross-tenant read. `SqlAuditStore.list_all(organization_id, ...)` is the
reference shape.

Service-layer-only scoping is insufficient: it makes the guarantee a property
of every call site rather than of the data access path, and every call site is
one forgotten argument away from a leak.

## 5. Global operations are infrastructure, not API

Cross-tenant sweeps (overdue payments, overdue obligations, SLA escalation) are
legitimate for a scheduled job and illegitimate for an HTTP caller. Any endpoint
that triggers one must scope it to the caller's organization.

# Rationale

- **Shared schema** matches ADR-004 (modular monolith first): one migration
  chain, one connection pool, one backup. Per-tenant databases would multiply
  operational surface for a product whose primary deployment is a single
  organization on premises (ADR-005).
- **Principal-derived tenancy** is the only option that cannot be forged by a
  client. Subdomain or header routing would require trusting a proxy.
- **`NOT_FOUND` over `FORBIDDEN`** costs nothing and removes an enumeration
  oracle.
- **Repository-level enforcement** converts a discipline problem into a type
  problem.

# Consequences

## Positive

- One schema, one migration chain, one backup and restore procedure.
- Tenant identity cannot be spoofed by any client input.
- No existence disclosure across tenants.
- `tests/test_phase1_org_scoping.py` and `tests/test_phase69_hardening.py`
  assert cross-tenant denial as an executable contract.

## Negative

- **A shared schema means a single missing predicate is a data breach.** This is
  not hypothetical. The 2026-08-28 audit found three violations:
  1. `audit_events` had **no `organization_id` column at all**, so any
     `user.manage` holder in any organization could read and CSV-export every
     tenant's audit trail.
  2. `POST /contracts/feedback/{id}/decision` resolved the row by bare primary
     key with no tenant predicate — a cross-tenant write.
  3. The finance, obligation, and workflow sweeps are exposed as HTTP endpoints
     and mutate state across every tenant.
  Items 1 and 2 are fixed (migration `d9e0f1a2b3c4` and a scoped `decide`).
  Item 3 is tracked as roadmap item 8.6.
- Repositories without an `organization_id` parameter remain a standing risk.
  `SqlGuaranteeRepository` and `SqlDocumentRepository` still rely on their
  callers; `contract_guarantees` and `documents` have no tenant column and are
  reached only through an already-scoped contract.
- No per-tenant encryption or physical separation. An organization requiring
  either needs its own deployment.
- Noisy-neighbour effects are unmitigated: rate limiting is per process, not per
  tenant.

# Alternatives Considered

## Database per tenant

Rejected for the initial architecture: N migration chains, N connection pools,
N backup procedures, and cross-tenant reporting becomes a distributed query —
all for a product whose common case is one organization. Remains the correct
answer for a customer demanding physical separation, and the shared-schema
design does not preclude it.

## Schema per tenant (PostgreSQL schemas)

Rejected: retains one database while adding `search_path` manipulation per
request, which is easy to get wrong under connection pooling and gains little
over a discriminator column.

## Tenant from a subdomain or header

Rejected: requires trusting a proxy to set and a client not to forge the value.
`ECLMS_TRUSTED_PROXY` already demonstrates the hazard — with it enabled, a
client that can reach the app directly can spoof `X-Forwarded-For`.

## Row-level security in PostgreSQL

Not adopted, but **not rejected on merit.** Postgres RLS would enforce the
predicate in the database rather than in application code, which would have
prevented all three violations above. It was not considered at the time because
no ADR was written. It requires a per-request session variable and would not
apply to the SQLite test path. Worth revisiting as defence in depth alongside
roadmap item 8.1 (request-scoped unit of work), which introduces the
per-request session RLS needs.

# Related ADRs

- ADR-001 — Why PostgreSQL (the shared schema lives there)
- ADR-002 — Why RBAC + ABAC (permission is orthogonal to tenant; both must pass)
- ADR-004 — Why Modular Monolith First (one schema, one deployment unit)
- ADR-005 — On-Premises First (single-organization deployment is the common case)

# Corrections Required by This ADR

The following citations of ADR-003 for organization scoping are incorrect and
should point here instead:

- `PROJECT_STATE.md` lines 87, 170, 295, 302
- `backend/api/security.py:1`

# Review

Revisit when a customer requires physical or cryptographic tenant separation, or
when adopting PostgreSQL row-level security as defence in depth.

# Status

Accepted — 2026-08-28
