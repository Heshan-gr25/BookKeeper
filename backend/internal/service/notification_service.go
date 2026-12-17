package service

import (
	"context"
	"log/slog"

	"github.com/google/uuid"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
)

type NotificationService struct {
	repo   *repository.NotificationRepository
	mailer *Mailer
	logger *slog.Logger
}

func NewNotificationService(
	repo *repository.NotificationRepository,
	mailer *Mailer,
	logger *slog.Logger,
) *NotificationService {
	return &NotificationService{repo: repo, mailer: mailer, logger: logger}
}

func (s *NotificationService) ListForUser(
	ctx context.Context,
	userID uuid.UUID,
	limit int,
) ([]repository.NotificationItem, int, error) {
	return s.repo.ListForUser(ctx, userID, limit)
}

func (s *NotificationService) MarkRead(ctx context.Context, userID, notificationID uuid.UUID) error {
	return s.repo.MarkRead(ctx, userID, notificationID)
}

func (s *NotificationService) MarkAllRead(ctx context.Context, userID uuid.UUID) error {
	return s.repo.MarkAllRead(ctx, userID)
}

// NotifyTenantRoles persists in-app notifications for matching roles in a tenant and optionally dispatches branded emails asynchronously.
func (s *NotificationService) NotifyTenantRoles(
	ctx context.Context,
	tenantID uuid.UUID,
	roles []string,
	category, severity, title, body, linkURL string,
	sendEmail bool,
) {
	if s == nil || s.repo == nil {
		return
	}
	emails, err := s.repo.CreateForTenantRoles(ctx, tenantID, roles, category, severity, title, body, linkURL)
	if err != nil {
		if s.logger != nil {
			s.logger.Warn("notification: failed to persist", slog.Any("error", err))
		}
		return
	}
	if sendEmail && s.mailer != nil && len(emails) > 0 {
		go func(addrs []string) {
			for _, to := range addrs {
				if mailErr := s.mailer.SendBrandedEmail(to, title, title, body, "Open BookKeeper", ""); mailErr != nil && s.logger != nil {
					s.logger.Warn("notification: email failed", slog.String("to", to), slog.Any("error", mailErr))
				}
			}
		}(emails)
	}
}
