package platform

import (
	"encoding/base64"
	"errors"
	"net/http"
	"strconv"

	"github.com/jackc/pgx/v5"
)

type box struct {
	Nonce string `json:"nonce"`
	CT    string `json:"ct"`
}
type wrap struct {
	box
	Salt string `json:"salt"`
}
type header struct {
	Format   int  `json:"format"`
	Master   wrap `json:"master"`
	Recovery wrap `json:"recovery"`
}

func size(s string) int {
	b, err := base64.StdEncoding.DecodeString(s)
	if err != nil {
		return -1
	}
	return len(b)
}
func (w wrap) valid() bool   { return size(w.Salt) == 32 && size(w.Nonce) == 12 && size(w.CT) == 48 }
func (h header) valid() bool { return h.Format == 3 && h.Master.valid() && h.Recovery.valid() }

type delta struct {
	Revision int64          `json:"revision"`
	Header   *header        `json:"header,omitempty"`
	Items    map[string]box `json:"items"`
}

type pullResult struct {
	delta
	Full bool `json:"full,omitempty"`
}

type pushRequest struct {
	delta
	Purge []string `json:"purge,omitempty"`
}

// 在同一数据库快照内读取版本、信封与增量条目，避免跳过并发写入。
func (a *API) pull(w http.ResponseWriter, r *http.Request, u user) error {
	after, err := strconv.ParseInt(r.URL.Query().Get("after"), 10, 64)
	if err != nil || after < 0 {
		return invalid
	}
	return a.readSnapshot(w, r, u, after, nil)
}

// 升级预检不签发会话，仅在原认证记录仍有效时返回一致的密文快照。
func (a *API) readSnapshot(w http.ResponseWriter, r *http.Request, u user, after int64, expected []byte) error {
	ctx := r.Context()
	tx, err := a.db.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	out := pullResult{delta: delta{Items: map[string]box{}, Header: &header{}}}
	var purgedRevision int64
	if err = tx.QueryRow(ctx, "SELECT revision,header,purged_revision FROM v2_users WHERE id=$1 AND NOT disabled AND ($2::bytea IS NULL OR password_hash=$2)", u.ID, expected).Scan(&out.Revision, out.Header, &purgedRevision); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return expired
		}
		return err
	}
	if after > out.Revision {
		return failure{409, "版本回退，请重新登录"}
	}
	// 跨过永久删除版本时替换完整快照，避免旧密文被增量合并回本地。
	if after > 0 && after < purgedRevision {
		if r.URL.Query().Get("acceptFull") != "1" {
			return failure{409, "保险库有永久删除，请刷新页面更新后再同步"}
		}
		after = 0
		out.Full = true
	}
	rows, err := tx.Query(ctx, "SELECT id,payload FROM v2_items WHERE owner_id=$1 AND revision>$2", u.ID, after)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		var b box
		if err = rows.Scan(&id, &b); err != nil {
			return err
		}
		out.Items[id] = b
	}
	if rows.Err() != nil {
		return rows.Err()
	}
	return send(w, out)
}

// 事务内比较版本，整批写入或整批拒绝，绝不覆盖其他设备的更新。
func (a *API) push(w http.ResponseWriter, r *http.Request, u user) error {
	var b pushRequest
	if read(r, &b) != nil || b.Revision < 1 || len(b.Items) > 2500 {
		return invalid
	}
	purging := len(b.Purge) > 0
	updating := len(b.Items) > 0
	// 永久删除单独提交，避免同一请求同时修改和删除密文。
	if purging == updating || b.Header != nil {
		return invalid
	}
	for _, id := range b.Purge {
		if id == "" || len(id) > 80 || id == "folders" {
			return invalid
		}
	}
	for id, v := range b.Items {
		if id == "" || len(id) > 80 || size(v.Nonce) != 12 || size(v.CT) < 17 || len(v.CT) > 131072 {
			return invalid
		}
	}
	ctx := r.Context()
	tx, err := a.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var next int64
	err = tx.QueryRow(ctx, `UPDATE v2_users SET revision=revision+1,
 purged_revision=CASE WHEN $1 THEN revision+1 ELSE purged_revision END
 WHERE id=$2 AND revision=$3 AND NOT disabled RETURNING revision`, purging, u.ID, b.Revision).Scan(&next)
	if errors.Is(err, pgx.ErrNoRows) {
		return failure{409, "其他设备已更新，请同步后重试"}
	}
	if err != nil {
		return err
	}
	if err = checkSession(ctx, tx, u); err != nil {
		return err
	}
	if purging {
		deleted, err := tx.Exec(ctx, "DELETE FROM v2_items WHERE owner_id=$1 AND id=ANY($2::text[])", u.ID, b.Purge)
		if err != nil {
			return err
		}
		if deleted.RowsAffected() != int64(len(b.Purge)) {
			return failure{409, "要删除的条目已变化，请同步后重试"}
		}
	}
	batch := &pgx.Batch{}
	for id, v := range b.Items {
		batch.Queue(`INSERT INTO v2_items(owner_id,id,revision,payload) VALUES ($1,$2,$3,$4)
 ON CONFLICT(owner_id,id) DO UPDATE SET revision=EXCLUDED.revision,payload=EXCLUDED.payload`, u.ID, id, next, v)
	}
	if err = tx.SendBatch(ctx, batch).Close(); err != nil {
		return err
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	return send(w, next)
}
