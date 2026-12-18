package models

import (
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

var cashOpeningAmount = regexp.MustCompile(`^\d{1,13}(\.\d{1,2})?$`)

func ColomboBusinessDate(now time.Time) string {
	return now.In(time.FixedZone("Asia/Colombo", 19800)).Format("2006-01-02")
}

func NormalizeCashOpeningDate(date string, now time.Time) (string, error) {
	date = strings.TrimSpace(date)
	if date == "" {
		date = ColomboBusinessDate(now)
	}
	parsed, err := time.Parse("2006-01-02", date)
	if err != nil || parsed.Format("2006-01-02") != date || date > ColomboBusinessDate(now) {
		return "", fmt.Errorf("opening date must be a valid business date no later than today")
	}
	return date, nil
}

type SubmitDailyCashOpeningInput struct {
	CanPostFunding  bool      `json:"-"`
	FundingAmount   string    `json:"funding_amount,omitempty"`
	FundingDate     string    `json:"funding_date,omitempty"`
	OpenDate        string    `json:"open_date"`
	Source          string    `json:"source,omitempty"`
	CashAccountID   uuid.UUID `json:"cash_account_id,omitempty"`
	SourceAccountID uuid.UUID `json:"source_account_id,omitempty"`
	CountedCash     string    `json:"counted_cash"`
	Notes           string    `json:"notes"`
}

func (in *SubmitDailyCashOpeningInput) Normalize(now time.Time) error {
	date, err := NormalizeCashOpeningDate(in.OpenDate, now)
	if err != nil {
		return err
	}
	amount := strings.TrimSpace(in.CountedCash)
	if !cashOpeningAmount.MatchString(amount) {
		return fmt.Errorf("enter a nonnegative cash amount with at most 13 whole digits and two decimal places")
	}
	value, err := decimal.NewFromString(amount)
	if err != nil {
		return err
	}
	if in.Source != "" && in.Source != "recorded" && in.Source != "opening" && in.Source != "transfer" {
		return fmt.Errorf("choose a valid opening cash source")
	}
	if in.Source == "opening" || in.Source == "transfer" {
		if in.FundingAmount == "" {
			in.FundingAmount = amount
		}
		funded, fundingErr := decimal.NewFromString(in.FundingAmount)
		if !cashOpeningAmount.MatchString(in.FundingAmount) || fundingErr != nil || !funded.IsPositive() || funded.GreaterThan(value) {
			return fmt.Errorf("funding must be positive and no greater than the cash counted")
		}
		in.FundingAmount = funded.StringFixed(2)
		if in.FundingDate == "" {
			in.FundingDate = date
		}
		fundingDate, dateErr := NormalizeCashOpeningDate(in.FundingDate, now)
		if dateErr != nil || fundingDate > date {
			return fmt.Errorf("funding date must be on or before the opening date")
		}
		in.FundingDate = fundingDate
		if !value.IsPositive() || in.CashAccountID == uuid.Nil || in.SourceAccountID == uuid.Nil || in.CashAccountID == in.SourceAccountID {
			return fmt.Errorf("choose different receiving and source accounts and a positive amount")
		}
	}
	in.OpenDate, in.CountedCash, in.Notes = date, value.StringFixed(2), strings.TrimSpace(in.Notes)
	if len(in.Notes) > 1000 {
		return fmt.Errorf("opening notes must not exceed 1000 bytes")
	}
	return nil
}

type DailyCashOpening struct {
	FundingJournalState string     `json:"funding_journal_state,omitempty"`
	FundingJournalID    *uuid.UUID `json:"funding_journal_id,omitempty"`
	ID                  uuid.UUID  `json:"id"`
	TenantID            uuid.UUID  `json:"tenant_id"`
	OpenDate            string     `json:"open_date"`
	ExpectedCash        string     `json:"expected_cash"`
	CountedCash         string     `json:"counted_cash"`
	Variance            string     `json:"variance"`
	Status              string     `json:"status"`
	Notes               string     `json:"notes"`
	OpenedBy            uuid.UUID  `json:"opened_by"`
	ReviewedBy          *uuid.UUID `json:"reviewed_by,omitempty"`
	CreatedAt           time.Time  `json:"created_at"`
	ReviewedAt          *time.Time `json:"reviewed_at,omitempty"`
}

type DailyCashOpeningSummary struct {
	LedgerCashBalance  string            `json:"ledger_cash_balance"`
	OpenDate           string            `json:"open_date"`
	ExpectedCash       string            `json:"expected_cash"`
	Current            *DailyCashOpening `json:"current,omitempty"`
	DayClosed          bool              `json:"day_closed"`
	HasPostedMovements bool              `json:"has_posted_movements"`
}
