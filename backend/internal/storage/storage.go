// Package storage persists uploaded files such as subscription payment receipts.
package storage

import (
	"context"
	"errors"
	"io"
	"os"
	"path/filepath"
)

// ErrNotFound is returned when a stored object does not exist.
var ErrNotFound = errors.New("storage: object not found")

// ReceiptStore stores and retrieves uploaded receipt files.
type ReceiptStore interface {
	Save(ctx context.Context, filename string, src io.Reader) (string, error)
	Open(ctx context.Context, filename string) (io.ReadCloser, error)
}

// LocalReceiptStore keeps receipts on the local filesystem and serves them
// from urlPrefix. It is suitable for single-node deployments and development.
type LocalReceiptStore struct {
	baseDir   string
	urlPrefix string
}

// NewLocalReceiptStore creates a filesystem-backed receipt store.
func NewLocalReceiptStore(baseDir, urlPrefix string) *LocalReceiptStore {
	return &LocalReceiptStore{baseDir: baseDir, urlPrefix: urlPrefix}
}

// Save writes src under baseDir and returns the public URL for the file.
func (s *LocalReceiptStore) Save(ctx context.Context, filename string, src io.Reader) (string, error) {
	if err := ctx.Err(); err != nil {
		return "", err
	}
	clean := filepath.Base(filename)
	if clean == "." || clean == string(filepath.Separator) || clean == "" {
		return "", errors.New("storage: invalid filename")
	}
	if err := os.MkdirAll(s.baseDir, 0o750); err != nil {
		return "", err
	}

	dst := filepath.Join(s.baseDir, clean)
	file, err := os.OpenFile(dst, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o640)
	if err != nil {
		return "", err
	}
	if _, err := io.Copy(file, src); err != nil {
		_ = file.Close()
		_ = os.Remove(dst)
		return "", err
	}
	if err := file.Close(); err != nil {
		_ = os.Remove(dst)
		return "", err
	}
	return s.urlPrefix + clean, nil
}

// Open returns the stored file for the given filename.
func (s *LocalReceiptStore) Open(ctx context.Context, filename string) (io.ReadCloser, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	file, err := os.Open(filepath.Join(s.baseDir, filepath.Base(filename)))
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	return file, nil
}
