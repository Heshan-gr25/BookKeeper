package handler

import (
	"net/http"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
)

// WorkspaceHandler exposes paginated, tenant-scoped read endpoints for accounting datasets.
type WorkspaceHandler struct {
	svc *service.WorkspaceService
}

func NewWorkspaceHandler(svc *service.WorkspaceService) *WorkspaceHandler {
	return &WorkspaceHandler{svc: svc}
}

func parseWorkspacePage(r *http.Request) models.PageParams {
	q := r.URL.Query()
	return models.ParsePageParams(q.Get("limit"), q.Get("offset"), q.Get("search"), q.Get("status"))
}

func (h *WorkspaceHandler) ListAccounts(w http.ResponseWriter, r *http.Request) {
	claims, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	items, meta, err := h.svc.ListAccounts(r.Context(), claims.TenantID, parseWorkspacePage(r))
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to load accounts"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"accounts": items, "pagination": meta})
}

func (h *WorkspaceHandler) ListJournals(w http.ResponseWriter, r *http.Request) {
	claims, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	items, meta, err := h.svc.ListJournals(r.Context(), claims.TenantID, parseWorkspacePage(r))
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to load journals"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"journals": items, "pagination": meta})
}

func (h *WorkspaceHandler) ListCustomers(w http.ResponseWriter, r *http.Request) {
	claims, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	items, meta, err := h.svc.ListCustomers(r.Context(), claims.TenantID, parseWorkspacePage(r))
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to load customers"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"customers": items, "pagination": meta})
}

func (h *WorkspaceHandler) ListInvoices(w http.ResponseWriter, r *http.Request) {
	claims, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	items, meta, err := h.svc.ListInvoices(r.Context(), claims.TenantID, parseWorkspacePage(r))
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to load invoices"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"invoices": items, "pagination": meta})
}

func (h *WorkspaceHandler) ListTransactions(w http.ResponseWriter, r *http.Request) {
	claims, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	items, meta, err := h.svc.ListTransactions(r.Context(), claims.TenantID, parseWorkspacePage(r))
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to load transactions"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"transactions": items, "pagination": meta})
}
