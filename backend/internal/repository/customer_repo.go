package repository

import (
	"context"
	"encoding/json"
	"errors"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
)

type CustomerRepository struct{ db *database.DB }

func NewCustomerRepository(db *database.DB) *CustomerRepository { return &CustomerRepository{db: db} }

// CreateForBranch creates the firm-wide customer master and associates it with one branch atomically.
func (r *CustomerRepository) CreateForBranch(ctx context.Context, branchTenantID, firmTenantID, actorID uuid.UUID, customer *models.Customer, branch *models.CustomerBranch) error {
	if customer == nil || branch == nil {
		return models.ErrInvalidCustomer
	}
	customer.FirmTenantID, customer.CreatedBy = firmTenantID, actorID
	branch.TenantID, branch.FirmTenantID = branchTenantID, firmTenantID
	if err := customer.Validate(); err != nil {
		return err
	}
	if err := branch.Validate(); err != nil {
		return err
	}
	if branch.CustomerID != uuid.Nil && customer.ID != uuid.Nil && branch.CustomerID != customer.ID {
		return models.ErrInvalidCustomer
	}
	return r.db.WithTenantTx(ctx, branchTenantID, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `SELECT set_config('app.firm_tenant_id',$1,true), set_config('app.user_id',$2,true)`, firmTenantID.String(), actorID.String()); err != nil {
			return err
		}
		if customer.ID == uuid.Nil {
			customer.ID = uuid.New()
		}
		address, err := json.Marshal(customer.Address)
		if err != nil {
			return err
		}
		if err = tx.QueryRow(ctx, `INSERT INTO customers(id,firm_tenant_id,code,name,legal_name,email,phone,address,created_by)
			VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING created_at,updated_at`, customer.ID, firmTenantID,
			strings.ToUpper(strings.TrimSpace(customer.Code)), strings.TrimSpace(customer.Name), customer.LegalName, customer.Email, customer.Phone, address, actorID).Scan(&customer.CreatedAt, &customer.UpdatedAt); err != nil {
			return err
		}
		branch.CustomerID = customer.ID
		return tx.QueryRow(ctx, `INSERT INTO customer_branches(tenant_id,firm_tenant_id,customer_id,branch_code,is_active,credit_limit,payment_terms_days,receivable_account_id)
			VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,created_at,updated_at`, branchTenantID, firmTenantID, customer.ID, strings.ToUpper(strings.TrimSpace(branch.BranchCode)), branch.IsActive, branch.CreditLimit, branch.PaymentTermsDays, branch.ReceivableAccountID).Scan(&branch.ID, &branch.CreatedAt, &branch.UpdatedAt)
	})
}

func (r *CustomerRepository) FindByID(ctx context.Context, branchTenantID, firmTenantID, id uuid.UUID) (*models.Customer, error) {
	var out models.Customer
	err := r.db.WithTenantTx(ctx, branchTenantID, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `SELECT set_config('app.firm_tenant_id',$1,true)`, firmTenantID.String()); err != nil {
			return err
		}
		var address []byte
		branch := &models.CustomerBranch{}
		err := tx.QueryRow(ctx, `SELECT c.id,c.firm_tenant_id,c.code,c.name,c.legal_name,c.email,c.phone,c.address,c.created_by,c.created_at,c.updated_at,c.archived_at,
			b.id,b.tenant_id,b.firm_tenant_id,b.customer_id,b.branch_code,b.is_active,b.credit_limit,b.payment_terms_days,b.receivable_account_id,b.created_at,b.updated_at
			FROM customers c JOIN customer_branches b ON b.firm_tenant_id=c.firm_tenant_id AND b.customer_id=c.id
			WHERE b.tenant_id=$1 AND c.id=$2`, branchTenantID, id).Scan(&out.ID, &out.FirmTenantID, &out.Code, &out.Name, &out.LegalName, &out.Email, &out.Phone, &address, &out.CreatedBy, &out.CreatedAt, &out.UpdatedAt, &out.ArchivedAt,
			&branch.ID, &branch.TenantID, &branch.FirmTenantID, &branch.CustomerID, &branch.BranchCode, &branch.IsActive, &branch.CreditLimit, &branch.PaymentTermsDays, &branch.ReceivableAccountID, &branch.CreatedAt, &branch.UpdatedAt)
		if err != nil {
			return err
		}
		out.Branch = branch
		return json.Unmarshal(address, &out.Address)
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return &out, nil
}

// ListForBranch returns the shared firm customer masters explicitly linked to the branch.
func (r *CustomerRepository) ListForBranch(ctx context.Context, branchTenantID, firmTenantID uuid.UUID) ([]models.Customer, error) {
	customers := make([]models.Customer, 0)
	err := r.db.WithTenantTx(ctx, branchTenantID, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `SELECT set_config('app.firm_tenant_id',$1,true)`, firmTenantID.String()); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT c.id,c.firm_tenant_id,c.code,c.name,c.legal_name,c.email,c.phone,c.address,c.created_by,c.created_at,c.updated_at,c.archived_at,
			b.id,b.tenant_id,b.firm_tenant_id,b.customer_id,b.branch_code,b.is_active,b.credit_limit,b.payment_terms_days,b.receivable_account_id,b.created_at,b.updated_at
			FROM customers c JOIN customer_branches b ON b.firm_tenant_id=c.firm_tenant_id AND b.customer_id=c.id
			WHERE b.tenant_id=$1 AND c.firm_tenant_id=$2 ORDER BY c.name,c.code`, branchTenantID, firmTenantID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var customer models.Customer
			var address []byte
			branch := &models.CustomerBranch{}
			if err := rows.Scan(&customer.ID, &customer.FirmTenantID, &customer.Code, &customer.Name, &customer.LegalName, &customer.Email, &customer.Phone, &address, &customer.CreatedBy, &customer.CreatedAt, &customer.UpdatedAt, &customer.ArchivedAt,
				&branch.ID, &branch.TenantID, &branch.FirmTenantID, &branch.CustomerID, &branch.BranchCode, &branch.IsActive, &branch.CreditLimit, &branch.PaymentTermsDays, &branch.ReceivableAccountID, &branch.CreatedAt, &branch.UpdatedAt); err != nil {
				return err
			}
			if err := json.Unmarshal(address, &customer.Address); err != nil {
				return err
			}
			customer.Branch = branch
			customers = append(customers, customer)
		}
		return rows.Err()
	})
	return customers, err
}
