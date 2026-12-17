package repository

import (
	"context"
	"time"

	"github.com/google/uuid"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
)

type BroadcastRecipient struct {
	UserID     uuid.UUID
	TenantID   uuid.UUID
	Email      string
	Role       string
	TenantName string
}

type AssignableTenantOption struct {
	ID   uuid.UUID `json:"id"`
	Name string    `json:"name"`
	Type string    `json:"type"`
}

type AssignableUserOption struct {
	ID         uuid.UUID `json:"id"`
	Email      string    `json:"email"`
	Role       string    `json:"role"`
	TenantID   uuid.UUID `json:"tenant_id"`
	TenantName string    `json:"tenant_name"`
}

type BroadcastItem struct {
	ID               uuid.UUID  `json:"id"`
	SenderTenantID   uuid.UUID  `json:"sender_tenant_id"`
	SenderEmail      string     `json:"sender_email"`
	SenderRole       string     `json:"sender_role"`
	TargetMode       string     `json:"target_mode"`
	TargetSummary    string     `json:"target_summary"`
	Category         string     `json:"category"`
	Severity         string     `json:"severity"`
	Title            string     `json:"title"`
	Body             string     `json:"body"`
	LinkURL          string     `json:"link_url"`
	SendEmail        bool       `json:"send_email"`
	PinBanner        bool       `json:"pin_banner"`
	RequireAck       bool       `json:"require_ack"`
	ExpiresAt        *time.Time `json:"expires_at,omitempty"`
	RecipientCount   int        `json:"recipient_count"`
	EmailSentCount   int        `json:"email_sent_count"`
	EmailFailedCount int        `json:"email_failed_count"`
	ReadCount        int        `json:"read_count"`
	AckCount         int        `json:"ack_count"`
	CreatedAt        time.Time  `json:"created_at"`
}

type BroadcastReceiptItem struct {
	UserID         uuid.UUID  `json:"user_id"`
	Email          string     `json:"email"`
	Role           string     `json:"role"`
	TenantName     string     `json:"tenant_name"`
	ReadAt         *time.Time `json:"read_at,omitempty"`
	AcknowledgedAt *time.Time `json:"acknowledged_at,omitempty"`
	EmailStatus    string     `json:"email_status"`
}

type PinnedAnnouncementItem struct {
	ID          uuid.UUID  `json:"id"`
	SenderEmail string     `json:"sender_email"`
	SenderRole  string     `json:"sender_role"`
	Category    string     `json:"category"`
	Severity    string     `json:"severity"`
	Title       string     `json:"title"`
	Body        string     `json:"body"`
	LinkURL     string     `json:"link_url"`
	RequireAck  bool       `json:"require_ack"`
	ExpiresAt   *time.Time `json:"expires_at,omitempty"`
	CreatedAt   time.Time  `json:"created_at"`
}

type BroadcastRepository struct {
	db *database.DB
}

func NewBroadcastRepository(db *database.DB) *BroadcastRepository {
	return &BroadcastRepository{db: db}
}

// allowedSubtreeCTE returns a SQL CTE defining `allowed_tenants(id, name, type)` for the sender.
func allowedSubtreeCTE(isProductOwner bool) string {
	if isProductOwner {
		return `WITH allowed_tenants AS (
			SELECT id, name, type FROM tenants WHERE type <> 'owner' AND status = 'active'
		)`
	}
	return `WITH RECURSIVE allowed_tenants AS (
		SELECT id, name, type FROM tenants WHERE id = $1
		UNION ALL
		SELECT c.id, c.name, c.type
		FROM tenants c
		INNER JOIN allowed_tenants p ON c.parent_id = p.id
		WHERE c.status = 'active'
	)`
}

func (r *BroadcastRepository) ListAssignableTargets(
	ctx context.Context,
	senderTenantID uuid.UUID,
	isProductOwner bool,
) ([]AssignableTenantOption, []AssignableUserOption, error) {
	tx, err := r.db.BeginIdentityTx(ctx)
	if err != nil {
		return nil, nil, err
	}
	defer tx.Rollback(ctx)

	cte := allowedSubtreeCTE(isProductOwner)
	var tArgs []interface{}
	if !isProductOwner {
		tArgs = append(tArgs, senderTenantID)
	}

	tenants := []AssignableTenantOption{}
	if tRows, qErr := tx.Query(ctx, cte+` SELECT id, name, type FROM allowed_tenants ORDER BY type, name`, tArgs...); qErr == nil {
		for tRows.Next() {
			var opt AssignableTenantOption
			if tRows.Scan(&opt.ID, &opt.Name, &opt.Type) == nil {
				tenants = append(tenants, opt)
			}
		}
		tRows.Close()
	}

	users := []AssignableUserOption{}
	if uRows, qErr := tx.Query(ctx, cte+`
		SELECT u.id, u.email, u.role, u.tenant_id, t.name
		FROM users u
		INNER JOIN allowed_tenants t ON t.id = u.tenant_id
		WHERE u.status = 'active'
		ORDER BY t.name, u.email
	`, tArgs...); qErr == nil {
		for uRows.Next() {
			var u AssignableUserOption
			if uRows.Scan(&u.ID, &u.Email, &u.Role, &u.TenantID, &u.TenantName) == nil {
				users = append(users, u)
			}
		}
		uRows.Close()
	}

	return tenants, users, nil
}

// ResolveRecipients resolves active users strictly inside the sender's allowed tenant subtree.
func (r *BroadcastRepository) ResolveRecipients(
	ctx context.Context,
	senderTenantID uuid.UUID,
	isProductOwner bool,
	targetMode string,
	targetTenantIDs []uuid.UUID,
	targetRoles []string,
	targetUserIDs []uuid.UUID,
) ([]BroadcastRecipient, error) {
	tx, err := r.db.BeginIdentityTx(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	cte := allowedSubtreeCTE(isProductOwner)
	args := []interface{}{}
	argIdx := 1
	if !isProductOwner {
		args = append(args, senderTenantID)
		argIdx = 2
	}

	query := cte + `
		SELECT DISTINCT u.id, u.tenant_id, u.email, u.role, t.name
		FROM users u
		INNER JOIN allowed_tenants t ON t.id = u.tenant_id
		WHERE u.status = 'active'
	`

	switch targetMode {
	case "tenants":
		if len(targetTenantIDs) == 0 {
			return []BroadcastRecipient{}, nil
		}
		// Include selected tenants AND their descendants within allowed_tenants
		query += ` AND u.tenant_id IN (
			WITH RECURSIVE picked AS (
				SELECT id FROM allowed_tenants WHERE id = ANY($` + itoa(argIdx) + `)
				UNION ALL
				SELECT c.id FROM tenants c INNER JOIN picked p ON c.parent_id = p.id WHERE c.status = 'active'
			)
			SELECT id FROM picked
		)`
		args = append(args, targetTenantIDs)
		argIdx++
	case "users":
		if len(targetUserIDs) == 0 {
			return []BroadcastRecipient{}, nil
		}
		query += ` AND u.id = ANY($` + itoa(argIdx) + `)`
		args = append(args, targetUserIDs)
		argIdx++
	}

	if len(targetRoles) > 0 {
		query += ` AND u.role = ANY($` + itoa(argIdx) + `)`
		args = append(args, targetRoles)
		argIdx++
	}

	rows, err := tx.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	recipients := []BroadcastRecipient{}
	for rows.Next() {
		var rec BroadcastRecipient
		if rows.Scan(&rec.UserID, &rec.TenantID, &rec.Email, &rec.Role, &rec.TenantName) == nil {
			recipients = append(recipients, rec)
		}
	}
	return recipients, nil
}

func itoa(n int) string {
	return string(rune('0' + n))
}

func (r *BroadcastRepository) CreateBroadcast(
	ctx context.Context,
	item *BroadcastItem,
	senderUserID uuid.UUID,
	recipients []BroadcastRecipient,
) (uuid.UUID, error) {
	tx, err := r.db.BeginIdentityTx(ctx)
	if err != nil {
		return uuid.Nil, err
	}
	defer tx.Rollback(ctx)

	var id uuid.UUID
	err = tx.QueryRow(ctx, `
		INSERT INTO announcements (
			sender_tenant_id, sender_user_id, sender_email, sender_role,
			target_mode, target_summary, category, severity,
			title, body, link_url, send_email, pin_banner, require_ack, expires_at, recipient_count
		) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
		RETURNING id
	`,
		item.SenderTenantID, senderUserID, item.SenderEmail, item.SenderRole,
		item.TargetMode, item.TargetSummary, item.Category, item.Severity,
		item.Title, item.Body, item.LinkURL, item.SendEmail, item.PinBanner, item.RequireAck, item.ExpiresAt, len(recipients),
	).Scan(&id)
	if err != nil {
		return uuid.Nil, err
	}

	for _, rec := range recipients {
		_, _ = tx.Exec(ctx, `
			INSERT INTO announcement_receipts (announcement_id, user_id, tenant_id, email_status)
			VALUES ($1, $2, $3, 'skipped')
			ON CONFLICT (announcement_id, user_id) DO NOTHING
		`, id, rec.UserID, rec.TenantID)

		_, _ = tx.Exec(ctx, `
			INSERT INTO notifications (tenant_id, user_id, category, severity, title, body, link_url)
			VALUES ($1, $2, $3, $4, $5, $6, $7)
		`, rec.TenantID, rec.UserID, item.Category, item.Severity, item.Title, item.Body, item.LinkURL)
	}

	if err := tx.Commit(ctx); err != nil {
		return uuid.Nil, err
	}
	return id, nil
}

func (r *BroadcastRepository) RecordEmailDelivery(
	ctx context.Context,
	announcementID, userID uuid.UUID,
	success bool,
) {
	tx, err := r.db.BeginIdentityTx(ctx)
	if err != nil {
		return
	}
	defer tx.Rollback(ctx)

	status := "sent"
	if !success {
		status = "failed"
	}
	_, _ = tx.Exec(ctx, `
		UPDATE announcement_receipts SET email_status = $3
		WHERE announcement_id = $1 AND user_id = $2
	`, announcementID, userID, status)
	_, _ = tx.Exec(ctx, `
		UPDATE announcements
		SET email_sent_count = (SELECT COUNT(*) FROM announcement_receipts WHERE announcement_id = $1 AND email_status = 'sent'),
		    email_failed_count = (SELECT COUNT(*) FROM announcement_receipts WHERE announcement_id = $1 AND email_status = 'failed')
		WHERE id = $1
	`, announcementID)
	_ = tx.Commit(ctx)
}

func (r *BroadcastRepository) IsBroadcastOwner(
	ctx context.Context,
	announcementID, senderTenantID uuid.UUID,
) (bool, error) {
	tx, err := r.db.BeginIdentityTx(ctx)
	if err != nil {
		return false, err
	}
	defer tx.Rollback(ctx)

	var exists bool
	err = tx.QueryRow(ctx, `
		SELECT EXISTS(SELECT 1 FROM announcements WHERE id = $1 AND sender_tenant_id = $2)
	`, announcementID, senderTenantID).Scan(&exists)
	return exists, err
}

func (r *BroadcastRepository) GetUnsentEmailRecipients(
	ctx context.Context,
	announcementID uuid.UUID,
) (string, string, string, []BroadcastRecipient, error) {
	tx, err := r.db.BeginIdentityTx(ctx)
	if err != nil {
		return "", "", "", nil, err
	}
	defer tx.Rollback(ctx)

	var title, body, linkURL string
	if err := tx.QueryRow(ctx, `SELECT title, body, link_url FROM announcements WHERE id = $1`, announcementID).Scan(&title, &body, &linkURL); err != nil {
		return "", "", "", nil, err
	}

	rows, err := tx.Query(ctx, `
		SELECT r.user_id, r.tenant_id, u.email, u.role, t.name
		FROM announcement_receipts r
		INNER JOIN users u ON u.id = r.user_id
		INNER JOIN tenants t ON t.id = r.tenant_id
		WHERE r.announcement_id = $1 AND r.email_status <> 'sent'
	`, announcementID)
	if err != nil {
		return "", "", "", nil, err
	}
	defer rows.Close()

	recs := []BroadcastRecipient{}
	for rows.Next() {
		var rec BroadcastRecipient
		if rows.Scan(&rec.UserID, &rec.TenantID, &rec.Email, &rec.Role, &rec.TenantName) == nil {
			recs = append(recs, rec)
		}
	}
	return title, body, linkURL, recs, nil
}

func (r *BroadcastRepository) ListBroadcasts(
	ctx context.Context,
	senderTenantID uuid.UUID,
	isProductOwner bool,
) ([]BroadcastItem, error) {
	tx, err := r.db.BeginIdentityTx(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	query := `
		SELECT
			a.id, a.sender_tenant_id, a.sender_email, a.sender_role,
			a.target_mode, a.target_summary, a.category, a.severity,
			a.title, a.body, a.link_url, a.send_email, a.pin_banner, a.require_ack, a.expires_at,
			a.recipient_count, a.email_sent_count, a.email_failed_count,
			(SELECT COUNT(*) FROM announcement_receipts r WHERE r.announcement_id = a.id AND r.read_at IS NOT NULL) AS read_count,
			(SELECT COUNT(*) FROM announcement_receipts r WHERE r.announcement_id = a.id AND r.acknowledged_at IS NOT NULL) AS ack_count,
			a.created_at
		FROM announcements a
	`
	var args []interface{}
	if !isProductOwner {
		query += ` WHERE a.sender_tenant_id = $1`
		args = append(args, senderTenantID)
	}
	query += ` ORDER BY a.created_at DESC LIMIT 50`

	rows, err := tx.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := []BroadcastItem{}
	for rows.Next() {
		var b BroadcastItem
		if rows.Scan(
			&b.ID, &b.SenderTenantID, &b.SenderEmail, &b.SenderRole,
			&b.TargetMode, &b.TargetSummary, &b.Category, &b.Severity,
			&b.Title, &b.Body, &b.LinkURL, &b.SendEmail, &b.PinBanner, &b.RequireAck, &b.ExpiresAt,
			&b.RecipientCount, &b.EmailSentCount, &b.EmailFailedCount,
			&b.ReadCount, &b.AckCount, &b.CreatedAt,
		) == nil {
			items = append(items, b)
		}
	}
	return items, nil
}

func (r *BroadcastRepository) ListReceipts(
	ctx context.Context,
	announcementID uuid.UUID,
) ([]BroadcastReceiptItem, error) {
	tx, err := r.db.BeginIdentityTx(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	rows, err := tx.Query(ctx, `
		SELECT r.user_id, u.email, u.role, t.name, r.read_at, r.acknowledged_at, r.email_status
		FROM announcement_receipts r
		INNER JOIN users u ON u.id = r.user_id
		INNER JOIN tenants t ON t.id = r.tenant_id
		WHERE r.announcement_id = $1
		ORDER BY r.acknowledged_at DESC NULLS LAST, u.email
	`, announcementID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := []BroadcastReceiptItem{}
	for rows.Next() {
		var item BroadcastReceiptItem
		if rows.Scan(&item.UserID, &item.Email, &item.Role, &item.TenantName, &item.ReadAt, &item.AcknowledgedAt, &item.EmailStatus) == nil {
			items = append(items, item)
		}
	}
	return items, nil
}

func (r *BroadcastRepository) UnpinBroadcast(ctx context.Context, announcementID uuid.UUID) error {
	tx, err := r.db.BeginIdentityTx(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	_, err = tx.Exec(ctx, `
		UPDATE announcements SET pin_banner = FALSE, expires_at = NOW() WHERE id = $1
	`, announcementID)
	if err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (r *BroadcastRepository) ListPinnedForUser(ctx context.Context, userID uuid.UUID) ([]PinnedAnnouncementItem, error) {
	tx, err := r.db.BeginIdentityTx(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	rows, err := tx.Query(ctx, `
		SELECT a.id, a.sender_email, a.sender_role, a.category, a.severity, a.title, a.body, a.link_url, a.require_ack, a.expires_at, a.created_at
		FROM announcements a
		INNER JOIN announcement_receipts r ON r.announcement_id = a.id
		WHERE r.user_id = $1
		  AND a.pin_banner = TRUE
		  AND r.acknowledged_at IS NULL
		  AND (a.expires_at IS NULL OR a.expires_at > NOW())
		ORDER BY a.created_at DESC
		LIMIT 5
	`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := []PinnedAnnouncementItem{}
	for rows.Next() {
		var p PinnedAnnouncementItem
		if rows.Scan(&p.ID, &p.SenderEmail, &p.SenderRole, &p.Category, &p.Severity, &p.Title, &p.Body, &p.LinkURL, &p.RequireAck, &p.ExpiresAt, &p.CreatedAt) == nil {
			items = append(items, p)
		}
	}
	return items, nil
}

func (r *BroadcastRepository) AcknowledgeBroadcast(ctx context.Context, announcementID, userID uuid.UUID) error {
	tx, err := r.db.BeginIdentityTx(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	_, err = tx.Exec(ctx, `
		UPDATE announcement_receipts
		SET read_at = COALESCE(read_at, NOW()),
		    acknowledged_at = NOW()
		WHERE announcement_id = $1 AND user_id = $2
	`, announcementID, userID)
	if err != nil {
		return err
	}
	return tx.Commit(ctx)
}
