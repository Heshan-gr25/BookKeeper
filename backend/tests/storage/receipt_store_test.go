package storage_test

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/storage"
)

func TestSaveRejectsExistingFilename(t *testing.T) {
	dir := t.TempDir()
	store := storage.NewLocalReceiptStore(dir, "")

	if _, err := store.Save(context.Background(), "receipt.pdf", strings.NewReader("first")); err != nil {
		t.Fatalf("first Save() error = %v", err)
	}
	if _, err := store.Save(context.Background(), "receipt.pdf", strings.NewReader("replacement")); !errors.Is(err, os.ErrExist) {
		t.Fatalf("second Save() error = %v, want os.ErrExist", err)
	}

	got, err := os.ReadFile(filepath.Join(dir, "receipt.pdf"))
	if err != nil {
		t.Fatalf("ReadFile() error = %v", err)
	}
	if string(got) != "first" {
		t.Fatalf("existing receipt = %q, want %q", string(got), "first")
	}
}

func TestSaveReaderErrorRemovesPartialFile(t *testing.T) {
	dir := t.TempDir()
	store := storage.NewLocalReceiptStore(dir, "")
	wantErr := errors.New("source read failed")
	reader := &errorAfterDataReader{data: []byte("partial"), err: wantErr}

	if _, err := store.Save(context.Background(), "broken.pdf", reader); !errors.Is(err, wantErr) {
		t.Fatalf("Save() error = %v, want %v", err, wantErr)
	}
	if _, err := os.Stat(filepath.Join(dir, "broken.pdf")); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("partial file stat error = %v, want os.ErrNotExist", err)
	}
}

func TestSavePreCancelledContextLeavesNoFile(t *testing.T) {
	dir := t.TempDir()
	store := storage.NewLocalReceiptStore(dir, "")
	ctx, cancel := context.WithCancel(context.Background())
	cancel()

	if _, err := store.Save(ctx, "cancelled.pdf", strings.NewReader("content")); !errors.Is(err, context.Canceled) {
		t.Fatalf("Save() error = %v, want context.Canceled", err)
	}
	if _, err := os.Stat(filepath.Join(dir, "cancelled.pdf")); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("cancelled file stat error = %v, want os.ErrNotExist", err)
	}
}

func TestSaveCancellationDuringCopyLeavesNoFile(t *testing.T) {
	dir := t.TempDir()
	store := storage.NewLocalReceiptStore(dir, "")
	ctx, cancel := context.WithCancel(context.Background())
	reader := &cancelOnReadReader{cancel: cancel, data: []byte("partial")}

	if _, err := store.Save(ctx, "cancelled-during-copy.pdf", reader); !errors.Is(err, context.Canceled) {
		t.Fatalf("Save() error = %v, want context.Canceled", err)
	}
	if _, err := os.Stat(filepath.Join(dir, "cancelled-during-copy.pdf")); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("cancelled file stat error = %v, want os.ErrNotExist", err)
	}
}

func TestOpenCancelledContext(t *testing.T) {
	dir := t.TempDir()
	store := storage.NewLocalReceiptStore(dir, "")
	ctx, cancel := context.WithCancel(context.Background())
	cancel()

	if _, err := store.Open(ctx, "anything.pdf"); !errors.Is(err, context.Canceled) {
		t.Fatalf("Open() error = %v, want context.Canceled", err)
	}
}

func TestReceiptStoreDeleteRemovesSafeObject(t *testing.T) {
	dir := t.TempDir()
	store := storage.NewLocalReceiptStore(dir, "")
	if _, err := store.Save(context.Background(), "logo.png", strings.NewReader("logo")); err != nil {
		t.Fatalf("Save() error = %v", err)
	}

	if err := store.Delete(context.Background(), "logo.png"); err != nil {
		t.Fatalf("Delete() error = %v", err)
	}
	if _, err := os.Stat(filepath.Join(dir, "logo.png")); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("deleted object stat error = %v, want os.ErrNotExist", err)
	}
	if err := store.Delete(context.Background(), "logo.png"); !errors.Is(err, storage.ErrNotFound) {
		t.Fatalf("Delete() missing object error = %v, want storage.ErrNotFound", err)
	}
}

func TestReceiptStoreDeleteCannotEscapeStorageRoot(t *testing.T) {
	dir := t.TempDir()
	store := storage.NewLocalReceiptStore(dir, "")
	outside := filepath.Join(t.TempDir(), "outside.png")
	if err := os.WriteFile(outside, []byte("outside"), 0o600); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}

	if err := store.Delete(context.Background(), "..\\outside.png"); !errors.Is(err, storage.ErrNotFound) {
		t.Fatalf("Delete() traversal error = %v, want storage.ErrNotFound", err)
	}
	if _, err := os.Stat(outside); err != nil {
		t.Fatalf("outside object was affected: %v", err)
	}
}

func TestSaveUsesPrivateFileModeOnUnix(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("filesystem permission bits are not enforced equivalently on Windows")
	}
	dir := t.TempDir()
	store := storage.NewLocalReceiptStore(dir, "")

	if _, err := store.Save(context.Background(), "permissions.pdf", strings.NewReader("content")); err != nil {
		t.Fatalf("Save() error = %v", err)
	}
	info, err := os.Stat(filepath.Join(dir, "permissions.pdf"))
	if err != nil {
		t.Fatalf("Stat() error = %v", err)
	}
	if got := info.Mode().Perm(); got != os.FileMode(0o640) {
		t.Fatalf("receipt mode = %#o, want %#o", got, os.FileMode(0o640))
	}
}

type errorAfterDataReader struct {
	data []byte
	err  error
	read bool
}

func (r *errorAfterDataReader) Read(p []byte) (int, error) {
	if !r.read {
		r.read = true
		return copy(p, r.data), nil
	}
	return 0, r.err
}

type cancelOnReadReader struct {
	cancel context.CancelFunc
	data   []byte
	read   bool
}

func (r *cancelOnReadReader) Read(p []byte) (int, error) {
	if !r.read {
		r.read = true
		return copy(p, r.data), nil
	}
	r.cancel()
	return 0, nil
}
