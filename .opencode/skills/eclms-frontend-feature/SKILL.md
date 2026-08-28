---
name: eclms-frontend-feature
description: Use when adding or changing anything in the ECLMS React frontend (frontend/src). Enforces not growing App.tsx, the shared API client, typed responses, loading and error states, accessibility, and no hardcoded strings.
---

# ECLMS frontend feature

`App.tsx` is 1,894 lines and 45% of the frontend. There is no router, no
data-fetching library, no test framework, and no i18n. The `api()` fetch wrapper
is copy-pasted seven times, of which **only one merges headers correctly**.

The rebuild is Phase 10. Until then: do not make it worse.

## 1. Never add to App.tsx

New feature → new component in `frontend/src/components/`. Give it a prop
interface, not `any`. Wire it into the tab switch and stop.

If you must touch `App.tsx`, extract what you touch rather than extending it.

## 2. Type against the backend

No `any` in props or state. `no-explicit-any` is a lint warning and the count is
tracked; do not increase it.

Declare the response shape from the actual route in
`backend/modules/*/interfaces/routes.py`. Existing declarations drift — `Contract`
in `App.tsx` types `owner_id` and `organization_id` as non-optional but the list
endpoint never returns them, and without `strict` nothing catches it.

Generated OpenAPI types are roadmap item 10.2. Until then, read the route.

## 3. One fetch pattern

Copy the `ContractPanel` shape, which is the only correct one:

```ts
const api = async (path: string, opts: RequestInit = {}) => {
  const res = await fetch(path, { ...opts, headers: { ...headers, ...(opts.headers || {}) } });
  const data = await res.json();
  if (!data.success) throw new Error(data.error?.message || 'Request failed');
  return data.data;
};
```

`{ ...opts, headers }` — the other six copies — **discards a caller's headers**,
including `Content-Type`.

**Never spread `headers` into a `FormData` upload.** It carries
`Content-Type: application/json`, which clobbers the multipart boundary. Send only
`{ Authorization: headers.Authorization }`. `ContractPanel.tsx:237` has this bug;
`AdminCenterTab.tsx:33` does it right.

## 4. Every fetch has three states

Loading, error, and empty. Several tables render nothing until data arrives with
no indication anything is happening.

```tsx
if (loading) return <div style={box}>Loading…</div>;
if (error) return <div style={banner('error')}>{error} <button onClick={load}>Try again</button></div>;
if (!items.length) return <div style={emptyBox}>No records yet.</div>;
```

## 5. No `alert()`

33 call sites exist and each one blocks the tab. Use the inline banner pattern
(`ContractPanel`, `FinancesTab`). A toast system is roadmap item 10.9.

Destructive actions need confirmation — reject workflow, cancel payment, set
contract state, and delete article all currently fire immediately.

## 6. Effects

- Add `headers` to the dependency array. It is now `useMemo`'d on the token, so
  its identity is stable and listing it does not loop.
- If you must suppress, use `// oxlint-disable-next-line react-hooks/exhaustive-deps`.
  **Not `eslint-disable`** — this project uses oxlint, and eight such comments
  were inert for months, so the team believed effects were reviewed when the
  linter had never seen them.
- Prefer an `AbortController`. There are currently zero across 52 fetch sites, so
  tab switching lands `setState` on unmounted components and fast filter changes
  can resolve out of order.

## 7. Pagination

Read `total` from the response — the backend returns it and the frontend discards
it. Do not add another silent `?limit=200` cap. The Audit tab currently shows only
the newest 50 events with no indication more exist.

## 8. Accessibility

Non-negotiable for new code:

- `<label htmlFor="id">` and a matching `id` on the control. Zero of 54 existing
  labels outside the settings dialog are associated.
- Icon-only buttons get `aria-label`.
- Clickable elements are `<button>`, not `<div onClick>`. A `div` is not focusable
  and not keyboard-activatable.
- Tables: `scope="col"` on `<th>`.
- Status must not be conveyed by colour alone — add text or an icon.
- A modal needs `role="dialog"`, `aria-modal`, Escape to close, a focus trap, and
  focus restore. `SettingsModal` has none of these.

`jsx-a11y` rules are enabled; the errors block CI and the warnings are tracked.

## 9. No hardcoded user-visible strings

The domain is Iranian and three documents describe Persian as supported; there is
no i18n at all (Phase 11). Keep new strings in one place near the top of the
component so extraction is mechanical rather than archaeological.

Do not hardcode a currency symbol. `$` is hardcoded in five places while
`GuaranteesTab` defaults to IRR.

## 10. Styling

Inline styles are the existing convention (1,045 hex literals). Reuse the
`btn()/pill()/input()/label()/banner()/card()` helpers rather than adding a fourth
copy. Do not add a CSS framework — that is a Phase 10 decision.

Dark mode does not work: `index.css` defines the variables and no component reads
them. Do not claim dark-mode support.

## Verify

```bash
cd frontend
npm run lint       # oxlint - 0 errors required
npm run build      # tsc -b && vite build
```

There is no test framework yet (roadmap item 10.8), so verify the change in the
browser and say in the PR what you exercised.
