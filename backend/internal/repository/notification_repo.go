package repository

import (
	"context"
	"time"

	"github.com/google/uuid"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
)

type NotificationItem struct {
	ID        uuid.UUID `json:"id"`
	TenantID  uuid.UUID `json:"tenant_id"`
	UserID    uuid.UUID `json:"user_id"`
	Category  string    `json:"category"`
	Severity  string    `json:"severity"`
	Title     string    `json:"title"`
	Body      string    `json:"body"`
	LinkURL   string    `json:"link_url"`
	IsRead    bool      `json:"is_read"`
	CreatedAt time.Time `json:"created_at"`
}

type NotificationRepository struct {
	db *database.DB
}

func NewNotificationRepository(db *database.DB) *NotificationRepository {
	return &NotificationRepository{db: db}
}

func (r *NotificationRepository) Create(
	ctx context.Context,
	tenantID, userID uuid.UUID,
	category, severity, title, body, linkURL string,
) error {
	tx, err := r.db.BeginIdentityTx(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	_, err = tx.Exec(ctx, `
		INSERT INTO notifications (tenant_id, user_id, category, severity, title, body, link_url)
		VALUES ($1, $2, $3, $4, $5, $6, $7)
	`, tenantID, userID, category, severity, title, body, linkURL)
	if err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// CreateForTenantRoles inserts a notification for every active user with one of the given roles in tenantID,
// and returns those users' emails so the caller can optionally dispatch emails.
func (r *NotificationRepository) CreateForTenantRoles(
	ctx context.Context,
	tenantID uuid.UUID,
	roles []string,
	category, severity, title, body, linkURL string,
) ([]string, error) {
	tx, err := r.db.BeginIdentityTx(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	rows, err := tx.Query(ctx, `
		SELECT id, email FROM users
		WHERE tenant_id = $1 AND status = 'active' AND role = ANY($2)
	`, tenantID, roles)
	if err != nil {
		return nil, err
	}

	type target struct {
		ID    uuid.UUID
		Email string
	}
	var targets []target
	for rows.Next() {
		var t target
		if rows.Scan(&t.ID, &t.Email) == nil {
			targets = append(targets, t)
		}
	}
	rows.Close()

	var emails []string
	for _, t := range targets {
		_, _ = tx.Exec(ctx, `
			INSERT INTO notifications (tenant_id, user_id, category, severity, title, body, link_url)
			VALUES ($1, $2, $3, $4, $5, $6, $7)
		`, tenantID, t.ID, category, severity, title, body, linkURL)
		if t.Email != "" {
			emails = append(emails, t.Email)
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return emails, nil
}

func (r *NotificationRepository) ListForUser(
	ctx context.Context,
	userID uuid.UUID,
	limit int,
) ([]NotificationItem, int, error) {
	if limit <= 0 || limit > 100 {
		limit = 30
	}
	tx, err := r.db.BeginIdentityTx(ctx)
	if err != nil {
		return nil, 0, err
	}
	defer tx.Rollback(ctx)

	var unreadCount int
	if err := tx.QueryRow(ctx, `
		SELECT COUNT(*) FROM notifications WHERE user_id = $1 AND is_read = FALSE
	`, userID).Scan(&unreadCount); err != nil {
		return nil, 0, err
	}

	rows, err := tx.Query(ctx, `
		SELECT id, tenant_id, user_id, category, severity, title, body, link_url, is_read, created_at
		FROM notifications
		WHERE user_id = $1
		ORDER BY created_at DESC
		LIMIT $2
	`, userID, limit)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	items := []NotificationItem{}
	for rows.Next() {
		var item NotificationItem
		if scanErr := rows.Scan(
			&item.ID, &item.TenantID, &item.UserID, &item.Category,
			&item.Severity, &item.Title, &item.Body, &item.LinkURL,
			&item.IsRead, &item.CreatedAt,
		); scanErr == nil {
			items = append(items, item)
		}
	}
	return items, unreadCount, nil
}

func (r *NotificationRepository) MarkRead(ctx context.Context, userID, notificationID uuid.UUID) error {
	tx, err := r.db.BeginIdentityTx(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	_, err = tx.Exec(ctx, `
		UPDATE notifications SET is_read = TRUE WHERE id = $1 AND user_id = $2
	`, notificationID, userID)
	if err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (r *NotificationRepository) MarkAllRead(ctx context.Context, userID uuid.UUID) error {
	tx, err := r.db.BeginIdentityTx(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	_, err = tx.Exec(ctx, `
		UPDATE notifications SET is_read = TRUE WHERE user_id = $1 AND is_read = FALSE
	`, userID)
	if err != nil {
		return err
	}
	return tx.Commit(ctx)
}
