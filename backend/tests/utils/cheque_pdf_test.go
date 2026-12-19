package utils_test

import (
	"bytes"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/utils"
	"github.com/google/uuid"
	"strings"
	"testing"
)

func TestChequeDocumentsAreInstrumentAcknowledgments(t *testing.T) {
	ch := models.Cheque{ID: uuid.New(), ChequeNumber: "CH-001", Amount: "60.00", Status: "received"}
	pdf, err := utils.BuildChequePDF(ch, "Test branch", "receipt")
	if err != nil || !bytes.HasPrefix(pdf, []byte("%PDF-")) {
		t.Fatalf("receipt: %v", err)
	}
	content := voucherPDFStreamContents(t, pdf)
	var notice strings.Builder
	for _, character := range "This document does not confirm cleared funds." {
		notice.WriteByte(0)
		notice.WriteByte(byte(character))
	}
	if !strings.Contains(content, notice.String()) {
		t.Fatal("acknowledgment does not visibly disclaim cleared funds")
	}
	if _, err := utils.BuildChequePDF(ch, "Test branch", "deposit"); err == nil {
		t.Fatal("undeposited cheque generated deposit record")
	}
	ch.DepositedDate = "2026-12-19"
	if _, err := utils.BuildChequePDF(ch, "Test branch", "deposit"); err != nil {
		t.Fatal(err)
	}
}
