package repository

import (
	"context"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
)

type TransactionRepository struct{ db *database.DB }

func NewTransactionRepository(db *database.DB) *TransactionRepository {
	return &TransactionRepository{db: db}
}

// Create adds searchable operational metadata to an existing journal entry.
func (r *TransactionRepository) Create(ctx context.Context, record *models.Transaction) error {
	if err := record.Validate(); err != nil {
		return err
	}
	if record.ID == uuid.Nil {
		record.ID = uuid.New()
	}
	return r.db.WithTenantTx(ctx, record.TenantID, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `INSERT INTO transactions(id,tenant_id,journal_entry_id,transaction_date,batch_number,reference,description)
			VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING created_at`, record.ID, record.TenantID, record.JournalEntryID, record.Date, record.BatchNumber, record.Reference, record.Description).Scan(&record.CreatedAt)
	})
}

func (r *TransactionRepository) FindByID(ctx context.Context, tenantID, id uuid.UUID) (*models.Transaction, error) {
	var t models.Transaction
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `SELECT id,tenant_id,journal_entry_id,transaction_date,batch_number,reference,description,created_at FROM transactions WHERE id=$1`, id).Scan(&t.ID, &t.TenantID, &t.JournalEntryID, &t.Date, &t.BatchNumber, &t.Reference, &t.Description, &t.CreatedAt)
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return &t, nil
}
