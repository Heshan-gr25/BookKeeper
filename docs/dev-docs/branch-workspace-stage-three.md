# Branch workspace · Stage 3

16 December 2026 · Local branch `feat/branch-workspace-stage-one`

## Outcome

Stage 3 continues the branch workspace frontend work from the Stage 2 local commit set. The implementation is frontend-only. No backend source, database schema, migration, API contract, accounting rule or authorization rule was changed.

The in-progress frontend changes present on the branch were preserved and completed with a shared, accessible payment dialog for invoice and bill payments. The dialog replaces native `window.prompt` flows, keeps the server-returned outstanding amount visible, validates payment text to no more than two decimal places, supports invoice payment dates and retains mutation error feedback.

## Invoice, customer, supplier, bill and report surfaces

- Invoices use the existing invoice query, send, cancel, payment and PDF operations. The list and new-invoice form already use responsive register and line-item layouts, existing status colors and server-provided totals.
- Customers use the existing customer query and create/update mutations. The register provides active/inactive status, pagination, search and a responsive detail drawer.
- Suppliers use the existing supplier query and create/update mutations. The register provides status, pagination, search and a responsive detail drawer.
- Bills use the existing bill and supplier queries plus existing create and payment mutations. Bill total input now validates and normalizes an exact decimal string instead of converting through `Number(...).toFixed(...)`. Due date cannot be set before the bill date in the browser.
- Reports retain the existing report endpoints and CSV/print operations. Values and periods are displayed with the existing report helpers and decimal formatting.

The customer and supplier statement routes in the legacy dashboard remain preview/sample interfaces. No statement API contract was found during the frontend-only audit. Authoritative opening balances, ledger transactions, running balances and closing balances remain unavailable; the preview disclaimer and print/CSV scope are retained.

## Responsive and accessibility changes

- Shared branch records use controlled table scrolling or labelled mobile records.
- Payment operations now use `BranchDialog`/`ResponsiveModal` instead of native prompts, with Escape handling, focus trapping, focus restoration and mobile bottom-sheet presentation.
- Existing form labels, required indicators, status text, retry alerts and mutation pending text remain in use.
- Payment amount validation distinguishes invalid input from unavailable or successful server operations.
- Shared global theme files and shared control variants were not changed.

## Verification

| Check | Result |
|---|---|
| Frontend TypeScript | Passed |
| Frontend Vitest | Passed: 12 files, 109 tests |
| Frontend lint | Passed with pre-existing informational/style diagnostics and no lint errors |
| Production build | Passed |
| Docker frontend rebuild | Passed |
| Frontend container | Healthy; HTTP 200 from `http://localhost:3000` |
| Diff whitespace | Passed |
| Backend diff | Empty |
| Database/migration diff | Empty |
| API contract diff | Empty |

No financial mutation was sent during automated verification. Browser fixtures and unit tests do not establish persistence or authorization behavior.

## Deferred integration issues

1. Subscription 404/402 responses remain to be verified with the subscription API owner.
2. Cashier and salesperson account lookup restrictions remain pending.
3. Real transaction, journal, invoice, payment and statement persistence remain unverified.
4. The customer and supplier statement API contracts and authoritative statement totals remain unavailable. Frontend-only complete statement rendering is blocked.
5. Bank reconciliation and cash-flow accuracy remain outside the frontend-only scope.
6. Native browser zoom, physical-device testing and complete screen-reader testing remain unverified.

## Final integration fix pass

The final integration pass removed remaining frontend precision and stale-state risks without changing the accounting API or database behavior.

- Workspace mutations now invalidate the complete workspace query group after success, so invoices, customers, accounts, journals and related records refresh instead of retaining stale list state.
- Journal draft totals and balanced-entry checks use exact cent strings. The submitted journal line amounts are normalized to two decimal places rather than converted through floating-point `Number` arithmetic.
- Invoice draft totals use exact cent arithmetic for quantity, unit price and tax percentage. Submitted unit prices and tax rates are normalized to decimal strings and retain two-decimal precision.
- Journal entry and invoice creation routes now present explicit subscription and role gates for `journal:write` or `sales:write` where applicable.
- Rejection prompts for journal entries and approval requests now use `BranchDialog` forms with required reasons and keyboard/mobile-friendly controls.
- Native `window.prompt` and `parseFloat`/`toFixed` flows were removed from the changed journal, invoice, approval and bill paths.
- The exact-cent and payment-normalization unit tests pass.

Final integration verification:

- Frontend TypeScript passed.
- Vitest passed 110 tests across 12 test files.
- Production build passed.
- Lint passed with no errors; existing diagnostics remain informational/style warnings.
- Docker rebuilt and the frontend container returned HTTP 200.
- `origin/develop` is an ancestor of the task branch; no merge or upstream conflict was introduced.

## Design and security gate

The backend, migrations, API contracts, accounting calculations and authorization rules remain unchanged. Existing shared global colors and component defaults remain in use. Green primary actions and existing StatusBadge semantics are preserved. Remaining changes are confined to branch frontend routes and a shared branch payment dialog.
