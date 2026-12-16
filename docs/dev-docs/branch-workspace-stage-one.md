# Branch workspace · Stage 1 review and Stage 2 handoff

16 December 2026 · Local feature branch `feat/branch-workspace-stage-one` · Fetched baseline `43c437845a66dab9b5732e46720859183444c893`

## Outcome and scope

Stage 1 addresses two financial presentation risks. The old dashboard could count a cash account twice and treated most transaction batches as payments. The old register could return an empty book while records existed on a different page. The new overview separates posted results, opening balances and all-date counts. The register requests the selected book before the server counts or pages results. No financial data was written during verification.

These are local changes awaiting review. No push, pull request, merge or branch protection change was made. The working tree was clean before the task. The checked-in AGENTS.md and web/AGENTS.md, installed Next.js App Router guide, CONTRIBUTING.md, CLAUDE.md and development references informed this work. The reviewed PR rule takes precedence over older direct integration instructions.

## Rendering and design baseline

- `web/app/(dashboard)/layout.tsx` mounts WorkspaceSessionProvider and DashboardShell. The root page mounts `web/components/app-dashboard.tsx`. The existing branch path now composes `web/components/branch/overview.tsx`. ManagementDashboard stays on its existing path for product owners, firm administrators and business owners. No new activePage view was introduced.
- `web/features/workspace/dashboard-config.ts` maps Transactions to `/transactions`, Cash book to `?book=cash`, Sales journal to `?book=sales`, Bank book to `?book=bank` and Petty cash to `?book=petty_cash`. The register and form are `web/app/(dashboard)/transactions/page.tsx` and `transactions/new/page.tsx` under the same route group. Legacy preview rows still support other modules. Dedicated transaction routes do not use those rows.
- The remaining inventory includes journals and approvals, accounts, bank reconciliation, daily summaries and reports, sales returns, invoicing, customers, suppliers, statements, bills, month-end, audit, subscription and access tools. Their availability varies by role. Stage 1 changed no destination screen outside the overview and transaction routes.
- The global stylesheet owns the theme, type, spacing, green and semantic states, chart classes and motion. Tailwind extends no theme here. Shared Card supplies surface and padding, Button defaults to secondary and takes primary for green, Input supplies focus treatment, PageHeader wraps actions, StatusBadge maps state to color and text, CustomSelect supplies listbox behavior and DataTable handles local sorting and optional pagination. These defaults remain intact.

### Protected comparison against the fetched commit

| Check | Result | Evidence |
|---|---|---|
| Global theme tokens | Verified | `web/app/globals.css` blob `adba0e47` unchanged |
| CSS variables and motion | Verified | Same stylesheet, including ease and duration properties |
| Palette and backgrounds | Verified | No new hex values in the modified routes or legacy dashboard compared with their original files. New components use existing classes |
| Primary green buttons | Verified | Primary variant from unchanged primitives, inspected in Chromium |
| Hover and active colors | Verified | Same stylesheet and shared variant definitions |
| Status colors | Verified | Original StatusBadge implementation |
| Font families and typography definitions | Verified | Original CSS and Tailwind config blob `be64c3e8` |
| Branding | Verified | Public tree `d7c36fcf` and layout tree `4906a40c` unchanged |
| Shared controls and navigation | Verified | UI tree `072b421f`, layout tree and dashboard-config blob `cecdc863` unchanged |
| Admin and unrelated route sources | Verified | Admin component tree `f67a7d34`, route tree `3c1582bd` and other dedicated routes unchanged. Management renderer preserved |
| Unrelated screens, visual equivalence | Unverified | No pixel comparison for every role, browser or admin route |
| Ledger processing, persistence, authentication, tenant enforcement | Verified at source | Empty backend diff and no token, schema, permission, posting or storage changes. Existing payload keys and endpoints remain in use |
| Live financial writes and cross-tenant behavior | Unverified | Isolated UI checks cannot establish production persistence or server enforcement |

## Findings and acceptance evidence

The two transferable design references were [Microsoft Business Central cues and action tiles](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/developer/devenv-cues-action-tiles) for permission-aware work summaries and [SAP Fiori responsive table behavior](https://userapps.support.sap.com/sap/support/knowledge/en/3516791) for retaining lower-priority information in stacked records. BookKeeper supplies all visual styles. Each row below identifies the implementation commit through the key in the change log.

| Screen and severity | What worked and what failed | Implementation and expected behavior | Acceptance and evidence |
|---|---|---|---|
| Overview heading · Medium · D | Role context existed, but the greeting always said morning and scope could be a generic profile | BranchOverview uses the local date, tenant name, role and a wrapping primary action. Quick actions call existing role-checked handlers. Preview actions are explicit | Long names wrapped in Chromium. One primary action remained accessible at 320px and desktop |
| Financial cards · Critical · D | Existing card treatment worked. Opening balances were described as available, cash could be counted twice, and incomplete invoice pages drove totals | Show posted income and expenses from the P&L endpoint for the visible period. Show counts from pagination metadata. Asset list pairs codes and names with opening balances only. Large values get wider cards | Zero, absent and long decimals tested. No addition of opening balances or partial invoice totals. Current cash and outstanding receivables still need dedicated authoritative measures |
| Reporting and chart · High · D | The selector was useful, but the plotted direction came from book type and tiny scales repeated ticks | Existing report API, chart colors and legend with proportional, directly labelled SVG bars by book. Month, trailing six calendar months and year run through the local date. Values and accessible text stack at narrow widths | Period selection and calendar boundaries checked. Zero movements use a compact message. Loading, invalid and failed responses have separate paths. No inferred income or cash direction |
| Tasks and activity · High · D | Quick links existed. Pending work was hard to find and initial loading looked like an empty search | Filtered journal metadata drives the pending count for permitted roles. The queue opens through existing navigation. Recent activity searches only the loaded recent batch, shows up to five and links to the register | Checked zero pending, filtered empty and period selection. No unsupported overdue or unreconciled counts. Approval destination does not accept a status deep link |
| Combined register · High · R | Existing tabs, CustomSelect, table and draft submission worked. Book filtering after pagination broke counts | Pass book, search and status in one request. Debounce text by 300 ms. Reset offset, clamp a stale last page and use server totals. Clear filters retains the book. Loading, failures, restricted and empty results differ | Checked all five selections, one request for a typed term, page two, reset, retry and clearing. Sorting is explicitly page-local on desktop. The server orders by transaction date then creation time |
| Cash Book · High · R | Cashier default existed. Mixed pages could obscure cash entries | Preserve cashier scope, preselect cash where permitted and show this month's posted journal sides for report readers | Browser selected cash, cashier lock verified. Account lookup restriction remains |
| Sales Book · High · R | Sales journal link existed. The combined total was misleading | Keep sales role scope and server-filtered count. No cash report totals for sales | Browser selected sales, conflicting salesperson link tested in Vitest |
| Petty Cash · High · R | Existing book ID supported drafts. Mixed pages could omit petty records | Send petty_cash, show only the selected book's reported sides and retain permitted write choices | Browser selected Petty Cash, API encoding tested |
| Bank Book · High · R | Existing route supported bank drafts. Mixed count and small-screen presentation were weak | Send bank and preserve the draft context. Render reported journal totals with dates | Browser checked bank selection and rejected bank draft payload |
| Records and actions · Medium · F/R | Tabular desktop comparison was useful. Long text and actions competed on narrow screens | TransactionRecords keeps DataTable when it fits. Otherwise a list contains date, reference, description, book, amount, status and permitted submit action. Use a shared wrapping pager for both presentations | Desktop date sort and narrow controls checked. Amount sorting is disabled because generic text sorting does not define decimal order. No dedicated transaction detail, export or print operation exists here. Legacy preview CSV and print remain separate |
| Draft form · High · N | Account swap and live entry summary were useful. Labels, fixed footer, float conversion and fetch errors needed attention | React Hook Form, Zod, explicit input IDs, accessible selects, text decimal normalization, pending controls and inline summary. Fields stack and actions follow the summary. Successful mutations invalidate transaction queries and offer a return to the book | Duplicate accounts blocked. Rejected request retained inputs and exact cents. Expired access hid writes. Successful persistence unverified |
| Preview dialogs · Medium · D | Existing handlers and validation remain. Focus and small-height behavior were weak | Limit panel height, allow scrolling and wrap controls for scoped sale, payment, receipt and expense previews. Trap keyboard focus and restore the opener on close | Sale and expense at 320×650, 844×390 and 1280×840 had zero internal horizontal overflow. Escape and focus return passed |
| Responsive foundation · Medium · Z | Screen breakpoints alone left very little space under magnification | Container queries choose table, filter, form and KPI layout based on actual available width. Reuse existing spacing and do not mask page overflow | See viewport evidence below |

## Financial and integration notes

- The Go transaction handler already accepts book for unrestricted roles and overrides it for cashier and salesperson. The repository applies it to count and list queries. Search covers reference, description and batch number. Status means journal state. No date, account or whole-register sort parameter exists. The optional frontend query extension uses this existing contract.
- The Go cash-flow repository sums both debit and credit lines of each posted entry in cash, petty cash and bank books. They can match even with significant activity. The chart and book summaries explicitly describe journal sides. A bank balance, liquidity trend or actual net cash movement cannot be inferred from this endpoint. The summary period is independent of the all-date register filters.
- Accounts expose opening_balance. The overview shows up to four assets from the loaded list. Invoice rows include drafts and other statuses. No reported outstanding aggregate or reliable overdue total was established. No page total is presented as a branch total.
- The existing initial workspace loader supplies accounts, recent transactions and invoice metadata. New TanStack hooks in `web/hooks/use-workspace-queries.ts` request scoped reports and pending journal metadata only when permitted. Repeated register requests use book, filter, page and user scope in the cache key. Existing authScope and server validation remain in control.
- `web/features/workspace/branch-books.ts` holds labels, scope choices, dates and decimal presentation. `web/components/branch/transaction-records.tsx` is shared by the two views. `web/lib/api/workspace.ts` serializes the optional book. `web/lib/validation/schemas.ts` validates draft fields. The amount remains a decimal string with two places in the request. Existing LKR formatting is reused with exact string formatting for large values. No conversion rate or ledger calculation changed.

## Verification record

| Check | Before changes | Final result |
|---|---|---|
| Frontend type check | Failed on stale generated .next admin layout references and validator keys | Passed after route regeneration, including final tsc --noEmit |
| Biome lint | Passed with 266 warnings and 21 informational findings | Passed with 261 warnings and 40 informational findings. Remaining diagnostics include style suggestions |
| Vitest | 8 files, 80 passed | 9 files, 86 passed, including six tests under `web/tests/branch-books.test.ts` |
| Production build | Passed | Passed locally and in Docker |
| Runtime | Existing Compose stack running | Rebuilt with `docker compose up -d --build web`. Backend and Redis healthy during restart. Home returned HTTP 200 |
| Diff | Clean fetched baseline | Scope and whitespace checked with git diff and git diff --check, protected paths compared separately |

Ran pnpm type-check, lint, test and build in web for baseline. A pnpm store-lock warning occurred during later checks in the sandbox. The installed TypeScript, Biome, Vitest and Next.js binaries were run directly for the final checks. Docker used its locked dependency layer. No dependency files changed.

### Browser evidence

Chromium used intercepted local test responses for session and workspace data. The fixture included long uninterrupted text, LKR 1,234,567,890,123,456.78, zero, posted report values, a draft and multi-page metadata. These records were confined to the browser test. No successful financial write was simulated. The browser runner was temporary. Screenshots were stored outside the repository.

- At 320, 360, 375, 390, 414, 768, 1024, 1280, 1440, 1920 and 844×390 landscape, checked the overview, combined register, all four selected books and bank creation form. The 77 combinations produced no document-width overflow. Sample screenshots were reviewed at 320 and 1280. Narrow screens showed single-column fields and stacked records. Desktop showed a table, wrapping labels and complete amounts. The amount column and oversized KPI layout were adjusted after visual review.
- The 200% CSS zoom probe at 1280 initially exposed cramped selectors. Replaced screen breakpoints with local container queries. On retest the dashboard, register and form had no page overflow or clipped content controls. The shared breadcrumb still abbreviated.
- Checked search request count, empty matches, filter clearing, book switches, server offsets, status, date sort control, simulated slow load, failed load with retry, empty register, read-only subscription, reporting period, local recent search, role restriction, account selection, validation and rejected submission. An initial harness assertion incorrectly required a new request on returning to cached All books. Checking the displayed selection and results resolved it. The retry test also needed to target the workspace alert specifically.
- **Failed outside the scoped content**. The shared top bar abbreviates breadcrumbs at small widths, particularly New at 320px. The page heading and back action remain usable. Coordinate any shell changes with its owner.
- **Unverified**. Native browser zoom, physical devices, full screen-reader coverage, non-Chromium engines, all preview workflows, live approval submission, saved draft persistence and backend integration across roles. No backend suite ran. The browser tests exercised presentation and outgoing requests. The server remains authoritative.

## Local commit map

| Key | Commit | Conventional Commit subject and work covered |
|---|---|---|
| F | 4d3b5d0 | refactor: establish branch workspace layout foundations — book helpers, report queries, record renderer, formatting |
| D | f5cb985 | feat: improve dashboard financial KPI presentation — heading, periods, operational tasks, chart, accounts, actions, feedback and recent activity |
| R | bbc926f | feat: improve accounting book navigation and mobile usability — register, search, filters, paging, summaries, records, actions and feedback |
| N | ff11fa4 | feat: improve transaction creation form usability — validation, account access, pending and recovery |
| T | 74fa014 | test: verify dashboard and transaction workspace improvements — six regression tests |
| Z | 5a5e177 | fix: improve responsive branch workspace foundation — content-width breakpoints after zoom testing |
| H | This document | docs: document stage one improvements and stage two handoff |

## Estimated Stage 1 quality

These are engineering estimates on a ten-point scale, based on baseline source inspection and the observed fixture runs. They are not user-study scores or an assessment of the entire application.

| Area | Before | After | Main reason |
|---|---:|---:|---|
| Design consistency | 7 | 8 | Shared controls and consistent layouts |
| Dashboard hierarchy | 5 | 8 | Clear scope and task destinations |
| KPI readability | 4 | 8 | Explicit periods and complete amounts |
| Transaction workflow | 5 | 7 | Correct book scope, remaining account-access gap |
| Desktop usability | 6 | 8 | Aligned controls and amounts |
| Mobile responsiveness | 4 | 8 | Stacked records and content-aware breakpoints |
| Search and filters | 5 | 8 | Server book filtering, debounce, reset |
| Tables | 5 | 7 | Local sort scope explicit, no global sorting |
| Forms | 5 | 7 | Validation and retention, successful save unverified |
| Accessibility | 5 | 7 | Labels, status announcements, focus checks, shared breadcrumb limitation |
| Feedback | 4 | 8 | Separate loading, error, restricted and empty states |
| Financial clarity | 4 | 7 | No extrapolated totals, cash movement contract still limited |
| Performance | 6 | 7 | Debounce verified, full workspace hydration remains |

## Stage 2 and Stage 3 backlog

1. **High — authorization dependency.** Cashier and salesperson default roles can write a book but cannot list accounts. The current endpoint requires reports:view or journal:write. Coordinate a scoped selection contract or approved role decision. Do not widen permissions as a UI workaround. The form also surfaces the existing 200-account request limit.
2. **High — journals and approvals.** Confirm approval-request versus journal counts and the handling of rejected approvals returning to draft. Verify live submission, feature gates, maker-checker restrictions and posting in an isolated integration environment. Leave those modules to their assigned stage.
3. **High — accounts and reconciliation.** Obtain authoritative posted current balances and cash-account movement data, including period and reconciliation scope, before showing available cash or unreconciled counts. Keep opening balance labels distinct.
4. **Medium — later receivables and reporting.** Define outstanding, overdue and billed totals, status exclusions and date boundaries with the API owner. Keep invoice and customer workflows separate. Consider server sorting, date/account filters, detail routes and export scope only once supported.
5. **Medium — common shell and verification.** Coordinate breadcrumb truncation, real device checks, native zoom and assistive technology testing. Reuse the branch compositions, labelled selectors, narrow record lists and scoped query keys. Keep global CSS, shared variant defaults, navigation and Admin under their current owners. No Stage 2 or Stage 3 modules were implemented.
