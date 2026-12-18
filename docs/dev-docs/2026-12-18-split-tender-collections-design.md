# Split-Tender Invoice Collections — Design

**Date:** 2026-12-18
**Status:** Proposed (awaiting approval)
**Scope:** Database + backend + frontend, for collecting one invoice with multiple payment methods in a
single receipt.

## Request

Allow a single collection against an invoice to be paid with more than one method at once — e.g.
LKR 10,000 = 6,000 cash + 4,000 card, or cash + bank transfer. Today a collection takes exactly one
`payment_method`; paying cash + card is only possible as two separate receipts.

## What exists today

- `POST /api/v1/invoices/{id}/payments` takes one `payment_method` + one `amount`
  ([invoice_handler.go](file:///c:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/api/handler/invoice_handler.go#L171-L178)).
- `InvoiceService.RecordPayment` reserves the amount and creates **one** receipt journal:
  Dr receipt account (cash → `1000`, bank/card → `1010`), Cr customer AR (`1200`), for the amount
  ([invoice_repo.go](file:///c:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/repository/invoice_repo.go#L184-L235)).
- One journal ↔ one `invoice_payment_requests` row (`UNIQUE(tenant_id, journal_entry_id)`); posting the
  journal marks the request `applied` and updates the invoice balance
  ([invoice_repo.go](file:///c:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/repository/invoice_repo.go#L400-L455)).
- Cheques are rejected here and handled by the cheque register (`ErrChequeRegisterRequired`).
- The daily cash close treats a pending receipt as cash only when `payment_method = 'cash'`
  ([workspace_repo.go](file:///c:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/repository/workspace_repo.go#L2248)).

Reporting note (drives the design): the cash-book and bank-book reports select by the account's
`book_purpose` (`'cash'` / `'bank'`), not by `journal_entries.book_id`. A journal may therefore carry
both a cash and a bank debit line and each account is still reported in the right book.

## Approaches considered

1. **Multiple receipts (current workaround)** — user records cash then card separately. Works today,
   but two journals, two approval steps, two rows; not one receipt.
2. **One journal, multiple debit lines, child `tenders` table** *(chosen)* — one payment request holds
   N tenders; one journal with one debit line per tender and a single AR credit for the total. Keeps
   the existing 1-request↔1-journal settlement, replay and cancel machinery intact.
3. **One journal per tender** — purist book segregation, but breaks the unique journal↔request link and
   the single settlement hook; rejected as more invasive for no reporting benefit (see the note above).

## Design (chosen: approach 2)

### Data model — new Goose migration `055_invoice_payment_tenders.sql`

- `invoice_payment_tenders`: `id`, `tenant_id`, `payment_request_id`, `method TEXT CHECK IN
  ('cash','bank_transfer','card','cheque','other')`, `amount NUMERIC(15,2) CHECK (> 0)`,
  `reference TEXT CHECK (<= 100)`, `sort_order INT`, `created_at`. FK `(tenant_id, payment_request_id)`
  → `invoice_payment_requests(tenant_id, id)` ON DELETE CASCADE; `UNIQUE(tenant_id, id)`; RLS enabled
  with the standard tenant policy.
- Extend `invoice_payment_requests.payment_method` CHECK to add `'mixed'`.
- **Backfill:** insert one tender row per existing request (`method = payment_method`,
  `amount = amount`, `reference = reference`), so the tenders table is the single source of truth.
  Going forward every request writes at least one tender row.

### Backend

- `models.InvoicePaymentTender{ Method string; Amount decimal; Reference string }`;
  `models.InvoicePaymentRequest` += `Tenders []InvoicePaymentTender`.
- Handler `recordInvoicePaymentRequest` += `tenders []{method,amount,reference}`; the existing
  top-level `payment_method`/`amount` stay and are the single-tender shorthand.
- `InvoiceService.RecordPayment`: if `tenders` is empty, build one from `payment_method`+`amount`
  (back-compat). Validate: 1–5 tenders; each amount > 0 with 2dp; Σ tenders = `amount`; methods in
  `{cash, bank_transfer, card}` (cheque still returns `ErrChequeRegisterRequired`). Set
  `payment.PaymentMethod = "mixed"` when >1 tender.
- `InvoiceRepository.CreatePaymentRequest`: resolve a debit account per distinct tender method
  (cash → `1000` Cash Book, bank_transfer/card → `1010` Bank Book); insert one debit line per tender
  and one credit line to the customer AR for the summed amount; insert the tender rows. `book_id` =
  Cash Book when any tender is cash, else Bank Book. Cash-day lock applies when any tender is cash.
- Cash-driven queries switch to the tenders table: the daily-close pending-receipt check and the cash
  reservation/`checkReceiptDateTx` cash flag look for any `cash` tender
  ([workspace_repo.go](file:///c:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/repository/workspace_repo.go#L2248)).
- `receipt_replay.go` and the collections list (`invoice_collections.go`) return the tender breakdown;
  a multi-tender request displays as `Mixed`.
- Reserved-amount queries stay on the parent `amount` (the total), unchanged.

### Frontend

- `InvoiceCollectionPayload`: add optional `tenders: { payment_method, amount, reference }[]`.
- Collection dialog (`web/components/branch/invoice-collection-dialog.tsx`): a **Split payment**
  toggle that swaps the single method row for a repeatable list of tender rows (method `CustomSelect`,
  amount, reference; card tenders keep the network/last-4/auth fields). A running footer shows
  `Σ tenders` vs the collection amount and blocks submit until they match. Single-mode stays the
  default, so nothing changes for one-method collections.
- Collections history: show `Mixed` and list the tender breakdown.
- Validation in `web/lib/validation/schemas.ts`: 1–5 tenders, each 2dp and > 0, Σ = amount, allowed
  methods; card reference composed as today.

### Tests

- Backend (`backend/tests/`): single tender (back-compat), cash+card, cash+bank, three tenders,
  Σ mismatch rejected, >5 rejected, each line accounts correctly (1000/1010) with one AR credit, book
  chosen correctly, cash-day lock triggered by a cash tender inside a mixed receipt, idempotent replay,
  settlement on posting, and the cash-day-closed rule allowing a bank-only split.
- Frontend (`web/tests/`): tender-row reducer/total validation, payload mapping, single-vs-split mode.

## Non-goals

- No change to cheque accounting (the cheque register stays the path for cheques).
- No per-tender approval; the whole receipt is one journal with the existing approval/posting flow.
- Vehicles other than cash/bank_transfer/card are out of scope for split tenders.

## Risks / notes

- `invoice_payment_requests.payment_method = 'mixed'` is a new value; audit/display code must handle it.
- The backfill makes the tenders table authoritative for method data; any query still reading
  `payment_method` for cash detection must be updated (listed above).
- Rounding: tender amounts are exact 2dp and must sum to the collection amount; the service rejects
  any mismatch rather than absorbing residue (unlike the discount distribution).
