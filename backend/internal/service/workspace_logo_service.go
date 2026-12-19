package service

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"strings"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/storage"
	"github.com/google/uuid"
)

var (
	ErrWorkspaceLogoNotFound = errors.New("workspace logo not found")
	ErrInvalidWorkspaceLogo  = errors.New("workspace logo must be a valid PNG or JPEG up to 2 MiB, 4096 pixels per side and 4 million pixels")
)

const maxWorkspaceLogoBytes = 2 << 20

type WorkspaceLogoRepository interface {
	GetWorkspaceLogoKey(ctx context.Context, tenantID uuid.UUID) (string, error)
	SetWorkspaceLogoKey(ctx context.Context, tenantID uuid.UUID, key string) error
}

type WorkspaceLogoService struct {
	repo  WorkspaceLogoRepository
	store storage.ReceiptStore
}

func NewWorkspaceLogoService(repo WorkspaceLogoRepository, store storage.ReceiptStore) *WorkspaceLogoService {
	return &WorkspaceLogoService{repo: repo, store: store}
}

func (s *WorkspaceLogoService) SetLogo(
	ctx context.Context,
	tenantID uuid.UUID,
	mediaType string,
	data []byte,
) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	extension, err := validateWorkspaceLogo(mediaType, data)
	if err != nil {
		return err
	}

	oldKey, err := s.repo.GetWorkspaceLogoKey(ctx, tenantID)
	if errors.Is(err, ErrWorkspaceLogoNotFound) {
		oldKey, err = "", nil
	}
	if err != nil {
		return fmt.Errorf("load current workspace logo: %w", err)
	}
	if oldKey != "" && !isTenantLogoKey(tenantID, oldKey) {
		return errors.New("stored workspace logo key is invalid")
	}

	key := tenantID.String() + "-" + uuid.NewString() + extension
	if _, err := s.store.Save(ctx, key, bytes.NewReader(data)); err != nil {
		return fmt.Errorf("store workspace logo: %w", err)
	}
	if err := s.repo.SetWorkspaceLogoKey(ctx, tenantID, key); err != nil {
		cleanupErr := s.store.Delete(ctx, key)
		if cleanupErr != nil && !errors.Is(cleanupErr, storage.ErrNotFound) {
			return errors.Join(
				fmt.Errorf("persist workspace logo metadata: %w", err),
				fmt.Errorf("remove unreferenced workspace logo: %w", cleanupErr),
			)
		}
		return fmt.Errorf("persist workspace logo metadata: %w", err)
	}
	if oldKey != "" && oldKey != key {
		if err := s.store.Delete(ctx, oldKey); err != nil && !errors.Is(err, storage.ErrNotFound) {
			return fmt.Errorf("remove replaced workspace logo: %w", err)
		}
	}
	return nil
}

func (s *WorkspaceLogoService) OpenLogo(
	ctx context.Context,
	tenantID uuid.UUID,
) (mediaType string, file io.ReadCloser, err error) {
	key, err := s.repo.GetWorkspaceLogoKey(ctx, tenantID)
	if errors.Is(err, ErrWorkspaceLogoNotFound) || (err == nil && key == "") {
		return "", nil, ErrWorkspaceLogoNotFound
	}
	if err != nil {
		return "", nil, fmt.Errorf("load workspace logo key: %w", err)
	}
	if !isTenantLogoKey(tenantID, key) {
		return "", nil, errors.New("stored workspace logo key is invalid")
	}

	switch {
	case strings.HasSuffix(key, ".png"):
		mediaType = "image/png"
	case strings.HasSuffix(key, ".jpg"):
		mediaType = "image/jpeg"
	default:
		return "", nil, errors.New("stored workspace logo type is invalid")
	}
	file, err = s.store.Open(ctx, key)
	if err != nil {
		return "", nil, fmt.Errorf("open workspace logo: %w", err)
	}
	return mediaType, file, nil
}

func validateWorkspaceLogo(mediaType string, data []byte) (string, error) {
	if len(data) == 0 || len(data) > maxWorkspaceLogoBytes {
		return "", ErrInvalidWorkspaceLogo
	}
	config, format, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return "", ErrInvalidWorkspaceLogo
	}
	if config.Width < 1 || config.Height < 1 || config.Width > 4096 || config.Height > 4096 || int64(config.Width)*int64(config.Height) > 4000000 {
		return "", ErrInvalidWorkspaceLogo
	}
	if _, _, err := image.Decode(bytes.NewReader(data)); err != nil {
		return "", ErrInvalidWorkspaceLogo
	}
	switch {
	case format == "png" && mediaType == "image/png":
		return ".png", nil
	case format == "jpeg" && mediaType == "image/jpeg":
		return ".jpg", nil
	default:
		return "", ErrInvalidWorkspaceLogo
	}
}

func isTenantLogoKey(tenantID uuid.UUID, key string) bool {
	return strings.HasPrefix(key, tenantID.String()+"-") &&
		!strings.ContainsAny(key, `/\\`) &&
		key != "." &&
		key != ".."
}
