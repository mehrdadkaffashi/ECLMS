---
name: eclms-release-gate
description: Use when preparing an ECLMS release candidate, when asked whether the project is ready to ship, or when marking any item in quality/Release_Readiness.md as closed. Runs the full verification suite and refuses to close a gate without pasted command output.
---

# ECLMS release gate

A previous revision of `quality/Release_Readiness.md` marked HTTPS-via-Caddy as
verified for a proxy that does not exist in the deployable stack, recorded a test
count 34 short of reality, and claimed a clean baseline 44 commits after the fact.

**A gate is closed by evidence, not by assertion.** Never tick a box without the
command output in the file.

## 1. Run everything

```bash
# Backend
ruff check backend infrastructure shared tests
pytest -q --cov --cov-report=term

# Migrations - PostgreSQL, not SQLite
alembic upgrade head
alembic downgrade -1 && alembic upgrade head
alembic downgrade base && alembic upgrade head
alembic heads                     # exactly one line

# Frontend
cd frontend && npm run lint && npm run build

# Compose
docker compose -f docker-compose.yml config --quiet
docker compose -f docker-compose.yml -f docker-compose.prod.yml \
  --profile production config --quiet   # must FAIL without secrets

# Repository state
git status --short                # must be empty
git diff --cached --check         # whitespace
```

Record the actual numbers. If a command fails, the gate stays open.

## 2. Verify a fresh clone

Not the working tree. The Alembic head was untracked once, so every local checkout
worked and a clone was missing a table the ORM depended on.

```bash
git archive HEAD | tar -x -C /tmp/eclms-verify
cd /tmp/eclms-verify
alembic heads          # must match the working tree's head
alembic upgrade head
```

Also confirm no migration shows as `??` in `git status`.

## 3. Do not confuse SQLite with PostgreSQL

The suite runs on SQLite (`conftest.py`) and CI forces
`ECLMS_EVENT_TRANSPORT=memory`. Consequently a green suite is **not** evidence for:

- migration downgrades (`ALTER TABLE DROP COLUMN` differs)
- connection-pool behaviour
- the durable Redis event path — `redis_broker.py` runs in no test and no CI job
- `func.extract('epoch', ...)` in reporting

State which of these you actually exercised.

## 4. Check the gates that are currently open

Read `quality/Release_Readiness.md` before claiming readiness. As of 2026-08-28:

**Gate A** — fresh-clone verification against the new baseline.
**Gate B** — migration downgrade on PostgreSQL.
**Gate D** — TLS does not exist (nginx on port 80, `Caddyfile` mounted by
nothing, HSTS advertised over plain HTTP); durable-event crash recovery is not
implemented; metrics carry no route labels so error rate per endpoint is
unobservable; no real ERP connector.

The file's own rule: **not ready while any Gate A or Gate B item is open.**

## 5. Security spot-check

```bash
# No route reachable unauthenticated
pytest tests/test_phase69_hardening.py -q

# No secret in any response
Grep backend for 'llm_api_key\|password\|secret' in return/ok( statements

# Production config refuses to start when misconfigured
pytest tests/test_hardening.py -q
```

Confirm: no `admin`/`admin` outside development; CORS is not `*`; nothing
credential-shaped is committed.

## 6. Known-broken list

State these explicitly in any readiness summary rather than letting a green suite
imply they are fine:

| Item | Status | Roadmap |
|---|---|---|
| TLS in the deployable stack | Absent | 9.4 |
| Durable-event crash recovery | Not implemented | 8.4 |
| Request-scoped transactions | Absent; 2–5 commits per use case | 8.1 |
| `create_all` alongside Alembic | Two schema authorities | 8.5 |
| HTTP status codes on ~70 routes | Return 200 for failures | 8.7 |
| Identity/authorization auditing | No events published | 9.3 |
| Audit immutability | Convention, not enforced | 9.3 |
| Frontend tests | None exist | 10.8 |
| i18n / Persian | None | Phase 11 |
| Real ERP connector | Dry-run scaffold | 12.2 |

## 7. Write the result honestly

```markdown
- [x] Full pytest suite passes: **311 tests passed** (2026-08-28, `pytest -q`).
- [ ] Database downgrade verified on PostgreSQL. *(Open: `test_migrations.py`
      only upgrades, and only on SQLite.)*
```

An open gate with a reason is useful. A ticked gate without evidence is a
liability.

## Rule

If asked "is it ready to ship", the answer is what the gates say after you have
run the commands — not an impression from a green test run.
