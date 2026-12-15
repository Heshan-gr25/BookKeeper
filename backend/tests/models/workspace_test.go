package models_test

import (
	"net/url"
	"testing"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
)

func TestParsePageParamsDefaultsAndClamping(t *testing.T) {
	p := models.ParsePageParams(url.Values{
		"search": {"  cash  "},
		"status": {" posted "},
	})
	if p.Limit != models.DefaultPageLimit {
		t.Fatalf("expected default limit %d, got %d", models.DefaultPageLimit, p.Limit)
	}
	if p.Offset != 0 {
		t.Fatalf("expected default offset 0, got %d", p.Offset)
	}
	if p.Search != "cash" || p.Status != "posted" {
		t.Fatalf("expected trimmed search/status, got %q / %q", p.Search, p.Status)
	}

	clamped := models.ParsePageParams(url.Values{
		"limit":  {"9999"},
		"offset": {"-25"},
	})
	if clamped.Limit != models.MaxPageLimit {
		t.Fatalf("expected clamped limit %d, got %d", models.MaxPageLimit, clamped.Limit)
	}
	if clamped.Offset != 0 {
		t.Fatalf("expected negative offset clamped to 0, got %d", clamped.Offset)
	}
}

func TestNewPageMetaHasMore(t *testing.T) {
	meta := (models.PageParams{Limit: 25, Offset: 0}).Meta(60)
	if !meta.HasMore {
		t.Fatalf("expected HasMore=true when offset+limit < total")
	}
	lastPage := (models.PageParams{Limit: 25, Offset: 50}).Meta(60)
	if lastPage.HasMore {
		t.Fatalf("expected HasMore=false on last page")
	}
}
