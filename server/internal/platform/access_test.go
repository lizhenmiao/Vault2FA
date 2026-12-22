package platform

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"testing"
)

func proofFixture(value byte) string {
	return base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{value}, 32))
}

func TestDomainRule(t *testing.T) {
	rule := domainRule{Enabled: true, Domains: []string{" Example.COM ", "example.com", "school.example.org"}}
	if rule.normalize() != nil || len(rule.Domains) != 2 {
		t.Fatal("域名规范化失败")
	}
	for _, email := range []string{"A@EXAMPLE.COM", "b@school.example.org"} {
		if !rule.allows(email) {
			t.Fatal("应允许完整域名")
		}
	}
	for _, email := range []string{"a@sub.example.com", "b@badexample.com", "c@example.com.other", "d@example.org", "admin"} {
		if rule.allows(email) {
			t.Fatal("不应放行其他域名")
		}
	}
	rule.Enabled = false
	if !rule.allows("user@sub.example.com") {
		t.Fatal("关闭限制不应影响注册")
	}
	for _, name := range []string{"*.example.com", "@example.com", "https://example.org", "localhost", "example.com.", "test..org", "127.0.0.1", "-a.example"} {
		rule.Domains = []string{name}
		if rule.normalize() == nil {
			t.Fatalf("应拒绝 %s", name)
		}
	}
	rule = domainRule{Enabled: true}
	if rule.normalize() == nil {
		t.Fatal("启用时禁止空名单")
	}
}

func TestAccessUpdate(t *testing.T) {
	b := accessUpdate{}
	raw, _ := json.Marshal(map[string]any{"email": "test@example.com", "proof": "synthetic-password", "loginProof": proofFixture(1), "recoveryProof": proofFixture(2), "revision": 2})
	if err := json.Unmarshal(raw, &b); err != nil || b.Email == "" || b.Proof == "" {
		t.Fatal("请求字段解析失败")
	}
	wrapped := wrap{box: box{Nonce: base64.StdEncoding.EncodeToString(make([]byte, 12)), CT: base64.StdEncoding.EncodeToString(make([]byte, 48))}, Salt: proofFixture(3)}
	current := header{Format: 3, Master: wrapped, Recovery: wrapped}
	if b.validate("upgrade", current) != nil || b.validate("recover", current) == nil || b.validate("change", current) == nil {
		t.Fatal("仅原样升级可以省略信封")
	}
	next := current
	next.Master.Salt = proofFixture(4)
	b.Header = &next
	if b.validate("recover", current) == nil || b.validate("change", current) == nil {
		t.Fatal("不能替换未变更封装的认证值")
	}
	next.Recovery.Salt = proofFixture(5)
	if b.validate("recover", current) != nil || b.validate("change", current) == nil {
		t.Fatal("恢复必须同时更新两个封装")
	}
	b.LoginProof = ""
	next.Master = current.Master
	if b.validate("change", current) != nil || b.validate("recover", current) == nil {
		t.Fatal("换发恢复码应保留主密码")
	}
	b.LoginProof = proofFixture(1)
	b.RecoveryProof = ""
	next.Recovery = current.Recovery
	next.Master.Salt = proofFixture(6)
	if b.validate("change", current) != nil {
		t.Fatal("修改主密码应保留恢复码")
	}
}
