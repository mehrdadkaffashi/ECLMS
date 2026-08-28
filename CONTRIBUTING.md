# Contributing to ECLMS

Proprietary and confidential — internal use only.

This document is short on purpose. The rules that matter are enforced by CI and
by the skills in `.opencode/skills/`; what follows is the reasoning behind them.

## Read first

- `docs/29_Remediation_Roadmap.md` — where the project actually stands, the
  phased plan, and the register of places where documentation and code disagree.
- `quality/Release_Readiness.md` — the release gate and its evidence rule.
- `docs/00_Project_Constitution.md` — the principles the rest of the repository
  is meant to satisfy.

## Non-negotiables

These exist because each was violated and cost something measurable.

### 1. Every route has an authorization guard

RBAC is enforced per route; there is no global default-deny. A route that omits
`require_permission` is silently public. Two endpoints shipped that way and one
of them served an API key in plaintext to anonymous callers.

`tests/test_phase69_hardening.py::test_every_route_is_authenticated_or_explicitly_public`
walks the live route table. If you add a genuinely public endpoint, add it to
`PUBLIC_PATHS` in that file — deliberately, in a reviewed diff.

### 2. Every tenant-owned query filters on `organization_id`

Shared schema means one missing predicate is a data breach (ADR-007). Three
such omissions were found by audit, including one where the table had no tenant
column at all.

Where practical, make `organization_id` a **required positional** parameter on
the repository method, so an unscoped call is a type error rather than a silent
cross-tenant read. `SqlAuditStore.list_all` is the reference shape.

Cross-tenant access returns `NOT_FOUND`, never `FORBIDDEN` — existence is not
disclosed.

### 3. A migration is committed with the model that needs it

The Alembic head was untracked in git for a period. A fresh clone migrated to
the wrong revision and was missing a table the ORM already depended on, while
every local checkout worked fine.

Same commit: model change, migration, and tests. Run the round-trip locally
before pushing:

```bash
alembic upgrade head && alembic downgrade -1 && alembic upgrade head
```

CI runs this against PostgreSQL. The suite runs on SQLite, where
`ALTER TABLE DROP COLUMN` behaves differently, so a green suite is not evidence
that a downgrade works.

### 4. Coverage only goes up

`fail_under` in `pyproject.toml` is a ratchet. Raise it when coverage improves;
never lower it to make a build pass. If a change genuinely cannot be covered,
say so in the PR rather than adjusting the gate.

The cost of skipping this is on the record: `export_service.py` took five
consecutive `fix:` commits while untested.

### 5. Secrets are not readable through the API

Write-only, with presence and a masked hint for the UI. `GET` on a credential
endpoint returns whether a value is set, never the value.

### 6. A claim needs evidence

Do not mark a release gate closed, or write "verified" in a document, without
pasting the command output. `quality/Release_Readiness.md` asserted that HTTPS
via Caddy was verified for a proxy that does not exist in the deployable stack.

### 7. Documentation changes with the code

Constitution Article XX. In the same commit as a behaviour change, update:

- `PROJECT_STATE.md` — what now exists
- `SESSION_LOG.md` — what was done and decided
- the affected `docs/` file
- `docs/11_Functional_Requirements.md` if a requirement's status changed
- `metrics/Coverage.md` if the number moved

A stale document is worse than a missing one: someone will act on it.

## Commits

Conventional Commits, which the history already follows:

```
feat:     new capability
fix:      corrects broken behaviour
refactor: no behaviour change
docs:     documentation only
test:     tests only
chore:    tooling, dependencies, CI
```

Explain **why** in the body, not just what — the diff already shows what. For a
fix, state what was wrong and how it could be observed.

## Before you push

```bash
ruff check backend infrastructure shared tests
pytest -q --cov
cd frontend && npm run lint && npm run build
alembic upgrade head && alembic downgrade -1 && alembic upgrade head
git status --short          # nothing unexpected, no secrets
```

All of these run in CI. Running them locally is faster than a red build.

## Branching

`standards/Git_Workflow.md` specifies `main` + `develop` + `feature/*` with at
least one reviewer. **The repository does not currently work that way** — it is
a single `main` branch with direct commits. That gap is real and tracked as
roadmap item 7.10. Until it is closed, follow the standard where you can and do
not pretend the process exists.

## Skills

`.opencode/skills/` encodes the workflows above as agent skills, so an AI
assistant working in this repository follows the same rules. Adding a module,
touching tenancy, writing a migration, or closing a release gate each have a
skill. Use them; extend them when you find a gap they should have caught.

## Honest documentation

If you find a document that describes behaviour the code does not have, the fix
is to correct the document — not to leave it as an aspiration. Add the drift to
the register in `docs/29_Remediation_Roadmap.md` if you cannot fix it
immediately. There were 32 such contradictions when the register was created;
every one of them was a decision someone could have made on false information.
