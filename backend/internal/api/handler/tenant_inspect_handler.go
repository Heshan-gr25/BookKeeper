package handler

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
)

// TenantInspectHandler provides recursive Firm -> Business -> Branch drill-down inspection for Product Owners.
type TenantInspectHandler struct {
	db    *database.DB
	audit *service.AuditService
}

func NewTenantInspectHandler(db *database.DB, audit *service.AuditService) *TenantInspectHandler {
	return &TenantInspectHandler{db: db, audit: audit}
}

type inspectNode struct {
	ID        uuid.UUID  `json:"id"`
	Type      string     `json:"type"`
	Name      string     `json:"name"`
	Domain    string     `json:"domain"`
	Status    string     `json:"status"`
	ParentID  *uuid.UUID `json:"parent_id,omitempty"`
	CreatedAt time.Time  `json:"created_at"`
}

type inspectBreadcrumb struct {
	ID   uuid.UUID `json:"id"`
	Name string    `json:"name"`
	Type string    `json:"type"`
}

type inspectChildNode struct {
	ID                 uuid.UUID `json:"id"`
	Type               string    `json:"type"`
	Name               string    `json:"name"`
	Domain             string    `json:"domain"`
	Status             string    `json:"status"`
	ChildCount         int       `json:"child_count"`
	UserCount          int       `json:"user_count"`
	SubscriptionStatus string    `json:"subscription_status"`
	CreatedAt          time.Time `json:"created_at"`
}

type inspectUser struct {
	ID          uuid.UUID  `json:"id"`
	TenantID    uuid.UUID  `json:"tenant_id"`
	TenantName  string     `json:"tenant_name"`
	Email       string     `json:"email"`
	Role        string     `json:"role"`
	Status      string     `json:"status"`
	LastLoginAt *time.Time `json:"last_login_at,omitempty"`
	LockedUntil *time.Time `json:"locked_until,omitempty"`
	CreatedAt   time.Time  `json:"created_at"`
}

type inspectAccount struct {
	ID             uuid.UUID       `json:"id"`
	TenantName     string          `json:"tenant_name"`
	AccountCode    string          `json:"account_code"`
	Name           string          `json:"name"`
	AccountType    string          `json:"account_type"`
	OpeningBalance decimal.Decimal `json:"opening_balance"`
	IsActive       bool            `json:"is_active"`
}

type inspectInvoice struct {
	ID            uuid.UUID       `json:"id"`
	TenantName    string          `json:"tenant_name"`
	InvoiceNumber string          `json:"invoice_number"`
	InvoiceDate   time.Time       `json:"invoice_date"`
	DueDate       time.Time       `json:"due_date"`
	Status        string          `json:"status"`
	TotalAmount   decimal.Decimal `json:"total_amount"`
	PaidAmount    decimal.Decimal `json:"paid_amount"`
}

type inspectJournal struct {
	ID          uuid.UUID `json:"id"`
	TenantName  string    `json:"tenant_name"`
	BookName    string    `json:"book_name"`
	Reference   string    `json:"reference"`
	EntryDate   time.Time `json:"entry_date"`
	Description string    `json:"description"`
	State       string    `json:"state"`
	CreatedAt   time.Time `json:"created_at"`
}

type inspectAuditLog struct {
	ID           uuid.UUID       `json:"id"`
	TenantName   string          `json:"tenant_name"`
	EventType    string          `json:"event_type"`
	ActorEmail   string          `json:"actor_email"`
	ActorRole    string          `json:"actor_role"`
	ResourceType string          `json:"resource_type"`
	ResourceID   string          `json:"resource_id"`
	Action       string          `json:"action"`
	Status       string          `json:"status"`
	BeforeJSON   json.RawMessage `json:"before_json,omitempty"`
	AfterJSON    json.RawMessage `json:"after_json,omitempty"`
	CreatedAt    time.Time       `json:"created_at"`
}

type inspectSubscription struct {
	ID                 uuid.UUID       `json:"id"`
	Plan               string          `json:"plan"`
	Status             string          `json:"status"`
	MonthlyPriceLKR    decimal.Decimal `json:"monthly_price_lkr"`
	CurrentPeriodStart time.Time       `json:"current_period_start"`
	CurrentPeriodEnd   time.Time       `json:"current_period_end"`
}

// InspectTenant handles GET /api/v1/admin/tenants/{id}/inspect for recursive Firm -> Business -> Branch drill-down.
func (h *TenantInspectHandler) InspectTenant(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	tenantID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid tenant id"})
		return
	}

	tx, txErr := h.db.BeginIdentityTx(ctx)
	if txErr != nil {
		HandleServiceError(w, txErr)
		return
	}
	defer tx.Rollback(ctx)
	// 1. Target node (disallow inspecting the root 'owner' tenant)
	var node inspectNode
	err = tx.QueryRow(ctx, `
		SELECT id, type, name, COALESCE(domain, ''), status, parent_id, created_at
		FROM tenants
		WHERE id = $1 AND type <> 'owner'
	`, tenantID).Scan(&node.ID, &node.Type, &node.Name, &node.Domain, &node.Status, &node.ParentID, &node.CreatedAt)
	if err != nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "tenant not found"})
		return
	}

	// 2. Ancestor breadcrumbs (root Firm -> current node)
	breadcrumbs := []inspectBreadcrumb{}
	if bRows, qErr := tx.Query(ctx, `
		WITH RECURSIVE anc AS (
			SELECT id, name, type, parent_id, 0 AS depth FROM tenants WHERE id = $1
			UNION ALL
			SELECT p.id, p.name, p.type, p.parent_id, anc.depth + 1
			FROM tenants p
			INNER JOIN anc ON p.id = anc.parent_id
			WHERE p.type <> 'owner'
		)
		SELECT id, name, type FROM anc ORDER BY depth DESC
	`, tenantID); qErr == nil {
		defer bRows.Close()
		for bRows.Next() {
			var b inspectBreadcrumb
			if bRows.Scan(&b.ID, &b.Name, &b.Type) == nil {
				breadcrumbs = append(breadcrumbs, b)
			}
		}
	}

	// 3. Direct children (Businesses for a Firm, Branches for a Business)
	children := []inspectChildNode{}
	if cRows, qErr := tx.Query(ctx, `
		SELECT
			c.id,
			c.type,
			c.name,
			COALESCE(c.domain, ''),
			c.status,
			(SELECT COUNT(*) FROM tenants gc WHERE gc.parent_id = c.id) AS child_count,
			(SELECT COUNT(*) FROM users u WHERE u.tenant_id = c.id) AS user_count,
			COALESCE((SELECT s.status FROM subscriptions s WHERE s.tenant_id = c.id LIMIT 1), 'unassigned') AS sub_status,
			c.created_at
		FROM tenants c
		WHERE c.parent_id = $1
		ORDER BY c.name ASC
	`, tenantID); qErr == nil {
		defer cRows.Close()
		for cRows.Next() {
			var c inspectChildNode
			if cRows.Scan(&c.ID, &c.Type, &c.Name, &c.Domain, &c.Status, &c.ChildCount, &c.UserCount, &c.SubscriptionStatus, &c.CreatedAt) == nil {
				children = append(children, c)
			}
		}
	}

	// 4. Subtree KPIs
	var totalUsers, activeUsers, accountsCount, invoicesCount, journalsCount, auditEvents30d int
	var salesTotal, collectedTotal decimal.Decimal
	_ = tx.QueryRow(ctx, `
		WITH RECURSIVE tree AS (
			SELECT id FROM tenants WHERE id = $1
			UNION ALL
			SELECT t.id FROM tenants t INNER JOIN tree tr ON t.parent_id = tr.id
		)
		SELECT
			(SELECT COUNT(*) FROM users WHERE tenant_id IN (SELECT id FROM tree)),
			(SELECT COUNT(*) FROM users WHERE tenant_id IN (SELECT id FROM tree) AND status = 'active'),
			(SELECT COUNT(*) FROM accounts WHERE tenant_id IN (SELECT id FROM tree)),
			(SELECT COUNT(*) FROM invoices WHERE tenant_id IN (SELECT id FROM tree) AND status <> 'cancelled'),
			COALESCE((SELECT SUM(total_amount) FROM invoices WHERE tenant_id IN (SELECT id FROM tree) AND status <> 'cancelled'), 0),
			COALESCE((SELECT SUM(paid_amount) FROM invoices WHERE tenant_id IN (SELECT id FROM tree) AND status <> 'cancelled'), 0),
			(SELECT COUNT(*) FROM journal_entries WHERE tenant_id IN (SELECT id FROM tree)),
			(SELECT COUNT(*) FROM audit_logs WHERE tenant_id IN (SELECT id FROM tree) AND created_at >= NOW() - INTERVAL '30 days')
	`, tenantID).Scan(
		&totalUsers, &activeUsers, &accountsCount, &invoicesCount,
		&salesTotal, &collectedTotal, &journalsCount, &auditEvents30d,
	)

	// 5. Subtree Users (up to 100)
	users := []inspectUser{}
	if uRows, qErr := tx.Query(ctx, `
		WITH RECURSIVE tree AS (
			SELECT id, name FROM tenants WHERE id = $1
			UNION ALL
			SELECT t.id, t.name FROM tenants t INNER JOIN tree tr ON t.parent_id = tr.id
		)
		SELECT u.id, u.tenant_id, tr.name, u.email, u.role, u.status, u.last_login_at, u.locked_until, u.created_at
		FROM users u
		INNER JOIN tree tr ON tr.id = u.tenant_id
		ORDER BY u.last_login_at DESC NULLS LAST, u.created_at DESC
		LIMIT 100
	`, tenantID); qErr == nil {
		defer uRows.Close()
		for uRows.Next() {
			var u inspectUser
			if uRows.Scan(&u.ID, &u.TenantID, &u.TenantName, &u.Email, &u.Role, &u.Status, &u.LastLoginAt, &u.LockedUntil, &u.CreatedAt) == nil {
				users = append(users, u)
			}
		}
	}

	// 6. Subtree Accounts (up to 100, read-only)
	accounts := []inspectAccount{}
	if aRows, qErr := tx.Query(ctx, `
		WITH RECURSIVE tree AS (
			SELECT id, name FROM tenants WHERE id = $1
			UNION ALL
			SELECT t.id, t.name FROM tenants t INNER JOIN tree tr ON t.parent_id = tr.id
		)
		SELECT a.id, tr.name, a.account_code, a.name, COALESCE(coa.type, ''), a.opening_balance, a.is_active
		FROM accounts a
		INNER JOIN tree tr ON tr.id = a.tenant_id
		LEFT JOIN chart_of_accounts coa ON coa.id = a.chart_account_id
		ORDER BY tr.name ASC, a.account_code ASC
		LIMIT 100
	`, tenantID); qErr == nil {
		defer aRows.Close()
		for aRows.Next() {
			var a inspectAccount
			if aRows.Scan(&a.ID, &a.TenantName, &a.AccountCode, &a.Name, &a.AccountType, &a.OpeningBalance, &a.IsActive) == nil {
				accounts = append(accounts, a)
			}
		}
	}

	// 7. Subtree Invoices / Sales (recent 50, read-only)
	invoices := []inspectInvoice{}
	if iRows, qErr := tx.Query(ctx, `
		WITH RECURSIVE tree AS (
			SELECT id, name FROM tenants WHERE id = $1
			UNION ALL
			SELECT t.id, t.name FROM tenants t INNER JOIN tree tr ON t.parent_id = tr.id
		)
		SELECT i.id, tr.name, i.invoice_number, i.invoice_date, i.due_date, i.status, i.total_amount, i.paid_amount
		FROM invoices i
		INNER JOIN tree tr ON tr.id = i.tenant_id
		ORDER BY i.invoice_date DESC, i.created_at DESC
		LIMIT 50
	`, tenantID); qErr == nil {
		defer iRows.Close()
		for iRows.Next() {
			var inv inspectInvoice
			if iRows.Scan(&inv.ID, &inv.TenantName, &inv.InvoiceNumber, &inv.InvoiceDate, &inv.DueDate, &inv.Status, &inv.TotalAmount, &inv.PaidAmount) == nil {
				invoices = append(invoices, inv)
			}
		}
	}

	// 8. Subtree Journal Entries / Transactions (recent 50, read-only)
	journals := []inspectJournal{}
	if jRows, qErr := tx.Query(ctx, `
		WITH RECURSIVE tree AS (
			SELECT id, name FROM tenants WHERE id = $1
			UNION ALL
			SELECT t.id, t.name FROM tenants t INNER JOIN tree tr ON t.parent_id = tr.id
		)
		SELECT j.id, tr.name, COALESCE(b.name, ''), j.reference, j.entry_date, j.description, j.state, j.created_at
		FROM journal_entries j
		INNER JOIN tree tr ON tr.id = j.tenant_id
		LEFT JOIN accounting_books b ON b.id = j.book_id
		ORDER BY j.entry_date DESC, j.created_at DESC
		LIMIT 50
	`, tenantID); qErr == nil {
		defer jRows.Close()
		for jRows.Next() {
			var j inspectJournal
			if jRows.Scan(&j.ID, &j.TenantName, &j.BookName, &j.Reference, &j.EntryDate, &j.Description, &j.State, &j.CreatedAt) == nil {
				journals = append(journals, j)
			}
		}
	}

	// 9. Subtree Audit Logs ("Who changed what", recent 50)
	auditLogs := []inspectAuditLog{}
	if lRows, qErr := tx.Query(ctx, `
		WITH RECURSIVE tree AS (
			SELECT id, name FROM tenants WHERE id = $1
			UNION ALL
			SELECT t.id, t.name FROM tenants t INNER JOIN tree tr ON t.parent_id = tr.id
		)
		SELECT l.id, tr.name, l.event_type, l.actor_email, l.actor_role, l.resource_type, l.resource_id,
		       l.action, l.status, l.before_json, l.after_json, l.created_at
		FROM audit_logs l
		INNER JOIN tree tr ON tr.id = l.tenant_id
		ORDER BY l.created_at DESC
		LIMIT 50
	`, tenantID); qErr == nil {
		defer lRows.Close()
		for lRows.Next() {
			var l inspectAuditLog
			if lRows.Scan(&l.ID, &l.TenantName, &l.EventType, &l.ActorEmail, &l.ActorRole, &l.ResourceType, &l.ResourceID, &l.Action, &l.Status, &l.BeforeJSON, &l.AfterJSON, &l.CreatedAt) == nil {
				auditLogs = append(auditLogs, l)
			}
		}
	}

	// 10. Current subscription (if any)
	var sub *inspectSubscription
	var subRow inspectSubscription
	if err := tx.QueryRow(ctx, `
		SELECT id, plan, status, monthly_price_lkr, current_period_start, current_period_end
		FROM subscriptions
		WHERE tenant_id = $1
		LIMIT 1
	`, tenantID).Scan(&subRow.ID, &subRow.Plan, &subRow.Status, &subRow.MonthlyPriceLKR, &subRow.CurrentPeriodStart, &subRow.CurrentPeriodEnd); err == nil {
		sub = &subRow
	}

	if err := tx.Commit(ctx); err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"node":        node,
		"breadcrumbs": breadcrumbs,
		"children":    children,
		"kpis": map[string]any{
			"children_count":        len(children),
			"total_users":           totalUsers,
			"active_users":          activeUsers,
			"accounts_count":        accountsCount,
			"invoices_count":        invoicesCount,
			"sales_total_lkr":       salesTotal.String(),
			"collected_lkr":         collectedTotal.String(),
			"journal_entries_count": journalsCount,
			"audit_events_30d":      auditEvents30d,
		},
		"users":        users,
		"accounts":     accounts,
		"invoices":     invoices,
		"journals":     journals,
		"audit_logs":   auditLogs,
		"subscription": sub,
	})
}

// UpdateTenantStatus handles PATCH /api/v1/admin/tenants/{id}/status to activate or suspend any Firm, Business, or Branch.
func (h *TenantInspectHandler) UpdateTenantStatus(w http.ResponseWriter, r *http.Request) {
	claims, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	tenantID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid tenant id"})
		return
	}
	var req struct {
		Status string `json:"status"`
	}
	if err := DecodeJSON(w, r, &req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid request body"})
		return
	}
	status := strings.ToLower(strings.TrimSpace(req.Status))
	if status != "active" && status != "suspended" && status != "inactive" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid status"})
		return
	}
	missing := errors.New("tenant not found")
	err = h.db.Atomic(r.Context(), func(ctx context.Context) error {
		var changed uuid.UUID
		err := h.db.QueryRow(ctx, `UPDATE tenants SET status = $1 WHERE id = $2 AND type <> 'owner' RETURNING id
	`, status, tenantID).Scan(&changed)
		if errors.Is(err, pgx.ErrNoRows) {
			return missing
		}
		if err != nil {
			return err
		}
		if status != "active" {
			tx, txErr := h.db.BeginIdentityTx(ctx)
			if txErr != nil {
				return txErr
			}
			defer tx.Rollback(ctx)
			if _, err := tx.Exec(ctx, `
				WITH RECURSIVE tree AS (
					SELECT id FROM tenants WHERE id = $1
					UNION ALL
					SELECT t.id FROM tenants t INNER JOIN tree ON t.parent_id = tree.id
				)
				UPDATE refresh_tokens SET revoked_at = NOW()
				WHERE tenant_id IN (SELECT id FROM tree) AND revoked_at IS NULL
			`, tenantID); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `
				WITH RECURSIVE tree AS (
					SELECT id FROM tenants WHERE id = $1
					UNION ALL
					SELECT t.id FROM tenants t INNER JOIN tree ON t.parent_id = tree.id
				)
				UPDATE password_reset_tokens SET used_at = NOW()
				WHERE tenant_id IN (SELECT id FROM tree) AND used_at IS NULL
			`, tenantID); err != nil {
				return err
			}
			if err := tx.Commit(ctx); err != nil {
				return err
			}
		}
		if h.audit == nil {
			return errors.New("audit unavailable")
		}
		return h.audit.Log(ctx, &models.AuditLog{
			TenantID:     tenantID,
			EventType:    "TENANT.STATUS_UPDATE",
			ActorID:      &claims.UserID,
			ActorEmail:   claims.Email,
			ActorRole:    claims.Role,
			ResourceType: "tenants",
			ResourceID:   tenantID.String(),
			Action:       "UPDATE",
			Status:       "success",
			Metadata:     map[string]any{"status": status},
		})
	})
	if errors.Is(err, missing) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "tenant not found"})
		return
	}
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": status})
}
