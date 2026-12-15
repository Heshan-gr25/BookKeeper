package storage

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
)

// ErrNotFound is returned when a stored object does not exist.
var ErrNotFound = errors.New("object not found")

// ReceiptStore abstracts receipt persistence so local disk can be swapped for S3/R2
// without changing HTTP handlers or business logic.
type ReceiptStore interface {
	Save(ctx context.Context, filename string, r io.Reader) (publicURL string, err error)
	Open(ctx context.Context, filename string) (io.ReadCloser, error)
}

// LocalReceiptStore stores receipts in a configured local directory.
type LocalReceiptStore struct {
	BaseDir   string
	URLPrefix string
}

// NewLocalReceiptStore constructs a LocalReceiptStore rooted at baseDir.
func NewLocalReceiptStore(baseDir, urlPrefix string) *LocalReceiptStore {
	if strings.TrimSpace(baseDir) == "" {
		baseDir = filepath.Join("tmp", "receipts")
	}
	if strings.TrimSpace(urlPrefix) == "" {
		urlPrefix = "/api/v1/subscriptions/receipts/"
	}
	return &LocalReceiptStore{BaseDir: baseDir, URLPrefix: urlPrefix}
}

func sanitizeFilename(filename string) (string, error) {
	clean := filepath.Base(strings.TrimSpace(filename))
	if clean == "" || clean == "." || clean == "/" || strings.Contains(clean, "..") {
		return "", fmt.Errorf("invalid filename")
	}
	return clean, nil
}

func (s *LocalReceiptStore) Save(_ context.Context, filename string, r io.Reader) (string, error) {
	clean, err := sanitizeFilename(filename)
	if err != nil {
		return "", err
	}
	if err := os.MkdirAll(s.BaseDir, 0o755); err != nil {
		return "", fmt.Errorf("prepare receipt storage: %w", err)
	}
	dst, err := os.Create(filepath.Join(s.BaseDir, clean))
	if err != nil {
		return "", fmt.Errorf("create receipt file: %w", err)
	}
	defer dst.Close()

	if _, err := io.Copy(dst, r); err != nil {
		return "", fmt.Errorf("write receipt file: %w", err)
	}
	return strings.TrimRight(s.URLPrefix, "/") + "/" + clean, nil
}

func (s *LocalReceiptStore) Open(_ context.Context, filename string) (io.ReadCloser, error) {
	clean, err := sanitizeFilename(filename)
	if err != nil {
		return nil, err
	}
	f, err := os.Open(filepath.Join(s.BaseDir, clean))
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	return f, nil
}
