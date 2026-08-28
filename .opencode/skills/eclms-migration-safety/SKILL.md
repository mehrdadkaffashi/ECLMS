---
name: eclms-migration-safety
description: Use when creating or changing an Alembic migration, or any SQLAlchemy model under infrastructure/database/models/, in the ECLMS project. Enforces single-head chains, working downgrades, model/migration agreement, and committing the migration with the model that needs it.
---

# ECLMS migration safety

The Alembic head was untracked in git for a period. Every local checkout worked;
a fresh clone migrated to the wrong revision and was missing a table the ORM
already depended on. Two model/migration divergences also exist in the repository
because `create_all` runs alongside Alembic.

## 1. Model and migration in the same commit

Non-negotiable. If the model declares a column, the migration that creates it is
in the same commit, together with its tests.

Check before you finish:

```bash
git status --short
```

Any `??` under `infrastructure/database/migrations/versions/` is a defect, not a
work-in-progress.

## 2. One head, always

```bash
alembic heads
```

Exactly one line, ending `(head)`. Two heads means a branched chain and a
deployment that will fail unpredictably.

`down_revision` must point at the **current** head, not at whatever was head when
you started. Re-check after rebasing or pulling.

## 3. Revision ids are hex

`f2g3h4i5j6k7` exists in this repository and contains `g`, `h`, `i`, `j`, `k`.
Alembic tolerates it because ids are opaque strings, but it breaks convention and
any hex-assuming tooling. Use `[0-9a-f]{12}`.

## 4. `downgrade()` is implemented and works

Not `pass`. Every migration in this repository has a real downgrade; keep it that
way.

Run the round-trip locally:

```bash
alembic upgrade head
alembic downgrade -1
alembic upgrade head
```

**SQLite is not sufficient evidence.** The suite runs on SQLite, where
`ALTER TABLE DROP COLUMN` and constraint drops behave differently from
PostgreSQL. CI has a dedicated `migrations` job with a real PostgreSQL service
that also runs `downgrade base` and back. If your migration only works on SQLite,
CI will catch it — but check locally against PostgreSQL if you can.

## 5. SQLite-compatible operations

The test path uses SQLite, so avoid operations it cannot perform:

- `op.add_column` with an inline `ForeignKey` — SQLite cannot ALTER-add
  constraints. `c8d9e0f1a2b3` omits the FK and keeps the relationship in the ORM
  only, with a comment explaining why. Follow that pattern and **document the
  divergence in the migration file**.
- Dropping or altering a constraint — use batch mode or accept the divergence
  explicitly.

Any deliberate model/migration divergence gets a comment in the migration saying
what differs and why. There are two such divergences already; both are documented
in-file. An undocumented one is indistinguishable from a mistake.

## 6. Backfill existing rows

A new non-null-in-practice column on a populated table needs data:

```python
op.add_column('audit_events', sa.Column('organization_id', sa.String(32), nullable=True))
op.create_index('ix_audit_events_organization_id', 'audit_events', ['organization_id'])
op.execute("""
  UPDATE audit_events
     SET organization_id = (SELECT c.organization_id FROM contracts c WHERE c.id = audit_events.entity_id)
   WHERE entity_type = 'contract' AND organization_id IS NULL
""")
```

Keep backfill SQL dialect-neutral — it runs on both SQLite and PostgreSQL.

## 7. Index anything you filter on

Especially `organization_id` (ADR-007) and any foreign key used in a list query.

## 8. Tenant column on new tenant-owned tables

If the table holds tenant data, it gets `organization_id` with an index. Load the
`eclms-tenancy-check` skill before writing the repository for it.

## Verify

```bash
alembic heads                                     # exactly one
alembic upgrade head && alembic downgrade -1 && alembic upgrade head
pytest tests/test_migrations.py -q
git status --short                                # no untracked migration
```

## Standing issue

`bootstrap/application.py` calls `create_schema()` (`Base.metadata.create_all`)
on every startup, alongside `alembic upgrade head` in the container entrypoint.
Two schema authorities is what produced the existing divergences. Removal is
roadmap item 8.5. Until then: **never rely on `create_all` to make your change
work** — if the migration is wrong, a local run will still appear to succeed.
