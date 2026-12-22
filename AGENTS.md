# Vault2FA 项目协作规范

本文件是仓库内所有开发助手的共同约定。CLAUDE.md 只引用本文件。用户本次明确的指令优先于项目默认流程。

## 任务边界

- 开始新任务前用一句话说明计划。使用中文回复、写文档和注释。变量、函数和类型用英文。文件采用 UTF-8 无 BOM。
- 讨论方案时先厘清需求、交互和技术取舍，列出任务清单，明确询问「是否可以开始开发？」。获得明确同意后再调用开发工具和写代码。用户仍在补充或讨论时先继续沟通，不抢跑。用户已明确要求实施的事项按授权范围执行。
- 默认只负责开发、重构、测试代码与文档维护。未经用户明确要求，不启动项目、服务器或容器，不执行 `npm run dev`、`npm run build`、`go run .` 等运行或构建操作。必要时允许类型和语法静态检查，如 `npx tsc -b --noEmit`、`go build`。用户明确要求验证功能与构建时执行对应检查。
- 默认不执行 Git 操作，包括暂存、提交、打标签、推送和发布。只有用户明确授权时才能做对应操作。不覆盖用户已有改动，不删除用户数据。交付时报告结果、验证情况和未验证项，交给用户验收。
- 技术选型有争议时说明利弊再给建议。安全优先，其次是功能完整性、用户体验、开发速度。遇到加密或泄露问题暂停相关开发，优先修复。构建失败、依赖冲突等阻塞问题先解决。非关键问题评估影响，需延期时记录 TODO，视觉打磨放在功能正确之后。

## 环境与架构

- 开发环境为 Windows + PowerShell。所有命令示例使用 PowerShell 语法，使用完整命令名。路径优先使用 `/`，代码字符串内的反斜杠按语言转义。
- Vault2FA 是自托管多用户 TOTP 工具。每个账号有独立的加密保险库，支持响应式 Web、离线 PWA 和多端同步。界面品牌名统一用 Vault2FA。当前不做团队共享。
- `web/` 为 React、TypeScript、Vite、Tailwind CSS 前端。页面在 `src/pages/`，基础组件在 `src/components/ui/`，业务组件在 `src/components/`，状态逻辑在 `src/hooks/`。加密、TOTP、IndexedDB、同步分别在 `crypto/`、`totp/`、`storage/`、`sync/`。工具函数放 `utils/`，跨模块类型放 `types/`。
- `server/` 为独立 Go 模块。使用标准库、Chi、pgx 和 PostgreSQL。`server/main.go` 提供同源 API 和内嵌前端，`internal/platform/` 实现多用户鉴权、管理和密文同步。旧版 Git、WebDAV 和本地文件数据通过导入迁移，保留解密兼容性，禁止覆盖原始备份。
- 获准运行时优先本地验证。分开开发时分别在 `web/` 执行 `npm run dev`，在 `server/` 执行 `go run .`。Go 用 godotenv 从启动目录加载 `.env`，配置参考各目录的 `.env.example`。
- 本地 Compose 使用根目录的 `docker-compose.yml` 和 `.env`，两者不入库。线上只维护 `docker-compose.example.yml`，配置直接写入部署副本。数据相对 YAML 挂载到 `./data/pg`、`./data/backend`。日志按天写到 `./data/backend/logs`，共享服务图标写到 `./data/backend/brand-icons`，PostgreSQL 保存图标匹配信息和文件版本。不得提交真实配置、凭据、数据、日志或镜像包。

## 安全要求

- TOTP 明文密钥、主密码、解密后的数据密钥（DEK）绝不离开浏览器。只在运行期内存中处理，IndexedDB 仅缓存加密保险库数据。禁止把明文、恢复码或敏感片段写入请求、localStorage、日志、异常、提示、遥测或第三方服务。
- 邮箱固定不可更改。单主密码登录与本地解锁分别派生认证凭据和解密密钥，恢复码自助恢复也使用独立认证用途。仅双密码账号升级时验证原独立登录密码。认证值不得写入日志或持久化到浏览器。后端只处理密文和必要的账号、会话、策略及同步元数据。旧版 Gitea 令牌和 WebDAV 密码只能保存在后端环境变量中。
- KDF 必须使用 Argon2id，不使用 PBKDF2，建议内存 64 MiB、迭代 3 轮、并行度 1，按设备与协议调整。使用 Web Crypto 的 AES-256-GCM，每次加密使用新的随机 96 位 nonce，解密验证认证标签。
- 恢复码在创建保险库时生成并仅显示一次，不持久化明文。无操作达到设定时长时自动锁定，清除内存中的密钥。锁定、退出、会话撤销和切换账号时防止跨用户读取或写入。
- 生产强制 HTTPS 和 Secure Cookie。相机仅在 HTTPS 或本机安全上下文使用，关闭或识别结束后释放相机。

## 代码与类型

- 同一逻辑出现两处即提取为函数、组件或 hook。相关逻辑按领域聚合，分离 React 视图和状态。用尽量少的代码完成必要功能，避免重复实现和无用抽象。
- 重构直接替换原实现，及时删除无用的变量、函数、文件和引用。禁止墓碑注释，包括注释掉的实现、记录已删除代码的占位注释和「原来如何实现」的历史说明。历史通过 Git 查看。
- 重构名称直接表达业务用途。禁止用 `v1`、`v2`、`legacy`、`old`、`new`、`backup` 等标记新旧实现或保留副本。真实的协议版本、兼容数据格式和备份功能使用准确的领域名称。
- Go 和 TypeScript 的业务类型在各自领域内保持唯一来源。优先从领域模块导入，共享基础类型放模块的 `types.ts`，需要时经 `index.ts` 转发。禁止复制类型或用宽泛的 string 代替已知字面量联合。
- TypeScript 启用 strict，禁止用 `@ts-ignore` 或 any 掩盖错误。外部库边界确实无法避免时隔离 any，使用自定义类型守卫或已有校验库验证外部数据。用 instanceof 或类型守卫收窄，不依赖构造函数名。
- TypeScript 6 的 Web Crypto 参数使用 `Uint8Array<ArrayBuffer>`，确保实际缓冲区兼容后再显式断言，不把 SharedArrayBuffer 强转为普通缓冲区。重构后立即在 web 目录执行 `npx tsc -b --noEmit`，修复类型错误。
- TypeScript 组件、组件文件、类型和接口用描述性 PascalCase，函数、变量和 hook 文件用 camelCase，固定常量用 UPPER_SNAKE_CASE，工具文件用 kebab-case。Go 遵循包名和导出命名约定，用 gofmt 排版。命名体现用途和范围，布尔值优先使用 `is`、`has`、`can` 等语义，标识符中的单位、时间含义和类型应明确。重命名同步更新调用、导入和测试。
- 对公共函数和类、含义不直观的变量和常量、复杂算法、加密和同步流程以及需要交代职责的文件写中文注释。文件头说明职责，函数头说明行为和约束，行注释解释代码里读不出的原因。TypeScript 公共接口按需使用 JSDoc 的 `@param` 和 `@returns`。简单条件、CRUD 和自解释代码无需逐行注释。

## 界面与依赖

- 改动前检查现有组件、样式变量、依赖清单、锁文件和相邻页面。优先复用成熟组件与可维护的本地源码。新增组件以 shadcn/ui 或 Radix UI 为优先选项，按需引入。shadcn/ui 源码放 `web/src/components/ui/`，直接维护组件，避免页面层重复覆盖。
- 业务页面和业务组件统一使用公共 Input、Checkbox、Select、Button、Label 等控件，不直接写原生表单控件或依赖浏览器默认外观。底层组件保留语义、键盘操作、焦点、表单提交与校验、自动填充、文件选择和无障碍能力。
- 沿用 Vault2FA 现有颜色、字体层级、间距、圆角、图标和动效。优先使用现有 CSS 变量、Tailwind CSS 和 Lucide React。保持简洁现代，强调主要操作，避免过度装饰。覆盖桌面、手机、深浅主题、长文本、触控、可见焦点和减少动画偏好。
- 操作要有反馈，覆盖加载、禁用、防重复提交、错误和空状态。设置变更保存成功后用共用 Toast 确认，失败给出可操作的提示，保留或恢复原值。持久状态和表单错误不应仅依赖短暂提示。禁止在 Toast 展示敏感数据。
- 依赖版本以 package.json、package-lock.json、go.mod 和 go.sum 为准。复用 otpauth、qr-scanner、qrcode、hash-wasm 和现有工具。按需安装并更新锁文件，不为相同用途引入多套库。
- 推荐库按实际需要评估。复杂动画可选 Motion，分栏用 react-resizable-panels，拖拽用 dnd-kit，跨组件客户端状态用 Zustand，服务端请求缓存用 TanStack Query，图表用 Recharts。Magic UI、Aceternity UI 仅在确有视觉需求时选取必要部分。不得为满足清单而预装依赖。

## 验证、进度与交付

- 若有 DEVELOPMENT_PLAN.md，按第五章的阶段推进，依次为项目骨架、加密核心、TOTP、响应式界面、扫码与导入导出、后端同步、PWA 与打磨。重大架构或技术栈变化同步更新计划。
- 关键模块必须有单元测试。前端用 Vitest，覆盖加密、派生、信封加密、恢复码、TOTP 生成、URI 解析和同步冲突合并。后端使用 Go testing。数据库集成测试只使用独立测试库，界面回归使用合成数据。
- 在上述授权范围内验证相关功能和构建。前端检查为 `npm run lint`、`npm test`、`npm run build`，扫码回归在构建后执行 `npm run test:qr`。后端在 server 目录执行 `go test ./...` 和 `go vet ./...`。未执行的检查明确标记待验证。
- 每完成一项任务或阶段立即更新 PROGRESS.md，记录时间、结果和备注。实现、测试、复用和清理均完成后标记「✅ 已完成」。使用说明更新 README.md，协作规范只更新 AGENTS.md，CLAUDE.md 保持仅一行 `@AGENTS.md`。
- 仅在明确授权提交时按独立功能点分开提交，重构单独提交。格式为 `<type>(<scope>): <subject>`，必要时空行后补充正文。type 可用 feat、fix、refactor、test、docs、chore，scope 使用 crypto、totp、sync、ui、server 等模块名，摘要用中文。
