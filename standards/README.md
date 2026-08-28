# Standards

Engineering standards for ECLMS. These are the rules; `../docs/` holds the
product specification and `../architecture/` the design decisions.

## Contents

| Document | Scope | Enforced by |
|---|---|---|
| `Coding_Standards.md` | Formatting, naming, structure | `ruff` (backend), `oxlint` (frontend) |
| `Naming_Convention.md` | Identifiers across code, database, and API | Review |
| `API_Standards.md` | Endpoint shape, versioning, pagination, status codes | Review; partially by tests |
| `Database_Standards.md` | Schema, migrations, indexing | CI migration round-trip |
| `Error_Handling_Standards.md` | Exception hierarchy, envelope | ADR-008; global exception handler |
| `Logging_Standards.md` | Structured JSON logging, trace correlation | Review |
| `Security_Standards.md` | Authn, authz, secrets, transport, dependencies | Tests; CI audit job |
| `Testing_Standards.md` | Pyramid, coverage floor, structure | `fail_under` in `pyproject.toml` |
| `Documentation_Standards.md` | Where documents live and what they contain | Review |
| `Localization_Standards.md` | Language support, RTL, formats | Not enforced — see below |
| `UI_Standards.md` | Design system, tokens, themes | Review |
| `Accessibility_Standards.md` | WCAG target | `jsx-a11y` lint rules (partial) |
| `Performance_Standards.md` | Latency and throughput targets | Not enforced |
| `Git_Workflow.md` | Branching, commits, review | Commit convention only — see below |

## Where these standards are not currently met

Stated plainly, because a standard nobody follows is worse than no standard: it
makes an audit read as compliant when it is not.

### The three duplicate files

`Accessibility_Standards.md`, `Performance_Standards.md`, and `UI_Standards.md`
are **byte-identical** (same SHA256, all titled "# UI/UX Standards"). So there is
no accessibility standard and no performance standard — only one UI/UX document
filed under three names. Writing the two missing standards is roadmap item 7.3.

### `Testing_Standards.md`

- Coverage was **never measured** until 2026-08-28, despite an 80% floor being
  stated since the project began. It is now measured (84% branch) and gated.
- The pyramid is inverted: most of the 311 tests drive a full `TestClient` against
  a real SQLite database. Genuine unit tests are the minority.
- Frontend tests: **none exist.** No framework is installed. ~4,200 lines of
  TS/TSX untested. Roadmap item 10.8.
- `docs/25_Test_Strategy.md` states different targets (90/95/85%) than this
  document's 80%. Neither was measured until now.

### `Security_Standards.md`

| Requirement | Actual |
|---|---|
| Short-lived JWTs with refresh tokens | No refresh tokens; 60-minute access token, no revocation |
| Encrypt sensitive data at rest (AES-256) | No encryption code exists |
| Encrypt data in transit (TLS 1.2+) | The deployable proxy is nginx on port 80 |
| Set secure HTTP headers (CSP, …) | No `Content-Security-Policy` |
| Restrict CORS to trusted origins | Fixed 2026-08-28 — was `*` with credentials |
| Pin dependency versions | All 18 backend dependencies use floating `>=` |
| Regular dependency scanning | Added 2026-08-28 (advisory, until versions are pinned) |
| Regular secret rotation | No mechanism |

### `Localization_Standards.md`

States Persian is "Supported" and that Persian is the primary language of
business operation. **There is no i18n of any kind** — no library, `lang="en"`
hardcoded, no `dir="rtl"`, currency hardcoded to `$` in five places. Phase 11.

The document also has an encoding defect: every Persian string in it is mojibake
(`Persian (?????)`). The standard mandating UTF-8 storage is not itself stored as
UTF-8.

### `Git_Workflow.md`

Specifies `main` + `develop` + `feature/*` with at least one reviewer and squash
merges. The repository is **a single `main` branch with direct commits and no
pull requests**. Conventional Commits is the one part that holds. Roadmap item
7.10 — either adopt the process or rewrite the standard.

### `API_Standards.md`

- Mandates cursor pagination (`next_cursor`, `has_more`). The code is limit/offset
  throughout; zero occurrences of either field.
- Mandates appropriate HTTP status codes. That is correct and is now settled by
  ADR-008 — but ~70 routes return 200 for failures, and `DEPLOYMENT.md`
  previously asserted the opposite.

### `Documentation_Standards.md`

Says ADRs live in `docs/adr/`. They live in `architecture/ADR/`. The relocation
has no ADR of its own.

## Adding or changing a standard

A standard needs an enforcement mechanism named in the table above, or it will
drift. If it cannot be enforced by a linter, a test, or a CI job, say so
explicitly rather than leaving it implied — that is what produced the eight rows
of divergence above.
