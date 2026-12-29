# arkiv

内部使用的**文档资源管理系统**（简体中文、PC 端浏览器）：超级管理员与子管理员登录后，可上传任意类型文件、集中管理、在线预览常见文件、下载源文件并删除文件；超级管理员可管理子管理员账号与系统存储设置（本地磁盘 / 阿里云 OSS 双存储）。

> 当前仓库状态：MVP（阶段 0–7）与「本地 / OSS 双存储扩展」（需求文档 v0.6，已归档）均已实现；**2026-12-29 起新增 OSS CDN 加速扩展（需求文档 v0.7）**：预览/下载签名 URL 与 302 跳转使用 CDN 加速域名 `https://cdn.iwujiang.cc`（`OSS_CDN_DOMAIN`，未配置/留空回退 `https://oss.iwujiang.cc`），上传仍直传 `https://oss.iwujiang.cc`，CDN 控制台配置与验证见 [docs/CDN-ACCELERATION.md](./docs/CDN-ACCELERATION.md)（2026-12-30 已用本地 `.env` + `dev/` 对象实测真实签名 URL 经 CDN：预览 200/字节一致/Range 206/中文名/篡改 403/删除后 404/不缓存/CORS；浏览器整链路与生产部署仍待验收）。自动化测试使用 mock/stub 的 OSS/STS 客户端，不依赖真实密钥、网络或 CDN；真实 OSS 联调（`dev/` 前缀）已验证上传/续传/完成/预览/下载/删除/清理与本地回归；**2026-12-24 已补充角色 `arkiv-oss-upload-role` 的 `oss:GetObject` 与 Bucket CORS 的本地 3000 来源**，真实 OSS 预览/下载与 Chrome/Edge 3000 同源直传均复验通过（见「常见问题」）。需求见 [需求文档.md](./需求文档.md)（v0.7 已确认版）；阶段任务与交付记录见 [TODO.md](./TODO.md) 与 `docs/handoffs/`；v0.6 与 MVP 历史需求/任务/交接文档已归档至 [docs/archive/oss-v0.6/](./docs/archive/oss-v0.6/README.md)、[docs/archive/mvp-v0.4/](./docs/archive/mvp-v0.4/README.md)。生产部署与运维方案见 [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md)，阿里云 OSS 控制台前期准备见 [docs/OSS-PREPARATION.md](./docs/OSS-PREPARATION.md)，CDN 配置手册见 [docs/CDN-ACCELERATION.md](./docs/CDN-ACCELERATION.md)。技术实现按生产可用标准建设：MySQL 8 + NestJS + Prisma + Vue 3 + Vite，大文件分片上传（本地流式 / OSS 浏览器直传）、断点续传、流式合并/下载/Range、Web Worker 哈希与 CRC64、过期清理定时任务等。

## 功能概览

- **角色与权限**
  - 超级管理员：首次初始化创建（不可删除/停用）；管理子管理员账号（创建、启用/停用、重置密码、删除）；拥有全部文件操作权限；可访问「系统设置 → 存储设置」（查看 OSS 配置就绪信息、测试 OSS 连接、切换本地/OSS）。
  - 子管理员：上传、查看、预览、下载、删除任意文件；可修改本人登录密码；不能管理账号；不可见/不可访问系统设置页面（接口返回 403），上传区域只读看到当前上传目标。
  - 未登录用户：仅可访问登录页与首次初始化页；所有业务接口与文件/下载/预览直链服务端鉴权（未登录返回 401）。
- **双存储与系统存储设置**
  - 支持**本地磁盘（LOCAL）**与**阿里云 OSS（OSS）**两种存储并存；默认 `LOCAL`，已有本地文件与接口完全兼容，无需迁移。
  - 超级管理员在「系统设置 → 存储设置」（`/settings/storage`）查看当前模式与非敏感 OSS 配置就绪快照（Region、Bucket、服务端 Endpoint 使用内外网、自定义域名、上传前缀、AccessKey 是否已配置、Role ARN、缺失变量名与格式问题）；不展示任何密钥值。
  - 支持「测试 OSS 连接」（校验配置 → 短期 STS AssumeRole → 前缀下随机探针对象写入/读取/删除并确保清理，无残留）与模式切换（二次确认；切 OSS 前校验配置完整性与连通性，失败保持原设置并展示中文错误；切回本地始终允许，即使 OSS 故障）；模式持久化到 MySQL，重启后保持。
  - 切换只影响之后新建的上传会话；已有文件与进行中上传不受影响，不自动迁移或重新上传；不自动降级本地（OSS 不可用时明确报错，由管理员切换或修复配置）。
  - 上传区域（拖拽区与上传队列）只读展示当前上传目标「本地磁盘 / 阿里云 OSS」；每个上传任务按服务端返回的 `storageType` 展示「本地 / OSS」标签，完成后展示耗时与平均速度。
- **文件上传（本地分片 / OSS 直传与断点续传）**
  - 单个 / 批量 / 拖拽上传（不限扩展名）；同时上传文件数、分片并发、分片重试次数可配置。
  - 所有文件统一走分片流程；客户端 Web Worker（`hash-wasm`）增量计算整文件 SHA-256、CRC64-ECMA（`fileCrc64`）、文件指纹与分片 MD5，不阻塞主线程。
  - 本地模式：分片经服务端流式写盘并流式合并。OSS 模式：服务端创建会话并生成对象键、签发仅限当前对象键 `oss:PutObject` 的 STS 临时凭证；浏览器直传 OSS 自定义域名（`UploadPart`，携带 `Content-MD5`），服务端校验分片上报并由服务端调用 `CompleteMultipartUpload`；永久 AccessKey 只保存在服务端 `.env`。
  - 暂停 / 继续 / 取消、分片失败自动指数退避重试、手动重试；合并缺片/坏片自动补传重试；长上传临时凭证到期前/鉴权失败时自动续期（前端单飞共享刷新 Promise）。
  - 刷新页面/关闭重开浏览器/断网重连/服务重启后重新选择同一文件仅上传缺失分片；续传原会话保持原存储类型；OSS 续传/查询/完成前以 `ListParts` 对账，返回真实已完成/缺失分片，`NoSuchUpload` 自动重建新会话；本地文件变化（指纹变化）不会误续传。
  - 同名文件自动重命名（`报告.pdf` → `报告(1).pdf`）；超限文件在入队前拒绝并提示文件名；OSS 0 字节文件由服务端写入空对象（不调用分片上传）；完成前校验对象大小与整文件 CRC64-ECMA，不一致拒绝且不生成文件记录。
- **文件管理**
  - 列表按上传时间倒序、游标（keyset）分页（默认每页 20 条，最大 100）、按文件名模糊搜索、类型筛选（PDF / Word / Excel / PPT / 图片 / 视频 / 音频 / 其他）与存储类型筛选（本地 / 阿里云 OSS）可组合；列表展示存储列，预览页显示存储位置。
  - 列表状态同步 URL query，进入预览返回时保留搜索/筛选/分页现场。
- **在线预览**
  - PDF：pdf.js 分页按需渲染，支持翻页、页码跳转、缩放、适应宽度、全屏、加载进度与损坏/加密提示。
  - 图片：jpg/jpeg/png/gif/webp/bmp/svg，自适应、放大/缩小/重置、全屏。
  - 视频/音频：HTML5 原生播放器，依赖 Range 边下边播与拖动；不支持的编码提示下载。
  - Word / Excel / PPT / 压缩包及其他：展示信息卡与下载入口。
  - 本地文件经 `/api/files/:id/content` 服务端流式响应（Range/HEAD、内联/附件安全策略）；OSS 文件的 PDF、栅格图片、视频、音频通过 `GET /api/files/:id/signed-url?purpose=preview` 获取短期签名 URL 直连 OSS（支持 Range，不经过 ECS 文件流）；`/content` 对 OSS 非 SVG 文件兼容返回 302；OSS SVG 由服务端流式代理返回并附加 `CSP sandbox`、`nosniff` 等安全头（支持 Range），不暴露无沙箱直链；签名 URL 过期或加载失败时前端提示并允许重试重新获取。
- **下载与删除**
  - 本地文件：流式下载、支持 Range/HEAD、保留中文原始文件名（RFC 5987）；大文件不整文件读入内存、不经过前端 Blob。
  - OSS 文件：`/api/files/:id/download` 鉴权后返回 302 到短期签名 URL（`response-content-disposition=attachment` + RFC 5987 原始中文文件名），浏览器直接从 OSS 下载（支持 Range），不经过 ECS 文件流；签名 URL 过期后重新点击下载即可获取新地址。
  - 删除二次确认（展示文件名与不可恢复提示），删除后列表/搜索消失、预览/下载/详情立即 404。本地文件清理磁盘文件；OSS 文件在删除事务中写入持久化删除待办，接口立即 204，随后异步调用 `DeleteObject`，失败由清理任务重试，不阻塞删除。
- **账号与安全**
  - argon2id 密码哈希；不透明随机会话令牌 + httpOnly Cookie，数据库仅存 SHA-256 哈希，支持服务端立即失效；停用/删除/改密/重置密码即时失效相关会话。
  - 统一错误码与错误体 `{ code, message, details? }`；DTO 校验中文提示；pino 结构化日志（请求 ID/耗时，脱敏密码、Cookie、令牌、AccessKey/Secret、`SecurityToken`、签名 URL 查询参数、`Authorization` 等）。
  - 上传文件响应加 `CSP sandbox`、`nosniff` 等安全头；非预览类型强制附件；路径全部服务端生成并校验根目录范围；OSS 对象键完全由服务端生成（随机 UUID + 清洗扩展名），不暴露对象键/Bucket/磁盘路径。
  - 签名 URL 使用 STS 临时凭证（Session Policy 精确限制单对象 `oss:GetObject`），有效期可配置，响应 `Cache-Control: no-store`，不写入日志；下载文件名编码防 CRLF/头注入；SVG 代理保留 CSP sandbox；设置接口与健康检查不返回任何密钥或凭证。
- **清理与恢复**
  - 应用内定时任务（默认每小时，UTC，单飞、步骤失败隔离、输出每步计数/耗时与脱敏失败原因）：
    - 本地步骤：过期上传会话 → EXPIRED 并清理分片/临时文件；卡住的 MERGING 会话恢复；过期已结束会话与过期登录会话清理；磁盘孤儿分片目录/临时合并文件/孤儿最终文件清理。
    - OSS 步骤：过期 OSS 会话 `AbortMultipartUpload`（失败保留信息重试）；待删除文件任务重试 `DeleteObject`；按配置前缀 `ListMultipartUploads` 清理超阈值且无活动会话的孤儿分片任务（不调用 `ListObjects`）；卡住 MERGING OSS 会话恢复（不重复合并、不生成重复文件）。
  - 健康检查 `GET /api/health`（DB、数据目录可写、非敏感 `storage: { mode, ready }`；不调用远端 OSS/STS，OSS 未就绪返回 503）；启动自检（未迁移/DB 不可用/目录不可写快速失败并给出中文提示；OSS 模式配置缺失/非法时输出脱敏错误日志并继续启动，便于管理员登录后修复或切回本地）；优雅退出。

## 技术栈

| 层次 | 选型 |
| --- | --- |
| 运行时 | Node.js ≥ 20 LTS（实测 v24.20.0）、TypeScript 5.9 strict |
| 后端 | NestJS 11（Express 适配器）、`@nestjs/config`、`@nestjs/schedule`、`@nestjs/serve-static`、`nestjs-pino`、class-validator |
| 数据访问 | Prisma 6.19.3（MySQL，`prisma migrate deploy` 迁移） |
| 数据库 | **MySQL 8.0**（InnoDB、utf8mb4 / utf8mb4_0900_ai_ci；使用本机 MySQL，不使用 Docker / SQLite） |
| 前端 | Vue 3.5 + TypeScript + Vite 7 + Element Plus + Pinia + Vue Router + Axios |
| 预览与哈希 | pdfjs-dist 6、浏览器原生音视频播放器、Web Worker + hash-wasm（SHA-256、CRC64-ECMA、分片 MD5） |
| 文件存储 | 本地磁盘（`StorageService` 抽象 + `LocalDiskStorage`）+ 阿里云 OSS（服务端 REST V1 客户端、STS AssumeRole、签名 URL；OSS 模式浏览器分片直传） |
| 定时任务 | 应用内 `@nestjs/schedule` + cron（无 Redis/MQ） |

## 环境要求

- **Node.js ≥ 20 LTS** 与 npm（建议 npm ≥ 10）。
- **本机已安装并启动的 MySQL 8.0**（不使用 Docker）。需具备 root（或管理员）权限以执行一次初始化脚本创建数据库与账号。
- 本地磁盘模式无需其他外部服务（不依赖 Redis、消息队列、FFmpeg、LibreOffice）。
- OSS 模式额外需要阿里云 OSS 私有 Bucket、配置 HTTPS 的自定义域名、Bucket CORS、RAM 用户与 RAM 角色（STS）；控制台准备步骤见 [docs/OSS-PREPARATION.md](./docs/OSS-PREPARATION.md)。本地开发与生产共用 Bucket 时通过对象前缀 `dev/` 与 `arkiv/` 隔离。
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
# 默认存储模式为 LOCAL（本地磁盘），OSS 变量可留空；启用 OSS 见下文「OSS 双存储配置与本地直传」
```

> `.env` 已被 `.gitignore` 忽略，真实密钥只写在 `.env`（本地单用户开发建议权限 `600`；生产部署统一 `root:arkiv 640`，见「生产部署」），不要提交到仓库或分享到聊天/截图。修改 `.env` 后需重启后端进程生效。`DATA_DIR` 是否可写、数据库迁移与 OSS 配置的启动校验见下文。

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

- 前端：<http://127.0.0.1:5173>（Vite 固定监听 `127.0.0.1`、端口 5173，`strictPort`；由前端代理 `/api` 到后端）
- 后端 API：<http://localhost:3000/api>（健康检查：`/api/health`）

生产模式（构建前后端并对 `web/dist` 托管，前后端同源，单端口访问）：

```bash
npm run build          # 构建 server/dist 与 web/dist
npm run start          # 启动 NestJS（默认端口 3000，同时托管前端）
```

- 访问 <http://localhost:3000>（首次启动自动进入 `/setup` 初始化页）。
- 本地生产构建默认 <http://localhost:3000>（同源）的 OSS 直传已加入 Bucket CORS 并实测通过；若改用其他端口/主机，处理方式见下文「本地开发直传 OSS」。

### 5. 首次初始化超级管理员

首次打开页面会进入初始化页，填写超级管理员用户名、密码（可选显示名称）提交后自动登录并进入文件管理页；初始化完成后入口永久关闭，后续访问进入登录页。

## OSS 双存储配置与本地直传

本地磁盘模式无需任何 OSS 配置即可运行；以下步骤适用于需要启用阿里云 OSS 的场景。OSS 控制台操作（Bucket、自定义域名与 HTTPS 证书、CORS、生命周期、RAM 用户/角色与权限、AccessKey 轮换）以 [docs/OSS-PREPARATION.md](./docs/OSS-PREPARATION.md) 为准。

### 1. 控制台前置

- 私有 Bucket（保持阻止公共访问开启、版本控制关闭）；自定义域名已完成 CNAME 与 HTTPS 证书托管（本项目当前使用 `https://oss.iwujiang.cc`，免费证书 90 天有效，到期前按 `docs/OSS-PREPARATION.md` 5.5 续期）。
- Bucket CORS 来源精确列出生产与本地开发 Origin（当前已含 `https://arkiv.iwujiang.cc`、`http://localhost:5173`、`http://127.0.0.1:5173`、`http://localhost:3000`、`http://127.0.0.1:3000`，见下文「本地开发直传 OSS」），Methods 包含 GET/POST/PUT/DELETE/HEAD，允许 Headers 使用 `*`，暴露 `ETag`、`Content-Range`、`Accept-Ranges`、`Content-Length`、`Content-Disposition`、`x-oss-request-id`，勾选 `Vary: Origin`。
- RAM 用户 `arkiv-oss-app`：仅具备调用 STS `AssumeRole` 与服务端 OSS 操作所需的最小权限（`arkiv-oss-app-policy` 已含 `PutObject`/`GetObject`/`DeleteObject`/`AbortMultipartUpload`/`ListParts`/`ListMultipartUploads` 与限定角色的 `sts:AssumeRole`）；AccessKey 仅保存在服务端 `.env`。
- RAM 角色 `arkiv-oss-upload-role`：具备 `oss:PutObject`、`oss:GetObject`、`oss:AbortMultipartUpload`、`oss:ListParts`（**2026-12-24 已补充 `oss:GetObject` 并完成真实预览/下载复验**；本地 `dev/` 与生产 `arkiv/` 共用 Bucket/角色时资源保持 `acs:oss:*:*:arkiv-files-prod-7k2m/*`，如拆分独立角色/Bucket 再收紧）。浏览器直传的 Session Policy 仅授予当前对象键的 `oss:PutObject`，签名 URL 的 Session Policy 仅授予当前对象键的 `oss:GetObject`。角色策略 JSON 与验收记录见 `docs/OSS-PREPARATION.md` 8.3。
- 生命周期规则：确认已保存「7 天清理未完成碎片、不删除正常文件」；不开启公共读前缀。CDN 仅用于 OSS 预览/下载读取（0 秒不缓存、私有 Bucket 回源关闭、CDN 鉴权关闭，见 [docs/CDN-ACCELERATION.md](./docs/CDN-ACCELERATION.md)），上传仍直传 `https://oss.iwujiang.cc`。

### 2. 配置 `.env`

本地开发（`NODE_ENV=development`，使用 `dev/` 前缀）示例（真实密钥只写本地 `.env`，以下用 `<...>` 占位）：

```dotenv
OSS_REGION=oss-cn-shenzhen
OSS_BUCKET=arkiv-files-prod-7k2m
OSS_ENDPOINT=https://oss-cn-shenzhen.aliyuncs.com
OSS_INTERNAL_ENDPOINT=https://oss-cn-shenzhen-internal.aliyuncs.com
OSS_USE_INTERNAL_ENDPOINT=false
OSS_CUSTOM_DOMAIN=https://oss.iwujiang.cc
# 可选：预览/下载签名 URL 的 CDN 加速域名；留空/未配置回退 OSS_CUSTOM_DOMAIN，上传不受影响
OSS_CDN_DOMAIN=https://cdn.iwujiang.cc
OSS_ACCESS_KEY_ID=<RAM 用户 AccessKey ID>
OSS_ACCESS_KEY_SECRET=<RAM 用户 AccessKey Secret>
OSS_ROLE_ARN=acs:ram::<账号ID>:role/arkiv-oss-upload-role
OSS_UPLOAD_PREFIX=dev/
OSS_STS_DURATION_SECONDS=3600
OSS_SIGNED_URL_TTL_SECONDS=3600
```

- **Endpoint 选择**：服务端调用 OSS API 在 `OSS_USE_INTERNAL_ENDPOINT=false` 时使用公网 `OSS_ENDPOINT`（本地开发），为 `true` 时使用 `OSS_INTERNAL_ENDPOINT`（仅生产同地域 ECS，必须配置合法内网 Endpoint）；**浏览器直传始终使用 `OSS_CUSTOM_DOMAIN`**；**预览/下载签名 URL 与 302 跳转使用生效签名域名 `OSS_CDN_DOMAIN ?? OSS_CUSTOM_DOMAIN`**（当前为 `https://cdn.iwujiang.cc`，未配置/留空回退 `https://oss.iwujiang.cc`），均不使用 Bucket 默认 `*.aliyuncs.com` 域名。`OSS_CDN_DOMAIN` 必须为 HTTPS origin（不带结尾 `/`、路径、查询或认证信息），未配置不影响 OSS 模式就绪，配置非法会作为 OSS 配置问题使 OSS 模式不就绪（应用仍启动、可修复或切回 LOCAL）。
- **前缀隔离**：本地开发使用 `dev/`，生产环境（`NODE_ENV=production`）必须使用 `arkiv/`（未设置时生产默认 `arkiv/`；设为其他值会被校验拒绝）。前缀会规范化为去掉开头 `/`、补结尾 `/`，拒绝 `..`、控制字符、空字符及 `* ? \ #`。
- **必填与校验**：仅 OSS 模式需要必填项齐全且格式合法；LOCAL 模式下 OSS 变量可留空，填写则校验格式。`OSS_CDN_DOMAIN` 为可选变量，留空/未配置回退 `OSS_CUSTOM_DOMAIN`，格式非法时记录 `OSS_CDN_DOMAIN` issue 并使 OSS 配置不就绪。校验错误只输出变量名与规则，不回显配置值/密钥；修改 `.env` 需重启后端生效。
- **OSS 配置缺失/非法时**：应用仍可启动（输出醒目脱敏错误日志）；健康检查返回 503 且 `storage.ready=false`；新的 OSS 上传初始化返回 503 `STORAGE_NOT_CONFIGURED`，不自动降级本地；超级管理员可在设置页看到缺失变量/格式问题并修复或切回本地。
- **有效期**：STS 凭证默认 3600 秒（范围 900–3600，不超过角色最大会话 1 小时）；签名 URL 默认 3600 秒（范围 60–86400），实际过期时间不超过临时凭证到期时间；长上传前端自动续期临时凭证，不延长上传会话过期时间。

### 3. 启用 / 切换存储模式

1. 超级管理员登录后打开顶部导航「系统设置 → 存储设置」（`/settings/storage`）。
2. 在 OSS 配置就绪区域核对非敏感快照与缺失变量/格式问题（AccessKey 仅显示已配置/未配置）；「自定义访问域名」显示上传域名，「预览 / 下载签名域名」显示当前生效签名域名与「CDN 加速」/「OSS 直连」标签。
3. 点击「测试 OSS 连接」：服务端执行配置校验、短期 STS `AssumeRole` 与配置前缀下探针对象写入/读取/删除（`__arkiv_connection_test__/<uuid>`），不触碰用户文件且不残留探针；失败时展示脱敏原因（可含错误码/OSS 错误码/RequestId）。
4. 选择「阿里云 OSS」并点击保存，在二次确认中确认；切 OSS 前会再次执行上述配置与连通性校验，失败保持原设置。切回「本地磁盘」始终允许且无需 OSS 校验。
5. 切换只影响之后新建的上传会话：已有文件仍可访问/预览/下载/删除，进行中的上传任务继续使用原会话与原存储类型；不会自动迁移或重新上传。取消旧存储类型的未完成上传后重新上传，才会按当前模式创建新会话。
6. 子管理员看不到「系统设置」入口，直接访问被拦截，调用设置接口返回 403；上传区域只读显示当前目标。相关接口：`GET/PUT /api/settings/storage`、`POST /api/settings/storage/test`（仅超级管理员），`GET /api/storage/target`（任意已登录管理员，仅返回 `{ mode }`）。

### 4. 本地开发直传 OSS

- 使用 `npm run dev` 启动后访问 <http://127.0.0.1:5173>（Vite 代理 `/api` 到 `http://127.0.0.1:3000`）；前端可选变量在 `web/.env` 或 shell 设置：`VITE_API_TARGET`（默认 `http://127.0.0.1:3000`）、`VITE_WEB_PORT`（默认 `5173`，`strictPort`，被占用会直接报错而非自动换端口）。
- 浏览器页面 Origin 必须精确出现在 Bucket CORS 来源中（协议 + 主机 + 端口完全一致）。当前已配置来源：`https://arkiv.iwujiang.cc`、`http://localhost:5173`、`http://127.0.0.1:5173`、`http://localhost:3000`、`http://127.0.0.1:3000`（2026-12-24 已加入 3000 源并实测预检 200；未配置的来源如 5174 返回 403）。若修改 `VITE_WEB_PORT`、使用其他主机/IP 或 `localhost`/`127.0.0.1` 不一致，请按 [docs/OSS-PREPARATION.md](./docs/OSS-PREPARATION.md) 6.3 手动补充 CORS；CORS 规则生效可能有延迟（控制台提示最长 15 分钟），客户端也可能缓存预检结果，必要时清缓存/无痕窗口重试。不要使用 `*`。
- 本地页面为 HTTP 而 OSS 自定义域名为 HTTPS，上传目标为 HTTPS，不存在混合内容问题；要求浏览器可访问 `https://oss.iwujiang.cc` 且证书有效。
- **本地生产构建**：`npm run build && npm run start` 同源运行在默认 <http://localhost:3000>。Bucket CORS 已包含 `http://localhost:3000`、`http://127.0.0.1:3000`，2026-12-24 实测 Chrome/Edge 在 `localhost:3000` / `127.0.0.1:3000` 同源直传、暂停续传、预览、下载均通过（OPTIONS 预检 200）；也可使用 `PORT=5173 npm run start` 访问 <http://127.0.0.1:5173>（5173 来源已在 CORS 中）。如修改端口/主机或使用其他 Origin（如未配置的 5174），须按 `docs/OSS-PREPARATION.md` 6.3 补充 CORS 后重试。
- 生产环境页面 Origin `https://arkiv.iwujiang.cc` 已在 CORS 中；本地开发/联调统一使用 `dev/` 前缀，验收后清理测试对象，不触碰生产 `arkiv/` 前缀下的对象。
- 上传实现必须始终使用自定义域名 `OSS_CUSTOM_DOMAIN`（如 `https://oss.iwujiang.cc`）；浏览器对 OSS 的 `UploadPart` 请求应直达自定义域名，不经过 ECS `/api`，也不得经过 CDN。预览/下载签名 URL、302 跳转使用 `OSS_CDN_DOMAIN ?? OSS_CUSTOM_DOMAIN`。

## 生产部署

生产环境（Ubuntu 22.04 + 本机 MySQL 8.0 + Nginx + Certbot + systemd，单端口同源部署）的完整步骤、服务器环境盘点、HTTPS/域名配置、备份恢复、升级回滚与故障排查见 **[docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md)**；OSS 控制台准备见 [docs/OSS-PREPARATION.md](./docs/OSS-PREPARATION.md)。

部署要点摘要：

- 应用由 `npm run build` 生成 `server/dist` 与 `web/dist`，通过 `node server/dist/main.js` 运行，由 systemd 托管；NestJS 同源托管前端与 `/api`。
- Nginx 负责 TLS 终止与反向代理到 `127.0.0.1:3000`（关闭代理缓冲、放宽超时以支持本地分片上传/流式下载），Certbot 签发并自动续期证书。**OSS 文件体流量（浏览器分片直传直达 `oss.iwujiang.cc`；预览/下载经 CDN `cdn.iwujiang.cc` 回源 OSS）不经过 ECS / Nginx，不需要为 OSS 增加 Nginx 代理/缓冲配置**。
- 生产 `.env` 必须设置 `NODE_ENV=production`、`COOKIE_SECURE=true`、绝对路径 `DATA_DIR` 与独立强密码数据库账号；不要直接在生产使用本地开发脚本 `scripts/init-mysql.sql`。
- 启用 OSS 时生产 `.env` 还需：真实 `OSS_ACCESS_KEY_ID`/`OSS_ACCESS_KEY_SECRET`/`OSS_ROLE_ARN`、`OSS_REGION`、`OSS_BUCKET`、`OSS_ENDPOINT`、`OSS_CUSTOM_DOMAIN`、`OSS_CDN_DOMAIN`（启用 CDN 时如 `https://cdn.iwujiang.cc`）、`OSS_UPLOAD_PREFIX=arkiv/`、`OSS_USE_INTERNAL_ENDPOINT=true` 与合法的 `OSS_INTERNAL_ENDPOINT`；生产 `.env` 权限统一为 `root:arkiv 640`（systemd 服务以用户/组 `arkiv` 运行，group 只读；root 编辑；其他用户不可读；本地单用户开发 `.env` 可用 600），更新后重启服务并在「系统设置」测试连接。
- 上线前确认：RAM 角色具备上传/预览/下载所需最小权限（`oss:PutObject`、`oss:GetObject`、`oss:AbortMultipartUpload`、`oss:ListParts`；`oss:GetObject` 已于 2026-12-24 补充并复验）；Bucket 保持私有、CORS 仅允许生产与所需本地来源（当前含 `http://localhost:3000`、`http://127.0.0.1:3000`）、生命周期规则已保存（7 天清理未完成碎片、不删除正常文件）；曾暴露的 AccessKey 已按 `docs/OSS-PREPARATION.md` 8.5 轮换且含明文密钥的 CSV 已删除；`oss.iwujiang.cc` 证书在到期（2027-03-22）前按手册续期；CDN 已开通时确认 `cdn.iwujiang.cc` 证书（`cert-3jzxf`，到期 2027-03-29）与费用预算提醒，CDN 配置遵循 `docs/CDN-ACCELERATION.md`（0 秒不缓存、完整保留 query、Range 回源、私有 Bucket 回源关闭、CDN 鉴权关闭，不动 `oss.iwujiang.cc`/Bucket CORS）。
- 使用专用系统用户 `arkiv` 运行，MySQL 仅监听 `127.0.0.1`，云安全组/UFW 仅放行 22/80/443，禁止公网访问 3000/3306。
- 首次可访问后立即完成 `/setup` 超级管理员初始化；配置每日冷备份、异机/云快照与证书续期检查。备份范围包含 MySQL、`DATA_DIR` 与 OSS Bucket 中的对象数据（使用 OSS 时请按 OSS 侧策略保护对象数据；恢复时需保持数据库记录与对象一致）。

## 环境变量

根目录 `.env` 可覆盖默认值（完整示例与注释见 `.env.example`）。数据库连接、端口等基础变量缺失必填项或格式非法时服务启动即失败并输出中文提示（不打印敏感值）；OSS 变量按存储模式校验：LOCAL 模式缺失不阻止启动，OSS 模式缺失/非法时应用仍启动但健康检查返回 503、上传初始化返回 503 `STORAGE_NOT_CONFIGURED`，管理员可修复配置或切回本地（详见「OSS 双存储配置与本地直传」）。所有错误信息只列变量名与规则，不回显配置值。

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `NODE_ENV` | `development` | `development` / `test` / `production`；`production` 时强制 OSS 生产前缀 `arkiv/` |
| `PORT` | `3000` | 后端监听端口（1–65535） |
| `LOG_LEVEL` | `info` | `error` / `warn` / `info` / `debug` / `verbose` |
| `DATABASE_URL` | 必填 | MySQL 连接串，如 `mysql://arkiv:arkiv_dev_password@localhost:3306/arkiv` |
| `DB_POOL_SIZE` | `10` | Prisma 连接池大小（注入 `connection_limit`） |
| `DATA_DIR` | `./data` | 本地文件/分片/临时数据根目录（相对路径基于项目根目录解析） |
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
| `OSS_REGION` | OSS 模式必填 | OSS 区域，如 `oss-cn-shenzhen` |
| `OSS_BUCKET` | OSS 模式必填 | 目标 Bucket 名称（3–63 位小写字母、数字或短横线，不能以短横线开头/结尾） |
| `OSS_ENDPOINT` | OSS 模式必填 | 服务端公网 Endpoint（如 `https://oss-cn-shenzhen.aliyuncs.com`）；仅协议、主机与可选端口，不含路径/查询/认证信息 |
| `OSS_INTERNAL_ENDPOINT` | 可选（启用内网时必填） | 同地域 ECS 内网 Endpoint（如 `https://oss-cn-shenzhen-internal.aliyuncs.com`）；仅服务端使用，浏览器不可用 |
| `OSS_USE_INTERNAL_ENDPOINT` | `false` | 服务端调用 OSS API 是否使用内网 Endpoint；本地开发 `false`，生产 `true`；为 `true` 时必须配置合法 `OSS_INTERNAL_ENDPOINT`；浏览器直传使用 `OSS_CUSTOM_DOMAIN`，签名使用 `OSS_CDN_DOMAIN ?? OSS_CUSTOM_DOMAIN` |
| `OSS_CUSTOM_DOMAIN` | OSS 模式必填 | 浏览器分片直传与签名回退使用的自定义域名（必须 HTTPS 且不带结尾 `/`，如 `https://oss.iwujiang.cc`）；不得改为 CDN 域名 |
| `OSS_CDN_DOMAIN` | 可选 | 预览/下载签名 URL 与 302 跳转使用的 CDN 加速域名（HTTPS origin，不带结尾 `/`、路径、查询或认证信息，如 `https://cdn.iwujiang.cc`）；未配置/留空回退 `OSS_CUSTOM_DOMAIN`；配置非法视为 OSS 配置问题 |
| `OSS_ACCESS_KEY_ID` | OSS 模式必填 | RAM 用户 AccessKey ID；仅服务端读取，真实值只写 `.env`，不得提交仓库、打印或下发前端 |
| `OSS_ACCESS_KEY_SECRET` | OSS 模式必填 | RAM 用户 AccessKey Secret；最高敏感级，仅服务端读取，真实值只写 `.env` |
| `OSS_ROLE_ARN` | OSS 模式必填 | 浏览器直传与签名 URL 使用的 RAM 角色 ARN，如 `acs:ram::<账号ID>:role/arkiv-oss-upload-role` |
| `OSS_UPLOAD_PREFIX` | 生产 `arkiv/`；其他 `dev/` | 对象键前缀；会规范化为去掉开头 `/`、补结尾 `/`，拒绝 `..`/控制字符/空字符及 `* ? \ #`；本地开发用 `dev/`、生产强制 `arkiv/`，二者必须隔离 |
| `OSS_STS_DURATION_SECONDS` | `3600` | STS 临时凭证有效期（秒），范围 900–3600（不超过角色最大会话 1 小时） |
| `OSS_SIGNED_URL_TTL_SECONDS` | `3600` | 预览/下载签名 URL 有效期（秒），范围 60–86400；实际到期时间不超过临时凭证到期时间 |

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

- `npm run test` 依次执行后端 Jest 与前端 Vitest；运行前后请保持本机 MySQL 运行。
- 后端测试（Jest）使用独立测试库 `arkiv_test`（`scripts/init-mysql.sql` 已创建）；`server/test/global-setup.js` 会在测试前自动执行 `prisma migrate deploy`，测试数据隔离在 `server/src/test-setup.ts` 配置的测试库与临时数据目录中，不会污染开发库 `arkiv` 与 `data/`。
- 后端 OSS/STS 相关测试一律使用 `server/src/test-utils/` 中的 Fake/Stub 客户端（`oss-fake.client.ts`、`sts-fake.client.ts` 等），不依赖真实 AccessKey、Bucket 与网络；覆盖配置校验、存储模式设置与权限、对象键/前缀安全、STS Session Policy、`ListParts` 对账、分片上报幂等、完成合并/CRC64/事务/恢复、签名 URL 与 SVG 代理、删除待办与清理步骤、本地模式回归等。
- 真实 OSS 联调不使用自动化测试：使用本地 `.env` 真实配置与 `dev/` 前缀手工验证（上传、续传、完成、预览、下载、删除、清理），2026-12-24 已在角色补充 `oss:GetObject` 与 CORS 3000 源后完成真实预览/下载/浏览器复验；验收后删除测试对象/分片/临时库并确认 `dev/` 无残留；不要用自动化测试或本地开发触碰生产 `arkiv/` 前缀。
- 前端测试使用 Vitest（jsdom 用于组件/HTTP 测试），覆盖存储设置页/状态、上传目标展示、OSS 直传/续传/凭证续期/CRC64、文件列表存储类型筛选、预览签名 URL 与 SVG 代理回退等，无需额外外部服务。

## 数据目录与存储模型

### 本地数据目录（`DATA_DIR`）

`DATA_DIR`（默认项目根 `./data`，已被 `.gitignore` 忽略）目录结构：

```text
data/
├── files/<2位hash前缀>/<uuid>.<清洗后的扩展名>   # 本地模式最终原始文件（随机存储名，不使用原始文件名）
├── chunks/<sessionId>/<index>.part              # 本地模式上传中的分片（临时）
└── tmp/merge-<sessionId>-<random>.part          # 本地模式流式合并临时文件
```

- 仅本地模式的文件体、分片与临时合并文件落在 `DATA_DIR`；OSS 模式文件体保存在 OSS Bucket 中，服务端只处理元数据、合并确认、签名、预览代理与清理（SVG 代理为流式转发，不写入磁盘；临时目录仍用于本地模式与内部临时文件）。
- 原始文件与分片**不通过静态资源目录暴露**，只能通过服务端鉴权接口 `/api/files/:id/content`、`/api/files/:id/download` 访问；OSS 对象保持私有，仅通过服务端签发的短期签名 URL 或服务端 SVG 代理访问，不提供公共读前缀。
- 备份时需同时备份 MySQL 数据库与整个 `DATA_DIR`；恢复后请保持目录结构与文件权限可写。使用 OSS 时，Bucket 中的对象字节是数据的一部分，需按 OSS 侧策略一并备份/保护，并保证恢复后数据库记录与对象一致。
- 清理任务会自动清理过期分片/临时文件/磁盘孤儿文件；服务启动时会在本地存储初始化时自动创建三个子目录并检查可写。

### 数据库与 OSS 对象模型

- **MySQL 是文件元数据与上传会话的唯一事实来源**；`npm run db:migrate` 可幂等升级空库或现有库，既有 `files`/`upload_sessions` 自动归属 `storage_type=LOCAL`，不重写已有数据、不改变原有访问行为。
- `files`：新增 `storage_type`（`LOCAL` / `OSS`，默认 `LOCAL`）及 `(storage_type, uploaded_at, id)` 索引；`storage_key` 全局唯一，本地为相对磁盘键、OSS 为服务端生成的对象键（API 不暴露对象键/Bucket/磁盘路径，仅返回 `storageType`）。
- `upload_sessions`：新增 `storage_type`、`oss_upload_id`、`oss_object_key`、`oss_bucket`、`file_crc64`（整文件 CRC64-ECMA 十进制字符串）；`upload_chunks` 新增 `etag`（OSS 分片 ETag，规范化存储），保持 `(session_id, chunk_index)` 唯一约束。
- `system_settings`：键值设置表，保存 `storage.mode`（`LOCAL` / `OSS`）及最后更新人/更新时间；不存储任何 OSS 密钥或临时凭证；未配置时按 `LOCAL`。
- `storage_deletion_tasks`：OSS 删除待办（`storage_type`、`storage_key`、重试次数、脱敏失败原因、下次重试时间）；与文件删除记录在同一事务写入，清理任务重试 `DeleteObject` 成功后移除。
- OSS 对象键格式：`<OSS_UPLOAD_PREFIX>files/<sessionId>/<randomUUID><.清洗后的扩展名>`；前缀规范化并拒绝路径穿越/控制字符/通配符，扩展名经清洗，不使用原始文件名或用户路径。本地开发前缀 `dev/`，生产前缀 `arkiv/`（`NODE_ENV=production` 时强制），环境隔离。

## 项目结构

```text
arkiv/
├── 需求文档.md          # 当前需求（v0.7，OSS CDN 加速扩展已确认版，需求唯一事实来源）
├── TODO.md              # 当前阶段任务拆解、验收标准与交付记录
├── AGENTS.md            # Agent 协作说明
├── README.md            # 本文件
├── docs/DEPLOYMENT.md   # 生产部署与运维文档（环境盘点/部署/HTTPS/备份/排障）
├── docs/OSS-PREPARATION.md # 阿里云 OSS 前期准备与录屏操作手册（OSS 控制台准备依据）
├── docs/CDN-ACCELERATION.md # 阿里云 CDN 加速配置手册与验证记录
├── docs/handoffs/       # 各任务开发交接记录（当前 v0.7 CDN 阶段）
├── docs/archive/oss-v0.6/  # v0.6 归档（需求 v0.6、TODO 阶段 0–10、handoffs 0.1–10.2）
├── docs/archive/mvp-v0.4/  # MVP 归档（需求 v0.4、TODO 阶段 0–7、HANDOFF、归档说明）
├── scripts/             # init-mysql.sql、check-mysql.sh
├── package.json         # 根包，npm workspaces（server、web）
├── server/              # NestJS 后端
│   ├── prisma/          # schema.prisma 与 migrations（含 OSS 双存储迁移）
│   ├── src/
│   │   ├── config/      # 环境变量与 OSS 配置校验、类型安全访问、公共配置接口
│   │   ├── prisma/      # PrismaService/连接池 URL
│   │   ├── common/      # 错误码/异常过滤器/校验/日志脱敏/健康检查/启动自检/中间件等
│   │   ├── auth/        # 初始化、登录会话、鉴权守卫、改密
│   │   ├── admins/      # 子管理员账号管理
│   │   ├── settings/    # 系统存储设置、OSS 配置状态快照、STS 凭证/连接测试、模式与目标接口
│   │   ├── files/       # 列表检索与存储类型筛选、流式 Range、签名 URL、SVG 代理、删除
│   │   ├── uploads/     # 本地分片与合并、OSS 会话/分片上报/凭证续期/对账/完成/恢复/取消
│   │   ├── storage/     # StorageService 抽象与 LocalDiskStorage；storage/oss/ OSS/STS/签名客户端
│   │   ├── tasks/       # 清理与恢复定时任务（本地清理 + OSS 删除待办/Abort/孤儿分片/MERGING 恢复）
│   │   └── test-utils/  # 测试辅助与 OSS/STS Fake 客户端
│   └── test/            # Jest global-setup（测试库迁移）
├── web/                 # Vue 3 + Vite 前端
│   └── src/
│       ├── api/         # Axios 实例与接口模块（认证/管理员/文件/上传/存储设置等）
│       ├── assets/      # 全局样式
│       ├── components/  # 上传面板/拖拽区/上传目标/修改密码/各类型预览组件等
│       ├── layouts/     # MainLayout
│       ├── router/      # 路由表与权限守卫
│       ├── stores/      # user/config/setup/upload/storage Pinia stores
│       ├── types/       # 共享 TypeScript 类型
│       ├── utils/       # 日期/文件/下载/哈希客户端/OSS 分片直传/凭证续期/预览资源等工具
│       ├── views/       # 初始化/登录/文件列表/预览/管理员管理/系统设置/404
│       └── workers/     # 文件哈希/CRC64/分片 MD5 Web Worker
└── data/                # 本地模式运行时数据（files/chunks/tmp，git 忽略）
```

## 常见问题

- **端口冲突**：修改 `.env` 的 `PORT`（后端）；前端开发端口修改 `web/.env` 的 `VITE_WEB_PORT`（Vite 开启 `strictPort`，端口被占用会直接报错），并将 `VITE_API_TARGET` 指向新的后端地址。生产模式下前后端同源，只需访问后端端口。修改前端端口后如使用 OSS 直传，须同时把新的页面 Origin 加入 Bucket CORS。
- **MySQL 连接失败**：确认本机 MySQL 8.0 已启动（`mysqladmin ping` / `bash scripts/check-mysql.sh`），确认 `.env` 的 `DATABASE_URL` 用户名/密码/端口/库名正确；启动失败会输出中文提示且不会打印密码。
- **提示数据库未迁移/缺少表**：执行 `npm run db:migrate` 后重启服务（`prisma migrate deploy` 幂等）；迁移会新增 OSS 双存储字段/表，已有本地文件默认 `storageType=LOCAL`，无需手工迁移数据。
- **数据目录不可写**：检查 `DATA_DIR`（默认 `./data`）路径是否存在/权限是否可写；服务启动自检失败会明确提示。
- **测试失败提示缺少测试库**：重新执行 `mysql -uroot -p < scripts/init-mysql.sql` 创建 `arkiv_test` 与授权。OSS 相关自动化测试不需要真实密钥或网络，使用内置 Fake/Stub 客户端。
- **前端开发访问 `/api` 404/代理失败**：确认后端已启动在 `VITE_API_TARGET` 指向的地址；或直接使用 `npm run dev` 让根脚本同时启动双端。
- **浏览器下载/预览遇到 401**：确认已在当前浏览器完成登录；登录态默认保持 7 天（`AUTH_SESSION_TTL_DAYS`）。HTTPS 部署时请将 `COOKIE_SECURE=true`。
- **大文件上传限制/分片大小调整**：修改 `.env` 中 `MAX_FILE_SIZE`/`CHUNK_SIZE` 等后重启前后端；前端通过 `/api/config/public` 获取运行时配置。OSS 模式需同时满足 OSS 分片限制（1–10000 片、单分片 100KB–5GB、非末尾分片不小于 100KB），超限时创建会话返回 `OSS_PART_LIMIT_EXCEEDED`（不会自动调整分片大小）；默认 5MB/10GB 配置不受影响。
- **OSS 模式提示配置不可用 / 健康检查 503**：查看启动日志或「系统设置 → 存储设置」中的缺失变量名与格式问题（不显示密钥值）；补全/修正 `.env` 后重启后端，或由超级管理员暂时切回「本地磁盘」。OSS 模式下新上传初始化返回 503 `STORAGE_NOT_CONFIGURED`，不会静默降级本地；已存在文件与会话不受切换影响。
- **本地/开发环境 OSS 直传报 CORS 或预检失败**：页面实际 Origin（协议+主机+端口）必须精确出现在 Bucket CORS 来源中。当前已配置 `https://arkiv.iwujiang.cc`、`http://localhost:5173`、`http://127.0.0.1:5173`、`http://localhost:3000`、`http://127.0.0.1:3000`（2026-12-24 已补充 3000 源并实测生产/5173/3000 预检均 200；未配置的来源如 5174 返回 403）。若使用其他端口/主机，请按 `docs/OSS-PREPARATION.md` 6.3 将实际 Origin 加入现有规则，等待最长约 15 分钟生效并复验预检（不要用 `*`），清缓存/无痕窗口重试。确认前端访问的是自定义域名 `https://oss.iwujiang.cc`，而非 `*.aliyuncs.com` 默认域名。
- **真实 OSS 预览/下载返回 403 `AccessDenied`**：先确认文件确实存在且当前已登录；若 `/signed-url` 返回 200 但 OSS 返回 403，检查 RAM 角色 `arkiv-oss-upload-role` 的 `oss:GetObject` 是否被误删（上传 Session Policy 只授予 `oss:PutObject`，签名 URL Session Policy 只授予 `oss:GetObject`，实际访问仍受角色自身权限约束）。**2026-12-24 角色策略 `arkiv-oss-upload-policy` 已补齐 `oss:PutObject`/`oss:GetObject`/`oss:AbortMultipartUpload`/`oss:ListParts`（Resource `acs:oss:*:*:arkiv-files-prod-7k2m/*`），真实预览/下载已复验通过**；如后续调整策略导致 403，请在 Action 中保留 `"oss:GetObject"`（本地/生产共用 Bucket 时资源保持 `acs:oss:*:*:arkiv-files-prod-7k2m/*`，不要收紧到仅 `arkiv/*` 而影响本地 `dev/`；如拆分独立角色/Bucket 再收紧；不要修改/绑定 `arkiv-oss-app-policy`），保存后重新获取签名 URL 验证预览/下载。具体 JSON/验收记录见 `docs/OSS-PREPARATION.md` 8.3。签名 URL 过期也会返回 403（`Request has expired`），此时刷新/重新点击即可获取新链接。
- **签名 URL 是否泄露永久 AccessKey？** 不会。永久 AccessKey 只保存在服务端 `.env`，仅用于服务端调用 STS `AssumeRole` 与服务端 OSS 元数据操作；返回给浏览器的临时凭证和签名 URL 均使用 STS 临时凭证（签名 URL 带 `OSSAccessKeyId`、`Expires`、`Signature` 与 `security-token`），有效期受 `OSS_SIGNED_URL_TTL_SECONDS` 与临时凭证到期时间共同限制，响应 `Cache-Control: no-store` 且不写入日志。长上传遇到临时凭证过期时前端自动续期（不延长上传会话有效期）。
- **为什么预览/下载走 `cdn.iwujiang.cc`，上传仍走 `oss.iwujiang.cc`？** 应用用两个配置分离职责：`OSS_CUSTOM_DOMAIN`（`https://oss.iwujiang.cc`）供浏览器 STS 分片直传与未配置 CDN 时回退，`OSS_CDN_DOMAIN`（`https://cdn.iwujiang.cc`）只用于预览/下载签名 URL 与 `/content`、`/download` 的 302 跳转。CDN 必须 0 秒不缓存、完整透传 query、Range 回源、禁止私有 Bucket 回源与 CDN 鉴权；上传 `/api/uploads/init` 与 `/credentials` 的 `customDomain` 始终为 `OSS_CUSTOM_DOMAIN`。未配置或留空 `OSS_CDN_DOMAIN` 时自动回退直连 OSS；配置变更需重启后端生效。详见 [docs/CDN-ACCELERATION.md](./docs/CDN-ACCELERATION.md) 与 [需求文档.md](./需求文档.md) v0.7。
- **配置 `OSS_CDN_DOMAIN` 后预览/下载仍返回 `oss.iwujiang.cc` 或设置页显示异常？** 检查后端 `.env` 是否已配置 `OSS_CDN_DOMAIN=https://cdn.iwujiang.cc` 并已重启；确认无 `OSS_CDN_DOMAIN` 格式 issue（必须是 HTTPS 且不带结尾 `/`）；查看「系统设置 → 存储设置」的「预览 / 下载签名域名」标签应为「CDN 加速」。如需回滚，删除/清空 `OSS_CDN_DOMAIN` 并重启即可恢复直连，无需改数据。
- **经 CDN 访问签名 URL 返回 403/旧内容/文件名丢失？** 依次核对 CDN 控制台：缓存过期时间 `/*` 为 0 秒、忽略参数=否且保留回源参数=是、未开启重写回源参数/路径、Range 回源开启、私有 Bucket 回源未授权关闭、CDN URL 鉴权关闭、压缩/页面优化关闭；用同一签名 URL 直连 `oss.iwujiang.cc` 对照签名本身是否有效。详见 `docs/CDN-ACCELERATION.md` 第 6 章。
- **真实 OSS 的 `response-content-type` 与下载行为**：真实 OSS 对 GET 拒绝 `response-content-type` 覆盖参数（返回 400 `InvalidRequest`），因此应用的签名 URL 不携带该参数，对象 `Content-Type` 由上传时服务端按扩展名设置的 MIME 决定；下载通过 `response-content-disposition=attachment` + RFC 5987 原始中文文件名强制附件（不可内联预览的类型同样强制 attachment），SVG 预览始终走服务端代理并附加 `CSP sandbox`/`nosniff`，不暴露无沙箱直链。签名 URL 过期后重新点击下载即可获取新地址。该限制与需求 4.7 文字描述存在偏差，待用户确认是否接受（当前实现按此运行，2026-12-24 真实 OSS 预览/下载已复验通过）。
- **切换存储模式后已有文件/上传任务怎么办**：切换仅对之后新建的上传会话生效；已有文件保持原存储类型并继续可预览/下载/删除，进行中的任务继续使用原会话与原存储类型。不提供自动迁移或重新上传；若希望同一文件改用新存储类型，请先取消其未完成上传会话再重新上传。取消/过期 OSS 会话会清理分片任务。
- **OSS 文件删除后对象还在 / 清理任务是否处理**：删除接口立即返回 204、列表与接口立即不可访问；OSS 对象通过持久化删除待办异步 `DeleteObject`，临时失败由随后的定时清理任务按退避重试，成功后移除待办；重启服务后待办继续处理。过期/取消的 OSS 会话由清理任务重试 `AbortMultipartUpload`，并可按配置前缀清理超阈值的孤儿分片任务；生命周期「7 天清理未完成碎片」作为兜底。
- **OSS 连接测试失败**：测试连接会依次校验配置、调用 900 秒短期 STS `AssumeRole`（仅验证角色可扮演与上传 Session Policy 合法），再使用服务端 RAM 用户 `arkiv-oss-app` 凭据在配置前缀 `__arkiv_connection_test__/<uuid>` 下写入/读取/删除探针对象（探针不读取/验证角色的 `oss:GetObject`，也不验证浏览器直传）。请根据返回的中文错误、缺失变量名、错误码或 OSS 错误码/RequestId 排查：`.env` 是否完整且已重启、RAM 用户是否有 `sts:AssumeRole` 以及 `oss:PutObject`/`oss:GetObject`/`oss:DeleteObject` 权限、角色信任策略是否允许该 RAM 用户扮演、角色 ARN 与 Session Policy 是否合法、Endpoint 与网络是否可达。测试失败不会修改当前存储模式；角色权限（尤其是签名 URL 预览/下载所需的 `oss:GetObject`）需在切换 OSS 后通过真实上传/预览/下载验证（2026-12-24 已在本地 `dev/` 环境复验通过）。
- **`OSS_UPLOAD_PREFIX` 报错**：检查是否包含 `..`、控制字符或 `* ? \ #`；生产环境 `NODE_ENV=production` 时必须使用 `arkiv/`，本地开发使用 `dev/`（未配置时按 `NODE_ENV` 取默认值）。

## 文档索引

- [需求文档.md](./需求文档.md)：当前最新需求（v0.7 已确认版，OSS CDN 加速扩展）：`OSS_CDN_DOMAIN` 配置与签名域名拆分、上传域名不变、未配置回退、设置页展示、CDN 侧不缓存/安全约束与验收标准。
- [TODO.md](./TODO.md)：当前阶段任务拆解、每项验收标准与交付记录。
- [docs/archive/oss-v0.6/README.md](./docs/archive/oss-v0.6/README.md)：v0.6 归档说明（需求 v0.6、阶段 0–10 TODO、0.1–10.2 交接文档）。
- [docs/archive/mvp-v0.4/README.md](./docs/archive/mvp-v0.4/README.md)：MVP 阶段归档说明（原 v0.4 需求、阶段 0–7 TODO 与开发交接 HANDOFF）。
- [AGENTS.md](./AGENTS.md)：项目约束、协作规范与工作流程。
- [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md)：生产部署与运维文档（当前服务器环境盘点、缺口、部署步骤、Nginx/HTTPS、首次初始化、备份恢复、升级回滚、日常维护与排障）。
- [docs/OSS-PREPARATION.md](./docs/OSS-PREPARATION.md)：阿里云 OSS 前期准备与录屏操作手册（OSS 开通、Bucket、自定义域名与 HTTPS、免费证书 90 天续期、CORS 与本地 localhost 直传、生命周期、RAM/STS 最小权限与 AccessKey 轮换、公开链接/防盗链、验收、录屏分镜与排错）。
- [docs/CDN-ACCELERATION.md](./docs/CDN-ACCELERATION.md)：阿里云 CDN 加速配置手册（`cdn.iwujiang.cc` 域名/证书/回源/Range/不缓存/CORS、安全红线、应用 `OSS_CDN_DOMAIN` 配套改动、验证与排错）。

## Git 仓库说明

- **仓库名称**：arkiv；**默认分支**：`main`；**远端地址**：`git@github.com:xzzcy0517/arkiv.git`
- **提交规范**：简短约定式前缀（`feat:` / `fix:` / `docs:` / `test:` / `chore:`）。
- **不应提交的内容**：`.env`、`data/`（上传文件与分片）、`node_modules/`、构建产物（`dist/`）、日志与测试临时数据（已在 `.gitignore` 中忽略）。
- **需求边界**：当前范围以 `需求文档.md` v0.7 第 1.3、10 章为准（CDN 仅用于 OSS 预览/下载读取，不做经 CDN 上传、CDN 缓存/鉴权/私有 Bucket 回源、多 CDN、已有文件迁移、分享链接、秒传/去重、操作日志等；v0.6 阶段范围见归档）；本地 ↔ OSS 切换不会自动迁移或重新上传已有文件。MVP 已排除项见归档文档；部署/域名/HTTPS/备份/OSS 控制台准备分别见 [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md) 与 [docs/OSS-PREPARATION.md](./docs/OSS-PREPARATION.md)。
