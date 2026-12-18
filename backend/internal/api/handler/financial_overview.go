package handler

import (
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"net/http"
)

func (h *WorkspaceHandler) FinancialOverview(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	result, err := h.workspaceService.FinancialOverview(r.Context(), ac.TenantID)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}
