package repository

import (
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/google/uuid"
)

func invoiceIssueAudit(tenantID, actorID, invoiceID uuid.UUID, actors []*models.AuditLog) *models.AuditLog {
	audit := &models.AuditLog{}
	if len(actors) > 0 && actors[0] != nil {
		*audit = *actors[0]
	}
	audit.TenantID, audit.ActorID = tenantID, &actorID
	audit.EventType, audit.ResourceType, audit.Action, audit.Status = "ACC.INVOICE_JOURNAL_SUBMITTED", "journal_entry", "SUBMIT", "success"
	audit.Metadata = map[string]any{"invoice_id": invoiceID.String()}
	return audit
}
