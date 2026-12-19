# Reporting context

Baseline: develop 5f80b0b after PR54. Read-only source audit; no application or database writes.

## QueryPostedAccountBalances / reporting service

Purpose: source for trial balance, balance sheet and P&L. Inputs are tenant and optional date strings. Tenant queries use WithTenantTx. Repository workspace_repo.go:1058-1095 joins account lines to posted journal headers, filtering date in the header join. Accounts remain visible with zero activity. Debit and credit sums do not read accounts.opening_balance. GetTrialBalance (service workspace_service.go:326-353) sums decimal strings and derives debit-minus-credit. GetProfitAndLoss (355-406) classifies income/cogs/expense and uses natural signs. GetBalanceSheet (408-459) uses natural signs and accumulates income less expenses into retained earnings. No external calls. Assumption: account opening balances are represented by posted journals; nothing found enforcing this (CreateAccount persists opening_balance directly at workspace_repo.go:407-411).

## QueryPostedCashFlow

workspace_repo.go:1099-1154 classifies monetary accounts by name, with petty then bank then cash precedence. Sums account opening balances plus prior movements and period movements across all origin books. Includes only posted lines. Service GetCashFlow:461-491 derives net and sums gross inflow/outflow across categories. Assumption: names encode monetary purpose; nothing found preventing renaming, and UpdateAccount accepts name changes. Assumption: internal transfers should appear as gross cash flow; caller UI labels totals without elimination distinction.

## Daily opening and closing

cashOpeningSummary reads account opening plus prior posted cash movements; calculates actual ledger cash through date. Save takes advisory lock and atomically creates a count and optional balanced source journal. Linked same-day funding is excluded from operational day movements because included in count. GetDailyCloseSummary returns accounting fallback or physical daily count plus same-date posted movements, counts unposted cash lines across origin books and linked pending funding, reads petty balances through date and preserves saved close snapshots. Closed-day cash legs are protected by receipt controls. History includes selected old close independently of recent14. Assumptions: name classification remains stable; daily physical count is reliable. Neither is accounting proof of money source.

## Bank reconciliation

workspace_repo.go:1913-1976 reads latest200 statement rows and transaction wrappers whose originating book is bank; it excludes cancelled journals but includes drafts. ReconcileBankStatementLine:1990-2072 validates posted bank-origin transaction, checks prior match, then updates line. It does not compare statement amount/direction with bank account legs. Read and update use a tenant transaction; the uniqueness check is not itself locking. External effects: database only.

## Coverage / gaps

Fully read relevant reporting service functions, account balance and cash-flow queries, basic reconciliation read/match and AR aging query. Followed account creation and opening save contracts. Reconciliation sessions and all concurrency constraints need parent follow-up. No runtime tests performed. Sources and scenarios, rather than presumed live-data values, support findings.

## Follow-up coverage

Read CancelInvoice service288-289, full TransitionInvoiceStatus lifecycle/ledger creation repo775-986, AR aging2184-2262 and InvoiceRepository.ReversePayment295-334. Cancellation checks active receipts before changing current state; cancellation creates a new journal on invoice_date. Report aging uses current lifecycle status plus payment_date, not event history. ReversePayment has no service/API caller found. Reviewed BS cumulative retained earnings date semantics; upper bound inherited from shared posted query and no lower bound is intentional for cumulative equity. Deterministic binary64 aggregate reproduction performed locally: ten maximum-sized customer row values lose one cent.
