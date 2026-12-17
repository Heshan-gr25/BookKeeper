package models

import (
	"errors"
	"github.com/shopspring/decimal"
	"regexp"
	"strings"
)

var optionalCreditAmount = regexp.MustCompile(`^\d{1,13}(\.\d{1,2})?$`)

func NormalizeOptionalCreditLimit(value string) (string, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return "", nil
	}
	if !optionalCreditAmount.MatchString(value) {
		return "", errors.New("credit limit must be blank or a nonnegative amount with up to two decimal places")
	}
	amount, err := decimal.NewFromString(value)
	if err != nil {
		return "", err
	}
	return amount.StringFixed(2), nil
}
