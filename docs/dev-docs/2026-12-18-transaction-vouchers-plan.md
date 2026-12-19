# Transaction Vouchers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use
> `superpowers:subagent-driven-development` or `superpowers:executing-plans` to
> implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for
> tracking.

**Goal:** Add tenant-safe, backend-generated Receipt, Payment, Transfer, and
Journal Voucher PDFs with preview, download, and print actions across every
book and journal register.

**Architecture:** Load voucher details from canonical journal lines through a
tenant-scoped repository, classify them in the application layer, and render
them through a shared Go PDF service. Add protected company-logo storage to
workspace settings; expose a read-only PDF endpoint and reuse one frontend
preview/action component in the transaction and journal registers.

**Tech Stack:** Go 1.26, Chi, pgx, `shopspring/decimal`,
[`github.com/phpdave11/gofpdf`](https://github.com/phpdave11/gofpdf) (MIT),
Next.js, TypeScript, React Query, Vitest.

**Spec:** [2026-12-18-transaction-vouchers-design.md](./2026-12-18-transaction-vouchers-design.md)

## Global Constraints

- Cover Cash, Petty Cash, Bank, Sales, and Journal entries.
- Generate PDFs from persisted journal data; do not trust browser-supplied
  status, account, amount, document type, or tenant ID.
- Use exact decimals and display LKR amounts.
- Only `Posted` is official. Draft, pending approval, approved-but-not-posted,
  and cancelled documents must be visibly marked non-official; cancelled also
  says `CANCELLED`.
- Classify clear money movements as Receipt, Payment, or Transfer. Use Journal
  Voucher for non-cash or ambiguous entries.
- Include source-specific counterparty and payment details only when persisted;
  never infer missing facts from descriptions.
- Resolve tenant identity from authenticated middleware and use the standard
  tenant-scoped transaction/RLS helper for financial queries.
- Audit voucher reads with the existing uppercase `READ` action.
- Persist logo files through `internal/storage` using generated tenant-scoped
  keys and protected reads; do not write files from handlers.
- Do not change the existing invoice PDF endpoint or renderer.
- Place backend tests in `backend/tests/` and frontend tests in `web/tests/`.
- Do not commit or push without separate explicit authorization.

## Review Focus

- A caller requests another tenant's journal ID: return 404 without disclosing
  cross-tenant existence. Pin this in the voucher API/RLS test.
- A salesperson requests a non-Sales voucher or a cashier requests a book they
  cannot access: enforce the same effective book permissions as its register.
  Pin this in router tests, including read-only access for expired subscriptions.
- Draft, pending, approved, posted, and cancelled entries have different
  official/watermark behavior. Pin each state in PDF tests.
- Empty references, long descriptions, many lines, and non-ASCII text must not
  truncate or corrupt a voucher. Pin fallback references, pagination, and text
  rendering in renderer tests.
- A missing logo, actor, or optional source record must not break rendering or
  produce fabricated details. Pin these fallbacks in repository and PDF tests.
- A branch's logo must not override its company's configured logo. Pin
  hierarchy precedence in the voucher repository test.

---

## File Map

**Backend**

- Create `backend/internal/models/voucher.go` for voucher types, lines, and
  classification.
- Create `backend/internal/repository/voucher_repo.go` for tenant-scoped
  canonical journal/profile/source reads.
- Create `backend/internal/service/voucher_service.go` for PDF generation and
  audit logging; create `backend/internal/utils/voucher_pdf.go` for layout.
- Create `backend/internal/api/handler/voucher_handler.go` for PDF responses.
- Create `backend/internal/service/workspace_logo_service.go` and
  `backend/internal/api/handler/workspace_logo_handler.go`; extend
  `backend/internal/repository/workspace_settings_repo.go` for logo keys in
  `tenants.metadata`.
- Modify `backend/internal/api/router.go` and `backend/cmd/server/main.go` to
  mount and wire logo and voucher services.
- Add tests under `backend/tests/models/`, `repository/`, `service/`, `storage/`,
  `utils/`, and `api/`.
- Add `github.com/phpdave11/gofpdf` to `backend/go.mod` and `backend/go.sum`.
  Do not modify `backend/internal/utils/invoice_pdf.go`.

**Frontend**

- Add the PDF/blob API helpers in `web/lib/api/workspace.ts`; the shared
  `apiFetchBlob` in `web/lib/api/http.ts` already provides workspace auth and
  single-flight token refresh.
- Create `web/components/branch/transaction-voucher-actions.tsx` for preview,
  download, print, loading/error states, and object-URL cleanup.
- Modify `web/components/branch/transaction-records.tsx`,
  `web/app/(dashboard)/transactions/page.tsx`, and
  `web/app/(dashboard)/journals/page.tsx` to expose the shared actions.
- Modify `web/app/(dashboard)/settings/page.tsx` for logo upload/preview.
- Add frontend tests under `web/tests/`.

## Task 1: Add Protected Workspace Logo Storage

**Files:**
- Modify: `backend/internal/storage/receipt_store.go`
- Create: `backend/internal/service/workspace_logo_service.go`
- Modify: `backend/internal/repository/workspace_settings_repo.go`
- Create: `backend/internal/api/handler/workspace_logo_handler.go`
- Modify: `backend/internal/api/router.go`
- Modify: `backend/cmd/server/main.go`
- Modify: `web/lib/api/workspace.ts`
- Modify: `web/app/(dashboard)/settings/page.tsx`
- Test: `backend/tests/storage/receipt_store_test.go`
- Test: `backend/tests/service/workspace_logo_service_test.go`
- Test: `backend/tests/api/workspace_logo_test.go`
- Test: `web/tests/workspace-logo.test.ts`

**Interfaces:**
- `WorkspaceLogoService.SetLogo(ctx context.Context, tenantID uuid.UUID, mediaType string, data []byte) error`
- `WorkspaceLogoService.OpenLogo(ctx context.Context, tenantID uuid.UUID) (mediaType string, file io.ReadCloser, err error)`
- `ReceiptStore.Delete(ctx context.Context, filename string) error`
- Logo keys are generated by the server, stored in the authenticated tenant's
  metadata, and never accepted as a client-selected storage path.
- API: `PUT /api/v1/workspace/settings/logo` accepts multipart field `file`;
  `GET /api/v1/workspace/settings/logo` reads only the current tenant's logo.

- [ ] **Step 1: Write failing storage and service tests**

  Cover server-generated tenant-scoped keys, tenant A/B isolation, replacement,
  missing logo, cleanup when metadata persistence fails, and safe deletion of a
  stored object. In handler tests, reject unsupported file types and files over
  2 MiB; accept valid PNG and JPEG.

- [ ] **Step 2: Run the focused tests and verify they fail**

  Run: `cd backend; go test -count=1 ./tests/storage ./tests/service ./tests/api -run 'WorkspaceLogo|ReceiptStoreDelete'`
  Expected: FAIL because logo storage/service/API behavior does not exist yet.

- [ ] **Step 3: Implement protected logo persistence**

  Extend `ReceiptStore` with `Delete(ctx, filename) error` and implement it in
  `LocalReceiptStore` using the existing filename sanitizer. Store uploads in a
  dedicated logo directory under the configured receipt-storage root. Validate
  image content before storage, generate the filename server-side, persist only
  the object key in tenant metadata, and make reads resolve that key from the
  authenticated tenant. Add `workspace/settings/logo` routes with the same
  settings roles as the existing profile update; require an active subscription
  only for upload, not for read.

- [ ] **Step 4: Run the focused backend tests**

  Run: `cd backend; go test -count=1 ./tests/storage ./tests/service ./tests/api -run 'WorkspaceLogo|ReceiptStoreDelete'`
  Expected: PASS; cross-tenant key access is impossible and invalid uploads
  return a client error.

- [ ] **Step 5: Add the profile upload and preview controls**

  Add authenticated upload/read helpers in `workspace.ts`, then add a
  permission-gated PNG/JPEG upload/replacement control to the existing profile
  settings page. Use React Query mutations, show upload errors, and revoke any
  temporary preview URL on replacement/unmount.

- [ ] **Step 6: Run logo API and frontend tests**

  Run: `cd web; pnpm test -- workspace-logo.test.ts`
  Expected: PASS; upload uses `FormData` with workspace auth and logo reads use
  the protected settings endpoint.

## Task 2: Build Canonical Voucher Data and Classification

**Files:**
- Create: `backend/internal/models/voucher.go`
- Create: `backend/internal/repository/voucher_repo.go`
- Test: `backend/tests/models/voucher_test.go`
- Test: `backend/tests/repository/voucher_repo_test.go`

**Interfaces:**
- `VoucherType` values: `receipt`, `payment`, `transfer`, `journal_voucher`.
- `VoucherLine` carries account code/name/purpose, line description, and exact
  debit/credit values. `VoucherActor` carries the user's email and event time.
- `VoucherDocument` carries journal ID, reference, description, state, book
  type, entry date, company/legal name, branch details, ordered lines, exact
  debit/credit totals, creator/approver/poster, optional source data, and the
  private logo key.
- `ClassifyVoucher(lines []VoucherLine) VoucherType` returns the document type.
- `VoucherRepository.GetVoucher(ctx context.Context, tenantID, journalID uuid.UUID) (*models.VoucherDocument, error)`
  returns canonical data or the repository's not-found error.

- [ ] **Step 1: Write classification and repository tests**

  Cover cash/bank inflow, outflow, a two-account transfer, non-cash journal,
  ambiguous mixed movement falling back to Journal Voucher, account names and
  line order, exact totals, actor emails/timestamps, invoice-payment metadata,
  empty journal references, and a journal ID outside the tenant.

- [ ] **Step 2: Run the focused tests and verify they fail**

  Run: `cd backend; go test -count=1 ./tests/models ./tests/repository -run 'Voucher'`
  Expected: FAIL because voucher types and repository query do not exist.

- [ ] **Step 3: Implement the voucher model and classifier**

  Use `decimal.Decimal` for every line and total. Treat `cash`, `bank`, and
  `petty_cash` account purposes as money accounts. Classify as Transfer only
  when the money movement is an unambiguous movement between such accounts;
  classify a clear money-account debit as Receipt and a clear credit as Payment.
  If the lines do not prove one of these, return Journal Voucher.

- [ ] **Step 4: Implement `VoucherRepository.GetVoucher`**

  Read the journal and ordered lines with account/chart-account names and
  purposes under `db.WithTenantTx(ctx, tenantID, ...)`. Resolve company/branch
  metadata through the authorized tenant hierarchy, preferring the nearest
  firm/business logo and falling back to the branch logo; join user emails for
  stored actor IDs because the current users table has no display-name field.
  Read invoice-payment details only when linked source records exist. Return
  404 semantics for missing/out-of-tenant entries; do not trust wrapper amounts.

- [ ] **Step 5: Run the focused backend tests**

  Run: `cd backend; go test -count=1 ./tests/models ./tests/repository -run 'Voucher'`
  Expected: PASS, including the tenant-isolation case.

## Task 3: Render PDFs and Audit Voucher Reads

**Files:**
- Modify: `backend/go.mod`
- Modify: `backend/go.sum`
- Create: `backend/internal/utils/voucher_pdf.go`
- Create: `backend/internal/service/voucher_service.go`
- Test: `backend/tests/utils/voucher_pdf_test.go`
- Test: `backend/tests/service/voucher_service_test.go`

**Interfaces:**
- `BuildVoucherPDF(data models.VoucherDocument, logo []byte) ([]byte, error)`
- `VoucherService.GeneratePDF(ctx context.Context, tenantID, journalID, actorID uuid.UUID, actorEmail, actorRole string) ([]byte, string, error)`
- Reuse the existing `service.AuditLogger` interface and audit action `READ`.
- Record successful generation as event `JOURNAL.VOUCHER.PDF`, resource type
  `journal_voucher`, and resource ID equal to the journal UUID.

- [ ] **Step 1: Add failing PDF renderer and service tests**

  Test PDF signature, Receipt/Payment/Transfer/Journal Voucher labels, balanced
  debit/credit columns, logo rendering, multiple pages for long journals,
  reference fallback, official `Posted` output, and visible watermarks for
  draft, pending approval, approved, and cancelled states. Test that audit
  failure is surfaced rather than returning a success-shaped PDF.

- [ ] **Step 2: Run the focused tests and verify they fail**

  Run: `cd backend; go test -count=1 ./tests/utils ./tests/service -run 'Voucher'`
  Expected: FAIL because the voucher renderer and service do not exist.

- [ ] **Step 3: Add the selected PDF dependency and renderer**

  Add `github.com/phpdave11/gofpdf`; use its page-break and image support rather
  than modifying the custom invoice writer. Implement
  `BuildVoucherPDF(data, logo)` with company/branch identity, reference/date,
  status/type, ordered account lines, exact totals, available actor/source
  details, signature fields, and multi-page layout. Register a Unicode-capable
  font for stored text and test the supported characters. A missing configured
  logo leaves the logo area empty; a stored-but-unreadable logo is an explicit
  error.

- [ ] **Step 4: Implement the voucher service**

  Load data through `VoucherRepository`, open the logo key through the storage
  abstraction, render the PDF, derive a sanitized filename from the journal
  reference (or stable journal ID), then log the specified `READ` audit event
  with the journal ID and actor context. Return errors from data loading,
  storage, rendering, or audit logging.

- [ ] **Step 5: Run renderer and service tests, including invoice regression**

  Run: `cd backend; go test -count=1 ./tests/utils ./tests/service -run 'Voucher|BuildInvoicePDF'`
  Expected: PASS; the existing invoice PDF behavior remains unchanged.

## Task 4: Expose the Read-Only Voucher API

**Files:**
- Create: `backend/internal/api/handler/voucher_handler.go`
- Modify: `backend/internal/api/router.go`
- Modify: `backend/cmd/server/main.go`
- Test: `backend/tests/api/voucher_router_test.go`

**Interfaces:**
- `VoucherHandler.DownloadPDF(http.ResponseWriter, *http.Request)`
- Route: `GET /api/v1/journals/{id}/voucher.pdf`
- Response: `application/pdf`, inline disposition, private/no-store caching.

- [ ] **Step 1: Write failing handler/router tests**

  Cover unauthenticated and insufficient-permission requests, invalid UUID,
  same-tenant success, cross-tenant 404, per-book restrictions matching
  `ListTransactions`, expired-subscription read-only access, and correct PDF
  headers.

- [ ] **Step 2: Run the focused tests and verify they fail**

  Run: `cd backend; go test -count=1 ./tests/api -run 'Voucher'`
  Expected: FAIL because the route and handler do not exist.

- [ ] **Step 3: Implement the handler, route, and wiring**

  Parse the journal ID, obtain tenant/actor identity from
  `middleware.FromContext`, call `VoucherService.GeneratePDF`, and write explicit
  errors through the repository's normal handler error mapping. Mount the
  endpoint in the authenticated read-only workspace group, not behind
  `RequireActiveSubscription`. Apply the existing access rules:
  `reports:view`, `journal:write`, or `journal:approve` can read any voucher;
  Salesperson is limited to Sales; Cashier can read Cash with
  `cashbook:write`, Sales with `sales:write` or `cashbook:write`, Petty Cash
  with `pettycash:manage`, and Bank with `bank:reconcile` or `cashbook:write`.
  Resolve the book type before allowing a book-specific permission.

- [ ] **Step 4: Run API tests**

  Run: `cd backend; go test -count=1 ./tests/api -run 'Voucher'`
  Expected: PASS; no cross-tenant or cross-book voucher access is granted.

## Task 5: Add Preview, Download, and Print to Every Register

**Files:**
- Modify: `web/lib/api/workspace.ts`
- Modify: `web/hooks/use-workspace-queries.ts`
- Create: `web/components/branch/transaction-voucher-actions.tsx`
- Modify: `web/components/branch/transaction-records.tsx`
- Modify: `web/app/(dashboard)/transactions/page.tsx`
- Modify: `web/app/(dashboard)/journals/page.tsx`
- Test: `web/tests/transaction-vouchers.test.ts`

**Interfaces:**
- `getWorkspaceVoucher(accessToken: string, journalID: string): Promise<Blob>`
  uses `apiFetchBlob` with `authScope: "workspace"`.
- `useWorkspaceVoucherMutation(accessToken: string | null)` retrieves a PDF
  only when a user requests Preview.
- `TransactionRecords` gets an independent `voucherAction` prop so read-only
  users still see voucher actions even when the existing submit action is
  unavailable.

- [ ] **Step 1: Write failing API/helper and UI behavior tests**

  Assert the voucher endpoint path, workspace auth scope, PDF blob handling,
  sanitized filename behavior, and that voucher actions are independent of
  journal-submit permissions. Cover loading/error and preview close cleanup.

- [ ] **Step 2: Run the focused frontend tests and verify they fail**

  Run: `cd web; pnpm test -- transaction-vouchers.test.ts`
  Expected: FAIL because the voucher API/action component does not exist.

- [ ] **Step 3: Implement the shared voucher action and preview**

  Add a Preview action for each eligible row. The preview viewer provides
  Download PDF and Print controls. Use the existing authenticated blob helper;
  do not use raw `fetch`. Use an accessible dialog, create/revoke object URLs
  with component lifecycle, print the loaded PDF, and surface request failures
  with a retry action.

- [ ] **Step 4: Wire all transaction books and journals**

  Pass the same voucher action through the shared transaction register for
  Cash, Petty Cash, Bank, and Sales; add it to the Journal table's existing
  action cell. Keep existing submit/approve/post/cancel actions intact and do
  not change the invoice PDF page or endpoint.

- [ ] **Step 5: Run focused frontend tests and type-check**

  Run: `cd web; pnpm test -- transaction-vouchers.test.ts; pnpm type-check`
  Expected: PASS; every register retains its existing actions and shows the
  voucher controls to users who can read those rows.

## Task 6: End-to-End Validation and Documentation

**Files:**
- Modify: `docs/dev-docs/2026-12-18-transaction-vouchers-design.md`

- [ ] **Step 1: Update the design document with implemented API and storage details**

  Mark its status as implemented and record the final route, selected Go PDF
  library, logo storage behavior, and any documented source-data limitations.
  Keep all original specification documents unchanged.

- [ ] **Step 2: Run backend tests and vet**

  Run from `backend`: `go test -count=1 ./tests/...` and `go vet ./...`.
  Expected: PASS.

- [ ] **Step 3: Run frontend tests, type-check, and production build**

  Run from `web`: `pnpm test`, `pnpm type-check`, and `pnpm build`.
  Expected: PASS.

- [ ] **Step 4: Rebuild and verify the full local stack**

  Run from the repository root:
  `docker compose --profile full up -d --build`
  then `docker compose --profile full ps`.
  Expected: the application and dependent services are healthy, and the
  transaction and journal routes serve the updated frontend.

## Execution ledger ? 2026-12-19

Continued the existing task branch and preserved unfinished voucher/logo work.
Fresh origin/develop is an ancestor of HEAD; latest develop CI passed.

Ruling: reuse the existing branch because this is continuation of its unfinished
feature. No commit, push or merge is authorized. Ruling: expand invoice UI and
folder support under the user's explicit follow-up; retain invoice PDF rendering.

Completed backend API wiring, canonical-book permissions, shared register actions,
invoice print/preview, session-only Bookkeeper folder selection, safe filenames,
folder collision handling, lifecycle cleanup, bounded complete-image validation,
and focused regression tests. Reviewer findings were addressed in one fix pass.

The initial PDF tests confused PDF string escapes and identity UTF-16 mappings
with plain text; assertions now recognize the actual PDF representation. Added
real PostgreSQL repository validation in a disposable local database with all
migrations applied. Complex-script typography and native browser print dialogs
remain manual acceptance items because the browser access host is unavailable.

Final verification:
- `go test -count=1 ./tests/...` and `go vet ./...`: passed.
- PostgreSQL voucher repository tests: 4 passed, including bookkeeper_app runtime
  role with no RLS bypass; cross-tenant reads return not found.
- Frontend suite: 34 files / 210 tests passed; final focused PDF/logo tests: 9 passed.
- `pnpm type-check`, production build, and final Docker production builds: passed.
- Full stack rebuilt; backend and Redis healthy, web running. HTTP smoke checks
  returned 200 for health, transactions, journals, invoices and settings; unauthenticated
  voucher request returned 401. Persistent backend upload mount verified.
- Disposable PostgreSQL test container removed. Browser access host unavailable;
  actual print dialogs, directory permissions and script shaping remain manual checks.
- `git diff --check`: passed. No commit, push, merge or ruleset change performed.

### Follow-up: folder creation and file naming

The prior default silently used browser downloads unless Settings had first been
configured. Corrected the first Download click to select/create Bookkeeper before
fetching a PDF, retain the chosen handle in IndexedDB, and recheck permissions.
Existing Bookkeeper folders are reused. Updated all row callers to supply record
date, current workspace name and book for readable filenames. Duplicate files use
numbered copies. Browser fallback explicitly reports that it did not create a folder.
Nine focused tests cover naming, first-download folder creation, nesting, duplicate
copies, cancellation, permission failure, blocked browser storage, embedded browser
detection and restoring/re-authorizing a saved handle.

User confirmed the failing client is VS Code's embedded browser. The app now
marks embedded frames as unsupported for directory selection and explains how to
open the app in a full Chrome/Edge tab. Nine focused tests, final type checking,
Docker production build and service checks passed. Actual directory permission
and native picker behavior still require a full browser tab for manual acceptance.

### Follow-up: signature alignment

Prepared/Approved/Posted blocks now use a shared row origin and timestamp
baseline. The whole row is reserved before rendering so wrapped actor addresses
cannot stagger columns or split the row at a page boundary. A PDF coordinate
regression test failed on the original staircase layout and passes for regular
and long email addresses. Voucher/service/API tests, vet and frontend type checks
passed. PDF preview footer controls also align vertically.
