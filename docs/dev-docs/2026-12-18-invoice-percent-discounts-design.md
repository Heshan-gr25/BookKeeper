# Invoice Percent Discounts — Design

**Date:** 2026-12-18
**Status:** Proposed (awaiting approval)
**Scope:** Database + backend + frontend, for percentage discounts on invoices.

## Request

Add percentage (%) discounts to invoices — both per line item and invoice-wide — and connect them
everywhere totals are used (invoice creation, invoice list, PDF). Partial payments were requested in
the same message; they already work end-to-end, so no change is planned there (see Non-goals).

## What exists today

- `invoice_line_items.discount_amount` (fixed LKR, default 0) exists, with
  `line_total = round(quantity*unit_price,2) - discount_amount`. There is no percent column and no
  invoice-level discount.
- The live create path `POST /api/v1/invoices` → `WorkspaceHandler.CreateInvoice` →
  `WorkspaceService.CreateInvoice` → `WorkspaceRepository.CreateInvoice` ignores discounts entirely:
  it hard-inserts `discount_amount = 0` and taxes the undiscounted gross.
- The New Invoice screen has no discount input; totals are flat `qty × price`.
- `max_discount_percent` exists on the governance policy (default `5.00`, exposed in Settings) but is
  never enforced.
- Conflict: the older `Invoice.ValidateDraft` taxes the discounted net while the live path taxes the
  gross. This design makes the live path tax the discounted net, resolving that gap.

## Approaches considered

1. **Per-line percent only** — smallest change, fits the existing per-line column, but cannot express
   a single blanket discount.
2. **Invoice-level percent only** — one input, but loses per-line pricing nuance and still needs a
   per-line distribution so mixed tax rates stay correct.
3. **Both per line and invoice-wide** *(chosen)* — most flexible: per-line handles line pricing, the
   invoice-wide value handles a blanket discount. Needs a defined application order and a
   distribution rule so per-line tax stays correct.
4. **Discount applied after tax** — rejected: lowers the tax-inclusive total without lowering the tax
   base, misstating VAT.

## Design (chosen: approach 3, tax the discounted net)

Per invoice, in order (all `shopspring/decimal`, 2dp):

1. `gross_i = round(qty_i × price_i, 2)`
2. `lineDiscount_i = round(gross_i × linePct_i / 100, 2)`
3. `netAfterLine_i = gross_i − lineDiscount_i`; `S = Σ netAfterLine_i`
4. `invoiceDiscount = round(S × invoicePct / 100, 2)`
5. Distribute `invoiceDiscount` across lines proportional to `netAfterLine_i`, each rounded to 2; the
   **last line absorbs the rounding residue** so the shares sum to `invoiceDiscount` exactly.
6. `finalNet_i = netAfterLine_i − share_i` (≥ 0); `lineTotal_i = finalNet_i`;
   `discountAmount_i = gross_i − finalNet_i`
7. `tax_i = round(finalNet_i × taxRate_i / 100, 2)`
8. `subtotal = Σ finalNet_i`; `tax = Σ tax_i`; `total = subtotal + tax`
   (satisfies the DB check `total_amount = subtotal + tax_amount`).

If `S = 0`, `invoiceDiscount = 0` (guard against divide-by-zero).

**Governance cap:** reject the invoice if any entered line `%` or the invoice `%` exceeds the business
`max_discount_percent`; the error names the cap. Over-cap is rejected, not routed for approval.

### Data model — new Goose migration `054_invoice_discounts.sql`

- `invoices` add
  `discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (discount_percent BETWEEN 0 AND 100)` and
  `discount_amount NUMERIC(15,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0)`.
- `invoice_line_items` add
  `discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (discount_percent BETWEEN 0 AND 100)`.
  The existing `discount_amount` now holds the combined per-line discount (line % + invoice share);
  existing constraints (`line_total`, `discount_amount <= round(qty*unit_price,2)`) are unchanged.
- Down migration drops the three added columns. Existing rows default to 0 → unchanged behavior.

### Backend

- `models.CreateInvoiceLineInput` += `DiscountPercent string json:"discount_percent"`;
  `models.CreateInvoiceInput` += `DiscountPercent string json:"discount_percent"`.
- `WorkspaceService.CreateInvoice`: apply the order above, read and enforce the governance cap, and
  pass per-line `discount_percent`/`discount_amount` plus invoice `discount_percent`/`discount_amount`
  to the repo.
- `WorkspaceRepository.CreateInvoice`: extend the parameters and insert the new columns (removing the
  hard-coded `0`).
- `models.WorkspaceInvoice` += `discount_percent`, `discount_amount` for list/detail display.
- PDF: `GetInvoicePDFData` and `utils.InvoicePDFLine` carry the line discount; the PDF shows a
  Subtotal / Discount / Tax / Total block.

### Frontend

- `CreateInvoicePayload` (`web/lib/api/workspace.ts`): add optional `discount_percent` (invoice) and
  per-line `discount_percent`.
- New Invoice screen (`web/app/(dashboard)/invoices/new/page.tsx`): a per-line `Disc %` input and an
  invoice-wide `Invoice discount %` field in the totals card; the live preview recomputes subtotal,
  line discounts, invoice discount, tax (on the discounted net) and total.
- `web/features/workspace/branch-books.ts`: add a cents-based totals/distribution helper mirroring the
  backend rule, including the residue correction.
- Invoices list (`web/app/(dashboard)/invoices/page.tsx`): add a Discount column from
  `discount_amount`.
- Validation: `0–100` client-side; the backend enforces the governance cap.

### Tests

- Backend (`backend/tests/`): line-only, invoice-only, both; mixed tax rates + proportional
  distribution + rounding residue; cap enforcement (line and invoice); tax on the discounted net;
  zero-discount back-compat; DB constraints (`line_total`, `total_amount`).
- Frontend (`web/tests/`): the totals helper (distribution, residue, rounding) and payload mapping.

## Non-goals

- **Partial payments** — already implemented end-to-end: the collection dialog accepts any amount up to
  `available_to_collect`, creates a receipt journal + payment request, and the invoice becomes
  `partial` when that receipt posts. No change.
- The legacy `InvoiceHandler.CreateDraft` path is left as-is (the UI uses the workspace path).
- No discount approval workflow; over-cap discounts are rejected.

## Risks / notes

- Rounding must be exact; the residue rule keeps Σ line totals = subtotal and satisfies both DB checks.
- `max_discount_percent` becomes enforced — a behavior change for existing businesses. Record it in
  `docs/dev-docs/spec-vs-implementation.md`.
- Posted invoices are unaffected; discounts apply only at draft creation.
