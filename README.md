# Vault2FA

自托管的多用户 TOTP 验证器。每个账号拥有独立保险库。Go 提供同源 API 和静态资源，PostgreSQL 存储账号、会话、注册策略和加密记录。Web 和 PWA 使用 React、TypeScript、Vite。

> 本分支更换了存储和认证协议，与旧版服务端不能混用。请单独部署试用，保留旧服务、Gitea 里的 `vault.json` 及本机缓存，核对验证码后再切换。仓库中历史文件 `server/main.exe` 是旧版，运行新版请重新构建。

## 线上部署

1. 在服务器上新建独立目录，只需将 [docker-compose.example.yml](docker-compose.example.yml) 复制到该目录并命名为 `docker-compose.yml`。无需源码或 `.env`。请确认 `vault2fa.image` 指向已发布的多用户 PostgreSQL 版本，建议固定版本标签。仓库工作流在推送 `v*` 标签时才更新 `latest`，手动构建使用短提交哈希。
2. 分别运行两次 `openssl rand -hex 32`，把两个不同的结果填入 YAML 顶部 `x-postgres-password` 和 `x-bootstrap-code` 的单引号内。前者由数据库与后端共用，后者仅供首次注册。文件内含明文密码，请勿提交或分享。
3. 在该目录启动服务。以下命令适用于 Linux 上的普通 Docker 引擎，预先创建日志和图标目录，供容器内的非特权用户写入。已有部署升级时也请先确认图标目录可写。

```sh
chmod 600 docker-compose.yml
sudo install -d -m 0750 -o 65534 -g 65534 ./data/backend/logs ./data/backend/brand-icons
docker compose config --quiet
docker compose pull
docker compose up -d
docker compose ps
```

4. 在宿主机上配置 HTTPS 反向代理，将同一域名下的所有请求转发至 `127.0.0.1:3000`，保留 `COOKIE_SECURE: "true"`。端口冲突时修改端口映射中间的 3000 和代理目标。数据库不发布宿主机端口。健康检查为 `GET /health`。
5. 通过 HTTPS 打开注册页，在邀请码栏输入初始化口令，创建首个管理员并妥善保存恢复码。将 YAML 中的 `x-bootstrap-code` 值改回 `''`，保留锚点 `&bootstrap-code`，执行 `docker compose up -d vault2fa`。
6. 默认仅限邀请。管理员进入「设置 → 用户与注册」生成一次性邀请码，7 天内有效，也可开放或关闭注册。邮箱用作登录标识，目前不发送验证邮件，也没有通过邮箱重置登录密码的功能。

### 构建和发布镜像

镜像地址为 `ghcr.io/lizhenmiao/vault2fa`。Git 保存源码和构建配置，GitHub Container Registry（GHCR）保存镜像。无需在 Git 仓库提交镜像压缩包。仓库的 [Docker Build 工作流](.github/workflows/docker.yml) 会构建 `linux/amd64` 和 `linux/arm64`，通过 GitHub Actions 的 `GITHUB_TOKEN` 发布。

| 场景 | 操作 | 镜像标签 |
| --- | --- | --- |
| 本地开发 | 在项目根目录执行 `docker build -t ghcr.io/lizhenmiao/vault2fa:dev .` | `dev`，仅保存在本机 |
| 测试线上版本 | 先将目标代码推送到 GitHub，再在 Actions → Docker Build → Run workflow 选择对应分支 | 该提交的短哈希，保留原有 `latest` |
| 正式发布 | 在目标提交上创建并推送版本标签，例如 `v0.0.5` | `0.0.5`、`v0.0.5` 和 `latest` |

手动构建只会使用 GitHub 上选中的代码。本地未提交的改动不会包含在镜像里。当前工作流推送任何 `v*` 标签都会更新 `latest`，也会触发二进制文件发布。测试时请使用分支手动构建。

工作流成功后，在服务器的 `docker-compose.yml` 中把 `vault2fa.image` 的标签改为实际发布的短哈希或版本号，然后执行 `docker compose pull vault2fa` 和 `docker compose up -d vault2fa`。旧版 `0.0.1` 不支持本页的 PostgreSQL 配置。

### 数据和日志

两份 Compose 配置都直接挂载 YAML 所在目录下的子目录。不同实例请使用单独的目录、项目名和端口，避免两个 PostgreSQL 实例共用同一目录。

- `./data/pg/` 存储 PostgreSQL 数据。升级时保留这个目录和数据库密码。仅修改 YAML 中的密码无法更改已有数据库的密码。
- `./data/backend/` 挂载到后端的 `/app/data`。后端按容器的 `TZ`（默认 `Asia/Singapore`，UTC+8）写入 `./data/backend/logs/YYYY-MM-DD.log`。每天第一条日志创建新文件，同日重启会继续追加。历史文件不会自动删除，请定期归档。也可执行 `docker compose logs vault2fa` 查看控制台输出。
- `./data/backend/brand-icons/` 存放服务图标 PNG。备份和恢复站点时，请同时保留 PostgreSQL 和这个图标目录。
- 旧版的 `./logs/`、`./server/logs/` 和升级前的 `./data/backend/logs/vault2fa.log` 仅保留历史记录。当前 Compose 配置不会继续写入这些位置。

**之前使用过 `vault2fa_pgdata` 命名卷的实例**切换到空目录时会初始化一个新库。请先暂停旧应用写入，使用 `pg_dump` 备份旧库，在新目录只启动 `db`，恢复并核对数据后再启动后端。确认迁移成功前保留原卷。请定期备份 PostgreSQL 并验证恢复。用户导出的加密备份仅包含个人保险库，不含平台账号和设置。

### 日志或图标目录权限错误

如果线上启动时出现 `mkdir /app/data/brand-icons: permission denied` 或 `mkdir /app/data/logs: permission denied`，请检查宿主机目录权限。Compose 将 `./data/backend` 挂载到 `/app/data`，因此容器内 UID/GID `65534` 的进程需要对这两个子目录有写权限。

在使用普通 Docker 引擎的 Linux 服务器上，进入 `docker-compose.yml` 所在目录后执行以下命令。等待 `vault2fa` 显示 `healthy`。

```powershell
sudo install -d -m 0750 -o 65534 -g 65534 ./data/backend/logs ./data/backend/brand-icons
docker compose restart vault2fa
docker compose ps vault2fa
```

## 导入旧数据

1. 从原 Git、WebDAV 或本地存储下载最新的原始 `vault.json`。不要使用网页预览的 HTML 文件。浏览器缓存可能还有未同步的账户，先保留这份缓存。
2. 在新版注册用户，使用登录密码登录，再使用单独的主密码解锁。
3. 选择「导入备份」，用旧版密码或旧恢复码在浏览器里解密。若旧数据还在同一浏览器、同一来源的 IndexedDB 中，可选择「读取当前浏览器的旧版保险库」。
4. 检查预览中的名称及数量，选择导入项。旧版文件格式为 v2，新版加密记录为 v3。已删除条目默认不选，勾选后进入回收站。密钥、算法、位数和周期相同的活跃条目会去重。新条目分配新 ID，保留原 TOTP 参数和时间戳。
5. 确认后浏览器重新加密，整批提交至当前登录用户。逐项核对重要验证码。旧数据不会被自动覆盖或删除。
6. 「设置 → 数据与同步」可导出当前本机的密文快照，建议先同步。备份需使用导出时的主密码或恢复码。导入采用追加方式，没有覆盖还原操作。

## 使用

- 在 iPhone 或 iPad 上，通过 Safari 的分享菜单选择「添加到主屏幕」。系统会为实底方形安装图标应用圆角，添加前可在预览中确认图标。
- 支持相机扫码、相册文件、标准 `otpauth://totp`、Google Authenticator 批量码和手动添加。多页导出逐张扫描。当前支持 SHA1、SHA256、SHA512。HOTP 不导入。错误时请检查原图是否清晰、二维码是否完整。相机需安全上下文和系统授权。
- 输入多个关键词可同时匹配服务、账号、别名、文件夹、标签和备注。Ctrl + K 或 ⌘ K 聚焦搜索，方向键选择，回车复制。点账户行也可复制。
- 支持收藏、最近使用、文件夹、批量移动和加标签、回收站、浅色和深色主题。首页默认网格视图，桌面和移动端均可切换列表并记住本机偏好。移动端可从左上角导航进入设置。
- 设置页在桌面端通过左侧栏切换分区，手机端通过顶部切换。管理员可进入「用户与注册」和「服务图标」，普通账号可调整个人设置。
- 点账户旁的星标切换收藏。桌面端可用铅笔快捷编辑，三点菜单也可打开编辑、导出二维码或移入回收站。弹窗正文可独立滚动，标题和保存等操作始终可见。
- 在文件夹内点「添加现有账户」，可搜索、多选或全选搜索结果。确认后选中的账户一次性移入该文件夹，其他文件夹中的选中账户也会移入。候选列表会跳过回收站和当前文件夹中的账户。
- 回收站支持恢复、单条永久删除和清空。清空前会显示全部待删除条目数，搜索筛选不会改变清空范围。永久删除需要联网和确认，其他设备在下次同步时移除对应的缓存条目。此前导出的备份仍可按导出时的主密码或恢复码导入。
- 联网时登录、写入和同步。首页侧栏的「立即同步」拉取服务器上的新版本，显示当前会话中上次成功同步时间。出现错误时可点「重试同步」。已缓存的设备离线可用主密码解锁取码。修改遇到版本冲突时先同步再重试。切换用户前请联网退出。
- 登录密码由服务端使用独立随机盐进行 Argon2id 哈希。主密码和恢复码分别在浏览器使用随机盐经 Argon2id 派生密钥，保护本用户随机生成的数据密钥。账户和文件夹使用 AES-256-GCM 分别加密。缓存仅存密文与登录标识，刷新后需要重新解锁。
- 「设置 → 修改登录密码」用于更新账号的登录密码。要更换主密码，请在联网并登录的状态下选择「锁定保险库 → 忘记主密码」，输入现有恢复码和新主密码，再保存新生成的恢复码并确认。完成后可用新主密码解锁现有条目，旧恢复码失效，其他设备需要重新登录。
- 服务器可见邮箱、会话设备信息和密文元数据。撤销会话可以阻止后续同步，无法远程擦除已下载副本。请单独保管备份、恢复码和关键服务的备用登录方式。

### 服务图标

首次初始化 PostgreSQL 时插入 19 条默认服务记录。记录包含服务名、别名、匹配域名和公开图标链接。应用在后台下载尚未缓存的默认图标，管理员的编辑和停用状态会在重启后保留。

- 管理员可直接在同一设置页的「个人设置」「用户与注册」「服务图标」之间切换。在「服务图标」中可以搜索、编辑和启停图标。可从在线目录搜索、导入公开图片链接、从网站选择 favicon，或上传图片。默认目录使用 [theSVG](https://github.com/GLINCKER/thesvg) 和 [SVG Logos](https://github.com/gilbarbara/logos) 的素材。
- 使用自定义链接之前，在同页保存来源域名。网站跳转和图片 CDN 也须加入允许列表。自建内网服务可以上传图标，再设置内部匹配域名。固定在线目录支持部署环境的 HTTPS 代理，自定义来源使用经过校验的公网地址。
- 下载结果转换为 PNG，写入 `./data/backend/brand-icons`。文件名由图片内容生成，相同图片共享一个文件。PostgreSQL 保存来源、匹配规则和当前图片版本。刷新失败会显示原因，已经保存的图片可继续使用。保险库展示使用同源图片，PWA 可以离线使用已经缓存的版本。
- 从图片存于 PostgreSQL 的版本升级时，新版会在启动时自动迁出数据库中的图片。所有文件写入并通过校验后，才移除数据库内的图片列。若磁盘写入失败，数据库原图会保留，修复目录权限或空间后再启动。
- 每条 2FA 记录可填写网站域名，并指定图标或首字符。自动匹配依次检查个人选择、完整域名和服务名称或别名。域名和个人选择随该记录加密同步。

## 开发与测试

### 本地 Compose

根目录的 `docker-compose.yml` 和 `.env` 仅在本地使用，均由 Git 忽略。将 `.env.example` 复制为 `.env`，按注释填入两个不同的随机值。已有配置时只补充缺少的项。

首次克隆且没有本地 `docker-compose.yml` 时，复制 `docker-compose.example.yml` 为 `docker-compose.yml`，做以下调整。已有本地文件可跳过。

- 将项目名改为 `vault2fa-dev`，把 `vault2fa` 服务的镜像改为 `ghcr.io/lizhenmiao/vault2fa:dev`，并在同级添加 `build: .` 和 `pull_policy: never`，保留数据库镜像。
- 将顶部两个配置项改为 `x-postgres-password: &db-password "${POSTGRES_PASSWORD:?请配置 POSTGRES_PASSWORD}"` 和 `x-bootstrap-code: &bootstrap-code "${BOOTSTRAP_CODE:-}"`。
- 将应用端口映射改为 `"127.0.0.1:${VAULT_PORT:-3000}:3000"`，将会话配置改为 `COOKIE_SECURE: "${COOKIE_SECURE:-false}"`，以便本机 HTTP 调试。

在 Linux 上按上文准备日志和图标目录。执行以下命令从源码构建，默认访问 http://127.0.0.1:3000 。

```powershell
docker compose up -d --build
docker compose ps
```

### 分开运行 Go 和 Vite

使用 Go 1.26.1 或更高版本、Node.js 22、单独的 PostgreSQL 数据库。将 `server/.env.example` 复制为 `server/.env` 并配置数据库和初始化口令。按需将 `web/.env.example` 复制为 `web/.env`。此方式无需根目录的 `.env`。两个 PowerShell 终端分别运行服务端与前端。

```powershell
Set-Location server
go run .
```

```powershell
Set-Location web
npm ci
npm run dev
```

Vite 默认端口 5555，代理到 3000，可用 `VITE_DEV_API_TARGET` 修改。测试命令从根目录运行。

```powershell
Set-Location web
npm run lint
npm test
npm run build
npm run test:qr
Set-Location ../server
go test ./...
go vet ./...
```

`npm run test:qr` 在构建后运行，使用本机 Chrome、合成视频流和模拟 API。覆盖扫码、设置保存与失败反馈、管理操作及下拉菜单键盘交互，无需真实相机和真实保险库。可设置 `CHROME_CHANNEL=msedge` 使用 Edge。

运行数据库集成测试前将 `TEST_DATABASE_URL` 指向专用的测试数据库。测试在随机 schema 中验证邀请、权限、会话撤销、隔离和并发控制，结束后移除测试 schema。缺少此变量时跳过该项。Windows 使用根目录的 `.\build.ps1 build` 打包到 `dist/vault2fa.exe`。构建包含静态资源，仍需 PostgreSQL。

## 许可

MIT License
