# Reporting findings

## R1 High: account openings disappear from financial statements and dashboard ledger

Evidence: workspace_repo.go:1069-1084 sums only journal lines; service workspace_service.go:339-344 and 433-454 derives balances solely from those sums. CreateAccount workspace_repo.go:407-411 persists arbitrary opening_balance without creating a journal. Cash flow workspace_repo.go:1114 includes these balances, as does cashOpeningSummary. Trigger: create cash opening5000, no posted entries. Cash Book accounting balance5000, trial balance/BS/dashboard cash0. This is independent of a physical drawer count. Fix: establish one dated, balanced opening-entry mechanism and migrate/validate existing opening fields; avoid simply adding each asset independently without an equity counterpart. Countercheck: posted opening funding journals are handled correctly; nonzero account opening fields are not. Confidence high.

## R2 High: bank transfers and journal-only entries cannot be reconciled

Evidence: workspace_repo.go:1947-1957 requires transactions wrapper and originating b.book_type='bank'; matcher :2014-2024 enforces the same. Trigger: posted debit bank/credit cash recorded in Cash Book or via journal screen. New Bank register sees it (account-scoped); reconciliation excludes or rejects it. Fix: reconcile posted bank-account legs across every origin, key by journal/line or monetary movement, not transaction wrapper. Confidence high.

## R3 High: reconciliation accepts a different amount or opposite direction

Evidence: matcher workspace_repo.go:2008-2036 validates posted/bank origin/tenant and prior match, never selects or compares statement amount/direction versus journal bank legs. Trigger: match1000 outflow statement to2000 inflow bank transaction; API accepts and marks reconciled. Frontend choice restrictions cannot establish invariant. Fix: validate selected bank account, exact signed amount and reconciled scope in transaction; reject mismatch or model partial/group match explicitly. Confidence high.

## R4 Medium: mutable names change financial book membership retrospectively

Evidence: QueryPostedCashFlow workspace_repo.go:1107-1112 and cashOpeningSummary use substring account names. UpdateAccount workspace_repo.go:425-435 permits name edits. Trigger: rename Cash on hand to Till, or bank account to Settlement; same historical lines disappear from book totals and closed-day cash checks. Conversely asset with incidental bank/cash substring can enter totals. Fix: immutable explicit monetary account purpose or configured book-to-account mapping. Existing documentation acknowledges naming dependency, but effect extends to controls and historical accounting, not presentation alone. Confidence high.

## R5 Medium: gross cash-flow totals include internal transfers as external movement

Evidence: service workspace_service.go:477-489 adds inflow/outflow from all monetary categories without eliminating opposite internal legs. Cash-to-petty1000 with no external movement yields total inflows1000,total outflows1000,net0. Category transfer visibility is useful, but report totals presented as cash inflow/outflow overstate external movement. Fix: label gross account turnover explicitly or provide transfer/external classifications and eliminate internal legs in consolidated cash-flow totals. Product interpretation should be confirmed. Confidence high arithmetic; medium financial-report semantics.

## Open verification points

AR aging uses current invoice statuses for historical snapshots (workspace_repo.go:2207-2211), so later cancellation can alter past aging. Need inspect invoice cancellation rules before confirming impact. AR aggregate float64 sums at :2244 onward violate decimal policy; numerical boundary test still needed. Reconciliation duplicate-match races need DB constraint inspection. No application changes or live writes made.

## R6 High: concurrent reconciliation can match one transaction twice

Evidence: SetBankStatementLineMatch workspace_repo.go:2026-2037 checks whether another matched statement references the transaction, then updates its own line. It neither locks the selected transaction nor obtains a transaction-scoped advisory lock. Migration034 has only a nullable FK at line13, no unique partial index; repository-wide migration search found no later uniqueness constraint. Trigger: two sessions match different statement lines to the same transaction; both observe no match and both commit. Fix: unique partial index on (tenant_id,matched_transaction_id) WHERE status='matched' plus row/transaction locking and conflict response. Confidence high source; no concurrent runtime test executed.

AR aging exact-money gap: workspace_repo.go:2247-2257 parses exact SQL numeric strings into float64, accumulates and formats to2dp. Large aggregate totals can lose cents. Flag as precision-risk requiring boundary reproduction; unlike the above findings this is not yet numerically reproduced.

## R7 High: historical AR aging uses today's invoice status, not historical lifecycle

Confirmed path: CancelInvoice service workspace_service.go:288-289 permits sent -> cancelled; TransitionInvoiceStatus repository :797-820 changes invoice status immediately (after checking no payments/pending receipts), and creates cancellation journal at invoice date :889-905. GetARAgingReport :2207-2211 excludes currently cancelled invoices for *every* requested as-of date, with no issued/cancelled event timestamp. Trigger: issue unpaid100 invoice Jan1; Jan10 aging shows100; cancel Jan20; rerun Jan10 aging shows0. This occurs even if cancellation reversal is pending review because status is already cancelled. Recommendation: historical lifecycle/event dates or dated receivable ledger reconciliation; distinguish pending accounting transitions. No runtime test by this agent, source-level lifecycle followed end to end. Parent should decide intended retrospective cancellation semantics; immutable historical reports normally require event-date treatment.

## R8 Medium: AR aggregate totals lose cents via float64

Confirmed deterministic numerical reproduction of the exact accumulation used at workspace_repo.go:2247-2257: ten customer row values9999999999999.99 (each fits numeric15,2) sum in binary floating point and format as99999999999999.89, whereas exact decimal total is99999999999999.90. Parent verified the actual Go fmt.Sscanf/float64 accumulation in a standalone program without DB writes: the formatted result was 99999999999999.89. This supersedes the initial Python-only numeric result. SQL per-customer numeric strings are exact; loss is introduced only by application aggregation. Fix use shopspring/decimal or aggregate SQL numeric totals. Also TotalOverdue subtracts the already-rounded binary aggregates.

## AR payment-reversal coverage gap (not promoted)

GetARAgingReport sums invoice_payments by payment_date but never subtracts invoice_payment_reversals by reversal_date. InvoiceRepository.ReversePayment :295-334 retains original payment row, inserts separate reversal record, and reduces invoices.paid_amount/status. Therefore direct repository use produces understated aging after reversal. However repository-wide call search found no caller for ReversePayment, so the reversal path is not currently exposed through service/API. Record as dormant implementation inconsistency, not a reachable user defect until an entry point is established.

## Balance-sheet retained earnings check

GetBalanceSheet calls QueryPostedAccountBalances with empty fromDate and asOf as upper bound (service :414), then sums all income credit-debit less cogs/expense debit-credit (:445-449). This correctly computes cumulative retained earnings through asOf, including posted reversals, rather than just the current year. No additional date-window defect confirmed. Opening-field omission remains R1. Missing dates mean no upper bound; callers should send explicit asOf for reproducible reports.
