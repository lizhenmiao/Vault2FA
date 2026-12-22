package platform

import (
	"net/http"
	"slices"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/lizhenmiao/vault2fa/internal/brandicon"
)

type domainRule struct {
	Enabled bool     `json:"enabled"`
	Domains []string `json:"domains"`
}

// 只接受完整 DNS 域名，禁止通配符、端口和隐式子域名匹配。
func (rule *domainRule) normalize() error {
	if len(rule.Domains) > 100 || rule.Enabled && len(rule.Domains) == 0 {
		return failure{400, "开启白名单需填写域名，最多保存 100 个"}
	}
	out := []string{}
	for _, raw := range rule.Domains {
		domain := strings.ToLower(strings.TrimSpace(raw))
		canonical, err := brandicon.Domain(domain)
		suffix := domain[strings.LastIndexByte(domain, '.')+1:]
		if err != nil || canonical != domain || strings.Trim(suffix, "0123456789") == "" {
			return invalidDomain
		}
		if !slices.Contains(out, domain) {
			out = append(out, domain)
		}
	}
	rule.Domains = out
	return nil
}

var invalidDomain = failure{400, "请填写完整域名，例如 example.com，不含 @、通配符或网址前缀"}

func (rule domainRule) allows(email string) bool {
	if !rule.Enabled {
		return true
	}
	_, host, ok := strings.Cut(emailOf(email), "@")
	return ok && slices.Contains(rule.Domains, host)
}

func (a *API) domains(w http.ResponseWriter, r *http.Request, u user) error {
	if !u.Admin {
		return denied
	}
	var rule domainRule
	ctx := r.Context()
	if r.Method == http.MethodGet {
		if err := a.db.QueryRow(ctx, "SELECT restrict_domains,domains FROM registration_policy").Scan(&rule.Enabled, &rule.Domains); err != nil {
			return err
		}
	} else {
		if read(r, &rule) != nil || rule.Domains == nil {
			return invalid
		}
		if err := rule.normalize(); err != nil {
			return err
		}
		if _, err := a.db.Exec(ctx, "UPDATE registration_policy SET restrict_domains=$1,domains=$2", rule.Enabled, rule.Domains); err != nil {
			return err
		}
	}
	return send(w, rule)
}

// 与登录使用同一用户行锁，确保撤销时已签发的会话全部失效。
func (a *API) revokeUserSessions(w http.ResponseWriter, r *http.Request, u user) error {
	if !u.Admin {
		return denied
	}
	ctx := r.Context()
	tx, err := a.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	id := chi.URLParam(r, "id")
	tag, err := tx.Exec(ctx, "SELECT id FROM users WHERE id=$1 AND NOT admin FOR UPDATE", id)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return denied
	}
	if _, err = tx.Exec(ctx, "DELETE FROM sessions WHERE owner_id=$1", id); err != nil {
		return err
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	return send(w, true)
}
