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
	if (params.FromDate != "" && !validChequeDate(params.FromDate, true)) || (params.ToDate != "" && !validChequeDate(params.ToDate, true)) || (params.FromDate != "" && params.ToDate != "" && params.FromDate > params.ToDate) {
		return nil, ErrInvalidInput
	}
	switch params.View {
	case "", "ready", "post_dated", "awaiting_clearance", "awaiting_posting", "dishonoured", "cleared", "cancelled":
	default:
		return nil, ErrInvalidInput
	}
	return s.repo.ListCheques(ctx, tenant, params)
}
func (s *WorkspaceService) ReceiveCheque(ctx context.Context, tenant, actor uuid.UUID, role string, in models.ReceiveChequeInput) (*models.Cheque, error) {
	if !canEnterInvoices(ctx, role) {
		return nil, ErrAccountingForbidden
	}
	in.BankCode = strings.TrimSpace(in.BankCode)
	in.BranchCode = strings.TrimSpace(in.BranchCode)
	in.ChequeNumber = strings.ToUpper(strings.TrimSpace(in.ChequeNumber))
	in.BankName = strings.Join(strings.Fields(in.BankName), " ")
	in.Notes = strings.TrimSpace(in.Notes)
	in.Amount = strings.TrimSpace(in.Amount)
	amount, err := decimal.NewFromString(in.Amount)
	if tenant == uuid.Nil || actor == uuid.Nil || in.RequestID == uuid.Nil || in.InvoiceID == uuid.Nil || !models.ValidChequeRoutingCodes(in.BankCode, in.BranchCode) || in.ChequeNumber == "" || len(in.ChequeNumber) > 100 || in.BankName == "" || len(in.BankName) > 100 || len(in.Notes) > 500 || err != nil || !amount.IsPositive() || !amount.Round(2).Equal(amount) || amount.GreaterThan(decimal.RequireFromString("9999999999999.99")) || !validChequeDate(in.ReceivedDate, false) || !validChequeDate(in.ChequeDate, true) {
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
	if action != "reopen" && action != "deposit" && action != "clear" && action != "dishonour" && action != "cancel" && action != "represent" {
		return nil, ErrInvalidInput
	}
	in.Reason = strings.TrimSpace(in.Reason)
	if tenant == uuid.Nil || actor == uuid.Nil || id == uuid.Nil || in.RequestID == uuid.Nil || !validChequeDate(in.Date, false) || len(in.Reason) > 500 || ((action == "cancel" || action == "dishonour" || action == "represent" || action == "reopen") && in.Reason == "") || (action == "deposit" && in.BankAccountID == uuid.Nil) {
		return nil, ErrInvalidInput
	}
	// Resolve plan capability independently of the current cheque status.
	// The repository locks the instrument and decides whether a journal is needed.
	approvalAvailable := true
	if action == "clear" || action == "dishonour" {
		approvalAvailable = role == models.RoleProductOwner
		if !approvalAvailable && s.chequeFeatures != nil {
			var err error
			approvalAvailable, err = s.chequeFeatures.HasFeature(ctx, tenant, "approval_workflow")
			if err != nil {
				return nil, err
			}
		}
	}
	return s.repo.ActOnCheque(ctx, tenant, actor, id, action, in, approvalAvailable)
}

func (s *WorkspaceService) ListChequeEvents(ctx context.Context, tenant, id uuid.UUID, params models.PageParams) (*models.ChequeEventList, error) {
	return s.repo.ListChequeEvents(ctx, tenant, id, params)
}

func (s *WorkspaceService) GetCheque(ctx context.Context, tenant, id uuid.UUID) (*models.Cheque, error) {
	return s.repo.GetCheque(ctx, tenant, id)
}
func (s *WorkspaceService) CorrectCheque(ctx context.Context, tenant, actor, id uuid.UUID, role string, in models.CorrectChequeInput) (*models.Cheque, error) {
	if !middleware.ContextHasPermission(ctx, role, models.PermBankReconcile) && !middleware.ContextHasPermission(ctx, role, models.PermJournalWrite) {
		return nil, ErrAccountingForbidden
	}
	in.BankCode = strings.TrimSpace(in.BankCode)
	in.BranchCode = strings.TrimSpace(in.BranchCode)
	in.ChequeNumber = strings.ToUpper(strings.TrimSpace(in.ChequeNumber))
	in.BankName = strings.Join(strings.Fields(in.BankName), " ")
	in.Notes = strings.TrimSpace(in.Notes)
	in.Reason = strings.TrimSpace(in.Reason)
	if tenant == uuid.Nil || actor == uuid.Nil || id == uuid.Nil || in.RequestID == uuid.Nil || !models.ValidChequeRoutingCodes(in.BankCode, in.BranchCode) || in.ChequeNumber == "" || len(in.ChequeNumber) > 100 || in.BankName == "" || len(in.BankName) > 100 || len(in.Notes) > 500 || in.Reason == "" || len(in.Reason) > 500 || !validChequeDate(in.ReceivedDate, false) || !validChequeDate(in.ChequeDate, true) {
		return nil, ErrInvalidInput
	}
	return s.repo.CorrectCheque(ctx, tenant, actor, id, in)
}
