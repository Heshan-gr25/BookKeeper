package service_test

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"io"
	"strings"
	"testing"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/storage"
	"github.com/google/uuid"
)

type workspaceLogoRepositoryStub struct {
	keys       map[uuid.UUID]string
	getErr     error
	setErr     error
	lastTenant uuid.UUID
}

func (r *workspaceLogoRepositoryStub) GetWorkspaceLogoKey(_ context.Context, tenantID uuid.UUID) (string, error) {
	r.lastTenant = tenantID
	if r.getErr != nil {
		return "", r.getErr
	}
	if key := r.keys[tenantID]; key != "" {
		return key, nil
	}
	return "", service.ErrWorkspaceLogoNotFound
}

func (r *workspaceLogoRepositoryStub) SetWorkspaceLogoKey(_ context.Context, tenantID uuid.UUID, key string) error {
	r.lastTenant = tenantID
	if r.setErr != nil {
		return r.setErr
	}
	if r.keys == nil {
		r.keys = make(map[uuid.UUID]string)
	}
	r.keys[tenantID] = key
	return nil
}

type workspaceLogoStoreStub struct {
	files    map[string][]byte
	openKeys []string
}

func (s *workspaceLogoStoreStub) Save(_ context.Context, filename string, reader io.Reader) (string, error) {
	data, err := io.ReadAll(reader)
	if err != nil {
		return "", err
	}
	if s.files == nil {
		s.files = make(map[string][]byte)
	}
	if _, exists := s.files[filename]; exists {
		return "", fmt.Errorf("object already exists")
	}
	s.files[filename] = data
	return "/unused/" + filename, nil
}

func (s *workspaceLogoStoreStub) Open(_ context.Context, filename string) (io.ReadCloser, error) {
	s.openKeys = append(s.openKeys, filename)
	data, exists := s.files[filename]
	if !exists {
		return nil, storage.ErrNotFound
	}
	return io.NopCloser(bytes.NewReader(data)), nil
}

func (s *workspaceLogoStoreStub) Delete(_ context.Context, filename string) error {
	if _, exists := s.files[filename]; !exists {
		return storage.ErrNotFound
	}
	delete(s.files, filename)
	return nil
}

func TestWorkspaceLogoSetAndOpenUsesGeneratedTenantScopedKey(t *testing.T) {
	tenantID := uuid.New()
	repo := &workspaceLogoRepositoryStub{keys: map[uuid.UUID]string{}}
	store := &workspaceLogoStoreStub{}
	logoService := service.NewWorkspaceLogoService(repo, store)
	data := workspaceLogoPNG(t)

	if err := logoService.SetLogo(context.Background(), tenantID, "image/png", data); err != nil {
		t.Fatalf("SetLogo() error = %v", err)
	}

	key := repo.keys[tenantID]
	if !strings.HasPrefix(key, tenantID.String()+"-") || !strings.HasSuffix(key, ".png") {
		t.Fatalf("stored key = %q, want server-generated tenant-scoped PNG key", key)
	}
	if strings.ContainsAny(key, `/\\`) {
		t.Fatalf("stored key contains a path separator: %q", key)
	}
	if !bytes.Equal(store.files[key], data) {
		t.Fatal("stored logo bytes differ from uploaded bytes")
	}

	mediaType, file, err := logoService.OpenLogo(context.Background(), tenantID)
	if err != nil {
		t.Fatalf("OpenLogo() error = %v", err)
	}
	defer file.Close()
	if mediaType != "image/png" {
		t.Fatalf("OpenLogo() media type = %q, want image/png", mediaType)
	}
	got, err := io.ReadAll(file)
	if err != nil {
		t.Fatalf("ReadAll() error = %v", err)
	}
	if !bytes.Equal(got, data) {
		t.Fatal("opened logo bytes differ from uploaded bytes")
	}
}

func TestWorkspaceLogoOpenRejectsAnotherTenantsKey(t *testing.T) {
	tenantID := uuid.New()
	otherTenantID := uuid.New()
	otherKey := otherTenantID.String() + "-logo.png"
	repo := &workspaceLogoRepositoryStub{keys: map[uuid.UUID]string{tenantID: otherKey}}
	store := &workspaceLogoStoreStub{files: map[string][]byte{otherKey: workspaceLogoPNG(t)}}
	logoService := service.NewWorkspaceLogoService(repo, store)

	if _, _, err := logoService.OpenLogo(context.Background(), tenantID); err == nil {
		t.Fatal("OpenLogo() succeeded with another tenant's object key")
	}
	if len(store.openKeys) != 0 {
		t.Fatalf("Open() keys = %v, want no storage access", store.openKeys)
	}
}

func TestWorkspaceLogoReplacementCleansNewObjectWhenMetadataWriteFails(t *testing.T) {
	tenantID := uuid.New()
	oldKey := tenantID.String() + "-old.png"
	repo := &workspaceLogoRepositoryStub{
		keys:   map[uuid.UUID]string{tenantID: oldKey},
		setErr: errors.New("metadata write failed"),
	}
	store := &workspaceLogoStoreStub{files: map[string][]byte{oldKey: workspaceLogoPNG(t)}}
	logoService := service.NewWorkspaceLogoService(repo, store)

	if err := logoService.SetLogo(context.Background(), tenantID, "image/png", workspaceLogoPNG(t)); err == nil {
		t.Fatal("SetLogo() succeeded after metadata persistence failed")
	}
	if _, exists := store.files[oldKey]; !exists {
		t.Fatal("previous logo was removed after metadata persistence failed")
	}
	if len(store.files) != 1 {
		t.Fatalf("stored object count = %d, want only the previous logo", len(store.files))
	}
}

func TestWorkspaceLogoReplacementDeletesPreviousObject(t *testing.T) {
	tenantID := uuid.New()
	oldKey := tenantID.String() + "-old.png"
	repo := &workspaceLogoRepositoryStub{keys: map[uuid.UUID]string{tenantID: oldKey}}
	store := &workspaceLogoStoreStub{files: map[string][]byte{oldKey: workspaceLogoPNG(t)}}
	logoService := service.NewWorkspaceLogoService(repo, store)

	if err := logoService.SetLogo(context.Background(), tenantID, "image/png", workspaceLogoPNG(t)); err != nil {
		t.Fatalf("SetLogo() error = %v", err)
	}
	if _, exists := store.files[oldKey]; exists {
		t.Fatal("previous logo was not deleted after replacement")
	}
	if len(store.files) != 1 {
		t.Fatalf("stored object count = %d, want one replacement logo", len(store.files))
	}
}

func TestWorkspaceLogoOpenReturnsNotFoundWhenUnset(t *testing.T) {
	logoService := service.NewWorkspaceLogoService(
		&workspaceLogoRepositoryStub{keys: map[uuid.UUID]string{}},
		&workspaceLogoStoreStub{},
	)

	if _, _, err := logoService.OpenLogo(context.Background(), uuid.New()); !errors.Is(err, service.ErrWorkspaceLogoNotFound) {
		t.Fatalf("OpenLogo() error = %v, want ErrWorkspaceLogoNotFound", err)
	}
}

func workspaceLogoPNG(t *testing.T) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 1, 1))
	img.Set(0, 0, color.RGBA{R: 12, G: 34, B: 56, A: 255})
	var data bytes.Buffer
	if err := png.Encode(&data, img); err != nil {
		t.Fatalf("png.Encode() error = %v", err)
	}
	return data.Bytes()
}

func TestWorkspaceLogoRejectsExtremeDimensionsAndTruncatedImages(t *testing.T) {
	var large bytes.Buffer
	if err := png.Encode(&large, image.NewRGBA(image.Rect(0, 0, 4097, 1))); err != nil {
		t.Fatal(err)
	}
	valid := workspaceLogoPNG(t)
	for _, data := range [][]byte{large.Bytes(), valid[:40]} {
		svc := service.NewWorkspaceLogoService(&workspaceLogoRepositoryStub{}, &workspaceLogoStoreStub{})
		if err := svc.SetLogo(context.Background(), uuid.New(), "image/png", data); !errors.Is(err, service.ErrInvalidWorkspaceLogo) {
			t.Fatalf("got %v, want invalid logo", err)
		}
	}
}
