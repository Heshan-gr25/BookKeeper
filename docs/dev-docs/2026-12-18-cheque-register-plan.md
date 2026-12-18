# Incoming Cheque Register Implementation Plan

> Execute with the writing-plans and executing-plans skills, task by task. This extends the same uncommitted bank integration task; preserve all existing changes and the independent AGENTS.md edit. No commit, push or merge is requested.

**Goal:** Track incoming customer cheques while retaining invoice receivables until a clearance journal posts.

**Architecture:** A tenant-scoped cheque register and immutable action events link one cheque to one issued invoice. Receipt and deposit are operational events with no journal. Clearance produces Dr selected Bank / Cr the customer's AR and uses existing journal governance. Only posting settles the invoice. A later dishonour creates a linked reversal. Existing legacy posted cheque receipts are left unchanged and identifiable in payment history.

**Tech stack:** Go/Chi/pgx/decimal/Goose; Next.js App Router/TypeScript/TanStack Query/react-hook-form/Zod/shared primitives/DataTable.

**Spec:** Owner approved retaining Accounts Receivable until cheque clearance in this conversation. References: bank integration plan/results and existing invoice collections plan in docs/dev-docs/.

## Contract

- Incoming customer cheques only; outgoing cheque payment behavior remains unchanged.
- A new sale must first create/issue an invoice (Dr AR / Cr Sales). Cheque receipt never recognizes revenue a second time.
- Statuses: received, deposited, clearing (journal awaiting posting), cleared, reversal_pending, dishonoured, cancelled.
- Receipt/deposit do not increase bank/cash and do not reduce paid_amount. Pending cheques reserve invoice availability but remain in AR aging and credit exposure.
- Cheque date may be future. Deposit cannot precede cheque/receipt date; clearance cannot precede deposit; operational dates cannot be future. Event dates are ordered and bank actions enforce period locks when creating journals.
- Receive permission follows existing invoice collection access. Deposit/clear/dishonour require bank:reconcile or journal:write; cancel is allowed only before deposit to collection staff. Read is tenant scoped and follows existing finance read/collection permissions.
- Every write carries an idempotency UUID and actor-bound payload. Invoice locks serialize cheque reservations against all other pending receipts. No amount/invoice/bank mutation after receipt/deposit except explicit lifecycle operations.
- A clearance journal follows existing approval/posting controls. Cancelling it returns the cheque to deposited and releases its receipt reservation back to the cheque reservation atomically. A journal pending approval must be resolved by authorized journal users before cheque dishonour; do not bypass cancellation permissions.
- Cleared-cheque dishonour produces a full linked reversal (Dr original AR / Cr original Bank), keeping original journal immutable. It restores receivables when posted, never earlier. Fees are separate expense entries; no implicit customer fee or tax posting.
- Existing cheque-method collection APIs reject new direct receipts with actionable guidance to the register. Other payment methods still work. Existing historical records and journals are not rewritten.
- Invoice cancellation is blocked while an active cheque or pending receipt exists. Statement balances remain outstanding until settlement; show pending cheque amounts separately, without double counting availability.
- One cheque covers one invoice in this version; multiple cheques/partial amounts are supported. Cross-invoice allocations and endorsements require a separate design.

## Task 1: Persist the lifecycle and prove reservations

**Files:** migration 053, models/cheque.go, repository/cheque_repo.go, tests/repository/cheque_workflow_test.go.

- [ ] Add tenant-qualified invoice/account/payment/journal links, strict RLS, immutable action events, unique cheque identity per customer/bank/number, and request replay payloads.
- [ ] Implement CreateCheque, ListCheques (ParsePageParams/PageMeta, invoice/customer filters and aggregate pending total), and action state machine with exact date/amount validation.
- [ ] Test receipt/no journal, partial reservation, concurrent overcollection, duplicate retry, tenant isolation and post-dated deposit rejection.

## Task 2: Clearance and dishonour accounting

**Files:** repository/cheque_accounting.go, repository/invoice_repo.go, invoice availability/void queries, tests/repository/cheque_workflow_test.go.

- [ ] Create clearance receipt requests against the selected active bank asset and customer AR; use existing audit, date, governance and posting paths.
- [ ] Update cheque state atomically on receipt journal post/cancel and reversal post/cancel. Settlement occurs only with posted GL changes.
- [ ] Test clear-on-post, approval/cancel/retry, pre-clear dishonour, post-clear linked reversal, generic receipt reversal synchronization, closed period, no duplicate sales, and legacy history preservation.

## Task 3: API and permission boundary

**Files:** service/cheque_service.go, api/handler/cheque_handler.go, router.go, tests/service/cheque_service_test.go.

- [ ] Add GET/POST /cheques and POST /cheques/{id}/{action}, with context tenant/actor and subscription write middleware. Read/list supports pagination/search/status plus invoice_id/customer_id.
- [ ] Validate strict dates/decimal, required fields/reasons/idempotency keys, permissions and action allowlist before repository calls. Deny new direct cheque receipts at both service and repository boundaries.
- [ ] Test permissions with effective auth context, invalid payloads and forbidden actions; preserve original cash-flow report permissions.

## Task 4: Register, invoice entry and financial display

**Files:** app/(dashboard)/cheques/page.tsx, components/branch/cheque-register.tsx, hooks/use-cheque-queries.ts, lib/api/cheques.ts, lib/validation/schemas.ts, invoice collection dialog, statements/invoice lists and navigation configuration.

- [ ] A compact shared-shell register shows customer, invoice, cheque number, bank, dates, amount, status and permitted actions. Invoice payment dialog links to a preselected cheque form rather than posting cheque cash.
- [ ] Receive form uses react-hook-form/Zod. Action dialog requires date, target bank for deposit, reason for cancel/dishonour; selected account uses stable bank purpose.
- [ ] Keep pending journal actions honest: link to journal and display waiting-for-posting/approval states. Disable actions while processing/read-only; show recoverable errors and invalidate tenant-scoped financial queries on success.
- [ ] Show pending cheque amounts in invoices, statements/CSV and dashboard context without treating them as cash, paid income or additional receivables.
- [ ] Test schemas, action/permission options and form payload behavior; use shared UI/motion and no duplicate large balance cards.

## Task 5: Review and verify

- [ ] Fresh and upgrade migration tests with isolated owner/runtime roles; no financial writes to business records during tests.
- [ ] Backend full tests/vet; frontend tests/type-check/lint and production build.
- [ ] Fresh whole-diff review, fix concrete issues, rebuild local Docker stack and check health/routes.
- [ ] Update execution notes and delivery limitations. Leave all changes local for review, PR #55 unchanged/unmerged.
