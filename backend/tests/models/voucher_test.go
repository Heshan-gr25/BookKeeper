package models_test

import (
	"testing"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

func TestClassifyVoucher(t *testing.T) {
	tests := []struct {
		name  string
		lines []models.VoucherLine
		want  models.VoucherType
	}{
		{
			name: "cash inflow is a receipt",
			lines: []models.VoucherLine{
				voucherLine("cash", decimal.RequireFromString("1250.00"), decimal.Zero),
				voucherLine("", decimal.Zero, decimal.RequireFromString("1250.00")),
			},
			want: models.VoucherTypeReceipt,
		},
		{
			name: "bank outflow is a payment",
			lines: []models.VoucherLine{
				voucherLine("", decimal.RequireFromString("825.25"), decimal.Zero),
				voucherLine("bank", decimal.Zero, decimal.RequireFromString("825.25")),
			},
			want: models.VoucherTypePayment,
		},
		{
			name: "cash to bank movement is a transfer",
			lines: []models.VoucherLine{
				voucherLine("bank", decimal.RequireFromString("500.00"), decimal.Zero),
				voucherLine("cash", decimal.Zero, decimal.RequireFromString("500.00")),
			},
			want: models.VoucherTypeTransfer,
		},
		{
			name: "petty cash to cash movement is a transfer",
			lines: []models.VoucherLine{
				voucherLine("cash", decimal.RequireFromString("100.00"), decimal.Zero),
				voucherLine("petty_cash", decimal.Zero, decimal.RequireFromString("100.00")),
			},
			want: models.VoucherTypeTransfer,
		},
		{
			name: "non-cash journal is a journal voucher",
			lines: []models.VoucherLine{
				voucherLine("", decimal.RequireFromString("300.00"), decimal.Zero),
				voucherLine("", decimal.Zero, decimal.RequireFromString("300.00")),
			},
			want: models.VoucherTypeJournalVoucher,
		},
		{
			name: "mixed monetary movement is ambiguous",
			lines: []models.VoucherLine{
				voucherLine("cash", decimal.RequireFromString("500.00"), decimal.Zero),
				voucherLine("bank", decimal.Zero, decimal.RequireFromString("500.00")),
				voucherLine("", decimal.RequireFromString("20.00"), decimal.Zero),
				voucherLine("", decimal.Zero, decimal.RequireFromString("20.00")),
			},
			want: models.VoucherTypeJournalVoucher,
		},
		{
			name:  "no lines is a journal voucher",
			lines: nil,
			want:  models.VoucherTypeJournalVoucher,
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if got := models.ClassifyVoucher(test.lines); got != test.want {
				t.Fatalf("ClassifyVoucher() = %q, want %q", got, test.want)
			}
		})
	}

	t.Run("same monetary account on both sides is ambiguous", func(t *testing.T) {
		accountID := uuid.New()
		lines := []models.VoucherLine{
			{AccountID: accountID, AccountPurpose: "cash", Debit: decimal.RequireFromString("50.00")},
			{AccountID: accountID, AccountPurpose: "cash", Credit: decimal.RequireFromString("50.00")},
		}
		if got := models.ClassifyVoucher(lines); got != models.VoucherTypeJournalVoucher {
			t.Fatalf("ClassifyVoucher() = %q, want %q", got, models.VoucherTypeJournalVoucher)
		}
	})
}

func voucherLine(purpose string, debit, credit decimal.Decimal) models.VoucherLine {
	return models.VoucherLine{
		AccountID:      uuid.New(),
		AccountPurpose: purpose,
		Debit:          debit,
		Credit:         credit,
	}
}
