package models

import (
	"strconv"
	"strings"
)

const (
	DefaultPageLimit = 50
	MaxPageLimit     = 200
)

// PageParams holds sanitized pagination and filter inputs for list endpoints.
type PageParams struct {
	Limit  int
	Offset int
	Search string
	Status string
}

// PageMeta describes pagination metadata returned alongside list payloads.
type PageMeta struct {
	Limit   int  `json:"limit"`
	Offset  int  `json:"offset"`
	Total   int  `json:"total"`
	HasMore bool `json:"has_more"`
}

// ParsePageParams parses and clamps query parameters into safe PageParams.
func ParsePageParams(limitStr, offsetStr, search, status string) PageParams {
	limit := DefaultPageLimit
	if v, err := strconv.Atoi(strings.TrimSpace(limitStr)); err == nil && v > 0 {
		limit = v
	}
	if limit > MaxPageLimit {
		limit = MaxPageLimit
	}

	offset := 0
	if v, err := strconv.Atoi(strings.TrimSpace(offsetStr)); err == nil && v >= 0 {
		offset = v
	}

	return PageParams{
		Limit:  limit,
		Offset: offset,
		Search: strings.TrimSpace(search),
		Status: strings.TrimSpace(status),
	}
}

// NewPageMeta constructs PageMeta from params and total count.
func NewPageMeta(p PageParams, total int) PageMeta {
	return PageMeta{
		Limit:   p.Limit,
		Offset:  p.Offset,
		Total:   total,
		HasMore: p.Offset+p.Limit < total,
	}
}

type WorkspaceAccount struct {
	ID             string `json:"id"`
	Code           string `json:"code"`
	Name           string `json:"name"`
	Type           string `json:"type"`
	OpeningBalance string `json:"opening_balance"`
	IsActive       bool   `json:"is_active"`
}

type WorkspaceJournal struct {
	ID          string `json:"id"`
	Reference   string `json:"reference"`
	Description string `json:"description"`
	EntryDate   string `json:"entry_date"`
	State       string `json:"state"`
	BookType    string `json:"book_type"`
	Amount      string `json:"amount"`
}

type WorkspaceCustomer struct {
	ID           string `json:"id"`
	Code         string `json:"code"`
	Name         string `json:"name"`
	Email        string `json:"email"`
	Phone        string `json:"phone"`
	CreditLimit  string `json:"credit_limit"`
	OpenInvoices int    `json:"open_invoices"`
	Outstanding  string `json:"outstanding"`
	IsActive     bool   `json:"is_active"`
}

type WorkspaceInvoice struct {
	ID            string `json:"id"`
	InvoiceNumber string `json:"invoice_number"`
	CustomerName  string `json:"customer_name"`
	InvoiceDate   string `json:"invoice_date"`
	DueDate       string `json:"due_date"`
	Status        string `json:"status"`
	TotalAmount   string `json:"total_amount"`
	PaidAmount    string `json:"paid_amount"`
	Outstanding   string `json:"outstanding"`
}

type WorkspaceTransaction struct {
	ID              string `json:"id"`
	Reference       string `json:"reference"`
	Description     string `json:"description"`
	TransactionDate string `json:"transaction_date"`
	BookType        string `json:"book_type"`
	State           string `json:"state"`
	Amount          string `json:"amount"`
}
