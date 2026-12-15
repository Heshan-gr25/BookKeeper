package models_test

import (
	"testing"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
)

func TestParsePageParamsDefaultsAndClamping(t *testing.T) {
	p := models.ParsePageParams("", "", "  cash  ", " posted ")
	if p.Limit != models.DefaultPageLimit {
		t.Fatalf("expected default limit %d, got %d", models.DefaultPageLimit, p.Limit)
	}
	if p.Offset != 0 {
		t.Fatalf("expected default offset 0, got %d", p.Offset)
	}
	if p.Search != "cash" || p.Status != "posted" {
		t.Fatalf("expected trimmed search/status, got %q / %q", p.Search, p.Status)
	}

	clamped := models.ParsePageParams("9999", "-25", "", "")
	if clamped.Limit != models.MaxPageLimit {
		t.Fatalf("expected clamped limit %d, got %d", models.MaxPageLimit, clamped.Limit)
	}
	if clamped.Offset != 0 {
		t.Fatalf("expected negative offset clamped to 0, got %d", clamped.Offset)
	}
}

func TestNewPageMetaHasMore(t *testing.T) {
	meta := models.NewPageMeta(models.PageParams{Limit: 25, Offset: 0}, 60)
	if !meta.HasMore {
		t.Fatalf("expected HasMore=true when offset+limit < total")
	}
	lastPage := models.NewPageMeta(models.PageParams{Limit: 25, Offset: 50}, 60)
	if lastPage.HasMore {
		t.Fatalf("expected HasMore=false on last page")
	}
}
