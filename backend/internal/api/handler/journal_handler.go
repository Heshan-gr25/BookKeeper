package handler

import (
	"context"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
)

// JournalHandler exposes HTTP endpoints wired to Heshan's JournalService (PR #3).
// All routes require authentication and an active subscription (enforced in router.go).
type JournalHandler struct {
	journalService *service.JournalService
}

func NewJournalHandler(journalService *service.JournalService) *JournalHandler {
	return &JournalHandler{journalService: journalService}
}

// Create handles POST /api/v1/journals to create a balanced draft journal entry.
func (h *JournalHandler) Create(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	var entry models.JournalEntry
	if err := DecodeJSON(w, r, &entry); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}

	created, err := h.journalService.CreateJournalEntry(r.Context(), ac.UserID, ac.TenantID, ac.Email, ac.Role, &entry)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

// GetByID handles GET /api/v1/journals/{id} to fetch a journal entry and its line items.
func (h *JournalHandler) GetByID(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid journal id"})
		return
	}

	entry, err := h.journalService.GetJournalEntry(r.Context(), ac.TenantID, id)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, entry)
}

// Submit handles POST /api/v1/journals/{id}/submit (draft -> pending_approval).
func (h *JournalHandler) Submit(w http.ResponseWriter, r *http.Request) {
	h.runTransition(w, r, h.journalService.SubmitJournalEntry)
}

// Approve handles POST /api/v1/journals/{id}/approve (pending_approval -> approved).
func (h *JournalHandler) Approve(w http.ResponseWriter, r *http.Request) {
	h.runTransition(w, r, h.journalService.ApproveJournalEntry)
}

// Post handles POST /api/v1/journals/{id}/post (approved -> posted; immutable).
func (h *JournalHandler) Post(w http.ResponseWriter, r *http.Request) {
	h.runTransition(w, r, h.journalService.PostJournalEntry)
}

// Cancel handles POST /api/v1/journals/{id}/cancel (non-posted -> cancelled).
func (h *JournalHandler) Cancel(w http.ResponseWriter, r *http.Request) {
	h.runTransition(w, r, h.journalService.CancelJournalEntry)
}

// Reject handles POST /api/v1/journals/{id}/reject (pending_approval -> draft with reason).
func (h *JournalHandler) Reject(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid journal id"})
		return
	}
	var payload struct {
		Reason string `json:"reason"`
	}
	if err := DecodeJSON(w, r, &payload); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}
	entry, err := h.journalService.RejectJournalEntry(r.Context(), ac.UserID, ac.TenantID, id, ac.Email, ac.Role, payload.Reason)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, entry)
}

// Reverse handles POST /api/v1/journals/{id}/reverse (posted -> new balanced draft reversal).
func (h *JournalHandler) Reverse(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid journal id"})
		return
	}
	reversal, err := h.journalService.ReverseJournalEntry(r.Context(), ac.UserID, ac.TenantID, id, ac.Email, ac.Role)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, reversal)
}

func (h *JournalHandler) runTransition(
	w http.ResponseWriter,
	r *http.Request,
	fn func(ctx context.Context, actorID, tenantID, entryID uuid.UUID, email, role string) (*models.JournalEntry, error),
) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid journal id"})
		return
	}
	entry, err := fn(r.Context(), ac.UserID, ac.TenantID, id, ac.Email, ac.Role)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, entry)
}
