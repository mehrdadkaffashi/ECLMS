# Definition of Done

A change is done when all of the following hold. Each item exists because its
absence cost something on this project.

## Code

- [ ] The behaviour the change claims is implemented, not scaffolded.
- [ ] Every new or changed route has an authorization guard. RBAC is per route
      with no default-deny, so an omission is a silent auth bypass — two endpoints
      shipped that way.
- [ ] Every tenant-owned query filters on `organization_id` (ADR-007). Prefer a
      required positional parameter so an unscoped call is a type error.
- [ ] Cross-tenant access returns `NOT_FOUND`, never `FORBIDDEN`.
- [ ] No API response contains a secret. Credentials are write-only with a
      masked hint.
- [ ] Input is validated by a Pydantic model, not a bare `dict`.
- [ ] List endpoints clamp `limit` and return `total`.
- [ ] `ruff check` passes; frontend `oxlint` has zero errors.

## Tests

- [ ] The new behaviour has a test. A green suite that never executes the change
      is not evidence.
- [ ] Failure paths are covered: unauthenticated, insufficient permission,
      cross-tenant, invalid state transition.
- [ ] Coverage did not fall. `fail_under` in `pyproject.toml` is a ratchet —
      raise it when coverage improves, never lower it to make a build pass.
- [ ] Tests assert behaviour, not just a status code. Note that ~70 routes still
      return HTTP 200 for failures (ADR-008), so `assert status_code == 200`
      proves very little.

## Database

- [ ] The migration is committed **in the same commit** as the model that needs
      it. The Alembic head was untracked once and a fresh clone was missing a
      table the ORM already depended on.
- [ ] `alembic heads` shows exactly one head.
- [ ] `downgrade()` is implemented and the upgrade → downgrade → upgrade
      round-trip was run. SQLite success is not evidence for PostgreSQL.
- [ ] Any deliberate model/migration divergence is documented in the migration
      file, with the reason.
- [ ] Anything filtered on is indexed, `organization_id` especially.

## Frontend

- [ ] No new code in `App.tsx` — new components instead.
- [ ] No new `any` in props or state.
- [ ] Loading, error, and empty states all render.
- [ ] No `alert()`; inline banners instead.
- [ ] `<label htmlFor>` paired with an `id`; icon-only buttons have `aria-label`;
      clickable elements are `<button>`.
- [ ] `npm run build` passes (`tsc -b && vite build`).

## Documentation

Constitution Article XX. Same commit as the behaviour change:

- [ ] `PROJECT_STATE.md` — what now exists. If something was broken, say so.
- [ ] `SESSION_LOG.md` — what was done, what was decided, and why.
- [ ] `docs/11_Functional_Requirements.md` — new `FR-NNNN` row, or a status change
      on an existing one.
- [ ] `metrics/Coverage.md` — if the number moved.
- [ ] `CHANGELOG.md` — if the change is user-visible or operationally significant.
- [ ] An ADR if a structural choice was made between real alternatives. ADR-007
      and ADR-008 were both written months late.
- [ ] No document now claims behaviour the code does not have. If you cannot fix
      a claim, add it to the drift register in `docs/29_Remediation_Roadmap.md`.

## Evidence

- [ ] Verification commands were run and their output is in the PR.
- [ ] Any figure written down (test count, coverage, timing) came from a command
      run in this session. The suite has been simultaneously described as 65+,
      197, 209, and "200+".
- [ ] `git status --short` is clean; nothing credential-shaped is staged.

## Not done

- A feature behind a flag that was never exercised.
- A gate ticked without pasted output — see `Release_Readiness.md`.
- A test that asserts the code ran rather than that it was correct.
- Documentation describing the intent rather than the result.
