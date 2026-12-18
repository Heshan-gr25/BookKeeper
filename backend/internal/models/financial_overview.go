package models

type FinancialOverview struct {
	PendingCheques string `json:"pending_cheques"`
	TotalBilled    string `json:"total_billed"`
	TotalPaid      string `json:"total_paid"`
	InvoiceCount   int    `json:"invoice_count"`
	Outstanding    string `json:"outstanding"`
}
