package storage

import (
	"bytes"
	"io"
	"log"
	"net/http"
	"strings"
	"testing"

	"github.com/lizhenmiao/vault2fa/internal/config"
)

// 用合成响应验证存储错误不会把远端正文传给日志或上层。
type failedTransport struct{}

func (failedTransport) RoundTrip(*http.Request) (*http.Response, error) {
	return &http.Response{
		StatusCode: 500,
		Body:       io.NopCloser(strings.NewReader("fixture-response")),
	}, nil
}

func TestStorageLogPrivacy(t *testing.T) {
	var logs bytes.Buffer
	defer log.SetOutput(log.Writer())
	log.SetOutput(&logs)
	const endpoint = "https://example.invalid/fixture-endpoint"
	const token = "token-test-synthetic"
	const proof = "hash-test-synthetic"
	t.Setenv("STORAGE_TYPE", "git")
	t.Setenv("GIT_API_URL", endpoint)
	t.Setenv("GIT_REPO", "fixture/repo")
	t.Setenv("GIT_TOKEN", token)
	if _, err := config.Load(); err != nil {
		t.Fatal("合成配置应能加载")
	}
	git, err := NewGitProvider(endpoint, token, "fixture/repo")
	if err != nil {
		t.Fatal("无法创建 Git 存储")
	}
	dav, err := NewWebDAVProvider(endpoint, "fixture-user", "fixture-password", "/")
	if err != nil {
		t.Fatal("无法创建 WebDAV 存储")
	}
	git.client.Transport = failedTransport{}
	dav.client.Transport = failedTransport{}
	for _, provider := range []Provider{git, dav} {
		_, err := provider.Get("", proof)
		if err == nil || strings.Contains(err.Error(), "fixture-response") {
			t.Fatal("远端错误应只保留状态信息")
		}
	}
	local, err := NewLocalProvider(t.TempDir())
	if err != nil {
		t.Fatal("无法创建本地存储")
	}
	_, _ = local.Get("", proof)
	if logs.Len() == 0 {
		t.Fatal("未捕获日志")
	}
	for _, marker := range []string{token[:10], proof[:8], "fixture-user", "fixture-endpoint", "fixture-response"} {
		if strings.Contains(logs.String(), marker) {
			t.Fatal("日志不应含认证片段、地址、用户名或响应正文")
		}
	}
}
