# Architecture

System-level architecture for ECLMS. Product requirements live in `../docs/`;
this directory holds decisions, structure, and behaviour.

## Contents

| Path | Contents | State |
|---|---|---|
| `ADR/` | Accepted architectural decisions, ADR-001 to ADR-008 | Current |
| `C4/` | System context, container, and component views + PlantUML sources | Written |
| `sequence/` | Ten behavioural flows from creation to audit reconstruction | Written; several are thin |
| `deployment/` | Topology, HA, DR, backup, scalability, observability, runtime config | Written; the `diagrams/` `.puml` files are empty |
| `security/` | Security architecture, authn/authz, threat model, cryptography, secrets, key management, audit security, zones | Written |
| `integration/` | Integration architecture, external systems, event architecture, email/document/identity integration | Written; `03_API_Gateway_Architecture.md` is a truncated stub |
| `operations/` | Operations, logging, monitoring, alerting, SRE, release management | Written; alerting has no implementation |
| `execution/` | Module interface and API contract specifications | Written; both are violated in places — see below |

## Decision records

| ADR | Decision | Followed by the code? |
|---|---|---|
| ADR-001 | PostgreSQL as the primary database | Yes |
| ADR-002 | Hybrid RBAC + ABAC | Structurally. ABAC is effectively inert: one policy registered, one route consults it |
| ADR-003 | API first | Yes. Note it is **not** the authority for multi-tenancy despite being cited that way for months |
| ADR-004 | Modular monolith first | Deployment yes; module boundaries no — 19 direct cross-module service imports exist against `execution/MODULE_INTERFACE_SPECIFICATION.md:152` |
| ADR-005 | On-premises first, cloud compatible | Yes |
| ADR-006 | Digital signatures explicitly deferred | Yes — zero signature code |
| ADR-007 | Organization scoping, tenant from the authenticated principal | Yes, after three violations were closed in Phase 6.9 |
| ADR-008 | One envelope, correct HTTP status codes | **Not yet** — ~70 routes return 200 for failures. Roadmap item 8.7 |

ADR-007 and ADR-008 were both written after the fact, recording decisions already
in production. That is a Constitution Article XVII violation worth not repeating:
write the ADR when you make the choice.

## Known gaps in this directory

Stated rather than implied, because a confident diagram of something that does
not exist is a liability:

- **`data/` and `performance/` were deleted** on 2026-08-28. All 14 files were
  zero bytes. There is no caching layer, no query-performance model, and no
  latency budget in the code either, so the empty files were describing nothing.
  Caching is roadmap item 9.8.
- **`deployment/diagrams/*.puml` are all empty** (7 files), while the deployment
  documents reference them.
- **`sequence/` references `diagrams/NN_*.puml`** in 11 documents; that directory
  does not exist.
- **`C4/` view documents reference `C1_System_Context.puml`, `C2_Container.puml`,
  `C3_Component.puml`** — the actual filenames are `01_`, `02_`, `03_`. Only
  `C4/diagrams/README.md` gets them right.
- **`C4/02_Container_View.md` omits Redis, Keycloak, and the reverse proxy** from
  its container list, all of which are in `docker-compose.yml`.
- **`deployment/` describes Caddy terminating TLS on 443.** The deployable proxy
  is nginx on port 80 and the `Caddyfile` is mounted by no service. Roadmap item
  9.4.
- **`operations/04_Alerting_Model.md`** describes an alerting model with no
  Prometheus rules, no Alertmanager, and no dashboards behind it.
- **`security/08_Audit_Security_Model.md`** describes audit integrity guarantees
  that are convention only — the table is ordinary and mutable, with no hash chain
  and no database-level restriction. Roadmap item 9.3.
- **`execution/API_CONTRACT_SPECIFICATION.md`** lists endpoints that do not exist
  (`/workflow/{id}/approve`, `/contracts/{id}/submit`, `/auth/logout`) and mandates
  idempotency keys, which are not implemented.
- **`execution/DOMAIN_EVENT_SPECIFICATION.md`** mandates PascalCase versioned
  event names; the code uses dotted lowercase and unversioned payloads.

Every item above is in the drift register, §8 of
`../docs/29_Remediation_Roadmap.md`.

## Writing an ADR

There is no template file — `templates/ADR_Template.md` was empty and was removed.
Use ADR-007 or ADR-008 as the model. Required sections:

Context · Problem · Decision · Rationale · Consequences (positive **and**
negative) · Alternatives Considered (with the reason each was rejected) ·
Related ADRs · Review trigger · Status

State what the decision costs. An ADR that lists only benefits has not finished
thinking.
