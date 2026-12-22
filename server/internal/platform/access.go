package platform

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"errors"
	"net/http"
	"path"

	"github.com/jackc/pgx/v5"
)

// 认证值与信封密钥独立。服务端再次用随机盐和 Argon2id 哈希，禁止记录请求体。
type credentials struct {
	LoginProof    string
	RecoveryProof string
}

func (c credentials) valid() bool {
	return validProof(c.LoginProof) && validProof(c.RecoveryProof) && c.RecoveryProof != c.LoginProof
}

func validProof(value string) bool { return len(value) == 44 && size(value) == 32 }

type accessCheck struct {
	Email string
	Proof string
}
type verifiedAccount struct {
	user
	salt, loginHash, recoveryHash []byte
}

var badAccess = failure{403, "邮箱或凭据错误。双密码账号请先选择「双密码账号首次升级」"}
var changedAccess = failure{409, "账号或保险库已更新，请重新登录后再试"}

// 仅升级允许提交原独立登录密码。未注册、认证方式不匹配和凭据错误返回相同结果。
func (a *API) verifyAccess(r *http.Request, check accessCheck, action string) (verifiedAccount, error) {
	var account verifiedAccount
	if len(check.Email) > 254 || len(check.Proof) > 512 || check.Proof == "" || (action != "upgrade" && !validProof(check.Proof)) {
		return account, invalid
	}
	account.salt = make([]byte, 32)
	err := a.db.QueryRow(r.Context(), "SELECT id,email,admin,salt,password_hash,recovery_hash FROM v2_users WHERE email=$1", emailOf(check.Email)).Scan(&account.ID, &account.Email, &account.Admin, &account.salt, &account.loginHash, &account.recoveryHash)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return account, err
	}
	expected := account.loginHash
	if action == "recover" {
		expected = account.recoveryHash
	}
	if subtle.ConstantTimeCompare(hash(check.Proof, account.salt), expected) != 1 || err != nil || (action == "upgrade") != (account.recoveryHash == nil) {
		return account, badAccess
	}
	return account, nil
}

func (a *API) login(w http.ResponseWriter, r *http.Request, _ user) error {
	var b accessCheck
	if read(r, &b) != nil {
		return invalid
	}
	if !a.acquire() {
		return busy
	}
	defer func() { <-a.slots }()
	account, err := a.verifyAccess(r, b, "login")
	if err != nil {
		return err
	}
	ctx := r.Context()
	tx, err := a.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var disabled bool
	err = tx.QueryRow(ctx, "SELECT disabled FROM v2_users WHERE id=$1 AND password_hash=$2 FOR UPDATE", account.ID, account.loginHash).Scan(&disabled)
	if errors.Is(err, pgx.ErrNoRows) {
		return badAccess
	}
	if err != nil {
		return err
	}
	if disabled {
		return failure{403, "账号已停用，请联系管理员"}
	}
	return a.startSession(w, r, tx, account.user)
}

// 恢复仅返回封装和版本，不授予登录权限。迁移还需在浏览器核对全部条目。
func (a *API) previewAccess(w http.ResponseWriter, r *http.Request, _ user) error {
	var b struct {
		accessCheck
		Action string
	}
	if read(r, &b) != nil || (b.Action != "upgrade" && b.Action != "recover") {
		return invalid
	}
	if !a.acquire() {
		return busy
	}
	defer func() { <-a.slots }()
	account, err := a.verifyAccess(r, b.accessCheck, b.Action)
	if err != nil {
		return err
	}
	if b.Action == "upgrade" {
		return a.readSnapshot(w, r, account.user, 0, account.loginHash)
	}
	var result delta
	result.Header = &header{}
	err = a.db.QueryRow(r.Context(), "SELECT header,revision FROM v2_users WHERE id=$1 AND NOT disabled AND recovery_hash=$2", account.ID, account.recoveryHash).Scan(result.Header, &result.Revision)
	if errors.Is(err, pgx.ErrNoRows) {
		return badAccess
	}
	if err != nil {
		return err
	}
	return send(w, result)
}

type accessUpdate struct {
	accessCheck
	credentials
	Revision int64
	Header   *header
}

// 仅允许成对替换封装与对应认证值，常规修改保留未更换的另一组。
func (b accessUpdate) validate(action string, current header) error {
	if b.Revision < 1 {
		return invalid
	}
	if b.Header == nil {
		if action == "upgrade" && b.valid() {
			return nil
		}
		return invalid
	}
	if !b.Header.valid() {
		return invalid
	}
	masterChanged := b.Header.Master != current.Master
	recoveryChanged := b.Header.Recovery != current.Recovery
	switch action {
	case "recover":
		if masterChanged && recoveryChanged && b.valid() {
			return nil
		}
	case "upgrade":
		if b.valid() && recoveryChanged {
			return nil
		}
	case "change":
		if masterChanged && !recoveryChanged && validProof(b.LoginProof) && b.RecoveryProof == "" {
			return nil
		}
		if !masterChanged && recoveryChanged && validProof(b.RecoveryProof) && b.LoginProof == "" {
			return nil
		}
	}
	return invalid
}

// 预检结果不能作为授权。提交时重新验证凭据、版本、停用状态和当前会话。
func (a *API) replaceAccess(w http.ResponseWriter, r *http.Request, u user) error {
	var b accessUpdate
	if read(r, &b) != nil || (b.RecoveryProof != "" && !validProof(b.RecoveryProof)) || (b.LoginProof != "" && !validProof(b.LoginProof)) {
		return invalid
	}
	action := path.Base(r.URL.Path)
	if action != "upgrade" && action != "change" && action != "recover" {
		return invalid
	}
	if action == "change" && (u.ID == "" || u.Email != emailOf(b.Email)) {
		return denied
	}
	if !a.acquire() {
		return busy
	}
	defer func() { <-a.slots }()
	account, err := a.verifyAccess(r, b.accessCheck, action)
	if err != nil {
		return err
	}
	if action == "change" && account.ID != u.ID {
		return denied
	}
	salt := account.salt
	if action != "change" {
		salt = make([]byte, 32)
		rand.Read(salt)
	}
	login, recovery := account.loginHash, account.recoveryHash
	if b.LoginProof != "" {
		login = hash(b.LoginProof, salt)
	}
	if b.RecoveryProof != "" {
		recovery = hash(b.RecoveryProof, salt)
	}
	ctx := r.Context()
	tx, err := a.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var current header
	err = tx.QueryRow(ctx, `SELECT header FROM v2_users WHERE id=$1 AND revision=$2 AND NOT disabled
 AND password_hash=$3 AND recovery_hash IS NOT DISTINCT FROM $4::bytea FOR UPDATE`, account.ID, b.Revision, account.loginHash, account.recoveryHash).Scan(&current)
	if errors.Is(err, pgx.ErrNoRows) {
		return changedAccess
	}
	if err != nil {
		return err
	}
	if err = b.validate(action, current); err != nil {
		return err
	}
	if action == "change" {
		if err = checkSession(ctx, tx, u); err != nil {
			return err
		}
	}
	// 原样升级的 SQL 完全不涉及信封，避免依赖驱动对空 JSON 参数的编码。
	_, err = tx.Exec(ctx, "UPDATE v2_users SET salt=$2,password_hash=$3,recovery_hash=$4 WHERE id=$1", account.ID, salt, login, recovery)
	if err != nil {
		return err
	}
	if b.Header != nil {
		if _, err = tx.Exec(ctx, "UPDATE v2_users SET header=$2,revision=revision+1 WHERE id=$1", account.ID, b.Header); err != nil {
			return err
		}
	}
	if _, err = tx.Exec(ctx, "DELETE FROM v2_sessions WHERE owner_id=$1 AND id<>$2", account.ID, u.Session); err != nil {
		return err
	}
	if action != "change" {
		return a.startSession(w, r, tx, account.user)
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	return send(w, b.Revision+1)
}

// 获得用户行锁后复核会话，阻止已撤销设备继续提交变更。
func checkSession(ctx context.Context, tx pgx.Tx, u user) error {
	var active bool
	if err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM v2_sessions WHERE owner_id=$1 AND id=$2 AND expires>now())", u.ID, u.Session).Scan(&active); err != nil {
		return err
	}
	if !active {
		return expired
	}
	return nil
}
