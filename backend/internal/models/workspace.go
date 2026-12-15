package models

import "github.com/google/uuid"

// WorkspaceAccount is a read projection of an account plus its chart type.
type WorkspaceAccount struct {
	ID             uuid.UUID `json:"id"`
	Code           string    `json:"code"`
	Name           string    `json:"name"`
	Type           string    `json:"type"`
	OpeningBalance string    `json:"opening_balance"`
	IsActive       bool      `json:"is_active"`
}

// WorkspaceJournal is a read projection of a journal entry with its book and debit total.
type WorkspaceJournal struct {
	ID          uuid.UUID `json:"id"`
	Reference   string    `json:"reference"`
	Description string    `json:"description"`
	EntryDate   string    `json:"entry_date"`
	State       string    `json:"state"`
	BookType    string    `json:"book_type"`
	Amount      string    `json:"amount"`
}

// WorkspaceCustomer is a firm-level customer with branch terms and invoice exposure.
type WorkspaceCustomer struct {
	ID           uuid.UUID `json:"id"`
	Code         string    `json:"code"`
	Name         string    `json:"name"`
	Email        string    `json:"email"`
	Phone        string    `json:"phone"`
	CreditLimit  string    `json:"credit_limit"`
	OpenInvoices int       `json:"open_invoices"`
	Outstanding  string    `json:"outstanding"`
	IsActive     bool      `json:"is_active"`
}

// WorkspaceInvoice is a branch invoice with its derived outstanding balance.
type WorkspaceInvoice struct {
	ID            uuid.UUID `json:"id"`
	InvoiceNumber string    `json:"invoice_number"`
	CustomerName  string    `json:"customer_name"`
	InvoiceDate   string    `json:"invoice_date"`
	DueDate       string    `json:"due_date"`
	Status        string    `json:"status"`
	TotalAmount   string    `json:"total_amount"`
	PaidAmount    string    `json:"paid_amount"`
	Outstanding   string    `json:"outstanding"`
}

// WorkspaceTransaction is a branch transaction batch linked to its journal state and book.
type WorkspaceTransaction struct {
	ID              uuid.UUID `json:"id"`
	Reference       string    `json:"reference"`
	Description     string    `json:"description"`
	TransactionDate string    `json:"transaction_date"`
	BookType        string    `json:"book_type"`
	State           string    `json:"state"`
	Amount          string    `json:"amount"`
}
