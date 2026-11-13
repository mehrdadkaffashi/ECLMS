# Performance Standards

Performance is measured on representative contract volumes, not only demo data.

## Budgets

- Frontend production builds must complete with the CI build gate and must not introduce an unexplained increase in initial JavaScript or CSS payload.
- Authenticated list views use bounded pagination and must not load an unbounded tenant dataset into the browser.
- API handlers must set explicit timeouts for external calls and must not perform unbounded synchronous work on the event loop.
- Database queries serving list or dashboard views must be organization-scoped, use indexed predicates where appropriate, and avoid per-row relationship queries.
- Document exports, imports, and connector synchronizations enforce bounded input sizes and are suitable for background execution when the bound is large.
- Health and readiness probes remain lightweight and must not depend on a full report or document scan.

## Verification gate

Performance-sensitive changes include query-plan or bounded-volume evidence, external-call timeout coverage, and a before/after measurement when a budget changes. CI enforces build, lint, migration, and coverage gates; production monitoring owns latency and error-rate alerts.
