package models

type FinancialOverview struct {
	TotalBilled  string `json:"total_billed"`
	TotalPaid    string `json:"total_paid"`
	InvoiceCount int    `json:"invoice_count"`
	Outstanding  string `json:"outstanding"`
}
