package handler

import (
	"errors"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"net/http"
)

func (h *WorkspaceHandler) GetDailyCashOpening(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	out, err := h.workspaceService.GetDailyCashOpening(r.Context(), ac.TenantID, r.URL.Query().Get("date"))
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *WorkspaceHandler) SubmitDailyCashOpening(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	var in models.SubmitDailyCashOpeningInput
	if err := DecodeJSON(w, r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}
	if (in.Source == "opening" || in.Source == "transfer") && !ac.HasPermission("journal:write") {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "Journal access is required to record new opening funds."})
		return
	}
	audit := &models.AuditLog{ActorEmail: ac.Email, ActorRole: ac.Role}
	out, err := h.workspaceService.SubmitDailyCashOpening(r.Context(), ac.TenantID, ac.UserID, in, audit)
	if errors.Is(err, repository.ErrCashOpeningNoteRequired) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	if errors.Is(err, repository.ErrConflict) {
		writeJSON(w, http.StatusConflict, map[string]string{"error": "Opening is already recorded or the day is closed. Refresh before trying again."})
		return
	}
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (h *WorkspaceHandler) ReviewDailyCashOpening(approve bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ac, ok := middleware.FromContext(r.Context())
		if !ok {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
			return
		}
		id, err := uuid.Parse(chi.URLParam(r, "id"))
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid opening ID"})
			return
		}
		out, err := h.workspaceService.ReviewDailyCashOpening(r.Context(), ac.TenantID, ac.UserID, id, approve, &models.AuditLog{ActorEmail: ac.Email, ActorRole: ac.Role})
		if errors.Is(err, repository.ErrConflict) {
			writeJSON(w, http.StatusConflict, map[string]string{"error": "Opening cannot be reviewed: it is not pending, the day is closed, or you recorded it yourself."})
			return
		}
		if err != nil {
			HandleServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, out)
	}
}
