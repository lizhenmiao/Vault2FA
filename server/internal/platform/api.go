// Package platform 提供独立用户、可撤销会话和按用户隔离的密文同步接口。
package platform

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	_ "embed"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"net/mail"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/lizhenmiao/vault2fa/internal/brandicon"
	"golang.org/x/crypto/argon2"
	"golang.org/x/time/rate"
)

//go:embed schema.sql
var schema string

type API struct {
	db          *pgxpool.Pool
	secure      bool
	bootstrap   string
	limiter     *rate.Limiter
	slots       chan struct{}
	brandSlots  chan struct{}
	brandAssets *brandicon.AssetStore
}

type user struct {
	ID      string `json:"id"`
	Email   string `json:"email"`
	Admin   bool   `json:"admin"`
	Session string `json:"session"`
}
type failure struct {
	code    int
	message string
}

func (f failure) Error() string { return f.message }

var invalid = failure{400, "请求格式错误"}
var denied = failure{403, "无权执行此操作"}
var expired = failure{401, "登录已失效，请重新登录"}

type handler func(http.ResponseWriter, *http.Request, user) error

func send(w http.ResponseWriter, data interface{}) error { return json.NewEncoder(w).Encode(data) }
func read(r *http.Request, data interface{}) error {
	d := json.NewDecoder(r.Body)
	d.DisallowUnknownFields()
	if d.Decode(data) != nil || d.Decode(new(json.RawMessage)) != io.EOF {
		return invalid
	}
	return nil
}
func digest(s string) []byte { sum := sha256.Sum256([]byte(s)); return sum[:] }
func randomID() string {
	b := make([]byte, 32)
	rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

// ErrSchemaMismatch 提示部署者先核对连接与迁移状态，不输出数据库内部错误。
var ErrSchemaMismatch = errors.New("数据库结构或认证范围不完整，请核对连接、表名迁移及备份")

// New 初始化数据库并注册 API。管理员必须持有部署者设置的一次性初始口令。
func New(ctx context.Context, db *pgxpool.Pool, secure bool, bootstrap string, brandAssets *brandicon.AssetStore) (http.Handler, error) {
	if _, err := db.Exec(ctx, schema); err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "P2001" {
			return nil, ErrSchemaMismatch
		}
		return nil, err
	}
	if err := seedBrandIcons(ctx, db); err != nil {
		return nil, err
	}
	if err := migrateBrandImages(ctx, db, brandAssets); err != nil {
		return nil, err
	}
	a := &API{db: db, secure: secure, bootstrap: bootstrap, limiter: rate.NewLimiter(2, 12), slots: make(chan struct{}, 3), brandSlots: make(chan struct{}, 2), brandAssets: brandAssets}
	r := chi.NewRouter()
	r.Get("/policy", a.route(false, a.policy))
	r.Post("/register", a.route(false, a.register))
	r.Post("/login", a.route(false, a.login))
	r.Get("/me", a.route(true, func(w http.ResponseWriter, r *http.Request, u user) error { return send(w, u) }))
	r.Post("/logout", a.route(true, a.logout))
	r.Post("/access/preview", a.route(false, a.previewAccess))
	r.Post("/access/recover", a.route(false, a.replaceAccess))
	r.Post("/access/change", a.route(true, a.replaceAccess))
	r.Get("/admin/domains", a.route(true, a.domains))
	r.Put("/admin/domains", a.route(true, a.domains))
	r.Delete("/admin/users/{id}/sessions", a.route(true, a.revokeUserSessions))
	r.Get("/devices", a.route(true, a.devices))
	r.Delete("/devices/{id}", a.route(true, a.revoke))
	r.Get("/vault", a.route(true, a.pull))
	r.Put("/vault", a.route(true, a.push))
	r.Get("/admin/users", a.route(true, a.admin))
	r.Put("/admin/users/{id}", a.route(true, a.admin))
	r.Put("/admin/policy", a.route(true, a.admin))
	r.Post("/admin/invite", a.route(true, a.admin))
	r.Get("/brand-icons", a.route(true, a.brandCatalog))
	r.Get("/brand-assets/{id}/{version}", a.brandAsset)
	r.Get("/admin/brand-icons", a.route(true, a.brandAdmin))
	r.Post("/admin/brand-icons", a.route(true, a.brandAdmin))
	r.Put("/admin/brand-icons/{id}", a.route(true, a.brandAdmin))
	r.Get("/admin/brand-icons/search", a.route(true, a.brandSearch))
	r.Post("/admin/brand-icons/preview", a.route(true, a.brandPreview))
	r.Get("/admin/brand-icons/{id}/preview", a.route(true, a.brandStoredPreview))
	r.Post("/admin/brand-icons/{id}/refresh", a.route(true, a.brandRefresh))
	r.Get("/admin/brand-sources", a.route(true, a.brandSources))
	r.Put("/admin/brand-sources", a.route(true, a.brandSources))
	return r, nil
}

// 会话 Cookie 和客户端请求头属于固定协议，独立于界面名称。
func (a *API) cookieName() string {
	if a.secure {
		return "__Host-vault2fa"
	}
	return "vault2fa-dev"
}
func (a *API) cookie(w http.ResponseWriter, value string, age int) {
	http.SetCookie(w, &http.Cookie{Name: a.cookieName(), Value: value, Path: "/", Secure: a.secure, HttpOnly: true, SameSite: http.SameSiteStrictMode, MaxAge: age})
}

// 所有操作要求自定义头且不开放跨域。标签页还必须和当前 Cookie 的用户一致。
func (a *API) route(auth bool, h handler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		r.Body = http.MaxBytesReader(w, r.Body, 8<<20)
		var u user
		var err error
		if r.Header.Get("X-Vault2FA") != "web" || r.Header.Get("Sec-Fetch-Site") == "cross-site" {
			err = denied
		} else if auth {
			c, _ := r.Cookie(a.cookieName())
			if c == nil {
				err = expired
			} else {
				err = a.db.QueryRow(r.Context(), `SELECT u.id,u.email,u.admin,s.id FROM users u JOIN sessions s ON u.id=s.owner_id WHERE s.digest=$1 AND s.expires>now() AND NOT u.disabled`, digest(c.Value)).Scan(&u.ID, &u.Email, &u.Admin, &u.Session)
				if errors.Is(err, pgx.ErrNoRows) || (err == nil && r.URL.Path != "/api/me" && r.Header.Get("X-Account") != u.ID) {
					err = expired
				}
			}
		}
		if err == nil {
			err = h(w, r, u)
		}
		if err != nil {
			var f failure
			if !errors.As(err, &f) {
				log.Printf("API 执行失败 (%T)", err)
				f = failure{500, "服务暂时不可用"}
			}
			w.WriteHeader(f.code)
			_ = send(w, map[string]string{"error": f.message})
		}
	}
}

func (a *API) policy(w http.ResponseWriter, r *http.Request, _ user) error {
	var mode, scope string
	var setup bool
	if err := a.db.QueryRow(r.Context(), "SELECT mode,auth_scope::text,NOT EXISTS(SELECT 1 FROM users) FROM registration_policy").Scan(&mode, &scope, &setup); err != nil {
		return err
	}
	return send(w, map[string]interface{}{"mode": mode, "setup": setup, "scope": scope})
}

func (a *API) acquire() bool {
	if !a.limiter.Allow() {
		return false
	}
	select {
	case a.slots <- struct{}{}:
		return true
	default:
		return false
	}
}

var busy = failure{429, "尝试过于频繁，请稍后重试"}

func hashProof(proof string, salt []byte) []byte {
	return argon2.IDKey([]byte(proof), salt, 3, 64*1024, 1, 32)
}
func emailOf(e string) string { return strings.ToLower(strings.TrimSpace(e)) }

func (a *API) register(w http.ResponseWriter, r *http.Request, _ user) error {
	var b struct {
		Email, Invite string
		credentials
		Header header
	}
	if read(r, &b) != nil || !b.Header.valid() || !b.valid() {
		return invalid
	}
	email := emailOf(b.Email)
	if addr, err := mail.ParseAddress(email); err != nil || addr.Address != email || len(email) > 254 || strings.Count(email, "@") != 1 {
		return invalid
	}
	if !a.acquire() {
		return busy
	}
	defer func() { <-a.slots }()
	salt := make([]byte, 32)
	rand.Read(salt)
	key := hashProof(b.LoginProof, salt)
	recovery := hashProof(b.RecoveryProof, salt)
	ctx := r.Context()
	tx, err := a.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var mode string
	var rule domainRule
	if err = tx.QueryRow(ctx, "SELECT mode,restrict_domains,domains FROM registration_policy FOR UPDATE").Scan(&mode, &rule.Enabled, &rule.Domains); err != nil {
		return err
	}
	var first bool
	if err = tx.QueryRow(ctx, "SELECT NOT EXISTS(SELECT 1 FROM users)").Scan(&first); err != nil {
		return err
	}
	if first {
		if len(a.bootstrap) < 16 || subtle.ConstantTimeCompare(digest(b.Invite), digest(a.bootstrap)) != 1 {
			return failure{403, "请检查部署时设置的初始化口令"}
		}
	} else if mode == "closed" {
		return denied
	} else if !rule.allows(email) {
		return failure{403, "该邮箱域名不在注册白名单内，请联系管理员"}
	} else if mode == "invite" {
		tag, err := tx.Exec(ctx, "DELETE FROM invitations WHERE digest=$1 AND expires>now()", digest(b.Invite))
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return failure{403, "邀请码无效或已过期"}
		}
	}
	u := user{ID: randomID(), Email: email, Admin: first}
	tag, err := tx.Exec(ctx, `INSERT INTO users(id,email,salt,password_hash,admin,header,recovery_hash) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`, u.ID, email, salt, key, first, b.Header, recovery)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return failure{409, "邮箱已注册"}
	}
	return a.startSession(w, r, tx, u)
}

func (a *API) startSession(w http.ResponseWriter, r *http.Request, tx pgx.Tx, u user) error {
	ctx := r.Context()
	if _, err := tx.Exec(ctx, "UPDATE users SET last_login_at=now() WHERE id=$1", u.ID); err != nil {
		return err
	}
	token := randomID()
	u.Session = randomID()
	if _, err := tx.Exec(ctx, "DELETE FROM sessions WHERE expires<=now()"); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO sessions(id,digest,owner_id,device,expires) VALUES($1,$2,$3,left($4,220),now()+interval '30 days')`, u.Session, digest(token), u.ID, r.UserAgent()); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	a.cookie(w, token, 30*86400)
	return send(w, u)
}
