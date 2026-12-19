package repository_test

import (
	"context"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/shopspring/decimal"
)

func TestVoucherRepositoryLoadsCanonicalJournalAndInvoicePayment(t *testing.T) {
	db := connectVoucherTestDB(t)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	fixture := createVoucherFixture(t, ctx, db, true, "business-logo.png", "branch-logo.png")

	document, err := repository.NewVoucherRepository(db).GetVoucher(ctx, fixture.branchID, fixture.journalID)
	if err != nil {
		t.Fatalf("GetVoucher() error = %v", err)
	}
	if document.ID != fixture.journalID || document.TenantID != fixture.branchID {
		t.Fatalf("voucher identity = %s/%s, want %s/%s", document.ID, document.TenantID, fixture.journalID, fixture.branchID)
	}
	if document.Reference != "" {
		t.Fatalf("reference = %q, want persisted empty reference", document.Reference)
	}
	if document.BookType != "cash" || document.State != models.JournalStatePosted {
		t.Fatalf("book/state = %q/%q, want cash/posted", document.BookType, document.State)
	}
	if len(document.Lines) != 2 || document.Lines[0].AccountName != "Cash on Hand" || document.Lines[1].AccountName != "Accounts Receivable" {
		t.Fatalf("ordered lines = %#v, want cash followed by receivable", document.Lines)
	}
	if document.Lines[0].AccountCode != "CASH-01" || document.Lines[0].AccountPurpose != "cash" {
		t.Fatalf("first line account = %#v, want CASH-01/cash", document.Lines[0])
	}
	if !document.TotalDebits.Equal(decimal.RequireFromString("500.25")) ||
		!document.TotalCredits.Equal(decimal.RequireFromString("500.25")) {
		t.Fatalf("totals = %s/%s, want 500.25/500.25", document.TotalDebits, document.TotalCredits)
	}
	if document.Creator == nil || document.Creator.Email != fixture.creatorEmail || !document.Creator.EventAt.Equal(fixture.createdAt) {
		t.Fatalf("creator = %#v, want email %q and persisted event time", document.Creator, fixture.creatorEmail)
	}
	if document.Approver == nil || document.Approver.Email != fixture.approverEmail || document.Approver.EventAt.IsZero() {
		t.Fatalf("approver = %#v, want persisted approver email and event time", document.Approver)
	}
	if document.Poster == nil || document.Poster.Email != fixture.posterEmail || document.Poster.EventAt.IsZero() {
		t.Fatalf("poster = %#v, want persisted poster email and event time", document.Poster)
	}
	if document.Source == nil ||
		document.Source.InvoiceNumber != fixture.invoiceNumber ||
		document.Source.Counterparty != fixture.customerName ||
		document.Source.PaymentMethod != "bank_transfer" ||
		document.Source.PaymentReference != "BANK-REF-19" {
		t.Fatalf("source = %#v, want persisted invoice payment details", document.Source)
	}
	if document.Company.Name != "Voucher Business" || document.Company.LegalName != "Voucher Business (Pvt) Ltd" {
		t.Fatalf("company = %#v, want nearest business identity", document.Company)
	}
	if document.Branch.Name != "Voucher Branch" {
		t.Fatalf("branch = %#v, want branch profile", document.Branch)
	}
	if document.LogoKey != "business-logo.png" {
		t.Fatalf("logo key = %q, want nearest company logo", document.LogoKey)
	}
}

func TestVoucherRepositoryFallsBackToBranchLogo(t *testing.T) {
	db := connectVoucherTestDB(t)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	fixture := createVoucherFixture(t, ctx, db, false, "", "branch-only-logo.png")

	document, err := repository.NewVoucherRepository(db).GetVoucher(ctx, fixture.branchID, fixture.journalID)
	if err != nil {
		t.Fatalf("GetVoucher() error = %v", err)
	}
	if document.LogoKey != "branch-only-logo.png" {
		t.Fatalf("logo key = %q, want branch fallback", document.LogoKey)
	}
	if document.Source != nil {
		t.Fatalf("source = %#v, want nil without a linked source record", document.Source)
	}
}

func TestVoucherRepositoryHidesMissingAndCrossTenantEntries(t *testing.T) {
	db := connectVoucherTestDB(t)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	first := createVoucherFixture(t, ctx, db, false, "", "")
	second := createVoucherFixture(t, ctx, db, false, "", "")
	repo := repository.NewVoucherRepository(db)

	for _, journalID := range []uuid.UUID{uuid.New(), second.journalID} {
		if _, err := repo.GetVoucher(ctx, first.branchID, journalID); err != repository.ErrNotFound {
			t.Fatalf("GetVoucher(%s) error = %v, want repository.ErrNotFound", journalID, err)
		}
	}
}

type voucherFixture struct {
	firmID        uuid.UUID
	businessID    uuid.UUID
	branchID      uuid.UUID
	journalID     uuid.UUID
	creatorID     uuid.UUID
	approverID    uuid.UUID
	posterID      uuid.UUID
	creatorEmail  string
	approverEmail string
	posterEmail   string
	createdAt     time.Time
	invoiceNumber string
	customerName  string
}

func connectVoucherTestDB(t *testing.T) *database.DB {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	db, err := database.Connect(ctx, dsn)
	if err != nil {
		t.Fatalf("connect test database: %v", err)
	}
	if err := db.RunMigrations(ctx); err != nil {
		db.Close()
		t.Fatalf("run test database migrations: %v", err)
	}
	t.Cleanup(func() { db.Close() })
	return db
}

func createVoucherFixture(
	t *testing.T,
	ctx context.Context,
	db *database.DB,
	withInvoicePayment bool,
	businessLogo,
	branchLogo string,
) voucherFixture {
	t.Helper()
	fixture := voucherFixture{
		firmID:       uuid.New(),
		businessID:   uuid.New(),
		branchID:     uuid.New(),
		journalID:    uuid.New(),
		creatorID:    uuid.New(),
		approverID:   uuid.New(),
		posterID:     uuid.New(),
		createdAt:    time.Now().UTC().Truncate(time.Microsecond),
		customerName: "Example Customer",
	}
	suffix := uuid.NewString()
	fixture.creatorEmail = "creator-" + suffix + "@example.test"
	fixture.approverEmail = "approver-" + suffix + "@example.test"
	fixture.posterEmail = "poster-" + suffix + "@example.test"
	fixture.invoiceNumber = "INV-" + suffix[:8]
	createdAt := fixture.createdAt
	approvedAt := createdAt.Add(time.Minute)
	postedAt := createdAt.Add(2 * time.Minute)
	state := models.JournalStateDraft
	var approverID, posterID any
	var approvedEventAt, postedEventAt any
	if withInvoicePayment {
		approverID, posterID = fixture.approverID, fixture.posterID
		approvedEventAt, postedEventAt = approvedAt, postedAt
	}

	_, err := db.Pool.Exec(ctx, `
		INSERT INTO tenants (id,type,name,domain,metadata) VALUES
			($1,'firm','Voucher Firm','voucher-firm-' || $1::uuid::text,'{}'::jsonb),
			($2,'business','Voucher Business','voucher-business-' || $2::uuid::text,$4::jsonb),
			($3,'branch','Voucher Branch','voucher-branch-' || $3::uuid::text,$5::jsonb)
	`, fixture.firmID, fixture.businessID, fixture.branchID,
		fmt.Sprintf(`{"legal_name":"Voucher Business (Pvt) Ltd","email":"business@example.test","workspace_logo_key":%q}`, businessLogo),
		fmt.Sprintf(`{"address":"42 Galle Road","city":"Colombo","workspace_logo_key":%q}`, branchLogo))
	if err != nil {
		t.Fatalf("create voucher tenant hierarchy: %v", err)
	}
	if _, err := db.Pool.Exec(ctx, `UPDATE tenants SET parent_id=$2 WHERE id=$1`, fixture.businessID, fixture.firmID); err != nil {
		t.Fatalf("link voucher business to firm: %v", err)
	}
	if _, err := db.Pool.Exec(ctx, `UPDATE tenants SET parent_id=$2 WHERE id=$1`, fixture.branchID, fixture.businessID); err != nil {
		t.Fatalf("link voucher branch to business: %v", err)
	}
	for _, user := range []struct {
		id    uuid.UUID
		email string
	}{
		{fixture.creatorID, fixture.creatorEmail},
		{fixture.approverID, fixture.approverEmail},
		{fixture.posterID, fixture.posterEmail},
	} {
		if _, err := db.Pool.Exec(ctx, `
			INSERT INTO users (id,tenant_id,email,password_hash,role,status)
			VALUES ($1,$2,$3,'test-hash',$4,'active')
		`, user.id, fixture.branchID, user.email, models.RoleBranchAdmin); err != nil {
			t.Fatalf("create voucher actor: %v", err)
		}
	}
	var cashBookID uuid.UUID
	if err := db.Pool.QueryRow(ctx, `SELECT id FROM accounting_books WHERE tenant_id=$1 AND book_type='cash'`, fixture.branchID).Scan(&cashBookID); err != nil {
		t.Fatalf("find cash book: %v", err)
	}

	cashChartID, receivableChartID := uuid.New(), uuid.New()
	cashAccountID, receivableAccountID := uuid.New(), uuid.New()
	if _, err := db.Pool.Exec(ctx, `
		INSERT INTO chart_of_accounts (id,tenant_id,code,name,type) VALUES
			($1,$3,'1000','Cash','asset'),
			($2,$3,'1200','Accounts Receivable','asset')
	`, cashChartID, receivableChartID, fixture.branchID); err != nil {
		t.Fatalf("create voucher chart accounts: %v", err)
	}
	if _, err := db.Pool.Exec(ctx, `
		INSERT INTO accounts (id,tenant_id,chart_account_id,account_code,name,book_purpose) VALUES
			($1,$3,$4,'CASH-01','Cash on Hand','cash'),
			($2,$3,$5,'AR-01','Accounts Receivable','')
	`, cashAccountID, receivableAccountID, fixture.branchID, cashChartID, receivableChartID); err != nil {
		t.Fatalf("create voucher accounts: %v", err)
	}

	journalTx, err := db.Pool.Begin(ctx)
	if err != nil {
		t.Fatalf("begin voucher journal fixture: %v", err)
	}
	defer journalTx.Rollback(ctx)
	if _, err := journalTx.Exec(ctx, `
		INSERT INTO journal_entries
			(id,tenant_id,book_id,entry_date,reference,description,state,created_by,approved_by,posted_by,created_at,approved_at,posted_at)
		VALUES ($1,$2,$3,CURRENT_DATE,'','Voucher integration test',$10,$4,$5,$6,$7,$8,$9)
	`, fixture.journalID, fixture.branchID, cashBookID, fixture.creatorID, approverID, posterID,
		createdAt, approvedEventAt, postedEventAt, state); err != nil {
		t.Fatalf("create voucher journal: %v", err)
	}
	for order, line := range []struct {
		accountID uuid.UUID
		side      string
	}{
		{cashAccountID, "debit"},
		{receivableAccountID, "credit"},
	} {
		if _, err := journalTx.Exec(ctx, `
			INSERT INTO journal_line_items (tenant_id,journal_entry_id,account_id,amount,debit_credit,description,sort_order)
			VALUES ($1,$2,$3,$4,$5,$6,$7)
		`, fixture.branchID, fixture.journalID, line.accountID, decimal.RequireFromString("500.25"), line.side,
			fmt.Sprintf("Voucher line %d", order+1), order); err != nil {
			t.Fatalf("create voucher line: %v", err)
		}
	}
	if withInvoicePayment {
		if _, err := journalTx.Exec(ctx, `UPDATE journal_entries SET state='posted' WHERE tenant_id=$1 AND id=$2`, fixture.branchID, fixture.journalID); err != nil {
			t.Fatalf("post voucher journal fixture: %v", err)
		}
	}
	if err := journalTx.Commit(ctx); err != nil {
		t.Fatalf("commit voucher journal fixture: %v", err)
	}

	if withInvoicePayment {
		customerID, customerBranchID, invoiceID := uuid.New(), uuid.New(), uuid.New()
		if _, err := db.Pool.Exec(ctx, `
			INSERT INTO customers (id,firm_tenant_id,code,name,created_by)
			VALUES ($1,$2,$3,$4,$5)
		`, customerID, fixture.firmID, "C-"+strings.ToUpper(suffix[:8]), fixture.customerName, fixture.creatorID); err != nil {
			t.Fatalf("create voucher customer: %v", err)
		}
		if _, err := db.Pool.Exec(ctx, `
			INSERT INTO customer_branches (id,tenant_id,firm_tenant_id,customer_id,branch_code)
			VALUES ($1,$2,$3,$4,$5)
		`, customerBranchID, fixture.branchID, fixture.firmID, customerID, "B-"+strings.ToUpper(suffix[:8])); err != nil {
			t.Fatalf("create voucher customer branch: %v", err)
		}
		invoiceTx, err := db.Pool.Begin(ctx)
		if err != nil {
			t.Fatalf("begin voucher invoice fixture: %v", err)
		}
		defer invoiceTx.Rollback(ctx)
		if _, err := invoiceTx.Exec(ctx, `
			INSERT INTO invoices
				(id,tenant_id,invoice_number,customer_id,invoice_date,due_date,subtotal,total_amount,paid_amount,status,created_by)
			VALUES ($1,$2,$3,$4,CURRENT_DATE,CURRENT_DATE + 14,$5,$5,0,'sent',$6)
		`, invoiceID, fixture.branchID, fixture.invoiceNumber, customerID, decimal.RequireFromString("500.25"), fixture.creatorID); err != nil {
			t.Fatalf("create voucher invoice: %v", err)
		}
		if _, err := invoiceTx.Exec(ctx, `
			INSERT INTO invoice_line_items (tenant_id,invoice_id,item_description,quantity,unit_price,line_total)
			VALUES ($1,$2,'Voucher test item',1,500.25,500.25)
		`, fixture.branchID, invoiceID); err != nil {
			t.Fatalf("create voucher invoice line: %v", err)
		}
		if err := invoiceTx.Commit(ctx); err != nil {
			t.Fatalf("commit voucher invoice fixture: %v", err)
		}
		paymentTx, err := db.Pool.Begin(ctx)
		if err != nil {
			t.Fatalf("begin voucher invoice payment fixture: %v", err)
		}
		defer paymentTx.Rollback(ctx)
		if _, err := paymentTx.Exec(ctx, `
			INSERT INTO invoice_payments (tenant_id,invoice_id,journal_entry_id,payment_date,amount,payment_method,reference,created_by)
			VALUES ($1,$2,$3,CURRENT_DATE,$4,'bank_transfer','BANK-REF-19',$5)
		`, fixture.branchID, invoiceID, fixture.journalID, decimal.RequireFromString("500.25"), fixture.creatorID); err != nil {
			t.Fatalf("create voucher invoice payment: %v", err)
		}
		if _, err := paymentTx.Exec(ctx, `
			UPDATE invoices SET paid_amount=$3,status='paid' WHERE tenant_id=$1 AND id=$2
		`, fixture.branchID, invoiceID, decimal.RequireFromString("500.25")); err != nil {
			t.Fatalf("update voucher invoice payment total: %v", err)
		}
		if err := paymentTx.Commit(ctx); err != nil {
			t.Fatalf("commit voucher invoice payment fixture: %v", err)
		}
	}

	t.Cleanup(func() {
		cleanupCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if withInvoicePayment {
			cleanupTx, err := db.Pool.Begin(cleanupCtx)
			if err != nil {
				t.Errorf("begin voucher fixture cleanup: %v", err)
				return
			}
			if _, err := cleanupTx.Exec(cleanupCtx, `
				UPDATE invoices SET paid_amount=0,status='sent' WHERE tenant_id=$1
			`, fixture.branchID); err != nil {
				_ = cleanupTx.Rollback(cleanupCtx)
				t.Errorf("reset voucher invoice paid amount: %v", err)
				return
			}
			if _, err := cleanupTx.Exec(cleanupCtx, "DELETE FROM invoice_payments WHERE tenant_id=$1", fixture.branchID); err != nil {
				_ = cleanupTx.Rollback(cleanupCtx)
				t.Errorf("delete voucher invoice payments: %v", err)
				return
			}
			if _, err := cleanupTx.Exec(cleanupCtx, "DELETE FROM invoices WHERE tenant_id=$1", fixture.branchID); err != nil {
				_ = cleanupTx.Rollback(cleanupCtx)
				t.Errorf("delete voucher invoices: %v", err)
				return
			}
			if _, err := cleanupTx.Exec(cleanupCtx, "DELETE FROM customer_branches WHERE tenant_id=$1", fixture.branchID); err != nil {
				_ = cleanupTx.Rollback(cleanupCtx)
				t.Errorf("delete voucher customer branches: %v", err)
				return
			}
			if _, err := cleanupTx.Exec(cleanupCtx, "DELETE FROM customers WHERE firm_tenant_id=$1", fixture.firmID); err != nil {
				_ = cleanupTx.Rollback(cleanupCtx)
				t.Errorf("clean voucher customer: %v", err)
				return
			}
			if err := cleanupTx.Commit(cleanupCtx); err != nil {
				t.Errorf("commit voucher fixture cleanup: %v", err)
				return
			}
			t.Log("preserving the immutable posted journal fixture in the test database")
			return
		}
		if _, err := db.Pool.Exec(cleanupCtx, "DELETE FROM journal_line_items WHERE tenant_id=$1", fixture.branchID); err != nil {
			t.Errorf("clean voucher journal lines: %v", err)
			return
		}
		if _, err := db.Pool.Exec(cleanupCtx, "DELETE FROM journal_entries WHERE tenant_id=$1", fixture.branchID); err != nil {
			t.Errorf("clean voucher journals: %v", err)
			return
		}
		for _, tenantID := range []uuid.UUID{fixture.branchID, fixture.businessID, fixture.firmID} {
			if _, err := db.Pool.Exec(cleanupCtx, "DELETE FROM tenants WHERE id=$1", tenantID); err != nil {
				t.Errorf("clean voucher tenant %s: %v", tenantID, err)
				return
			}
		}
	})
	return fixture
}

func TestVoucherRepositoryRuntimeRLS(t *testing.T) {
	admin := connectVoucherTestDB(t)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	first := createVoucherFixture(t, ctx, admin, false, "company.png", "")
	second := createVoucherFixture(t, ctx, admin, false, "", "")
	cfg, err := pgxpool.ParseConfig(os.Getenv("TEST_DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	cfg.AfterConnect = func(ctx context.Context, conn *pgx.Conn) error {
		_, err := conn.Exec(ctx, "SET ROLE bookkeeper_app")
		return err
	}
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	var bypass bool
	if err := pool.QueryRow(ctx, "SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname=current_user").Scan(&bypass); err != nil {
		t.Fatal(err)
	}
	if bypass {
		t.Fatal("test role bypasses RLS")
	}
	repo := repository.NewVoucherRepository(&database.DB{Pool: pool})
	document, err := repo.GetVoucher(ctx, first.branchID, first.journalID)
	if err != nil {
		t.Fatal(err)
	}
	if document.Company.Name != "Voucher Business" || document.LogoKey != "company.png" {
		t.Fatalf("missing authorized company profile: %#v", document.Company)
	}
	if _, err := repo.GetVoucher(ctx, first.branchID, second.journalID); err != repository.ErrNotFound {
		t.Fatalf("cross tenant error=%v", err)
	}
}
