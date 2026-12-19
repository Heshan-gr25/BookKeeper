package models

import (
	"net/url"
	"strconv"
	"strings"
)

const (
	// DefaultPageLimit is used when a list request omits ?limit.
	DefaultPageLimit = 50
	// MaxPageLimit caps page sizes so a single request cannot scan an unbounded table.
	MaxPageLimit = 200
)

// PageParams carries the shared limit/offset/search/status filters accepted by list endpoints.
type PageParams struct {
	FromDate    string
	ToDate      string
	View        string
	Collectible bool
	Purpose     string
	InvoiceID   string
	CustomerID  string
	SupplierID  string
	BookScope   string `json:"-"` // Set by the handler after role and permission checks.
	Limit       int
	Offset      int
	Search      string
	Status      string
}

// PageMeta is returned alongside every paginated list response.
type PageMeta struct {
	Limit   int  `json:"limit"`
	Offset  int  `json:"offset"`
	Total   int  `json:"total"`
	HasMore bool `json:"has_more"`
}

// ParsePageParams normalises the common pagination and filter query parameters.
func ParsePageParams(query url.Values) PageParams {
	params := PageParams{Limit: DefaultPageLimit}

	if raw := strings.TrimSpace(query.Get("limit")); raw != "" {
		if value, err := strconv.Atoi(raw); err == nil && value > 0 {
			params.Limit = value
		}
	}
	if params.Limit > MaxPageLimit {
		params.Limit = MaxPageLimit
	}
	if raw := strings.TrimSpace(query.Get("offset")); raw != "" {
		if value, err := strconv.Atoi(raw); err == nil && value >= 0 {
			params.Offset = value
		}
	}

	params.FromDate = strings.TrimSpace(query.Get("from_date"))
	params.ToDate = strings.TrimSpace(query.Get("to_date"))
	params.View = strings.TrimSpace(query.Get("view"))
	params.Collectible = query.Get("collectible") == "true"
	params.Purpose = strings.TrimSpace(query.Get("purpose"))
	params.InvoiceID = strings.TrimSpace(query.Get("invoice_id"))
	params.CustomerID = strings.TrimSpace(query.Get("customer_id"))
	params.SupplierID = strings.TrimSpace(query.Get("supplier_id"))
	params.Search = strings.TrimSpace(query.Get("search"))
	params.Status = strings.ToLower(strings.TrimSpace(query.Get("status")))
	return params
}

// Meta builds the response metadata for a total row count.
func (p PageParams) Meta(total int) PageMeta {
	return PageMeta{
		Limit:   p.Limit,
		Offset:  p.Offset,
		Total:   total,
		HasMore: p.Offset+p.Limit < total,
	}
}
