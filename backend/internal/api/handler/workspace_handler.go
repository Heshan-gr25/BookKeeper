package handler

import (
	"net/http"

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
	switch ac.Role {
	case models.RoleCashier:
		params.BookScope = "cash"
	case models.RoleSalesperson:
		params.BookScope = "sales"
	}
	transactions, meta, err := h.workspaceService.ListTransactions(r.Context(), ac.TenantID, params)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, workspaceTransactionsResponse{Transactions: transactions, Pagination: meta})
}
