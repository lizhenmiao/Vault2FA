# Vault2FA

自托管的 TOTP 验证器。浏览器在本地生成验证码，并对保险库进行端到端加密。

| 版本 | 适用场景 | Docker 镜像 |
| --- | --- | --- |
| [单用户版 v0.0.1](https://github.com/lizhenmiao/Vault2FA/releases/tag/v0.0.1) | 个人使用，可选本地文件、Git 或 WebDAV 存储 | `ghcr.io/lizhenmiao/vault2fa:single` |
| [多用户正式版 v0.0.2](https://github.com/lizhenmiao/Vault2FA/releases/tag/v0.0.2) | 每个账号拥有独立加密保险库，使用 PostgreSQL，支持管理用户和设备会话 | `ghcr.io/lizhenmiao/vault2fa:latest` |

两个镜像都支持 Linux AMD64 和 ARM64。`single` 固定在单用户版 v0.0.1。`latest` 跟随 `master` 分支的多用户正式版更新。单用户版的安装和升级步骤见 [single 分支说明](https://github.com/lizhenmiao/Vault2FA/tree/single#升级到多用户版)。以下 Compose 配置适用于多用户版。

## 多用户版快速开始

1. 在服务器上新建独立目录，只需将 [docker-compose.example.yml](docker-compose.example.yml) 复制到该目录并命名为 `docker-compose.yml`。无需源码或 `.env`。请确认 `vault2fa.image` 指向已发布的多用户 PostgreSQL 版本，多用户版使用 `latest`，生产部署建议记录并固定验收过的镜像摘要。
2. 分别运行两次 `openssl rand -hex 32`，把两个不同的结果填入 YAML 顶部 `x-postgres-password` 和 `x-bootstrap-code` 的单引号内。前者由数据库与后端共用，后者仅供首次注册。文件内含明文密码，请勿提交或分享。
3. 在该目录启动服务。以下命令适用于 Linux 上的普通 Docker 引擎，预先创建日志和图标目录，供容器内的非特权用户写入。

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
6. 默认仅限邀请。管理员进入「设置 → 用户与注册」生成一次性邀请码，7 天内有效，也可开放或关闭注册。仅支持邮箱账号，忽略大小写。创建后用户和管理员都不能修改邮箱。

### 邮箱域名白名单与用户管理

在「设置 → 用户与注册」勾选限制，输入完整域名，例如 `example.com`，选择「保存白名单」。支持批量粘贴、去重和移除，最多 100 个域名。关闭时保留名单。顶部状态显示已保存的策略。

- 默认关闭。开启后对开放注册和邀请注册都生效，不影响已有账号登录和恢复。域名不匹配不会消耗邀请码。
- 完整匹配域名，允许 `example.com` 不会同时允许 `staff.example.com`。子域名需单独添加。国际化域名请使用 ASCII 编码形式。
- 目前没有邮件验证。白名单只限制填写的域名，无法确认注册者拥有该邮箱。个人部署建议关闭注册或仅限邀请。
- 管理员可以查看最后登录时间、撤销普通用户的全部会话、停用或启用账号。停用会撤销会话并暂停登录、恢复和同步。管理员不能停用自己、代改主密码或获取恢复码。

### 数据和日志

两份 Compose 配置都直接挂载 YAML 所在目录下的子目录。不同实例请使用单独的目录、项目名和端口，避免两个 PostgreSQL 实例共用同一目录。

- `./data/pg/` 存储 PostgreSQL 数据。请保留这个目录和数据库密码。仅修改 YAML 中的密码无法更改已有数据库的密码。
- `./data/backend/` 挂载到后端的 `/app/data`。后端按容器的 `TZ`（默认 `Asia/Singapore`，UTC+8）写入 `./data/backend/logs/YYYY-MM-DD.log`。每天第一条日志创建新文件，同日重启会继续追加。历史文件不会自动删除，请定期归档。也可执行 `docker compose logs vault2fa` 查看控制台输出。
- `./data/backend/brand-icons/` 存放服务图标 PNG。备份和恢复站点时，请同时保留 PostgreSQL 和这个图标目录。

定期备份 PostgreSQL 并验证恢复。个人加密备份仅包含个人保险库，不含平台账号和设置。

### 日志或图标目录权限错误

如果线上启动时出现 `mkdir /app/data/brand-icons: permission denied` 或 `mkdir /app/data/logs: permission denied`，请检查宿主机目录权限。Compose 将 `./data/backend` 挂载到 `/app/data`，因此容器内 UID/GID `65534` 的进程需要对这两个子目录有写权限。

在使用普通 Docker 引擎的 Linux 服务器上，进入 `docker-compose.yml` 所在目录后执行以下命令。等待 `vault2fa` 显示 `healthy`。

```powershell
sudo install -d -m 0750 -o 65534 -g 65534 ./data/backend/logs ./data/backend/brand-icons
docker compose restart vault2fa
docker compose ps vault2fa
```

## 加密备份

在「设置 → 数据与同步」中先同步，再导出加密备份。请妥善保管导出时的主密码或恢复码。

选择「导入备份」后，浏览器会在本地解密并显示预览。支持单用户版的 `vault.json` 和多用户版的加密备份。确认后将选中条目追加至当前账号，保留 TOTP 参数和时间戳。原始文件不会被覆盖。

## 使用

- 在 iPhone 或 iPad 上，通过 Safari 的分享菜单选择「添加到主屏幕」。系统会为实底方形安装图标应用圆角，添加前可在预览中确认图标。
- 支持相机扫码、相册文件、标准 `otpauth://totp`、Google Authenticator 批量码和手动添加。多页导出逐张扫描。当前支持 SHA1、SHA256、SHA512。HOTP 不导入。错误时请检查原图是否清晰、二维码是否完整。相机需安全上下文和系统授权。
- 输入多个关键词可同时匹配服务、账号、别名、文件夹、标签和备注。Ctrl + K 或 ⌘ K 聚焦搜索，方向键选择，回车复制。点账户行也可复制。
- 支持收藏、最近使用、文件夹、批量移动和加标签、回收站、浅色和深色主题。首页默认网格视图，桌面和移动端均可切换列表并记住本机偏好。移动端可从左上角导航进入设置。
- 桌面端从设置左侧栏切换分区。手机端先选择分类，再点左上角箭头返回目录。「账号信息」可查看角色、复制登录邮箱。「安全设置」管理主密码、恢复码和自动锁定。「设备与会话」可撤销其他会话或退出所有设备。「外观偏好」设置本机主题和账户视图。「数据与同步」用于同步和加密备份。管理员另外可进入「用户与注册」和「服务图标」。
- 服务名或账号被省略时，鼠标悬停可查看完整内容。有备注的账户可从三点菜单选择「查看备注」只读查看，修改备注仍用「编辑账户」。
- 点账户旁的星标切换收藏。桌面端可用铅笔快捷编辑，三点菜单可以编辑账户、查看密钥、显示二维码或移入回收站。弹窗正文可独立滚动，标题和保存等操作始终可见。
- 编辑账户时，点密钥框右侧的眼睛并在本机验证主密码后，可查看、复制或修改密钥。再点一次眼睛可隐藏。仅修改名称、备注等信息时无需验证。关闭弹窗后再次查看需要重新验证。
- 将单个账户添加到 Google Authenticator 时，在三点菜单选「显示二维码」，验证后扫码添加，核对两端验证码。二维码图片和复制的密钥都能生成验证码，请勿分享。关闭窗口不会清空系统剪贴板或删除已下载的图片。
- 在文件夹内点「添加现有账户」，可搜索、多选或全选搜索结果。确认后选中的账户一次性移入该文件夹，其他文件夹中的选中账户也会移入。候选列表会跳过回收站和当前文件夹中的账户。
- 回收站支持恢复、单条永久删除和清空。清空前会显示全部待删除条目数，搜索筛选不会改变清空范围。永久删除需要联网和确认，其他设备在下次同步时移除对应的缓存条目。此前导出的备份仍可按导出时的主密码或恢复码导入。
- 联网时登录、写入和同步。首页侧栏的「立即同步」拉取服务器上的新版本，显示当前会话中上次成功同步时间。出现错误时可点「重试同步」。已缓存的设备离线可用主密码解锁取码。修改遇到版本冲突时先同步再重试。切换用户前请联网退出。
- 登录只需邮箱和主密码。浏览器按部署标识、邮箱和用途经 Argon2id 与 HKDF 派生独立的登录或恢复认证值，服务端加盐后用 Argon2id 存储。认证值具有授权能力，必须使用 HTTPS，禁止代理、监控或日志记录请求体。保险库使用独立随机盐和 Argon2id 封装数据密钥，使用 AES-256-GCM 加密各条目。锁定后仅需在本机解锁。
- 「设置 → 安全设置」可验证当前主密码后修改主密码或单独更换恢复码。另一项继续有效，其他设备退出。忘记主密码时在登录或锁定页选择「忘记主密码？」，输入邮箱、恢复码和新主密码，在确认前另存新的恢复码。重置成功后原恢复码与之前的会话失效。
- 恢复码可以独立恢复账号，请离线妥善保管。主密码和恢复码均遗失且没有可用的已解锁设备时，管理员无法恢复原数据。
- 服务器可见邮箱、会话设备信息和密文元数据。撤销会话可以阻止后续同步，无法远程擦除已下载副本。请单独保管备份、恢复码和关键服务的备用登录方式。

### 服务图标

首次初始化 PostgreSQL 时插入 19 条默认服务记录。记录包含服务名、别名、匹配域名和公开图标链接。应用在后台下载尚未缓存的默认图标，管理员的编辑和停用状态会在重启后保留。

- 管理员可直接在同一设置页的「个人设置」「用户与注册」「服务图标」之间切换。在「服务图标」中可以搜索、编辑和启停图标。可从在线目录搜索、导入公开图片链接、从网站选择 favicon，或上传图片。默认目录使用 [theSVG](https://github.com/GLINCKER/thesvg) 和 [SVG Logos](https://github.com/gilbarbara/logos) 的素材。
- 使用自定义链接之前，在同页保存来源域名。网站跳转和图片 CDN 也须加入允许列表。自建内网服务可以上传图标，再设置内部匹配域名。固定在线目录支持部署环境的 HTTPS 代理，自定义来源使用经过校验的公网地址。
- 下载结果转换为 PNG，写入 `./data/backend/brand-icons`。文件名由图片内容生成，相同图片共享一个文件。PostgreSQL 保存来源、匹配规则和当前图片版本。刷新失败会显示原因，已经保存的图片可继续使用。保险库展示使用同源图片，PWA 可以离线使用已经缓存的版本。
- 每条 2FA 记录可填写网站域名，并指定图标或首字符。自动匹配依次检查个人选择、完整域名和服务名称或别名。域名和个人选择随该记录加密同步。

## 开发与测试

### 修改应用显示名称

修改 `web/src/config/app.ts` 中的 `APP_NAME`，重新构建前端后，页面标题、界面、PWA 安装名称和备份文件名前缀会一起更新。`APP_DESCRIPTION` 控制 PWA 简介。请保留认证协议和存储标识，避免影响已有账号登录和离线数据读取。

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
