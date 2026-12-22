package main

import (
	"context"
	"embed"
	"errors"
	"io"
	"io/fs"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/joho/godotenv"
	"github.com/lizhenmiao/vault2fa/internal/brandicon"
	"github.com/lizhenmiao/vault2fa/internal/logger"
	"github.com/lizhenmiao/vault2fa/internal/platform"
)

//go:embed all:static
var staticFiles embed.FS

func main() {
	_ = godotenv.Load()
	if dir := os.Getenv("LOG_DIR"); dir != "" {
		log.SetOutput(io.MultiWriter(os.Stderr, logger.NewDailyWriter(dir)))
	}
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		log.Fatal("请设置 DATABASE_URL，旧版保险库请在登录后导入")
	}
	db, err := pgxpool.New(ctx, url)
	if err != nil {
		log.Fatal("数据库配置错误")
	}
	defer db.Close()
	brandDirectory := os.Getenv("BRAND_ICON_DIR")
	if brandDirectory == "" {
		brandDirectory = "./data/backend/brand-icons"
	}
	brandAssets, err := brandicon.OpenAssetStore(brandDirectory)
	if err != nil {
		log.Fatalf("打开图标目录失败，请检查挂载和写权限（%v）", err)
	}
	defer brandAssets.Close()
	api, err := platform.New(ctx, db, os.Getenv("COOKIE_SECURE") != "false", os.Getenv("BOOTSTRAP_CODE"), brandAssets)
	if errors.Is(err, platform.ErrBrandImageMigration) || errors.Is(err, platform.ErrSchemaMismatch) {
		log.Fatal(err)
	}
	if err != nil {
		log.Fatal("数据库连接或初始化失败，请检查 PostgreSQL")
	}
	go platform.WarmDefaultBrandIcons(ctx, db, brandAssets)
	r := chi.NewRouter()
	r.Use(middleware.Recoverer)
	r.Use(func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("X-Content-Type-Options", "nosniff")
			w.Header().Set("Referrer-Policy", "no-referrer")
			w.Header().Set("Content-Security-Policy", "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
			next.ServeHTTP(w, r)
		})
	})
	r.Mount("/api", api)
	r.Get("/health", func(w http.ResponseWriter, r *http.Request) {
		if db.Ping(r.Context()) != nil {
			w.WriteHeader(503)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"status":"ok"}`))
	})
	static, _ := fs.Sub(staticFiles, "static")
	files := http.FileServer(http.FS(static))
	r.Get("/*", func(w http.ResponseWriter, r *http.Request) {
		if !strings.Contains(r.URL.Path, ".") {
			r.URL.Path = "/"
		}
		files.ServeHTTP(w, r)
	})
	port := os.Getenv("PORT")
	if port == "" {
		port = "3000"
	}
	srv := &http.Server{Addr: os.Getenv("HOST") + ":" + port, Handler: r, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 30 * time.Second, WriteTimeout: 45 * time.Second, IdleTimeout: time.Minute}
	go func() {
		<-ctx.Done()
		shutdown, stop := context.WithTimeout(context.Background(), 5*time.Second)
		defer stop()
		_ = srv.Shutdown(shutdown)
	}()
	log.Printf("Vault2FA 已启动 %s", srv.Addr)
	if err = srv.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}
