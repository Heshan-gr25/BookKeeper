package utils

import (
	"bytes"
	"fmt"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/phpdave11/gofpdf"
	"strings"
)

func BuildChequePDF(ch models.Cheque, branch, kind string) ([]byte, error) {
	if kind != "receipt" && kind != "deposit" {
		return nil, fmt.Errorf("invalid cheque document type")
	}
	if kind == "deposit" && ch.DepositedDate == "" {
		return nil, fmt.Errorf("cheque has not been deposited in this cycle")
	}
	pdf := gofpdf.New("P", "mm", "A4", "")
	pdf.SetMargins(18, 18, 18)
	pdf.SetAutoPageBreak(true, 18)
	pdf.AddUTF8FontFromBytes("ChequeUnicode", "", voucherUnicodeFont)
	pdf.AddPage()
	pdf.SetFont("ChequeUnicode", "", 18)
	title := "CHEQUE RECEIVED ACKNOWLEDGMENT"
	notice := "Acknowledges receipt of an instrument. This document does not confirm cleared funds."
	if kind == "deposit" {
		title = "CHEQUE DEPOSIT RECORD"
		notice = "Recorded deposit only. This is not a bank-issued deposit slip or proof of cleared funds."
	}
	pdf.MultiCell(174, 9, title, "", "L", false)
	pdf.Ln(3)
	pdf.SetFont("ChequeUnicode", "", 11)
	pdf.MultiCell(174, 6, branch, "", "L", false)
	pdf.Ln(6)
	fields := [][2]string{{"Cheque number", ch.ChequeNumber}, {"Issuing bank", ch.BankName}, {"Customer", ch.CustomerName}, {"Invoice", ch.InvoiceNumber}, {"Amount (LKR)", ch.Amount}, {"Received date", ch.ReceivedDate}, {"Cheque date", ch.ChequeDate}, {"Current status", strings.ReplaceAll(ch.Status, "_", " ")}}
	if ch.BankCode != "" {
		fields = append(fields, [2]string{"Issuing bank code", ch.BankCode})
	}
	if ch.BranchCode != "" {
		fields = append(fields, [2]string{"Issuing branch code", ch.BranchCode})
	}
	if kind == "deposit" {
		fields = append(fields, [2]string{"Deposited date", ch.DepositedDate}, [2]string{"Receiving bank account", ch.BankAccountName})
	}
	for _, field := range fields {
		pdf.MultiCell(174, 7, field[0]+": "+field[1], "", "L", false)
	}
	if ch.Notes != "" {
		pdf.Ln(5)
		pdf.MultiCell(174, 6, "Notes: "+ch.Notes, "", "L", false)
	}
	pdf.Ln(10)
	pdf.MultiCell(174, 6, notice, "", "L", false)
	pdf.Ln(5)
	pdf.SetFont("ChequeUnicode", "", 8)
	pdf.MultiCell(174, 5, "Bookkeeper record ID: "+ch.ID.String(), "", "L", false)
	var output bytes.Buffer
	err := pdf.Output(&output)
	return output.Bytes(), err
}
