# Frontend confirmed findings

## D1 — Dashboard receivables silently totals only the first page (High)
Evidence: app-dashboard.tsx L176 requests listWorkspaceInvoices(requestToken) without page parameters; L252–257 derives invoiceCount, salesTotal and outstandingTotal only from returned invoices. Backend models/pagination.go L11 default is 50, maximum 200. No pagination loop or aggregate endpoint feeds outstandingTotal. Trigger: more than 50 invoices, with an unpaid invoice outside the newest page. Dashboard Outstanding invoices underreports compared with AR Aging/statements. Countercheck: posted income KPI was moved to P&L, but outstanding invoice metric retains local array reduction. Recommendation: server aggregate receivables/count query, reuse report totals, do not fetch-all silently. Confidence high.

## D2 — Bank CSV silently corrupts quoted rows and accepts numeric prefixes (High)
Evidence: reconciliation/page.tsx L42–48 splits each line on comma then parseFloat(cols[3] || cols[2]); L53 sends Math.abs(rawAmt).toFixed(2). A normal four-column row `2026-12-18,"Shop, Colombo",REF1,1000.00` becomes five cells and parses REF1 as amount, so row disappears. `2026-12-18,Shop,REF1,"1,000.00"` becomes five cells and imports 1.00 rather than 1000.00. parseFloat("100abc") imports 100.00. Backend cannot detect original malformed field. Recommendation: proper quoted CSV parser with explicit column mapping, strict decimal validation, rejected-row report and confirmation preview; never silently skip invalid financial rows. Confidence high; demonstrated directly from parser operations, no live import executed.

## D3 — Role dashboard activity labels can invert financial direction (Medium)
Evidence: app-dashboard.tsx L262–275 assumes Sales-origin entries are inflows and petty_cash entries outflows. A cash-to-petty transfer from Petty Cash is shown as outgoing/payment even though petty receives money. A journal-origin cash sale without a recognized word is likewise outgoing. Ledger KPIs are now accurate, but ActivityItem direction/kind and role focus logic remain description-based. Countercheck: register scoped debit/credit displays are correct; this is dashboard/activity consumer inconsistency. Recommendation: API supplies signed affected-account movement and transaction class; avoid reference heuristics. Confidence high.

## D4 — Balance-sheet KPI loses exact-decimal arithmetic (Low)
reports/page.tsx L466–469 converts total liabilities and equity to Number, adds and toFixed(2), whereas underlying report strings are exact. Aggregated balances near IEEE-754 cent precision limits can disagree with report table/export. Recommendation: shared signed exact-cent helper. No realistic low-value discrepancy claimed; confidence high for large totals.

## Follow-up questions, not confirmed defects

Generic cache keys omit tenant but normal signout clears workspace cache; validate direct tenant switching/session replacement before treating as disclosure. Account-opening versus posted trial-balance differences require backend accounting policy audit. Financial date defaults in bills/month-end paths remain candidates; not fully traced in this review.

## D5 — Statements combine different customers/suppliers sharing a display name (High)
statements/page.tsx L66–86 resolves selected ID to a person then filters invoice.customer_name/supplier_name by equality. Two customers named the same produce each other's invoices in a selected customer's statement, printed copy and CSV. Supplier flow identical. Backend list DTO currently supplies display name, so frontend cannot disambiguate. Recommendation: carry customer_id/supplier_id through DTO, query API using identity; never filter financial ownership by name. Confidence high.

## D6 — Statements silently truncate at 200 and hide fetch failures as settled (High)
statements/page.tsx L35–62 queries customers/invoices/suppliers/bills with limit200 offset0, ignores PageMeta and defaults missing data to empty arrays. L90–106 computes zero totals and L217 declares All settled; no isPending/isError checks anywhere in StatementsContent. Trigger: >200 items omits older debts/selection choices from display/CSV/print; failed request renders empty settled state. Recommendation: paginated/filterable statement endpoint and accurate server summary, explicit loading/error UI, disable export when incomplete. Confidence high.

## D7 — Cancelled/draft invoice statement CSV disagrees with visible balance (Medium)
statements/page.tsx L274–276 table sets cancelled/draft balance0; customer export L116 writes total_amount-paid_amount unconditionally. A cancelled unpaid1500 invoice is zero in table and1500 outstanding in CSV. Aggregate customer billed excludes these states L93 but totalPaid L100 does not align filter. Recommendation: one status-aware statement serializer, use API outstanding. Confidence high.

## D8 — Bill payments leave reports/book/dashboard caches stale (Medium)
bills/page.tsx L118–122 posts payment then invalidates only workspace bills and suppliers. Payment creates ledger movement, but usePostedBookFlow and useDashboardLedger remain cached; unlike useWorkspaceWorkflowMutation L151–156 it does not invalidate workspace prefix. Trigger: previously visited report or monthly book totals, pay a bill, navigate back: existing stale data may display until focus/refetch. Since posted-flow hook has no poll, cross-screen disagreement can persist through normal client navigation. Recommendation: common workflow invalidator for financial mutations including reports, books, daily-close/opening and statement keys. Confidence high; backend posting semantics assigned to backend audit owner.

## Additional gap observations

Bills default billDate uses UTC (L47); obvious incorrect default before05:30 Colombo, but paymentDate in shared PaymentDialog does not currently affect bill API payload. Mark bill creation date as reproducible low/medium issue; do not claim bill payment backdating from this dead parameter. Dedicated invoice collection controls, admin subscription ledger and interactive print pagination remain unverified. No fabricated all-files-read assertion is made.
