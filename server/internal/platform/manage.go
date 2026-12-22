package platform

import (
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
)

func (a *API) logout(w http.ResponseWriter, r *http.Request, u user) error {
	if _, err := a.db.Exec(r.Context(), "DELETE FROM v2_sessions WHERE owner_id=$1 AND id=$2", u.ID, u.Session); err != nil {
		return err
	}
	a.cookie(w, "", -1)
	return send(w, true)
}

func (a *API) devices(w http.ResponseWriter, r *http.Request, u user) error {
	type device struct {
		ID      string    `json:"id"`
		Name    string    `json:"name"`
		Expires time.Time `json:"expires"`
		Current bool      `json:"current"`
	}
	rows, err := a.db.Query(r.Context(), "SELECT id,device,expires,id=$2 FROM v2_sessions WHERE owner_id=$1 AND expires>now() ORDER BY expires DESC", u.ID, u.Session)
	if err != nil {
		return err
	}
	defer rows.Close()
	out := []device{}
	for rows.Next() {
		var d device
		if err = rows.Scan(&d.ID, &d.Name, &d.Expires, &d.Current); err != nil {
			return err
		}
		out = append(out, d)
	}
	if rows.Err() != nil {
		return rows.Err()
	}
	return send(w, out)
}

func (a *API) revoke(w http.ResponseWriter, r *http.Request, u user) error {
	if _, err := a.db.Exec(r.Context(), "DELETE FROM v2_sessions WHERE owner_id=$1 AND (id=$2 OR $2='all')", u.ID, chi.URLParam(r, "id")); err != nil {
		return err
	}
	return send(w, true)
}

// 管理员仅管理账号和注册方式，不返回用户的密文和密钥。
func (a *API) admin(w http.ResponseWriter, r *http.Request, u user) error {
	if !u.Admin {
		return denied
	}
	ctx := r.Context()
	switch r.Method {
	case http.MethodGet:
		type entry struct {
			LastLoginAt *time.Time `json:"lastLoginAt"`
			ID          string     `json:"id"`
			Email       string     `json:"email"`
			Disabled    bool       `json:"disabled"`
			Admin       bool       `json:"admin"`
		}
		rows, err := a.db.Query(ctx, "SELECT id,email,disabled,admin,last_login_at FROM v2_users ORDER BY email")
		if err != nil {
			return err
		}
		defer rows.Close()
		out := []entry{}
		for rows.Next() {
			var e entry
			if err = rows.Scan(&e.ID, &e.Email, &e.Disabled, &e.Admin, &e.LastLoginAt); err != nil {
				return err
			}
			out = append(out, e)
		}
		if rows.Err() != nil {
			return rows.Err()
		}
		return send(w, out)
	case http.MethodPost:
		code := randomID()
		if _, err := a.db.Exec(ctx, `INSERT INTO v2_invites VALUES ($1,now()+interval '7 days')`, digest(code)); err != nil {
			return err
		}
		return send(w, code)
	}
	id := chi.URLParam(r, "id")
	if id == "" {
		var b struct{ Mode string }
		if read(r, &b) != nil || (b.Mode != "open" && b.Mode != "invite" && b.Mode != "closed") {
			return invalid
		}
		if _, err := a.db.Exec(ctx, "UPDATE v2_policy SET mode=$1", b.Mode); err != nil {
			return err
		}
	} else {
		var b struct{ Disabled *bool }
		if read(r, &b) != nil || b.Disabled == nil {
			return invalid
		}
		tx, err := a.db.Begin(ctx)
		if err != nil {
			return err
		}
		defer tx.Rollback(ctx)
		tag, err := tx.Exec(ctx, "UPDATE v2_users SET disabled=$1 WHERE id=$2 AND NOT admin", *b.Disabled, id)
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return denied
		}
		if *b.Disabled {
			if _, err = tx.Exec(ctx, "DELETE FROM v2_sessions WHERE owner_id=$1", id); err != nil {
				return err
			}
		}
		if err = tx.Commit(ctx); err != nil {
			return err
		}
	}
	return send(w, true)
}
