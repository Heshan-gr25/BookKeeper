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
	Delete(ctx context.Context, filename string) error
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

func (s *LocalReceiptStore) Save(ctx context.Context, filename string, r io.Reader) (string, error) {
	if err := ctx.Err(); err != nil {
		return "", err
	}
	clean, err := sanitizeFilename(filename)
	if err != nil {
		return "", err
	}
	if err := os.MkdirAll(s.BaseDir, 0o750); err != nil {
		return "", fmt.Errorf("prepare receipt storage: %w", err)
	}
	if err := os.Chmod(s.BaseDir, 0o750); err != nil {
		return "", fmt.Errorf("set receipt storage permissions: %w", err)
	}
	path := filepath.Join(s.BaseDir, clean)
	dst, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o640)
	if err != nil {
		return "", fmt.Errorf("create receipt file: %w", err)
	}

	buf := make([]byte, 32*1024)
	for {
		if err := ctx.Err(); err != nil {
			_ = dst.Close()
			_ = os.Remove(path)
			return "", err
		}

		n, readErr := r.Read(buf)
		if err := ctx.Err(); err != nil {
			_ = dst.Close()
			_ = os.Remove(path)
			return "", err
		}
		if n > 0 {
			written, writeErr := dst.Write(buf[:n])
			if writeErr != nil {
				_ = dst.Close()
				_ = os.Remove(path)
				return "", fmt.Errorf("write receipt file: %w", writeErr)
			}
			if written != n {
				_ = dst.Close()
				_ = os.Remove(path)
				return "", fmt.Errorf("write receipt file: %w", io.ErrShortWrite)
			}
			if err := ctx.Err(); err != nil {
				_ = dst.Close()
				_ = os.Remove(path)
				return "", err
			}
		}
		if readErr != nil {
			if errors.Is(readErr, io.EOF) {
				break
			}
			_ = dst.Close()
			_ = os.Remove(path)
			return "", fmt.Errorf("write receipt file: %w", readErr)
		}
	}

	if err := ctx.Err(); err != nil {
		_ = dst.Close()
		_ = os.Remove(path)
		return "", err
	}
	if err := dst.Close(); err != nil {
		_ = os.Remove(path)
		return "", fmt.Errorf("close receipt file: %w", err)
	}
	return strings.TrimRight(s.URLPrefix, "/") + "/" + clean, nil
}

func (s *LocalReceiptStore) Open(ctx context.Context, filename string) (io.ReadCloser, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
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

func (s *LocalReceiptStore) Delete(ctx context.Context, filename string) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	clean, err := sanitizeFilename(filename)
	if err != nil {
		return err
	}
	if err := os.Remove(filepath.Join(s.BaseDir, clean)); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return ErrNotFound
		}
		return fmt.Errorf("delete receipt file: %w", err)
	}
	return nil
}
