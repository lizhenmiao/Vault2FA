package platform

// 服务图标目录是全站共享数据。账号与图标的关联仍由浏览器保存在加密记录中。
import (
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/lizhenmiao/vault2fa/internal/brandicon"
	"golang.org/x/text/unicode/norm"
)

//go:embed brand_defaults.json
var defaultBrands []byte

const brandColumns = "id,name,aliases,domains,version,enabled,built_in,revision,source_kind,source_url,image_url,last_success,last_error,updated_at"

type brandEntry struct {
	ID      string   `json:"id"`
	Name    string   `json:"name"`
	Aliases []string `json:"aliases"`
	Domains []string `json:"domains"`
	Version string   `json:"version"`
}

type brandDetails struct {
	brandEntry
	Enabled     bool       `json:"enabled"`
	BuiltIn     bool       `json:"builtIn"`
	Revision    int64      `json:"revision"`
	SourceKind  string     `json:"sourceKind"`
	SourceURL   string     `json:"sourceURL"`
	ImageURL    string     `json:"imageURL"`
	LastSuccess *time.Time `json:"lastSuccess"`
	LastError   string     `json:"lastError"`
	UpdatedAt   time.Time  `json:"updatedAt"`
}

type brandInput struct {
	Name       string
	Aliases    []string
	Domains    []string
	Enabled    bool
	Revision   int64
	SourceKind string
	SourceURL  string
	ImageURL   string
	Data       []byte
}

var brandChanged = failure{409, "图标已被更新，请重新加载后再试"}
var brandMissing = failure{404, "没有找到该图标"}

func scanBrand(row pgx.Row) (brandDetails, error) {
	var b brandDetails
	err := row.Scan(&b.ID, &b.Name, &b.Aliases, &b.Domains, &b.Version, &b.Enabled, &b.BuiltIn, &b.Revision,
		&b.SourceKind, &b.SourceURL, &b.ImageURL, &b.LastSuccess, &b.LastError, &b.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return b, brandMissing
	}
	return b, err
}

func normalizedAlias(value string) string {
	return strings.ToLower(strings.Join(strings.Fields(norm.NFKC.String(value)), " "))
}

func uniqueValues(values []string, limit int, normalize func(string) (string, error)) ([]string, error) {
	if len(values) > limit {
		return nil, failure{400, "匹配项数量超过限制"}
	}
	result := []string{}
	for _, value := range values {
		if strings.TrimSpace(value) == "" {
			continue
		}
		key, err := normalize(value)
		if err != nil {
			return nil, err
		}
		if !slices.Contains(result, key) {
			result = append(result, key)
		}
	}
	return result, nil
}

func brandAliases(name string, aliases []string) ([]string, error) {
	keys, err := uniqueValues(append([]string{name}, aliases...), 26, func(value string) (string, error) {
		key := normalizedAlias(value)
		if utf8.RuneCountInString(key) > 80 {
			return "", failure{400, "每个名称或别名最多 80 个字符"}
		}
		return key, nil
	})
	if len(keys) > 25 {
		return nil, failure{400, "每个图标最多使用 25 个名称和别名"}
	}
	return keys, err
}

func brandDomains(values []string, limit int) ([]string, error) {
	return uniqueValues(values, limit, func(value string) (string, error) {
		key, err := brandicon.Domain(value)
		if err != nil {
			return "", failure{400, "请输入有效域名，不含协议、端口或路径"}
		}
		return key, nil
	})
}

// seedBrandIcons 只插入缺失的默认项。已编辑或停用的项继续以数据库为准。
func seedBrandIcons(ctx context.Context, db *pgxpool.Pool) error {
	var defaults []struct {
		ID, Name, URL    string
		Aliases, Domains []string
	}
	if err := json.Unmarshal(defaultBrands, &defaults); err != nil {
		return err
	}
	tx, err := db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, "LOCK TABLE brand_icons IN SHARE ROW EXCLUSIVE MODE"); err != nil {
		return err
	}
	for _, b := range defaults {
		aliases, err := brandAliases(b.Name, b.Aliases)
		if err != nil {
			return err
		}
		domains, err := brandDomains(b.Domains, 24)
		if err != nil {
			return err
		}
		source, err := brandicon.Source("library", b.URL, nil)
		if err != nil {
			return err
		}
		if _, err = tx.Exec(ctx, `INSERT INTO brand_icons (id,name,aliases,domains,source_kind,source_url,built_in)
			SELECT $1,$2,$3,$4,'library',$5,true
			WHERE NOT EXISTS (SELECT 1 FROM brand_icons WHERE aliases && $3::text[] OR domains && $4::text[])
			ON CONFLICT (id) DO NOTHING`, b.ID, b.Name, aliases, domains, source); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

// brandCatalog 只提供匹配字段和同源版本号，不返回管理员配置的地址。
func (a *API) brandCatalog(w http.ResponseWriter, r *http.Request, _ user) error {
	rows, err := a.db.Query(r.Context(), "SELECT id,name,aliases,domains,version FROM brand_icons WHERE enabled ORDER BY name,id")
	if err != nil {
		return err
	}
	defer rows.Close()
	result := []brandEntry{}
	for rows.Next() {
		var b brandEntry
		if err = rows.Scan(&b.ID, &b.Name, &b.Aliases, &b.Domains, &b.Version); err != nil {
			return err
		}
		result = append(result, b)
	}
	if err = rows.Err(); err != nil {
		return err
	}
	return send(w, result)
}

// brandAsset 仅向已登录的客户端返回启用中的 PNG。相同内容使用稳定的版本地址。
func (a *API) brandAsset(w http.ResponseWriter, r *http.Request) {
	version := chi.URLParam(r, "version")
	sessionCookie, err := r.Cookie(a.cookieName())
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
	if err != nil || r.Header.Get("Sec-Fetch-Site") == "cross-site" || !brandicon.ValidAssetVersion(version) {
		http.NotFound(w, r)
		return
	}
	var storedVersion string
	err = a.db.QueryRow(r.Context(), `SELECT version FROM brand_icons WHERE id=$1 AND version=$2 AND enabled
		AND EXISTS (SELECT 1 FROM v2_sessions s JOIN v2_users u ON u.id=s.owner_id
		WHERE s.digest=$3 AND s.expires>now() AND NOT u.disabled)`,
		chi.URLParam(r, "id"), version, digest(sessionCookie.Value)).Scan(&storedVersion)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	data, err := a.brandAssets.Read(storedVersion)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Cache-Control", "private, max-age=86400, immutable")
	w.Header().Set("Content-Type", "image/png")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	_, _ = w.Write(data)
}

func (a *API) brandHosts(ctx context.Context) ([]string, error) {
	var hosts []string
	err := a.db.QueryRow(ctx, "SELECT hosts FROM brand_sources").Scan(&hosts)
	return hosts, err
}

func (a *API) brandSources(w http.ResponseWriter, r *http.Request, actor user) error {
	if !actor.Admin {
		return denied
	}
	ctx := r.Context()
	if r.Method == http.MethodGet {
		hosts, err := a.brandHosts(ctx)
		if err != nil {
			return err
		}
		return send(w, hosts)
	}
	var body struct{ Hosts []string }
	if read(r, &body) != nil {
		return invalid
	}
	hosts, err := brandDomains(body.Hosts, 64)
	if err != nil {
		return err
	}
	if _, err = a.db.Exec(ctx, "UPDATE brand_sources SET hosts=$1", hosts); err != nil {
		return err
	}
	return send(w, hosts)
}

func (a *API) brandAdmin(w http.ResponseWriter, r *http.Request, actor user) error {
	if !actor.Admin {
		return denied
	}
	ctx := r.Context()
	if r.Method == http.MethodGet {
		rows, err := a.db.Query(ctx, "SELECT "+brandColumns+" FROM brand_icons ORDER BY name,id")
		if err != nil {
			return err
		}
		defer rows.Close()
		result := []brandDetails{}
		for rows.Next() {
			entry, err := scanBrand(rows)
			if err != nil {
				return err
			}
			result = append(result, entry)
		}
		if err = rows.Err(); err != nil {
			return err
		}
		return send(w, result)
	}

	var body brandInput
	if read(r, &body) != nil {
		return invalid
	}
	body.Name = strings.TrimSpace(body.Name)
	if body.Name == "" {
		return failure{400, "请输入服务名称"}
	}
	aliases, err := brandAliases(body.Name, body.Aliases)
	if err != nil {
		return err
	}
	domains, err := brandDomains(body.Domains, 24)
	if err != nil {
		return err
	}
	hosts, err := a.brandHosts(ctx)
	if err != nil {
		return err
	}
	id := chi.URLParam(r, "id")
	var image []byte
	if len(body.Data) > 0 {
		image, err = brandicon.PNG(body.Data)
		if err != nil {
			return failure{400, err.Error()}
		}
	}

	tx, err := a.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	// 串行校验别名与域名冲突，避免不同管理员同时保存相同规则。
	if _, err = tx.Exec(ctx, "LOCK TABLE brand_icons IN SHARE ROW EXCLUSIVE MODE"); err != nil {
		return err
	}
	var previous brandDetails
	if id != "" {
		previous, err = scanBrand(tx.QueryRow(ctx, "SELECT "+brandColumns+" FROM brand_icons WHERE id=$1", id))
		if err != nil {
			return err
		}
		if previous.Revision != body.Revision {
			return brandChanged
		}
	}
	source, err := brandicon.Source(body.SourceKind, body.SourceURL, hosts)
	if err != nil {
		if id == "" || body.SourceKind != previous.SourceKind || body.SourceURL != previous.SourceURL {
			return failure{400, err.Error()}
		}
		source = previous.SourceURL
	}
	imageURL := ""
	if body.SourceKind == "website" && strings.TrimSpace(body.ImageURL) != "" {
		imageURL, err = brandicon.Source("image", body.ImageURL, hosts)
		if err != nil {
			if id == "" || body.ImageURL != previous.ImageURL {
				return failure{400, err.Error()}
			}
			imageURL = previous.ImageURL
		}
	}
	if image == nil && (id == "" || source != previous.SourceURL || imageURL != previous.ImageURL || body.SourceKind != previous.SourceKind) {
		return failure{400, "请先预览并选择图标"}
	}
	var conflict bool
	err = tx.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM brand_icons WHERE id<>$1 AND (aliases && $2 OR domains && $3))", id, aliases, domains).Scan(&conflict)
	if err != nil {
		return err
	}
	if conflict {
		return failure{409, "名称、别名或域名已被其他图标使用"}
	}

	var saved brandDetails
	if id == "" {
		var count int
		if err = tx.QueryRow(ctx, "SELECT count(*) FROM brand_icons").Scan(&count); err != nil {
			return err
		}
		if count >= 256 {
			return failure{409, "服务图标已达到 256 条"}
		}
	}
	version := ""
	if image != nil {
		version, err = a.brandAssets.Put(image)
		if err != nil {
			return brandAssetWriteFailed
		}
	}
	if id == "" {
		saved, err = scanBrand(tx.QueryRow(ctx, `INSERT INTO brand_icons
			(id,name,aliases,domains,enabled,source_kind,source_url,image_url,version,last_success)
			VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,now()) RETURNING `+brandColumns,
			randomID(), body.Name, aliases, domains, body.Enabled, body.SourceKind, source, imageURL, version))
	} else {
		saved, err = scanBrand(tx.QueryRow(ctx, `UPDATE brand_icons SET name=$2,aliases=$3,domains=$4,enabled=$5,source_kind=$6,source_url=$7,image_url=$8,
			version=COALESCE(NULLIF($9,''),version),
			last_success=CASE WHEN $9='' THEN last_success ELSE now() END,
			last_error=CASE WHEN $9='' THEN last_error ELSE '' END,
			revision=revision+1,updated_at=now() WHERE id=$1 RETURNING `+brandColumns,
			id, body.Name, aliases, domains, body.Enabled, body.SourceKind, source, imageURL, version))
	}
	if err != nil {
		return err
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	return send(w, saved)
}

func (a *API) acquireBrand() bool {
	select {
	case a.brandSlots <- struct{}{}:
		return true
	default:
		return false
	}
}

func (a *API) brandSearch(w http.ResponseWriter, r *http.Request, actor user) error {
	if !actor.Admin {
		return denied
	}
	if !a.acquireBrand() {
		return busy
	}
	defer func() { <-a.brandSlots }()
	matches, err := brandicon.Search(r.Context(), r.URL.Query().Get("q"))
	if err != nil {
		return failure{400, err.Error()}
	}
	return send(w, matches)
}

func (a *API) brandPreview(w http.ResponseWriter, r *http.Request, actor user) error {
	if !actor.Admin {
		return denied
	}
	if !a.acquireBrand() {
		return busy
	}
	defer func() { <-a.brandSlots }()
	var body struct {
		Kind, URL string
		Data      []byte
	}
	if read(r, &body) != nil {
		return invalid
	}
	hosts, err := a.brandHosts(r.Context())
	if err != nil {
		return err
	}
	candidates, err := brandicon.Import(r.Context(), body.Kind, body.URL, body.Data, hosts, true)
	if err != nil {
		return failure{400, err.Error()}
	}
	return send(w, candidates)
}

func (a *API) brandStoredPreview(w http.ResponseWriter, r *http.Request, actor user) error {
	if !actor.Admin {
		return denied
	}
	var version string
	err := a.db.QueryRow(r.Context(), "SELECT version FROM brand_icons WHERE id=$1 AND version<>''", chi.URLParam(r, "id")).Scan(&version)
	if errors.Is(err, pgx.ErrNoRows) {
		return brandMissing
	}
	if err != nil {
		return err
	}
	data, err := a.brandAssets.Read(version)
	if err != nil {
		return brandMissing
	}
	return send(w, data)
}

var brandAssetWriteFailed = failure{503, "图标文件写入失败，请检查图标目录的权限和可用空间"}

func recordBrandFailure(ctx context.Context, db *pgxpool.Pool, entry brandDetails, reason failure) error {
	tag, err := db.Exec(ctx, "UPDATE brand_icons SET last_error=$3,revision=revision+1,updated_at=now() WHERE id=$1 AND revision=$2", entry.ID, entry.Revision, reason.message)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return brandChanged
	}
	return reason
}

// refreshBrand 下载失败时记录原因。已有图片和版本保留。
func refreshBrand(ctx context.Context, db *pgxpool.Pool, store *brandicon.AssetStore, entry brandDetails, hosts []string) (brandDetails, error) {
	if entry.SourceKind == "upload" {
		return entry, failure{400, "本地图标请重新上传"}
	}
	var candidates []brandicon.Candidate
	var err error
	fetchContext, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	if entry.SourceKind == "website" && entry.ImageURL != "" {
		candidates, err = brandicon.Import(fetchContext, "image", entry.ImageURL, nil, hosts, false)
	}
	if len(candidates) == 0 || err != nil {
		candidates, err = brandicon.Import(fetchContext, entry.SourceKind, entry.SourceURL, nil, hosts, false)
	}
	if err != nil {
		return entry, recordBrandFailure(ctx, db, entry, failure{400, err.Error()})
	}
	chosen := candidates[0]
	version, err := store.Put(chosen.Data)
	if err != nil {
		return entry, recordBrandFailure(ctx, db, entry, brandAssetWriteFailed)
	}
	imageURL := entry.ImageURL
	if entry.SourceKind == "website" && chosen.URL != "" {
		imageURL = chosen.URL
	}
	saved, err := scanBrand(db.QueryRow(ctx, `UPDATE brand_icons SET version=$3,image_url=$4,last_success=now(),last_error='',
		revision=revision+1,updated_at=now() WHERE id=$1 AND revision=$2 RETURNING `+brandColumns,
		entry.ID, entry.Revision, version, imageURL))
	if errors.Is(err, brandMissing) {
		return entry, brandChanged
	}
	return saved, err
}

func (a *API) brandRefresh(w http.ResponseWriter, r *http.Request, actor user) error {
	if !actor.Admin {
		return denied
	}
	if !a.acquireBrand() {
		return busy
	}
	defer func() { <-a.brandSlots }()
	ctx := r.Context()
	b, err := scanBrand(a.db.QueryRow(ctx, "SELECT "+brandColumns+" FROM brand_icons WHERE id=$1", chi.URLParam(r, "id")))
	if err != nil {
		return err
	}
	hosts, err := a.brandHosts(ctx)
	if err != nil {
		return err
	}
	b, err = refreshBrand(ctx, a.db, a.brandAssets, b, hosts)
	if err != nil {
		return err
	}
	return send(w, b)
}

// WarmDefaultBrandIcons 在后台下载尚未缓存的默认图标，避免阻塞启动和登录。
func WarmDefaultBrandIcons(ctx context.Context, db *pgxpool.Pool, store *brandicon.AssetStore) {
	rows, err := db.Query(ctx, "SELECT "+brandColumns+" FROM brand_icons WHERE built_in AND enabled AND source_kind='library'")
	if err != nil {
		return
	}
	entries := []brandDetails{}
	for rows.Next() {
		b, err := scanBrand(rows)
		if err == nil {
			entries = append(entries, b)
		}
	}
	rows.Close()
	for _, entry := range entries {
		if ctx.Err() != nil {
			return
		}
		if _, err := store.Read(entry.Version); err == nil {
			continue
		}
		_, _ = refreshBrand(ctx, db, store, entry, nil)
	}
}
