package handler

import (
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"net/http"
)

func (h *WorkspaceHandler) ListCheques(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, 401, map[string]string{"error": "unauthorized"})
		return
	}
	out, err := h.workspaceService.ListCheques(r.Context(), ac.TenantID, models.ParsePageParams(r.URL.Query()))
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, 200, out)
}
func (h *WorkspaceHandler) ReceiveCheque(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, 401, map[string]string{"error": "unauthorized"})
		return
	}
	var in models.ReceiveChequeInput
	if err := DecodeJSON(w, r, &in); err != nil {
		writeJSON(w, 400, map[string]string{"error": "invalid cheque payload"})
		return
	}
	out, err := h.workspaceService.ReceiveCheque(r.Context(), ac.TenantID, ac.UserID, ac.Role, in)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, 201, out)
}
func (h *WorkspaceHandler) ActOnCheque(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, 401, map[string]string{"error": "unauthorized"})
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, 400, map[string]string{"error": "invalid cheque ID"})
		return
	}
	if chi.URLParam(r, "action") == "correct" {
		var in models.CorrectChequeInput
		if err := DecodeJSON(w, r, &in); err != nil {
			writeJSON(w, 400, map[string]string{"error": "invalid correction"})
			return
		}
		out, err := h.workspaceService.CorrectCheque(r.Context(), ac.TenantID, ac.UserID, id, ac.Role, in)
		if err != nil {
			HandleServiceError(w, err)
			return
		}
		writeJSON(w, 200, out)
		return
	}
	var in models.ChequeActionInput
	if err := DecodeJSON(w, r, &in); err != nil {
		writeJSON(w, 400, map[string]string{"error": "invalid cheque action"})
		return
	}
	out, err := h.workspaceService.ActOnCheque(r.Context(), ac.TenantID, ac.UserID, id, ac.Role, chi.URLParam(r, "action"), in)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, 200, out)
}

func (h *WorkspaceHandler) ListChequeEvents(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, 401, map[string]string{"error": "unauthorized"})
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, 400, map[string]string{"error": "invalid cheque ID"})
		return
	}
	out, err := h.workspaceService.ListChequeEvents(r.Context(), ac.TenantID, id, models.ParsePageParams(r.URL.Query()))
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, 200, out)
}

func (h *WorkspaceHandler) GetCheque(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, 401, map[string]string{"error": "unauthorized"})
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, 400, map[string]string{"error": "invalid cheque ID"})
		return
	}
	out, err := h.workspaceService.GetCheque(r.Context(), ac.TenantID, id)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, 200, out)
}

func (h *WorkspaceHandler) ExportCheques(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, 401, map[string]string{"error": "unauthorized"})
		return
	}
	data, err := h.workspaceService.ExportCheques(r.Context(), ac.TenantID, models.ParsePageParams(r.URL.Query()))
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="Bookkeeper-Customer-Cheques.csv"`)
	w.Header().Set("Cache-Control", "private, no-store")
	_, _ = w.Write(data)
}
