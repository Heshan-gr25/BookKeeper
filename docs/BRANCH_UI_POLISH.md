# Dashboard and Branch Workspace UI Polish

The branch workspace screens share their rendering and responsive styles through
`web/components/app-dashboard.tsx` and `web/app/globals.css`.

## Dashboard

- KPI cards use subtle contextual icon badges and tabular figures.
- The Income & expenses card presents dated income and expense activity as a
  responsive two-line comparison, with distinct series styling and responsive
  period controls, legend, and tooltips.
- Dashboard activity, account empty state, quick actions, header, and toast
  presentation have consistent spacing and responsive behavior.

## Branch workspace pages

The shared page pattern applies to Cash book, Sales journal, Journal entries,
Approval queue, Chart of accounts, Bank book, Bank reconciliation, and Invoices.

- Summary cards show contextual badges for records, cash, pending/open work,
  completed/posted items, monetary values, and attention states. Figures use
  tabular numerals and the existing card accents and surfaces.
- Ledger cards avoid repeating the workspace eyebrow, pairing a concise
  sub-header with the existing “Showing X of Y records” caption. Search and
  status controls align together; status filtering continues to use the
  existing client-side filter behavior.
- Table headers retain sort controls with clear hierarchy and subtle
  indicators. Monetary columns such as Amount, Balance, Total, Paid, and
  Outstanding are right-aligned with tabular numerals; row dividers, hover
  states, and row actions remain aligned.
- Summary grids, action bars, toolbars, and ledger tables adapt to tablet and
  mobile widths. Tables scroll within their card when needed rather than
  widening the page.

## Preserved behavior and styling

- Existing palette, theme tokens, typography, labels, routes, green action
  button styles, and action behavior are retained.
- No backend or API changes are included. Preview and status-filter behavior
  remain client-side.
- The cash-flow chart uses dated preview records, including zero-value expenses,
  when presenting the expense series alongside income.

## Verification

- `pnpm type-check`
- `pnpm build`
- `pnpm test` (16 tests)
- `git diff --check`
- Docker web image rebuilt with the Compose `full` profile; `http://localhost:3000`
  returned HTTP 200.
