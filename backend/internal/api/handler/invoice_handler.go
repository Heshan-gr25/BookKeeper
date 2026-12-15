package handler

import (
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
)

type InvoiceHandler struct {
	invoices *service.InvoiceService
}

func NewInvoiceHandler(invoices *service.InvoiceService) *InvoiceHandler {
	return &InvoiceHandler{invoices: invoices}
}

type createInvoiceRequest struct {
	CustomerID    uuid.UUID                `json:"customer_id"`
	InvoiceNumber string                   `json:"invoice_number"`
	InvoiceType   string                   `json:"invoice_type"`
	Date          string                   `json:"date"`
	DueDate       string                   `json:"due_date"`
	LineItems     []createInvoiceLineInput `json:"line_items"`
}

type createInvoiceLineInput struct {
	ItemDescription string           `json:"item_description"`
	Quantity        *decimal.Decimal `json:"quantity"`
	UnitPrice       *decimal.Decimal `json:"unit_price"`
	DiscountAmount  decimal.Decimal  `json:"discount_amount"`
	TaxRate         *decimal.Decimal `json:"tax_rate"`
	TaxInclusive    bool             `json:"tax_inclusive"`
}

type invoiceResponse struct {
	ID            uuid.UUID                `json:"id"`
	TenantID      uuid.UUID                `json:"tenant_id"`
	InvoiceNumber string                   `json:"invoice_number"`
	InvoiceType   models.InvoiceType       `json:"invoice_type"`
	CustomerID    uuid.UUID                `json:"customer_id"`
	Date          string                   `json:"date"`
	DueDate       string                   `json:"due_date"`
	Status        models.InvoiceStatus     `json:"status"`
	Subtotal      decimal.Decimal          `json:"subtotal"`
	TaxAmount     decimal.Decimal          `json:"tax_amount"`
	TotalAmount   decimal.Decimal          `json:"total_amount"`
	PaidAmount    decimal.Decimal          `json:"paid_amount"`
	CreatedBy     uuid.UUID                `json:"created_by"`
	CreatedAt     time.Time                `json:"created_at"`
	UpdatedAt     time.Time                `json:"updated_at"`
	Lines         []models.InvoiceLineItem `json:"line_items"`
	Payments      []models.InvoicePayment  `json:"payments,omitempty"`
}

// CreateDraft handles POST /api/v1/invoices. Tenant and actor identifiers are
// always taken from the verified authentication context, never from JSON.
func (h *InvoiceHandler) CreateDraft(w http.ResponseWriter, r *http.Request) {
	auth, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	var input createInvoiceRequest
	if err := DecodeJSON(w, r, &input); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}

	invoiceType := models.InvoiceType(strings.ToLower(strings.TrimSpace(input.InvoiceType)))
	if invoiceType == "" {
		invoiceType = models.InvoiceTypeCredit
	}
	if !invoiceType.Valid() {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invoice_type must be credit or cash"})
		return
	}

	date, err := parseInvoiceDate(input.Date)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "date must use YYYY-MM-DD format"})
		return
	}
	dueDate, err := parseInvoiceDate(input.DueDate)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "due_date must use YYYY-MM-DD format"})
		return
	}

	lines := make([]models.InvoiceLineItem, 0, len(input.LineItems))
	defaultQuantity := decimal.NewFromInt(1)
	defaultTaxRate := decimal.NewFromInt(15)
	for _, line := range input.LineItems {
		if line.UnitPrice == nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "each line item requires unit_price"})
			return
		}
		quantity := defaultQuantity
		if line.Quantity != nil {
			quantity = *line.Quantity
		}
		taxRate := defaultTaxRate
		if line.TaxRate != nil {
			taxRate = *line.TaxRate
		}
		lines = append(lines, models.InvoiceLineItem{
			ItemDescription: line.ItemDescription,
			Quantity:        quantity,
			UnitPrice:       *line.UnitPrice,
			DiscountAmount:  line.DiscountAmount,
			TaxRate:         taxRate,
			TaxInclusive:    line.TaxInclusive,
		})
	}

	invoice, err := h.invoices.CreateDraft(r.Context(), auth.UserID, auth.TenantID, auth.Email, auth.Role, &models.Invoice{
		InvoiceNumber: input.InvoiceNumber,
		InvoiceType:   invoiceType,
		CustomerID:    input.CustomerID,
		Date:          date,
		DueDate:       dueDate,
		Lines:         lines,
	})
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, invoiceResponse{
		ID: invoice.ID, TenantID: invoice.TenantID, InvoiceNumber: invoice.InvoiceNumber,
		InvoiceType: invoice.InvoiceType, CustomerID: invoice.CustomerID,
		Date: invoice.Date.Format("2006-01-02"), DueDate: invoice.DueDate.Format("2006-01-02"),
		Status: invoice.Status, Subtotal: invoice.Subtotal, TaxAmount: invoice.TaxAmount,
		TotalAmount: invoice.TotalAmount, PaidAmount: invoice.PaidAmount,
		CreatedBy: invoice.CreatedBy, CreatedAt: invoice.CreatedAt, UpdatedAt: invoice.UpdatedAt,
		Lines: invoice.Lines, Payments: invoice.Payments,
	})
}

func parseInvoiceDate(value string) (time.Time, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return time.Time{}, nil
	}
	return time.Parse("2006-01-02", value)
}
