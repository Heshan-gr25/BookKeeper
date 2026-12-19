package handler

import (
	"errors"
	"io"
	"net/http"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
)

const maxLogoUploadBytes = 2 << 20

type WorkspaceLogoHandler struct {
	logoService *service.WorkspaceLogoService
}

func NewWorkspaceLogoHandler(logoService *service.WorkspaceLogoService) *WorkspaceLogoHandler {
	return &WorkspaceLogoHandler{logoService: logoService}
}

func (h *WorkspaceLogoHandler) GetLogo(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	mediaType, file, err := h.logoService.OpenLogo(r.Context(), ac.TenantID)
	if errors.Is(err, service.ErrWorkspaceLogoNotFound) {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	data, readErr := io.ReadAll(io.LimitReader(file, maxLogoUploadBytes+1))
	closeErr := file.Close()
	if readErr != nil {
		HandleServiceError(w, readErr)
		return
	}
	if closeErr != nil {
		HandleServiceError(w, closeErr)
		return
	}
	if len(data) > maxLogoUploadBytes {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "stored workspace logo exceeds the allowed size"})
		return
	}

	w.Header().Set("Content-Type", mediaType)
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

func (h *WorkspaceLogoHandler) UploadLogo(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, maxLogoUploadBytes+(1<<20))
	if err := r.ParseMultipartForm(32 << 10); err != nil {
		var maxBytesErr *http.MaxBytesError
		if errors.As(err, &maxBytesErr) {
			writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "logo upload exceeds the allowed size"})
			return
		}
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid logo upload"})
		return
	}
	if r.MultipartForm != nil {
		defer r.MultipartForm.RemoveAll()
	}
	file, _, err := r.FormFile("file")
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "logo file is required"})
		return
	}
	data, readErr := io.ReadAll(io.LimitReader(file, maxLogoUploadBytes+1))
	closeErr := file.Close()
	if readErr != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "could not read logo file"})
		return
	}
	if closeErr != nil {
		HandleServiceError(w, closeErr)
		return
	}
	if len(data) > maxLogoUploadBytes {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "logo upload exceeds the 2 MiB limit"})
		return
	}

	mediaType := http.DetectContentType(data)
	if err := h.logoService.SetLogo(r.Context(), ac.TenantID, mediaType, data); err != nil {
		if errors.Is(err, service.ErrInvalidWorkspaceLogo) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		HandleServiceError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
