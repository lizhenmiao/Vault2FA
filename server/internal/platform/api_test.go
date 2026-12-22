package platform

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/lizhenmiao/vault2fa/internal/brandicon"
	"golang.org/x/time/rate"
)

// 在独立、随机命名的测试 schema 内验证数据库事务和真实会话。
func TestIsolation(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("需要 TEST_DATABASE_URL")
	}
	ctx := context.Background()
	cfg, err := pgxpool.ParseConfig(url)
	if err != nil {
		t.Fatal(err)
	}
	schemaName := "test_" + randomID()
	quoted := pgx.Identifier{schemaName}.Sanitize()
	cfg.ConnConfig.RuntimeParams["search_path"] = quoted
	db, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err = db.Exec(ctx, "CREATE SCHEMA "+quoted); err != nil {
		t.Fatal(err)
	}
	defer db.Exec(ctx, "DROP SCHEMA "+quoted+" CASCADE")
	setup := randomID()
	store, err := brandicon.OpenAssetStore(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	// 模拟已有数据库中的图片，确认校验失败时保留原列和原始字节。
	if _, err = db.Exec(ctx, schema); err != nil {
		t.Fatal(err)
	}
	var migrationImage bytes.Buffer
	sourceImage := image.NewNRGBA(image.Rect(0, 0, 2, 2))
	sourceImage.SetNRGBA(0, 0, color.NRGBA{R: 255, A: 255})
	if err = png.Encode(&migrationImage, sourceImage); err != nil {
		t.Fatal(err)
	}
	migrationData := migrationImage.Bytes()
	migrationVersion := brandicon.AssetVersion(migrationData)
	if _, err = db.Exec(ctx, "ALTER TABLE brand_icons ADD COLUMN image bytea"); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, "INSERT INTO brand_icons (id,name,source_kind,image) VALUES ('migrated-test','迁移测试','upload',$1)", migrationData); err != nil {
		t.Fatal(err)
	}
	if _, err = New(ctx, db, false, setup, store); !errors.Is(err, ErrBrandImageMigration) {
		t.Fatalf("迁移对错误版本应失败，收到 %v", err)
	}
	var savedMigrationData []byte
	if err = db.QueryRow(ctx, "SELECT image FROM brand_icons WHERE id='migrated-test'").Scan(&savedMigrationData); err != nil || !bytes.Equal(migrationData, savedMigrationData) {
		t.Fatalf("迁移失败后图片应仍在数据库中：%v", err)
	}
	if _, err = db.Exec(ctx, "UPDATE brand_icons SET version=$1 WHERE id='migrated-test'", migrationVersion); err != nil {
		t.Fatal(err)
	}
	h, err := New(ctx, db, false, setup, store)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = New(ctx, db, false, setup, store); err != nil {
		t.Fatalf("迁移后应能再次初始化：%v", err)
	}
	var hasImageColumn bool
	if err = db.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM pg_attribute
		WHERE attrelid='brand_icons'::regclass AND attname='image' AND NOT attisdropped)`).Scan(&hasImageColumn); err != nil || hasImageColumn {
		t.Fatalf("图片列应在迁移完成后移除：%v", err)
	}
	savedMigrationData, err = store.Read(migrationVersion)
	if err != nil || !bytes.Equal(migrationData, savedMigrationData) {
		t.Fatalf("迁移文件必须保持原始图片字节：%v", err)
	}
	r := chi.NewRouter()
	r.Mount("/api", h)

	type client struct {
		user
		cookie *http.Cookie
	}
	// 顺序执行的认证请求遵循服务端限速，避免快速测试机出现偶发 429。
	pacing := rate.NewLimiter(2, 10)
	call := func(c *client, method, path string, body interface{}, status int, dst interface{}) {
		t.Helper()
		if method == "POST" && (path == "register" || path == "login" || len(path) >= 7 && path[:7] == "access/") {
			if err := pacing.Wait(ctx); err != nil {
				t.Fatal(err)
			}
		}
		b, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest(method, "/api/"+path, bytes.NewReader(b))
		req.Header.Set("X-Vault2FA", "web")
		if c.cookie != nil {
			req.AddCookie(c.cookie)
			req.Header.Set("X-Account", c.ID)
		}
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if w.Code != status {
			t.Fatalf("%s %s: %d want %d", method, path, w.Code, status)
		}
		if cs := w.Result().Cookies(); len(cs) > 0 {
			c.cookie = cs[0]
		}
		if dst != nil {
			if err = json.Unmarshal(w.Body.Bytes(), dst); err != nil {
				t.Fatal(err)
			}
		}
	}
	encoded := func(n int) string { return base64.StdEncoding.EncodeToString(make([]byte, n)) }
	wrapped := wrap{box: box{Nonce: encoded(12), CT: encoded(48)}, Salt: encoded(32)}
	reg := func(c *client, email, invite string, status int) {
		call(c, "POST", "register", map[string]interface{}{"email": email, "loginProof": proofFixture(1), "recoveryProof": proofFixture(2), "invite": invite, "header": header{Format: 3, Master: wrapped, Recovery: wrapped}}, status, &c.user)
	}
	a, b := &client{}, &client{}
	reg(a, "a@example.com", setup, 200)
	if !a.Admin || !a.cookie.HttpOnly {
		t.Fatal("初始化失败")
	}
	var code string
	call(a, "POST", "admin/invite", nil, 200, &code)
	call(a, "PUT", "admin/domains", domainRule{Enabled: true, Domains: []string{"EXAMPLE.COM"}}, 200, nil)
	reg(&client{}, "blocked@sub.example.com", code, 403)
	reg(b, "b@example.com", code, 200)
	call(b, "GET", "admin/domains", nil, 403, nil)
	call(b, "PUT", "admin/domains", domainRule{Enabled: false}, 403, nil)
	call(a, "PUT", "admin/policy", map[string]string{"mode": "open"}, 200, nil)
	reg(&client{}, "blocked@sub.example.com", "", 403)
	call(a, "PUT", "admin/policy", map[string]string{"mode": "invite"}, 200, nil)
	reg(&client{}, "c@example.com", code, 403)
	call(b, "GET", "admin/users", nil, 403, nil)
	call(b, "GET", "admin/brand-icons", nil, 403, nil)
	call(&client{}, "GET", "brand-icons", nil, 401, nil)
	var seeded []brandEntry
	call(b, "GET", "brand-icons", nil, 200, &seeded)
	if len(seeded) < 19 {
		t.Fatalf("默认图标未初始化：%d", len(seeded))
	}
	fetchIcon := func(c *client, id, version string, status int) []byte {
		t.Helper()
		req := httptest.NewRequest(http.MethodGet, "/api/brand-assets/"+id+"/"+version, nil)
		if c.cookie != nil {
			req.AddCookie(c.cookie)
		}
		res := httptest.NewRecorder()
		r.ServeHTTP(res, req)
		if res.Code != status {
			t.Fatalf("图标访问状态 %d，预期 %d", res.Code, status)
		}
		return res.Body.Bytes()
	}
	if !bytes.Equal(fetchIcon(b, "migrated-test", migrationVersion, 200), migrationData) {
		t.Fatal("迁移前的图标链接应继续返回原图")
	}
	fetchIcon(&client{}, "migrated-test", migrationVersion, 404)

	// 用合成图片确认共享目录、启停权限和预览保存行为。
	sample := image.NewNRGBA(image.Rect(0, 0, 2, 2))
	sample.SetNRGBA(0, 0, color.NRGBA{B: 255, A: 255})
	var upload bytes.Buffer
	if err = png.Encode(&upload, sample); err != nil {
		t.Fatal(err)
	}
	data := brandInput{Name: "公司测试服务", Aliases: []string{"Company test"}, Domains: []string{"company.local"},
		Enabled: true, SourceKind: "upload", Data: upload.Bytes()}
	var created brandDetails
	call(a, "POST", "admin/brand-icons", data, 200, &created)
	if created.Version == "" || created.LastSuccess == nil {
		t.Fatal("图片未保存")
	}
	call(a, "POST", "admin/brand-icons", data, 409, nil)
	var stored []byte
	call(a, "GET", "admin/brand-icons/"+created.ID+"/preview", nil, 200, &stored)
	if _, err := png.Decode(bytes.NewReader(stored)); err != nil {
		t.Fatal(err)
	}
	fileData, err := store.Read(created.Version)
	if err != nil || !bytes.Equal(stored, fileData) || !bytes.Equal(fetchIcon(b, created.ID, created.Version, 200), fileData) {
		t.Fatalf("图片预览和展示必须使用磁盘文件：%v", err)
	}
	data.Data, data.Revision, data.Enabled = nil, created.Revision, false
	call(a, "PUT", "admin/brand-icons/"+created.ID, data, 200, &created)
	fetchIcon(b, created.ID, created.Version, 404)
	var catalog []brandEntry
	call(b, "GET", "brand-icons", nil, 200, &catalog)
	for _, entry := range catalog {
		if entry.ID == created.ID {
			t.Fatal("停用图标仍在共享目录中")
		}
	}
	call(a, "GET", "me", nil, 200, &a.user)
	d := delta{Revision: 1, Items: map[string]box{"one": {Nonce: encoded(12), CT: encoded(48)}}}
	call(a, "PUT", "vault", d, 200, nil)
	call(a, "PUT", "vault", d, 409, nil)
	var other delta
	call(b, "GET", "vault?after=0", nil, 200, &other)
	if len(other.Items) != 0 || other.Revision != 1 {
		t.Fatal("用户数据未隔离")
	}
	var mine delta
	call(a, "GET", "vault?after=1", nil, 200, &mine)
	if len(mine.Items) != 1 || mine.Revision != 2 || !mine.Header.valid() {
		t.Fatal("增量同步失败")
	}
	// 两个用户可以拥有相同的条目 ID，清空只影响当前用户和已确认的版本。
	item := d.Items["one"]
	call(b, "PUT", "vault", delta{Revision: 1, Items: map[string]box{"one": item, "foreign": item}}, 200, nil)
	call(a, "PUT", "vault", delta{Revision: 2, Items: map[string]box{
		"keep": item, "folders": item, "second": item, "third": item,
	}}, 200, nil)
	call(a, "PUT", "vault", pushRequest{delta: delta{Revision: 3}, Purge: []string{"folders"}}, 400, nil)
	call(a, "PUT", "vault", pushRequest{delta: delta{Revision: 3}, Purge: []string{"one", "foreign"}}, 409, nil)
	call(a, "PUT", "vault", pushRequest{delta: delta{Revision: 2}, Purge: []string{"one"}}, 409, nil)
	var revision int64
	call(a, "PUT", "vault", pushRequest{delta: delta{Revision: 3}, Purge: []string{"one"}}, 200, &revision)
	if revision != 4 {
		t.Fatalf("单条永久删除后版本应为 4，收到 %d", revision)
	}
	call(a, "GET", "vault?after=3", nil, 409, nil)
	var replacement pullResult
	call(a, "GET", "vault?after=3&acceptFull=1", nil, 200, &replacement)
	if !replacement.Full || replacement.Revision != 4 || len(replacement.Items) != 4 || replacement.Items["keep"] != item || replacement.Items["one"] != (box{}) {
		t.Fatal("跨过永久删除的设备必须收到完整快照，且不能再次收到已删除的密文")
	}
	call(a, "PUT", "vault", pushRequest{delta: delta{Revision: 4}, Purge: []string{"second", "third"}}, 200, &revision)
	if revision != 5 {
		t.Fatalf("批量永久删除后版本应为 5，收到 %d", revision)
	}
	call(a, "PUT", "vault", delta{Revision: 4, Items: map[string]box{"second": item}}, 409, nil)
	var full delta
	call(a, "GET", "vault?after=0", nil, 200, &full)
	if len(full.Items) != 2 || full.Items["keep"] != item || full.Items["folders"] != item {
		t.Fatal("清空回收站后应保留正常条目与文件夹")
	}
	var current pullResult
	call(a, "GET", "vault?after=5&acceptFull=1", nil, 200, &current)
	if current.Full || current.Revision != 5 || len(current.Items) != 0 {
		t.Fatal("已同步的设备应继续使用增量同步")
	}
	call(b, "GET", "vault?after=0", nil, 200, &other)
	if len(other.Items) != 2 || other.Items["one"] != item || other.Revision != 2 {
		t.Fatal("永久删除影响了其他用户的数据")
	}
	call(&client{user: b.user, cookie: a.cookie}, "PUT", "vault", d, 401, nil)
	call(a, "PUT", "admin/users/"+b.ID, map[string]bool{"disabled": true}, 200, nil)
	call(b, "GET", "vault?after=0", nil, 401, nil)
	call(&client{}, "POST", "access/preview", map[string]string{"email": b.Email, "proof": proofFixture(2), "action": "recover"}, 403, nil)
	for _, tc := range []struct{ email, proof, want string }{
		{"b@example.com", proofFixture(3), badAccess.message},
		{"unknown@example.com", proofFixture(1), badAccess.message},
		{"b@example.com", proofFixture(1), "账号已停用，请联系管理员"},
	} {
		c := &client{}
		var result struct{ Error string }
		call(c, "POST", "login", map[string]string{"email": tc.email, "proof": tc.proof}, 403, &result)
		if result.Error != tc.want || c.cookie != nil {
			t.Fatalf("登录失败提示或会话不正确：%q", result.Error)
		}
	}
	call(a, "PUT", "admin/users/"+b.ID, map[string]bool{"disabled": false}, 200, nil)
	newLogin := &client{}
	call(newLogin, "POST", "login", map[string]string{"email": "b@example.com", "proof": proofFixture(1)}, 200, &newLogin.user)
	if newLogin.ID != b.ID || newLogin.cookie == nil {
		t.Fatal("重新启用后应能创建新会话")
	}
	call(b, "GET", "vault?after=0", nil, 401, nil)
	var users []struct{ LastLoginAt *string }
	call(a, "GET", "admin/users", nil, 200, &users)
	if len(users) != 2 || users[1].LastLoginAt == nil {
		t.Fatal("管理员应能查看最近登录时间")
	}
	call(a, "DELETE", "admin/users/"+b.ID+"/sessions", nil, 200, nil)
	call(newLogin, "GET", "me", nil, 401, nil)
	call(a, "DELETE", "admin/users/"+a.ID+"/sessions", nil, 403, nil)
	call(a, "PUT", "vault", delta{Revision: 5, Header: full.Header}, 400, nil)
	// 模拟原双密码记录，检查迁移、改密和恢复时的密文与版本。
	salt := digest("test-salt")
	if _, err = db.Exec(ctx, "UPDATE v2_users SET salt=$1,password_hash=$2,recovery_hash=NULL WHERE id=$3", salt, hash("test-account-password", salt), b.ID); err != nil {
		t.Fatal(err)
	}
	c := &client{}
	check := accessCheck{Email: b.Email, Proof: "test-account-password"}
	var preview delta
	call(c, "POST", "access/preview", map[string]string{"email": b.Email, "proof": check.Proof, "action": "upgrade"}, 200, &preview)
	if c.cookie != nil || preview.Revision != 2 || len(preview.Items) != 2 {
		t.Fatal("预检应只返回密文")
	}
	upgrade := accessUpdate{accessCheck: check, Revision: 1, credentials: credentials{proofFixture(3), proofFixture(4)}}
	call(c, "POST", "access/upgrade", upgrade, 409, nil)
	upgrade.Revision = 2
	call(c, "POST", "access/upgrade", upgrade, 200, &c.user)
	call(c, "POST", "access/upgrade", upgrade, 403, nil)
	var migrated delta
	call(c, "GET", "vault?after=0", nil, 200, &migrated)
	if migrated.Revision != preview.Revision || *migrated.Header != *preview.Header || migrated.Items["one"] != item || c.ID != b.ID {
		t.Fatal("迁移必须保留信封、版本、条目和用户标识")
	}
	updated := *migrated.Header
	updated.Master.Salt = proofFixture(5)
	change := accessUpdate{accessCheck: accessCheck{b.Email, proofFixture(3)}, Revision: 2, Header: &updated, credentials: credentials{LoginProof: proofFixture(6)}}
	call(c, "POST", "access/change", change, 200, nil)
	call(&client{}, "POST", "login", change.accessCheck, 403, nil)
	recovered := &client{}
	recoveryCheck := map[string]string{"email": b.Email, "proof": proofFixture(4), "action": "recover"}
	call(recovered, "POST", "access/preview", recoveryCheck, 200, nil)
	updated.Master.Salt = proofFixture(7)
	updated.Recovery.Salt = proofFixture(8)
	reset := accessUpdate{accessCheck: accessCheck{b.Email, proofFixture(4)}, Revision: 3, Header: &updated, credentials: credentials{proofFixture(9), proofFixture(10)}}
	call(recovered, "POST", "access/recover", reset, 200, &recovered.user)
	call(c, "GET", "me", nil, 401, nil)
	call(&client{}, "POST", "access/preview", recoveryCheck, 403, nil)
	call(recovered, "GET", "vault?after=0", nil, 200, &migrated)
	if migrated.Revision != 4 || *migrated.Header != updated || migrated.Items["one"] != item {
		t.Fatal("重置后应保留密文并更新两份封装")
	}
	call(a, "POST", "logout", nil, 200, nil)
	call(a, "GET", "me", nil, 401, nil)
}
