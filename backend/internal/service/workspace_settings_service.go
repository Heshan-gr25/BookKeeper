package service

import (
	"context"
	"strings"

	"github.com/google/uuid"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
)

// WorkspaceSettingsPayload represents the structured settings editable across Firm, Business, and Branch levels.
type WorkspaceSettingsPayload struct {
	TenantName                     string `json:"tenant_name"`
	ShortCode                      string `json:"short_code"`
	LegalName                      string `json:"legal_name"`
	TaxID                          string `json:"tax_id"`
	Email                          string `json:"email"`
	Phone                          string `json:"phone"`
	Address                        string `json:"address"`
	City                           string `json:"city"`
	Country                        string `json:"country"`
	BaseCurrency                   string `json:"base_currency"`
	FiscalYearStartMonth           int    `json:"fiscal_year_start_month"`
	DefaultPaymentTermsDays        int    `json:"default_payment_terms_days"`
	InvoiceFooterNote              string `json:"invoice_footer_note"`
	BankPaymentInstructions        string `json:"bank_payment_instructions"`
	ShowTaxIDOnInvoices            bool   `json:"show_tax_id_on_invoices"`
	DailyCloseReminderTime         string `json:"daily_close_reminder_time"`
	LowCashAlertThresholdLKR       string `json:"low_cash_alert_threshold_lkr"`
	RequireReceiptForExpenses      bool   `json:"require_receipt_for_expenses"`
}

// WorkspaceSettingsResponse is returned by GET and PUT /api/v1/workspace/settings.
type WorkspaceSettingsResponse struct {
	TenantID   uuid.UUID                `json:"tenant_id"`
	TenantType string                   `json:"tenant_type"`
	TenantName string                   `json:"tenant_name"`
	Domain     string                   `json:"domain"`
	Settings   WorkspaceSettingsPayload `json:"settings"`
}

func hydrateWorkspaceSettings(rec *repository.WorkspaceSettingsRecord) WorkspaceSettingsResponse {
	m := rec.Settings
	strVal := func(key, fallback string) string {
		if v, ok := m[key].(string); ok && strings.TrimSpace(v) != "" {
			return v
		}
		return fallback
	}
	intVal := func(key string, fallback int) int {
		if v, ok := m[key].(float64); ok {
			return int(v)
		}
		if v, ok := m[key].(int); ok {
			return v
		}
		return fallback
	}
	boolVal := func(key string, fallback bool) bool {
		if v, ok := m[key].(bool); ok {
			return v
		}
		return fallback
	}

	return WorkspaceSettingsResponse{
		TenantID:   rec.TenantID,
		TenantType: rec.TenantType,
		TenantName: rec.TenantName,
		Domain:     rec.Domain,
		Settings: WorkspaceSettingsPayload{
			TenantName:                rec.TenantName,
			ShortCode:                 strVal("short_code", ""),
			LegalName:                 strVal("legal_name", rec.TenantName),
			TaxID:                     strVal("tax_id", ""),
			Email:                     strVal("email", ""),
			Phone:                     strVal("phone", ""),
			Address:                   strVal("address", ""),
			City:                      strVal("city", ""),
			Country:                   strVal("country", "Sri Lanka"),
			BaseCurrency:              strVal("base_currency", "LKR"),
			FiscalYearStartMonth:      intVal("fiscal_year_start_month", 4),
			DefaultPaymentTermsDays:   intVal("default_payment_terms_days", 14),
			InvoiceFooterNote:         strVal("invoice_footer_note", "Thank you for your business."),
			BankPaymentInstructions:   strVal("bank_payment_instructions", ""),
			ShowTaxIDOnInvoices:       boolVal("show_tax_id_on_invoices", true),
			DailyCloseReminderTime:    strVal("daily_close_reminder_time", "18:00"),
			LowCashAlertThresholdLKR:  strVal("low_cash_alert_threshold_lkr", "25000.00"),
			RequireReceiptForExpenses: boolVal("require_receipt_for_expenses", true),
		},
	}
}

func (s *WorkspaceService) GetWorkspaceSettings(
	ctx context.Context,
	tenantID uuid.UUID,
) (*WorkspaceSettingsResponse, error) {
	rec, err := s.repo.GetWorkspaceSettings(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	res := hydrateWorkspaceSettings(rec)
	return &res, nil
}

func (s *WorkspaceService) UpdateWorkspaceSettings(
	ctx context.Context,
	tenantID uuid.UUID,
	in WorkspaceSettingsPayload,
) (*WorkspaceSettingsResponse, error) {
	newName := strings.TrimSpace(in.TenantName)
	shortCode := strings.ToUpper(strings.TrimSpace(in.ShortCode))
	if len(shortCode) > 6 {
		shortCode = shortCode[:6]
	}
	fiscalMonth := in.FiscalYearStartMonth
	if fiscalMonth < 1 || fiscalMonth > 12 {
		fiscalMonth = 4
	}
	paymentTerms := in.DefaultPaymentTermsDays
	if paymentTerms < 0 || paymentTerms > 365 {
		paymentTerms = 14
	}
	currency := strings.ToUpper(strings.TrimSpace(in.BaseCurrency))
	if currency == "" {
		currency = "LKR"
	}

	patch := map[string]interface{}{
		"short_code":                   shortCode,
		"legal_name":                   strings.TrimSpace(in.LegalName),
		"tax_id":                       strings.TrimSpace(in.TaxID),
		"email":                        strings.TrimSpace(in.Email),
		"phone":                        strings.TrimSpace(in.Phone),
		"address":                      strings.TrimSpace(in.Address),
		"city":                         strings.TrimSpace(in.City),
		"country":                      strings.TrimSpace(in.Country),
		"base_currency":                currency,
		"fiscal_year_start_month":      fiscalMonth,
		"default_payment_terms_days":   paymentTerms,
		"invoice_footer_note":          strings.TrimSpace(in.InvoiceFooterNote),
		"bank_payment_instructions":    strings.TrimSpace(in.BankPaymentInstructions),
		"show_tax_id_on_invoices":      in.ShowTaxIDOnInvoices,
		"daily_close_reminder_time":    strings.TrimSpace(in.DailyCloseReminderTime),
		"low_cash_alert_threshold_lkr": strings.TrimSpace(in.LowCashAlertThresholdLKR),
		"require_receipt_for_expenses": in.RequireReceiptForExpenses,
	}

	rec, err := s.repo.UpdateWorkspaceSettings(ctx, tenantID, newName, patch)
	if err != nil {
		return nil, err
	}
	res := hydrateWorkspaceSettings(rec)
	return &res, nil
}
