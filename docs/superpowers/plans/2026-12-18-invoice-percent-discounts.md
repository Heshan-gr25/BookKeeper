# Invoice Percent Discounts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add percentage discounts to invoices — per line item and invoice-wide — with VAT computed on the discounted net, persisted to the DB and surfaced in the API, PDF, invoice list and New Invoice screen.

**Architecture:** A single pure function `service.ComputeInvoiceTotals` owns the whole money algorithm (line %, invoice %, proportional distribution with residue to the last line, tax on the discounted net, governance cap). `WorkspaceService.CreateInvoice` reads the effective governance policy for `max_discount_percent`, calls it, and hands the computed `models.InvoiceTotals` to `WorkspaceRepository.CreateInvoice`, which persists the new columns. The frontend mirrors the same algorithm in integer-cent math for a live preview.

**Tech Stack:** Go 1.22+, pgx, Goose migrations, shopspring/decimal; Next.js 14, TypeScript, TanStack Query, integer-cent arithmetic in `web/features/workspace/branch-books.ts`.

**Spec:** `docs/dev-docs/2026-12-18-invoice-percent-discounts-design.md`

## Global Constraints

- Money is `shopspring/decimal`, 2dp, never float. Rounding is half-up (`decimal.Round(2)`).
- Every table carries `tenant_id`; queries run inside `db.WithTenantTx(...)`.
- Layering: handler → service → repository → models. No SQL in handlers.
- Goose migrations need `-- +goose Up`/`-- +goose Down`; wrap `$$ ... $$` bodies in `-- +goose StatementBegin`/`-- +goose StatementEnd`.
- DB invariants that must hold after every insert (existing triggers/checks — do not weaken):
  - `invoices.total_amount = subtotal + tax_amount` (migration `008`).
  - Deferred trigger `assert_invoice_totals`: `invoices.subtotal = SUM(invoice_line_items.line_total)` and `invoices.tax_amount = SUM(invoice_line_items.tax_amount)`.
  - `invoice_line_items.line_total = round(quantity * unit_price, 2) - discount_amount` (with `tax_inclusive = FALSE`), and `discount_amount <= round(quantity * unit_price, 2)`.
- Backend tests live in `backend/tests/`; frontend tests in `web/tests/`. Never alongside source.
- Do not edit `docs/01.*`–`docs/06.*`; record behaviour changes in `docs/dev-docs/`.
- Go error surface: `HandleServiceError` in `backend/internal/api/handler/auth_handler.go` maps `service.ErrInvalidInput`/`models.ErrInvalidInvoice` → 400.
- Git: work on a task branch off `origin/develop`; commit per task; no push/merge without explicit authorization.

## Review Focus

- **Over-cap discount entered** (line % or invoice % > the business `max_discount_percent`) — must be rejected with a 400 that names the cap, not silently accepted, not routed to approval.
- **Invoice-level % with mixed tax-rate lines** — the invoice discount must be distributed proportionally to each line's post-line-discount net so each line's VAT stays correct; totals must still satisfy the DB trigger and `total = subtotal + tax`.
- **Rounding residue** where the proportional shares do not sum exactly to the invoice discount — the last line must absorb the residue so `Σ line_total = subtotal`; never a negative line total.
- **All discount fields blank / zero** — an invoice created without any discount must be byte-identical to today's output (back-compat).
- **Invoice-level % with `S = 0`** (every line fully discounted by its own line %) — must not divide by zero.

---

### Task 1: Schema migration + model fields

**Files:**
- Create: `backend/internal/database/migrations/054_invoice_discounts.sql`
- Modify: `backend/internal/models/workspace.go`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - Columns `invoices.discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0`, `invoices.discount_amount NUMERIC(15,2) NOT NULL DEFAULT 0`, `invoice_line_items.discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0`.
  - `models.CreateInvoiceLineInput.DiscountPercent string`, `models.CreateInvoiceInput.DiscountPercent string`, `models.InvoiceTotals` (struct below), `models.WorkspaceInvoice.DiscountAmount string` and `models.WorkspaceInvoice.DiscountPercent string`.

- [ ] **Step 1: Write the Up/Down migration**

```sql
-- +goose Up
ALTER TABLE invoices
    ADD COLUMN discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0
        CHECK (discount_percent >= 0 AND discount_percent <= 100),
    ADD COLUMN discount_amount NUMERIC(15,2) NOT NULL DEFAULT 0
        CHECK (discount_amount >= 0);

ALTER TABLE invoice_line_items
    ADD COLUMN discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0
        CHECK (discount_percent >= 0 AND discount_percent <= 100);

-- +goose Down
ALTER TABLE invoice_line_items DROP COLUMN discount_percent;
ALTER TABLE invoices DROP COLUMN discount_amount, DROP COLUMN discount_percent;
```

Save at `backend/internal/database/migrations/054_invoice_discounts.sql`.

- [ ] **Step 2: Extend the models**

In `backend/internal/models/workspace.go` add `DiscountPercent string \`json:"discount_percent"\`` to `CreateInvoiceLineInput` and to `CreateInvoiceInput`, and add to `WorkspaceInvoice`:

```go
DiscountAmount  string `json:"discount_amount"`
DiscountPercent string `json:"discount_percent"`
```

Add this new type next to `CreateInvoiceInput`:

```go
// InvoiceTotals is the server-computed money for a new invoice, as 2dp strings.
type InvoiceTotals struct {
	Subtotal             string   `json:"subtotal"`
	TaxAmount            string   `json:"tax_amount"`
	TotalAmount          string   `json:"total_amount"`
	DiscountAmount       string   `json:"discount_amount"`
	DiscountPercent      string   `json:"discount_percent"`
	LineTotals           []string `json:"line_totals"`
	LineTaxes            []string `json:"line_taxes"`
	LineDiscounts        []string `json:"line_discounts"`
	LineDiscountPercents []string `json:"line_discount_percents"`
}
```

- [ ] **Step 3: Apply the migration to the local database**

Run: `cd backend; go run ./cmd/migrate`
Expected: exits 0; the three columns exist (verify with `psql`/`docker compose exec db psql -c "\d invoices"` if unsure).

- [ ] **Step 4: Compile**

Run: `cd backend; go build ./...`
Expected: success.

- [ ] **Step 5: Commit**

```bash
git add backend/internal/database/migrations/054_invoice_discounts.sql backend/internal/models/workspace.go
git commit -m "feat: add invoice discount columns and models"
```

---

### Task 2: `ComputeInvoiceTotals` pure function

**Files:**
- Create: `backend/internal/service/invoice_totals.go`
- Modify: `backend/internal/service/auth_service.go` (add `ErrDiscountExceedsCap` to the existing `var (...)` error block that defines `ErrInvalidInput`)
- Modify: `backend/internal/api/handler/auth_handler.go` (map the new error to 400)
- Test: `backend/tests/service/invoice_discount_calc_test.go`

**Interfaces:**
- Consumes: `models.CreateInvoiceInput`, `models.InvoiceTotals`, `models.ErrInvalidInvoice` (from Task 1).
- Produces:
  - `func ComputeInvoiceTotals(in models.CreateInvoiceInput, maxDiscountPercent decimal.Decimal) (models.InvoiceTotals, error)`
  - `var ErrDiscountExceedsCap = errors.New("discount exceeds the maximum allowed for this business")`

- [ ] **Step 1: Write the failing tests**

Create `backend/tests/service/invoice_discount_calc_test.go` (`package service_test`) importing `.../internal/service` and `.../internal/models`. Use `decimal.RequireFromString("5")` as the cap unless noted. Assertions compare `models.InvoiceTotals` fields as strings.

```go
func TestComputeInvoiceTotalsLineDiscountTaxesNet(t *testing.T) {
	in := models.CreateInvoiceInput{Lines: []models.CreateInvoiceLineInput{
		{Description: "A", Quantity: "2", UnitPrice: "100.00", TaxRate: "15", DiscountPercent: "10"},
	}}
	got, err := service.ComputeInvoiceTotals(in, decimal.RequireFromString("5"))
	if err == nil { t.Fatal("10% line discount must exceed the 5% cap") }
	if !errors.Is(err, service.ErrDiscountExceedsCap) { t.Fatalf("want ErrDiscountExceedsCap, got %v", err) }

	in.Lines[0].DiscountPercent = "5"
	got, err = service.ComputeInvoiceTotals(in, decimal.RequireFromString("5"))
	if err != nil { t.Fatal(err) }
	// gross 200.00, line disc 10.00, net 190.00, tax 28.50
	if got.Subtotal != "190.00" || got.DiscountAmount != "10.00" || got.TaxAmount != "28.50" || got.TotalAmount != "218.50" {
		t.Fatalf("totals %+v", got)
	}
}

func TestComputeInvoiceTotalsInvoiceDiscountDistributionResidue(t *testing.T) {
	in := models.CreateInvoiceInput{DiscountPercent: "5", Lines: []models.CreateInvoiceLineInput{
		{Description: "A", Quantity: "1", UnitPrice: "100.00", TaxRate: "0"},
		{Description: "B", Quantity: "1", UnitPrice: "100.00", TaxRate: "0"},
		{Description: "C", Quantity: "1", UnitPrice: "100.00", TaxRate: "0"},
	}}
	got, err := service.ComputeInvoiceTotals(in, decimal.RequireFromString("100"))
	if err != nil { t.Fatal(err) }
	// S=300, invoice disc=15.00 distributed 5/5/5; subtotal 285, no tax
	if got.Subtotal != "285.00" || got.DiscountAmount != "15.00" || got.TotalAmount != "285.00" {
		t.Fatalf("totals %+v", got)
	}
	sum := decimal.Zero
	for _, l := range got.LineDiscounts { sum = sum.Add(decimal.RequireFromString(l)) }
	if !sum.Equal(decimal.RequireFromString("15.00")) { t.Fatalf("line discounts %v do not sum to invoice discount", got.LineDiscounts) }
}

func TestComputeInvoiceTotalsZeroDiscountBackCompat(t *testing.T) {
	in := models.CreateInvoiceInput{Lines: []models.CreateInvoiceLineInput{
		{Description: "A", Quantity: "3", UnitPrice: "10.00", TaxRate: "15"},
	}}
	got, err := service.ComputeInvoiceTotals(in, decimal.RequireFromString("5"))
	if err != nil { t.Fatal(err) }
	// gross 30.00 taxed at 15% => 4.50; matches today's undiscounted output
	if got.Subtotal != "30.00" || got.DiscountAmount != "0.00" || got.TaxAmount != "4.50" || got.TotalAmount != "34.50" {
		t.Fatalf("totals %+v", got)
	}
}

func TestComputeInvoiceTotalsInvoicePercentOnZeroNet(t *testing.T) {
	in := models.CreateInvoiceInput{DiscountPercent: "100", Lines: []models.CreateInvoiceLineInput{
		{Description: "A", Quantity: "1", UnitPrice: "100.00", TaxRate: "0", DiscountPercent: "0"},
	}}
	got, err := service.ComputeInvoiceTotals(in, decimal.RequireFromString("100"))
	if err != nil { t.Fatal(err) }
	if got.Subtotal != "0.00" { t.Fatalf("want 0.00 net, got %s", got.Subtotal) }
}
```

(Note: `TestComputeInvoiceTotalsInvoicePercentOnZeroNet` exercises the design's "invoice % with underivable net" branch; the line net is 100 so this specific case is a positive-net distribution — keep it, but also add a case where the only line has `DiscountPercent:"100"` and invoice `DiscountPercent:"50"` asserting `S=0` yields `DiscountAmount` equal to the line discount with no divide-by-zero.)

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd backend; go test -count=1 ./tests/service/ -run TestComputeInvoiceTotals -v`
Expected: FAIL — `undefined: service.ComputeInvoiceTotals`.

- [ ] **Step 3: Implement `ComputeInvoiceTotals`**

Create `backend/internal/service/invoice_totals.go`:

```go
package service

import (
	"strings"

	"github.com/shopspring/decimal"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
)

var hundred = decimal.NewFromInt(100)

// ComputeInvoiceTotals computes the discounted, taxed totals for a new invoice.
// maxDiscountPercent caps both per-line and invoice-level discount percentages.
func ComputeInvoiceTotals(in models.CreateInvoiceInput, maxDiscountPercent decimal.Decimal) (models.InvoiceTotals, error) {
	n := len(in.Lines)
	out := models.InvoiceTotals{
		LineTotals: make([]string, n), LineTaxes: make([]string, n),
		LineDiscounts: make([]string, n), LineDiscountPercents: make([]string, n),
	}
	linePct := make([]decimal.Decimal, n)
	lineRate := make([]decimal.Decimal, n)
	lineGross := make([]decimal.Decimal, n)
	lineNet := make([]decimal.Decimal, n)
	netSum := decimal.Zero

	for i, line := range in.Lines {
		if strings.TrimSpace(line.Description) == "" {
			return out, models.ErrInvalidInvoice
		}
		qty, err := decimal.NewFromString(strings.TrimSpace(line.Quantity))
		if err != nil || !qty.IsPositive() {
			return out, models.ErrInvalidInvoice
		}
		price, err := decimal.NewFromString(strings.TrimSpace(line.UnitPrice))
		if err != nil || price.IsNegative() {
			return out, models.ErrInvalidInvoice
		}
		rate := decimal.Zero
		if strings.TrimSpace(line.TaxRate) != "" {
			if rate, err = decimal.NewFromString(strings.TrimSpace(line.TaxRate)); err != nil || rate.IsNegative() {
				return out, models.ErrInvalidInvoice
			}
		}
		pct, err := parsePercent(line.DiscountPercent)
		if err != nil {
			return out, err
		}
		if err := checkCap(pct, maxDiscountPercent); err != nil {
			return out, err
		}
		gross := qty.Mul(price).Round(2)
		disc := percentOf(gross, pct)
		linePct[i], lineRate[i], lineGross[i] = pct, rate, gross
		lineNet[i] = gross.Sub(disc)
		netSum = netSum.Add(lineNet[i])
	}

	invoicePct, err := parsePercent(in.DiscountPercent)
	if err != nil {
		return out, err
	}
	if err := checkCap(invoicePct, maxDiscountPercent); err != nil {
		return out, err
	}
	invoiceDisc := decimal.Zero
	if netSum.IsPositive() {
		invoiceDisc = percentOf(netSum, invoicePct)
	}

	shares := distributeProportional(lineNet, netSum, invoiceDisc, n)

	subtotal, tax, discount := decimal.Zero, decimal.Zero, decimal.Zero
	for i := range in.Lines {
		finalNet := lineNet[i].Sub(shares[i])
		if finalNet.IsNegative() {
			return out, models.ErrInvalidInvoice
		}
		lineDisc := lineGross[i].Sub(finalNet)
		lineTax := percentOf(finalNet, lineRate[i])
		subtotal = subtotal.Add(finalNet)
		tax = tax.Add(lineTax)
		discount = discount.Add(lineDisc)
		out.LineTotals[i] = finalNet.StringFixed(2)
		out.LineTaxes[i] = lineTax.StringFixed(2)
		out.LineDiscounts[i] = lineDisc.StringFixed(2)
		out.LineDiscountPercents[i] = linePct[i].StringFixed(2)
	}
	if !subtotal.Add(tax).IsPositive() {
		return out, models.ErrInvalidInvoice
	}
	out.Subtotal = subtotal.StringFixed(2)
	out.TaxAmount = tax.StringFixed(2)
	out.TotalAmount = subtotal.Add(tax).StringFixed(2)
	out.DiscountAmount = discount.StringFixed(2)
	out.DiscountPercent = invoicePct.StringFixed(2)
	return out, nil
}

func parsePercent(raw string) (decimal.Decimal, error) {
	if strings.TrimSpace(raw) == "" {
		return decimal.Zero, nil
	}
	pct, err := decimal.NewFromString(strings.TrimSpace(raw))
	if err != nil || pct.IsNegative() || pct.GreaterThan(hundred) {
		return decimal.Zero, models.ErrInvalidInvoice
	}
	return pct, nil
}

func checkCap(pct, cap decimal.Decimal) error {
	if pct.GreaterThan(cap) {
		return fmt.Errorf("%w: %s%% exceeds the business maximum of %s%%", ErrDiscountExceedsCap, pct.StringFixed(2), cap.StringFixed(2))
	}
	return nil
}

// percentOf returns round(value * pct / 100, 2).
func percentOf(value, pct decimal.Decimal) decimal.Decimal {
	if pct.IsZero() || !value.IsPositive() {
		return decimal.Zero
	}
	return value.Mul(pct).Div(hundred).Round(2)
}

// distributeProportional splits discount across lines in proportion to each
// line's net; all but the last are rounded, the last absorbs the residue.
func distributeProportional(nets []decimal.Decimal, sum, discount decimal.Decimal, n int) []decimal.Decimal {
	shares := make([]decimal.Decimal, n)
	if n == 0 || !discount.IsPositive() || !sum.IsPositive() {
		return shares
	}
	assigned := decimal.Zero
	for i := 0; i < n; i++ {
		if i == n-1 {
			shares[i] = discount.Sub(assigned)
			break
		}
		share := nets[i].Mul(discount).Div(sum).Round(2)
		if share.GreaterThan(nets[i]) {
			share = nets[i]
		}
		shares[i] = share
		assigned = assigned.Add(share)
	}
	if shares[n-1].IsNegative() {
		shares[n-1] = decimal.Zero
	}
	return shares
}
```

Add `"fmt"` to the import block.

- [ ] **Step 4: Register the error and map it to 400**

In `backend/internal/service/auth_service.go`, add to the `var (...)` block containing `ErrInvalidInput`:

```go
	ErrDiscountExceedsCap = errors.New("discount exceeds the maximum allowed for this business")
```

In `backend/internal/api/handler/auth_handler.go`, add `errors.Is(err, service.ErrDiscountExceedsCap),` to the first `case` group of `HandleServiceError` (the one that writes `http.StatusBadRequest`).

- [ ] **Step 5: Run tests to verify they pass**

Run: `cd backend; go test -count=1 ./tests/service/ -run TestComputeInvoiceTotals -v`
Expected: PASS. Also run `cd backend; go vet ./...` → no issues.

- [ ] **Step 6: Commit**

```bash
git add backend/internal/service/invoice_totals.go backend/internal/service/auth_service.go backend/internal/api/handler/auth_handler.go backend/tests/service/invoice_discount_calc_test.go
git commit -m "feat: compute discounted invoice totals with governance cap"
```

---

### Task 3: Persist discounts on invoice creation

**Files:**
- Modify: `backend/internal/service/workspace_service.go` (`CreateInvoice`, lines ~223-286)
- Modify: `backend/internal/repository/workspace_repo.go` (`CreateInvoice`, lines ~782-843)
- Test: `backend/tests/repository/invoice_discounts_test.go`

**Interfaces:**
- Consumes: `service.ComputeInvoiceTotals`, `models.InvoiceTotals` (Task 2); `s.repo.GetEffectiveGovernancePolicy` (existing).
- Produces: `WorkspaceRepository.CreateInvoice(ctx, tenantID, actorID uuid.UUID, in models.CreateInvoiceInput, totals models.InvoiceTotals) (*models.WorkspaceInvoice, error)` — replaces the old positional-signature method.

- [ ] **Step 1: Write the failing repository test**

Create `backend/tests/repository/invoice_discounts_test.go` (`package repository_test`). Reuse `collectionFixture(t)` and `service.NewWorkspaceService(repository.NewWorkspaceRepository(db))`.

```go
func TestCreateInvoicePersistsInvoiceLevelDiscount(t *testing.T) {
	db, f, customer := collectionFixture(t)
	ctx := context.Background()
	svc := service.NewWorkspaceService(repository.NewWorkspaceRepository(db))
	in := models.CreateInvoiceInput{
		CustomerID: customer.ID, InvoiceType: "credit", DiscountPercent: "5",
		DueDate: models.ColomboBusinessDate(time.Now()),
		Lines: []models.CreateInvoiceLineInput{
			{Description: "A", Quantity: "1", UnitPrice: "100.00", TaxRate: "0"},
		},
	}
	inv, err := svc.CreateInvoice(ctx, f.tenantID, f.creatorID, in)
	if err != nil { t.Fatal(err) }
	if inv.TotalAmount != "95.00" { t.Fatalf("total %s", inv.TotalAmount) }
	var pct, amount, sub, tax string
	if err := db.Pool.QueryRow(ctx, `SELECT discount_percent::text, discount_amount::text, subtotal::text, tax_amount::text FROM invoices WHERE tenant_id=$1 AND id=$2`, f.tenantID, inv.ID).
		Scan(&pct, &amount, &sub, &tax); err != nil { t.Fatal(err) }
	if pct != "5.00" || amount != "5.00" || sub != "95.00" || tax != "0.00" { t.Fatalf("persisted pct=%s amount=%s sub=%s tax=%s", pct, amount, sub, tax) }
	var lineDisc string
	if err := db.Pool.QueryRow(ctx, `SELECT discount_amount::text FROM invoice_line_items WHERE tenant_id=$1 AND invoice_id=$2`, f.tenantID, inv.ID).Scan(&lineDisc); err != nil { t.Fatal(err) }
	if lineDisc != "5.00" { t.Fatalf("line discount %s", lineDisc) }
}
```

Add a companion assertion in the same test (or a second test) that a discount above the business cap fails with `service.ErrDiscountExceedsCap`.

- [ ] **Step 2: Run to verify it fails**

Run: `cd backend; $env:TEST_DATABASE_URL="<local test dsn>"; go test -count=1 ./tests/repository/ -run TestCreateInvoicePersistsInvoiceLevelDiscount -v`
Expected: FAIL (compile error from the changed signature, or mismatch). `TEST_DATABASE_URL` is required; tests skip without it.

- [ ] **Step 3: Rewrite `WorkspaceService.CreateInvoice`**

Keep the date/type normalization and the `ErrInvalidInput` guards for `tenantID/actorID/CustomerID/DueDate/lines`. Replace the totals loop (lines ~249-285) with:

```go
	policy, err := s.repo.GetEffectiveGovernancePolicy(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	maxDiscount := decimal.NewFromInt(5)
	if policy != nil && strings.TrimSpace(policy.MaxDiscountPercent) != "" {
		if parsed, parseErr := decimal.NewFromString(strings.TrimSpace(policy.MaxDiscountPercent)); parseErr == nil {
			maxDiscount = parsed
		}
	}
	totals, err := ComputeInvoiceTotals(in, maxDiscount)
	if err != nil {
		return nil, err
	}
	return s.repo.CreateInvoice(ctx, tenantID, actorID, in, totals)
```

Remove the now-unused `hundred` local and the per-line loop. `decimal`, `strings` remain imported.

- [ ] **Step 4: Update `WorkspaceRepository.CreateInvoice`**

Change the signature to:

```go
func (r *WorkspaceRepository) CreateInvoice(
	ctx context.Context,
	tenantID, actorID uuid.UUID,
	in models.CreateInvoiceInput,
	totals models.InvoiceTotals,
) (*models.WorkspaceInvoice, error) {
```

Inside the tenant tx, use `totals.TotalAmount` in place of `totalAmount` for the credit check: `total, err := decimal.NewFromString(totals.TotalAmount)`. Extend the `invoices` INSERT to write and return the discount columns:

```sql
INSERT INTO invoices (id, tenant_id, invoice_number, customer_id, invoice_date, due_date, status, subtotal, tax_amount, total_amount, discount_percent, discount_amount, paid_amount, created_by, invoice_type)
VALUES ($1, $2, $3, $4, $5::date, $6::date, 'draft', $7::numeric(15,2), $8::numeric(15,2), $9::numeric(15,2), $10::numeric(5,2), $11::numeric(15,2), 0, $12, $13)
RETURNING id, invoice_number, to_char(invoice_date,'YYYY-MM-DD'), to_char(due_date,'YYYY-MM-DD'), status, total_amount::text, paid_amount::text, discount_amount::text
```

with args `invID, tenantID, invoiceNumber, in.CustomerID, in.InvoiceDate, in.DueDate, totals.Subtotal, totals.TaxAmount, totals.TotalAmount, totals.DiscountPercent, totals.DiscountAmount, actorID, in.InvoiceType`, and scan the extra `&created.DiscountAmount`. Set `created.DiscountPercent = totals.DiscountPercent`.

Change the per-line INSERT to write the new columns:

```sql
INSERT INTO invoice_line_items (id, tenant_id, invoice_id, item_description, quantity, unit_price, discount_percent, discount_amount, line_total, tax_rate, tax_amount, sort_order)
VALUES ($1, $2, $3, $4, $5::numeric(15,2), $6::numeric(15,2), $7::numeric(5,2), $8::numeric(15,2), $9::numeric(15,2), $10::numeric(5,2), $11::numeric(15,2), $12)
```

with args `uuid.New(), tenantID, invID, line.Description, line.Quantity, line.UnitPrice, totals.LineDiscountPercents[i], totals.LineDiscounts[i], totals.LineTotals[i], taxRate, totals.LineTaxes[i], i`.

- [ ] **Step 5: Run tests to verify they pass**

Run: `cd backend; go test -count=1 ./tests/repository/ -run TestCreateInvoicePersistsInvoiceLevelDiscount -v` (with `TEST_DATABASE_URL`).
Expected: PASS. Then `cd backend; go build ./...` and `go vet ./...` → clean.

- [ ] **Step 6: Commit**

```bash
git add backend/internal/service/workspace_service.go backend/internal/repository/workspace_repo.go backend/tests/repository/invoice_discounts_test.go
git commit -m "feat: persist invoice and line discounts on create"
```

---

### Task 4: Read path — invoice list, PDF data, PDF rendering

**Files:**
- Modify: `backend/internal/repository/workspace_repo.go` (`ListInvoices` ~166-220; `GetInvoicePDFData` ~1069-1126)
- Modify: `backend/internal/service/workspace_service.go` (`GenerateInvoicePDF` ~296-328)
- Modify: `backend/internal/utils/invoice_pdf.go`
- Test: `backend/tests/repository/invoice_discounts_test.go` (extend), `backend/tests/utils/invoice_pdf_test.go` (create if absent)

**Interfaces:**
- Consumes: `models.WorkspaceInvoice.DiscountAmount` (Task 1).
- Produces: `models.WorkspaceInvoice.DiscountAmount` populated by `ListInvoices`; `utils.InvoicePDFData.DiscountAmount string`; the PDF summary renders Subtotal/Discount/Tax/Total.

- [ ] **Step 1: Write the failing test**

Extend `backend/tests/repository/invoice_discounts_test.go`: after creating the discounted invoice in Task 3's test, call `r.ListInvoices(ctx, f.tenantID, models.PageParams{Limit: 20})` and assert the created invoice's `DiscountAmount == "5.00"`.

- [ ] **Step 2: Run to verify it fails**

Run: `cd backend; go test -count=1 ./tests/repository/ -run TestCreateInvoicePersistsInvoiceLevelDiscount -v`
Expected: FAIL — `DiscountAmount` is `""`.

- [ ] **Step 3: Add `discount_amount` to `ListInvoices`**

In the `WITH reserved AS (...)` query, append `, i.discount_amount::text` to the `SELECT` column list and add `&item.DiscountAmount` to the `rows.Scan(...)` call, in the same order.

- [ ] **Step 4: Add discount to PDF data + rendering**

In `GetInvoicePDFData`, change the invoice-head `SELECT` to also return `i.discount_amount::text` and scan it into `inv.DiscountAmount`. Keep the line query as-is.

In `utils/invoice_pdf.go` add `DiscountAmount string` to `InvoicePDFData`, and in the summary block render a `Discount` row when `DiscountAmount` is non-empty and not `"0.00"`, between Subtotal and Tax. In `WorkspaceService.GenerateInvoicePDF`, pass `DiscountAmount: inv.DiscountAmount`.

- [ ] **Step 5: Run tests to verify they pass**

Run: `cd backend; go test -count=1 ./tests/repository/ -run TestCreateInvoicePersistsInvoiceLevelDiscount -v` and `cd backend; go test -count=1 ./tests/utils/... -v`; `go build ./...`.
Expected: PASS, plus PDF tests green.

- [ ] **Step 6: Commit**

```bash
git add backend/internal/repository/workspace_repo.go backend/internal/service/workspace_service.go backend/internal/utils/invoice_pdf.go backend/tests/
git commit -m "feat: expose invoice discounts in list and PDF"
```

---

### Task 5: Frontend cents totals/distribution helper

**Files:**
- Modify: `web/features/workspace/branch-books.ts`
- Test: `web/tests/invoice-totals.test.ts`

**Interfaces:**
- Consumes: existing `decimalToCents`, `centsMultiply`, `centsAdd`, `centsSubtract`, `centsCompare`, `centsForTax`, `taxPercentToBasisPoints`.
- Produces:

```ts
export type InvoiceLineTotalsInput = { quantity: string; unit_price: string; tax_rate: string; discount_percent: string };
export type InvoiceTotalsResult = {
  subtotalCents: string; discountCents: string; taxCents: string; totalCents: string; lineDiscountCents: string[];
};
export function centsDivideRound(numerator: string, denominator: string): string;
export function computeInvoiceTotalsCents(lines: InvoiceLineTotalsInput[], invoiceDiscountPercent: string): InvoiceTotalsResult;
```

- [ ] **Step 1: Write the failing test**

Create `web/tests/invoice-totals.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { computeInvoiceTotalsCents, centsToDecimal } from "@/features/workspace/branch-books";

describe("computeInvoiceTotalsCents", () => {
  it("taxes the discounted line net", () => {
    const t = computeInvoiceTotalsCents([{ quantity: "2", unit_price: "100.00", tax_rate: "15", discount_percent: "5" }], "0");
    expect(centsToDecimal(t.subtotalCents)).toBe("190.00");
    expect(centsToDecimal(t.discountCents)).toBe("10.00");
    expect(centsToDecimal(t.taxCents)).toBe("28.50");
    expect(centsToDecimal(t.totalCents)).toBe("218.50");
  });
  it("distributes the invoice discount with the last line absorbing residue", () => {
    const lines = ["100.00", "100.00", "100.00"].map((unit_price) => ({ quantity: "1", unit_price, tax_rate: "0", discount_percent: "0" }));
    const t = computeInvoiceTotalsCents(lines, "5");
    expect(centsToDecimal(t.subtotalCents)).toBe("285.00");
    expect(t.lineDiscountCents.map(centsToDecimal)).toEqual(["5.00", "5.00", "5.00"]);
    expect(centsToDecimal(t.discountCents)).toBe("15.00");
  });
  it("matches today's output when no discount is entered", () => {
    const t = computeInvoiceTotalsCents([{ quantity: "3", unit_price: "10.00", tax_rate: "15", discount_percent: "0" }], "0");
    expect(centsToDecimal(t.totalCents)).toBe("34.50");
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd web; pnpm test -- invoice-totals`
Expected: FAIL — `computeInvoiceTotalsCents` is not exported.

- [ ] **Step 3: Implement the helper**

Add `centsDivideRound` (generalizes the long-division in `centsForTax` for any denominator) and `computeInvoiceTotalsCents` to `web/features/workspace/branch-books.ts`:

```ts
export function centsDivideRound(numerator: string, denominator: string): string {
  const divisor = stripLeadingZeros(denominator);
  if (divisor === "0") return "0";
  const dividend = stripLeadingZeros(numerator);
  let quotient = "";
  let remainder = "0";
  for (let i = 0; i < dividend.length; i++) {
    const combined = stripLeadingZeros(remainder + dividend[i]);
    let digit = 0;
    let candidate = combined;
    while (compareDecimalStrings(candidate, divisor) >= 0) {
      candidate = centsSubtract(candidate, divisor);
      digit++;
    }
    quotient += String(digit);
    remainder = candidate;
  }
  quotient = stripLeadingZeros(quotient);
  if (compareDecimalStrings(centsMultiply(remainder, "2"), divisor) >= 0) {
    quotient = centsAdd(quotient, "1");
  }
  return quotient;
}

export function computeInvoiceTotalsCents(lines: InvoiceLineTotalsInput[], invoiceDiscountPercent: string): InvoiceTotalsResult {
  const gross = lines.map((l) => centsMultiply(decimalToCents(l.unit_price), /^\d+$/.test(l.quantity) ? l.quantity : "0"));
  const lineBp = lines.map((l) => taxPercentToBasisPoints(l.discount_percent) ?? "0");
  const net = gross.map((g, i) => centsSubtract(g, centsForTax(g, lineBp[i])));
  const sum = net.reduce((acc, n) => centsAdd(acc, n), "0");
  const invoiceBp = taxPercentToBasisPoints(invoiceDiscountPercent) ?? "0";
  const invoiceDisc = centsCompare(sum, "0") > 0 ? centsForTax(sum, invoiceBp) : "0";
  const shares = net.map(() => "0");
  if (centsCompare(invoiceDisc, "0") > 0 && centsCompare(sum, "0") > 0) {
    let assigned = "0";
    for (let i = 0; i < net.length; i++) {
      if (i === net.length - 1) { shares[i] = centsSubtract(invoiceDisc, assigned); break; }
      let share = centsDivideRound(centsMultiply(net[i], invoiceDisc), sum);
      if (centsCompare(share, net[i]) > 0) share = net[i];
      shares[i] = share;
      assigned = centsAdd(assigned, share);
    }
  }
  let subtotal = "0", tax = "0", discount = "0";
  const lineDiscount = lines.map((_, i) => {
    const finalNet = centsSubtract(net[i], shares[i]);
    const rateBp = taxPercentToBasisPoints(lines[i].tax_rate) ?? "0";
    subtotal = centsAdd(subtotal, finalNet);
    tax = centsAdd(tax, centsForTax(finalNet, rateBp));
    discount = centsAdd(discount, centsSubtract(gross[i], finalNet));
    return centsSubtract(gross[i], finalNet);
  });
  return { subtotalCents: subtotal, discountCents: discount, taxCents: tax, totalCents: centsAdd(subtotal, tax), lineDiscountCents: lineDiscount };
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd web; pnpm test -- invoice-totals` and `cd web; pnpm type-check`
Expected: PASS, type-check clean.

- [ ] **Step 5: Commit**

```bash
git add web/features/workspace/branch-books.ts web/tests/invoice-totals.test.ts
git commit -m "feat: add cents invoice totals helper for discounts"
```

---

### Task 6: New Invoice screen discount inputs

**Files:**
- Modify: `web/app/(dashboard)/invoices/new/page.tsx`
- Modify: `web/lib/api/workspace.ts` (`CreateInvoicePayload`)
- Test: `web/tests/invoice-discounts-payload.test.ts`

**Interfaces:**
- Consumes: `computeInvoiceTotalsCents`, `centsToDecimal` (Task 5).
- Produces: `CreateInvoicePayload.discount_percent?: string` and `CreateInvoicePayload.lines[].discount_percent?: string`.

- [ ] **Step 1: Extend the payload type**

In `web/lib/api/workspace.ts` add `discount_percent?: string;` to `CreateInvoicePayload` and to its `lines[]` element.

- [ ] **Step 2: Write the failing test**

Create `web/tests/invoice-discounts-payload.test.ts`: assert that a payload builder (inline in the page's submit is fine; test the helper by exporting nothing new — instead assert `CreateInvoicePayload` accepts the fields via a typed object literal and that `computeInvoiceTotalsCents` drives the displayed totals). Concretely:

```ts
import { describe, expect, it } from "vitest";
import type { CreateInvoicePayload } from "@/lib/api/workspace";
import { computeInvoiceTotalsCents, centsToDecimal } from "@/features/workspace/branch-books";

it("payload carries invoice and line discount percents", () => {
  const payload: CreateInvoicePayload = {
    customer_id: "c", invoice_number: "", invoice_date: "2026-12-18", due_date: "2026-12-18", discount_percent: "5",
    lines: [{ description: "A", quantity: "1", unit_price: "100.00", tax_rate: "15", discount_percent: "0" }],
  };
  expect(payload.discount_percent).toBe("5");
  const t = computeInvoiceTotalsCents(payload.lines.map((l) => ({ quantity: l.quantity, unit_price: l.unit_price, tax_rate: l.tax_rate ?? "0", discount_percent: l.discount_percent ?? "0" })), payload.discount_percent!);
  expect(centsToDecimal(t.totalCents)).toBe("109.25");
});
```

- [ ] **Step 3: Run to verify it fails**

Run: `cd web; pnpm test -- invoice-discounts-payload`
Expected: FAIL — `discount_percent` not in `CreateInvoicePayload`.

- [ ] **Step 4: Add the state, inputs and live totals**

In `web/app/(dashboard)/invoices/new/page.tsx`:
1. Add `discount_percent: string` to `DraftInvoiceLine` (default `"0"`) and a new page-level `const [invoiceDiscountPercent, setInvoiceDiscountPercent] = useState("0")`.
2. Replace the `totals` reduce with a call to `computeInvoiceTotalsCents(lines, invoiceDiscountPercent)`; keep `financialValue(centsToDecimal(...))` for display.
3. Add a per-line `Disc %` `Input` (`inputMode="decimal"`, `step="0.01"`, `min="0"`, `max="100"`) bound to `line.discount_percent`, and add a `Disc %` column to the desktop header grid (rebalance the `grid-cols-12` spans, e.g. Item 4 / Qty 2 / Unit 2 / Tax 2 / Disc 1 / Remove 1).
4. In the totals card add an `Invoice discount %` `Input` bound to `invoiceDiscountPercent`, and show `Discount` and `Subtotal (after discount)` rows between Subtotal and Tax when `discountCents !== "0"`.
5. In `handleSubmit`, send `discount_percent: invoiceDiscountPercent` and per-line `discount_percent: line.discount_percent || "0"`; validate each is a number in `0..100`.

- [ ] **Step 5: Run tests and type-check**

Run: `cd web; pnpm test -- invoice-discounts-payload` and `cd web; pnpm type-check`
Expected: PASS, type-check clean.

- [ ] **Step 6: Commit**

```bash
git add web/lib/api/workspace.ts web/app/(dashboard)/invoices/new/page.tsx web/tests/invoice-discounts-payload.test.ts
git commit -m "feat: invoice discount inputs with live totals"
```

---

### Task 7: Invoices list Discount column, docs note, verification

**Files:**
- Modify: `web/app/(dashboard)/invoices/page.tsx`
- Modify: `web/lib/api/types.ts` (add `discount_amount` to `WorkspaceInvoiceItem`)
- Modify: `docs/dev-docs/spec-vs-implementation.md`
- Test: `web/tests/invoice-discounts-payload.test.ts` (extend if needed)

**Interfaces:**
- Consumes: `WorkspaceInvoice.discount_amount` from the API (Task 4); `financialValue`.
- Produces: a Discount column on the invoices register.

- [ ] **Step 1: Add the list column**

In `web/lib/api/types.ts` add `discount_amount?: string;` to `WorkspaceInvoiceItem`. In `web/app/(dashboard)/invoices/page.tsx` insert after the `pending_cheque_amount` column:

```tsx
{ accessorKey: "discount_amount", header: "Discount", align: "right", cell: ({ row }) => financialValue(row.original.discount_amount ?? "0") },
```

- [ ] **Step 2: Record the behaviour change**

In `docs/dev-docs/spec-vs-implementation.md` add an entry: `max_discount_percent` on the governance policy is now enforced on invoice creation (rejecting over-cap line and invoice discounts with a 400); the live create path now computes VAT on the discounted net, matching the legacy `Invoice.ValidateDraft` validator.

- [ ] **Step 3: Full verification**

Run, each expected to pass:

```bash
cd backend; go build ./...; go vet ./...
cd backend; go test -count=1 ./tests/...           # with TEST_DATABASE_URL set
cd web; pnpm type-check
cd web; pnpm test
cd web; pnpm build
```

Then rebuild the local stack per the workspace rule: `docker compose --profile full up -d --build` from the repo root, and `docker compose --profile full ps`.

- [ ] **Step 4: Commit**

```bash
git add web/app/(dashboard)/invoices/page.tsx web/lib/api/types.ts docs/dev-docs/spec-vs-implementation.md
git commit -m "feat: show invoice discount in register and document enforced cap"
```

## Self-Review

- **Spec coverage:** per-line % (Tasks 1-6), invoice-level % (Tasks 1-6), VAT on discounted net (Task 2 `percentOf(finalNet, rate)`), distribution/residue (Task 2 `distributeProportional` + Task 5 mirror), governance cap enforcement (Task 2 `checkCap` + 400 mapping), list/PDF surfacing (Task 4), New Invoice UI (Task 6), invoices-list Discount column (Task 7), tests (Tasks 2-7). Non-goals (partial payments, legacy draft path, approval workflow) are untouched.
- **Type consistency:** `models.InvoiceTotals` field names are used identically in Tasks 1-3; `CreateInvoice(ctx, tenantID, actorID, in, totals)` signature matches between the service call site (Task 3) and the repository definition; frontend `InvoiceTotalsResult` field names match between Task 5 and Tasks 6-7.
- **Proportion:** ~7 tasks for DB + 3 backend files + 4 frontend files; the only full code bodies given are the money algorithm (Task 2) and the integer-division helper (Task 5), both of which the signatures and tests alone do not determine.
