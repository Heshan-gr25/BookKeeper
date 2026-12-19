package repository_test

import (
	"context"
	"errors"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
	"github.com/jackc/pgx/v5"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
	"github.com/google/uuid"
)

func TestBankWorkflowProvisioningAndRetry(t *testing.T) {
	db := connectWorkflowTestDB(t)
	ctx := context.Background()
	f := createApprovalFixture(t, ctx, db, "bank-integration")
	if _, err := db.Pool.Exec(ctx, `INSERT INTO accounting_books(tenant_id,book_type,name) VALUES($1,'bank','Bank Book')`, f.tenantID); err != nil {
		t.Fatal(err)
	}
	var bank uuid.UUID
	if err := db.Pool.QueryRow(ctx, `SELECT id FROM accounts WHERE tenant_id=$1 AND book_purpose='bank'`, f.tenantID).Scan(&bank); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Pool.Exec(ctx, `UPDATE accounts SET name='Current account' WHERE id=$1`, bank); err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	errs := make(chan error, 4)
	for i := 0; i < 4; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, err := db.Pool.Exec(ctx, `SELECT provision_default_bank_account($1)`, f.tenantID)
			errs <- err
		}()
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		if err != nil {
			t.Fatal(err)
		}
	}
	var count int
	if err := db.Pool.QueryRow(ctx, `SELECT count(*) FROM accounts WHERE tenant_id=$1 AND book_purpose='bank'`, f.tenantID).Scan(&count); err != nil || count != 1 {
		t.Fatalf("duplicate bank provisioning %d %v", count, err)
	}
	r := repository.NewWorkspaceRepository(db)
	in := models.CreateTransactionInput{RequestID: uuid.New(), BookType: "bank", TransactionDate: models.ColomboBusinessDate(time.Now()), Description: "Card sale [Card 1234]", DebitAccountID: bank, CreditAccountID: f.entry.LineItems[1].AccountID, Amount: "25.00"}
	results := make(chan *models.WorkspaceTransaction, 2)
	failures := make(chan error, 2)
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			row, err := r.CreateTransaction(ctx, f.tenantID, f.creatorID, in)
			results <- row
			failures <- err
		}()
	}
	wg.Wait()
	close(results)
	close(failures)
	for err := range failures {
		if err != nil {
			t.Fatal(err)
		}
	}
	var original *models.WorkspaceTransaction
	for row := range results {
		if original == nil {
			original = row
		} else if row.ID != original.ID {
			t.Fatal("retry created another transaction")
		}
	}
	if original.Reference == "" {
		t.Fatal("missing generated reference")
	}
	changed := in
	changed.Amount = "26.00"
	if _, err := r.CreateTransaction(ctx, f.tenantID, f.creatorID, changed); !errors.Is(err, repository.ErrFinancialOperation) {
		t.Fatalf("changed retry accepted: %v", err)
	}
	in.RequestID = uuid.New()
	second, err := r.CreateTransaction(ctx, f.tenantID, f.creatorID, in)
	if err != nil || second.Reference == original.Reference {
		t.Fatalf("repeated card failed %+v %v", second, err)
	}
	flows, err := r.QueryPostedCashFlow(ctx, f.tenantID, "", in.TransactionDate)
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, flow := range flows {
		if flow.BookType == "bank" {
			found = true
			if flow.ClosingBalance != "50.00" {
				t.Fatalf("bank balance differs after retries: %+v", flow)
			}
		}
	}
	if !found {
		t.Fatal("bank movements missing from reports")
	}
	if dsn := os.Getenv("TEST_RUNTIME_DATABASE_URL"); dsn != "" {
		runtime, err := database.Connect(ctx, dsn)
		if err != nil {
			t.Fatal(err)
		}
		defer runtime.Close()
		if err := runtime.WithTenantTx(ctx, f.tenantID, func(tx pgx.Tx) error {
			_, err := tx.Exec(ctx, `UPDATE accounting_books SET is_active=true WHERE tenant_id=$1 AND book_type='bank'`, f.tenantID)
			return err
		}); err != nil {
			t.Fatalf("runtime provisioning trigger: %v", err)
		}
		runtimeRow, err := repository.NewWorkspaceRepository(runtime).CreateTransaction(ctx, f.tenantID, f.creatorID, in)
		if err != nil || runtimeRow.ID != second.ID {
			t.Fatalf("runtime retry failed %+v %v", runtimeRow, err)
		}
		runtimeFlows, err := repository.NewWorkspaceRepository(runtime).QueryPostedCashFlow(ctx, f.tenantID, "", in.TransactionDate)
		if err != nil || len(runtimeFlows) != len(flows) {
			t.Fatalf("runtime flow mismatch %+v %v", runtimeFlows, err)
		}
		if _, err := runtime.Pool.Exec(ctx, `SELECT provision_default_bank_account($1)`, f.tenantID); err == nil {
			t.Fatal("runtime can invoke arbitrary-tenant provisioner directly")
		}
	}
	in.RequestID = uuid.New()
	in.DebitAccountID = f.entry.LineItems[0].AccountID
	if _, err := r.CreateTransaction(ctx, f.tenantID, f.creatorID, in); !errors.Is(err, models.ErrInvalidTransaction) {
		t.Fatalf("non-bank accepted %v", err)
	}
	if _, err := db.Pool.Exec(ctx, `UPDATE accounts SET is_active=false WHERE id=$1`, bank); err != nil {
		t.Fatal(err)
	}
	in.DebitAccountID = bank
	if _, err := r.CreateTransaction(ctx, f.tenantID, f.creatorID, in); !errors.Is(err, models.ErrInvalidTransaction) {
		t.Fatalf("inactive bank accepted %v", err)
	}
}

func TestNewBranchGetsBankAsset(t *testing.T) {
	db := connectWorkflowTestDB(t)
	ctx := context.Background()
	id := uuid.New()
	if _, err := db.Pool.Exec(ctx, `INSERT INTO tenants(id,type,name) VALUES($1,'branch','Provisioning regression')`, id); err != nil {
		t.Fatal(err)
	}
	var count int
	if err := db.Pool.QueryRow(ctx, `SELECT count(*) FROM accounts a JOIN chart_of_accounts c ON c.tenant_id=a.tenant_id AND c.id=a.chart_account_id WHERE a.tenant_id=$1 AND a.book_purpose='bank' AND c.type='asset' AND a.is_active AND c.is_active`, id).Scan(&count); err != nil || count != 1 {
		t.Fatalf("branch bank count %d %v", count, err)
	}
}

func TestBankProvisioningUpgradeAcceptsExistingTriggers(t *testing.T) {
	db := connectWorkflowTestDB(t)
	ctx := context.Background()
	migration, err := os.ReadFile("../../internal/database/migrations/050_provision_bank_accounts.sql")
	if err != nil {
		t.Fatal(err)
	}
	tx, err := db.Pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, strings.Split(string(migration), "-- +goose Down")[0]); err != nil {
		t.Fatalf("upgrade with existing provisioning trigger failed: %v", err)
	}
}

func TestLegacyNumberCollisionSchemaRepair(t *testing.T) {
	db := connectWorkflowTestDB(t)
	ctx := context.Background()
	tx, err := db.Pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `DROP TABLE bill_payment_requests; ALTER TABLE bills DROP COLUMN accrual_journal_entry_id; ALTER TABLE bills DROP CONSTRAINT bills_tenant_id_unique; ALTER TABLE branch_workflow_settings DROP COLUMN keep_manual_journal_drafts,DROP COLUMN keep_transaction_drafts;`); err != nil {
		t.Fatal(err)
	}
	migration, err := os.ReadFile("../../internal/database/migrations/052_repair_legacy_bill_linkage.sql")
	if err != nil {
		t.Fatal(err)
	}
	up := strings.Split(string(migration), "-- +goose Down")[0]
	for i := 0; i < 2; i++ {
		if _, err := tx.Exec(ctx, up); err != nil {
			t.Fatalf("legacy repair run %d: %v", i, err)
		}
	}
	var count int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM information_schema.columns WHERE (table_name='branch_workflow_settings' AND column_name IN ('keep_manual_journal_drafts','keep_transaction_drafts')) OR (table_name='bills' AND column_name='accrual_journal_entry_id')`).Scan(&count); err != nil || count != 3 {
		t.Fatalf("repair left missing columns %d %v", count, err)
	}
	var exists bool
	if err := tx.QueryRow(ctx, `SELECT to_regclass('public.bill_payment_requests') IS NOT NULL`).Scan(&exists); err != nil || !exists {
		t.Fatalf("supplier linkage missing %v", err)
	}
}
