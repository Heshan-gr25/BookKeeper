package service

import (
	"context"
	"fmt"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/google/uuid"
	"time"
)

func (s *WorkspaceService) GetDailyCashOpening(ctx context.Context, tenantID uuid.UUID, date string) (*models.DailyCashOpeningSummary, error) {
	date, err := models.NormalizeCashOpeningDate(date, time.Now())
	if tenantID == uuid.Nil || err != nil {
		return nil, ErrInvalidInput
	}
	return s.repo.GetDailyCashOpening(ctx, tenantID, date)
}

func (s *WorkspaceService) SubmitDailyCashOpening(ctx context.Context, tenantID, actorID uuid.UUID, in models.SubmitDailyCashOpeningInput, audit *models.AuditLog) (*models.DailyCashOpening, error) {
	if tenantID == uuid.Nil || actorID == uuid.Nil {
		return nil, ErrInvalidInput
	}
	if err := in.Normalize(time.Now()); err != nil {
		return nil, fmt.Errorf("%w: %v", ErrInvalidInput, err)
	}
	// Posting capability is resolved from trusted identity, never from JSON.
	role := ""
	if audit != nil {
		role = audit.ActorRole
	}
	in.CanPostFunding = middleware.ContextHasPermission(ctx, role, models.PermJournalPost)
	return s.repo.SubmitDailyCashOpening(ctx, tenantID, actorID, in, audit)
}

func (s *WorkspaceService) ReviewDailyCashOpening(ctx context.Context, tenantID, actorID, id uuid.UUID, approve bool, audit *models.AuditLog) (*models.DailyCashOpening, error) {
	if tenantID == uuid.Nil || actorID == uuid.Nil || id == uuid.Nil {
		return nil, ErrInvalidInput
	}
	return s.repo.ReviewDailyCashOpening(ctx, tenantID, actorID, id, approve, audit)
}
