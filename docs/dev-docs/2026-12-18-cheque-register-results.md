# Incoming cheque workflow: implementation and verification

This supersedes the earlier invoice-collections plan's direct bank-posting treatment for **new incoming customer cheques**. Historical posted cheque receipts are preserved. Existing pending legacy cheque journals cannot post through the old path: cancel them through the authorized journal workflow and receive the instrument in the register.

## Operator workflow

1. Create and issue the customer invoice. This recognizes the sale and receivable once.
2. Open **Customer cheques** or **Payments → Open cheque register** on the invoice. Record its number, issuing bank, amount, receipt date and cheque date. One cheque links to one invoice; partial amounts and multiple cheques are supported.
3. Receiving the cheque reserves collection availability only. Paid amount, AR aging, customer credit exposure and bank balance do not change.
4. An authorized bank/journal user records deposit into the selected active bank asset account. Post-dated cheques cannot be deposited before their cheque date. Deposit has no GL posting.
5. Once the bank confirms funds, select **Confirm clearance** with the actual clearance date. The system creates Dr Bank / Cr customer AR, linked to the invoice. Approval and posting follow existing journal controls; the register displays **Clearance awaiting posting** until posting settles the invoice and updates the bank.
6. Before clearance, dishonour releases the reservation with no financial journal. After posted clearance, dishonour creates a linked reversal. AR is restored only when the reversal posts. A cancelled clearance returns the cheque to deposited, retaining its reservation; a cancelled reversal returns it to cleared.
7. A dishonoured cheque can be explicitly **Re-presented** by an authorized bank/journal user. This checks remaining invoice availability and reserves again, preserving previous clearance/reversal journals and event history. It must be deposited and cleared again. A duplicate receive operation cannot substitute for re-presentation.

Record bank fees separately as expenses. Endorsement, splitting a single cheque over several invoices, outgoing cheque registers and automated bank clearance are outside this implementation.

## Consistency and controls

- Cheque register and paginated event history are tenant scoped with forced RLS, immutable events, authenticated actor attribution and audit entries. Mutations respect active-subscription middleware.
- Receipt follows existing collection permissions; deposit/clear/dishonour/re-presentation require bank reconciliation or journal write. Receiving staff cannot claim clearance. Undeposited cancellation follows collection access.
- Requests carry actor-bound idempotency payloads. Invoice row locks serialize cheque reservations with other collections and prevent concurrent overcollection. Pending cheques remain part of credit exposure.
- Clearances preserve the exact recorded Bank/AR allocation and amount. Edited journal dates must equal payment dates, obey deposit chronology and cannot be future dated. Invalid posting rolls back both cheque state and invoice settlement.
- Posted reversal journals cannot themselves be reversed independently; re-present the cheque or record a new collection. This avoids restoring GL cash while leaving the invoice unpaid.
- Active cheques block invoice cancellation. Statements/CSV, invoice lists and dashboard context show pending cheque amounts separately from outstanding balance. They are not added again to AR or bank cash.
- Re-presentation clears current operational links only; immutable history retains the old cycle. The register's History action exposes dated events and reasons with journal links for authorized readers.
- No automatic conversion of historical descriptions into cheque records and no rewrite of posted journals.

## Verification

- Full backend tests and vet pass against isolated PostgreSQL owner/runtime connections.
- Regressions cover receipt/deposit without journal settlement, partial and concurrent reservations, unchanged credit exposure, cheque-post-date restriction, approval/posting settlement, edited date/amount rejection, cancellation reservation recovery, pre/post-clearance dishonour, blocked reverse-of-reversal, re-presentation, aggregate/report totals, retry behavior, immutable events, restricted runtime and tenant isolation.
- Full frontend suite: **176 tests**, including cheque dates/amount/linkage schemas, available actions by permission/state, invoice filter encoding and prior bank-routing controls. TypeScript passes. Lint has no errors; pre-existing warning debt remains (299 warnings, 42 informational diagnostics).
- Production Docker build passes. Backend/Redis health and the `/cheques` HTTP route respond successfully. HTTP smoke checks do not claim a signed-in visual end-to-end run.
- Migration 053 is additive. Fresh isolated migrations and upgrade tests pass; local startup applies schema only. Regression financial fixtures remain isolated from business records.

All changes remain local and uncommitted on `fix/integrate-bank-workflows`, alongside the reviewed Heshan integration improvements. PR #55 is unchanged and unmerged. The independent AGENTS.md edit remains preserved.

## Customer operations follow-up (2026-12-19)

The register now includes workflow cards, date filters, a details/history view,
receiving-bank and journal/approval status, rejected-journal guidance, paginated
selectors, filtered CSV export, printable acknowledgments/deposit records and
supporting evidence. Bank/journal managers can audit-correct undeposited identity
and dates or reopen cancelled instruments after reservation checks. Amount,
customer and invoice are unchanged by correction. Receipt/deposit continue to
work when the plan lacks approvals; clearance/reversal rolls back if governance
requires an approval the plan cannot complete. See
[Customer cheque operations](2026-12-19-customer-cheque-operations.md) for the
confirmed rules, current limits and verification. This supersedes the earlier
statement that all cheque documents were outside the implementation. The earlier
branch/test-count notes above describe the original implementation, not this task.
