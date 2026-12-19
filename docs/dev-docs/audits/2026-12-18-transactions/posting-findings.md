# Posting findings — baseline 5f80b0b

Audit-only; no application or financial data modified. Confidence is high from complete call-path inspection; dynamic proofs are delegated to the parent in an isolated database.

## P1 - Missing bill-payment accounting configuration commits a paid bill with no journal

**Location:** workspace_repo.go:1538,1553-1580; service/workspace_service.go:670.
**Trigger:** an existing payable bill with missing/inactive AP, cash account, or Cash Book.
**Evidence:** paid_amount/status UPDATE precedes conditional journal insertion. Lookup errors are ignored and nil account IDs skip the journal block without returning an error. Parent isolated proof deactivated AP, paid100, and observed bill paid100 with zero journals.
**Impact:** supplier outstanding reports paid while cash/AP ledger never changes.
**Fix:** validate all configuration before payment and fail atomically; use linked payment lifecycle settlement rather than independently updating bill totals.

## P1 - Bill accrual/payment approval paths fail because the required audit is nil

**Location:** workspace_repo.go:1498-1501,1640-1643; approval_repo.go submitJournalApprovalTx audit requirement.
**Trigger:** bill accrual or bill payment requires approval by branch policy or threshold.
**Evidence:** both legacy callers pass nil to submitJournalApprovalTx, which rejects missing audit. Parent isolated payment proof returned `journal approval audit entry is required` and transaction rolled back. Thus this path does NOT currently commit a prematurely paid pending bill; the earlier audit interpretation was incorrect and is superseded here.
**Impact:** approval-required supplier operations cannot complete. No pending-payment settlement lifecycle exists once that blocker is fixed, so a fix must preserve subsidiary/GL consistency rather than merely supplying an audit.
**Fix:** pass trusted actor/audit and implement proper reservation/post/cancel lifecycle; test rollback, pending outstanding, final posting, and cancellation.

## P1 — Bill payment path bypasses period/pending-close serialization and outgoing controls

**Location:** backend/internal/repository/workspace_repo.go:1524-1535,1585,1610-1644.
**Trigger:** payment during pending_approval daily close, against a locked current period, or over outgoing threshold but below general approval threshold with approval setting disabled. Concurrent close/payment also applies.
**Evidence:** uses CURRENT_DATE and checks only status='closed'; no shared advisory lock, checkReceiptDateTx, or period query. Direct SQL posting checks only require_journal_approval/general threshold. Other cash paths call the shared date control and outgoing policy. Cash-close can compute snapshot before this payment commits.
**Impact:** immutable daily close and posted cash diverge; governance controls bypassed.
**Fix:** unify bill payment posting with shared journal/date/governance path and Colombo date. Test pending close and locked-period fixtures; close/payment concurrency must share advisory lock.

## P1 — Reversing a posted invoice receipt does not reverse invoice settlement

**Location:** backend/internal/service/journal_service.go:178-245; repository/journal_repo.go:306; repository/approval_repo.go:339; repository/invoice_repo.go:400.
**Trigger:** collect and post an invoice receipt, use public POST /journals/{id}/reverse, then post the reversing journal.
**Evidence:** reversal is a generic opposite-line journal with reversal_of original; both posting paths invoke settleReceiptJournalTx using *new* journal ID. The function only queries invoice_payment_requests whose journal_entry_id equals that new ID, finds none, and returns. Repository ReversePayment at invoice_repo.go:295 is never called anywhere (rg confirmed only its definition). No migration trigger or alternate service path found for this.
**Impact:** cash and receivables GL reverse, but invoice paid_amount/status, customer statement and AR aging remain settled. This can suppress collection despite restored receivable.
**Fix:** transactional reversal settlement keyed through original journal's invoice payment; cap amount, idempotent linkage, auditable record. Reuse collectionFixture/createCollectionInvoice and collect/post from invoice_collections_test.go; reverse via JournalService, approve/post if policy requires, assert paid_amount decreases and reversal record exists. No DB test run here.

## P1 - Supplier bill payments reuse unique accrual journal reference

Location: workspace_repo.go:1451-1455,1584-1588; migration 007:87. CreateBill accrual and RecordBillPayment both insert journal reference BillNumber. The partial unique index covers every non-cancelled state, so normally accrued bill's first payment fails and rolls back. Subsequent partial payments also collide with the first payment where no accrual exists. Use unique payment document references and explicit bill linkage. Parent isolated proof confirmed duplicate-key failure for a correctly accrued bill payment.

## P2 — Bill payment audit identity is bill creator, not payer

**Location:** handler/workspace_handler.go:548; service/workspace_service.go:670; repository/workspace_repo.go:1545,1585,1634.
**Evidence:** handler passes tenant/bill/input only, repository recovers b.created_by as actorID and uses it for journal created_by/posted_by/submitted_by. No current actor reaches repository.
**Impact:** false financial audit attribution, including user who did not perform payment.
**Fix:** thread trusted actor and required audit through service/repository. Assert creator A/payer B yields journal actor B.

## P2 — Reversal permission contract is inconsistent

**Location:** api/router.go journal reverse registration; service/journal_service.go:183.
**Evidence:** router permits journal:reverse OR journal:write, UI permits either, but service requires journal:write exclusively. Effective capability with journal:reverse alone passes route and fails service.
**Fix:** choose consistent capability contract, test effective overrides rather than only static role defaults.

## Coverage and limits

Reviewed journal creation/direct posting, approval posting, cash-day helpers, transaction creation, invoice request settlement and reversal, bill payment service/repository/route and reversal schema linkage. Tenant repository wrappers and account tenancy checks exist on the principal paths. No credible injection finding identified in reviewed parameterized SQL. Float governance remains in legacy transaction/invoice/bill flows, but no concrete cent-boundary counterexample was established here, so it is not a separately confirmed issue. No live writes, DB probes or concurrency execution performed. Parent owns isolated proof validation. Full historical schema/RLS and display/report calculations are covered by other reviewers.

Disproved candidate: repeat generic full reversals use the same REV reference, and the unique noncancelled reference prevents two live reversal journals. Do not report repeated reversal as confirmed; this corrects the initial context open question.

## Parent isolated runtime verification

- Properly accrued bill payment: duplicate journal reference failure confirmed.
- Manually existing bill with approval required: nil-audit error; paid_amount rolled back.
- Inactive AP configuration: paid100 committed with zero journals.
- Payment100 with outgoing threshold50 and pending-review close: auto-posted, confirming both control bypasses.
- Receipt100 followed by posted generic reversal: bank net0 while invoice remained paid100/status paid, confirming subsidiary divergence.

No DB probes were run by this reviewer; results supplied by the parent from the isolated harness.
