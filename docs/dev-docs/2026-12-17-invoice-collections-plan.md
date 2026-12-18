# Invoice Collections and Optional Credit Limits Implementation Plan

> Execute task by task in this session using the writing-plans and executing-plans workflow. The owner requested planning followed by implementation.

**Goal:** Collect cash, transfer, card and cheque payments against customer invoices without duplicate sales or prematurely settling invoices, and make customer credit limits optional.

**Contract:** Owner confirmed blank credit limit means uncapped and explicit zero means no credit allowed. Existing zero values currently mean unlimited; migrate those to NULL to preserve existing customers' behavior. Positive limits remain unchanged. Omitting a limit on PATCH preserves it; an empty string clears it. Numeric limits require credit-limit permission on create/update. Only credit invoices consume limited credit; cash invoices are payment-due-now invoices and are not automatically paid.

**Architecture:** Connect the live workspace payment endpoint to the existing invoice receipt-request/journal settlement path. A submitted payment reserves the amount; only posting settles the invoice. Cash receipts debit cash; transfer/card/cheque receipts debit the configured bank account; all credit customer receivables. Existing workflow permissions govern submission, approval and posting. Rejection/cancellation releases reservations according to journal lifecycle; rejection retained for correction must not enable a second collection for the same pending receipt. Do not rewrite posted history or introduce tax policy changes.

**Constraints:** Keep tenant/context isolation and decimal money throughout; tests under backend/tests and web/tests; docs under docs/dev-docs; fresh task branch from latest develop; preserve the separate AGENTS policy edit; no commit/push/merge without explicit authorization. Use existing App Router screens, shared primitives, CustomSelect, Query hooks, react-hook-form and Zod for added forms. Rebuild Docker after code changes.

## Task 1 — Optional credit limits

- [x] Migration 043 makes customer_branches.credit_limit nullable, converts legacy zero to NULL and removes its default zero. Down migration documents loss of the optional distinction.
- [x] Update workspace/customer domain models, queries, create/update validation and frontend types. Blank/NULL is uncapped, zero is enforced, omitted PATCH is unchanged. Keep current branch terms isolated from other branches.
- [x] Share a decimal credit-exposure check across both invoice creation paths; serialize on customer branch to prevent concurrent over-limit drafts; honor existing governance enforcement. Validate before issuing drafts too, excluding the draft itself from exposure to avoid double counting.
- [x] Optional credit field in customer create/edit: label No limit when blank; validate positive/zero exact cents; fix the credit-limit permission identifier. Unauthorized staff can create customers without a numeric cap but cannot set/change limits.
- [x] Tests for unlimited/zero/positive limits, PATCH omitted vs clear, legacy migration preservation, precision, permissions, isolation and concurrent exposure.

## Task 2 — Correct collection lifecycle

- [x] Route actual POST /invoices/{id}/payments to the receipt-request service and remove obsolete direct-settlement workspace path. Preserve default cash/date inputs and return 202 with journal/payment-request identity.
- [x] Honor effective entry permissions for Cash/Bank collections; generate unique internal receipt references separately from customer bank references. Validate amount precision/range, supported methods and business dates; validate configured account types and fail atomically before reservation if missing.
- [x] Enforce period/cash-day locks at collection and receipt posting. Serialize cash collections/posting with daily close and prevent closing while pending cash receipts remain. Preserve bank-only collections when cash day is closed.
- [x] Add paginated per-invoice collection history and pending/available-to-collect summaries using grouped joins/CTEs. Include historical posted payments that predate receipt requests, without counting applied requests twice. Keep paid/outstanding based on posted amounts; reserve pending receipts against overpayment.
- [x] Tests for cash/bank/card/cheque, partial/full settlement only on posting, concurrent overpayment, cancellation, audit atomicity, actor/date/reference persistence, missing config, tenant isolation and close/period locks.

## Task 3 — Customer-facing invoice flow

- [x] Offer Credit (pay later) / Cash (payment due now) invoice types and appropriate due-date guidance. Creating or sending an invoice does not imply payment; collection is linked to the invoice.
- [x] Add a dedicated invoice collection dialog with amount, date, method, reference and notes. Display posted outstanding, pending receipts and amount still available to collect. Explain that submitted receipts need posting. Full and partial payments use the same flow.
- [x] Show receipt history and journal state so staff can distinguish pending from paid and locate the approval/journal, including cancellation and recount-free retry behavior. Keep unrelated supplier payment forms compatible.
- [x] Typed API responses and Query hooks with tenant/invoice-scoped keys and invalidation on collection/post/cancel. Zod/react-hook-form for new/changed amount inputs; decimal helpers for comparisons.
- [x] Frontend tests for optional limits, exact cents, method/reference payloads, pending/available values and historical payment status.

## Task 4 — Review and verification

- [x] Run backend tests on fresh isolated PostgreSQL (owner/runtime roles), vet and frontend tests/type-check/lint/build.
- [x] Independent read-only review covering permissions, tenant leakage, concurrency, balances, compatibility and double counting. Resolve concrete findings.
- [x] Rebuild local full stack; verify API/web health and update this document with outcomes and known limits.

## Review focus and decisions

- A cash invoice may remain unpaid; clearly show it as due now rather than falsely calling it paid. Do not use it to invent income a second time when collecting an existing invoice.
- Optional credit is a nullable branch-level term; the customer master remains firm-shared.
- Pending collections are reservations, not confirmed receipt of money or payment toward credit exposure. Posting is authoritative.
- Historical legacy records are displayed as recorded; this task does not retroactively repair prior premature settlement.
- Card/cheque are recorded against the existing bank control account. Clearing/reconciliation and bank feeds remain outside this collection scope.
- Card collections capture card network, last 4 digits and POS/approval code in the dialog and compose them into the receipt reference (`Card · <network> •••• <last4> · Auth <code>`), matching `/transactions/new`. No card is processed and no full card number is stored; the composed reference is capped at the existing 100-character limit.
- Local migration connection is already direct/session-affine; keep secrets out of commits and logs.

## Implemented user flow and API contract

1. In Customers, leave **Credit limit** blank for an uncapped customer, or enter a finite amount. Explicit zero disallows credit invoices while governance credit enforcement is enabled. Only users with `customers:credit_limit` may set a numeric limit or change/clear an existing limit. Existing legacy zeros migrate to NULL.
2. In New invoice, choose **Credit · Pay later** or **Cash · Payment due now**. Cash terms use today's Sri Lanka business date as due date. Neither creating nor sending an invoice records receipt of money.
3. Send the draft invoice, then open **Record payment** on that invoice. Enter the full or partial amount, actual payment date, Cash/Bank transfer/Card/Cheque, bank/receipt reference and optional notes. Collection history is also available for paid invoices.
4. The receipt is saved as a draft for journal writers, or submitted for approval for counter users. Locate it using its journal link; complete the existing approval/posting workflow. Only posting updates Paid / Outstanding. Pending receipts reserve the available balance; cancelling an unsubmitted draft releases it. Rejected journals remain reserved until corrected or cancelled.

`POST /api/v1/invoices/{id}/payments` now returns **202** with payment-request/journal IDs and state, rather than claiming immediate settlement. Existing omitted method/date default to Cash/current Sri Lanka date. Optional `request_id` is a UUID used for retry protection: the same ID and intent return the existing receipt; changed actor/invoice/date/amount/method/reference/notes conflict. The client preserves this ID for retries within the dialog and guards double submission.

`GET /api/v1/invoices/{id}/payments` accepts limit/offset/search/status and returns payments plus PageMeta. Invoice list rows add `invoice_type`, `pending_amount` and `available_to_collect`. History combines requests with legacy payment rows without duplicating applied requests. Paid/outstanding reflect stored posted-settlement amounts; the task does not rewrite historical legacy overstatements.

Customer `credit_limit` responses are nullable decimal strings. Creation with omitted/blank limit is uncapped. On PATCH an omitted field preserves the current limit; an empty string clears it; JSON null is treated as omitted for compatibility with the existing pointer input. Numeric zero remains distinct from blank. The migration's Down direction necessarily collapses NULL and zero back to the old zero convention.

## Verification and limits

- Backend tests cover real routed collections, effective permissions, missing configuration, bank/cash selection, partial and full posting, cancelled draft release, atomic audit failure, retry IDs, concurrent credit/collection reservations, changed caps at issuance, sending with required approval, migration preservation and tenant-scoped history.
- Frontend: 130 tests passed, including optional limits, monetary/date validation and typed collection payloads; type-check and production builds passed. Lint retains the existing 305 warnings and 42 informational diagnostics; new dialog/hook lint checks passed without diagnostics.
- Independent review found and resolved a missing invoice-issuance submission audit. Re-review of that correction and retry handling found no further blocking issues.
- Legacy invoice journals still use the existing invoice tax/float implementation; no posted transactions are rewritten. Control accounts continue to use the configured account codes Cash 1000, Bank 1010, Receivables 1200 or the customer's configured receivable account, and must be active asset accounts. Explicit account mapping and historical settlement repair remain separate remediation work.
- Card/cheque collection does not process a card or clear a cheque; existing reconciliation remains separate. A cash invoice that has not been paid remains outstanding; do not interpret cash terms as proof of payment.
- Changes use `feature/invoice-collections-credit-limits` and integrate through a PR to `develop` after required CI. The prior `AGENTS.md` policy edit is preserved separately.
- Full local stack rebuilt with migration 43; invoice page, customer page and API health requests return HTTP 200. The prior policy edit was restored to the worktree and its named stash retained as backup.
