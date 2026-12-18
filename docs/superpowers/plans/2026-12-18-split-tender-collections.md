# Split-Tender Invoice Collections Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let one invoice collection be settled with more than one payment method in a single receipt (e.g. LKR 10,000 = 6,000 cash + 4,000 card), producing one receipt journal with one debit line per tender and a single customer-AR credit.

**Architecture:** A child table `invoice_payment_tenders` holds the method legs of each payment request. The service normalizes the incoming tenders (explicit list, or one leg built from the legacy top-level method+amount) and the repository inserts one debit line per tender plus one AR credit for the total, keeping the existing 1-request↔1-journal settle/replay/cancel machinery intact. Cash/bank reports key off each **account's** `book_purpose`, not the journal's `book_id`, so one journal carrying both a cash and a bank debit line still reports correctly.

**Tech Stack:** Go 1.22+, pgx, Goose migrations, shopspring/decimal; Next.js 14, TypeScript, TanStack Query, Zod, react-hook-form.

**Spec:** `docs/dev-docs/2026-12-18-split-tender-collections-design.md`

## Global Constraints

- Money is `shopspring/decimal`, 2dp, never float. Tender amounts are exact 2dp and must sum to the collection amount; the service **rejects** a mismatch rather than absorbing residue.
- Every table carries `tenant_id` with RLS enabled and the standard tenant policy; queries run inside `db.WithTenantTx(...)`.
- Layering: handler → service → repository → models. No SQL in handlers.
- Goose migrations need `-- +goose Up`/`-- +goose Down`; wrap `$$ ... $$` bodies in `-- +goose StatementBegin`/`-- +goose StatementEnd`.
- Receipt accounting: Dr receipt account (`book_purpose='cash'` → `1000`, `book_purpose='bank'` → `1010`), Cr customer AR (`1200`). One journal ↔ one `invoice_payment_requests` row (`UNIQUE(tenant_id, journal_entry_id)`).
- Cheques stay on the cheque register; the invoice-payment path returns `service.ErrChequeRegisterRequired` for `cheque`.
- `checkCashJournalDateTx` already detects a cash leg from the account `book_purpose='cash'`, so the multi-line journal is treated as cash by the approval/post path automatically — do not add method-based cash detection there.
- Backend tests live in `backend/tests/`; frontend tests in `web/tests/`. Never alongside source.
- Do not edit `docs/01.*`–`docs/06.*`; record behaviour changes in `docs/dev-docs/`.
- Git: work on a task branch off `origin/develop`; commit per task; no push/merge without explicit authorization.

## Review Focus

- **Legacy single-method callers** still sending only `payment_method` + `amount` (no `tenders`) — must behave exactly as today, and the backfill must give every pre-existing request one tender row so nothing reads an empty breakdown.
- **Cash day already closed** and a split that contains any cash leg — must be rejected with `ErrReceiptDayLocked`; a **bank-only** split on a closed cash day must still succeed.
- **Tender sum ≠ collection amount** (including a client that sends 2 tenders summing to less or more) — must be rejected, never partially journaled.
- **Tender lines must balance**: `Σ debit lines = Σ credit lines = amount`, exactly one AR credit, and `book_id` chosen as Cash Book when any leg is cash else Bank Book.
- **Idempotent replay** of the same `request_id` returns the original receipt and its tender breakdown rather than creating a second receipt.

---

### Task 1: Migration `055` + tender models

**Files:**
- Create: `backend/internal/database/migrations/055_invoice_payment_tenders.sql`
- Modify: `backend/internal/models/business_documents.go`
- Modify: `backend/internal/models/invoice_collection.go`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - Table `invoice_payment_tenders`.
  - `invoice_payment_requests.payment_method` CHECK now also allows `'mixed'`; every existing request has one tender row.
  - `models.InvoicePaymentTender{ Method string; Amount decimal.Decimal; Reference string }`.
  - `models.InvoicePaymentRequest.Tenders []InvoicePaymentTender`.
  - `models.InvoiceCollection.Tenders []InvoicePaymentTender`.

- [ ] **Step 1: Write the Up/Down migration**

```sql
-- +goose Up
CREATE TABLE invoice_payment_tenders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    payment_request_id UUID NOT NULL,
    method TEXT NOT NULL CHECK (method IN ('cash', 'bank_transfer', 'card', 'cheque', 'other')),
    amount NUMERIC(15,2) NOT NULL CHECK (amount > 0),
    reference TEXT NOT NULL DEFAULT '' CHECK (char_length(reference) <= 100),
    sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (tenant_id, payment_request_id) REFERENCES invoice_payment_requests(tenant_id, id) ON DELETE CASCADE,
    UNIQUE (tenant_id, id)
);
CREATE INDEX idx_invoice_payment_tenders_request ON invoice_payment_tenders(tenant_id, payment_request_id, sort_order);
ALTER TABLE invoice_payment_tenders ENABLE ROW LEVEL SECURITY;
CREATE POLICY invoice_payment_tenders_tenant ON invoice_payment_tenders
    USING (tenant_id::text = current_setting('app.tenant_id', true))
    WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));

-- +goose StatementBegin
DO $add_mixed_method$
DECLARE
    matching_names name[];
BEGIN
    SELECT array_agg(c.conname ORDER BY c.conname)
    INTO matching_names
    FROM pg_catalog.pg_constraint AS c
    WHERE c.conrelid = 'public.invoice_payment_requests'::regclass
      AND c.contype = 'c'
      AND (SELECT array_agg(a.attname::text ORDER BY a.attname::text)
           FROM pg_catalog.pg_attribute AS a
           WHERE a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)) = ARRAY['payment_method']::text[];
    IF cardinality(matching_names) <> 1 THEN
        RAISE EXCEPTION 'Expected exactly one payment_method check, found %', COALESCE(cardinality(matching_names), 0);
    END IF;
    EXECUTE format('ALTER TABLE public.invoice_payment_requests DROP CONSTRAINT %I', matching_names[1]);
END;
$add_mixed_method$;
-- +goose StatementEnd
ALTER TABLE invoice_payment_requests ADD CONSTRAINT invoice_payment_requests_payment_method_check
    CHECK (payment_method IN ('cash', 'bank_transfer', 'card', 'cheque', 'other', 'mixed'));

INSERT INTO invoice_payment_tenders (tenant_id, payment_request_id, method, amount, reference, sort_order)
SELECT tenant_id, id, payment_method, amount, reference, 0 FROM invoice_payment_requests
ON CONFLICT DO NOTHING;

-- +goose Down
DROP TABLE IF EXISTS invoice_payment_tenders;
-- +goose StatementBegin
DO $drop_mixed_method$
BEGIN
    ALTER TABLE invoice_payment_requests DROP CONSTRAINT invoice_payment_requests_payment_method_check;
    ALTER TABLE invoice_payment_requests ADD CONSTRAINT invoice_payment_requests_payment_method_check
        CHECK (payment_method IN ('cash', 'bank_transfer', 'card', 'cheque', 'other'));
END;
$drop_mixed_method$;
-- +goose StatementEnd
```

- [ ] **Step 2: Add the models**

In `backend/internal/models/business_documents.go` add next to `InvoicePaymentRequest`:

```go
// InvoicePaymentTender is one method+amount leg of a (possibly split) collection.
type InvoicePaymentTender struct {
	Method    string          `json:"payment_method"`
	Amount    decimal.Decimal `json:"amount"`
	Reference string          `json:"reference,omitempty"`
}
```

and add `Tenders []InvoicePaymentTender \`json:"tenders,omitempty"\`` to `InvoicePaymentRequest`.

In `backend/internal/models/invoice_collection.go` add `Tenders []InvoicePaymentTender \`json:"tenders,omitempty"\`` to `InvoiceCollection`.

- [ ] **Step 3: Apply and verify**

Run: `cd backend; go run ./cmd/migrate`, then `go build ./...`.
Expected: exits 0; `invoice_payment_tenders` exists; existing requests have one tender row.

- [ ] **Step 4: Commit**

```bash
git add backend/internal/database/migrations/055_invoice_payment_tenders.sql backend/internal/models/business_documents.go backend/internal/models/invoice_collection.go
git commit -m "feat: add invoice payment tenders table and models"
```

---

### Task 2: Tender normalization helper

**Files:**
- Create: `backend/internal/service/invoice_tenders.go`
- Test: `backend/tests/service/split_tender_test.go`

**Interfaces:**
- Consumes: `models.InvoicePaymentTender` (Task 1); `ErrChequeRegisterRequired`, `ErrInvalidInput` (existing service errors).
- Produces: `func NormalizeTenders(amount decimal.Decimal, method string, tenders []models.InvoicePaymentTender) ([]models.InvoicePaymentTender, error)`

- [ ] **Step 1: Write the failing tests**

Create `backend/tests/service/split_tender_test.go` (`package service_test`):

```go
func TestNormalizeTendersSingleFromTopLevel(t *testing.T) {
	got, err := service.NormalizeTenders(decimal.RequireFromString("50.00"), "cash", nil)
	if err != nil || len(got) != 1 || got[0].Method != "cash" || !got[0].Amount.Equal(decimal.RequireFromString("50")) {
		t.Fatalf("got %+v err %v", got, err)
	}
}

func TestNormalizeTendersRejectsSumMismatch(t *testing.T) {
	_, err := service.NormalizeTenders(decimal.RequireFromString("100.00"), "cash", []models.InvoicePaymentTender{
		{Method: "cash", Amount: decimal.RequireFromString("60.00")},
		{Method: "card", Amount: decimal.RequireFromString("30.00")},
	})
	if !errors.Is(err, service.ErrInvalidInput) { t.Fatalf("want ErrInvalidInput, got %v", err) }
}

func TestNormalizeTendersRejectsChequeAndTooMany(t *testing.T) {
	if _, err := service.NormalizeTenders(decimal.RequireFromString("10.00"), "cheque", nil); !errors.Is(err, service.ErrChequeRegisterRequired) {
		t.Fatalf("want ErrChequeRegisterRequired, got %v", err)
	}
	many := make([]models.InvoicePaymentTender, 6)
	for i := range many { many[i] = models.InvoicePaymentTender{Method: "cash", Amount: decimal.RequireFromString("1.00")} }
	if _, err := service.NormalizeTenders(decimal.RequireFromString("6.00"), "cash", many); !errors.Is(err, service.ErrInvalidInput) {
		t.Fatalf("want ErrInvalidInput for >5 tenders, got %v", err)
	}
}

func TestNormalizeTendersCashAndCardAccepted(t *testing.T) {
	got, err := service.NormalizeTenders(decimal.RequireFromString("100.00"), "", []models.InvoicePaymentTender{
		{Method: "cash", Amount: decimal.RequireFromString("60.00")},
		{Method: "card", Amount: decimal.RequireFromString("40.00")},
	})
	if err != nil || len(got) != 2 { t.Fatalf("got %+v err %v", got, err) }
}
```

- [ ] **Step 2: Run to verify they fail**

Run: `cd backend; go test -count=1 ./tests/service/ -run TestNormalizeTenders -v`
Expected: FAIL — `undefined: service.NormalizeTenders`.

- [ ] **Step 3: Implement `NormalizeTenders`**

Create `backend/internal/service/invoice_tenders.go`:

```go
package service

import (
	"strings"

	"github.com/shopspring/decimal"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
)

var splitTenderMethods = map[string]bool{"cash": true, "bank_transfer": true, "card": true}

// NormalizeTenders returns the tender legs for a collection: the caller's
// explicit tenders, or one leg built from method+amount when none are given.
func NormalizeTenders(amount decimal.Decimal, method string, tenders []models.InvoicePaymentTender) ([]models.InvoicePaymentTender, error) {
	if !amount.IsPositive() || !amount.Round(2).Equal(amount) {
		return nil, ErrInvalidInput
	}
	if len(tenders) == 0 {
		m := strings.ToLower(strings.TrimSpace(method))
		if m == "" {
			m = "cash"
		}
		if m == "cheque" {
			return nil, ErrChequeRegisterRequired
		}
		if !splitTenderMethods[m] {
			return nil, ErrInvalidInput
		}
		return []models.InvoicePaymentTender{{Method: m, Amount: amount}}, nil
	}
	if len(tenders) > 5 {
		return nil, ErrInvalidInput
	}
	sum := decimal.Zero
	out := make([]models.InvoicePaymentTender, len(tenders))
	for i, tg := range tenders {
		m := strings.ToLower(strings.TrimSpace(tg.Method))
		if m == "cheque" {
			return nil, ErrChequeRegisterRequired
		}
		if !splitTenderMethods[m] {
			return nil, ErrInvalidInput
		}
		if !tg.Amount.IsPositive() || !tg.Amount.Round(2).Equal(tg.Amount) {
			return nil, ErrInvalidInput
		}
		if len(strings.TrimSpace(tg.Reference)) > 100 {
			return nil, ErrInvalidInput
		}
		out[i] = models.InvoicePaymentTender{Method: m, Amount: tg.Amount, Reference: strings.TrimSpace(tg.Reference)}
		sum = sum.Add(tg.Amount)
	}
	if !sum.Equal(amount) {
		return nil, ErrInvalidInput
	}
	return out, nil
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd backend; go test -count=1 ./tests/service/ -run TestNormalizeTenders -v`; `go vet ./...`.
Expected: PASS, vet clean.

- [ ] **Step 5: Commit**

```bash
git add backend/internal/service/invoice_tenders.go backend/tests/service/split_tender_test.go
git commit -m "feat: normalize split-tender collection legs"
```

---

### Task 3: Multi-line receipt journal + tender rows

**Files:**
- Modify: `backend/internal/repository/invoice_repo.go` (`CreatePaymentRequest`, lines ~141-255)
- Test: `backend/tests/repository/split_tender_test.go`

**Interfaces:**
- Consumes: `models.InvoicePaymentTender`, `models.InvoicePaymentRequest.Tenders` (Task 1).
- Produces: a receipt journal with one debit line per tender (debit account `1000` for cash, `1010` otherwise), one AR credit for `payment.Amount`, `book_id` = Cash Book if any tender is cash else Bank Book, and one `invoice_payment_tenders` row per leg. Cash day is locked when any tender is cash.

- [ ] **Step 1: Write the failing tests**

Create `backend/tests/repository/split_tender_test.go` (`package repository_test`). Reuse `collectionFixture(t)`, `createCollectionInvoice(t, db, f, customer.ID, "100", "credit")`, and `receiptAudit(f, uuid.New())`.

```go
func TestSplitTenderReceiptLinesAndTenders(t *testing.T) {
	db, f, customer := collectionFixture(t)
	ctx := context.Background()
	inv := createCollectionInvoice(t, db, f, customer.ID, "100", "credit")
	repo := repository.NewInvoiceRepository(db)
	p := &models.InvoicePaymentRequest{
		TenantID: f.tenantID, CreatedBy: f.creatorID, InvoiceID: inv.ID, PaymentDate: time.Now(),
		Amount: decimal.RequireFromString("100.00"), PaymentMethod: "mixed",
		Tenders: []models.InvoicePaymentTender{
			{Method: "cash", Amount: decimal.RequireFromString("60.00")},
			{Method: "card", Amount: decimal.RequireFromString("40.00"), Reference: "POS 4242"},
		},
	}
	if err := repo.CreatePaymentRequest(ctx, p, false, receiptAudit(f, uuid.New())); err != nil { t.Fatal(err) }
	var debits, credits int
	var debitSum, creditSum string
	if err := db.Pool.QueryRow(ctx, `SELECT count(*) FILTER (WHERE debit_credit='debit'), count(*) FILTER (WHERE debit_credit='credit'),
		COALESCE(SUM(amount) FILTER (WHERE debit_credit='debit'),0)::text, COALESCE(SUM(amount) FILTER (WHERE debit_credit='credit'),0)::text
		FROM journal_line_items WHERE tenant_id=$1 AND journal_entry_id=$2`, f.tenantID, p.JournalEntryID).Scan(&debits, &credits, &debitSum, &creditSum); err != nil { t.Fatal(err) }
	if debits != 2 || credits != 1 || debitSum != "100.00" || creditSum != "100.00" { t.Fatalf("lines debit=%d credit=%d ds=%s cs=%s", debits, credits, debitSum, creditSum) }
	var codes []string
	rows, _ := db.Pool.Query(ctx, `SELECT a.account_code FROM journal_line_items l JOIN accounts a ON a.id=l.account_id AND a.tenant_id=l.tenant_id WHERE l.tenant_id=$1 AND l.journal_entry_id=$2 AND l.debit_credit='debit' ORDER BY l.sort_order`, f.tenantID, p.JournalEntryID)
	defer rows.Close()
	for rows.Next() { var c string; _ = rows.Scan(&c); codes = append(codes, c) }
	if len(codes) != 2 || codes[0] != "1000" || codes[1] != "1010" { t.Fatalf("debit accounts %v", codes) }
	var tenders int
	if err := db.Pool.QueryRow(ctx, `SELECT count(*) FROM invoice_payment_tenders WHERE tenant_id=$1 AND payment_request_id=$2`, f.tenantID, p.ID).Scan(&tenders); err != nil || tenders != 2 { t.Fatalf("tenders=%d err=%v", tenders, err) }
	var book string
	if err := db.Pool.QueryRow(ctx, `SELECT b.book_type FROM journal_entries j JOIN accounting_books b ON b.id=j.book_id AND b.tenant_id=j.tenant_id WHERE j.tenant_id=$1 AND j.id=$2`, f.tenantID, p.JournalEntryID).Scan(&book); err != nil || book != "cash" { t.Fatalf("book=%s err=%v", book, err) }
}

func TestSplitTenderBankOnlyUsesBankBook(t *testing.T) {
	// two bank-family legs (bank_transfer + card) => 2 debit lines on 1010, book_id 'bank'
}
```

Fill `TestSplitTenderBankOnlyUsesBankBook` with `bank_transfer` + `card` legs and assert `book == "bank"` and both debit accounts `1010`.

- [ ] **Step 2: Run to verify they fail**

Run: `cd backend; $env:TEST_DATABASE_URL="<dsn>"; go test -count=1 ./tests/repository/ -run TestSplitTender -v`
Expected: FAIL — only one debit line / no tender rows.

- [ ] **Step 3: Rewrite the journal + tender inserts in `CreatePaymentRequest`**

Keep everything up to and including the balance check unchanged, except:
- Replace the two `payment.PaymentMethod == "cash"` guards with `hasCashTender(payment.Tenders)` (a tiny local helper: any leg whose `Method == "cash"`) for `lockCashDay` and `checkReceiptDateTx`.
- Replace the single `bookType, accountCode` block and the two-line insert with:

```go
		hasCash := hasCashTender(payment.Tenders)
		bookType := "bank"
		if hasCash {
			bookType = "cash"
		}
		var bookID, receivableAccountID uuid.UUID
		if err := tx.QueryRow(ctx, `SELECT id FROM accounting_books WHERE tenant_id=$1 AND book_type=$2 AND is_active`, payment.TenantID, bookType).Scan(&bookID); err != nil {
			return err
		}
		// resolve one active asset account per distinct tender method
		debitAccounts := make([]uuid.UUID, len(payment.Tenders))
		cache := map[string]uuid.UUID{}
		for i, tg := range payment.Tenders {
			code := "1010"
			if tg.Method == "cash" {
				code = "1000"
			}
			id, ok := cache[code]
			if !ok {
				if err := tx.QueryRow(ctx, `SELECT a.id FROM accounts a JOIN chart_of_accounts c ON c.id=a.chart_account_id AND c.tenant_id=a.tenant_id WHERE a.tenant_id=$1 AND a.account_code=$2 AND a.is_active AND c.type='asset'`, payment.TenantID, code).Scan(&id); err != nil {
					return errors.New("active receipt account is not configured")
				}
				cache[code] = id
			}
			debitAccounts[i] = id
		}
		// ... receivableAccountID resolution unchanged ...
```

- The journal-line insert loop becomes: for each tender index `i`, insert a debit line (`amount = tg.Amount`, `sort_order = i`); then one credit line to `receivableAccountID` (`amount = payment.Amount`, `sort_order = len(tenders)`).
- After the `invoice_payment_requests` insert, add:

```go
		for i, tg := range payment.Tenders {
			if _, err := tx.Exec(ctx, `INSERT INTO invoice_payment_tenders(tenant_id,payment_request_id,method,amount,reference,sort_order) VALUES($1,$2,$3,$4,$5,$6)`, payment.TenantID, payment.ID, tg.Method, tg.Amount, tg.Reference, i); err != nil {
				return err
			}
		}
```

- Keep the description line; it will read `Invoice <no> payment (mixed)` for splits, which is acceptable.

Add `func hasCashTender(t []models.InvoicePaymentTender) bool` at file scope in `invoice_repo.go`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd backend; go test -count=1 ./tests/repository/ -run "TestSplitTender|TestCheque" -v` (with `TEST_DATABASE_URL`).
Expected: PASS, plus the existing cheque/receipt tests still green (they exercise the single-tender path).

- [ ] **Step 5: Commit**

```bash
git add backend/internal/repository/invoice_repo.go backend/tests/repository/split_tender_test.go
git commit -m "feat: post multi-line receipt journals for split tenders"
```

---

### Task 4: Cash-day pending check reads the tenders table

**Files:**
- Modify: `backend/internal/repository/workspace_repo.go` (`SubmitDailyCashClose` pending check, line ~2248)
- Test: `backend/tests/repository/split_tender_test.go` (extend)

**Interfaces:**
- Consumes: `invoice_payment_tenders` (Task 1).
- Produces: the daily-close pending-receipt guard matches a request when **any** of its tenders is cash.

- [ ] **Step 1: Write the failing test**

Add to `backend/tests/repository/split_tender_test.go`: create a bank-only split (bank_transfer + card) and assert `SubmitDailyCashClose` succeeds for that date even when another cash-only pending receipt exists for a different invoice; and that a split **containing cash** keeps the day locked. Use `repository.NewWorkspaceRepository(db).SubmitDailyCashClose(ctx, f.tenantID, f.creatorID, models.SubmitDailyCloseInput{CloseDate: date, CountedCash: "0.00", Notes: "variance"})` and assert `errors.Is(err, repository.ErrReceiptDayLocked)` only for the cash-containing case.

- [ ] **Step 2: Run to verify it fails**

Run: `cd backend; go test -count=1 ./tests/repository/ -run TestSplitTenderCashDay -v`
Expected: FAIL — the mixed request (parent method `mixed`) is invisible to the `payment_method='cash'` filter.

- [ ] **Step 3: Switch the guard to the tenders table**

Replace the pending-receipt check with:

```sql
SELECT EXISTS(
  SELECT 1 FROM invoice_payment_tenders t
  JOIN invoice_payment_requests p ON p.id=t.payment_request_id AND p.tenant_id=t.tenant_id
  JOIN journal_entries j ON j.id=p.journal_entry_id AND j.tenant_id=p.tenant_id
  WHERE t.tenant_id=$1 AND t.method='cash' AND p.status='pending' AND p.payment_date=$2::date AND j.state<>'cancelled')
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd backend; go test -count=1 ./tests/repository/ -run "TestSplitTender|TestDailyClose" -v` (with `TEST_DATABASE_URL`).
Expected: PASS (existing daily-close tests remain green).

- [ ] **Step 5: Commit**

```bash
git add backend/internal/repository/workspace_repo.go backend/tests/repository/split_tender_test.go
git commit -m "fix: detect cash legs via tenders in daily close guard"
```

---

### Task 5: Service + handler wiring

**Files:**
- Modify: `backend/internal/service/invoice_service.go` (`RecordPayment`, ~119-160)
- Modify: `backend/internal/api/handler/invoice_handler.go` (`recordInvoicePaymentRequest` struct + `RecordPayment`, ~171-229)
- Test: `backend/tests/api/handler/` (create `split_tender_handler_test.go` if the harness allows; otherwise extend Task 3's integration test)

**Interfaces:**
- Consumes: `service.NormalizeTenders` (Task 2); `models.InvoicePaymentRequest.Tenders`.
- Produces: `recordInvoicePaymentRequest.Tenders []struct{ PaymentMethod string \`json:"payment_method"\`; Amount decimal.Decimal \`json:"amount"\`; Reference string \`json:"reference"\` }`; the service sets `payment.Tenders` from `NormalizeTenders` and `payment.PaymentMethod = "mixed"` when `len(tenders) > 1`.

- [ ] **Step 1: Write the failing test**

Add a case that posts `{amount, payment_date, tenders:[{payment_method:"cash",amount:60},{payment_method:"card",amount:40}]}` (no top-level `payment_method`) through the handler and asserts a 202 with a `payment_request_id`, and that a tender sum of 90 for amount 100 returns 400.

- [ ] **Step 2: Run to verify it fails**

Run: `cd backend; go test -count=1 ./tests/api/... -run TestSplitTender -v`
Expected: FAIL — `tenders` is ignored / 400 for missing method.

- [ ] **Step 3: Add the handler field and mapping**

Add to `recordInvoicePaymentRequest`:

```go
	Tenders []struct {
		PaymentMethod string          `json:"payment_method"`
		Amount        decimal.Decimal `json:"amount"`
		Reference     string          `json:"reference"`
	} `json:"tenders"`
```

After the existing single-method normalization block, build the model tenders when `len(input.Tenders) > 0`, normalizing each `PaymentMethod` through the same alias switch (``""→cash``, `check→cheque`, `credit_card→card`); on an unknown method return 400. Set `payment.Tenders` and, when absent, leave the existing single-method path untouched. When `len(input.Tenders) > 0`, set `payment.PaymentMethod = "mixed"` if `len(input.Tenders) > 1`, else the single tender's method.

- [ ] **Step 4: Normalize in the service**

In `InvoiceService.RecordPayment`, after the amount/date validation and before the cheque rejection, replace the cheque-specific check with:

```go
	tenders, err := NormalizeTenders(payment.Amount, payment.PaymentMethod, payment.Tenders)
	if err != nil {
		return err
	}
	payment.Tenders = tenders
	if len(tenders) > 1 {
		payment.PaymentMethod = "mixed"
	} else {
		payment.PaymentMethod = tenders[0].Method
	}
```

Remove the now-redundant `if payment.PaymentMethod == "cheque" { return ErrChequeRegisterRequired }` block (NormalizeTenders covers it).

- [ ] **Step 5: Run tests to verify they pass**

Run: `cd backend; go test -count=1 ./tests/... -v` (with `TEST_DATABASE_URL`); `go build ./...`; `go vet ./...`.
Expected: PASS — including the existing single-method collection tests.

- [ ] **Step 6: Commit**

```bash
git add backend/internal/service/invoice_service.go backend/internal/api/handler/invoice_handler.go backend/tests/
git commit -m "feat: accept split-tender collections through the API"
```

---

### Task 6: Collections read path returns the tender breakdown

**Files:**
- Modify: `backend/internal/repository/invoice_collections.go`
- Modify: `backend/internal/repository/receipt_replay.go`
- Test: `backend/tests/repository/split_tender_test.go` (extend)

**Interfaces:**
- Consumes: `models.InvoiceCollection.Tenders`, `models.InvoicePaymentRequest.Tenders` (Task 1).
- Produces: `ListInvoiceCollections` populates `InvoiceCollection.Tenders`; `receiptReplayTx` compares and returns the stored tenders.

- [ ] **Step 1: Write the failing test**

Extend `backend/tests/repository/split_tender_test.go`: after the split in Task 3, call `repository.NewWorkspaceRepository(db).ListInvoiceCollections(ctx, f.tenantID, inv.ID, models.PageParams{Limit: 10})` and assert the returned row has `len(item.Tenders) == 2` with methods `cash`/`card` summing to `100.00`. Also assert replaying the same `request_id` returns the same `JournalEntryID` and 2 tenders.

- [ ] **Step 2: Run to verify it fails**

Run: `cd backend; go test -count=1 ./tests/repository/ -run TestSplitTender -v`
Expected: FAIL — `Tenders` empty.

- [ ] **Step 3: Add the tenders column**

In `invoice_collections.go`, append to the final `SELECT`:

```sql
COALESCE((SELECT jsonb_agg(jsonb_build_object('payment_method', t.method, 'amount', t.amount::text, 'reference', t.reference) ORDER BY t.sort_order)
          FROM invoice_payment_tenders t WHERE t.tenant_id=q.tenant_id AND t.payment_request_id=q.id), '[]'::jsonb)
```

and add `&item.Tenders` to the `rows.Scan(...)` call (pgx decodes `jsonb` into the slice).

- [ ] **Step 4: Return tenders on replay**

In `receipt_replay.go`, after the field comparison, load the stored tenders:

```go
	rows, err := tx.Query(ctx, `SELECT method,amount,reference FROM invoice_payment_tenders WHERE tenant_id=$1 AND payment_request_id=$2 ORDER BY sort_order`, p.TenantID, p.ID)
	if err != nil {
		return false, err
	}
	defer rows.Close()
	var stored []models.InvoicePaymentTender
	for rows.Next() {
		var t models.InvoicePaymentTender
		if err := rows.Scan(&t.Method, &t.Amount, &t.Reference); err != nil {
			return false, err
		}
		stored = append(stored, t)
	}
	if err := rows.Err(); err != nil {
		return false, err
	}
	if !sameTenders(stored, p.Tenders) {
		return false, ErrConflict
	}
	p.Tenders = stored
```

Add `func sameTenders(a, b []models.InvoicePaymentTender) bool` comparing length and each index's method + amount + reference.

- [ ] **Step 5: Run tests to verify they pass**

Run: `cd backend; go test -count=1 ./tests/repository/ -run "TestSplitTender|TestInvoice" -v` (with `TEST_DATABASE_URL`).
Expected: PASS — existing collection tests unaffected.

- [ ] **Step 6: Commit**

```bash
git add backend/internal/repository/invoice_collections.go backend/internal/repository/receipt_replay.go backend/tests/repository/split_tender_test.go
git commit -m "feat: return tender breakdown in collections and replays"
```

---

### Task 7: Frontend split-payment dialog, payload, validation

**Files:**
- Modify: `web/lib/api/workspace.ts` (`InvoiceCollectionPayload`, `InvoiceCollectionItem`)
- Modify: `web/lib/validation/schemas.ts` (`invoiceCollectionSchema`)
- Modify: `web/components/branch/invoice-collection-dialog.tsx`
- Test: `web/tests/split-tender.test.ts`

**Interfaces:**
- Consumes: existing `compareAmounts`, `addDecimalStrings`-family helpers, `CustomSelect`.
- Produces:
  - `InvoiceCollectionPayload.tenders?: { payment_method: "cash" | "bank_transfer" | "card"; amount: string; reference: string }[]`; `payment_method` becomes optional.
  - `InvoiceCollectionItem.tenders?: { payment_method: string; amount: string; reference: string }[]`.
  - `invoiceCollectionSchema` requires exactly one of single-method or ≥2 tenders; when tenders are present each is 2dp > 0 and they sum to `amount`.

- [ ] **Step 1: Write the failing test**

Create `web/tests/split-tender.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { invoiceCollectionSchema } from "@/lib/validation/schemas";

const base = { payment_date: "2026-01-01", notes: "" };

it("accepts a split whose tenders sum to the amount", () => {
  const r = invoiceCollectionSchema.safeParse({ ...base, amount: "100.00", reference: "", tenders: [
    { payment_method: "cash", amount: "60.00", reference: "" },
    { payment_method: "card", amount: "40.00", reference: "POS 4242" },
  ]});
  expect(r.success).toBe(true);
});

it("rejects a split whose tenders do not sum to the amount", () => {
  const r = invoiceCollectionSchema.safeParse({ ...base, amount: "100.00", reference: "", tenders: [
    { payment_method: "cash", amount: "60.00", reference: "" },
    { payment_method: "card", amount: "30.00", reference: "" },
  ]});
  expect(r.success).toBe(false);
});

it("still accepts a legacy single-method collection", () => {
  expect(invoiceCollectionSchema.safeParse({ ...base, amount: "50.00", payment_method: "cash", reference: "" }).success).toBe(true);
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd web; pnpm test -- split-tender`
Expected: FAIL — schema has no `tenders`.

- [ ] **Step 3: Extend the payload type and the schema**

In `web/lib/api/workspace.ts`, change `InvoiceCollectionPayload` to make `payment_method` optional and add:

```ts
  tenders?: {
    payment_method: "cash" | "bank_transfer" | "card";
    amount: string;
    reference: string;
  }[];
```

Add `tenders?: { payment_method: string; amount: string; reference: string }[];` to `InvoiceCollectionItem`.

In `web/lib/validation/schemas.ts`, make `payment_method` optional (`z.enum([...]).optional()`) and append to `invoiceCollectionSchema`:

```ts
.superRefine((value, ctx) => {
  const amountPattern = /^\d{1,13}(\.\d{1,2})?$/;
  if (value.tenders && value.tenders.length > 0) {
    if (value.tenders.length > 5) ctx.addIssue({ code: "custom", message: "A receipt supports at most 5 tenders.", path: ["tenders"] });
    let sum = 0;
    value.tenders.forEach((t, i) => {
      if (!amountPattern.test(t.amount) || !/[1-9]/.test(t.amount)) ctx.addIssue({ code: "custom", message: "Each tender needs a positive amount with up to two decimals.", path: ["tenders", i, "amount"] });
      else sum += Number(t.amount);
    });
    if (Math.abs(sum - Number(value.amount)) > 0.0001) ctx.addIssue({ code: "custom", message: "Tender amounts must add up to the collection amount.", path: ["tenders"] });
  } else if (!value.payment_method) {
    ctx.addIssue({ code: "custom", message: "Choose a payment method.", path: ["payment_method"] });
  }
})
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd web; pnpm test -- split-tender` and `cd web; pnpm type-check`.
Expected: PASS, type-check clean.

- [ ] **Step 5: Add the Split-payment toggle to the dialog**

In `web/components/branch/invoice-collection-dialog.tsx`:
1. Add `const [splitMode, setSplitMode] = useState(false)` and `const [tenders, setTenders] = useState([{ key: 0, payment_method: "cash", amount: "", reference: "" }, { key: 1, payment_method: "bank_transfer", amount: "", reference: "" }])` with a `seq` ref for keys.
2. Render a toggle button (`Split payment`) above the method row. When off, keep the existing single-method `CustomSelect`. When on, render the repeatable tender rows — each a `CustomSelect` (Cash / Bank transfer / Card), an amount `Input`, a reference `Input`, and an add/remove row control. Card tenders use the existing `cardNetwork`/`cardLast4`/`cardAuthCode` fields and compose the tender reference exactly as the single-method path does today.
3. In the footer, when `splitMode`, compute `Σ tenders` with `addDecimalStrings` and show it beside the collection amount; block submit (`disabled` or a field error) until they are equal.
4. In `submit`, when `splitMode` pass `tenders` (with composed card references) and omit `payment_method`; otherwise pass the single method as today. Keep the `compareAmounts(amount, available) > 0` guard.
5. In the collections `columns`, render the Method cell as `Mixed` when `row.original.payment_method === "mixed"`, and (optionally) list the tender breakdown from `row.original.tenders`.

- [ ] **Step 6: Run tests and type-check, then rebuild the web container**

Run: `cd web; pnpm test; pnpm type-check; pnpm build`
Then from the repo root: `docker compose --profile full up -d --build web`.
Expected: PASS; `localhost:3000` serves the split-payment dialog.

- [ ] **Step 7: Commit**

```bash
git add web/lib/api/workspace.ts web/lib/validation/schemas.ts web/components/branch/invoice-collection-dialog.tsx web/tests/split-tender.test.ts
git commit -m "feat: split-payment collection dialog"
```

---

### Task 8: Docs note and full verification

**Files:**
- Modify: `docs/dev-docs/spec-vs-implementation.md`

**Interfaces:**
- Consumes: everything above.
- Produces: a recorded note that `invoice_payment_requests.payment_method` may now be `mixed` and that the tenders table is authoritative for method data.

- [ ] **Step 1: Record the behaviour change**

In `docs/dev-docs/spec-vs-implementation.md`, add an entry describing: one collection may now carry 1-5 tenders across `cash`/`bank_transfer`/`card`; the parent `payment_method` becomes `mixed` for multi-leg receipts; `invoice_payment_tenders` is the source of truth for per-method amounts, and the daily-close cash guard reads it.

- [ ] **Step 2: Full verification**

Run, each expected to pass:

```bash
cd backend; go build ./...; go vet ./...
cd backend; go test -count=1 ./tests/...           # with TEST_DATABASE_URL set
cd web; pnpm type-check
cd web; pnpm test
cd web; pnpm build
```

Then rebuild the local stack: `docker compose --profile full up -d --build` and `docker compose --profile full ps`.

- [ ] **Step 3: Commit**

```bash
git add docs/dev-docs/spec-vs-implementation.md
git commit -m "docs: record split-tender collection behaviour"
```

## Self-Review

- **Spec coverage:** multiple methods in one receipt (Tasks 3, 5, 7), tenders child table + backfill (Task 1), one AR credit + one debit per tender (Task 3), book chosen by cash presence and cash-day lock on any cash leg (Tasks 3-4), legacy single-method back-compat (Tasks 2, 5), collections history breakdown + `Mixed` (Tasks 6-7), validation (Tasks 2, 7). Non-goals (cheque accounting, per-tender approval, other methods) untouched.
- **Type consistency:** `models.InvoicePaymentTender` field names (`Method`/`Amount`/`Reference`) are used identically in Tasks 1-6; the frontend JSON key is `payment_method` (the struct tag), matching Tasks 5-7; `NormalizeTenders(amount, method, tenders)` signature matches its call site in Task 5.
- **Proportion:** ~8 tasks across DB, 4 backend files, and 3 frontend files; only the tender-normalization body (Task 2) and the journal-insert restructure (Task 3) carry full code, because the signatures and tests alone do not determine them.
