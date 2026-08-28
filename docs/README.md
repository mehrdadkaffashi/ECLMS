# Documentation Index

This directory holds the product and system specification. Start with
`29_Remediation_Roadmap.md` — it records where the project actually stands, the
phased plan, and the register of places where documentation and code disagree.

## Reading order

| # | Document | What it settles |
|---|---|---|
| 00 | `00_Project_Constitution.md` | The principles the rest of the repository must satisfy |
| 01–05 | Vision, Charter, Principles, Engineering Philosophy, Scope | Why the product exists and where its boundary is |
| 06–09 | Actors, Roles, Permission Model, Organizational Structure | Who uses it and what they may do |
| 10–14 | User Stories, **Functional Requirements**, Non-Functional Requirements, Business Rules, Business Workflows | What it must do |
| 15–19 | Modules, System Architecture, Core Concepts, Domain Model, Data Model | How it is built |
| 20–24 | API Design, UI Guidelines, Reporting, Security Architecture, Audit Trail | Cross-cutting design |
| 25–27 | Test Strategy, Roadmap, Traceability | How it is verified and tracked |
| 28 | `28_Contract_Manager_Workflow.md` | The Phase 6 manager-led journey |
| 29 | **`29_Remediation_Roadmap.md`** | Current state, phases 6.9→12, drift register |

## Known state of these documents

Being explicit, because a confident-looking document that is empty or wrong is
worse than a missing one:

- **`11_Functional_Requirements.md`** was empty until 2026-08-28 while 13 other
  documents traced to it. It is now written **backwards from the working system**:
  105 requirements, each marked `Implemented` / `Partial` / `Not implemented` with
  the test that proves it. Requirements added from here on should be written
  before the code.
- **`12_Non_Functional_Requirements.md`** specifies a *process* for writing NFRs
  and contains no numbered instances. Same for `10_User_Stories.md`,
  `13_Business_Rules.md`, `14_Business_Workflows.md`, and `15_Modules.md` — the
  identifiers in them are format examples, not requirements.
- **`27_Traceability.md`** describes a traceability chain that is not maintained.
  `meta/Traceability_Map.md` was empty and has been removed rather than left as
  an implied artifact.
- **`20_API_Design.md`** endpoint paths do not match the implementation
  (`/reports/*` vs `/reporting/*`, `/workflow/` vs `/workflows/`). Tracked as
  drift item D14.
- Several documents contain `:contentReference[oaicite:N]` artifacts and, in
  `27_Traceability.md`, leaked chat scaffolding. Tracked as D19.

The full list is drift register §8 of `29_Remediation_Roadmap.md`.

## Related directories

| Path | Contents |
|---|---|
| `../architecture/ADR/` | Accepted architectural decisions, ADR-001 to ADR-008 |
| `../architecture/C4/`, `../architecture/sequence/` | Structural and behavioural views |
| `../architecture/execution/` | Module interface and API contract specifications |
| `../standards/` | Coding, API, security, testing, and localization standards |
| `../quality/Release_Readiness.md` | The release gate and its evidence rule |
| `../metrics/Coverage.md` | Measured test coverage and its history |
| `../.opencode/skills/` | The workflows above encoded as agent skills |

## A note on empty files

69 zero-byte markdown files were deleted on 2026-08-28. They presented an
extensive documentation structure that did not exist, and other documents
referenced them as though they did. Anything genuinely planned is now a numbered
item in `29_Remediation_Roadmap.md` instead of an empty file.
