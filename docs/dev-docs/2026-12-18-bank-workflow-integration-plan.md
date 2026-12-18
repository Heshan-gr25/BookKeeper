# Heshan's Bank Workflow Integration Plan

> For agentic workers: use the executing-plans skill to implement task by task. Checkboxes track verified deliverables. Do not interpret this planning document as authorization to merge.

**Goal:** Preserve the useful work from PR #55 while making its banking flows compatible with current accounting, tenant boundaries and UI conventions.

**Architecture:** Start from current `origin/develop`, port reviewed changes from Heshan's PR, and retain #56's journal and subsidiary-ledger controls. Separate transaction intent, payment instrument, direction and originating book. Book displays derive from posted account movements, not the book in which an entry was created.

**Tech stack:** Go/Chi/pgx/PostgreSQL/Goose/decimal; Next.js/TypeScript/TanStack Query/react-hook-form/Zod/Tailwind.

**Spec:** PR #55 (`bdb6a2f885291f101a354c15b2250187959801c6`), current `develop` (`1496f41ce961f104698288e6ea719d3027ba4390`), `financial-consistency-repairs.md`, and `2026-12-17-invoice-collections-plan.md` in this directory. Re-fetch before execution; these hashes are planning evidence, not permanent branch assumptions.

## Global constraints

- Preserve Heshan's attribution and PR link in the replacement PR. Leave #55 untouched during implementation; closing it as superseded is a separate authorized step after integration.
- Planning only: no implementation, financial writes, reset, commit, push or merge is authorized by this document.
- Preserve the independent local AGENTS.md edit. Do not stash/pop a prior unrelated stash or overwrite teammate changes.
- Tests belong in backend/tests/ and web/tests/. Development documentation stays in docs/dev-docs/.
- Only posted journals affect balances. Posted history is immutable; corrections use linked reversals.
- Use decimal strings and decimal arithmetic, tenant-qualified links, tenant-context transactions and uppercase audit actions.
- Keep cash-flow reports protected by reports:view. New balance access and new cheque accounting require explicit product decisions before implementation.
- No new inventory, tax engine, card gateway, automatic bank feed or clearing integration.

## Decisions and scope gates

**Phase A is compatibility and workflow repair:** bank provisioning, stable account identification, direction handling, bank dashboard display, useful UI/error improvements, unique references and regressions. It does not introduce an uncleared-cheque accounting policy implicitly.

**Phase B is a separate cheque-register feature, pending owner choice.** Existing invoice collections debit Bank for cashless methods, including cheques, and credit AR only when posted. A full uncleared/deposited/cleared/bounced lifecycle would change this contract. Do not silently retrofit historic cheque descriptions or move existing bank balances into a clearing account.

Before Phase B, agree on: whether an invoice settles on cheque receipt or clearance; whether uncleared cheques consume credit exposure; treatment of endorsed/outgoing cheques; bounced-cheque fees; and migration/cutover date. Recommended starting scope is incoming customer cheques with settlement on clearance, leaving outgoing cheques on the explicitly labelled existing workflow until separately designed. These are proposals, not approved rules.

For Phase A's dashboard, propose allowing the same operational users who can record Bank Book entries to view that branch's aggregate bank balance through a narrow endpoint. This is still an access expansion relative to reports:view and needs approval. If not approved, show the bank card only to users already allowed to read the report; do not broaden report permissions.

## Preservation and correction map

| Heshan's contribution | Integration treatment |
| --- | --- |
| Cash/card/transfer selector and instrument details | Retain; separate intent/direction from method and stop effects from resetting user choices |
| Incoming cheque routing to Sales | Replace; do not create an anonymous AR sale to represent receiving a cheque |
| Automatic missing bank-account provisioning | Retain using book_purpose, explicit asset type, concurrency protection and a new migration version |
| Bank-side account safeguards and setup guidance | Retain using stored purpose rather than account name; validate on the server too |
| Cashier bank balance | Retain subject to agreed narrow balance permission; preserve visible cash-day status elsewhere |
| Specific duplicate/locked-period/input errors and structured logging | Retain safe domain messages; keep database internals and secrets out of responses/logs |
| Shared dropdown placeholder improvement | Retain only after checking workspace and admin selects, including selected values absent from loaded options |
| Routing/default/provisioning tests | Port and strengthen; helper-only tests are insufficient for direction, permissions and posting behavior |

## Accounting acceptance matrix

| Intent | Posting on completion | Required linkage |
| --- | --- | --- |
| New immediate cash sale | Dr Cash / Cr Sales | Sale/transaction identity; customer optional |
| New immediate transfer/card sale | Dr chosen Bank / Cr Sales | Unique transaction identity; instrument reference separate |
| Collect an existing invoice by cash | Dr Cash / Cr AR | Existing invoice and customer; reserve/settle through receipt lifecycle |
| Collect an existing invoice by transfer/card | Dr chosen Bank / Cr AR | Existing invoice and customer; never Cr Sales again |
| Cash to petty cash | Dr Petty Cash / Cr Cash | One journal; movement in both affected books |
| Cash to bank | Dr Bank / Cr Cash | One journal; movement in both affected books |
| Bank to bank | Dr destination Bank / Cr source Bank | Distinct accounts; consolidated bank net zero |
| Expense paid by cash/bank | Dr Expense / Cr chosen Cash or Bank | Preserve outgoing direction, approvals and date locks |
| Existing supplier payable payment | Dr AP / Cr Cash or Bank | Bill payment request; no second expense |
| Incoming cheque | Phase B contract; Phase A uses only existing explicit invoice-payment path | Never silently create a new AR sale or duplicate invoice revenue |

## Review focus

1. Selecting a method on an outgoing entry must never turn it into income.
2. A renamed bank account must retain its membership and must not trigger duplicate provisioning.
3. Retry, approval, rejection and reversal must update documents and GL together, exactly once.
4. Cashier balance access must not expose full reports or another tenant's balances.
5. Existing installations and fresh databases must both migrate without reused versions or guessed historic payments.

## Phase A tasks

### Task 1: Establish the integration baseline and migrations

**Files:** new `backend/internal/database/migrations/<next>_provision_bank_accounts.sql`; tests `backend/tests/repository/bank_asset_provisioning_test.go`.

**Interface:** SQL `provision_default_bank_account(p_tenant_id uuid) RETURNS void`; internal trigger entrypoints are not public application APIs.

- [ ] Fetch latest develop and #55; check CI/protection, unfinished Git operations and local changes. Create `fix/integrate-bank-workflows` from fresh origin/develop, verifying ancestry.
- [ ] Record the three known conflicts (auth_handler.go, transaction form, transaction-defaults.ts). Resolve by porting intent into latest code, retaining #56; do not replace whole files with PR versions.
- [ ] First write provisioning tests: existing renamed purpose=bank account, missing bank asset, inactive account, non-asset name containing bank, later-added/activated Bank Book, concurrent calls and tenant isolation.
- [ ] Use the next free migration number after the latest fetched migration, currently 050. Consolidate PR's two unpublished migrations for the shared target; verify whether any teammate environment already applied the original 046/047 before prescribing its upgrade. Do not change goose version rows automatically.
- [ ] Provision only for an active Bank Book; require active asset and book_purpose=bank. Serialize per tenant, select an available tenant-local code and create a neutral `Bank account` with zero opening balance. Do not invent an actual bank relationship or select inactive accounts silently.
- [ ] Audit SECURITY DEFINER use, fixed search path, PUBLIC execute revocation and RLS behavior. Preserve definitions referenced by immutable history on rollback.
- [ ] Run migration/provisioning tests on fresh and upgrade fixtures with separate owner/runtime roles. Verify each numeric migration version is unique. Commit only after authorization.

### Task 2: Make transaction intent and payment routing deterministic

**Files:** `web/features/workspace/branch-books.ts`, new `web/features/workspace/payment-routing.ts`, `web/features/workspace/transaction-defaults.ts`, `web/app/(dashboard)/transactions/new/page.tsx`, `web/lib/validation/schemas.ts`; tests `web/tests/payment-routing.test.ts` and `web/tests/transaction-defaults.test.ts`.

**Interface:** `resolvePaymentRoute({intent, direction, method}): {book, monetarySide}` with typed intent `sale | expense | transfer | invoice_receipt | bill_payment`; direction `in | out`; method `cash | transfer | card | cheque`. Unsupported intent/method combinations return a validation result rather than changing intent.

- [ ] Write failure cases for outgoing generic form without mode query, receipt/payment shortcuts, switching method repeatedly, direction changes, renamed accounts, absent bank account and permissions removing a choice.
- [ ] Retain instrument UI. Derive book and account side from a single state model; initialize from URL once. Remove effects that reset direction/accounts on query refresh. Apply defaults on deliberate intent/method/direction changes, preserving compatible user selections.
- [ ] Select monetary accounts by book_purpose and asset type. Transfers require distinct source/destination; show chosen bank clearly when multiple bank accounts exist.
- [ ] Separate new sale from collecting an invoice. Link invoice collection to the existing receipt endpoint; never record another Sales credit. In Phase A, do not expose the new anonymous cheque-sale shortcut.
- [ ] Add component-level tests proving rendered choice and submitted payload, not just a routing lookup table. Run focused tests/type-check and preserve current draft options. Commit only after authorization.

### Task 3: Enforce server boundaries and retry-safe references

**Files:** new `backend/internal/repository/bank_account_controls.go`, transaction models/service/repository, API workspace types/client, handler error mapping; tests `backend/tests/repository/bank_transaction_controls_test.go`, `backend/tests/service/bank_transaction_controls_test.go`.

**Interface:** reusable tenant-scoped bank-account validation in the repository transaction; optional backward-compatible request_id UUID on transaction creation with a tenant-scoped unique key and payload-conflict check. Use a separate next-number migration for request identity if existing schema cannot support it.

- [ ] Write server tests rejecting a Bank Book entry without a valid bank asset, inactive/foreign accounts and invalid precision; allow renamed bank accounts and legitimate bank-to-bank transfers.
- [ ] Reuse existing shared posting/date/approval controls; do not use reference text to identify monetary accounts or bypass immutable journal transitions.
- [ ] Generate unique internal references server-side when absent. Store card authorization/last-four, bank transfer reference and cheque number as instrument metadata, never as the sole unique journal identity. Preserve explicitly supplied references and return a safe conflict on duplicates.
- [ ] Pin one request ID per form submission attempt; retries reuse it. Same key/payload returns original result; changed payload conflicts. Test simultaneous retries and cross-tenant independence.
- [ ] Port useful typed period/day/input errors and logs; retain #56 financial errors. Run tests/vet. Commit only after authorization.

### Task 4: Bank balance visibility, caching and UI preservation

**Files:** new `backend/internal/api/handler/book_balance.go`, `backend/internal/models/book_balance.go`, `backend/internal/service/book_balance_service.go`, `backend/internal/repository/book_balance_repo.go`; router; `web/hooks/use-workspace-queries.ts`, `web/lib/api/{workspace,types}.ts`, `web/components/app-dashboard.tsx`, `web/components/ui/custom-select.tsx`; tests `backend/tests/api/book_balance_test.go`, `web/tests/bank-balance.test.tsx`.

**Proposed interface, gated by access decision:** `GET /api/v1/books/bank/balance?as_of=YYYY-MM-DD` returns `{book_type, as_of, balance}`. Tenant comes exclusively from auth context. It exposes no other-book totals or transaction details. Balance is opening plus posted bank legs from every originating book, summed once with decimal arithmetic.

- [ ] Write allowed/forbidden permission tests and tenant-isolation tests before adding the endpoint. Preserve reports:view on the existing cash-flow route.
- [ ] Test historic cutoff, transfers, standalone journals, pending entries, reversals, renamed/multiple bank accounts and consolidated bank-to-bank net zero.
- [ ] Add a tenant/date-scoped Query hook and bank card using safe loading/error states. Keep cash closing status visible with a compact existing status/action instead of losing it when swapping cards.
- [ ] Invalidate affected book, overview, invoice/bill and report queries after posting/approval/reversal; test navigation back to dashboard without reload.
- [ ] Review dropdown fallback across workspace/admin: never hide a valid selected value merely because its option is paginated out; present unresolved values honestly and fetch their labels when needed.
- [ ] Use shared primitives, motion tokens and CustomSelect. Verify compact layouts and narrow screens. Run focused tests/type-check. Commit only after authorization.

### Task 5: Integrated verification and review

**Files:** extend `backend/tests/repository/financial_repairs_test.go`, frontend integration tests under `web/tests/`, and this directory's active repair documentation.

- [ ] On an isolated fixture, exercise every accounting-matrix row; compare source register, affected books, dashboard, journals, trial balance, balance sheet and cash flow for matching dates/statuses. Internal transfers have no income/expense and zero consolidated cash movement.
- [ ] Include partial receipt/payment, pending approvals, cancellation, linked reversal, duplicate retry, historical cutoff and closed-day/period cases. Test income is recorded once when an existing invoice is collected.
- [ ] Run backend `go test -count=1 ./tests/...` and `go vet ./...`; frontend `pnpm test`, `pnpm type-check`, `pnpm lint`, `pnpm build`. Run required tests with restricted runtime role, not only database owner.
- [ ] Rebuild `docker compose --profile full up -d --build`; inspect `docker compose --profile full ps` and verify live UI. If Windows still reserves port 3000, explicitly use an available port with matching allowed origin and report it.
- [ ] Fetch develop again; merge newer integration changes into the task branch, resolve deliberately and rerun affected checks. Review the complete replacement diff and migration upgrade path.
- [ ] On explicit authorization, commit/push the task branch and open a replacement PR targeting develop, link #55 and credit Heshan's commits/contributions. Wait for Backend CI and Frontend CI. Obtain explicit merge authorization; never bypass protection or push develop directly.
- [ ] After authorized merge, sync develop and verify integrated application. Close #55 as superseded only when authorized. No new database reset is part of this work.

## Phase B: cheque-register design, pending decision

Produce a separate implementation plan after the accounting choices above are agreed. Proposed modular files: `backend/internal/models/cheque.go`, `backend/internal/{service,repository}/cheque_*.go`, `backend/internal/api/handler/cheque_handler.go`, tenant-scoped cheque tables/event links in fresh migrations, `web/app/(dashboard)/cheques/page.tsx`, `web/hooks/use-cheque-queries.ts`, and `web/tests/cheque-*.test.tsx` / `backend/tests/.../cheque_*_test.go`.

The design must specify receipt/deposit/clear/bounce/cancel transitions, journal IDs per financial event, invoice reservation and settlement timing, credit exposure, permissions, idempotency, closed periods and event dates. Preserve original journals and link corrections. Do not infer cheque states from descriptions, rewrite historic receipts, recognize sales twice, or include uncleared cheques as available bank cash. Card settlement/gateway processing and outgoing cheque lifecycle are separate explicit scope choices.

## Completion standard

Heshan's approved improvements are traceable in the replacement PR, all five review findings have concrete regression coverage, current develop behavior remains intact, and financial displays agree with posted accounts. Phase A completion must not be described as delivery of an unimplemented cheque lifecycle.
