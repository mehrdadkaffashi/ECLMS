# ECLMS — V1 Enterprise UX & Workflow Specification

> **Status:** Locked baseline (confirmed 2026-12-20). Single source of truth for Phases 1–4.  
> **License:** Proprietary & confidential (see root `LICENSE`).

---

## Global Rule
- **Admin has absolute power** across all organizations, contracts, roles, locked clauses, versions, workflows, and overrides.

## 1. Users, Roles & Navigation (Q1–Q6)
1. **Roles:** 7 seeded roles (`ADMIN`, `CONTRACT_MANAGER`, `LEGAL`, `FINANCE`, `EXECUTIVE_AUTHORITY`, `CONTRACT_ADVISOR`, `VIEWER`) **plus 4 new roles**:
   - `CONTRACT_REQUESTER`
   - `TECHNICAL_REVIEWER`
   - `COMPLIANCE`
   - `AUDITOR`
2. **Role-specific home pages** (shared dashboard also available):
   - Legal → Review Queue
   - Executive → Approval Inbox
   - Contract Manager → Portfolio Command Center
   - Finance → Commitments & Payments
   - Requester → My Requests
3. **Contract Manager 1-click actions:** Create Contract · View Waiting for My Action · View Expiring/At-Risk Contracts (plus کارتابل filters, dedicated search form, and درخت پیگیری قرارداد).
4. **Multi-subsidiary / multi-org:** Organization membership + Admin-granted **organization switcher**. Every record remains strictly organization-scoped.
5. **Self-service intake:** "Request a Contract" form with Word (`.docx`) and supporting attachments + unique Request ID (e.g., `REQ-2026-0001`). Enters the Contract Manager triage queue; contracts launched from requests preserve linkage.
6. **Multi-role users:** **One unified inbox with filters** (rather than a role toggle) so users holding multiple roles never miss assigned work.

## 2. Contract Tracking Tree — درخت پیگیری قرارداد (B1)
Support **both**:
- **Organization Portfolio Tree** on the contracts list: `Organization → Department → Contract Type → Status → Contracts`
- **Per-Contract Lifecycle Tree** inside each contract workspace: `Request ID → Draft → Parallel Reviews → Approvals → Signature → Executed/Active → Amendments/Renewals → Obligations / Guarantees / Payments`

## 3. Contract Creation & Documents (Q7–Q19)
7. **Entry paths:** All 4 supported — Blank structured draft, Organization template, Uploaded third-party paper, Clone/renew existing contract. Most common: **org template + third-party upload**.
8. **Creation UI:** Both **Quick Create** (fast modal for experienced users) and **Guided Wizard** (`/contracts/new` for full intake & risk data).
9. **Mandatory fields:**
   - *At creation:* title, contract type, counterparty, department, owner, currency, estimated value, effective & expiry dates, confidentiality level. (`tags` optional; `reference_number` auto-generated.)
   - *Before submission:* contract document or structured articles, review route, required approvals, required signatures, risk & compliance information.
10. **Reference numbers:** Auto-generated (e.g., `CNT-2026-0042`); users may not freely override. Admins configure prefixes and numbering rules.
11. **Third-party upload:** Store the uploaded document immediately, then run **asynchronous advisory extraction** of text, metadata, clauses, and dates for human review.
12. **Drafts:** Auto-save + "Resume Draft" banner, explicit "Save Draft", **retain draft version history — never silently deleted after submission**.
13. **Ownership:** Creator is initial owner; ownership transfer recorded in the audit log; optional co-owners supported (Admin / authorized delegators).
14. **Authoring mode:** Hybrid — **structured article/clause editing** (preferred for controlled templates) **and** **DOCX upload with version tracking**.
15. **Clause Library:** Legal/Admin-managed. Mandatory and locked clauses cannot be modified by non-Legal users (Admin override allowed).
16. **Versioning:** Working autosave revisions (never a formal version per keystroke) + explicit published versions (`v1.0`, `v1.1` major/minor) via Publish New Version / Merge Feedback.
17. **Version comparison:** Inline redline, side-by-side article diff, downloadable redline DOCX/PDF, permission-controlled (Contract Manager + Admin).
18. **DOCX/PDF export:** Organization and department templates, RTL Persian export, embedded fonts, page numbering, headers/footers, and watermarks (`DRAFT`, `UNDER REVIEW`, `EXECUTED`).
19. **Attachment preview:** In-app preview for PDF, images, and DOCX where technically safe; download remains available for unsupported formats.

## 4. Review & Negotiation (Q20–Q33)
20. **Assignment methods:** Named reviewers, teams/roles, and rule-based automatic assignment.
21. **Parallel review SLAs:** Send reminders, notify Contract Manager, and escalate after a configurable overdue period.
22. **Official-text protection:** Reviewers **never** edit official text directly — only comments, anchored suggestions, proposed replacement text, and decisions. Only the Contract Manager merges accepted changes (Admin override).
23. **Comments:** Threaded replies, `@mentions`, internal-only vs. counterparty-visible flags, and resolved status.
24. **Negotiation:** Offline negotiation with uploaded revisions in V1. External counterparty portal deferred until auth, security, and legal specs are finalized.
25. **Review delegation:** Allowed with audited reason, limited to an eligible user in the same organization.
26. **Batch merge:** Merging multiple accepted suggestions produces **one consolidated version** with a diff preview.
27. **Stage separation:** Review and Approval are separate stages with distinct responsibilities and audit trails.
28. **Dynamic approval routing:** Based on contract value, contract type, department, risk score, non-standard clauses, and currency.
29. **Workflow templates:** Start with 3–5 configurable templates; defer a visual workflow builder until the core workflow is stable.
30. **Return for Revision:** Sets `REVISION_REQUIRED`, returns to Contract Manager, and restarts only the affected stage unless a material change invalidates prior approvals.
31. **Rejection:** Closes workflow as `REJECTED`. Authorized users can clone into a new request linked to the original.
32. **Delegation & ad-hoc approvers:** Temporary delegation / out-of-office rules; ad-hoc executive approvers allowed only with permission and auditable reason.
33. **Approval Inbox executive summary drawer:** Value and currency, dates, risk score, non-standard clauses, AI warnings, previous approvals, and template differences.

## 5. Signature & Post-Award Lifecycle (Q34–Q40)
34. **Signing:** Both built-in **Documenso** e-signature and **manual wet-ink** signing with uploaded signed PDF, behind a pluggable provider interface for future national PKI.
35. **Post-signature automation:** Transition `EXECUTED → ACTIVE`, lock signed document permanently, record signature evidence, create obligations & payment schedules, notify Finance & responsible owners.
36. **Obligations:** Deliverables, SLAs, insurance certificates, compliance reports, notices, payment milestones; recurring schedules, evidence attachments, assigned owners, and reminders at **30/14/7/1 days**.
37. **Guarantees / Bonds:** Full lifecycle `ACTIVE → EXTENDED → RELEASED / CLAIMED / EXPIRED`, storing issuer, bank, bond number, amount, dates, attachments, and expiry alerts.
38. **Finances:** Planned, invoiced, paid, milestone, and retention tracking. Multi-currency FX conversion & ERP integration follow once the core financial model is stable.
39. **Amendments / Addenda:** Linked parent-child contracts; original signed document remains immutable.
40. **Renewals & Termination:** Renewal alerts, auto-renewal deadlines, multi-round renewals, termination reasons, and **7-year read-only archive**.

## 6. AI & Search (Q41–Q45)
41. **Providers:** Both on-prem **Ollama/vLLM** and external **OpenAI-compatible** providers (org-level config); rules-only fallback when AI is unavailable.
42. **AI touchpoints:** On-demand document review, advisory warning panel during submission, and pre-approval risk summary.
43. **Non-blocking:** AI **never blocks** creation or submission in V1 — advisory, explainable, and overrideable with a reason.
44. **Priorities:** (1) Clause risk scoring, (2) Template/playbook deviation detection, (3) Missing-clause detection, (4) Executive summaries, (5) Vendor paper vs. company template comparison, (6) Persian/English translation checks.
45. **Search:** **PostgreSQL full-text search** for V1; add `pgvector` only when real usage proves semantic search is needed.

## 7. UI, Dashboards & Localization (Q46–Q56)
46. **Primary navigation:** `Home`, `Inbox`, `Contracts`, `Post-Award`, `Insights`, `Admin`.
47. **Command palette:** Global `Ctrl+K` command and search bar.
48. **Default contract views:** `All`, `My Drafts`, `Waiting for Me`, `In Review`, `Pending Approval`, `Active`, `Expiring Soon`, `Archived`. Powerful table view first; Kanban later.
49. **Notifications:** Assignment, approval request, review completion, rejection, revision request, overdue SLA, expiry, obligation due, signature completion, security events. In-app + email first; adapters for SMS, Teams, Slack, Bale, Telegram, webhooks; personal preferences and digests.
50. **Top 5 dashboard KPIs:** Pending actions · Contract cycle time · Expiring in 30/60/90 days · Active value by currency · Overdue obligations & approval bottlenecks.
51. **Languages:** **Persian (RTL) primary launch language**, with polished **English (LTR)**. True bilingual support.
52. **Language persistence:** Saved per user account + switcher on the Login page.
53. **Calendars & timezone:** Persian mode defaults to **Solar Hijri (Jalali)** and `Asia/Tehran` (with optional Gregorian dual display). English mode defaults to Gregorian.
54. **Currencies:** `IRR`, `IRT`, `USD`, `EUR`, `AED`, `GBP`. Separate totals by currency by default; optional org base currency with manually maintained FX rates.
55. **Visual aesthetic:** Crisp enterprise SaaS — light slate background, neutral cards, subtle borders, one calm accent color, optional dark mode, correct RTL behavior.
56. **Responsiveness:** Approval, rejection, commenting, and executive summaries mobile-friendly; document authoring desktop-first with tablet support.

## 8. Security, Deployment & Delivery Strategy (Q57–Q62)
57. **Auth:** Username/password, password reset, MFA/2FA, OIDC/Keycloak SSO, configurable password policy.
58. **Deployment:** On-prem Docker + cloud VM/Kubernetes. All fonts and assets self-hosted; AI defaults disabled or local in air-gapped environments.
59. **Compliance & audit:** Organization-scoped append-only audit logs, hash-chained integrity, CSV/JSON export, external SIEM/WORM export adapter, configurable retention & legal hold.
60. **Incremental frontend migration:** Introduce design tokens and reusable primitives first; migrate high-value screens incrementally to Tailwind/shadcn-style primitives and TanStack Query — never a risky big-bang rewrite.
61. **Repository hygiene:** Remove empty folders, archive stale/constitution docs under `docs/archive/`, remove unrelated Energy Management text, retain proprietary `LICENSE`.
62. **Delivery order:** Phase 0 + green CI first, then incremental Phase 2–5. Cloud deployment, production backup/restore, OpenTelemetry verification, and React Router v7 migration follow once local release gates are stable.
