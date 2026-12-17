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
	OpenDate    string `json:"open_date"`
	CountedCash string `json:"counted_cash"`
	Notes       string `json:"notes"`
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
	in.OpenDate, in.CountedCash, in.Notes = date, value.StringFixed(2), strings.TrimSpace(in.Notes)
	if len(in.Notes) > 1000 {
		return fmt.Errorf("opening notes must not exceed 1000 bytes")
	}
	return nil
}

type DailyCashOpening struct {
	ID           uuid.UUID  `json:"id"`
	TenantID     uuid.UUID  `json:"tenant_id"`
	OpenDate     string     `json:"open_date"`
	ExpectedCash string     `json:"expected_cash"`
	CountedCash  string     `json:"counted_cash"`
	Variance     string     `json:"variance"`
	Status       string     `json:"status"`
	Notes        string     `json:"notes"`
	OpenedBy     uuid.UUID  `json:"opened_by"`
	ReviewedBy   *uuid.UUID `json:"reviewed_by,omitempty"`
	CreatedAt    time.Time  `json:"created_at"`
	ReviewedAt   *time.Time `json:"reviewed_at,omitempty"`
}

type DailyCashOpeningSummary struct {
	OpenDate           string            `json:"open_date"`
	ExpectedCash       string            `json:"expected_cash"`
	Current            *DailyCashOpening `json:"current,omitempty"`
	DayClosed          bool              `json:"day_closed"`
	HasPostedMovements bool              `json:"has_posted_movements"`
}
