package service

import (
	"context"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
	"strings"
	"time"
)

func validChequeDate(value string, future bool) bool {
	d, e := time.Parse("2006-01-02", value)
	return e == nil && d.Format("2006-01-02") == value && (future || value <= models.ColomboBusinessDate(time.Now()))
}
func (s *WorkspaceService) ListCheques(ctx context.Context, tenant uuid.UUID, params models.PageParams) (*models.ChequeList, error) {
	return s.repo.ListCheques(ctx, tenant, params)
}
func (s *WorkspaceService) ReceiveCheque(ctx context.Context, tenant, actor uuid.UUID, role string, in models.ReceiveChequeInput) (*models.Cheque, error) {
	if !canEnterInvoices(ctx, role) {
		return nil, ErrAccountingForbidden
	}
	in.ChequeNumber = strings.ToUpper(strings.TrimSpace(in.ChequeNumber))
	in.BankName = strings.Join(strings.Fields(in.BankName), " ")
	in.Notes = strings.TrimSpace(in.Notes)
	in.Amount = strings.TrimSpace(in.Amount)
	amount, err := decimal.NewFromString(in.Amount)
	if tenant == uuid.Nil || actor == uuid.Nil || in.RequestID == uuid.Nil || in.InvoiceID == uuid.Nil || in.ChequeNumber == "" || len(in.ChequeNumber) > 100 || in.BankName == "" || len(in.BankName) > 100 || len(in.Notes) > 500 || err != nil || !amount.IsPositive() || !amount.Round(2).Equal(amount) || amount.GreaterThan(decimal.RequireFromString("9999999999999.99")) || !validChequeDate(in.ReceivedDate, false) || !validChequeDate(in.ChequeDate, true) {
		return nil, ErrInvalidInput
	}
	in.Amount = amount.StringFixed(2)
	return s.repo.ReceiveCheque(ctx, tenant, actor, in)
}
func (s *WorkspaceService) ActOnCheque(ctx context.Context, tenant, actor, id uuid.UUID, role, action string, in models.ChequeActionInput) (*models.Cheque, error) {
	if action == "cancel" {
		if !canEnterInvoices(ctx, role) {
			return nil, ErrAccountingForbidden
		}
	} else if !middleware.ContextHasPermission(ctx, role, models.PermBankReconcile) && !middleware.ContextHasPermission(ctx, role, models.PermJournalWrite) {
		return nil, ErrAccountingForbidden
	}
	if action != "deposit" && action != "clear" && action != "dishonour" && action != "cancel" && action != "represent" {
		return nil, ErrInvalidInput
	}
	in.Reason = strings.TrimSpace(in.Reason)
	if tenant == uuid.Nil || actor == uuid.Nil || id == uuid.Nil || in.RequestID == uuid.Nil || !validChequeDate(in.Date, false) || len(in.Reason) > 500 || ((action == "cancel" || action == "dishonour" || action == "represent") && in.Reason == "") || (action == "deposit" && in.BankAccountID == uuid.Nil) {
		return nil, ErrInvalidInput
	}
	return s.repo.ActOnCheque(ctx, tenant, actor, id, action, in)
}

func (s *WorkspaceService) ListChequeEvents(ctx context.Context, tenant, id uuid.UUID, params models.PageParams) (*models.ChequeEventList, error) {
	return s.repo.ListChequeEvents(ctx, tenant, id, params)
}
