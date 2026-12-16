package platform

import (
	"context"
	"encoding/json"
	"os"
	"testing"

	"github.com/lizhenmiao/vault2fa/internal/brandicon"
)

func TestDefaultBrandRules(t *testing.T) {
	var defaults []struct {
		ID, Name         string
		Aliases, Domains []string
	}
	if err := json.Unmarshal(defaultBrands, &defaults); err != nil {
		t.Fatal(err)
	}
	names := map[string]string{}
	domains := map[string]string{}
	for _, item := range defaults {
		keys, err := brandAliases(item.Name, item.Aliases)
		if err != nil {
			t.Fatal(err)
		}
		for _, key := range keys {
			if owner := names[key]; owner != "" {
				t.Fatalf("名称 %q 同时属于 %s 和 %s", key, owner, item.ID)
			}
			names[key] = item.ID
		}
		for _, domain := range item.Domains {
			if owner := domains[domain]; owner != "" {
				t.Fatalf("域名 %q 同时属于 %s 和 %s", domain, owner, item.ID)
			}
			domains[domain] = item.ID
		}
	}
}

// 默认目录的联网检查只访问预设公开素材地址。
func TestDefaultBrandSources(t *testing.T) {
	if os.Getenv("VAULT_TEST_BRAND_NETWORK") != "1" {
		t.Skip("需要 VAULT_TEST_BRAND_NETWORK=1")
	}
	var defaults []struct{ ID, URL string }
	if err := json.Unmarshal(defaultBrands, &defaults); err != nil {
		t.Fatal(err)
	}
	for _, item := range defaults {
		t.Run(item.ID, func(t *testing.T) {
			t.Parallel()
			icons, err := brandicon.Import(context.Background(), "library", item.URL, nil, nil, false)
			if err != nil || len(icons) != 1 {
				t.Fatalf("下载或转换失败：%v", err)
			}
		})
	}
}
