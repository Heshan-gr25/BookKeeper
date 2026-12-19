# Cheque grouping and quieter opening reminder

## Design and implementation

The user's requested grouping is a display convention: `45345344534334` appears as `4534 5344 5343 34`. Leading zeros are retained and numeric form state/API values contain no grouping spaces. One shared controlled input serves receipt, audited correction and invoice mixed-payment forms; lists and dialog headings use the same formatter. Search accepts grouped numeric values. Legacy alphanumeric references retain their existing presentation.

Editing maintains the caret and supports backspace/delete at group boundaries, selection replacement and pasted grouped digits. The existing 100-character canonical limit is retained.

The opening-cash reminder moves into the existing header action row before notifications. A cash-drawer icon uses the workspace's white, ink, muted green and emerald palette; only a small amber status dot signals an outstanding task. This removes the full-width yellow panel and its layout displacement. Typography stays consistent with the workspace, with monospace only for cheque-number entry. No new global styles or fonts are introduced.

The icon opens the existing accessible reminder dialog, with branch/date context and an entry action. The automatic first-visit popup, read-only safeguards, polling and branch/day scoping remain. After dismissal the icon stays available until the opening is saved. Header placement is responsive and keyboard accessible, with an explicit accessible name and hover title.

## Verification

- Formatting tests cover four-digit groups, leading zeros, pasted separators, legacy references, caret boundaries and separator deletion.
- Focused cheque-number, receipt and opening-reminder tests: 18 passed.
- TypeScript passed. All 239 frontend tests across 38 files passed. Production Docker build and restart passed; backend and Redis are healthy, web is running, and /cheques returns HTTP 200.
- Authenticated visual verification remains pending because local browser automation is unavailable.
- Existing unfinished work is preserved; no commit, push or merge is authorized or performed.
