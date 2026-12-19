package models

import "github.com/google/uuid"

type Cheque struct {
	BankCode          string     `json:"bank_code"`
	BranchCode        string     `json:"branch_code"`
	BankAccountName   string     `json:"bank_account_name"`
	JournalState      string     `json:"journal_state"`
	ApprovalState     string     `json:"approval_state"`
	RejectionReason   string     `json:"rejection_reason"`
	ID                uuid.UUID  `json:"id"`
	InvoiceID         uuid.UUID  `json:"invoice_id"`
	CustomerID        uuid.UUID  `json:"customer_id"`
	InvoiceNumber     string     `json:"invoice_number"`
	CustomerName      string     `json:"customer_name"`
	ChequeNumber      string     `json:"cheque_number"`
	BankName          string     `json:"bank_name"`
	Amount            string     `json:"amount"`
	ReceivedDate      string     `json:"received_date"`
	ChequeDate        string     `json:"cheque_date"`
	DepositedDate     string     `json:"deposited_date"`
	ClearedDate       string     `json:"cleared_date"`
	BankAccountID     *uuid.UUID `json:"bank_account_id"`
	PaymentRequestID  *uuid.UUID `json:"payment_request_id"`
	JournalEntryID    *uuid.UUID `json:"journal_entry_id"`
	ReversalJournalID *uuid.UUID `json:"reversal_journal_id"`
	Status            string     `json:"status"`
	Notes             string     `json:"notes"`
}
type ReceiveChequeInput struct {
	BankCode     string    `json:"bank_code,omitempty"`
	BranchCode   string    `json:"branch_code,omitempty"`
	RequestID    uuid.UUID `json:"request_id"`
	InvoiceID    uuid.UUID `json:"invoice_id"`
	ChequeNumber string    `json:"cheque_number"`
	BankName     string    `json:"bank_name"`
	Amount       string    `json:"amount"`
	ReceivedDate string    `json:"received_date"`
	ChequeDate   string    `json:"cheque_date"`
	Notes        string    `json:"notes"`
}
type ChequeActionInput struct {
	RequestID     uuid.UUID `json:"request_id"`
	Date          string    `json:"date"`
	BankAccountID uuid.UUID `json:"bank_account_id"`
	Reason        string    `json:"reason"`
}
type ChequeSummary struct {
	View   string `json:"view"`
	Count  int    `json:"count"`
	Amount string `json:"amount"`
}
type ChequeList struct {
	Summary       []ChequeSummary `json:"summary"`
	Cheques       []Cheque        `json:"cheques"`
	Pagination    PageMeta        `json:"pagination"`
	PendingAmount string          `json:"pending_amount"`
}

type ChequeEvent struct {
	Before     *Cheque             `json:"before,omitempty"`
	After      *CorrectChequeInput `json:"after,omitempty"`
	ActorEmail string              `json:"actor_email"`
	RecordedAt string              `json:"recorded_at"`
	ID         uuid.UUID           `json:"id"`
	Action     string              `json:"action"`
	Date       string              `json:"date"`
	Reason     string              `json:"reason"`
	ActorID    uuid.UUID           `json:"actor_id"`
	JournalID  *uuid.UUID          `json:"journal_entry_id"`
}
type ChequeEventList struct {
	Events     []ChequeEvent `json:"events"`
	Pagination PageMeta      `json:"pagination"`
}

type CorrectChequeInput struct {
	BankCode     string    `json:"bank_code,omitempty"`
	BranchCode   string    `json:"branch_code,omitempty"`
	RequestID    uuid.UUID `json:"request_id"`
	ChequeNumber string    `json:"cheque_number"`
	BankName     string    `json:"bank_name"`
	ReceivedDate string    `json:"received_date"`
	ChequeDate   string    `json:"cheque_date"`
	Notes        string    `json:"notes"`
	Reason       string    `json:"reason"`
}
type ChequeEvidence struct {
	ID         uuid.UUID `json:"id"`
	Name       string    `json:"name"`
	MediaType  string    `json:"media_type"`
	Kind       string    `json:"kind"`
	Size       int       `json:"size"`
	CreatedAt  string    `json:"created_at"`
	ActorEmail string    `json:"actor_email"`
	StorageKey string    `json:"-"`
}
