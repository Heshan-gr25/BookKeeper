package service

import (
	"context"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
)

type InvoiceStore interface {
	CreateDraft(context.Context, *models.Invoice) error
}

// InvoiceService validates and creates customer invoices in the authenticated branch.
type InvoiceService struct {
	invoices InvoiceStore
	audit    *AuditService
}

func NewInvoiceService(invoices InvoiceStore, audit *AuditService) *InvoiceService {
	return &InvoiceService{invoices: invoices, audit: audit}
}

func (s *InvoiceService) CreateDraft(
	ctx context.Context,
	actorID, tenantID uuid.UUID,
	email, role string,
	invoice *models.Invoice,
) (*models.Invoice, error) {
	if !models.HasPermission(role, models.PermSalesWrite) {
		return nil, ErrAccountingForbidden
	}
	if invoice == nil || actorID == uuid.Nil || tenantID == uuid.Nil {
		return nil, ErrInvalidInput
	}
	if invoice.CustomerID == uuid.Nil {
		return nil, models.ErrInvalidInvoice
	}

	invoice.ID = uuid.Nil
	invoice.TenantID = tenantID
	invoice.CreatedBy = actorID
	invoice.Status = models.InvoiceStatusDraft
	invoice.PaidAmount = decimal.Zero
	if invoice.InvoiceType == "" {
		invoice.InvoiceType = models.InvoiceTypeCredit
	}
	if invoice.Date.IsZero() {
		invoice.Date = sriLankaDate()
	}
	if invoice.InvoiceType == models.InvoiceTypeCash && invoice.DueDate.IsZero() {
		invoice.DueDate = invoice.Date
	}
	if len(invoice.Lines) == 0 {
		return nil, models.ErrInvalidInvoice
	}

	for index := range invoice.Lines {
		line := &invoice.Lines[index]
		line.ItemDescription = strings.TrimSpace(line.ItemDescription)
		gross := line.Quantity.Mul(line.UnitPrice).Round(2)
		net := gross.Sub(line.DiscountAmount)
		if line.ItemDescription == "" || len(line.ItemDescription) > 500 || !line.Quantity.IsPositive() ||
			!line.Quantity.Round(3).Equal(line.Quantity) || line.UnitPrice.IsNegative() ||
			!line.UnitPrice.Round(2).Equal(line.UnitPrice) || line.DiscountAmount.IsNegative() ||
			!line.DiscountAmount.Round(2).Equal(line.DiscountAmount) || line.DiscountAmount.GreaterThan(gross) ||
			line.TaxRate.IsNegative() || line.TaxRate.GreaterThan(decimal.NewFromInt(100)) ||
			!line.TaxRate.Round(2).Equal(line.TaxRate) {
			return nil, models.ErrInvalidInvoice
		}
		if line.TaxInclusive {
			line.TaxAmount = net.Mul(line.TaxRate).Div(decimal.NewFromInt(100).Add(line.TaxRate)).Round(2)
			line.LineTotal = net.Sub(line.TaxAmount)
		} else {
			line.LineTotal = net
			line.TaxAmount = net.Mul(line.TaxRate).Div(decimal.NewFromInt(100)).Round(2)
		}
	}

	if err := s.invoices.CreateDraft(ctx, invoice); err != nil {
		return nil, err
	}
	s.logInvoiceCreated(ctx, tenantID, actorID, email, role, invoice)
	return invoice, nil
}

func sriLankaDate() time.Time {
	colombo := time.FixedZone("Asia/Colombo", 5*60*60+30*60)
	now := time.Now().In(colombo)
	year, month, day := now.Date()
	return time.Date(year, month, day, 0, 0, 0, 0, time.UTC)
}

func (s *InvoiceService) logInvoiceCreated(
	ctx context.Context,
	tenantID, actorID uuid.UUID,
	email, role string,
	invoice *models.Invoice,
) {
	if s.audit == nil {
		return
	}
	_ = s.audit.Log(ctx, &models.AuditLog{
		TenantID: tenantID, ActorID: &actorID, ActorEmail: strings.TrimSpace(email),
		ActorRole: role, EventType: "ACC.INVOICE_CREATED", ResourceType: "invoice",
		ResourceID: invoice.ID.String(), Action: "CREATE", Status: "success",
		Metadata: map[string]any{
			"invoice_number": invoice.InvoiceNumber,
			"customer_id":    invoice.CustomerID.String(),
			"invoice_type":   invoice.InvoiceType,
			"total_amount":   invoice.TotalAmount.StringFixed(2),
			"status":         invoice.Status,
		},
	})
}
