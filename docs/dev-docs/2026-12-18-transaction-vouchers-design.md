# Transaction Vouchers — Design

**Date:** 2026-12-18
**Status:** Implemented locally; browser visual acceptance pending
**Scope:** Backend-generated vouchers for Cash, Petty Cash, Bank, Sales, and Journal
entries. Existing invoice PDF behavior is explicitly out of scope.

## Intent

Give staff a consistent, printable record for each transaction that reflects the
persisted accounting entry and can be previewed, downloaded, or printed. The
document is for day-to-day supporting evidence and audit trails, not a substitute
for an invoice or a change to accounting workflows.

## What exists today

- The Cash/Sales/Petty Cash/Bank registers share
  [`transaction-records.tsx`](<../../web/components/branch/transaction-records.tsx>)
  and show a `journal_entry_id`; they have no voucher actions. The Journal
  register also uses journal IDs.
- The transaction register is derived from journal entries. Journal lines are
  the accounting source of truth; transaction wrappers do not establish ledger
  effects. The current journal detail response does not provide account names.
- Journal records retain state, reference, description, line items, actor IDs,
  and approval/posting timestamps. Source-specific records may retain payment
  methods, counterparties, or payment references, but generic transactions do
  not consistently capture those details.
- Workspace settings store tenant identity and profile metadata, but there is
  no company-logo field or upload/read flow. Company and branch names/profile
  details must be resolved from the correct tenant hierarchy.
- The invoice PDF is a separate custom, single-page renderer. It must remain
  unchanged; the new voucher renderer must not share or alter its behavior.

## Goals

- Offer **Preview**, **Download PDF**, and **Print** for entries across all
  four book registers and the Journal register.
- Generate PDFs on the backend from canonical, tenant-scoped journal data,
  including account names and ordered debit/credit lines.
- Include company name and logo, branch details, reference, date, description,
  amounts in LKR, totals, status, and creator/approver/poster attribution where
  available.
- Show payer/payee, payment method, and source reference only when persisted
  source records provide them. Missing facts must not be inferred from free-text
  descriptions.
- Use a truthful document type: **Receipt**, **Payment**, **Transfer**, or
  **Journal Voucher**. Non-cash Sales and Journal entries use Journal Voucher.
- Mark only `Posted` entries as official. All other states are visibly
  non-official; approved-but-not-posted entries say **NOT POSTED**, and
  cancelled entries also say **CANCELLED**.
- Keep tenant isolation, read permissions, and audit events consistent with the
  existing workspace.

## Non-goals and constraints

- No change to invoice PDFs, invoice generation, posting, approvals, or journal
  immutability.
- No invented payer/payee or payment-method data and no new capture fields for
  those details in this feature.
- No client-side reconstruction of accounting totals and no new voucher
  numbering sequence. Use the journal reference; if it is absent, use a stable
  journal identifier rather than inventing a reference.
- Use exact decimal amounts, never floating-point arithmetic.
- Do not accept a client-supplied tenant ID. Resolve the entry using the
  authenticated tenant context and the repository's tenant transaction/RLS
  boundary.
- Add company-logo management only as needed for this voucher requirement.
  Store and serve it through the storage abstraction with tenant-safe object
  keys and authorized reads; do not write uploads directly from HTTP handlers.

## Approaches

1. **Shared voucher service with a custom Go PDF writer** — avoids a new
   dependency, but requires hand-built layout and pagination and risks repeating
   the truncation limitations of the existing invoice renderer.
2. **Shared voucher service with a maintained Go PDF library** *(selected)* —
   one canonical data builder and one consistent renderer for every book, with
   reliable page layout and pagination. Adds a dependency, which must be checked
   for maintenance, licensing, font support, and compatibility before adoption.
3. **Backend HTML rendered by a headless browser** — offers high visual control,
   but adds a browser runtime and deployment/resource complexity to the backend
   container.

The shared service and Go PDF library were selected. The non-cash document type
was resolved as a fourth Journal Voucher so non-cash entries are not mislabeled
as receipts or payments. The implementation plan selects
[`github.com/phpdave11/gofpdf`](https://github.com/phpdave11/gofpdf), an MIT
licensed Go PDF library with image and page-layout support.

## Design

### Voucher data and classification

Build a voucher from the requested journal entry ID, not from amounts or
descriptions supplied by the browser. The backend loads the journal, ordered
lines, account codes/names and book purposes, state and timestamps, actor
identities, company/branch profile, and any linked source details that are
actually persisted.

Classify from canonical account purposes and debit/credit directions:

- **Receipt:** a clear cash/bank inflow.
- **Payment:** a clear cash/bank outflow.
- **Transfer:** a clear movement between cash/bank accounts.
- **Journal Voucher:** no cash/bank movement, including credit Sales and
  adjustments, or an entry whose movement cannot be classified safely.

Do not classify from the book label or description alone. Ambiguous entries
fall back to Journal Voucher rather than claiming a receipt, payment, or
transfer.

Resolve the legal/company identity and logo from the nearest firm/business
profile and branch identity/details from the branch profile. Store a logo on
the current workspace profile; when the company profile has no logo, use the
branch profile's logo if present. Keep the stored object key private and serve
the asset through an authorized tenant-aware path. The current receipt-storage
interface is subscription-oriented, so verify whether it can be safely
extended or needs a tenant-scoped storage operation; do not expose its
subscription receipt URL for company logos. If neither profile has a logo,
leave the logo area blank; never substitute the platform logo.

### Backend API, security, and audit

Add a read-only voucher PDF endpoint keyed by journal entry ID:
`GET /api/v1/journals/{id}/voucher.pdf`. Keep HTTP handling thin and delegate
to the application/repository layers.

The endpoint must:

- Apply the same effective read permissions as the source book/journal
  register; it must not require write permission merely to read a voucher.
- Resolve tenant identity from authenticated middleware and run data queries
  with the standard tenant-scoped transaction/RLS helper.
- Return 404 for an entry outside the caller's tenant and avoid revealing
  whether another tenant's ID exists.
- Generate a PDF from the persisted journal on each authorized request; do not
  trust a caller-provided type, status, amount, account, or tenant.
- Audit voucher reads using the existing uppercase `READ` action and a
  voucher-specific resource/event type. Do not introduce a `DOWNLOAD` action
  that conflicts with the repository's allowed audit actions.
- Return explicit errors for missing records, invalid PDF data, and renderer
  failures; do not return a success-shaped empty PDF.

Only `Posted` is official and has no status watermark. Draft, pending approval,
and approved-but-not-posted documents are marked **NOT POSTED — NOT AN OFFICIAL
FINANCIAL RECORD**. Cancelled documents also carry **CANCELLED**. State and
classification come from the database, not the browser.

### Frontend

Add the same voucher affordance to the shared transaction rows and Journal
rows. Preview opens the generated PDF in an accessible viewer/modal with
**Download PDF** and **Print** controls. Download filenames use a sanitized
voucher reference. Revoke temporary object URLs when the preview closes or
unmounts. Show loading and retryable error states; never silently hide a failed
voucher request.

The existing invoice PDF action and endpoint remain untouched. Invoice or bill
payment journals may have vouchers like other journal entries, but this feature
does not change their source-document PDFs.

### Validation

Add focused backend tests for voucher classification, exact balanced totals,
account-name/line ordering, actor and source metadata, missing optional data,
multi-page output, every watermark state, audit behavior, and tenant/RBAC
boundaries. Add frontend tests for the row actions, preview/download/print
flow, error states, and object-URL cleanup. Verify invoice PDF behavior is
unchanged.

## Implementation calls

- Confirm how company-level and branch-level tenant metadata are related in the
  current hierarchy, and choose the narrowest authorized logo storage/read
  implementation.
- Confirm the effective per-book read permissions, including users who can
  access Petty Cash or Bank registers without `reports:view`.
- Determine which persisted source tables can provide payer/payee and payment
  details; omit unavailable fields rather than adding new financial inputs.

## Implementation update - 2026-12-19

- Wired `GET /api/v1/journals/{id}/voucher.pdf` through authenticated branch
  resolution, canonical-book authorization, tenant-scoped queries, PDF rendering,
  and uppercase READ auditing. Expired subscriptions retain read access.
- Cash, Petty Cash, Bank, Sales, and Journal rows provide Preview, Download PDF,
  and Print. Invoices share these controls while retaining their existing PDF
  endpoint and renderer. Invoice PDF requests now use workspace token refresh.
- Download now prepares the destination before fetching the PDF. On the first
  download in a supported browser, choose Downloads or another parent directory;
  the app creates `Bookkeeper`. Selecting an existing Bookkeeper folder reuses it.
  Folder handles and an explicit browser-download preference are remembered using
  IndexedDB where available. Restored handles have their write permission checked
  and may require a new browser permission prompt.
- Settings and PDF previews offer change-folder and explicit browser-download
  controls. Embedded browser frames (including VS Code) disable the directory-picker flow; open Bookkeeper in a full Chrome or Edge tab. Unsupported browsers use ordinary downloads with a clear message
  that no application folder was created. The website cannot silently choose an
  arbitrary Downloads subfolder. Print-to-PDF destinations remain browser-controlled.
- Names follow `YYYY-MM-DD_Branch_Document_Reference.pdf`, for example
  `2026-12-18_Colombo-Main_Cash-Voucher_START.pdf`. Unsafe characters are normalized.
  Missing dates/branches are omitted, and missing references use `Entry-<short-id>`.
  Repeated folder downloads receive ` (2)`, ` (3)`, etc. instead of long UUID suffixes.
  Writes are serialized, with a Web Lock across tabs where supported, to avoid
  local concurrent downloads selecting the same unused name.
- Logos are validated as complete PNG/JPEG images, at most 2 MiB, 4096 pixels per
  side and 4 million pixels total. Storage remains behind ReceiptStore. Docker Compose mounts backend_uploads at /app/tmp/receipts so uploaded assets survive container replacement.
- A renamed static Noto derivative covers Latin, Sinhala and Tamil glyphs;
  licenses, originals and regeneration instructions are bundled. Complex-script
  shaping and actual browser print behavior require visual acceptance testing.
- Only persisted invoice-payment source metadata is currently included. Other
  vouchers use canonical journal lines and never invent counterparty details.
- The original plan excluded invoice UI changes. The user's follow-up explicitly
  authorized shared invoice print/download and folder behavior; the existing
  invoice renderer is unchanged.

Validation: backend tests/vet, isolated PostgreSQL voucher repository tests,
frontend tests/type checking and production builds are exercised. Browser access
host is unavailable in this session, so live interactive acceptance remains pending.
The develop ruleset requires both CI checks and PRs but currently requires zero
approvals; repository policy calls for one. No repository settings were changed.
