package handler

import (
	"net/http"

	"github.com/google/uuid"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
)

// SubscriptionHandler exposes branch subscription status, plan management, and manual payment endpoints.
type SubscriptionHandler struct {
	subService *service.SubscriptionService
}

func NewSubscriptionHandler(subService *service.SubscriptionService) *SubscriptionHandler {
	return &SubscriptionHandler{subService: subService}
}

// GetCurrent handles GET /api/v1/subscriptions/current?tenant_id=...
func (h *SubscriptionHandler) GetCurrent(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	var targetTenantID *uuid.UUID
	if raw := r.URL.Query().Get("tenant_id"); raw != "" {
		parsed, err := uuid.Parse(raw)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid tenant_id"})
			return
		}
		targetTenantID = &parsed
	}

	sub, err := h.subService.GetCurrent(r.Context(), ac.TenantID, targetTenantID)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, sub)
}

// UpsertPlan handles PUT /api/v1/subscriptions to assign or update a branch's plan.
func (h *SubscriptionHandler) UpsertPlan(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	var in service.UpsertSubscriptionInput
	if err := DecodeJSON(w, r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}

	sub, err := h.subService.UpsertPlan(r.Context(), ac.UserID, ac.TenantID, ac.Email, ac.Role, in)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, sub)
}

// RecordPayment handles POST /api/v1/subscriptions/payments to record a manual payment and extend expiry.
func (h *SubscriptionHandler) RecordPayment(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	var in service.RecordPaymentInput
	if err := DecodeJSON(w, r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}

	sub, pay, err := h.subService.RecordManualPayment(r.Context(), ac.UserID, ac.TenantID, ac.Email, ac.Role, in)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"subscription": sub,
		"payment":      pay,
	})
}

// UpdateStatus handles PATCH /api/v1/subscriptions/status to suspend, cancel, or reactivate a branch.
func (h *SubscriptionHandler) UpdateStatus(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	var body struct {
		TargetTenantID *uuid.UUID `json:"tenant_id,omitempty"`
		Status         string     `json:"status"`
	}
	if err := DecodeJSON(w, r, &body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}

	sub, err := h.subService.SetStatus(r.Context(), ac.UserID, ac.TenantID, ac.Email, ac.Role, body.TargetTenantID, body.Status)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, sub)
}
