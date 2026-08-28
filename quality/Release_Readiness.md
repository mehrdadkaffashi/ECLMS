# ECLMS Release Readiness Gate

**Purpose:** Define the minimum evidence required before the current working-tree implementation is promoted from feature-complete development state to a release candidate.

This gate operationalizes the Project Constitution principles of documentation before implementation, security by design, audit by default, testing as part of development, and quality over speed.

**Evidence rule:** an item may be marked `[x]` only when the command output that proves it is recorded in this file or in `SESSION_LOG.md`. A prior revision of this document marked HTTPS-via-Caddy as verified for a proxy that does not exist in the deployable stack; that class of error is what this rule prevents.

## Gate A - Repository integrity

- [ ] The implementation is committed in a clean `main` baseline. *(Open: baseline `79de4a2` is 44 commits stale; re-establish after the Phase 6.9 commit.)*
- [x] No runtime contract files, local databases, secrets, build output, or generated artifacts are tracked.
- [ ] `git diff --check` is clean. *(Open: re-verify after the Phase 6.9 commit.)*
- [ ] The pushed repository was cloned into a fresh checkout and matched the current head with a clean status. *(Open: the previous verification was against `79de4a2`, and the Alembic head migration was untracked at that time — a fresh clone would have been missing `contract_review_assignments`.)*

## Gate B - Automated verification

- [x] Backend Ruff passes. (2026-08-28: `ruff check backend infrastructure shared tests` clean.)
- [x] Full pytest suite passes: **311 tests passed** (2026-08-28, `pytest -q`). Previous recorded figures of 197 and 209 were stale; the suite was 231 before Phase 7 added 80 tests.
- [x] Frontend TypeScript build passes. (2026-08-28: `npx tsc -b` exit 0. This was **failing** before Phase 6.9 with `TS6196` in `ContractPanel.tsx`.)
- [x] Frontend lint has no errors. (2026-08-28: `oxlint` 0 errors. `npm run lint` now runs in CI — it was configured but never invoked before Phase 7.)
- [x] Alembic upgrade reaches one head. (Single head `d9e0f1a2b3c4`.)
- [x] Database downgrade/re-upgrade behavior is verified for the release migration range on **PostgreSQL**. (2026-08-28: CI `migrations` job runs `upgrade head`, `downgrade -1` + re-upgrade, and `downgrade base` + re-upgrade against a PostgreSQL 16 service. Verified locally on SQLite; the PostgreSQL path runs on every push.)
- [x] Test coverage is measured and gated. (2026-08-28: **84% branch coverage** over 6,413 statements / 1,018 branches, gated at 83% via `[tool.coverage.report] fail_under` and enforced by CI. It is a ratchet. History in `metrics/Coverage.md`. Coverage had **never** been measured before this date despite `standards/Testing_Standards.md` demanding 80% since project start.)

## Gate C - Business lifecycle evidence

- [ ] Contract creation, versioning, document upload/download, approval, execution, activation, and audit history pass end to end.
- [ ] Organization isolation is verified for contracts, documents, workflows, users, notifications, integrations, reporting, and intelligence. *(Partial: contracts, documents, workflows, users, reporting, intelligence, audit trail, and review-feedback decisions are covered. Finances, obligations, guarantees, and notifications are not yet in the cross-tenant matrix.)*
- [ ] Obligation and payment overdue sweeps produce auditable state changes. *(Note: neither sweep is scheduled — both exist only as manual HTTP endpoints, so their events never fire automatically.)*
- [ ] Notifications, webhook retries, email/SMS delivery records, CSV import, and CSV export are verified.

## Gate D - Operational and security evidence

- [x] Production/staging secrets fail fast when invalid. (2026-08-28: `tests/test_hardening.py` + `tests/test_phase69_hardening.py` cover default secret, short secret, wildcard CORS, and bootstrap-admin suppression in production.)
- [ ] TLS termination is configured and verified. *(**Open, and previously mis-recorded as closed.** The `Caddyfile` is dead configuration mounted by no service. The deployable `proxy` is nginx listening on port 80 only; neither compose file publishes 443. Because `ECLMS_TRUSTED_PROXY=true`, HSTS is currently advertised over plain HTTP and `X-Forwarded-For` is trusted, making the rate limiter spoofable.)*
- [ ] Redis durable events are verified across restart/retry scenarios. *(Note: `RedisBroker.listen` reads only new messages and never reclaims the pending-entries list, so crash recovery is not implemented despite the docstring claim.)*
- [x] Backup and restore are tested, not only documented. (2026-08-15 drill: `pg_dump` custom-format backup of the live Compose database, restore into a scratch database, row counts matched baseline exactly, application booted against the restored database with `/health` ok and all 13 modules ok, admin login succeeded. Evidence retained at `var/backups/eclms-backup-20260815.dump`; see DEPLOYMENT.md 10.) *(Caveat: the procedure exists only as prose; there is no `scripts/backup.*` or `scripts/restore.*`, so it is not repeatable without copy-pasting from the docs.)*
- [ ] Health, metrics, logs, and alert thresholds are observable by operators. *(Note: `/metrics` emits no method or route labels, so per-endpoint latency and error rates are not observable; nothing scrapes it; there are no alert rules or dashboards.)*
- [ ] At least one real ERP/accounting connector is integrated with authentication, idempotency, retry, and reconciliation behavior.
- [x] Digital-signature scope is either implemented or explicitly deferred by a recorded decision. (ADR-006, accepted 2026-08-15: deferred for the initial release; future support as a provider-based integration in the Integration module.)
- [x] No endpoint is reachable without authentication. (2026-08-28: `test_every_route_is_authenticated_or_explicitly_public` walks the live route table. Before Phase 6.9, `GET/PATCH /api/v1/config/llm-settings` were unguarded and the GET returned the LLM API key in plaintext.)

## Release decision

The release is **not ready** while any Gate A or Gate B item is open. Gate C and Gate D items may be staged only when their risk, owner, and target release are recorded.

**Gate B is now fully closed** (2026-08-28) after Phase 7 added coverage measurement and the PostgreSQL migration round-trip. Gate A items 1, 3, and 4 remain open: they require establishing a clean pushed baseline at the current head and verifying a fresh clone against it. **The release is not ready** until those are closed.

## Current baseline

As of 2026-08-28, following the Phase 6.9 hardening pass and the Phase 7 truth-restoration pass:

| Check | Result |
|---|---|
| `ruff check backend infrastructure shared tests` | clean |
| `pytest -q --cov` | 311 passed, 84% branch coverage (gate 83%) |
| `npx tsc -b` | exit 0 (was exit 2) |
| `oxlint` | 0 errors |
| `alembic heads` | single head `d9e0f1a2b3c4` |
| migration round-trip | upgrade / downgrade -1 / upgrade clean |
| `docker compose config` (dev) | valid |
| `docker compose config` (prod, no secrets) | correctly refuses |
| `docker compose config` (prod, with secrets) | valid |

Closed in Phase 6.9: unauthenticated LLM credential disclosure, cross-tenant audit-trail exposure, cross-tenant review-feedback writes, the unconditional `admin`/`admin` seed, wildcard CORS, the production compose profile running with development settings, and the untracked migration head.

Closed in Phase 7: coverage measurement and its CI gate, the PostgreSQL migration round-trip, the empty functional-requirements document (105 requirements written), ADR-007 and ADR-008, 92 zero-byte documentation files, the inert frontend lint suppressions, an undeclared Pillow dependency that PDF export depended on, and four missing CI jobs (dependency audit, CodeQL, Docker build, frontend lint).

Remaining release gates:

- **Gate A** — clean pushed baseline at the current head, and a fresh-clone verification against it.
- **Gate C** — the full business lifecycle end to end; finances, obligations, guarantees, and notifications are not yet in the cross-tenant matrix; overdue sweeps are not scheduled.
- **Gate D** — TLS does not exist in the deployable stack; durable-event crash recovery is not implemented; metrics carry no route labels so per-endpoint error rate is unobservable; no production ERP/accounting connector.

Additionally, though not release gates: there is no request-scoped transaction boundary (contract creation, workflow start, and workflow decide each span 2–5 independent commits with events published outside them), `create_all` still runs alongside Alembic, and ~70 routes return HTTP 200 for failures against ADR-008. See `docs/29_Remediation_Roadmap.md` phases 8 and 9.
