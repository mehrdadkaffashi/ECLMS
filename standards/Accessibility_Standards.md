# Accessibility Standards

ECLMS targets WCAG 2.2 AA for user-facing workflows.

## Required behaviour

- Every interactive control is reachable and operable with keyboard only; focus is visible and never trapped unexpectedly.
- Use semantic headings, landmarks, labels, and form error associations before adding ARIA. Every icon-only control has an accessible name.
- Dialogs move focus to the first meaningful control, restore focus on close, and expose their state to assistive technology.
- Validation errors identify the field and explain the correction. Destructive actions require a clear confirmation or an undo path.
- Text and essential UI indicators meet WCAG AA contrast requirements. Information is not conveyed by colour alone.
- Images and uploaded-document previews have useful alternative text; decorative imagery is hidden from assistive technology.
- Dynamic notifications, loading states, and route changes use appropriate live-region or status semantics without stealing focus.
- The interface supports zoom and reflow without loss of content or functionality at narrow widths.

## Verification gate

Each UI change must include keyboard smoke testing, a screen-reader-oriented DOM review, and automated axe checks for changed screens where tooling is available. Pull requests record known exceptions with an owner and removal date.
