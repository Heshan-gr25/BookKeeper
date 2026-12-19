# Frontend display context

Audit base: merged develop PR54. Read-only source inspection; no financial records or application code changed.

## Data/display map

- Transactions register: App Router transactions/page.tsx -> useWorkspaceTransactions (scope and filters in key) -> paginated API -> TransactionRecords. Cash drawer and accounting book figures are separate. TransactionRecords uses scoped debit/credit amounts and labels originating book as Recorded in.
- Dashboard: app-dashboard hydration requests invoices/accounts/journals/transactions (L170–180), derives invoice totals and activity (L252–276), while useDashboardLedger separately requests posted trial balance and P&L. Cash drawer uses daily-close summary. These independent data sources have different filters, pagination and refresh mechanisms.
- Reports: reports/page.tsx L138–164 uses tenant/date keyed trial balance, P&L, BS, cash-flow and aging APIs. CSV exports use report payloads. BS KPI adds liabilities/equity client-side L463–469.
- Accounts: accounts/page.tsx L124–129 deliberately displays opening_balance, not live GL balance; account creation permits an opening balance L70.
- Reconciliation: page.tsx L37–55 parses uploaded CSV locally into date/description/reference/amount/direction; L92 query has tenant scope; mutations invalidate reconciliation key. Manual rows serialize amount via Number at L454.
- Hooks: use-workspace-queries.ts L49–80 generic keys do not carry tenant, but explicit signout removes workspace cache at workspace-session.tsx L112. Posted flow and transaction hooks have additional scope. Workflow mutations invalidate workspace prefix L151–156.
- Role dashboard activity: app-dashboard.tsx L262–275 determines direction/type from originating book and words in reference/description, then uses unsigned transaction amounts.

## Pivotal function contracts

### parseStatementCsv, reconciliation/page.tsx L37–58
Purpose: turn external bank CSV into import request rows. Inputs: untrusted raw text. Outputs: statement rows; no direct GL effect. Blocks: split newline, split comma, strip edge quotes, parseFloat, assign sign to credit/debit. Dependencies: bulk statement mutation; backend validates model but cannot reconstruct truncated CSV cells. Assumes commas cannot occur inside quoted fields and parsing a numeric prefix is valid; nothing found establishing either assumption. Full parser and manual serialization paths inspected.

### useDashboardLedger, hooks/use-dashboard-ledger.ts L8–21
Purpose: posted trial balances and P&L series for dashboard. Inputs: token/tenant/date/period. Effect: report queries only. Exact decimal arithmetic uses accountingCashBalance; Number restricted to chart geometry. Dashboard periods partition current month into four buckets or rolling/calendar months. Failure flags available to label caller. Depends on posted API report correctness (backend audit owner).

### hydrateLiveWorkspace invoice/activity derivation, app-dashboard.tsx L170–180, L252–276
Purpose: dashboard counts/receivables and recent activity. Inputs: default paginated endpoint responses. Outputs: totals and ActivityItem arrays. Does not traverse pagination. Depends on all invoices fitting default page (nothing found). Direction based on description words rather than debit/credit legs; nothing found ensuring words reflect posting semantics.

## Coverage limits

Full hook modules, dashboard ledger helpers, parser/manual statement import, report KPI calculation and register display path reviewed. Invoice/bill detail forms, statements, admin financial overview, entire 3000-line dashboard legacy view set and export/print interactions were not exhaustively reviewed by this subtask. No rendered browser verification. No cache-leak verdict: signout cleanup exists; tenant-switch lifecycle needs explicit reproduction.

## Additional active-consumer coverage

Statements route read completely: statements/page.tsx L1–360. Queries have hard limit200, offset0 and no pagination; local filtering uses display names; customer export recomputes outstanding differently from table. No loading/error presentation exists in component (queries default to empty arrays). Print is the same rendered rows through window.print and therefore inherits data limitations.

Bills create/payment mutation blocks and list/detail composition reviewed (bills/page.tsx L34–128, L260–300); supplier picker limit200, monetary normalization is strict before API, but bill payment invalidates only bills/suppliers. Shared PaymentDialog read completely; date defaults remain UTC but bills do not pass date downstream. Invoice list/payment action composition reviewed (invoices/page.tsx); it uses pending/available API values and shared workflow mutation invalidation. Invoice PDF is downloaded from server rather than reconstructing accounting data client-side. Dedicated invoice collection dialog not exhaustively inspected.

Report CSV branches read completely (reports/page.tsx L209–268), including AR aging export, which uses server aging bucket strings directly. Print invokes browser print of same data. Account names are escaped through csvLabel; code/reference fields do not uniformly use it, but no security finding asserted without tracing controllable inputs.

Admin overview read L1–100: only subscription/platform population counts and expiring-plan prices, not branch GL balances. Admin subscription detail/payment ledger not exhaustively audited; separate commercial ledger, outside branch-book invariants.

Reachability: dashboard-config.ts L1106–1160 maps cash/sales/bank/petty, transactions, invoices, bills, reports, statements, journals and reconciliation to dedicated routes. app-dashboard.tsx L527–555 redirects both navigation clicks and legacy ?page links to these routes. Consequently old local fake workflow branches for these pages are not normal navigation paths; dashboard cards/activity remain reachable. Legacy firm/business previews remain separately reachable where no route mapping exists; not counted as branch transaction consumers.
