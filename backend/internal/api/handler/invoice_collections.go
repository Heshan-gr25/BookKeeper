package handler

import (
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"net/http"
)

func (h *WorkspaceHandler) ListInvoiceCollections(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, 401, map[string]string{"error": "unauthorized"})
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, 400, map[string]string{"error": "invalid invoice ID"})
		return
	}
	rows, meta, err := h.workspaceService.ListInvoiceCollections(r.Context(), ac.TenantID, id, models.ParsePageParams(r.URL.Query()))
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"payments": rows, "meta": meta})
}
