package platform

import (
	"encoding/base64"
	"errors"
	"github.com/jackc/pgx/v5"
	"net/http"
	"strconv"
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

// 在同一数据库快照内读取版本、信封与增量条目，避免跳过并发写入。
func (a *API) pull(w http.ResponseWriter, r *http.Request, u user) error {
	after, err := strconv.ParseInt(r.URL.Query().Get("after"), 10, 64)
	if err != nil || after < 0 {
		return invalid
	}
	ctx := r.Context()
	tx, err := a.db.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	out := delta{Items: map[string]box{}, Header: &header{}}
	if err = tx.QueryRow(ctx, "SELECT revision,header FROM v2_users WHERE id=$1", u.ID).Scan(&out.Revision, out.Header); err != nil {
		return err
	}
	if after > out.Revision {
		return failure{409, "版本回退，请重新登录"}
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
	var b delta
	if read(r, &b) != nil || b.Revision < 1 || len(b.Items) > 2500 || (b.Header == nil && len(b.Items) == 0) || (b.Header != nil && !b.Header.valid()) {
		return invalid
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
	err = tx.QueryRow(ctx, `UPDATE v2_users SET revision=revision+1,header=coalesce($1::jsonb,header)
 WHERE id=$2 AND revision=$3 AND NOT disabled RETURNING revision`, b.Header, u.ID, b.Revision).Scan(&next)
	if errors.Is(err, pgx.ErrNoRows) {
		return failure{409, "其他设备已更新，请同步后重试"}
	}
	if err != nil {
		return err
	}
	batch := &pgx.Batch{}
	for id, v := range b.Items {
		batch.Queue(`INSERT INTO v2_items(owner_id,id,revision,payload) VALUES ($1,$2,$3,$4)
 ON CONFLICT(owner_id,id) DO UPDATE SET revision=EXCLUDED.revision,payload=EXCLUDED.payload`, u.ID, id, next, v)
	}
	if err = tx.SendBatch(ctx, batch).Close(); err != nil {
		return err
	}
	if b.Header != nil {
		if _, err = tx.Exec(ctx, "DELETE FROM v2_sessions WHERE owner_id=$1 AND id<>$2", u.ID, u.Session); err != nil {
			return err
		}
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	return send(w, next)
}
