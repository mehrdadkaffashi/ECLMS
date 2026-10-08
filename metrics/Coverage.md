# Coverage

**Last measured:** 2026-10-08
**Gate:** `[tool.coverage.report] fail_under` in `pyproject.toml` (74%), enforced by CI

## Current

| Metric | Value |
|---|---|
| Statements | 7,678 |
| Branch parts | 1,402 |
| **Branch coverage** | **81.99%** |
| Gate | 74% |
| Tests | 403 passed, 4 skipped |

Command:

```bash
pytest -q --cov --cov-report=term
```

## History

| Date | Tests | Branch coverage | Note |
|---|---|---|---|
| 2026-10-08 | 403 | 81.99% | Triage session: full suite at `d6fbeb8` (SQLite), ref quoted `403 passed, 4 skipped`, `81.99% total`. Gate is 74%. |
| 2026-08-28 | 311 | 84% | Phase 7: added `test_contract_rich_text.py` (47) and `test_contract_export.py` (33) |
| 2026-08-28 | 231 | 78% | First measurement ever taken. `pytest-cov` was not installed before this date. |
| earlier | 217 | unmeasured | `standards/Testing_Standards.md` had demanded 80% since the project began |

## Largest remaining gaps

| Module | Branch coverage | Reason |
|---|---|---|
| `infrastructure/messaging/redis_broker.py` | 26% | Tests use a fake broker; the real Redis path runs in no test and no CI job. Roadmap item 7.6. |
| `infrastructure/email/` | 0% | `EmailProvider` ABC is dead code — `EmailDeliveryService` uses `smtplib` directly. Delete rather than test. |
| `shared/types/`, `shared/utils/` | 0% | Dead code: zero imports anywhere. |
| `backend/core/base/repository.py` | 0% | `BaseRepository` ABC has no subclass. Dead code. |
| `infrastructure/database/seed.py` | 44% | The convergence path (updating existing roles onto new permission codes) is not exercised. |
| `infrastructure/storage/local.py` | 61% | The default storage backend. Only S3 has direct tests. |
| `infrastructure/database/repositories/reporting_repository.py` | 69% | Reached only through the reporting API, never directly. |

Roughly 4 percentage points of the shortfall is dead code that should be deleted
rather than covered.

## Notes on measurement

- Coverage is **branch** coverage (`branch = true`), as
  `standards/Testing_Standards.md:16` requires. Line coverage is about 2 points
  higher and is not the gate.
- Alembic migrations are excluded from measurement; they are verified by the
  PostgreSQL upgrade/downgrade round-trip job in CI instead.
- The suite runs against SQLite. Coverage of the PostgreSQL-specific paths in
  `session.py` (pool configuration) and `reporting_repository.py`
  (`func.extract('epoch', ...)`) is therefore overstated.
- **The frontend has no coverage threshold.** 12 Vitest tests exist
  (api/toast/ErrorBoundary/OffboardingPanel) but `vitest` coverage is not
  configured or measured. Roadmap item 10.8.
