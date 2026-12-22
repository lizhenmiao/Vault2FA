# Vault2FA 发布记录

## 单用户版 v0.0.1

- ✅ 已完成。支持本地文件、Git 和 WebDAV 存储。
- 推荐镜像为 `ghcr.io/lizhenmiao/vault2fa:single`，包含日志和依赖修复。
- 已通过 Go 测试、日志回归、静态检查及 Linux AMD64、ARM64 构建。

## 多用户正式版 v1.0.0

- ✅ 已完成。支持独立加密保险库、单主密码登录、恢复码、离线 PWA、多设备同步、注册策略和设备管理。
- 推荐镜像为 `ghcr.io/lizhenmiao/vault2fa:latest`，使用 PostgreSQL。
- 已通过前端类型检查、Lint、单元测试、生产构建、浏览器回归和独立 PostgreSQL 集成测试。
- GitHub Release 提供 Linux、Windows、macOS 和 FreeBSD 构建产物。

2026-12-22 10:25 ✅ 已核对两个正式发布页、Git 标签和 GHCR 镜像标签。两个镜像均支持 Linux AMD64 和 ARM64。
