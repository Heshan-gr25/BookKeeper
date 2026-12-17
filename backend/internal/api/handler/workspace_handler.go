package handler

import (
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
)

// WorkspaceHandler serves the tenant-scoped read endpoints used by the workspace screens.
type WorkspaceHandler struct {
	workspaceService *service.WorkspaceService
}

func NewWorkspaceHandler(workspaceService *service.WorkspaceService) *WorkspaceHandler {
	return &WorkspaceHandler{workspaceService: workspaceService}
}

type workspaceAccountsResponse struct {
	Accounts   []models.WorkspaceAccount `json:"accounts"`
	Pagination models.PageMeta           `json:"pagination"`
}

type workspaceJournalsResponse struct {
	Journals   []models.WorkspaceJournal `json:"journals"`
	Pagination models.PageMeta           `json:"pagination"`
}

type workspaceCustomersResponse struct {
	Customers  []models.WorkspaceCustomer `json:"customers"`
	Pagination models.PageMeta            `json:"pagination"`
}

type workspaceInvoicesResponse struct {
	Invoices   []models.WorkspaceInvoice `json:"invoices"`
	Pagination models.PageMeta           `json:"pagination"`
}

type workspaceTransactionsResponse struct {
	Transactions []models.WorkspaceTransaction `json:"transactions"`
	Pagination   models.PageMeta               `json:"pagination"`
}

// ListAccounts handles GET /api/v1/accounts.
func (h *WorkspaceHandler) ListAccounts(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	accounts, meta, err := h.workspaceService.ListAccounts(r.Context(), ac.TenantID, models.ParsePageParams(r.URL.Query()))
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, workspaceAccountsResponse{Accounts: accounts, Pagination: meta})
}

// ListJournals handles GET /api/v1/journals.
func (h *WorkspaceHandler) ListJournals(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	journals, meta, err := h.workspaceService.ListJournals(r.Context(), ac.TenantID, models.ParsePageParams(r.URL.Query()))
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, workspaceJournalsResponse{Journals: journals, Pagination: meta})
}

// ListCustomers handles GET /api/v1/customers.
func (h *WorkspaceHandler) ListCustomers(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	customers, meta, err := h.workspaceService.ListCustomers(r.Context(), ac.TenantID, models.ParsePageParams(r.URL.Query()))
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, workspaceCustomersResponse{Customers: customers, Pagination: meta})
}

// ListInvoices handles GET /api/v1/invoices.
func (h *WorkspaceHandler) ListInvoices(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	invoices, meta, err := h.workspaceService.ListInvoices(r.Context(), ac.TenantID, models.ParsePageParams(r.URL.Query()))
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, workspaceInvoicesResponse{Invoices: invoices, Pagination: meta})
}

// ListTransactions handles GET /api/v1/transactions.
func (h *WorkspaceHandler) ListTransactions(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	params := models.ParsePageParams(r.URL.Query())
	book := strings.TrimSpace(r.URL.Query().Get("book"))
	if book == "" {
		if ac.Role == models.RoleCashier {
			book = "cash"
		} else if ac.Role == models.RoleSalesperson {
			book = "sales"
		}
	}
	if ac.Role == models.RoleSalesperson && book != "sales" {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "forbidden"})
		return
	}
	if book != "" {
		switch book {
		case "cash":
			if ac.Role == models.RoleCashier && !middleware.ContextHasPermission(r.Context(), ac.Role, models.PermCashBookWrite) {
				writeJSON(w, http.StatusForbidden, map[string]string{"error": "forbidden"})
				return
			}
		case "sales":
			if ac.Role == models.RoleCashier &&
				!middleware.ContextHasPermission(r.Context(), ac.Role, models.PermSalesWrite) &&
				!middleware.ContextHasPermission(r.Context(), ac.Role, models.PermCashBookWrite) {
				writeJSON(w, http.StatusForbidden, map[string]string{"error": "forbidden"})
				return
			}
		case "petty_cash":
			if ac.Role == models.RoleCashier && !middleware.ContextHasPermission(r.Context(), ac.Role, models.PermPettyCashManage) {
				writeJSON(w, http.StatusForbidden, map[string]string{"error": "forbidden"})
				return
			}
		case "bank":
			if ac.Role == models.RoleCashier &&
				!middleware.ContextHasPermission(r.Context(), ac.Role, models.PermBankReconcile) &&
				!middleware.ContextHasPermission(r.Context(), ac.Role, models.PermCashBookWrite) {
				writeJSON(w, http.StatusForbidden, map[string]string{"error": "forbidden"})
				return
			}
		default:
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid book"})
			return
		}
	}
	params.BookScope = book
	transactions, meta, err := h.workspaceService.ListTransactions(r.Context(), ac.TenantID, params)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, workspaceTransactionsResponse{Transactions: transactions, Pagination: meta})
}

// CreateTransaction handles POST /api/v1/transactions.
func (h *WorkspaceHandler) CreateTransaction(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	var in models.CreateTransactionInput
	if err := DecodeJSON(w, r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}

	txn, err := h.workspaceService.CreateTransaction(r.Context(), ac.TenantID, ac.UserID, ac.Role, in)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, txn)
}

// CreateCustomer handles POST /api/v1/customers.
func (h *WorkspaceHandler) CreateCustomer(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	var in models.CreateCustomerInput
	if err := DecodeJSON(w, r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}
	cust, err := h.workspaceService.CreateCustomer(r.Context(), ac.TenantID, ac.UserID, in)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, cust)
}

// UpdateCustomer handles PATCH /api/v1/customers/{id}.
func (h *WorkspaceHandler) UpdateCustomer(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid customer id"})
		return
	}
	var in models.UpdateCustomerInput
	if err := DecodeJSON(w, r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}
	cust, err := h.workspaceService.UpdateCustomer(r.Context(), ac.TenantID, id, in)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, cust)
}

// CreateInvoice handles POST /api/v1/invoices.
func (h *WorkspaceHandler) CreateInvoice(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	var in models.CreateInvoiceInput
	if err := DecodeJSON(w, r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}
	inv, err := h.workspaceService.CreateInvoice(r.Context(), ac.TenantID, ac.UserID, in)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, inv)
}

// SendInvoice handles POST /api/v1/invoices/{id}/send.
func (h *WorkspaceHandler) SendInvoice(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid invoice id"})
		return
	}
	inv, err := h.workspaceService.SendInvoice(r.Context(), ac.TenantID, id)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, inv)
}

// CancelInvoice handles POST /api/v1/invoices/{id}/cancel.
func (h *WorkspaceHandler) CancelInvoice(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid invoice id"})
		return
	}
	inv, err := h.workspaceService.CancelInvoice(r.Context(), ac.TenantID, id)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, inv)
}

// RecordInvoicePayment handles POST /api/v1/invoices/{id}/payments.
func (h *WorkspaceHandler) RecordInvoicePayment(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid invoice id"})
		return
	}
	var in models.RecordInvoicePaymentInput
	if err := DecodeJSON(w, r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}
	inv, err := h.workspaceService.RecordInvoicePayment(r.Context(), ac.TenantID, id, in)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, inv)
}

// DownloadInvoicePDF handles GET /api/v1/invoices/{id}/pdf.
func (h *WorkspaceHandler) DownloadInvoicePDF(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid invoice id"})
		return
	}
	pdfBytes, filename, err := h.workspaceService.GenerateInvoicePDF(r.Context(), ac.TenantID, id)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/pdf")
	w.Header().Set("Content-Disposition", `attachment; filename="`+filename+`"`)
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(pdfBytes)
}

// GetTrialBalance handles GET /api/v1/reports/trial-balance.
func (h *WorkspaceHandler) GetTrialBalance(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	report, err := h.workspaceService.GetTrialBalance(r.Context(), ac.TenantID, r.URL.Query().Get("as_of"))
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, report)
}

// GetProfitAndLoss handles GET /api/v1/reports/profit-and-loss.
func (h *WorkspaceHandler) GetProfitAndLoss(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	q := r.URL.Query()
	report, err := h.workspaceService.GetProfitAndLoss(r.Context(), ac.TenantID, q.Get("from"), q.Get("to"))
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, report)
}

// GetBalanceSheet handles GET /api/v1/reports/balance-sheet.
func (h *WorkspaceHandler) GetBalanceSheet(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	report, err := h.workspaceService.GetBalanceSheet(r.Context(), ac.TenantID, r.URL.Query().Get("as_of"))
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, report)
}

// GetCashFlow handles GET /api/v1/reports/cash-flow.
func (h *WorkspaceHandler) GetCashFlow(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	q := r.URL.Query()
	report, err := h.workspaceService.GetCashFlow(r.Context(), ac.TenantID, q.Get("from"), q.Get("to"))
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, report)
}

// GetBranchCapabilities handles GET /api/v1/branch/capabilities.
func (h *WorkspaceHandler) GetBranchCapabilities(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	matrix, err := h.workspaceService.GetBranchCapabilities(r.Context(), ac.TenantID)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, matrix)
}

// SaveBranchCapabilities handles PUT /api/v1/branch/capabilities.
func (h *WorkspaceHandler) SaveBranchCapabilities(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	var in models.BranchCapabilitiesMatrix
	if err := DecodeJSON(w, r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}
	matrix, err := h.workspaceService.SaveBranchCapabilities(r.Context(), ac.TenantID, ac.UserID, in)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, matrix)
}

// ResetBranchCapabilities handles DELETE /api/v1/branch/capabilities.
func (h *WorkspaceHandler) ResetBranchCapabilities(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	matrix, err := h.workspaceService.ResetBranchCapabilities(r.Context(), ac.TenantID)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, matrix)
}

// ListSuppliers handles GET /api/v1/suppliers.
func (h *WorkspaceHandler) ListSuppliers(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	suppliers, meta, err := h.workspaceService.ListSuppliers(r.Context(), ac.TenantID, models.ParsePageParams(r.URL.Query()))
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"suppliers": suppliers, "pagination": meta})
}

// CreateSupplier handles POST /api/v1/suppliers.
func (h *WorkspaceHandler) CreateSupplier(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	var in models.CreateSupplierInput
	if err := DecodeJSON(w, r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}
	sup, err := h.workspaceService.CreateSupplier(r.Context(), ac.TenantID, ac.UserID, in)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, sup)
}

// UpdateSupplier handles PATCH /api/v1/suppliers/{id}.
func (h *WorkspaceHandler) UpdateSupplier(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid supplier id"})
		return
	}
	var in models.UpdateSupplierInput
	if err := DecodeJSON(w, r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}
	sup, err := h.workspaceService.UpdateSupplier(r.Context(), ac.TenantID, id, in)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, sup)
}

// ListBills handles GET /api/v1/bills.
func (h *WorkspaceHandler) ListBills(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	bills, meta, err := h.workspaceService.ListBills(r.Context(), ac.TenantID, models.ParsePageParams(r.URL.Query()))
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"bills": bills, "pagination": meta})
}

// CreateBill handles POST /api/v1/bills.
func (h *WorkspaceHandler) CreateBill(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	var in models.CreateBillInput
	if err := DecodeJSON(w, r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}
	bill, err := h.workspaceService.CreateBill(r.Context(), ac.TenantID, ac.UserID, in)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, bill)
}

// RecordBillPayment handles POST /api/v1/bills/{id}/payments.
func (h *WorkspaceHandler) RecordBillPayment(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid bill id"})
		return
	}
	var in models.RecordBillPaymentInput
	if err := DecodeJSON(w, r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}
	bill, err := h.workspaceService.RecordBillPayment(r.Context(), ac.TenantID, id, in)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, bill)
}

// GetGovernancePolicy handles GET /api/v1/governance/policy.
func (h *WorkspaceHandler) GetGovernancePolicy(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	p, err := h.workspaceService.GetGovernancePolicy(r.Context(), ac.TenantID)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, p)
}

// UpsertGovernancePolicy handles PUT /api/v1/governance/policy.
func (h *WorkspaceHandler) UpsertGovernancePolicy(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	var in models.GovernancePolicy
	if err := DecodeJSON(w, r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}
	p, err := h.workspaceService.UpsertGovernancePolicy(r.Context(), ac.TenantID, ac.UserID, in)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, p)
}

// ListPolicyChangeRequests handles GET /api/v1/governance/policy-requests.
func (h *WorkspaceHandler) ListPolicyChangeRequests(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	items, err := h.workspaceService.ListPolicyChangeRequests(r.Context(), ac.TenantID)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"requests": items})
}

// CreatePolicyChangeRequest handles POST /api/v1/governance/policy-requests.
func (h *WorkspaceHandler) CreatePolicyChangeRequest(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	var in models.CreatePolicyChangeRequestInput
	if err := DecodeJSON(w, r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}
	created, err := h.workspaceService.CreatePolicyChangeRequest(r.Context(), ac.TenantID, ac.UserID, in)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

// ReviewPolicyChangeRequest handles POST /api/v1/governance/policy-requests/{id}/{decision}.
func (h *WorkspaceHandler) ReviewPolicyChangeRequest(decision string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ac, ok := middleware.FromContext(r.Context())
		if !ok {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
			return
		}
		id, err := uuid.Parse(chi.URLParam(r, "id"))
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid request id"})
			return
		}
		var payload struct {
			Note string `json:"note"`
		}
		_ = DecodeJSON(w, r, &payload)
		updated, err := h.workspaceService.ReviewPolicyChangeRequest(r.Context(), ac.TenantID, ac.UserID, id, ac.Role, decision, payload.Note)
		if err != nil {
			HandleServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, updated)
	}
}

// GetBankReconciliation handles GET /api/v1/bank/reconciliation.
func (h *WorkspaceHandler) GetBankReconciliation(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	summary, err := h.workspaceService.GetBankReconciliation(r.Context(), ac.TenantID)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, summary)
}

// CreateBankStatementLines handles POST /api/v1/bank/reconciliation/lines.
func (h *WorkspaceHandler) CreateBankStatementLines(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	var payload struct {
		Lines []models.CreateBankStatementLineInput `json:"lines"`
	}
	if err := DecodeJSON(w, r, &payload); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}
	created, err := h.workspaceService.CreateBankStatementLines(r.Context(), ac.TenantID, ac.UserID, payload.Lines)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"lines": created})
}

// MatchBankStatementLine handles POST /api/v1/bank/reconciliation/lines/{id}/match and /unmatch.
func (h *WorkspaceHandler) MatchBankStatementLine(matched bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ac, ok := middleware.FromContext(r.Context())
		if !ok {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
			return
		}
		id, err := uuid.Parse(chi.URLParam(r, "id"))
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid statement line id"})
			return
		}
		var payload struct {
			TransactionID *uuid.UUID `json:"transaction_id"`
		}
		_ = DecodeJSON(w, r, &payload)
		updated, err := h.workspaceService.MatchBankStatementLine(r.Context(), ac.TenantID, id, ac.UserID, matched, payload.TransactionID)
		if err != nil {
			HandleServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, updated)
	}
}

// ListBooks handles GET /api/v1/books.
func (h *WorkspaceHandler) ListBooks(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	books, err := h.workspaceService.ListBooks(r.Context(), ac.TenantID)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"books": books})
}

// CreateAccount handles POST /api/v1/accounts.
func (h *WorkspaceHandler) CreateAccount(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	var in models.CreateAccountInput
	if err := DecodeJSON(w, r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}

	account, err := h.workspaceService.CreateAccount(r.Context(), ac.TenantID, in)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, account)
}

// UpdateAccount handles PATCH /api/v1/accounts/{id}.
func (h *WorkspaceHandler) UpdateAccount(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid account id"})
		return
	}

	var in models.UpdateAccountInput
	if err := DecodeJSON(w, r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}

	account, err := h.workspaceService.UpdateAccount(r.Context(), ac.TenantID, id, in)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, account)
}

// PeekNextDocumentNumber handles GET /api/v1/sequences/next?type=customer|supplier|invoice.
func (h *WorkspaceHandler) PeekNextDocumentNumber(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	docType := r.URL.Query().Get("type")
	nextNumber, err := h.workspaceService.PeekNextDocumentNumber(r.Context(), ac.TenantID, docType)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"next_number": nextNumber})
}

// GetARAgingReport handles GET /api/v1/reports/ar-aging?as_of=YYYY-MM-DD.
func (h *WorkspaceHandler) GetARAgingReport(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	asOf := r.URL.Query().Get("as_of")
	report, err := h.workspaceService.GetARAgingReport(r.Context(), ac.TenantID, asOf)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, report)
}

// GetDailyCloseSummary handles GET /api/v1/daily-close?date=YYYY-MM-DD.
func (h *WorkspaceHandler) GetDailyCloseSummary(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	summary, err := h.workspaceService.GetDailyCloseSummary(r.Context(), ac.TenantID, r.URL.Query().Get("date"))
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, summary)
}

// SubmitDailyClose handles POST /api/v1/daily-close.
func (h *WorkspaceHandler) SubmitDailyClose(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	var in models.SubmitDailyCloseInput
	if err := DecodeJSON(w, r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}
	created, err := h.workspaceService.SubmitDailyClose(r.Context(), ac.TenantID, ac.UserID, in)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

// ApproveDailyClose handles POST /api/v1/daily-close/{id}/approve.
func (h *WorkspaceHandler) ApproveDailyClose(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid daily close id"})
		return
	}
	updated, err := h.workspaceService.ApproveDailyClose(r.Context(), ac.TenantID, id, ac.UserID, ac.Role)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

// RejectDailyClose handles POST /api/v1/daily-close/{id}/reject.
func (h *WorkspaceHandler) RejectDailyClose(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid daily close id"})
		return
	}
	updated, err := h.workspaceService.RejectDailyClose(r.Context(), ac.TenantID, id, ac.UserID)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, updated)
}
