// Package brandicon 从经批准的来源下载服务图标，并生成同源可用的静态图片。
package brandicon

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"golang.org/x/net/html"
	"golang.org/x/net/idna"
)

const (
	MaxInput    = 512 << 10
	libraryHost = "api.iconify.design"
)

var (
	errSource   = errors.New("请使用已允许的公开 HTTPS 来源")
	errFetch    = errors.New("获取图标失败，请检查地址和来源站点")
	errSize     = errors.New("图片或网页超过允许大小")
	hostPattern = regexp.MustCompile(`^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$`)
	libraryName = regexp.MustCompile(`^(thesvg-color|thesvg|logos):[a-z0-9][a-z0-9-]{0,100}$`)
)

// Domain 将管理员输入和 DNS 返回的域名规范为精确的 ASCII 主机名。
func Domain(value string) (string, error) {
	value, err := idna.Lookup.ToASCII(strings.TrimSuffix(strings.TrimSpace(value), "."))
	if err != nil || len(value) > 253 || !strings.Contains(value, ".") || net.ParseIP(value) != nil {
		return "", errSource
	}
	value = strings.ToLower(value)
	for _, part := range strings.Split(value, ".") {
		if !hostPattern.MatchString(part) {
			return "", errSource
		}
	}
	return value, nil
}

var restrictedIPs = []netip.Prefix{
	netip.MustParsePrefix("0.0.0.0/8"), netip.MustParsePrefix("100.64.0.0/10"),
	netip.MustParsePrefix("192.0.0.0/24"), netip.MustParsePrefix("192.0.2.0/24"),
	netip.MustParsePrefix("192.88.99.0/24"), netip.MustParsePrefix("198.18.0.0/15"),
	netip.MustParsePrefix("198.51.100.0/24"), netip.MustParsePrefix("203.0.113.0/24"),
	netip.MustParsePrefix("240.0.0.0/4"), netip.MustParsePrefix("2001::/23"),
	netip.MustParsePrefix("2001:db8::/32"), netip.MustParsePrefix("2002::/16"),
	netip.MustParsePrefix("3fff::/20"),
}

func publicIP(ip netip.Addr) bool {
	ip = ip.Unmap()
	if !ip.IsGlobalUnicast() || ip.IsPrivate() || (ip.Is6() && !netip.MustParsePrefix("2000::/3").Contains(ip)) {
		return false
	}
	for _, subnet := range restrictedIPs {
		if subnet.Contains(ip) {
			return false
		}
	}
	return true
}

func sourceURL(value string, allowed []string) (*url.URL, error) {
	if len(value) > 2048 {
		return nil, errSource
	}
	u, err := url.Parse(strings.TrimSpace(value))
	if err != nil || u.Scheme != "https" || u.User != nil || u.Fragment != "" || (u.Port() != "" && u.Port() != "443") {
		return nil, errSource
	}
	host, err := Domain(u.Hostname())
	if err != nil {
		return nil, errSource
	}
	tld := host[strings.LastIndexByte(host, '.')+1:]
	if tld == "localhost" || tld == "local" || tld == "internal" || tld == "onion" || tld == "test" || tld == "invalid" {
		return nil, errSource
	}
	for _, candidate := range allowed {
		if candidate == host {
			u.Host = host
			return u, nil
		}
	}
	return nil, errSource
}

func libraryURL(name string) string {
	prefix, icon, _ := strings.Cut(name, ":")
	return "https://" + libraryHost + "/" + prefix + "/" + icon + ".svg"
}

// Source 校验来源配置并返回规范值。库素材只接受固定图标集中的标识。
func Source(kind, value string, allowed []string) (string, error) {
	value = strings.TrimSpace(value)
	switch kind {
	case "upload":
		if value == "" {
			return "", nil
		}
	case "library":
		if u, err := sourceURL(value, []string{libraryHost}); err == nil && u.RawQuery == "" {
			path := strings.Split(strings.TrimPrefix(u.Path, "/"), "/")
			if len(path) == 2 && strings.HasSuffix(path[1], ".svg") {
				value = path[0] + ":" + strings.TrimSuffix(path[1], ".svg")
			}
		}
		if libraryName.MatchString(value) {
			return libraryURL(value), nil
		}
	case "image", "website":
		u, err := sourceURL(value, allowed)
		if err != nil {
			return "", err
		}
		return u.String(), nil
	}
	return "", errors.New("图标来源无效")
}

type fetcher struct {
	allowed []string
	client  *http.Client
}

func newFetcher(allowed []string) fetcher {
	f := fetcher{allowed: allowed}
	dialer := net.Dialer{Timeout: 3 * time.Second}
	f.client = &http.Client{
		Timeout: 5 * time.Second,
		Transport: &http.Transport{
			DisableKeepAlives:      true,
			TLSHandshakeTimeout:    3 * time.Second,
			MaxResponseHeaderBytes: 32 << 10,
			// 先验证全部解析结果，再连接已经验证的 IP。TLS 仍验证原始域名。
			DialContext: func(ctx context.Context, network, address string) (net.Conn, error) {
				host, port, err := net.SplitHostPort(address)
				if err != nil || port != "443" {
					return nil, errSource
				}
				addresses, err := net.DefaultResolver.LookupNetIP(ctx, "ip", host)
				if err != nil || len(addresses) == 0 {
					return nil, errFetch
				}
				for _, ip := range addresses {
					if !publicIP(ip) {
						return nil, errSource
					}
				}
				for _, ip := range addresses {
					conn, err := dialer.DialContext(ctx, network, net.JoinHostPort(ip.String(), port))
					if err == nil {
						return conn, nil
					}
				}
				return nil, errFetch
			},
		},
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= 4 {
				return errFetch
			}
			next, err := sourceURL(req.URL.String(), allowed)
			if err == nil {
				req.URL = next
			}
			return err
		},
	}
	return f
}

// 图标库域名固定，可以使用部署者的 HTTPS_PROXY。自定义来源仍走公网地址校验。
func newLibraryFetcher() fetcher {
	f := newFetcher([]string{libraryHost})
	target := &url.URL{Scheme: "https", Host: libraryHost}
	proxy, err := http.ProxyFromEnvironment(&http.Request{URL: target})
	if err == nil && proxy != nil {
		f.client.Transport = &http.Transport{
			Proxy:                  http.ProxyURL(proxy),
			DisableKeepAlives:      true,
			TLSHandshakeTimeout:    3 * time.Second,
			MaxResponseHeaderBytes: 32 << 10,
		}
	}
	return f
}

func (f fetcher) get(ctx context.Context, location string) ([]byte, *url.URL, error) {
	u, err := sourceURL(location, f.allowed)
	if err != nil {
		return nil, nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return nil, nil, errSource
	}
	res, err := f.client.Do(req)
	if err != nil {
		if errors.Is(err, errSource) {
			return nil, nil, errSource
		}
		return nil, nil, errFetch
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, nil, errFetch
	}
	if res.ContentLength > MaxInput {
		return nil, nil, errSize
	}
	body, err := io.ReadAll(io.LimitReader(res.Body, MaxInput+1))
	if err != nil {
		return nil, nil, errFetch
	}
	if len(body) > MaxInput {
		return nil, nil, errSize
	}
	return body, res.Request.URL, nil
}

type Candidate struct {
	Label string `json:"label"`
	Data  []byte `json:"data"`
	URL   string `json:"url,omitempty"`
}

func candidates(body []byte, page *url.URL) (result []*url.URL) {
	tokenizer := html.NewTokenizer(bytes.NewReader(body))
	seen := make(map[string]bool)
	for len(result) < 6 {
		next := tokenizer.Next()
		if next == html.ErrorToken {
			break
		}
		if next != html.StartTagToken && next != html.SelfClosingTagToken {
			continue
		}
		node := tokenizer.Token()
		if node.Data == "body" {
			break
		}
		if node.Data != "link" {
			continue
		}
		var href, rel, kind string
		for _, attr := range node.Attr {
			switch attr.Key {
			case "href":
				href = attr.Val
			case "rel":
				rel = strings.ToLower(attr.Val)
			case "type":
				kind, _, _ = mime.ParseMediaType(attr.Val)
			}
		}
		if !containsIconRel(rel) {
			continue
		}
		if kind != "" && !strings.HasPrefix(kind, "image/") {
			continue
		}
		if href == "" {
			continue
		}
		resolved, err := page.Parse(href)
		if err == nil && !seen[resolved.String()] {
			result = append(result, resolved)
			seen[resolved.String()] = true
		}
	}
	fallback := page.ResolveReference(&url.URL{Path: "/favicon.ico"})
	if !seen[fallback.String()] {
		result = append(result, fallback)
	}
	return result
}

func containsIconRel(value string) bool {
	for _, token := range strings.Fields(value) {
		if token == "icon" || token == "apple-touch-icon" || token == "apple-touch-icon-precomposed" {
			return true
		}
	}
	return false
}

// Import 从受限来源读取、验证并栅格化图标。网页模式返回可预览的候选图标。
func Import(ctx context.Context, kind, value string, upload []byte, allowed []string, multi bool) ([]Candidate, error) {
	value, err := Source(kind, value, allowed)
	if err != nil {
		return nil, err
	}
	if kind == "upload" {
		data, err := PNG(upload)
		if err != nil {
			return nil, err
		}
		return []Candidate{{Label: "上传图片", Data: data}}, nil
	}
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	f := newFetcher(allowed)
	if kind == "library" {
		f = newLibraryFetcher()
	}
	body, location, err := f.get(ctx, value)
	if kind != "website" {
		if err != nil {
			return nil, err
		}
		data, err := PNG(body)
		if err != nil {
			return nil, err
		}
		return []Candidate{{Label: "来源图标", Data: data}}, nil
	}
	if errors.Is(err, errSource) {
		return nil, err
	}
	if location == nil {
		location, _ = url.Parse(value)
	}
	results := []Candidate{}
	for _, candidate := range candidates(body, location) {
		data, finalURL, err := f.get(ctx, candidate.String())
		if err != nil {
			continue
		}
		normalized, err := PNG(data)
		if err != nil {
			continue
		}
		results = append(results, Candidate{Label: candidate.Hostname() + candidate.EscapedPath(), Data: normalized, URL: finalURL.String()})
		if !multi || len(results) >= 4 {
			break
		}
	}
	if len(results) == 0 {
		return nil, errors.New("没有找到可用的网站图标，请检查来源白名单或上传图片")
	}
	return results, nil
}

// Search 查询预先指定的公开品牌图标集合，浏览器无需连接外站。
func Search(ctx context.Context, query string) ([]string, error) {
	query = strings.TrimSpace(query)
	if query == "" || utf8.RuneCountInString(query) > 64 {
		return nil, errors.New("请输入 1 至 64 个字符的搜索词")
	}
	params := url.Values{"query": {query}, "prefixes": {"thesvg-color,thesvg,logos"}, "limit": {"32"}}
	data, _, err := newLibraryFetcher().get(ctx, "https://"+libraryHost+"/search?"+params.Encode())
	if err != nil {
		return nil, err
	}
	var response struct{ Icons []string }
	if err = json.Unmarshal(data, &response); err != nil {
		return nil, errFetch
	}
	matches := []string{}
	for _, icon := range response.Icons {
		if libraryName.MatchString(icon) {
			matches = append(matches, icon)
		}
		if len(matches) == 32 {
			break
		}
	}
	return matches, nil
}
