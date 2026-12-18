# Posting context — audited baseline 5f80b0b

## Entry points and invariants

Authenticated router → handler → service → tenant repository transaction. Journal lines are balanced through domain validation and database constraints; posted rows immutable. A book is originating context, while financial effect follows account legs. Approval transitions and direct posting both call cash-date checks. Invoice receipt requests reserve outstanding until posted; bill payments follow a separate legacy path.

## `RecordBillPayment` in backend/internal/repository/workspace_repo.go (L1518-L1654)

**Purpose:** mark supplier payment and create Dr AP / Cr Cash journal.

**Inputs & assumptions:** tenant and bill UUIDs, amount decimal string normalized in service L670-L675. Authenticated payer is not passed. Assumes configured Cash Book, AP and Cash asset exist; lookups L1554-L1575 ignore errors. Assumes current DB date equals business date; nothing found establishing session timezone.

**Outputs & effects:** L1538-L1549 changes paid_amount/status; L1580 conditionally creates journal, L1627 either posts or submits. Commits updated bill even when journal condition false.

**Block-by-block:** L1524-L1535 checks closed status only; L1538 updates outstanding under row lock; L1553-L1575 resolves accounts; L1577 converts amount to float; L1580-L1608 creates balanced cash journal plus transaction wrapper when IDs available; L1610-L1644 applies branch approval and general amount threshold. Transaction atomicity protects writes on actual errors, but missing account configuration is not returned as error.

**Dependencies:** service validates amount but does not pass actor; router enforces bills:pay. Shared bills paid_amount drives statements/outstanding; journal state drives ledger/reporting. No settleBillJournalTx equivalent found. Cash date helpers enforce other paths but this path does not call them.

**Open questions:** product intent for reserved supplier payment versus final payment is undocumented; current UI labels it paid, not reserved.

---

## `ReverseJournalEntry` in backend/internal/service/journal_service.go (L178-L245)

**Purpose:** construct reversing draft for immutable posted journal.

**Inputs & assumptions:** journal write permission L183; posted original L194. Each original line flips debit/credit; amount unchanged. It assumes reversal linkage is sufficient to keep subsidiary records consistent; nothing found for receipt/bill subsidiary settlement.

**Outputs & effects:** new draft with reversal_of L234, audited creation L239-L243. Posting happens later through normal direct-post or approval routes.

**Block-by-block:** load/validate original; copy opposite lines; choose max(original date, Colombo today); create draft. No existing reversal query or reservation is performed.

**Dependencies:** createJournalWithAuditTx validates account/book tenancy/activity and date locks. Posting invokes settleReceiptJournalTx, whose only posted lookup is invoice_payment_requests WHERE journal_entry_id equals the new journal (invoice_repo.go L400). Reversing journals have no new receipt request.

**Open questions:** repeated reversals are allowed by schema; no unique index on reversal_of found. ReversePayment exists as a separate repository method but is not called by generic journal reversal.

---

## Cash creation/posting/closing coupling

CreateTransaction (workspace_repo.go L449 onward), journal creation and direct posting (journal_repo.go L93,L291), and approval posting (approval_repo.go L271) reach checkCashJournalDateTx. That helper detects asset name cash excluding petty/bank and invokes checkReceiptDateTx, which serializes through tenant advisory lock and checks closed/pending-review days plus ancestor period locks. SubmitDailyClose takes the same lock and rejects unposted cash lines. Linked opening funding is excluded from operational daily movements but participates in ledger reports.

## Coverage

Read: transaction creation/list and cash-flow/day-summary paths; journal create/find/direct-post/reversal; approval posting; invoice receipt creation/settlement/reversal methods; bill payment creation; cash/period helpers and relevant routes/services. No live data writes or database tests performed. Not exhaustively reviewed: all historical migrations, billing/subscription payments, exhaustive role configurations, and race tests. Findings below are a separate review phase after context mapping.

Correction after parent isolated validation: nil audit in approval submission causes rollback, rather than committing pending paid_amount. The missing-configuration no-journal commit remains confirmed. See posting-findings.md.
