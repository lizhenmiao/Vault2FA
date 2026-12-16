package brandicon

import (
	"bytes"
	"image/png"
	"net/netip"
	"net/url"
	"strings"
	"testing"
)

func TestSourceValidation(t *testing.T) {
	allowed := []string{"icons.example.com", "assets.example.com"}
	for _, addr := range []string{"https://icons.example.com/logo.png", "https://assets.example.com:443/logo.png"} {
		if _, err := Source("image", addr, allowed); err != nil {
			t.Fatalf("%s: %v", addr, err)
		}
	}
	for _, addr := range []string{"http://icons.example.com/logo.png", "https://unknown.example.com/logo.png", "https://icons.example.com:8080/logo.png"} {
		if _, err := Source("image", addr, allowed); err == nil {
			t.Fatalf("来源应拒绝 %s", addr)
		}
	}
	for _, ip := range []string{"127.0.0.1", "10.0.0.1", "169.254.1.1", "100.64.0.1", "::1", "fc00::1", "::ffff:192.168.0.1"} {
		if publicIP(netip.MustParseAddr(ip)) {
			t.Fatalf("地址应拒绝 %s", ip)
		}
	}
	if !publicIP(netip.MustParseAddr("1.1.1.1")) || !publicIP(netip.MustParseAddr("2606:4700:4700::1111")) {
		t.Fatal("公网地址不应被拒绝")
	}
	got, err := Source("library", "logos:openai-icon", nil)
	if err != nil || got != "https://api.iconify.design/logos/openai-icon.svg" {
		t.Fatalf("图标库地址 %s: %v", got, err)
	}
}

func TestWebsiteCandidates(t *testing.T) {
	page, _ := url.Parse("https://icons.example.com/product/index.html")
	result := candidates([]byte(`<head><link rel="shortcut icon" href="logo.png"><link rel="apple-touch-icon" href="/touch.png"></head><body><link rel="icon" href="/ignored.png"></body>`), page)
	var paths []string
	for _, candidate := range result {
		paths = append(paths, candidate.Path)
	}
	if strings.Join(paths, ",") != "/product/logo.png,/touch.png,/favicon.ico" {
		t.Fatalf("候选地址 %v", paths)
	}
}

func TestNormalizeImage(t *testing.T) {
	body := []byte(`<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 24 24"><path fill="currentColor" d="M0 0h24v24H0z"/></svg>`)
	img, err := PNG(body)
	if err != nil {
		t.Fatal(err)
	}
	cfg, err := png.DecodeConfig(bytes.NewReader(img))
	if err != nil || cfg.Width != size || cfg.Height != size {
		t.Fatalf("PNG 尺寸 %v: %v", cfg, err)
	}
	if _, err = PNG(img); err != nil {
		t.Fatal(err)
	}

	for _, input := range [][]byte{
		[]byte(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><script> </script></svg>`),
		[]byte(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><image href="https://example.com/asset.png"/></svg>`),
		[]byte("not an image"),
		make([]byte, MaxInput+1),
	} {
		if _, err := PNG(input); err == nil {
			t.Fatal("应拒绝不支持的图片")
		}
	}
}
