# Vault2FA 发布记录

2026-12-24 13:13 ✅ 已完成两个分支的 CI 和双架构镜像验证。单用户版 v0.0.1 固定使用 `single`。多用户正式版 v0.0.2 使用 `latest`，后续从 v0.0.3 继续。版本号用于 Git 标签与 GitHub Release，GHCR 保留两个镜像标签。

2026-12-24 13:02 ✅ 已完成「查看密钥」快捷入口的弹窗焦点修复，先验证再打开编辑框。多用户版 131 项单测、前端类型检查、生产构建、合成数据浏览器回归、Go 单测及 go vet 通过。Orca 已复核编辑框显隐。未运行 PostgreSQL 集成、实体手机扫码或远程构建。

2026-12-24 12:51 ✅ 已完成 master 分支的 latest 镜像构建配置及使用说明。分支推送只验证构建，手动发布需勾选 publish。工作流和 Compose 的分支、上下文、镜像标签已静态核对，未发布镜像。

2026-12-24 09:45 ✅ 已完成编辑密钥显隐与复制、单条二维码本机验证和单用户文件导入回归。使用合成数据验证错误密码、重新打开、编辑后扫码回读以及 single 分支加密文件的预览和导入，未访问线上数据。

2026-12-22 18:07 ✅ 已发布多用户镜像 `latest`（提交 `17aa81b`）。[CI](https://github.com/lizhenmiao/Vault2FA/actions/runs/51028979189) 含独立 PostgreSQL 测试，全部通过。[双架构构建](https://github.com/lizhenmiao/Vault2FA/actions/runs/51029325929) 的摘要与 GHCR 一致。远程仅有 `latest` 和 `single`，均支持 Linux AMD64、ARM64，单用户镜像摘要未变。

2026-12-22 18:01 ✅ 已完成镜像工作流调整。手动运行 Docker Build 时可单独选择 `latest` 或 `single`，默认只验证单用户版。版本标签、两种手动发布、仅验证和分支限制共五组条件检查通过。

2026-12-22 14:33 ✅ 已完成本地命名重构与生产构建验证。界面、PWA 和备份文件名共用展示配置，认证协议保持不变。离线密文按账号隔离，Compose 示例项目名统一为 `vault2fa`，命名检查已接入 Lint。

前端类型检查、Lint、129 项单测、生产构建、PWA 配置检查和模拟 API 浏览器回归通过。Go 单测、静态检查及嵌入本次前端产物的 Linux AMD64、ARM64 构建通过。本次未运行 PostgreSQL 集成测试。

## 单用户版 v0.0.1

- ✅ 已完成。支持本地文件、Git 和 WebDAV 存储。
- 推荐镜像为 `ghcr.io/lizhenmiao/vault2fa:single`，固定在 `single` 分支提交 `46a501a`，包含本机密码验证和日志保护。
- 已通过 Go 测试、日志回归、静态检查及 Linux AMD64、ARM64 构建。

## 多用户正式版 v0.0.2

- ✅ 已完成。支持独立加密保险库、单主密码登录、恢复码、离线 PWA、多设备同步、注册策略和设备管理。
- 推荐镜像为 `ghcr.io/lizhenmiao/vault2fa:latest`，使用 PostgreSQL。
- 已通过前端类型检查、Lint、单元测试、生产构建、浏览器回归和独立 PostgreSQL 集成测试。
- GitHub Release 提供 Linux、Windows、macOS 和 FreeBSD 构建产物。

2026-12-22 10:25 ✅ 已核对两个正式发布页、Git 标签和 GHCR 镜像标签。两个镜像均支持 Linux AMD64 和 ARM64。
