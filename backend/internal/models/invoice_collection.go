package models

type InvoiceCollection struct {
	ID             string                 `json:"id"`
	JournalEntryID string                 `json:"journal_entry_id"`
	PaymentDate    string                 `json:"payment_date"`
	Amount         string                 `json:"amount"`
	PaymentMethod  string                 `json:"payment_method"`
	Reference      string                 `json:"reference"`
	Notes          string                 `json:"notes"`
	Status         string                 `json:"status"`
	JournalState   string                 `json:"journal_state"`
	Tenders        []InvoicePaymentTender `json:"tenders,omitempty"`
}
