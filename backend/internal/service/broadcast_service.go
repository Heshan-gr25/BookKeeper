package service

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
)

type BroadcastPreviewRequest struct {
	TargetMode      string      `json:"target_mode"`
	TargetTenantIDs []uuid.UUID `json:"target_tenant_ids"`
	TargetRoles     []string    `json:"target_roles"`
	TargetUserIDs   []uuid.UUID `json:"target_user_ids"`
}

type BroadcastPreviewResponse struct {
	RecipientCount int `json:"recipient_count"`
	TenantCount    int `json:"tenant_count"`
}

type CreateBroadcastRequest struct {
	TargetMode      string      `json:"target_mode"`
	TargetTenantIDs []uuid.UUID `json:"target_tenant_ids"`
	TargetRoles     []string    `json:"target_roles"`
	TargetUserIDs   []uuid.UUID `json:"target_user_ids"`
	Category        string      `json:"category"`
	Severity        string      `json:"severity"`
	Title           string      `json:"title"`
	Body            string      `json:"body"`
	LinkURL         string      `json:"link_url"`
	SendEmail       bool        `json:"send_email"`
	PinBanner       bool        `json:"pin_banner"`
	RequireAck      bool        `json:"require_ack"`
	ExpiresInHours  int         `json:"expires_in_hours"`
}

type BroadcastService struct {
	repo   *repository.BroadcastRepository
	mailer *Mailer
	audit  AuditLogger
	logger *slog.Logger
}

func NewBroadcastService(
	repo *repository.BroadcastRepository,
	mailer *Mailer,
	audit AuditLogger,
	logger *slog.Logger,
) *BroadcastService {
	return &BroadcastService{repo: repo, mailer: mailer, audit: audit, logger: logger}
}

func buildPublicCTAURL(linkURL string) string {
	base := strings.TrimRight(strings.TrimSpace(os.Getenv("PUBLIC_WEB_URL")), "/")
	if base == "" {
		return ""
	}
	link := strings.TrimSpace(linkURL)
	if link == "" {
		return base
	}
	if strings.HasPrefix(link, "http://") || strings.HasPrefix(link, "https://") {
		return link
	}
	if !strings.HasPrefix(link, "/") {
		link = "/" + link
	}
	return base + link
}

func (s *BroadcastService) ListTargets(
	ctx context.Context,
	senderTenantID uuid.UUID,
	senderRole string,
) ([]repository.AssignableTenantOption, []repository.AssignableUserOption, error) {
	return s.repo.ListAssignableTargets(ctx, senderTenantID, senderRole == models.RoleProductOwner)
}

func (s *BroadcastService) Preview(
	ctx context.Context,
	senderTenantID uuid.UUID,
	senderRole string,
	req BroadcastPreviewRequest,
) (*BroadcastPreviewResponse, error) {
	mode := normalizeTargetMode(req.TargetMode)
	recipients, err := s.repo.ResolveRecipients(
		ctx,
		senderTenantID,
		senderRole == models.RoleProductOwner,
		mode,
		req.TargetTenantIDs,
		req.TargetRoles,
		req.TargetUserIDs,
	)
	if err != nil {
		return nil, err
	}
	tenantSet := map[uuid.UUID]struct{}{}
	for _, r := range recipients {
		tenantSet[r.TenantID] = struct{}{}
	}
	return &BroadcastPreviewResponse{
		RecipientCount: len(recipients),
		TenantCount:    len(tenantSet),
	}, nil
}

func (s *BroadcastService) Send(
	ctx context.Context,
	senderTenantID, senderUserID uuid.UUID,
	senderEmail, senderRole string,
	req CreateBroadcastRequest,
) (uuid.UUID, int, error) {
	title := strings.TrimSpace(req.Title)
	body := strings.TrimSpace(req.Body)
	if title == "" || body == "" {
		return uuid.Nil, 0, errors.New("title and message body are required")
	}

	mode := normalizeTargetMode(req.TargetMode)
	recipients, err := s.repo.ResolveRecipients(
		ctx,
		senderTenantID,
		senderRole == models.RoleProductOwner,
		mode,
		req.TargetTenantIDs,
		req.TargetRoles,
		req.TargetUserIDs,
	)
	if err != nil {
		return uuid.Nil, 0, err
	}
	if len(recipients) == 0 {
		return uuid.Nil, 0, errors.New("no active users match the selected audience")
	}

	severity := strings.ToLower(strings.TrimSpace(req.Severity))
	if severity != "info" && severity != "success" && severity != "warning" && severity != "critical" {
		severity = "info"
	}
	category := strings.TrimSpace(req.Category)
	if category == "" {
		category = "announcement"
	}

	var expiresAt *time.Time
	if req.PinBanner {
		hours := req.ExpiresInHours
		if hours <= 0 {
			hours = 24
		}
		t := time.Now().Add(time.Duration(hours) * time.Hour)
		expiresAt = &t
	}

	summary := buildTargetSummary(mode, len(recipients), len(req.TargetTenantIDs), req.TargetRoles)

	item := &repository.BroadcastItem{
		SenderTenantID: senderTenantID,
		SenderEmail:    senderEmail,
		SenderRole:     senderRole,
		TargetMode:     mode,
		TargetSummary:  summary,
		Category:       category,
		Severity:       severity,
		Title:          title,
		Body:           body,
		LinkURL:        strings.TrimSpace(req.LinkURL),
		SendEmail:      req.SendEmail,
		PinBanner:      req.PinBanner,
		RequireAck:     req.RequireAck,
		ExpiresAt:      expiresAt,
	}

	id, err := s.repo.CreateBroadcast(ctx, item, senderUserID, recipients)
	if err != nil {
		return uuid.Nil, 0, err
	}

	if s.audit != nil {
		_ = s.audit.Log(ctx, &models.AuditLog{
			TenantID:     senderTenantID,
			EventType:    "COMM.BROADCAST_SENT",
			ActorID:      &senderUserID,
			ActorEmail:   senderEmail,
			ActorRole:    senderRole,
			ResourceType: "announcements",
			ResourceID:   id.String(),
			Action:       "CREATE",
			Status:       "success",
			Metadata: map[string]any{
				"recipient_count": len(recipients),
				"target_summary":  summary,
				"send_email":      req.SendEmail,
				"pin_banner":      req.PinBanner,
			},
		})
	}

	if req.SendEmail && s.mailer != nil {
		ctaURL := buildPublicCTAURL(item.LinkURL)
		go func(bID uuid.UUID, recs []repository.BroadcastRecipient) {
			bgCtx := context.Background()
			for i, rec := range recs {
				if strings.TrimSpace(rec.Email) == "" {
					continue
				}
				if i > 0 {
					time.Sleep(550 * time.Millisecond)
				}
				mailErr := s.mailer.SendBrandedEmail(
					rec.Email,
					title,
					title,
					body,
					"Open in BookKeeper",
					ctaURL,
				)
				if mailErr != nil && s.logger != nil {
					s.logger.Warn("broadcast: email delivery failed", slog.String("to", rec.Email), slog.Any("error", mailErr))
				}
				s.repo.RecordEmailDelivery(bgCtx, bID, rec.UserID, mailErr == nil)
			}
		}(id, recipients)
	}

	return id, len(recipients), nil
}

func (s *BroadcastService) ListBroadcasts(
	ctx context.Context,
	senderTenantID uuid.UUID,
	senderRole string,
) ([]repository.BroadcastItem, error) {
	return s.repo.ListBroadcasts(ctx, senderTenantID, senderRole == models.RoleProductOwner)
}

func (s *BroadcastService) checkOwnership(ctx context.Context, announcementID, actorTenantID uuid.UUID, actorRole string) error {
	if actorRole == models.RoleProductOwner {
		return nil
	}
	ok, err := s.repo.IsBroadcastOwner(ctx, announcementID, actorTenantID)
	if err != nil {
		return err
	}
	if !ok {
		return ErrForbiddenTenant
	}
	return nil
}

func (s *BroadcastService) ListReceipts(
	ctx context.Context,
	announcementID, actorTenantID uuid.UUID,
	actorRole string,
) ([]repository.BroadcastReceiptItem, error) {
	if err := s.checkOwnership(ctx, announcementID, actorTenantID, actorRole); err != nil {
		return nil, err
	}
	return s.repo.ListReceipts(ctx, announcementID)
}

func (s *BroadcastService) Unpin(ctx context.Context, announcementID, actorTenantID, actorUserID uuid.UUID, actorEmail, actorRole string) error {
	if err := s.checkOwnership(ctx, announcementID, actorTenantID, actorRole); err != nil {
		return err
	}
	if err := s.repo.UnpinBroadcast(ctx, announcementID); err != nil {
		return err
	}
	if s.audit != nil {
		_ = s.audit.Log(ctx, &models.AuditLog{
			TenantID:     actorTenantID,
			EventType:    "COMM.BROADCAST_UNPIN",
			ActorID:      &actorUserID,
			ActorEmail:   actorEmail,
			ActorRole:    actorRole,
			ResourceType: "announcements",
			ResourceID:   announcementID.String(),
			Action:       "UPDATE",
			Status:       "success",
		})
	}
	return nil
}

func (s *BroadcastService) RetryFailedEmails(ctx context.Context, announcementID, actorTenantID, actorUserID uuid.UUID, actorEmail, actorRole string) (int, error) {
	if err := s.checkOwnership(ctx, announcementID, actorTenantID, actorRole); err != nil {
		return 0, err
	}
	title, body, linkURL, recs, err := s.repo.GetUnsentEmailRecipients(ctx, announcementID)
	if err != nil {
		return 0, err
	}
	if len(recs) == 0 {
		return 0, nil
	}
	if s.audit != nil {
		_ = s.audit.Log(ctx, &models.AuditLog{
			TenantID:     actorTenantID,
			EventType:    "COMM.BROADCAST_RETRY_EMAILS",
			ActorID:      &actorUserID,
			ActorEmail:   actorEmail,
			ActorRole:    actorRole,
			ResourceType: "announcements",
			ResourceID:   announcementID.String(),
			Action:       "UPDATE",
			Status:       "success",
			Metadata:     map[string]any{"queued": len(recs)},
		})
	}
	if s.mailer != nil {
		ctaURL := buildPublicCTAURL(linkURL)
		go func(bID uuid.UUID, t, b string, list []repository.BroadcastRecipient) {
			bgCtx := context.Background()
			for i, rec := range list {
				if strings.TrimSpace(rec.Email) == "" {
					continue
				}
				if i > 0 {
					time.Sleep(550 * time.Millisecond)
				}
				mailErr := s.mailer.SendBrandedEmail(rec.Email, t, t, b, "Open in BookKeeper", ctaURL)
				if mailErr != nil && s.logger != nil {
					s.logger.Warn("broadcast: retry email failed", slog.String("to", rec.Email), slog.Any("error", mailErr))
				}
				s.repo.RecordEmailDelivery(bgCtx, bID, rec.UserID, mailErr == nil)
			}
		}(announcementID, title, body, recs)
	}
	return len(recs), nil
}

func (s *BroadcastService) ListPinnedForUser(ctx context.Context, userID uuid.UUID) ([]repository.PinnedAnnouncementItem, error) {
	return s.repo.ListPinnedForUser(ctx, userID)
}

func (s *BroadcastService) Acknowledge(ctx context.Context, announcementID, userID uuid.UUID) error {
	return s.repo.AcknowledgeBroadcast(ctx, announcementID, userID)
}

func normalizeTargetMode(mode string) string {
	switch strings.ToLower(strings.TrimSpace(mode)) {
	case "tenants":
		return "tenants"
	case "users":
		return "users"
	default:
		return "scope_all"
	}
}

func buildTargetSummary(mode string, recipientCount, tenantCount int, roles []string) string {
	base := fmt.Sprintf("All in scope (%d users)", recipientCount)
	if mode == "tenants" {
		base = fmt.Sprintf("%d selected unit(s) (%d users)", tenantCount, recipientCount)
	} else if mode == "users" {
		base = fmt.Sprintf("%d specific user(s)", recipientCount)
	}
	if len(roles) > 0 {
		base += fmt.Sprintf(" · roles: %s", strings.Join(roles, ", "))
	}
	return base
}
