package handler

import (
	"encoding/json"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
)

type BroadcastHandler struct {
	svc *service.BroadcastService
}

func NewBroadcastHandler(svc *service.BroadcastService) *BroadcastHandler {
	return &BroadcastHandler{svc: svc}
}

func (h *BroadcastHandler) ListTargets(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	tenants, users, err := h.svc.ListTargets(r.Context(), ac.TenantID, ac.Role)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{
		"tenants": tenants,
		"users":   users,
	})
}

func (h *BroadcastHandler) Preview(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	var req service.BroadcastPreviewRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid request body"})
		return
	}
	res, err := h.svc.Preview(r.Context(), ac.TenantID, ac.Role, req)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (h *BroadcastHandler) Send(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	var req service.CreateBroadcastRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid request body"})
		return
	}
	id, count, err := h.svc.Send(r.Context(), ac.TenantID, ac.UserID, ac.Email, ac.Role, req)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusCreated, map[string]interface{}{
		"id":              id,
		"recipient_count": count,
	})
}

func (h *BroadcastHandler) ListBroadcasts(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	items, err := h.svc.ListBroadcasts(r.Context(), ac.TenantID, ac.Role)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{"broadcasts": items})
}

func (h *BroadcastHandler) ListReceipts(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid broadcast id"})
		return
	}
	items, err := h.svc.ListReceipts(r.Context(), id, ac.TenantID, ac.Role)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{"receipts": items})
}

func (h *BroadcastHandler) Unpin(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid broadcast id"})
		return
	}
	if err := h.svc.Unpin(r.Context(), id, ac.TenantID, ac.UserID, ac.Email, ac.Role); err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "unpinned"})
}

func (h *BroadcastHandler) RetryEmails(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid broadcast id"})
		return
	}
	queued, err := h.svc.RetryFailedEmails(r.Context(), id, ac.TenantID, ac.UserID, ac.Email, ac.Role)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{"queued": queued})
}

func (h *BroadcastHandler) ListPinned(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	items, err := h.svc.ListPinnedForUser(r.Context(), ac.UserID)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{"pinned": items})
}

func (h *BroadcastHandler) Acknowledge(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid broadcast id"})
		return
	}
	if err := h.svc.Acknowledge(r.Context(), id, ac.UserID); err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "acknowledged"})
}
