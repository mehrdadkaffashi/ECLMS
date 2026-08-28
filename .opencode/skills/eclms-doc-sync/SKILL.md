---
name: eclms-doc-sync
description: Use at the end of any change to the ECLMS project that alters behaviour, adds a capability, or changes a claim the documentation makes. Enforces Constitution Article XX (update PROJECT_STATE and SESSION_LOG), keeps functional requirements and coverage figures current, and prevents documentation drift.
---

# ECLMS doc sync

100 of 214 markdown files were empty while other documents traced to them, and
32 documented claims contradicted the code — including a test count wrong in five
places, a TLS architecture that does not exist, and "Persian supported" with zero
i18n. Every one of those was a decision someone could make on false information.

A stale document is worse than a missing one.

## When this applies

Behaviour changed, a capability was added, a defect was fixed, a number moved, or
a claim became false. Not for pure refactors with no observable change.

## 1. `PROJECT_STATE.md`

Append to the current phase section, or open a new one. State what now exists.

If you fixed something that was previously described as working, **say it was
broken and how** — that is the record that stops it being re-broken.

Do not renumber history. The existing numbering is non-monotonic (1→2→3→1→2→4→5→6)
and is deliberately frozen; forward work is numbered from 6.9 with
`docs/29_Remediation_Roadmap.md` as the plan.

## 2. `SESSION_LOG.md`

Append a session entry. This was skipped for four sessions, violating Article XX.

Structure that the log already uses:

```markdown
## Session YYYY-MM-DD - Short title

Two sentences of context.

### Findings that motivated the work
### Changes
### Verification
```
Paste the actual command output.
```
### Key Decisions
### Remaining Next Focus
```

Explain **why**, not just what. The diff shows what.

## 3. `docs/11_Functional_Requirements.md`

Every requirement carries `Implemented` / `Partial` / `Not implemented` plus the
test that proves it.

- New capability → new `FR-NNNN` row (numbers are permanent; never reuse)
- Status changed → update the row and its evidence
- Gap closed → move `Partial` to `Implemented` and remove the roadmap reference
- Gap found → add a row honestly marked, with a roadmap reference

## 4. `metrics/Coverage.md`

If the coverage number moved, update the table and add a history row. If you
raised `fail_under` in `pyproject.toml`, record the new gate.

## 5. `quality/Release_Readiness.md`

Only tick a gate with pasted command output in the file. A previous revision
marked HTTPS-via-Caddy verified for a proxy that does not exist.

If you discovered a gate was wrongly closed, **reopen it** and say why.

## 6. `CHANGELOG.md`

User-visible or operationally-significant changes. For a security fix, describe
what was exposed and how it could be reached — an operator needs to judge whether
they were affected.

## 7. The affected `docs/` file

Find what your change makes false:

```
Grep docs/ architecture/ standards/ for the feature name, endpoint, or claim
```

Then either correct it, or add it to the drift register in
`docs/29_Remediation_Roadmap.md` §8 if you cannot fix it now.

## 8. An ADR for a structural decision

Constitution Article XVII. Multi-tenancy shipped in August with **no ADR** and was
mis-cited to ADR-003 in nine source files; ADR-007 was written months later to
record a decision already in production.

If you chose between real alternatives, write the ADR. Template shape: Context,
Problem, Decision, Rationale, Consequences (positive **and** negative),
Alternatives Considered, Related ADRs, Review. Record what the decision costs.

## 9. Test counts and other figures

Never write a count you did not just measure:

```bash
pytest --collect-only -q | Select-Object -Last 1
```

The suite has been described as 65+, 197, 209, and "200+" simultaneously.

## Verify

```bash
Get-ChildItem -Recurse -Include *.md docs,architecture,standards,quality,metrics |
  Where-Object { $_.Length -eq 0 }
```

Any file you referenced must not be empty. Confirm every number you wrote came
from a command you ran in this session.

## Rule

If you cannot state where a claim was verified, do not write it as fact. Write the
gap instead.
