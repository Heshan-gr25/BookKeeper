package repository

import (
	"context"
	"encoding/json"
	"errors"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

func (r *WorkspaceRepository) CorrectCheque(ctx context.Context, tenant, actor, id uuid.UUID, in models.CorrectChequeInput) (*models.Cheque, error) {
	if !models.ValidChequeRoutingCodes(in.BankCode, in.BranchCode) {
		return nil, chequeError("bank code must contain four digits and branch code three digits")
	}
	var out *models.Cheque
	payload, _ := json.Marshal(struct {
		ID     uuid.UUID
		Action string
		Input  models.CorrectChequeInput
		Actor  uuid.UUID
	}{id, "corrected", in, actor})
	err := r.db.WithTenantTx(ctx, tenant, func(tx pgx.Tx) error {
		ch, err := chequeTx(ctx, tx, tenant, id, true)
		if err != nil {
			return err
		}
		var same bool
		err = tx.QueryRow(ctx, `SELECT (payload-'Before')=$3::jsonb FROM cheque_events WHERE tenant_id=$1 AND request_id=$2`, tenant, in.RequestID, payload).Scan(&same)
		if err == nil {
			if !same {
				return ErrConflict
			}
			out = ch
			return nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if ch.Status != "received" {
			return chequeError("only undeposited received cheques can be corrected; use the journal reversal workflow for posted records")
		}
		before, _ := json.Marshal(ch)
		if _, err := tx.Exec(ctx, `UPDATE cheques SET cheque_number=$3,bank_name=$4,received_date=$5::date,cheque_date=$6::date,notes=$7,bank_code=$8,branch_code=$9,updated_at=now() WHERE tenant_id=$1 AND id=$2`, tenant, id, in.ChequeNumber, in.BankName, in.ReceivedDate, in.ChequeDate, in.Notes, in.BankCode, in.BranchCode); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO cheque_events(tenant_id,cheque_id,request_id,action,event_date,actor_id,payload) VALUES($1,$2,$3,'corrected',$4::date,$5,$6::jsonb||jsonb_build_object('Before',$7::jsonb))`, tenant, id, in.RequestID, in.ReceivedDate, actor, payload, before); err != nil {
			return err
		}
		if err := chequeAudit(ctx, tx, tenant, actor, id, "UPDATE"); err != nil {
			return err
		}
		out, err = chequeTx(ctx, tx, tenant, id, false)
		return err
	})
	return out, mapPGError(err)
}
