## What and why

<!-- What changes, and what problem it solves. If it fixes a defect, state how
     the defect could be observed. The diff already shows what changed. -->

## Verification

Paste the output. A gate is not closed by assertion — see
`quality/Release_Readiness.md`.

```
ruff check backend infrastructure shared tests
pytest -q --cov
cd frontend && npm run lint && npm run build
```

<!-- If the change touches migrations: -->
```
alembic upgrade head && alembic downgrade -1 && alembic upgrade head
```

## Checklist

- [ ] Every new or changed route has an authorization guard
- [ ] Every tenant-owned query filters on `organization_id` (ADR-007), and a
      cross-tenant denial test exists for new access paths
- [ ] Any migration is committed with the model that needs it, and the
      upgrade/downgrade round-trip was run
- [ ] Coverage did not fall (`fail_under` is a ratchet, never lowered)
- [ ] No secret is returned by any API response
- [ ] `PROJECT_STATE.md` and `SESSION_LOG.md` updated; affected `docs/` updated;
      `docs/11_Functional_Requirements.md` status changed if a requirement moved
- [ ] No document now claims behaviour the code does not have

## Risk

<!-- Blast radius, and how to reverse it. State explicitly if this is a breaking
     change for the frontend or for any stored data. -->

## Roadmap reference

<!-- e.g. docs/29_Remediation_Roadmap.md item 8.7, or "none - unplanned fix" -->
