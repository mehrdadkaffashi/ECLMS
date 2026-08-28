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
- [x] Full pytest suite passes: **231 tests passed** (2026-08-28, `pytest -q`). Previous recorded figures of 197 and 209 were stale.
- [x] Frontend TypeScript build passes. (2026-08-28: `npx tsc -b` exit 0. This was **failing** before Phase 6.9 with `TS6196` in `ContractPanel.tsx`.)
- [x] Frontend lint has no errors. (2026-08-28: `oxlint` 0 errors. Note: `npm run lint` is not yet run in CI — see `docs/29_Remediation_Roadmap.md` item 7.5.)
- [x] Alembic upgrade reaches one head. (Single head `d9e0f1a2b3c4`.)
- [ ] Database downgrade/re-upgrade behavior is verified for the release migration range on **PostgreSQL**. *(Open. `tests/test_migrations.py` only runs `upgrade head`, and only on SQLite, where `ALTER TABLE DROP COLUMN` semantics differ from production.)*
- [ ] Test coverage is measured and gated. *(Open. No `pytest-cov`, no `--cov` in CI, `metrics/Coverage.md` is empty. The 231 green tests give an unquantified assurance level.)*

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

Currently open in Gate A: items 1, 3, 4. Currently open in Gate B: migration downgrade verification, coverage measurement. **The release is not ready.**

## Current baseline

As of 2026-08-28, following the Phase 6.9 hardening pass: 231 passing backend tests, clean Ruff, clean oxlint, and a passing frontend TypeScript build (which was broken immediately prior). The Alembic chain has a single head at `d9e0f1a2b3c4`, and the previously untracked head migration is now committed.

Closed in this pass: unauthenticated LLM credential disclosure, cross-tenant audit-trail exposure, cross-tenant review-feedback writes, the unconditional `admin`/`admin` seed, wildcard CORS, the production compose profile running with development settings, and the untracked migration head.

Remaining release gates: a fresh-clone verification against the new baseline, migration downgrade verification on PostgreSQL, coverage measurement, real TLS termination, durable-event crash recovery, operator-grade observability, full external-provider acceptance, and one production-grade ERP/accounting connector. See `docs/29_Remediation_Roadmap.md` for the phased plan.
