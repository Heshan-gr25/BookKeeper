package service_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
)

type auditMutationJournalStore struct{}

func (auditMutationJournalStore) Create(context.Context, *models.JournalEntry) error { return nil }

func (auditMutationJournalStore) FindByID(context.Context, uuid.UUID, uuid.UUID) (*models.JournalEntry, error) {
	return nil, errors.New("not found")
}

type failingAuditLogger struct{ err error }

func (a failingAuditLogger) Log(context.Context, *models.AuditLog) error { return a.err }

func TestCriticalMutationReturnsAuditFailure(t *testing.T) {
	auditErr := errors.New("audit persistence failed")
	journals := service.NewJournalService(auditMutationJournalStore{}, failingAuditLogger{err: auditErr}, nil)
	entry := &models.JournalEntry{
		BookID:      uuid.New(),
		Date:        time.Now().UTC(),
		Description: "Audit failure test",
		LineItems: []models.JournalLineItem{
			{AccountID: uuid.New(), Amount: decimal.NewFromInt(10), DebitCredit: models.DebitCreditDebit},
			{AccountID: uuid.New(), Amount: decimal.NewFromInt(10), DebitCredit: models.DebitCreditCredit},
		},
	}

	_, err := journals.CreateJournalEntry(
		context.Background(), uuid.New(), uuid.New(), "actor@example.test", models.RoleBranchAdmin, entry,
	)
	if !errors.Is(err, auditErr) {
		t.Fatalf("critical journal mutation error = %v, want audit failure", err)
	}
}
