package service_test

import (
	"bytes"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
	"image"
	"image/png"
	"testing"
)

func TestChequeEvidenceValidation(t *testing.T) {
	for _, data := range [][]byte{[]byte("<script>bad</script>"), bytes.Repeat([]byte("x"), (5<<20)+1), []byte("%PDF-1.4 truncated")} {
		if _, _, err := service.ValidateChequeEvidence(data); err == nil {
			t.Fatal("invalid file accepted")
		}
	}
	var valid bytes.Buffer
	_ = png.Encode(&valid, image.NewRGBA(image.Rect(0, 0, 2, 2)))
	if media, ext, err := service.ValidateChequeEvidence(valid.Bytes()); err != nil || media != "image/png" || ext != ".png" {
		t.Fatalf("valid PNG: %s %s %v", media, ext, err)
	}
	var large bytes.Buffer
	_ = png.Encode(&large, image.NewRGBA(image.Rect(0, 0, 4097, 1)))
	if _, _, err := service.ValidateChequeEvidence(large.Bytes()); err == nil {
		t.Fatal("extreme dimensions accepted")
	}
}
