package service

import (
	"fmt"
	"strings"

	"github.com/shopspring/decimal"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
)

var hundred = decimal.NewFromInt(100)

// ComputeInvoiceTotals computes the discounted, taxed totals for a new invoice.
// maxDiscountPercent caps the effective discount of every line and the invoice,
// whichever way the discount was entered (percentage or fixed amount).
func ComputeInvoiceTotals(in models.CreateInvoiceInput, maxDiscountPercent decimal.Decimal) (models.InvoiceTotals, error) {
	n := len(in.Lines)
	out := models.InvoiceTotals{
		LineTotals: make([]string, n), LineTaxes: make([]string, n),
		LineDiscounts: make([]string, n), LineDiscountTypes: make([]string, n),
		LineDiscountPercents: make([]string, n),
	}
	linePct := make([]decimal.Decimal, n)
	lineType := make([]string, n)
	lineRate := make([]decimal.Decimal, n)
	lineGross := make([]decimal.Decimal, n)
	lineNet := make([]decimal.Decimal, n)
	netSum := decimal.Zero

	for i, line := range in.Lines {
		if strings.TrimSpace(line.Description) == "" {
			return out, models.ErrInvalidInvoice
		}
		qty, err := decimal.NewFromString(strings.TrimSpace(line.Quantity))
		if err != nil || !qty.IsPositive() {
			return out, models.ErrInvalidInvoice
		}
		price, err := decimal.NewFromString(strings.TrimSpace(line.UnitPrice))
		if err != nil || price.IsNegative() {
			return out, models.ErrInvalidInvoice
		}
		rate := decimal.Zero
		if strings.TrimSpace(line.TaxRate) != "" {
			if rate, err = decimal.NewFromString(strings.TrimSpace(line.TaxRate)); err != nil || rate.IsNegative() {
				return out, models.ErrInvalidInvoice
			}
		}
		gross := qty.Mul(price).Round(2)
		dtype, err := normalizeDiscountType(line.DiscountType)
		if err != nil {
			return out, err
		}
		disc, err := resolveDiscount(dtype, line.DiscountAmount, line.DiscountPercent, gross)
		if err != nil {
			return out, err
		}
		pct := effectivePercent(disc, gross)
		if err := checkCap(pct, maxDiscountPercent); err != nil {
			return out, err
		}
		lineType[i], linePct[i], lineRate[i], lineGross[i] = dtype, pct, rate, gross
		lineNet[i] = gross.Sub(disc)
		netSum = netSum.Add(lineNet[i])
	}

	invoiceType, err := normalizeDiscountType(in.DiscountType)
	if err != nil {
		return out, err
	}
	invoiceDisc, err := resolveDiscount(invoiceType, in.DiscountAmount, in.DiscountPercent, netSum)
	if err != nil {
		return out, err
	}
	invoicePct := effectivePercent(invoiceDisc, netSum)
	if err := checkCap(invoicePct, maxDiscountPercent); err != nil {
		return out, err
	}

	shares := distributeProportional(lineNet, netSum, invoiceDisc, n)

	subtotal, tax, discount := decimal.Zero, decimal.Zero, decimal.Zero
	for i := range in.Lines {
		finalNet := lineNet[i].Sub(shares[i])
		if finalNet.IsNegative() {
			return out, models.ErrInvalidInvoice
		}
		lineDisc := lineGross[i].Sub(finalNet)
		lineTax := percentOf(finalNet, lineRate[i])
		subtotal = subtotal.Add(finalNet)
		tax = tax.Add(lineTax)
		discount = discount.Add(lineDisc)
		out.LineTotals[i] = finalNet.StringFixed(2)
		out.LineTaxes[i] = lineTax.StringFixed(2)
		out.LineDiscounts[i] = lineDisc.StringFixed(2)
		out.LineDiscountTypes[i] = lineType[i]
		out.LineDiscountPercents[i] = linePct[i].StringFixed(2)
	}
	out.Subtotal = subtotal.StringFixed(2)
	out.TaxAmount = tax.StringFixed(2)
	out.TotalAmount = subtotal.Add(tax).StringFixed(2)
	out.DiscountType = invoiceType
	out.DiscountAmount = discount.StringFixed(2)
	out.DiscountPercent = invoicePct.StringFixed(2)
	return out, nil
}

// normalizeDiscountType defaults an empty mode to "percent" and rejects anything else.
func normalizeDiscountType(raw string) (string, error) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "", models.DiscountTypePercent:
		return models.DiscountTypePercent, nil
	case models.DiscountTypeAmount:
		return models.DiscountTypeAmount, nil
	default:
		return "", models.ErrInvalidInvoice
	}
}

// resolveDiscount returns the discount for the given mode applied to base.
// Amount mode uses the fixed LKR value (capped at base); percent mode derives it
// from the percentage, mirroring the pre-existing behaviour.
func resolveDiscount(mode, amountRaw, percentRaw string, base decimal.Decimal) (decimal.Decimal, error) {
	if mode == models.DiscountTypeAmount {
		if strings.TrimSpace(amountRaw) == "" {
			return decimal.Zero, nil
		}
		amount, err := decimal.NewFromString(strings.TrimSpace(amountRaw))
		if err != nil || amount.IsNegative() {
			return decimal.Zero, models.ErrInvalidInvoice
		}
		amount = amount.Round(2)
		if base.IsPositive() && amount.GreaterThan(base) {
			return decimal.Zero, models.ErrInvalidInvoice
		}
		if !base.IsPositive() {
			return decimal.Zero, nil
		}
		return amount, nil
	}
	pct, err := parsePercent(percentRaw)
	if err != nil {
		return decimal.Zero, err
	}
	if !base.IsPositive() {
		return decimal.Zero, nil
	}
	return percentOf(base, pct), nil
}

// effectivePercent expresses a discount as a percentage of its base for cap checks.
func effectivePercent(disc, base decimal.Decimal) decimal.Decimal {
	if !disc.IsPositive() || !base.IsPositive() {
		return decimal.Zero
	}
	return disc.Mul(hundred).Div(base).Round(2)
}

func parsePercent(raw string) (decimal.Decimal, error) {
	if strings.TrimSpace(raw) == "" {
		return decimal.Zero, nil
	}
	pct, err := decimal.NewFromString(strings.TrimSpace(raw))
	if err != nil || pct.IsNegative() || pct.GreaterThan(hundred) {
		return decimal.Zero, models.ErrInvalidInvoice
	}
	return pct, nil
}

func checkCap(pct, cap decimal.Decimal) error {
	if pct.GreaterThan(cap) {
		return fmt.Errorf("%w: %s%% exceeds the business maximum of %s%%", ErrDiscountExceedsCap, pct.StringFixed(2), cap.StringFixed(2))
	}
	return nil
}

// percentOf returns round(value * pct / 100, 2).
func percentOf(value, pct decimal.Decimal) decimal.Decimal {
	if pct.IsZero() || !value.IsPositive() {
		return decimal.Zero
	}
	return value.Mul(pct).Div(hundred).Round(2)
}

// distributeProportional splits discount across lines in proportion to each
// line's net; all but the last are rounded, the last absorbs the residue.
func distributeProportional(nets []decimal.Decimal, sum, discount decimal.Decimal, n int) []decimal.Decimal {
	shares := make([]decimal.Decimal, n)
	if n == 0 || !discount.IsPositive() || !sum.IsPositive() {
		return shares
	}
	assigned := decimal.Zero
	for i := 0; i < n; i++ {
		if i == n-1 {
			shares[i] = discount.Sub(assigned)
			break
		}
		share := nets[i].Mul(discount).Div(sum).Round(2)
		if share.GreaterThan(nets[i]) {
			share = nets[i]
		}
		shares[i] = share
		assigned = assigned.Add(share)
	}
	if shares[n-1].IsNegative() {
		shares[n-1] = decimal.Zero
	}
	return shares
}
