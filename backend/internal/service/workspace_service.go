package service

import (
	"context"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/storage"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/utils"
)

// WorkspaceService exposes tenant-scoped read/write models for the workspace screens.
type WorkspaceService struct {
	repo           *repository.WorkspaceRepository
	logoStore      storage.ReceiptStore
	chequeFeatures interface {
		HasFeature(context.Context, uuid.UUID, string) (bool, error)
	}
}

func NewWorkspaceService(repo *repository.WorkspaceRepository) *WorkspaceService {
	return &WorkspaceService{repo: repo}
}

func (s *WorkspaceService) ListBooks(
	ctx context.Context,
	tenantID uuid.UUID,
) ([]models.WorkspaceBook, error) {
	return s.repo.ListBooks(ctx, tenantID)
}

func (s *WorkspaceService) CreateAccount(
	ctx context.Context,
	tenantID uuid.UUID,
	in models.CreateAccountInput,
) (*models.WorkspaceAccount, error) {
	in.Code = strings.TrimSpace(in.Code)
	in.Name = strings.TrimSpace(in.Name)
	in.Type = strings.ToLower(strings.TrimSpace(in.Type))
	in.OpeningBalance = strings.TrimSpace(in.OpeningBalance)
	if in.OpeningBalance == "" {
		in.OpeningBalance = "0.00"
	}
	if in.Code == "" || in.Name == "" {
		return nil, ErrInvalidInput
	}
	switch in.Type {
	case "asset", "liability", "equity", "income", "expense", "cogs":
	default:
		return nil, ErrInvalidInput
	}
	if _, err := decimal.NewFromString(in.OpeningBalance); err != nil {
		return nil, ErrInvalidInput
	}
	return s.repo.CreateAccount(ctx, tenantID, in)
}

func (s *WorkspaceService) UpdateAccount(
	ctx context.Context,
	tenantID, accountID uuid.UUID,
	in models.UpdateAccountInput,
) (*models.WorkspaceAccount, error) {
	if tenantID == uuid.Nil || accountID == uuid.Nil {
		return nil, ErrInvalidInput
	}
	if in.Name != nil {
		trimmed := strings.TrimSpace(*in.Name)
		if trimmed == "" {
			return nil, ErrInvalidInput
		}
		in.Name = &trimmed
	}
	if in.Name == nil && in.IsActive == nil {
		return nil, ErrInvalidInput
	}
	return s.repo.UpdateAccount(ctx, tenantID, accountID, in)
}

func (s *WorkspaceService) ListAccounts(
	ctx context.Context,
	tenantID uuid.UUID,
	params models.PageParams,
) ([]models.WorkspaceAccount, models.PageMeta, error) {
	return s.repo.ListAccounts(ctx, tenantID, params)
}

func (s *WorkspaceService) ListJournals(
	ctx context.Context,
	tenantID uuid.UUID,
	params models.PageParams,
) ([]models.WorkspaceJournal, models.PageMeta, error) {
	return s.repo.ListJournals(ctx, tenantID, params)
}

func (s *WorkspaceService) ListCustomers(
	ctx context.Context,
	tenantID uuid.UUID,
	params models.PageParams,
) ([]models.WorkspaceCustomer, models.PageMeta, error) {
	return s.repo.ListCustomers(ctx, tenantID, params)
}

func (s *WorkspaceService) ListInvoices(
	ctx context.Context,
	tenantID uuid.UUID,
	params models.PageParams,
) ([]models.WorkspaceInvoice, models.PageMeta, error) {
	return s.repo.ListInvoices(ctx, tenantID, params)
}

func (s *WorkspaceService) ListTransactions(
	ctx context.Context,
	tenantID uuid.UUID,
	params models.PageParams,
) ([]models.WorkspaceTransaction, models.PageMeta, error) {
	return s.repo.ListTransactions(ctx, tenantID, params)
}

func (s *WorkspaceService) CreateTransaction(
	ctx context.Context,
	tenantID, actorID uuid.UUID,
	actorRole string,
	in models.CreateTransactionInput,
) (*models.WorkspaceTransaction, error) {
	in.BookType = strings.ToLower(strings.TrimSpace(in.BookType))
	in.TransactionDate = strings.TrimSpace(in.TransactionDate)
	in.Reference = strings.TrimSpace(in.Reference)
	in.Description = strings.TrimSpace(in.Description)
	in.Amount = strings.TrimSpace(in.Amount)

	if tenantID == uuid.Nil || actorID == uuid.Nil || in.Description == "" || in.TransactionDate == "" {
		return nil, ErrInvalidInput
	}
	if in.DebitAccountID == uuid.Nil || in.CreditAccountID == uuid.Nil || in.DebitAccountID == in.CreditAccountID {
		return nil, ErrInvalidInput
	}
	if d, err := time.Parse("2006-01-02", in.TransactionDate); err != nil || d.Format("2006-01-02") != in.TransactionDate {
		return nil, ErrInvalidInput
	}
	amt, err := decimal.NewFromString(in.Amount)
	if err != nil || !amt.IsPositive() || !amt.Round(2).Equal(amt) || amt.GreaterThan(decimal.RequireFromString("9999999999999.99")) {
		return nil, ErrInvalidInput
	}
	in.Amount = amt.StringFixed(2)

	var allowed bool
	switch in.BookType {
	case "cash":
		allowed = middleware.ContextHasPermission(ctx, actorRole, models.PermCashBookWrite) || middleware.ContextHasPermission(ctx, actorRole, models.PermJournalWrite)
	case "sales":
		allowed = middleware.ContextHasPermission(ctx, actorRole, models.PermSalesWrite) ||
			middleware.ContextHasPermission(ctx, actorRole, models.PermCashBookWrite) ||
			middleware.ContextHasPermission(ctx, actorRole, models.PermInvoicesPayment) ||
			middleware.ContextHasPermission(ctx, actorRole, models.PermJournalWrite)
	case "petty_cash":
		allowed = middleware.ContextHasPermission(ctx, actorRole, models.PermPettyCashManage) || middleware.ContextHasPermission(ctx, actorRole, models.PermJournalWrite)
	case "bank":
		allowed = middleware.ContextHasPermission(ctx, actorRole, models.PermBankReconcile) ||
			middleware.ContextHasPermission(ctx, actorRole, models.PermCashBookWrite) ||
			middleware.ContextHasPermission(ctx, actorRole, models.PermInvoicesPayment) ||
			middleware.ContextHasPermission(ctx, actorRole, models.PermJournalWrite)
	default:
		return nil, ErrInvalidInput
	}
	if !allowed {
		return nil, ErrAccountingForbidden
	}

	return s.repo.CreateTransaction(ctx, tenantID, actorID, in)
}

func (s *WorkspaceService) CreateCustomer(
	ctx context.Context,
	tenantID, actorID uuid.UUID,
	in models.CreateCustomerInput,
) (*models.WorkspaceCustomer, error) {
	in.Code = strings.TrimSpace(in.Code)
	in.Name = strings.TrimSpace(in.Name)
	in.Email = strings.TrimSpace(in.Email)
	in.Phone = strings.TrimSpace(in.Phone)
	in.CreditLimit = strings.TrimSpace(in.CreditLimit)

	if tenantID == uuid.Nil || actorID == uuid.Nil || in.Name == "" {
		return nil, ErrInvalidInput
	}
	if in.CreditLimit != "" {
		if !middleware.ContextHasPermission(ctx, "", models.PermCustomersCredit) {
			return nil, ErrAccountingForbidden
		}
		normalized, err := models.NormalizeOptionalCreditLimit(in.CreditLimit)
		if err != nil {
			return nil, ErrInvalidInput
		}
		in.CreditLimit = normalized
	}

	return s.repo.CreateCustomer(ctx, tenantID, actorID, in)
}

func (s *WorkspaceService) UpdateCustomer(
	ctx context.Context,
	tenantID, customerID uuid.UUID,
	in models.UpdateCustomerInput,
) (*models.WorkspaceCustomer, error) {
	if tenantID == uuid.Nil || customerID == uuid.Nil {
		return nil, ErrInvalidInput
	}
	if in.CreditLimit != nil {
		if !middleware.ContextHasPermission(ctx, "", models.PermCustomersCredit) {
			return nil, ErrAccountingForbidden
		}
		formatted, err := models.NormalizeOptionalCreditLimit(*in.CreditLimit)
		if err != nil {
			return nil, ErrInvalidInput
		}
		in.CreditLimit = &formatted
	}
	return s.repo.UpdateCustomer(ctx, tenantID, customerID, in)
}

func (s *WorkspaceService) CreateInvoice(
	ctx context.Context,
	tenantID, actorID uuid.UUID,
	in models.CreateInvoiceInput,
) (*models.WorkspaceInvoice, error) {
	in.InvoiceNumber = strings.TrimSpace(in.InvoiceNumber)
	// Enforce tamper-proof server date on invoice creation.
	in.InvoiceDate = models.ColomboBusinessDate(time.Now())
	if in.InvoiceType == "" {
		in.InvoiceType = "credit"
	}
	if in.InvoiceType != "credit" && in.InvoiceType != "cash" {
		return nil, ErrInvalidInput
	}
	if in.InvoiceType == "cash" {
		in.DueDate = in.InvoiceDate
	}
	in.DueDate = strings.TrimSpace(in.DueDate)
	if tenantID == uuid.Nil || actorID == uuid.Nil || in.CustomerID == uuid.Nil ||
		in.DueDate == "" || len(in.Lines) == 0 {
		return nil, ErrInvalidInput
	}
	if in.DueDate < in.InvoiceDate {
		return nil, ErrInvalidInput
	}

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
	created, err := s.repo.CreateInvoice(ctx, tenantID, actorID, in, totals)
	if err != nil {
		return nil, err
	}
	if !in.PayNow {
		return created, nil
	}
	return s.settleInvoiceNow(ctx, tenantID, actorID, created, totals, in)
}

// settleInvoiceNow issues a freshly created invoice and records the matching
// receipt for the chosen method. The receipt follows the normal approval queue,
// so cash hits the ledger only once its journal is approved and posted.
func (s *WorkspaceService) settleInvoiceNow(
	ctx context.Context,
	tenantID, actorID uuid.UUID,
	created *models.WorkspaceInvoice,
	totals models.InvoiceTotals,
	in models.CreateInvoiceInput,
) (*models.WorkspaceInvoice, error) {
	method := strings.ToLower(strings.TrimSpace(in.PaymentMethod))
	switch method {
	case "cash", "card", "bank_transfer":
	default:
		return nil, ErrInvalidInput
	}
	amount, err := decimal.NewFromString(totals.TotalAmount)
	if err != nil || !amount.IsPositive() {
		return nil, ErrInvalidInput
	}
	paymentDate, err := time.Parse("2006-01-02", created.InvoiceDate)
	if err != nil {
		return nil, ErrInvalidInput
	}
	sent, err := s.repo.TransitionInvoiceStatus(ctx, tenantID, created.ID, []string{"draft"}, "sent", workspaceInvoiceActor(ctx))
	if err != nil {
		return nil, err
	}
	ac, _ := middleware.FromContext(ctx)
	audit := &models.AuditLog{
		TenantID: tenantID, ActorID: &actorID, EventType: "ACC.INVOICE_PAYMENT_REQUESTED",
		ResourceType: "invoice", ResourceID: created.ID.String(), Action: "CREATE", Status: "success",
		Metadata: map[string]any{"amount": amount.StringFixed(2), "payment_method": method},
	}
	if ac != nil {
		audit.ActorEmail, audit.ActorRole = ac.Email, ac.Role
	}
	payment := &models.InvoicePaymentRequest{
		TenantID: tenantID, InvoiceID: created.ID, PaymentDate: paymentDate,
		Amount: amount, PaymentMethod: method, Reference: strings.TrimSpace(in.PaymentReference),
		CreatedBy: actorID,
	}
	autoSubmit := !middleware.ContextHasPermission(ctx, "", models.PermJournalWrite)
	if err := s.repo.CreateInvoiceReceipt(ctx, payment, autoSubmit, audit); err != nil {
		return nil, err
	}
	return sent, nil
}

func (s *WorkspaceService) SendInvoice(ctx context.Context, tenantID, invoiceID uuid.UUID) (*models.WorkspaceInvoice, error) {
	return s.repo.TransitionInvoiceStatus(ctx, tenantID, invoiceID, []string{"draft"}, "sent", workspaceInvoiceActor(ctx))
}

func (s *WorkspaceService) CancelInvoice(ctx context.Context, tenantID, invoiceID uuid.UUID) (*models.WorkspaceInvoice, error) {
	return s.repo.TransitionInvoiceStatus(ctx, tenantID, invoiceID, []string{"draft", "sent"}, "cancelled", workspaceInvoiceActor(ctx))
}

func (s *WorkspaceService) GenerateInvoicePDF(
	ctx context.Context,
	tenantID, invoiceID uuid.UUID,
) ([]byte, string, error) {
	inv, subtotal, taxAmount, lines, err := s.repo.GetInvoicePDFData(ctx, tenantID, invoiceID)
	if err != nil {
		return nil, "", err
	}
	pdfLines := make([]utils.InvoicePDFLine, 0, len(lines))
	for _, l := range lines {
		pdfLines = append(pdfLines, utils.InvoicePDFLine{
			Description: l.Description,
			Quantity:    l.Quantity,
			UnitPrice:   l.UnitPrice,
			LineTotal:   l.LineTotal,
		})
	}
	company, branch, logoKey, err := s.repo.GetDocumentIssuer(ctx, tenantID)
	if err != nil {
		return nil, "", err
	}
	var logo []byte
	if logoKey != "" && s.logoStore != nil {
		if logo, err = readStoredLogo(ctx, s.logoStore, logoKey); err != nil {
			return nil, "", err
		}
	}
	pdf, err := utils.BuildInvoicePDF(utils.InvoicePDFData{
		InvoiceNumber:  inv.InvoiceNumber,
		CustomerName:   inv.CustomerName,
		InvoiceType:    inv.InvoiceType,
		InvoiceDate:    inv.InvoiceDate,
		DueDate:        inv.DueDate,
		Status:         inv.Status,
		Subtotal:       subtotal,
		DiscountAmount: inv.DiscountAmount,
		TaxAmount:      taxAmount,
		TotalAmount:    inv.TotalAmount,
		PaidAmount:     inv.PaidAmount,
		Outstanding:    inv.Outstanding,
		Company:        company,
		Branch:         branch,
		Lines:          pdfLines,
	}, logo)
	if err != nil {
		return nil, "", err
	}
	filename := "invoice-" + strings.ReplaceAll(inv.InvoiceNumber, " ", "_") + ".pdf"
	return pdf, filename, nil
}

func (s *WorkspaceService) GetTrialBalance(
	ctx context.Context,
	tenantID uuid.UUID,
	asOf string,
) (*models.TrialBalanceReport, error) {
	raw, err := s.repo.QueryPostedAccountBalances(ctx, tenantID, "", strings.TrimSpace(asOf))
	if err != nil {
		return nil, err
	}
	totalDebits := decimal.Zero
	totalCredits := decimal.Zero
	for i := range raw {
		d, _ := decimal.NewFromString(raw[i].DebitTotal)
		c, _ := decimal.NewFromString(raw[i].CreditTotal)
		raw[i].DebitTotal = d.StringFixed(2)
		raw[i].CreditTotal = c.StringFixed(2)
		raw[i].Balance = d.Sub(c).StringFixed(2)
		totalDebits = totalDebits.Add(d)
		totalCredits = totalCredits.Add(c)
	}
	return &models.TrialBalanceReport{
		AsOf:         strings.TrimSpace(asOf),
		Lines:        raw,
		TotalDebits:  totalDebits.StringFixed(2),
		TotalCredits: totalCredits.StringFixed(2),
		Balanced:     totalDebits.Equal(totalCredits),
	}, nil
}

func (s *WorkspaceService) GetProfitAndLoss(
	ctx context.Context,
	tenantID uuid.UUID,
	fromDate, toDate string,
) (*models.ProfitAndLossReport, error) {
	raw, err := s.repo.QueryPostedAccountBalances(ctx, tenantID, strings.TrimSpace(fromDate), strings.TrimSpace(toDate))
	if err != nil {
		return nil, err
	}
	report := &models.ProfitAndLossReport{
		From:     strings.TrimSpace(fromDate),
		To:       strings.TrimSpace(toDate),
		Income:   make([]models.ReportAccountLine, 0),
		COGS:     make([]models.ReportAccountLine, 0),
		Expenses: make([]models.ReportAccountLine, 0),
	}
	totalIncome := decimal.Zero
	totalCOGS := decimal.Zero
	totalExpenses := decimal.Zero

	for _, line := range raw {
		d, _ := decimal.NewFromString(line.DebitTotal)
		c, _ := decimal.NewFromString(line.CreditTotal)
		line.DebitTotal = d.StringFixed(2)
		line.CreditTotal = c.StringFixed(2)
		switch line.Type {
		case "income":
			bal := c.Sub(d)
			line.Balance = bal.StringFixed(2)
			totalIncome = totalIncome.Add(bal)
			report.Income = append(report.Income, line)
		case "cogs":
			bal := d.Sub(c)
			line.Balance = bal.StringFixed(2)
			totalCOGS = totalCOGS.Add(bal)
			report.COGS = append(report.COGS, line)
		case "expense":
			bal := d.Sub(c)
			line.Balance = bal.StringFixed(2)
			totalExpenses = totalExpenses.Add(bal)
			report.Expenses = append(report.Expenses, line)
		}
	}
	grossProfit := totalIncome.Sub(totalCOGS)
	netProfit := grossProfit.Sub(totalExpenses)
	report.TotalIncome = totalIncome.StringFixed(2)
	report.TotalCOGS = totalCOGS.StringFixed(2)
	report.GrossProfit = grossProfit.StringFixed(2)
	report.TotalExpenses = totalExpenses.StringFixed(2)
	report.NetProfit = netProfit.StringFixed(2)
	return report, nil
}

func (s *WorkspaceService) GetBalanceSheet(
	ctx context.Context,
	tenantID uuid.UUID,
	asOf string,
) (*models.BalanceSheetReport, error) {
	raw, err := s.repo.QueryPostedAccountBalances(ctx, tenantID, "", strings.TrimSpace(asOf))
	if err != nil {
		return nil, err
	}
	report := &models.BalanceSheetReport{
		AsOf:        strings.TrimSpace(asOf),
		Assets:      make([]models.ReportAccountLine, 0),
		Liabilities: make([]models.ReportAccountLine, 0),
		Equity:      make([]models.ReportAccountLine, 0),
	}
	totalAssets := decimal.Zero
	totalLiabilities := decimal.Zero
	totalEquity := decimal.Zero
	retained := decimal.Zero

	for _, line := range raw {
		d, _ := decimal.NewFromString(line.DebitTotal)
		c, _ := decimal.NewFromString(line.CreditTotal)
		line.DebitTotal = d.StringFixed(2)
		line.CreditTotal = c.StringFixed(2)
		switch line.Type {
		case "asset":
			bal := d.Sub(c)
			line.Balance = bal.StringFixed(2)
			totalAssets = totalAssets.Add(bal)
			report.Assets = append(report.Assets, line)
		case "liability":
			bal := c.Sub(d)
			line.Balance = bal.StringFixed(2)
			totalLiabilities = totalLiabilities.Add(bal)
			report.Liabilities = append(report.Liabilities, line)
		case "equity":
			bal := c.Sub(d)
			line.Balance = bal.StringFixed(2)
			totalEquity = totalEquity.Add(bal)
			report.Equity = append(report.Equity, line)
		case "income":
			retained = retained.Add(c.Sub(d))
		case "cogs", "expense":
			retained = retained.Sub(d.Sub(c))
		}
	}
	totalEquityWithRetained := totalEquity.Add(retained)
	report.RetainedEarnings = retained.StringFixed(2)
	report.TotalAssets = totalAssets.StringFixed(2)
	report.TotalLiabilities = totalLiabilities.StringFixed(2)
	report.TotalEquity = totalEquityWithRetained.StringFixed(2)
	report.Balanced = totalAssets.Equal(totalLiabilities.Add(totalEquityWithRetained))
	return report, nil
}

func (s *WorkspaceService) GetCashFlow(
	ctx context.Context,
	tenantID uuid.UUID,
	fromDate, toDate string,
) (*models.CashFlowReport, error) {
	books, err := s.repo.QueryPostedCashFlow(ctx, tenantID, strings.TrimSpace(fromDate), strings.TrimSpace(toDate))
	if err != nil {
		return nil, err
	}
	totalIn := decimal.Zero
	totalOut := decimal.Zero
	for i := range books {
		inVal, _ := decimal.NewFromString(books[i].Inflows)
		outVal, _ := decimal.NewFromString(books[i].Outflows)
		books[i].Inflows = inVal.StringFixed(2)
		books[i].Outflows = outVal.StringFixed(2)
		books[i].NetFlow = inVal.Sub(outVal).StringFixed(2)
		totalIn = totalIn.Add(inVal)
		totalOut = totalOut.Add(outVal)
	}
	return &models.CashFlowReport{
		From:          strings.TrimSpace(fromDate),
		To:            strings.TrimSpace(toDate),
		Books:         books,
		TotalInflows:  totalIn.StringFixed(2),
		TotalOutflows: totalOut.StringFixed(2),
		NetCashFlow:   totalIn.Sub(totalOut).StringFixed(2),
	}, nil
}

var branchConfigurableRoles = []string{
	models.RoleBranchAdmin,
	models.RoleAccountant,
	models.RoleCashier,
	models.RoleSalesperson,
	models.RoleViewer,
}

var branchConfigurablePermissions = []string{
	models.PermAccountsManage,
	models.PermJournalWrite,
	models.PermJournalApprove,
	models.PermJournalPost,
	models.PermJournalReverse,
	models.PermCashBookWrite,
	models.PermSalesWrite,
	models.PermCustomersManage,
	models.PermCustomersCredit,
	models.PermSuppliersManage,
	models.PermBillsWrite,
	models.PermBillsPay,
	models.PermInvoicesCancel,
	models.PermInvoicesPayment,
	models.PermPettyCashManage,
	models.PermBankReconcile,
	models.PermBankChequeIssue,
	models.PermBankStmtImport,
	models.PermReportsView,
	models.PermReportsExport,
	models.PermPeriodClose,
	models.PermAuditView,
	models.PermUsersManage,
	models.PermSettingsManage,
}

func isBranchConfigurableRole(role string) bool {
	for _, r := range branchConfigurableRoles {
		if r == role {
			return true
		}
	}
	return false
}

func isBranchConfigurablePermission(perm string) bool {
	for _, p := range branchConfigurablePermissions {
		if p == perm {
			return true
		}
	}
	return false
}

func (s *WorkspaceService) GetBranchCapabilities(
	ctx context.Context,
	tenantID uuid.UUID,
) (*models.BranchCapabilitiesMatrix, error) {
	overrides, settings, err := s.repo.GetBranchCapabilitiesOverrides(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	rows := make([]models.BranchRoleCapabilityRow, 0, len(branchConfigurableRoles))
	for _, role := range branchConfigurableRoles {
		perms := make(map[string]bool, len(branchConfigurablePermissions))
		for _, perm := range branchConfigurablePermissions {
			granted := models.HasPermission(role, perm)
			if roleOv, ok := overrides[role]; ok {
				if val, exists := roleOv[perm]; exists {
					granted = val
				}
			}
			if perm == models.PermAuditView && !models.HasPermission(role, perm) {
				granted = false
			}
			perms[perm] = granted
		}
		rows = append(rows, models.BranchRoleCapabilityRow{
			Role:        role,
			Permissions: perms,
		})
	}
	return &models.BranchCapabilitiesMatrix{
		Roles:            rows,
		WorkflowSettings: settings,
	}, nil
}

func (s *WorkspaceService) SaveBranchCapabilities(
	ctx context.Context,
	tenantID, actorID uuid.UUID,
	in models.BranchCapabilitiesMatrix,
) (*models.BranchCapabilitiesMatrix, error) {
	if tenantID == uuid.Nil || actorID == uuid.Nil {
		return nil, ErrInvalidInput
	}
	sanitized := models.BranchCapabilitiesMatrix{
		WorkflowSettings: in.WorkflowSettings,
		Roles:            make([]models.BranchRoleCapabilityRow, 0, len(in.Roles)),
	}
	for _, row := range in.Roles {
		if !isBranchConfigurableRole(row.Role) {
			return nil, ErrInvalidInput
		}
		cleanPerms := make(map[string]bool)
		for perm, granted := range row.Permissions {
			if perm == models.PermAuditView && granted && !models.HasPermission(row.Role, perm) {
				return nil, ErrAccountingForbidden
			}
			if !isBranchConfigurablePermission(perm) {
				return nil, ErrAccountingForbidden
			}
			cleanPerms[perm] = granted
		}
		sanitized.Roles = append(sanitized.Roles, models.BranchRoleCapabilityRow{
			Role:        row.Role,
			Permissions: cleanPerms,
		})
	}
	if err := s.repo.SaveBranchCapabilities(ctx, tenantID, actorID, sanitized); err != nil {
		return nil, err
	}
	return s.GetBranchCapabilities(ctx, tenantID)
}

func (s *WorkspaceService) ResetBranchCapabilities(
	ctx context.Context,
	tenantID uuid.UUID,
) (*models.BranchCapabilitiesMatrix, error) {
	if tenantID == uuid.Nil {
		return nil, ErrInvalidInput
	}
	if err := s.repo.ResetBranchCapabilities(ctx, tenantID); err != nil {
		return nil, err
	}
	return s.GetBranchCapabilities(ctx, tenantID)
}

func (s *WorkspaceService) ListSuppliers(ctx context.Context, tenantID uuid.UUID, params models.PageParams) ([]models.WorkspaceSupplier, models.PageMeta, error) {
	return s.repo.ListSuppliers(ctx, tenantID, params)
}

func (s *WorkspaceService) CreateSupplier(ctx context.Context, tenantID, actorID uuid.UUID, in models.CreateSupplierInput) (*models.WorkspaceSupplier, error) {
	in.Code = strings.TrimSpace(in.Code)
	in.Name = strings.TrimSpace(in.Name)
	in.Email = strings.TrimSpace(in.Email)
	in.Phone = strings.TrimSpace(in.Phone)
	if tenantID == uuid.Nil || actorID == uuid.Nil || in.Name == "" {
		return nil, ErrInvalidInput
	}
	return s.repo.CreateSupplier(ctx, tenantID, actorID, in)
}

func (s *WorkspaceService) UpdateSupplier(ctx context.Context, tenantID, supplierID uuid.UUID, in models.UpdateSupplierInput) (*models.WorkspaceSupplier, error) {
	if tenantID == uuid.Nil || supplierID == uuid.Nil {
		return nil, ErrInvalidInput
	}
	return s.repo.UpdateSupplier(ctx, tenantID, supplierID, in)
}

func (s *WorkspaceService) ListBills(ctx context.Context, tenantID uuid.UUID, params models.PageParams) ([]models.WorkspaceBill, models.PageMeta, error) {
	return s.repo.ListBills(ctx, tenantID, params)
}

func (s *WorkspaceService) CreateBill(ctx context.Context, tenantID, actorID uuid.UUID, in models.CreateBillInput) (*models.WorkspaceBill, error) {
	in.BillNumber = strings.TrimSpace(in.BillNumber)
	in.BillDate = strings.TrimSpace(in.BillDate)
	in.DueDate = strings.TrimSpace(in.DueDate)
	in.Description = strings.TrimSpace(in.Description)
	amt, err := decimal.NewFromString(strings.TrimSpace(in.TotalAmount))
	if err != nil || !amt.IsPositive() || tenantID == uuid.Nil || actorID == uuid.Nil || in.SupplierID == uuid.Nil || in.BillNumber == "" || in.BillDate == "" || in.DueDate == "" {
		return nil, ErrInvalidInput
	}
	in.TotalAmount = amt.StringFixed(2)
	return s.repo.CreateBill(ctx, tenantID, actorID, in)
}

func (s *WorkspaceService) RecordBillPayment(ctx context.Context, tenantID, billID, actorID uuid.UUID, in models.RecordBillPaymentInput) (*models.WorkspaceBill, error) {
	rawAmount := strings.TrimSpace(in.Amount)
	if !regexp.MustCompile(`^[0-9]+(\.[0-9]{1,2})?$`).MatchString(rawAmount) {
		return nil, ErrInvalidInput
	}
	amt, err := decimal.NewFromString(rawAmount)
	if err != nil || !amt.IsPositive() || !amt.Round(2).Equal(amt) {
		return nil, ErrInvalidInput
	}
	return s.repo.RecordBillPayment(ctx, tenantID, billID, actorID, amt.StringFixed(2), in.RequestID)
}

func (s *WorkspaceService) GetGovernancePolicy(ctx context.Context, tenantID uuid.UUID) (*models.GovernancePolicy, error) {
	return s.repo.GetEffectiveGovernancePolicy(ctx, tenantID)
}

func (s *WorkspaceService) UpsertGovernancePolicy(ctx context.Context, tenantID, actorID uuid.UUID, in models.GovernancePolicy) (*models.GovernancePolicy, error) {
	thr, err := decimal.NewFromString(strings.TrimSpace(in.ApprovalThresholdLKR))
	if err != nil || thr.IsNegative() {
		return nil, ErrInvalidInput
	}
	outThr, err := decimal.NewFromString(strings.TrimSpace(in.OutgoingThresholdLKR))
	if err != nil || outThr.IsNegative() {
		return nil, ErrInvalidInput
	}
	in.ApprovalThresholdLKR = thr.StringFixed(2)
	in.OutgoingThresholdLKR = outThr.StringFixed(2)
	if strings.TrimSpace(in.PettyCashVoucherCapLKR) == "" {
		in.PettyCashVoucherCapLKR = "10000.00"
	}
	if strings.TrimSpace(in.MaxDiscountPercent) == "" {
		in.MaxDiscountPercent = "5.00"
	}
	if strings.TrimSpace(in.CashVarianceToleranceLKR) == "" {
		in.CashVarianceToleranceLKR = "500.00"
	}
	return s.repo.UpsertGovernancePolicy(ctx, tenantID, actorID, in)
}

func (s *WorkspaceService) ListPolicyChangeRequests(ctx context.Context, tenantID uuid.UUID) ([]models.PolicyChangeRequest, error) {
	return s.repo.ListPolicyChangeRequests(ctx, tenantID)
}

func (s *WorkspaceService) CreatePolicyChangeRequest(ctx context.Context, branchTenantID, actorID uuid.UUID, in models.CreatePolicyChangeRequestInput) (*models.PolicyChangeRequest, error) {
	in.Reason = strings.TrimSpace(in.Reason)
	if len(in.Reason) < 3 {
		return nil, ErrInvalidInput
	}
	thr, err := decimal.NewFromString(strings.TrimSpace(in.ProposedThresholdLKR))
	if err != nil || thr.IsNegative() {
		return nil, ErrInvalidInput
	}
	outThr, err := decimal.NewFromString(strings.TrimSpace(in.ProposedOutgoingThresholdLKR))
	if err != nil || outThr.IsNegative() {
		return nil, ErrInvalidInput
	}
	in.ProposedThresholdLKR = thr.StringFixed(2)
	in.ProposedOutgoingThresholdLKR = outThr.StringFixed(2)
	return s.repo.CreatePolicyChangeRequest(ctx, branchTenantID, actorID, in)
}

func (s *WorkspaceService) ReviewPolicyChangeRequest(ctx context.Context, actorTenantID, actorID, reqID uuid.UUID, actorRole, decision, note string) (*models.PolicyChangeRequest, error) {
	switch decision {
	case "approved", "rejected", "escalated_to_firm":
	default:
		return nil, ErrInvalidInput
	}
	return s.repo.ReviewPolicyChangeRequest(ctx, actorTenantID, actorID, reqID, actorRole, decision, strings.TrimSpace(note))
}

func (s *WorkspaceService) GetBankReconciliation(ctx context.Context, tenantID uuid.UUID) (*models.BankReconciliationSummary, error) {
	lines, txns, err := s.repo.GetBankReconciliation(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	stmtBal := decimal.Zero
	clearedBal := decimal.Zero
	matched := 0
	unmatched := 0
	for _, l := range lines {
		amt, _ := decimal.NewFromString(l.Amount)
		signed := amt
		if l.Direction == "debit" {
			signed = amt.Neg()
		}
		stmtBal = stmtBal.Add(signed)
		if l.Status == "matched" {
			clearedBal = clearedBal.Add(signed)
			matched++
		} else if l.Status == "unmatched" {
			unmatched++
		}
	}
	return &models.BankReconciliationSummary{
		StatementLines:   lines,
		BookTransactions: txns,
		StatementBalance: stmtBal.StringFixed(2),
		ClearedBalance:   clearedBal.StringFixed(2),
		Difference:       stmtBal.Sub(clearedBal).StringFixed(2),
		UnmatchedCount:   unmatched,
		MatchedCount:     matched,
	}, nil
}

func (s *WorkspaceService) CreateBankStatementLines(
	ctx context.Context,
	tenantID, actorID uuid.UUID,
	inputs []models.CreateBankStatementLineInput,
) ([]models.BankStatementLine, error) {
	if tenantID == uuid.Nil || actorID == uuid.Nil || len(inputs) == 0 {
		return nil, ErrInvalidInput
	}
	clean := make([]models.CreateBankStatementLineInput, 0, len(inputs))
	for _, in := range inputs {
		in.StatementDate = strings.TrimSpace(in.StatementDate)
		in.Description = strings.TrimSpace(in.Description)
		in.Reference = strings.TrimSpace(in.Reference)
		in.Direction = strings.ToLower(strings.TrimSpace(in.Direction))
		if in.Direction == "" {
			in.Direction = "credit"
		}
		day, dateErr := time.Parse("2006-01-02", in.StatementDate)
		if dateErr != nil || day.Format("2006-01-02") != in.StatementDate {
			return nil, ErrInvalidInput
		}
		rawAmount := strings.TrimSpace(in.Amount)
		if !regexp.MustCompile(`^[0-9]+(\.[0-9]{1,2})?$`).MatchString(rawAmount) {
			return nil, ErrInvalidInput
		}
		amt, err := decimal.NewFromString(rawAmount)
		if err != nil || !amt.IsPositive() || in.StatementDate == "" || in.Description == "" || (in.Direction != "credit" && in.Direction != "debit") {
			return nil, ErrInvalidInput
		}
		in.Amount = amt.StringFixed(2)
		clean = append(clean, in)
	}
	return s.repo.CreateBankStatementLines(ctx, tenantID, actorID, clean)
}

func (s *WorkspaceService) MatchBankStatementLine(
	ctx context.Context,
	tenantID, lineID, actorID uuid.UUID,
	matched bool,
	txnID *uuid.UUID,
) (*models.BankStatementLine, error) {
	if tenantID == uuid.Nil || lineID == uuid.Nil || actorID == uuid.Nil {
		return nil, ErrInvalidInput
	}
	return s.repo.SetBankStatementLineMatch(ctx, tenantID, lineID, actorID, matched, txnID)
}

func (s *WorkspaceService) PeekNextDocumentNumber(ctx context.Context, tenantID uuid.UUID, docType string) (string, error) {
	docType = strings.ToLower(strings.TrimSpace(docType))
	if tenantID == uuid.Nil || (docType != "customer" && docType != "supplier" && docType != "invoice") {
		return "", ErrInvalidInput
	}
	return s.repo.PeekNextDocumentNumber(ctx, tenantID, docType)
}

func (s *WorkspaceService) GetARAgingReport(ctx context.Context, tenantID uuid.UUID, asOf string) (*models.ARAgingReport, error) {
	if tenantID == uuid.Nil {
		return nil, ErrInvalidInput
	}
	return s.repo.GetARAgingReport(ctx, tenantID, asOf)
}

func (s *WorkspaceService) GetDailyCloseSummary(ctx context.Context, tenantID uuid.UUID, closeDate string) (*models.DailyCloseSummary, error) {
	if tenantID == uuid.Nil {
		return nil, ErrInvalidInput
	}
	return s.repo.GetDailyCloseSummary(ctx, tenantID, closeDate)
}

func (s *WorkspaceService) SubmitDailyClose(ctx context.Context, tenantID, actorID uuid.UUID, in models.SubmitDailyCloseInput) (*models.DailyCashClose, error) {
	if tenantID == uuid.Nil || actorID == uuid.Nil {
		return nil, ErrInvalidInput
	}
	amt, err := decimal.NewFromString(strings.TrimSpace(in.CountedCash))
	if err != nil || amt.IsNegative() {
		return nil, ErrInvalidInput
	}
	in.CountedCash = amt.StringFixed(2)
	return s.repo.SubmitDailyClose(ctx, tenantID, actorID, in)
}

func (s *WorkspaceService) ApproveDailyClose(ctx context.Context, tenantID, closeID, actorID uuid.UUID, actorRole string) (*models.DailyCashClose, error) {
	if tenantID == uuid.Nil || closeID == uuid.Nil || actorID == uuid.Nil {
		return nil, ErrInvalidInput
	}
	return s.repo.ApproveDailyClose(ctx, tenantID, closeID, actorID, actorRole)
}

func (s *WorkspaceService) RejectDailyClose(ctx context.Context, tenantID, closeID, actorID uuid.UUID) (*models.DailyCashClose, error) {
	if tenantID == uuid.Nil || closeID == uuid.Nil || actorID == uuid.Nil {
		return nil, ErrInvalidInput
	}
	return s.repo.RejectDailyClose(ctx, tenantID, closeID, actorID)
}

func (s *WorkspaceService) FinancialOverview(ctx context.Context, tenantID uuid.UUID) (*models.FinancialOverview, error) {
	return s.repo.FinancialOverview(ctx, tenantID)
}

func (s *WorkspaceService) SetChequeFeatureChecker(checker interface {
	HasFeature(context.Context, uuid.UUID, string) (bool, error)
}) { s.chequeFeatures = checker }

// SetLogoStore enables the workspace logo on invoice PDFs.
func (s *WorkspaceService) SetLogoStore(store storage.ReceiptStore) { s.logoStore = store }
