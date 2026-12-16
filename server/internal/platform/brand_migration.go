package platform

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/lizhenmiao/vault2fa/internal/brandicon"
)

// ErrBrandImageMigration 表示数据库中的图片尚未完成磁盘迁移。
var ErrBrandImageMigration = errors.New("服务图标迁移失败")

// migrateBrandImages 同步所有现有 PNG 后再移除二进制列，失败时保留数据库原图。
func migrateBrandImages(ctx context.Context, db *pgxpool.Pool, store *brandicon.AssetStore) (err error) {
	defer func() {
		if err != nil {
			err = fmt.Errorf("%w：%w", ErrBrandImageMigration, err)
		}
	}()

	tx, err := db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, "LOCK TABLE brand_icons IN ACCESS EXCLUSIVE MODE"); err != nil {
		return err
	}
	var hasImageColumn bool
	err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM pg_attribute
		WHERE attrelid='brand_icons'::regclass AND attname='image' AND NOT attisdropped)`).Scan(&hasImageColumn)
	if err != nil || !hasImageColumn {
		return err
	}

	rows, err := tx.Query(ctx, "SELECT id,version,image FROM brand_icons WHERE image IS NOT NULL")
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id, version string
		var data []byte
		if err = rows.Scan(&id, &version, &data); err != nil {
			return err
		}
		if !brandicon.ValidAssetVersion(version) || brandicon.AssetVersion(data) != version {
			return fmt.Errorf("图标 %s 的图片版本校验失败", id)
		}
		if _, err = store.Put(data); err != nil {
			return fmt.Errorf("写入图标 %s 失败：%w", id, err)
		}
		if _, err = store.Read(version); err != nil {
			return fmt.Errorf("校验已写入的图标 %s 失败：%w", id, err)
		}
	}
	if err = rows.Err(); err != nil {
		return err
	}
	rows.Close()
	if _, err = tx.Exec(ctx, "ALTER TABLE brand_icons DROP COLUMN image"); err != nil {
		return err
	}
	return tx.Commit(ctx)
}
