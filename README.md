# arkiv

内部使用的**文档资源管理系统**（简体中文、PC 端浏览器）：超级管理员与子管理员登录后，可上传任意类型文件、集中管理、在线预览常见文件、下载源文件并删除文件；超级管理员可管理子管理员账号。

> 当前仓库状态：MVP（阶段 0–7）已完成并归档，**现有代码仍为本地磁盘存储**；新阶段「本地 / OSS 双存储扩展」需求见 [需求文档.md](./需求文档.md)（v0.6 已确认版，尚未开发）。MVP 历史需求/任务/交接文档已归档至 [docs/archive/mvp-v0.4/](./docs/archive/mvp-v0.4/README.md)。生产部署与运维方案见 [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md)，阿里云 OSS 控制台前期准备见 [docs/OSS-PREPARATION.md](./docs/OSS-PREPARATION.md)。技术实现按生产可用标准建设：MySQL 8 + NestJS + Prisma + Vue 3 + Vite，大文件分片上传、断点续传、流式合并/下载/Range、Web Worker 哈希、过期清理定时任务等。

## 功能概览

- **角色与权限**
  - 超级管理员：首次初始化创建（不可删除/停用）；管理子管理员账号（创建、启用/停用、重置密码、删除）；拥有全部文件操作权限。
  - 子管理员：上传、查看、预览、下载、删除任意文件；可修改本人登录密码；不能管理账号。
  - 未登录用户：仅可访问登录页与首次初始化页；所有业务接口与文件/下载/预览直链服务端鉴权（未登录返回 401）。
- **文件上传（分片上传与断点续传）**
  - 单个 / 批量 / 拖拽上传（不限扩展名）；同时上传文件数、分片并发、分片重试次数可配置。
  - 所有文件统一走分片流程；客户端 Web Worker（`hash-wasm`）增量计算整文件 SHA-256、文件指纹与分片 MD5，不阻塞主线程。
  - 暂停 / 继续 / 取消、分片失败自动指数退避重试、手动重试；合并缺片/坏片自动补传重试。
  - 同名文件自动重命名（`报告.pdf` → `报告(1).pdf`）；超限文件在入队前拒绝并提示文件名。
  - 刷新页面/关闭重开浏览器/断网重连/服务重启后重新选择同一文件可续传已完成分片；本地文件变化（指纹变化）不会误续传。
- **文件管理**
  - 列表按上传时间倒序、游标（keyset）分页（默认每页 20 条，最大 100）、按文件名模糊搜索与类型筛选（PDF / Word / Excel / PPT / 图片 / 视频 / 音频 / 其他）可组合。
  - 列表状态同步 URL query，进入预览返回时保留搜索/筛选/分页现场。
- **在线预览**
  - PDF：pdf.js 分页按需渲染，支持翻页、页码跳转、缩放、适应宽度、全屏、加载进度与损坏/加密提示。
  - 图片：jpg/jpeg/png/gif/webp/bmp/svg，自适应、放大/缩小/重置、全屏。
  - 视频/音频：HTML5 原生播放器，依赖服务端 Range 边下边播与拖动；不支持的编码提示下载。
  - Word / Excel / PPT / 压缩包及其他：展示信息卡与下载入口。
- **下载与删除**
  - 流式下载、支持 Range/HEAD、保留中文原始文件名（RFC 5987）；大文件不整文件读入内存、不经过前端 Blob。
  - 删除二次确认（展示文件名与不可恢复提示），删除后列表/搜索消失、预览/下载/详情立即 404、磁盘文件清理。
- **账号与安全**
  - argon2id 密码哈希；不透明随机会话令牌 + httpOnly Cookie，数据库仅存 SHA-256 哈希，支持服务端立即失效；停用/删除/改密/重置密码即时失效相关会话。
  - 统一错误码与错误体 `{ code, message, details? }`；DTO 校验中文提示；pino 结构化日志（请求 ID/耗时，脱敏密码/Cookie/令牌）。
  - 上传文件响应加 `CSP sandbox`、`nosniff` 等安全头；非预览类型强制附件；路径全部服务端生成并校验根目录范围。
- **清理与恢复**
  - 应用内定时任务（默认每小时，UTC）：过期上传会话 → EXPIRED 并清理分片/临时文件；卡住的 MERGING 会话恢复；过期已结束会话与过期登录会话清理；磁盘孤儿分片目录/临时合并文件/孤儿最终文件清理。
  - 健康检查 `GET /api/health`（DB + 数据目录可写）；启动自检（未迁移/DB 不可用/目录不可写快速失败并给出中文提示）；优雅退出。

## 技术栈

| 层次 | 选型 |
| --- | --- |
| 运行时 | Node.js ≥ 20 LTS（实测 v24.20.0）、TypeScript 5.9 strict |
| 后端 | NestJS 11（Express 适配器）、`@nestjs/config`、`@nestjs/schedule`、`@nestjs/serve-static`、`nestjs-pino`、class-validator |
| 数据访问 | Prisma 6.19.3（MySQL，`prisma migrate deploy` 迁移） |
| 数据库 | **MySQL 8.0**（InnoDB、utf8mb4 / utf8mb4_0900_ai_ci；使用本机 MySQL，不使用 Docker / SQLite） |
| 前端 | Vue 3.5 + TypeScript + Vite 7 + Element Plus + Pinia + Vue Router + Axios |
| 预览与哈希 | pdfjs-dist 6、浏览器原生音视频播放器、Web Worker + hash-wasm |
| 文件存储 | 本地磁盘（`StorageService` 接口抽象 + `LocalDiskStorage`，可后续替换对象存储） |
| 定时任务 | 应用内 `@nestjs/schedule` + cron（无 Redis/MQ） |

## 环境要求

- **Node.js ≥ 20 LTS** 与 npm（建议 npm ≥ 10）。
- **本机已安装并启动的 MySQL 8.0**（不使用 Docker）。需具备 root（或管理员）权限以执行一次初始化脚本创建数据库与账号。
- 无需其他外部服务（不依赖 Redis、对象存储、FFmpeg、LibreOffice）。
- 生产部署额外需要 Nginx、Certbot（HTTPS）与 systemd；完整步骤见 [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md)。

## 快速开始

### 1. 准备本机数据库

启动本机 MySQL 8.0：macOS Homebrew 可执行 `brew services start mysql@8.0` 或 `mysql.server start`；Linux 可执行 `sudo systemctl start mysql`；Windows 启动 MySQL80 服务。

使用 root 账号执行初始化脚本（创建数据库 `arkiv` 与测试库 `arkiv_test`、本地开发账号 `arkiv`、UTC 全局时区）：

```bash
mysql -uroot -p < scripts/init-mysql.sql
```

> 脚本中的 `arkiv` 账号密码为 `arkiv_dev_password`（仅本地开发用）。脚本授予本地开发账号较宽权限以支持 `prisma migrate dev` 的临时 shadow database；生产环境请改用最小权限账号并仅执行 `npm run db:migrate`（`migrate deploy` 不需要 shadow database）。

### 2. 配置环境变量

```bash
cp .env.example .env
# 默认值已适配上面的初始化脚本；如修改了数据库账号/密码/端口，请编辑 .env 中的 DATABASE_URL
```

检查数据库连通性：

```bash
bash scripts/check-mysql.sh
```

### 3. 安装依赖并迁移数据库

```bash
npm install            # 安装根与 server/web workspaces 依赖
npm run db:migrate     # 执行 Prisma 迁移（幂等，空库一条命令建表）
```

### 4. 启动

开发模式（一条命令同时启动后端 Nest 与前端 Vite，Vite 代理 `/api` 到后端）：

```bash
npm run dev
```

- 前端：<http://127.0.0.1:5173>
- 后端 API：<http://localhost:3000/api>（健康检查：`/api/health`）

生产模式（构建前后端并对 `web/dist` 托管，前后端同源，单端口访问）：

```bash
npm run build          # 构建 server/dist 与 web/dist
npm run start          # 启动 NestJS（默认端口 3000，同时托管前端）
```

- 访问 <http://localhost:3000>（首次启动自动进入 `/setup` 初始化页）。

### 5. 首次初始化超级管理员

首次打开页面会进入初始化页，填写超级管理员用户名、密码（可选显示名称）提交后自动登录并进入文件管理页；初始化完成后入口永久关闭，后续访问进入登录页。

## 生产部署

生产环境（Ubuntu 22.04 + 本机 MySQL 8.0 + Nginx + Certbot + systemd，单端口同源部署）的完整步骤、服务器环境盘点、HTTPS/域名配置、备份恢复、升级回滚与故障排查见 **[docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md)**。

部署要点摘要：

- 应用由 `npm run build` 生成 `server/dist` 与 `web/dist`，通过 `node server/dist/main.js` 运行，由 systemd 托管；NestJS 同源托管前端与 `/api`。
- Nginx 负责 TLS 终止与反向代理到 `127.0.0.1:3000`（关闭代理缓冲、放宽超时以支持分片上传/流式下载），Certbot 签发并自动续期证书。
- 生产 `.env` 必须设置 `NODE_ENV=production`、`COOKIE_SECURE=true`、绝对路径 `DATA_DIR` 与独立强密码数据库账号；不要直接在生产使用本地开发脚本 `scripts/init-mysql.sql`。
- 使用专用系统用户 `arkiv` 运行，MySQL 仅监听 `127.0.0.1`，云安全组/UFW 仅放行 22/80/443，禁止公网访问 3000/3306。
- 首次可访问后立即完成 `/setup` 超级管理员初始化；配置每日冷备份、异机/云快照与证书续期检查。

## 环境变量

所有变量均带默认值，根目录 `.env` 可覆盖（示例见 `.env.example`）；缺失必填项或格式非法时服务启动即失败并输出中文提示，不打印敏感值。

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `NODE_ENV` | `development` | `development` / `test` / `production` |
| `PORT` | `3000` | 后端监听端口（1–65535） |
| `LOG_LEVEL` | `info` | `error` / `warn` / `info` / `debug` / `verbose` |
| `DATABASE_URL` | 必填 | MySQL 连接串，如 `mysql://arkiv:arkiv_dev_password@localhost:3306/arkiv` |
| `DB_POOL_SIZE` | `10` | Prisma 连接池大小（注入 `connection_limit`） |
| `DATA_DIR` | `./data` | 文件/分片/临时数据根目录（相对路径基于项目根目录解析） |
| `MAX_FILE_SIZE` | `10737418240` | 单文件大小上限（字节，默认 10GB） |
| `CHUNK_SIZE` | `5242880` | 分片大小（字节，默认 5MB） |
| `UPLOAD_MAX_FILES` | `3` | 前端同时上传文件数 |
| `UPLOAD_CHUNK_CONCURRENCY` | `3` | 单文件分片并发数 |
| `UPLOAD_CHUNK_RETRY` | `3` | 单分片失败自动重试次数（指数退避 500ms/1s/2s） |
| `AUTH_SESSION_TTL_DAYS` | `7` | 登录会话有效期（天，默认 7 天免登录） |
| `COOKIE_SECURE` | `false` | 登录 Cookie 是否带 `Secure`；HTTPS 部署时应设为 `true` |
| `UPLOAD_SESSION_TTL_DAYS` | `7` | 上传会话有效期（天）；过期会被清理，已结束会话记录超过该保留期也会清理 |
| `CLEANUP_CRON` | `0 * * * *` | 清理任务 cron 表达式（UTC 时区，支持 5/6 段） |
| `MERGE_STALE_MINUTES` | `30` | 合并中会话超过该分钟数视为卡住并恢复；也作为临时/孤儿文件清理阈值 |
| `PAGE_SIZE` | `20` | 文件列表默认每页条数（前端/接口最大 100） |

前端开发代理可选变量（在 `web/.env` 或 shell 中设置）：`VITE_API_TARGET`（默认 `http://127.0.0.1:3000`）、`VITE_WEB_PORT`（默认 `5173`）。

## 常用命令

```bash
# 开发 / 构建 / 运行
npm run dev            # 并行启动后端 watch 与前端 Vite 开发服务器
npm run build          # 构建后端 server/dist + 前端 web/dist（含 vue-tsc 类型检查）
npm run start          # 运行构建产物（NestJS，占用 PORT，托管 web/dist）

# 代码质量
npm run lint           # 双端 ESLint（server + web）
npm run format:check   # 双端 Prettier 格式检查
npm run typecheck      # server tsc + web vue-tsc
npm run test           # server Jest（真实 MySQL 测试库）+ web Vitest

# 数据库
npm run db:migrate     # prisma migrate deploy（幂等，读取根 .env）
npm run db:migrate:dev -- --name <名称>  # 开发创建新迁移（需 shadow database 权限）
npm run db:generate    # 生成 Prisma Client
npm run db:status      # 查看迁移状态
```

### 测试说明

- 后端测试（Jest）使用独立测试库 `arkiv_test`（`scripts/init-mysql.sql` 已创建）；`server/test/global-setup.js` 会在测试前自动执行 `prisma migrate deploy`，测试数据隔离在 `server/src/test-setup.ts` 配置的测试库与临时数据目录中，不会污染开发库 `arkiv` 与 `data/`。
- 运行测试前后请保持本机 MySQL 运行。
- 前端测试使用 Vitest（jsdom 用于组件/HTTP 测试），无需额外服务。

## 数据目录说明

`DATA_DIR`（默认项目根 `./data`，已被 `.gitignore` 忽略）目录结构：

```text
data/
├── files/<2位hash前缀>/<uuid>.<清洗后的扩展名>   # 最终原始文件（随机存储名，不使用原始文件名）
├── chunks/<sessionId>/<index>.part              # 上传中的分片（临时）
└── tmp/merge-<sessionId>-<random>.part          # 流式合并临时文件
```

- 原始文件与分片**不通过静态资源目录暴露**，只能通过服务端鉴权接口 `/api/files/:id/content`、`/api/files/:id/download` 访问。
- 备份时需同时备份 MySQL 数据库与整个 `DATA_DIR`；恢复后请保持目录结构与文件权限可写。
- 清理任务会自动清理过期分片/临时文件/磁盘孤儿文件；服务启动时会自动创建三个子目录并检查可写。

## 项目结构

```text
arkiv/
├── 需求文档.md          # 当前需求（v0.6，本地/OSS 双存储扩展已确认版，需求唯一事实来源）
├── AGENTS.md            # Agent 协作说明
├── README.md            # 本文件
├── docs/DEPLOYMENT.md   # 生产部署与运维文档（环境盘点/部署/HTTPS/备份/排障）
├── docs/OSS-PREPARATION.md # 阿里云 OSS 前期准备与录屏操作手册（OSS 控制台准备依据）
├── docs/archive/mvp-v0.4/  # MVP 归档（需求 v0.4、TODO 阶段 0–7、HANDOFF、归档说明）
├── scripts/             # init-mysql.sql、check-mysql.sh
├── package.json         # 根包，npm workspaces（server、web）
├── server/              # NestJS 后端
│   ├── prisma/          # schema.prisma 与 migrations
│   ├── src/
│   │   ├── config/      # 配置校验与类型安全访问、公共配置接口
│   │   ├── prisma/      # PrismaService/连接池 URL
│   │   ├── common/      # 错误码/异常过滤器/校验/日志/健康检查/启动自检/存储? 等
│   │   ├── auth/        # 初始化、登录会话、鉴权守卫、改密
│   │   ├── admins/      # 子管理员账号管理
│   │   ├── files/       # 列表检索、流式读取 Range、内容/下载、删除、文件工具
│   │   ├── uploads/     # 分片上传、合并、断点续传、取消/查询、恢复
│   │   ├── storage/     # StorageService 抽象与 LocalDiskStorage
│   │   └── tasks/       # 过期清理定时任务
│   └── test/            # Jest global-setup（测试库迁移）
├── web/                 # Vue 3 + Vite 前端
│   └── src/
│       ├── api/         # Axios 实例与接口模块
│       ├── assets/      # 全局样式
│       ├── components/  # 上传面板/拖拽区/修改密码/各类型预览组件等
│       ├── layouts/     # MainLayout
│       ├── router/      # 路由表与守卫
│       ├── stores/      # user/config/setup/upload Pinia stores
│       ├── utils/       # 日期/文件/确认/下载/哈希客户端/导航等工具
│       ├── views/       # 初始化/登录/文件列表/预览/管理员管理/404
│       └── workers/     # 文件哈希与分片 MD5 Web Worker
└── data/                # 运行时数据（files/chunks/tmp，git 忽略）
```

## 常见问题

- **端口冲突**：修改 `.env` 的 `PORT`（后端）；前端开发端口修改 `web/.env` 的 `VITE_WEB_PORT`，并将 `VITE_API_TARGET` 指向新的后端地址。生产模式下前后端同源，只需访问后端端口。
- **MySQL 连接失败**：确认本机 MySQL 8.0 已启动（`mysqladmin ping` / `bash scripts/check-mysql.sh`），确认 `.env` 的 `DATABASE_URL` 用户名/密码/端口/库名正确；启动失败会输出中文提示且不会打印密码。
- **提示数据库未迁移/缺少表**：执行 `npm run db:migrate` 后重启服务（`prisma migrate deploy` 幂等）。
- **数据目录不可写**：检查 `DATA_DIR`（默认 `./data`）路径是否存在/权限是否可写；服务启动自检失败会明确提示。
- **测试失败提示缺少测试库**：重新执行 `mysql -uroot -p < scripts/init-mysql.sql` 创建 `arkiv_test` 与授权。
- **前端开发访问 `/api` 404/代理失败**：确认后端已启动在 `VITE_API_TARGET` 指向的地址；或直接使用 `npm run dev` 让根脚本同时启动双端。
- **浏览器下载/预览遇到 401**：确认已在当前浏览器完成登录；登录态默认保持 7 天（`AUTH_SESSION_TTL_DAYS`）。HTTPS 部署时请将 `COOKIE_SECURE=true`。
- **大文件上传限制/分片大小调整**：修改 `.env` 中 `MAX_FILE_SIZE`/`CHUNK_SIZE` 等后重启前后端；前端通过 `/api/config/public` 获取运行时配置。

## 文档索引

- [需求文档.md](./需求文档.md)：当前最新需求（v0.6 已确认版，本地 / OSS 双存储扩展）：存储设置与切换、OSS 分片直传与断点续传、混合文件库列表/预览/下载/删除、数据模型/接口/安全/验收标准与已确认事项。
- [docs/archive/mvp-v0.4/README.md](./docs/archive/mvp-v0.4/README.md)：MVP 阶段归档说明（原 v0.4 需求、阶段 0–7 TODO 与开发交接 HANDOFF）。
- [AGENTS.md](./AGENTS.md)：项目约束、协作规范与工作流程。
- [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md)：生产部署与运维文档（当前服务器环境盘点、缺口、部署步骤、Nginx/HTTPS、首次初始化、备份恢复、升级回滚、日常维护与排障）。
- [docs/OSS-PREPARATION.md](./docs/OSS-PREPARATION.md)：阿里云 OSS 前期准备与录屏操作手册（OSS 开通、Bucket、自定义域名与 HTTPS、免费证书 90 天续期、CORS 与本地 localhost 直传、生命周期、RAM/STS 最小权限与 AccessKey 轮换、公开链接/防盗链、验收、录屏分镜与排错）。

## Git 仓库说明

- **仓库名称**：arkiv；**默认分支**：`main`；**远端地址**：`git@github.com:xzzcy0517/arkiv.git`
- **提交规范**：简短约定式前缀（`feat:` / `fix:` / `docs:` / `test:` / `chore:`）。
- **不应提交的内容**：`.env`、`data/`（上传文件与分片）、`node_modules/`、构建产物（`dist/`）、日志与测试临时数据（已在 `.gitignore` 中忽略）。
- **需求边界**：当前范围以 `需求文档.md` v0.6 第 1.3、10 章为准（OSS 双存储扩展阶段不做已有文件迁移、多 Bucket、CDN、分享链接、秒传/去重、操作日志等）；MVP 已排除项见归档文档；部署/域名/HTTPS/备份/OSS 控制台准备分别见 [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md) 与 [docs/OSS-PREPARATION.md](./docs/OSS-PREPARATION.md)。
