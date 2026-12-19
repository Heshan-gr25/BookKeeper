package models

import "github.com/google/uuid"

// WorkspaceAccount is a read projection of an account plus its chart type.
type WorkspaceAccount struct {
	BookPurpose    string    `json:"book_purpose"`
	ID             uuid.UUID `json:"id"`
	Code           string    `json:"code"`
	Name           string    `json:"name"`
	Type           string    `json:"type"`
	OpeningBalance string    `json:"opening_balance"`
	CurrentBalance string    `json:"current_balance"`
	IsActive       bool      `json:"is_active"`
}

// WorkspaceJournal is a read projection of a journal entry with its book and debit total.
type WorkspaceJournal struct {
	ID          uuid.UUID `json:"id"`
	Reference   string    `json:"reference"`
	Description string    `json:"description"`
	EntryDate   string    `json:"entry_date"`
	State       string    `json:"state"`
	BookType    string    `json:"book_type"`
	Amount      string    `json:"amount"`
}

// WorkspaceCustomer is a firm-level customer with branch terms and invoice exposure.
type WorkspaceCustomer struct {
	ID           uuid.UUID `json:"id"`
	Code         string    `json:"code"`
	Name         string    `json:"name"`
	Email        string    `json:"email"`
	Phone        string    `json:"phone"`
	CreditLimit  *string   `json:"credit_limit"`
	OpenInvoices int       `json:"open_invoices"`
	Outstanding  string    `json:"outstanding"`
	IsActive     bool      `json:"is_active"`
}

// WorkspaceInvoice is a branch invoice with its derived outstanding balance.
type WorkspaceInvoice struct {
	PendingChequeAmount string    `json:"pending_cheque_amount"`
	CustomerID          uuid.UUID `json:"customer_id"`
	InvoiceType         string    `json:"invoice_type"`
	PendingAmount       string    `json:"pending_amount"`
	AvailableToCollect  string    `json:"available_to_collect"`
	ID                  uuid.UUID `json:"id"`
	InvoiceNumber       string    `json:"invoice_number"`
	CustomerName        string    `json:"customer_name"`
	InvoiceDate         string    `json:"invoice_date"`
	DueDate             string    `json:"due_date"`
	Status              string    `json:"status"`
	TotalAmount         string    `json:"total_amount"`
	DiscountType        string    `json:"discount_type"`
	DiscountAmount      string    `json:"discount_amount"`
	DiscountPercent     string    `json:"discount_percent"`
	PaidAmount          string    `json:"paid_amount"`
	Outstanding         string    `json:"outstanding"`
}

// WorkspaceTransaction is a branch transaction batch linked to its journal state and book.
type WorkspaceTransaction struct {
	MovementKind    string    `json:"movement_kind"`
	BookDebits      string    `json:"book_debits,omitempty"`
	BookCredits     string    `json:"book_credits,omitempty"`
	ID              uuid.UUID `json:"id"`
	JournalEntryID  uuid.UUID `json:"journal_entry_id"`
	Reference       string    `json:"reference"`
	Description     string    `json:"description"`
	TransactionDate string    `json:"transaction_date"`
	BookType        string    `json:"book_type"`
	State           string    `json:"state"`
	Amount          string    `json:"amount"`
	CreatedAt       string    `json:"created_at,omitempty"`
}

// WorkspaceBook is a branch accounting book (cash, sales, petty_cash, bank).
type WorkspaceBook struct {
	ID       uuid.UUID `json:"id"`
	BookType string    `json:"book_type"`
	Name     string    `json:"name"`
	IsActive bool      `json:"is_active"`
}

// CreateAccountInput is the payload for creating a branch posting account.
type CreateAccountInput struct {
	Code           string `json:"code"`
	Name           string `json:"name"`
	Type           string `json:"type"`
	OpeningBalance string `json:"opening_balance"`
}

// UpdateAccountInput is the payload for updating a branch posting account.
type UpdateAccountInput struct {
	Name     *string `json:"name,omitempty"`
	IsActive *bool   `json:"is_active,omitempty"`
}

// CreateTransactionInput records a double-entry book transaction (cash, sales, petty_cash, bank).
type CreateTransactionInput struct {
	RequestID       uuid.UUID `json:"request_id,omitempty"`
	BookType        string    `json:"book_type"`
	TransactionDate string    `json:"transaction_date"`
	Reference       string    `json:"reference"`
	Description     string    `json:"description"`
	DebitAccountID  uuid.UUID `json:"debit_account_id"`
	CreditAccountID uuid.UUID `json:"credit_account_id"`
	Amount          string    `json:"amount"`
}

// CreateCustomerInput creates a firm-level customer linked to the current branch.
type CreateCustomerInput struct {
	Code        string `json:"code"`
	Name        string `json:"name"`
	Email       string `json:"email"`
	Phone       string `json:"phone"`
	CreditLimit string `json:"credit_limit"`
}

// UpdateCustomerInput updates a customer's branch details or active status.
type UpdateCustomerInput struct {
	Name        *string `json:"name,omitempty"`
	Email       *string `json:"email,omitempty"`
	Phone       *string `json:"phone,omitempty"`
	CreditLimit *string `json:"credit_limit,omitempty"`
	IsActive    *bool   `json:"is_active,omitempty"`
}

// Discount modes select whether an invoice or line discount is entered as a
// percentage of the taxable base or as a fixed LKR amount.
const (
	DiscountTypePercent = "percent"
	DiscountTypeAmount  = "amount"
)

// CreateInvoiceLineInput is a single line item on a new invoice.
// DiscountType ("percent" default, or "amount") selects which of the two
// discount fields is applied to the line.
type CreateInvoiceLineInput struct {
	Description     string `json:"description"`
	Quantity        string `json:"quantity"`
	UnitPrice       string `json:"unit_price"`
	TaxRate         string `json:"tax_rate"`
	DiscountType    string `json:"discount_type"`
	DiscountPercent string `json:"discount_percent"`
	DiscountAmount  string `json:"discount_amount"`
}

// CreateInvoiceInput creates a draft branch invoice with line items. When
// PayNow is set the invoice is issued and a receipt for the chosen PaymentMethod
// is created in the same request.
type CreateInvoiceInput struct {
	InvoiceType      string                   `json:"invoice_type"`
	CustomerID       uuid.UUID                `json:"customer_id"`
	InvoiceNumber    string                   `json:"invoice_number"`
	InvoiceDate      string                   `json:"invoice_date"`
	DueDate          string                   `json:"due_date"`
	DiscountType     string                   `json:"discount_type"`
	DiscountPercent  string                   `json:"discount_percent"`
	DiscountAmount   string                   `json:"discount_amount"`
	PayNow           bool                     `json:"pay_now"`
	PaymentMethod    string                   `json:"payment_method"`
	PaymentReference string                   `json:"payment_reference"`
	Lines            []CreateInvoiceLineInput `json:"lines"`
}

// InvoiceTotals is the server-computed money for a new invoice, as 2dp strings.
// DiscountPercent reports the effective percentage even when the discount was
// entered as a fixed amount, so downstream reporting stays comparable.
type InvoiceTotals struct {
	Subtotal             string   `json:"subtotal"`
	TaxAmount            string   `json:"tax_amount"`
	TotalAmount          string   `json:"total_amount"`
	DiscountType         string   `json:"discount_type"`
	DiscountAmount       string   `json:"discount_amount"`
	DiscountPercent      string   `json:"discount_percent"`
	LineTotals           []string `json:"line_totals"`
	LineTaxes            []string `json:"line_taxes"`
	LineDiscounts        []string `json:"line_discounts"`
	LineDiscountTypes    []string `json:"line_discount_types"`
	LineDiscountPercents []string `json:"line_discount_percents"`
}

// RecordInvoicePaymentInput records a payment against a sent/partial invoice.
type RecordInvoicePaymentInput struct {
	Amount        string `json:"amount"`
	PaymentDate   string `json:"payment_date"`
	PaymentMethod string `json:"payment_method"`
	Reference     string `json:"reference"`
}

// ReportAccountLine is a single account row in Trial Balance, P&L, or Balance Sheet.
type ReportAccountLine struct {
	AccountID   uuid.UUID `json:"account_id"`
	Code        string    `json:"code"`
	Name        string    `json:"name"`
	Type        string    `json:"type"`
	DebitTotal  string    `json:"debit_total"`
	CreditTotal string    `json:"credit_total"`
	Balance     string    `json:"balance"`
}

// TrialBalanceReport summarizes posted debits and credits per account up to AsOf.
type TrialBalanceReport struct {
	AsOf         string              `json:"as_of"`
	Lines        []ReportAccountLine `json:"lines"`
	TotalDebits  string              `json:"total_debits"`
	TotalCredits string              `json:"total_credits"`
	Balanced     bool                `json:"balanced"`
}

// ProfitAndLossReport summarizes posted income, COGS, and expenses over [From, To].
type ProfitAndLossReport struct {
	From          string              `json:"from"`
	To            string              `json:"to"`
	Income        []ReportAccountLine `json:"income"`
	COGS          []ReportAccountLine `json:"cogs"`
	Expenses      []ReportAccountLine `json:"expenses"`
	TotalIncome   string              `json:"total_income"`
	TotalCOGS     string              `json:"total_cogs"`
	GrossProfit   string              `json:"gross_profit"`
	TotalExpenses string              `json:"total_expenses"`
	NetProfit     string              `json:"net_profit"`
}

// BalanceSheetReport summarizes posted assets, liabilities, and equity up to AsOf.
type BalanceSheetReport struct {
	AsOf             string              `json:"as_of"`
	Assets           []ReportAccountLine `json:"assets"`
	Liabilities      []ReportAccountLine `json:"liabilities"`
	Equity           []ReportAccountLine `json:"equity"`
	RetainedEarnings string              `json:"retained_earnings"`
	TotalAssets      string              `json:"total_assets"`
	TotalLiabilities string              `json:"total_liabilities"`
	TotalEquity      string              `json:"total_equity"`
	Balanced         bool                `json:"balanced"`
}

// CashFlowBookLine summarizes posted cash inflows and outflows for a cash/bank/petty_cash book.
type CashFlowBookLine struct {
	OpeningBalance string `json:"opening_balance"`
	ClosingBalance string `json:"closing_balance"`
	BookType       string `json:"book_type"`
	BookName       string `json:"book_name"`
	Inflows        string `json:"inflows"`
	Outflows       string `json:"outflows"`
	NetFlow        string `json:"net_flow"`
}

// CashFlowReport summarizes posted cash movements over [From, To].
type CashFlowReport struct {
	From          string             `json:"from"`
	To            string             `json:"to"`
	Books         []CashFlowBookLine `json:"books"`
	TotalInflows  string             `json:"total_inflows"`
	TotalOutflows string             `json:"total_outflows"`
	NetCashFlow   string             `json:"net_cash_flow"`
}

// BranchWorkflowSettings controls practical branch-level approval rules.
type BranchWorkflowSettings struct {
	KeepManualJournalDrafts      bool `json:"keep_manual_journal_drafts"`
	KeepTransactionDrafts        bool `json:"keep_transaction_drafts"`
	RequireJournalApproval       bool `json:"require_journal_approval"`
	AllowBranchAdminSelfApproval bool `json:"allow_branch_admin_self_approval"`
}

// BranchRoleCapabilityRow represents one role's effective permissions in a branch.
type BranchRoleCapabilityRow struct {
	Role        string          `json:"role"`
	Permissions map[string]bool `json:"permissions"`
}

// BranchCapabilitiesMatrix is the GET/PUT payload for branch-level role capabilities.
type BranchCapabilitiesMatrix struct {
	Roles            []BranchRoleCapabilityRow `json:"roles"`
	WorkflowSettings BranchWorkflowSettings    `json:"workflow_settings"`
}

// WorkspaceSupplier is a branch AP supplier with open payable exposure.
type WorkspaceSupplier struct {
	ID          uuid.UUID `json:"id"`
	Code        string    `json:"code"`
	Name        string    `json:"name"`
	Email       string    `json:"email"`
	Phone       string    `json:"phone"`
	OpenBills   int       `json:"open_bills"`
	Outstanding string    `json:"outstanding"`
	IsActive    bool      `json:"is_active"`
}

// CreateSupplierInput creates a branch supplier.
type CreateSupplierInput struct {
	Code  string `json:"code"`
	Name  string `json:"name"`
	Email string `json:"email"`
	Phone string `json:"phone"`
}

// UpdateSupplierInput updates a branch supplier.
type UpdateSupplierInput struct {
	Name     *string `json:"name,omitempty"`
	Email    *string `json:"email,omitempty"`
	Phone    *string `json:"phone,omitempty"`
	IsActive *bool   `json:"is_active,omitempty"`
}

// WorkspaceBill is a branch AP bill with derived outstanding balance.
type WorkspaceBill struct {
	JournalState   string    `json:"journal_state"`
	PendingAmount  string    `json:"pending_amount"`
	AvailableToPay string    `json:"available_to_pay"`
	SupplierID     uuid.UUID `json:"supplier_id"`
	ID             uuid.UUID `json:"id"`
	BillNumber     string    `json:"bill_number"`
	SupplierName   string    `json:"supplier_name"`
	BillDate       string    `json:"bill_date"`
	DueDate        string    `json:"due_date"`
	Description    string    `json:"description"`
	Status         string    `json:"status"`
	TotalAmount    string    `json:"total_amount"`
	PaidAmount     string    `json:"paid_amount"`
	Outstanding    string    `json:"outstanding"`
}

// CreateBillInput creates an open branch supplier bill.
type CreateBillInput struct {
	SupplierID  uuid.UUID `json:"supplier_id"`
	BillNumber  string    `json:"bill_number"`
	BillDate    string    `json:"bill_date"`
	DueDate     string    `json:"due_date"`
	Description string    `json:"description"`
	TotalAmount string    `json:"total_amount"`
}

// RecordBillPaymentInput records a payment against an open/partial bill.
type RecordBillPaymentInput struct {
	RequestID uuid.UUID `json:"request_id,omitempty"`
	Amount    string    `json:"amount"`
}

// GovernancePolicy holds effective financial control thresholds for a tenant (Firm -> Business -> Branch).
type GovernancePolicy struct {
	TenantID                       uuid.UUID `json:"tenant_id"`
	EffectiveSource                string    `json:"effective_source"` // branch, business, firm, default
	ApprovalThresholdLKR           string    `json:"approval_threshold_lkr"`
	RequireChequeApproval          bool      `json:"require_cheque_approval"`
	RequireOutgoingApproval        bool      `json:"require_outgoing_approval"`
	OutgoingThresholdLKR           string    `json:"outgoing_threshold_lkr"`
	BusinessCanApproveLimitChanges bool      `json:"business_can_approve_limit_changes"`
	PeriodLockDate                 string    `json:"period_lock_date"`
	PettyCashVoucherCapLKR         string    `json:"petty_cash_voucher_cap_lkr"`
	MaxDiscountPercent             string    `json:"max_discount_percent"`
	EnforceCreditLimit             bool      `json:"enforce_credit_limit"`
	CashVarianceToleranceLKR       string    `json:"cash_variance_tolerance_lkr"`
}

// PolicyChangeRequest tracks an escalated branch request to change financial control limits.
type PolicyChangeRequest struct {
	ID                              uuid.UUID `json:"id"`
	BranchTenantID                  uuid.UUID `json:"branch_tenant_id"`
	BranchName                      string    `json:"branch_name"`
	RequestedBy                     uuid.UUID `json:"requested_by"`
	State                           string    `json:"state"` // pending_business, escalated_to_firm, approved, rejected
	ProposedThresholdLKR            string    `json:"proposed_threshold_lkr"`
	ProposedOutgoingThresholdLKR    string    `json:"proposed_outgoing_threshold_lkr"`
	ProposedRequireChequeApproval   bool      `json:"proposed_require_cheque_approval"`
	ProposedRequireOutgoingApproval bool      `json:"proposed_require_outgoing_approval"`
	Reason                          string    `json:"reason"`
	ReviewNote                      string    `json:"review_note"`
	CreatedAt                       string    `json:"created_at"`
}

// CreatePolicyChangeRequestInput is submitted by a Branch Admin to request a policy change.
type CreatePolicyChangeRequestInput struct {
	ProposedThresholdLKR            string `json:"proposed_threshold_lkr"`
	ProposedOutgoingThresholdLKR    string `json:"proposed_outgoing_threshold_lkr"`
	ProposedRequireChequeApproval   bool   `json:"proposed_require_cheque_approval"`
	ProposedRequireOutgoingApproval bool   `json:"proposed_require_outgoing_approval"`
	Reason                          string `json:"reason"`
}

// BankStatementLine is a single imported or manual bank statement row.
type BankStatementLine struct {
	ID                   uuid.UUID  `json:"id"`
	StatementDate        string     `json:"statement_date"`
	Description          string     `json:"description"`
	Reference            string     `json:"reference"`
	Amount               string     `json:"amount"`
	Direction            string     `json:"direction"` // credit (deposit) or debit (withdrawal)
	Status               string     `json:"status"`    // unmatched, matched, excluded
	MatchedTransactionID *uuid.UUID `json:"matched_transaction_id,omitempty"`
}

// CreateBankStatementLineInput adds a bank statement line.
type CreateBankStatementLineInput struct {
	StatementDate string `json:"statement_date"`
	Description   string `json:"description"`
	Reference     string `json:"reference"`
	Amount        string `json:"amount"`
	Direction     string `json:"direction"`
}

// BankReconciliationSummary is the full payload for GET /api/v1/bank/reconciliation.
type BankReconciliationSummary struct {
	StatementLines   []BankStatementLine    `json:"statement_lines"`
	BookTransactions []WorkspaceTransaction `json:"book_transactions"`
	StatementBalance string                 `json:"statement_balance"`
	ClearedBalance   string                 `json:"cleared_balance"`
	Difference       string                 `json:"difference"`
	UnmatchedCount   int                    `json:"unmatched_count"`
	MatchedCount     int                    `json:"matched_count"`
}

// ARAgingCustomerRow represents open invoice aging buckets for one customer.
type ARAgingCustomerRow struct {
	CustomerID       uuid.UUID `json:"customer_id"`
	CustomerCode     string    `json:"customer_code"`
	CustomerName     string    `json:"customer_name"`
	Current          string    `json:"current"`
	Days1To30        string    `json:"days_1_30"`
	Days31To60       string    `json:"days_31_60"`
	Days61To90       string    `json:"days_61_90"`
	Days90Plus       string    `json:"days_90_plus"`
	TotalOutstanding string    `json:"total_outstanding"`
}

// ARAgingReport is the response payload for GET /api/v1/reports/ar-aging.
type ARAgingReport struct {
	AsOf             string               `json:"as_of"`
	TotalCurrent     string               `json:"total_current"`
	TotalOverdue     string               `json:"total_overdue"`
	TotalOutstanding string               `json:"total_outstanding"`
	Customers        []ARAgingCustomerRow `json:"customers"`
}

// DailyCashClose represents a persisted day-end cash count and variance record.
type DailyCashClose struct {
	ID           uuid.UUID  `json:"id"`
	TenantID     uuid.UUID  `json:"tenant_id"`
	CloseDate    string     `json:"close_date"`
	OpeningCash  string     `json:"opening_cash"`
	CashInflows  string     `json:"cash_inflows"`
	CashOutflows string     `json:"cash_outflows"`
	ExpectedCash string     `json:"expected_cash"`
	CountedCash  string     `json:"counted_cash"`
	Variance     string     `json:"variance"`
	ToleranceLKR string     `json:"tolerance_lkr"`
	Status       string     `json:"status"`
	Notes        string     `json:"notes"`
	ClosedBy     uuid.UUID  `json:"closed_by"`
	ClosedByMail string     `json:"closed_by_email,omitempty"`
	ApprovedBy   *uuid.UUID `json:"approved_by,omitempty"`
	CreatedAt    string     `json:"created_at"`
}

// DailyCloseSummary is the payload for GET /api/v1/daily-close?date=YYYY-MM-DD.
type DailyCloseSummary struct {
	OpeningSource    string           `json:"opening_source"`
	CloseDate        string           `json:"close_date"`
	OpeningCash      string           `json:"opening_cash"`
	CashInflows      string           `json:"cash_inflows"`
	CashOutflows     string           `json:"cash_outflows"`
	ExpectedCash     string           `json:"expected_cash"`
	NetCashMovement  string           `json:"net_cash_movement"`
	CashReceiptCount int              `json:"cash_receipt_count"`
	CashPaymentCount int              `json:"cash_payment_count"`
	PettyCashBalance string           `json:"petty_cash_balance"`
	ToleranceLKR     string           `json:"tolerance_lkr"`
	UnpostedCount    int              `json:"unposted_count"`
	CurrentClose     *DailyCashClose  `json:"current_close,omitempty"`
	History          []DailyCashClose `json:"history"`
}

// SubmitDailyCloseInput is the payload for POST /api/v1/daily-close.
type SubmitDailyCloseInput struct {
	CloseDate   string `json:"close_date"`
	CountedCash string `json:"counted_cash"`
	Notes       string `json:"notes"`
}
