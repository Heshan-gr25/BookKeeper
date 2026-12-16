package service_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
)

type invoiceWorkflowStore struct {
	payment    *models.InvoicePaymentRequest
	autoSubmit bool
	audit      *models.AuditLog
}

func (s *invoiceWorkflowStore) CreateDraft(_ context.Context, invoice *models.Invoice) error {
	return invoice.ValidateDraft()
}

func (s *invoiceWorkflowStore) MarkSent(context.Context, uuid.UUID, uuid.UUID) (time.Time, error) {
	return time.Now(), nil
}

func (s *invoiceWorkflowStore) CreatePaymentRequest(_ context.Context, payment *models.InvoicePaymentRequest, autoSubmit bool, audit *models.AuditLog) error {
	s.payment, s.autoSubmit, s.audit = payment, autoSubmit, audit
	return nil
}

func TestReceiptWorkflowServiceKeepsRoleAndAuditContract(t *testing.T) {
	for _, tc := range []struct {
		name, role, method string
		autoSubmit, denied bool
	}{
		{"cashier auto submits cash", models.RoleCashier, "cash", true, false},
		{"cashier cannot receive bank transfers", models.RoleCashier, "bank_transfer", false, true},
		{"salesperson auto submits", models.RoleSalesperson, "bank_transfer", true, false},
		{"accountant creates draft", models.RoleAccountant, "cash", false, false},
		{"viewer cannot record payment", models.RoleViewer, "cash", false, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			store := &invoiceWorkflowStore{}
			svc := service.NewInvoiceService(store, nil)
			actorID, tenantID := uuid.New(), uuid.New()
			payment := &models.InvoicePaymentRequest{
				InvoiceID: uuid.New(), PaymentDate: time.Now(), Amount: decimal.NewFromInt(120), PaymentMethod: tc.method,
			}
			err := svc.RecordPayment(context.Background(), actorID, tenantID, "actor@example.test", tc.role, payment)
			if tc.denied {
				if !errors.Is(err, service.ErrAccountingForbidden) || store.payment != nil {
					t.Fatalf("expected denial without a write, got %v with payment %v", err, store.payment)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if store.payment != payment || payment.TenantID != tenantID || payment.CreatedBy != actorID || store.autoSubmit != tc.autoSubmit {
				t.Fatal("incorrect payment authorization context or auto-submit behavior")
			}
			if store.audit == nil || store.audit.TenantID != tenantID || store.audit.ActorID == nil || *store.audit.ActorID != actorID ||
				store.audit.EventType != "ACC.INVOICE_PAYMENT_REQUESTED" || store.audit.Metadata["amount"] != "120.00" {
				t.Fatal("missing atomic payment audit contract")
			}
		})
	}
}

func TestInvoiceServicePreservesInclusiveAndExclusiveTaxTotals(t *testing.T) {
	for _, tc := range []struct {
		inclusive            bool
		subtotal, tax, total int64
	}{
		{true, 100, 20, 120},
		{false, 120, 24, 144},
	} {
		now := time.Now().UTC()
		invoice := &models.Invoice{
			CustomerID: uuid.New(), Date: now, DueDate: now,
			InvoiceType: models.InvoiceTypeCash,
			Lines: []models.InvoiceLineItem{{
				ItemDescription: "Service", Quantity: decimal.NewFromInt(1), UnitPrice: decimal.NewFromInt(120),
				TaxRate: decimal.NewFromInt(20), TaxInclusive: tc.inclusive,
			}},
		}
		svc := service.NewInvoiceService(&invoiceWorkflowStore{}, nil)
		got, err := svc.CreateDraft(context.Background(), uuid.New(), uuid.New(), "actor@example.test", models.RoleAccountant, invoice)
		if err != nil {
			t.Fatal(err)
		}
		if !got.Subtotal.Equal(decimal.NewFromInt(tc.subtotal)) || !got.TaxAmount.Equal(decimal.NewFromInt(tc.tax)) ||
			!got.TotalAmount.Equal(decimal.NewFromInt(tc.total)) {
			t.Fatalf("inclusive=%v unexpected totals: %s + %s = %s", tc.inclusive, got.Subtotal, got.TaxAmount, got.TotalAmount)
		}
	}
}
