//go:build aix || darwin || dragonfly || freebsd || linux || netbsd || openbsd || solaris

package storage_test

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/storage"
)

func TestSaveRestrictsExistingDirectoryModeOnUnix(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "receipts")
	if err := os.Mkdir(dir, 0o755); err != nil {
		t.Fatalf("Mkdir() error = %v", err)
	}
	if err := os.Chmod(dir, 0o755); err != nil {
		t.Fatalf("Chmod() setup error = %v", err)
	}

	store := storage.NewLocalReceiptStore(dir, "")
	if _, err := store.Save(context.Background(), "permissions.pdf", strings.NewReader("content")); err != nil {
		t.Fatalf("Save() error = %v", err)
	}
	info, err := os.Stat(dir)
	if err != nil {
		t.Fatalf("Stat() error = %v", err)
	}
	if got := info.Mode().Perm(); got != os.FileMode(0o750) {
		t.Fatalf("receipt directory mode = %#o, want %#o", got, os.FileMode(0o750))
	}
}
