package repository

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

type VoucherRepository struct {
	db *database.DB
}

func NewVoucherRepository(db *database.DB) *VoucherRepository {
	return &VoucherRepository{db: db}
}

func (r *VoucherRepository) GetVoucher(
	ctx context.Context,
	tenantID,
	journalID uuid.UUID,
) (*models.VoucherDocument, error) {
	document := &models.VoucherDocument{}
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		var bookType string
		var creatorEmail, approverEmail, posterEmail string
		var createdAt time.Time
		var approvedAt, postedAt pgtype.Timestamptz
		err := tx.QueryRow(ctx, `
			SELECT j.id, j.tenant_id, j.reference, j.description, j.state, b.book_type, j.entry_date,
			       j.created_at, COALESCE(creator.email, ''),
			       j.approved_at, COALESCE(approver.email, ''),
			       j.posted_at, COALESCE(poster.email, '')
			FROM journal_entries j
			JOIN accounting_books b ON b.id = j.book_id AND b.tenant_id = j.tenant_id
			LEFT JOIN users creator ON creator.id = j.created_by AND creator.tenant_id = j.tenant_id
			LEFT JOIN users approver ON approver.id = j.approved_by AND approver.tenant_id = j.tenant_id
			LEFT JOIN users poster ON poster.id = j.posted_by AND poster.tenant_id = j.tenant_id
			WHERE j.tenant_id = $1 AND j.id = $2
		`, tenantID, journalID).Scan(
			&document.ID, &document.TenantID, &document.Reference, &document.Description,
			&document.State, &bookType, &document.EntryDate, &createdAt, &creatorEmail,
			&approvedAt, &approverEmail, &postedAt, &posterEmail,
		)
		if err != nil {
			return err
		}
		document.BookType = models.BookType(bookType)

		if creatorEmail != "" {
			document.Creator = &models.VoucherActor{Email: creatorEmail, EventAt: createdAt}
		}
		if approvedAt.Valid && approverEmail != "" {
			document.Approver = &models.VoucherActor{Email: approverEmail, EventAt: approvedAt.Time}
		}
		if postedAt.Valid && posterEmail != "" {
			document.Poster = &models.VoucherActor{Email: posterEmail, EventAt: postedAt.Time}
		}

		rows, err := tx.Query(ctx, `
			SELECT li.account_id, a.account_code, COALESCE(NULLIF(a.name, ''), ca.name, ''),
			       COALESCE(a.book_purpose, ''), li.description,
			       CASE WHEN li.debit_credit = 'debit' THEN li.amount ELSE 0::numeric END,
			       CASE WHEN li.debit_credit = 'credit' THEN li.amount ELSE 0::numeric END
			FROM journal_line_items li
			JOIN accounts a ON a.id = li.account_id AND a.tenant_id = li.tenant_id
			JOIN chart_of_accounts ca ON ca.id = a.chart_account_id AND ca.tenant_id = a.tenant_id
			WHERE li.tenant_id = $1 AND li.journal_entry_id = $2
			ORDER BY li.sort_order, li.id
		`, tenantID, journalID)
		if err != nil {
			return err
		}
		defer rows.Close()
		document.Lines = make([]models.VoucherLine, 0)
		for rows.Next() {
			var line models.VoucherLine
			if err := rows.Scan(
				&line.AccountID, &line.AccountCode, &line.AccountName, &line.AccountPurpose,
				&line.Description, &line.Debit, &line.Credit,
			); err != nil {
				return err
			}
			document.TotalDebits = document.TotalDebits.Add(line.Debit)
			document.TotalCredits = document.TotalCredits.Add(line.Credit)
			document.Lines = append(document.Lines, line)
		}
		if err := rows.Err(); err != nil {
			return err
		}

		if err := loadVoucherIdentity(ctx, tx, tenantID, document); err != nil {
			return err
		}
		if err := loadVoucherSource(ctx, tx, tenantID, journalID, document); err != nil {
			return err
		}
		return nil
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return document, nil
}

func loadVoucherIdentity(
	ctx context.Context,
	tx pgx.Tx,
	tenantID uuid.UUID,
	document *models.VoucherDocument,
) error {
	rows, err := tx.Query(ctx, `
		WITH RECURSIVE hierarchy AS (
			SELECT id, parent_id, type, name, metadata, 0 AS depth, ARRAY[id] AS path
			FROM tenants
			WHERE id = $1
			UNION ALL
			SELECT parent.id, parent.parent_id, parent.type, parent.name, parent.metadata,
			       child.depth + 1, child.path || parent.id
			FROM tenants parent
			JOIN hierarchy child ON child.parent_id = parent.id
			WHERE NOT parent.id = ANY(child.path)
		)
		SELECT type, name, COALESCE(metadata, '{}'::jsonb)
		FROM hierarchy
		ORDER BY depth
	`, tenantID)
	if err != nil {
		return err
	}
	defer rows.Close()

	var companyLogo, branchLogo string
	for rows.Next() {
		var tenantType, name string
		var rawMetadata []byte
		if err := rows.Scan(&tenantType, &name, &rawMetadata); err != nil {
			return err
		}
		metadata := make(map[string]json.RawMessage)
		if len(rawMetadata) > 0 {
			if err := json.Unmarshal(rawMetadata, &metadata); err != nil {
				return fmt.Errorf("decode workspace profile metadata: %w", err)
			}
		}
		identity := voucherIdentity(name, metadata)
		switch tenantType {
		case "firm", "business":
			if document.Company.Name == "" {
				document.Company = identity
			}
			if companyLogo == "" {
				companyLogo = voucherMetadataString(metadata, "workspace_logo_key")
			}
		case "branch":
			if document.Branch.Name == "" {
				document.Branch = identity
			}
			if branchLogo == "" {
				branchLogo = voucherMetadataString(metadata, "workspace_logo_key")
			}
		}
	}
	if err := rows.Err(); err != nil {
		return err
	}
	if companyLogo != "" {
		document.LogoKey = companyLogo
	} else {
		document.LogoKey = branchLogo
	}
	return nil
}

func loadVoucherSource(
	ctx context.Context,
	tx pgx.Tx,
	tenantID,
	journalID uuid.UUID,
	document *models.VoucherDocument,
) error {
	var source models.VoucherSource
	err := tx.QueryRow(ctx, `
		SELECT i.invoice_number, COALESCE(c.name, ''), ip.payment_method, ip.reference, ip.payment_date
		FROM invoice_payments ip
		JOIN invoices i ON i.id = ip.invoice_id AND i.tenant_id = ip.tenant_id
		LEFT JOIN customer_branches cb ON cb.tenant_id = ip.tenant_id AND cb.customer_id = i.customer_id
		LEFT JOIN customers c ON c.id = cb.customer_id AND c.firm_tenant_id = cb.firm_tenant_id
		WHERE ip.tenant_id = $1 AND ip.journal_entry_id = $2
	`, tenantID, journalID).Scan(
		&source.InvoiceNumber, &source.Counterparty, &source.PaymentMethod,
		&source.PaymentReference, &source.PaymentDate,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	source.Kind = "invoice_payment"
	document.Source = &source
	return nil
}

func voucherIdentity(name string, metadata map[string]json.RawMessage) models.VoucherIdentity {
	identity := models.VoucherIdentity{
		Name:      name,
		LegalName: voucherMetadataString(metadata, "legal_name"),
		TaxID:     voucherMetadataString(metadata, "tax_id"),
		Email:     voucherMetadataString(metadata, "email"),
		Phone:     voucherMetadataString(metadata, "phone"),
	}
	if identity.LegalName == "" {
		identity.LegalName = name
	}
	addressParts := []string{
		voucherMetadataString(metadata, "address"),
		voucherMetadataString(metadata, "city"),
		voucherMetadataString(metadata, "country"),
	}
	for _, part := range addressParts {
		if part != "" {
			if identity.Address != "" {
				identity.Address += ", "
			}
			identity.Address += part
		}
	}
	return identity
}

func voucherMetadataString(metadata map[string]json.RawMessage, key string) string {
	var value string
	if err := json.Unmarshal(metadata[key], &value); err == nil {
		return strings.TrimSpace(value)
	}
	return ""
}
