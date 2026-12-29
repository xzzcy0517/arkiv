# AGENTS.md — arkiv 仓库 Agent 协作说明

本文件面向所有读取本仓库的 AI Agent，用于快速理解项目目标、当前阶段、技术约束与协作规范。开始任何工作前请先阅读本文件、`需求文档.md`（当前 v0.7 已确认版）与 `TODO.md`（当前阶段任务、验收标准与交付记录）；具体任务的实现与验收交接见 `docs/handoffs/`，v0.6 与 MVP 历史文档分别归档至 `docs/archive/oss-v0.6/`、`docs/archive/mvp-v0.4/`。

## 1. 项目概况

- **项目名称**：arkiv
- **项目定位**：内部使用的文档资源管理系统（简体中文、PC 端浏览器）。
- **核心角色**：超级管理员（初始化创建，不可删除/停用）、子管理员（超管创建，管理文件）、未登录访客（仅可访问登录页与初始化页）。
- **核心闭环**：首次初始化 → 登录 → 系统存储设置（本地 / OSS 切换与测试连接）→ 上传（本地分片 / OSS STS 直传，均支持断点续传）→ 列表检索（含存储类型筛选）→ 在线预览 → 下载 → 删除与存储清理；以及超级管理员对子管理员的账号管理。
- **文档版本**：需求以 `需求文档.md`（**v0.7 已确认版：OSS CDN 加速扩展**）为准；当前阶段 TODO 为根目录 `TODO.md`；v0.6「本地 / OSS 双存储扩展」与 MVP v0.4 已分别归档至 `docs/archive/oss-v0.6/`、`docs/archive/mvp-v0.4/`。

## 2. 当前仓库状态（重要）

- 当前处于 **「OSS CDN 加速扩展」（需求文档 v0.7）验收收尾阶段（截至 2026-12-30）**：
  - **v0.6「本地 / OSS 双存储扩展」已完成交付并归档**：需求 v0.6、TODO（阶段 0–10）与 0.1–10.2 共 75 个交接文档已移至 `docs/archive/oss-v0.6/`；其中 Safari/Firefox 复验、短 TTL 长上传自动续期手工复现、生命周期/证书/预算提醒、`response-content-type` 偏差确认等未关闭项保留在归档与本 TODO 附录，**不得视为已完成**。
  - **本阶段已完成（2026-12-30）**：需求文档 v0.7 与归档；`OSS_CDN_DOMAIN` 可选配置解析/校验与 `AppConfigService.ossCdnDomain`/`ossSignedUrlDomain`；`OssSignedUrlService`、`OssFileSignedUrlService`、`OssModule` 使用生效签名域名（`OSS_CDN_DOMAIN ?? OSS_CUSTOM_DOMAIN`）；`/api/files/:id/signed-url`、`/content`、`/download` 302 Location 使用签名域名；上传 `init`/`credentials` 的 `customDomain` 保持 `OSS_CUSTOM_DOMAIN`；OSS 快照新增 `cdnDomain`/`signedUrlDomain` 与设置页展示；`.env.example` 增加 `OSS_CDN_DOMAIN`；受影响前后端测试通过；AGENTS/README/DEPLOYMENT/OSS-PREPARATION/GO-LIVE-CHECKLIST/CDN 手册已同步。
  - **已完成回归与真实签名 URL 层验证（2026-12-30）**：全量 `typecheck`/`lint`/`format:check`/`test`/`build` 通过（后端 98 套件 907 用例、前端 31 文件 340 用例）；使用本地 `.env` + 现有 `dev/` 对象（只读）与临时 `dev/__cdn_verify__/` 对象（已删除）实测 CDN 签名 URL：预览 200、字节与直连一致、Range 206、中文文件名 attachment、篡改/未签名 403、删除后 404、`X-Cache: MISS`/`x-swift-cachetime: 0`、CORS 正常（见 `docs/CDN-ACCELERATION.md` 3.9）；临时测试对象已清理。
  - **仍待完成**：浏览器端整链路（配置 `OSS_CDN_DOMAIN` 后预览/下载/设置页/上传/SVG 复验）、缓存规则状态变为配置成功等控制台最终核对、双证书/费用提醒、回退重启演练（TODO 3.2）；生产 `/opt/arkiv/.env` 增加 `OSS_CDN_DOMAIN` 与部署上线（TODO 3.3，由用户授权执行，本阶段未修改服务器/控制台）。
  - **自动化测试**：后端 Jest 使用独立 MySQL 测试库 `arkiv_test`，前端 Vitest；OSS/STS/CDN 相关测试全部使用 `server/src/test-utils/` 中的 Fake/Stub 客户端，不依赖真实 AccessKey、Bucket、CDN 与网络；不要将真实 CDN/OSS 请求写入自动化测试。
- **CDN 外部状态与待确认项（未验证项不要当成已完成）**：
  - **已确认/已验证（2026-12-29 外部只读）**：用户已开通 CDN，加速域名 `cdn.iwujiang.cc`；CNAME → CDN 节点；HTTPS 证书 `cert-3jzxf`（匹配 `cdn.iwujiang.cc`，到期 2027-03-29 07:59:59）、TLSv1.2/1.3、HTTP→HTTPS 301；`oss.iwujiang.cc` CNAME/证书（2027-03-22）未改动；未签名访问 403、`X-Cache: MISS`、`x-swift-cachetime: 0`；CORS 生产/本地 3000/5173 预检通过（5174 返回 403）；Range 回源开启/512KB；缓存规则 `/*` 0 秒；忽略参数=否且保留回源参数=是；私有 Bucket 回源关闭/未授权；CDN 鉴权/压缩/页面优化关闭（详见 `docs/CDN-ACCELERATION.md` 3.8）。**不要修改 `oss.iwujiang.cc` 的 CNAME/证书托管、Bucket CORS、Bucket 私有/阻止公共访问，也不要越过 CDN 回源/缓存红线。**
  - **仍待用户确认/验收**：浏览器端真实 CDN 整链路（真实签名 URL 层已于 2026-12-30 验证；浏览器预览/下载/上传/设置页与回退重启演练待办）；缓存规则状态从「配置中」变为配置成功；`cdn.iwujiang.cc` 与 `oss.iwujiang.cc` 证书续期提醒、费用预算提醒、曾暴露 AccessKey 轮换与 CSV 清理；真实短 TTL 长上传自动续期手工复现、Safari/Firefox 复验；`response-content-type` 偏差最终确认；服务器 `/opt/arkiv` 当前部署/数据库/线上状态（本次未核查、未修改，生产 `.env` 尚未加 `OSS_CDN_DOMAIN`）。
  - 真实 OSS 对 GET 拒绝 `response-content-type` 覆盖（400 `InvalidRequest`，`x-oss-ec 0017-00000902`）：当前签名 URL 不携带该参数，依赖上传时设置的 MIME + `response-content-disposition`（preview inline / download attachment）；SVG 预览走服务端代理并带 `CSP sandbox`/`nosniff`。
- 仓库现阶段包含：
  - `需求文档.md`：**当前最新需求唯一事实来源**（v0.7，OSS CDN 加速扩展已确认版）。
  - `TODO.md`：当前阶段任务拆解、验收标准与交付记录（阶段 0–3 + 附录继承未关闭项）。
  - `docs/handoffs/`：当前 v0.7 任务的实现/验收交接文档。
  - `docs/CDN-ACCELERATION.md`：CDN 控制台配置与验证手册（v2.3，应用侧改动已同步）。
  - `docs/DEPLOYMENT.md`：**生产部署与运维文档**（含 CDN/`OSS_CDN_DOMAIN` 配置、双证书提醒与上线清单）。
  - `docs/OSS-PREPARATION.md`：OSS 控制台前期准备与录屏操作手册（含 CDN 启用后的状态说明）。
  - `docs/GO-LIVE-CHECKLIST.md`：上线前核对、上线后验证、回滚与持续提醒清单（含 CDN 项）。
  - `README.md`：项目功能、本地开发、OSS/CDN 配置、常用命令、环境变量、数据模型/目录、测试说明、常见问题与文档索引。
  - `docs/archive/oss-v0.6/`：v0.6 归档（需求 v0.6、TODO 阶段 0–10、handoffs 0.1–10.2、README）。
  - `docs/archive/mvp-v0.4/`：MVP 归档（需求 v0.4、TODO 阶段 0–7、HANDOFF、README）。
  - 根配置：`package.json`、`.gitignore`、`.env.example`（含全部 OSS 变量与 `OSS_CDN_DOMAIN` 占位，不含真实密钥）。
  - `scripts/`（`init-mysql.sql`、`check-mysql.sh`）、`server/`、`web/`、`data/`（运行时生成，git 忽略，不提交）。
- **除非用户明确要求，否则不要执行实际部署、安装软件、修改服务器/数据库或阿里云控制台配置，也不要提前实现未请求的功能或引入依赖。**
- 部署/运维以 `docs/DEPLOYMENT.md` 为准；OSS 控制台操作以 `docs/OSS-PREPARATION.md` 为准；CDN 控制台操作以 `docs/CDN-ACCELERATION.md` 为准；当前任务状态以 `TODO.md` 与 `docs/handoffs/` 为准。

## 3. 技术栈与硬性约束

以下约束来自需求文档与用户明确要求，不得擅自更改：

- **运行时**：Node.js ≥ 20 LTS，全栈 TypeScript（strict）。
- **后端**：NestJS（Express 适配器）；ORM 统一使用 **Prisma**（`prisma migrate deploy` 管理迁移），不混用其他 ORM。
- **数据库**：**MySQL 8.0**（InnoDB、utf8mb4），所有业务数据、登录会话、上传会话、分片记录、系统设置、删除待办均存 MySQL；**不使用 SQLite**。
- **本地环境**：**直接使用本机安装并启动的 MySQL 8.0，不使用 Docker / Docker Compose**。
- **前端**：Vue 3 + TypeScript + Vite + Element Plus + Pinia + Vue Router + Axios；PDF 预览使用 pdf.js；视频/音频使用浏览器原生播放器。
- **文件存储（双存储）**：本地磁盘（`server/src/storage/local-disk.storage.ts`，`DATA_DIR` 下 `files/`、`chunks/`、`tmp/`，不得放入静态资源目录直接暴露）与阿里云 OSS（`server/src/storage/oss/`：OSS REST 客户端、STS AssumeRole、签名 URL、对象键/协议工具）同时可用。上传目标由 MySQL `system_settings.storage.mode` 控制（默认 `LOCAL`），仅超级管理员可在「系统设置 → 存储设置」切换；MySQL 是元数据与上传会话的唯一事实来源；切换只影响之后新建的上传会话，已有文件/会话的 `storageType` 固定不变，不自动迁移、不静默降级。
- **OSS 直传与访问**：浏览器使用服务端签发的 STS 临时凭证，将分片直传自定义域名 `https://oss.iwujiang.cc`（不经过 ECS/Nginx）；服务端负责会话、STS 凭证、`InitiateMultipartUpload`/`ListParts` 对账/`CompleteMultipartUpload`/`AbortMultipartUpload`、HeadObject/CRC64 校验、签名 URL、SVG 服务端代理、删除待办与清理。生产 `OSS_UPLOAD_PREFIX=arkiv/`，本地开发 `dev/`；生产服务端使用内网 Endpoint（`OSS_USE_INTERNAL_ENDPOINT=true` + `OSS_INTERNAL_ENDPOINT`）；浏览器分片直传始终使用 `OSS_CUSTOM_DOMAIN`（`https://oss.iwujiang.cc`），预览/下载签名 URL 与 302 跳转使用 `OSS_CDN_DOMAIN ?? OSS_CUSTOM_DOMAIN`（CDN 加速域名 `https://cdn.iwujiang.cc`，未配置/留空回退）。
- **OSS 角色与密钥**：RAM 用户 `arkiv-oss-app` 负责服务端 OSS 操作与 `sts:AssumeRole`（`OSS_ACCESS_KEY_ID`/`OSS_ACCESS_KEY_SECRET` 只保存在服务端 `.env`，不得下发前端、写入日志/响应/数据库、打印或提交仓库）；`OSS_ROLE_ARN` 为角色 `arkiv-oss-upload-role` 的 ARN。RAM 角色 `arkiv-oss-upload-role` 需 `oss:PutObject`、`oss:GetObject`、`oss:AbortMultipartUpload`、`oss:ListParts`（2026-12-24 角色策略 `arkiv-oss-upload-policy` 已补充最小权限 `oss:GetObject` 并完成真实预览/下载复验；本地 `dev/` 与生产 `arkiv/` 共用 Bucket/角色时资源保持 `acs:oss:*:*:arkiv-files-prod-7k2m/*`，如拆分独立角色/Bucket 再收紧）。上传 Session Policy 仅允许会话 `objectKey` 的 `oss:PutObject`；签名 URL Session Policy 仅允许单对象 `oss:GetObject`。不授予 `ListObjects`/`ListBuckets`/删除 Bucket/修改 Bucket 配置权限；Bucket 私有、阻止公共访问、版本控制关闭、不配置公共读；CDN 仅用于 OSS 预览/下载读取（0 秒不缓存、完整保留 query、Range 回源开启、私有 Bucket 回源关闭、CDN URL 鉴权关闭、压缩/页面优化关闭），不得修改 `oss.iwujiang.cc` 的 CNAME/证书托管/Bucket CORS。相关配置变量见 `.env.example`：`OSS_REGION`、`OSS_BUCKET`、`OSS_ENDPOINT`、`OSS_INTERNAL_ENDPOINT`、`OSS_USE_INTERNAL_ENDPOINT`、`OSS_CUSTOM_DOMAIN`、`OSS_CDN_DOMAIN`（可选 HTTPS origin，不带结尾 `/`）、`OSS_ROLE_ARN`、`OSS_UPLOAD_PREFIX`、`OSS_STS_DURATION_SECONDS`（900–3600，默认 3600）、`OSS_SIGNED_URL_TTL_SECONDS`（60–86400，默认 3600）。
- **任务调度**：单体应用 + 应用内定时任务（`@nestjs/schedule`），不强制依赖 Redis / 消息队列。
- **密码哈希**：argon2id（`@node-rs/argon2`）。
- **哈希计算**：大文件指纹/SHA-256 与整文件 CRC64-ECMA 在浏览器 Web Worker 中计算（`hash-wasm`），不得阻塞页面交互。

### 关键技术约定

- 认证：不透明随机令牌写入 httpOnly Cookie，数据库 `auth_sessions` 只存令牌 SHA-256 哈希；默认 7 天免登录，服务端可立即失效。
- 上传：**所有文件统一走分片上传流程**（小文件视为单分片/0 字节特殊处理）；默认单文件上限 10GB、分片 5MB、同时上传文件数 3、分片并发 3、单分片重试 3 次（均可配置）。
  - 本地：分片二进制上传到服务端流式写盘，合并流式（不整文件读入内存）。
  - OSS：`POST /api/uploads/init` 固化 `storageType=OSS`，服务端 `InitiateMultipartUpload`（服务端按扩展名设置 MIME、不设 attachment）并签发仅限当前 `objectKey` 的 `oss:PutObject` STS 凭证；浏览器 `UploadPart` 带 `Content-MD5` 直传后调用 `PUT /api/uploads/:sessionId/parts/:index` 上报 `{ size, checksum, etag }`（幂等）；`POST /api/uploads/:sessionId/credentials` 续期同一对象键凭证（不延长会话）；0 字节会话不创建 `uploadId`，完成阶段由服务端 `PutObject` 空对象并校验。分片参数须满足 OSS 限制（1–10000 片、单 Part 100KB–5GB、非末尾分片 ≥100KB），超限返回 `OSS_PART_LIMIT_EXCEEDED`。
- 上传接口必须幂等：`upload_chunks` 唯一约束 `(session_id, chunk_index)`；分片带 MD5/ETag 校验（OSS ETag 规范化去引号转小写）；失败不得误删或覆盖已有分片记录。
- 断点续传：上传会话与分片状态持久化在 MySQL + 磁盘/OSS；`init` 按「用户 + 指纹 + ACTIVE + 未过期」优先匹配已有会话（不限定存储类型），续传保持原 `storageType`；OSS 续传通过 `ListParts` 分页对账返回真实 `uploadedChunks`/`missingChunks`；`NoSuchUpload` 在 `init` 中自动标记旧会话并创建新对象键/新 `uploadId` 会话（`getSession`/`complete` 返回明确错误）；网络异常保守返回可重试 `OSS_UPLOAD_FAILED`，不得误判全部分片缺失；本地文件变化（指纹变化）不得误续传。
- 完成与一致性（OSS）：`complete` 先 `ACTIVE → MERGING` 条件更新 + 进程内互斥；`ListParts` 核对数量/编号/大小/ETag/MD5/总大小（缺片 `UPLOAD_INCOMPLETE`、坏片 `CHUNK_CORRUPTED` + `details.missingChunks` 均 0 起始）；服务端按 `ListParts` 的 PartNumber 升序调用 `CompleteMultipartUpload`（不信任客户端 ETag）；超时/不确定结果先 `HeadObject` 判断对象是否存在；最终 `HeadObject` 校验大小/Content-Type，并用 `BigInt` 无符号比较 OSS `x-oss-hash-crc64ecma` 与会话 `file_crc64`（不一致 `FILE_HASH_MISMATCH`）；保留客户端 SHA-256，不做服务端 `GetObject` 回读整文件；失败不写 `files` 并尽力删除异常对象；`files` 创建与 `upload_sessions.COMPLETED`/`completed_file_id` 在同一事务提交，沿用同名自动重命名与 P2002 有限重试；启动自检与清理任务对超过 `MERGE_STALE_MINUTES` 的卡住 `MERGING` 会话按四分支幂等恢复。
- 文件列表：游标（keyset）分页避免大偏移量 `OFFSET`；按 `uploaded_at DESC, id DESC`；支持文件名模糊搜索、类型筛选与 `storageType=LOCAL|OSS` 筛选组合；`FileItem` 仅新增 `storageType`，不暴露对象键/Bucket/磁盘路径；列表不产生 OSS 调用。
- 文件访问：预览、下载、删除全部服务端鉴权（未登录 401、不存在 404）。本地保持流式 Range/HEAD、中文文件名 RFC 5987、CSP/nosniff。OSS：
  - 新增 `GET /api/files/:id/signed-url?purpose=preview|download`，服务端以 STS 临时凭证 + 仅单对象 `oss:GetObject` Session Policy 签名，Host 必须为 HTTPS 生效签名域名（`OSS_CDN_DOMAIN ?? OSS_CUSTOM_DOMAIN`；`OSS_CDN_DOMAIN` 不加入必填变量，留空回退，非法则记录 issue 并使 OSS 配置不就绪且不静默降级），返回 `{ url, expiresAt, storageType }`，`no-store` 且不写日志；有效期受 `OSS_SIGNED_URL_TTL_SECONDS` 与临时凭证到期时间共同限制。
  - `/api/files/:id/content` 对 OSS 非 SVG 返回 `302` 到生效签名域名签名 URL；SVG 由服务端流式代理并附加 `CSP sandbox`/`X-Content-Type-Options: nosniff`、支持 Range（不暴露无沙箱直链、不经过 CDN）；`/api/files/:id/download` 对 OSS 返回 `302` 到带 `response-content-disposition=attachment`（RFC 5987 中文原名）的签名 URL。
  - 上传 `/api/uploads/init` 与 `/api/uploads/:sessionId/credentials` 返回的 `customDomain` 始终为 `OSS_CUSTOM_DOMAIN`，绝不改为 CDN 域名；文件签名服务必须校验签名器返回的 origin 与当前生效签名域名一致，不一致返回脱敏 `OSS_SIGN_FAILED`。
  - 真实 OSS 不支持 GET `response-content-type` 覆盖（400 `InvalidRequest`）：签名 URL 不携带该参数，对象 MIME 由上传时服务端设置；不可内联类型强制 `attachment`。
- 删除与清理：删除 OSS 文件时数据库事务删除 `files` 并写 `storage_deletion_tasks`（`storage_type=OSS`、`storage_key=objectKey`），事务后立即尝试 `DeleteObject`（幂等），失败由清理任务重试直至成功；删除接口不因 OSS 故障回滚/阻塞（返回 204，访问立即失效）。取消/过期 OSS 会话 `AbortMultipartUpload` 失败保留信息后续重试；孤儿分片通过 `ListMultipartUploads` 按前缀扫描清理（不调用 `ListObjects`/`ListBuckets`，不触碰前缀外对象）；本地清理逻辑保持不变且不扫描 OSS。
- 系统存储设置与健康检查：仅 `SUPER_ADMIN` 可访问 `GET/PUT /api/settings/storage`、`POST /api/settings/storage/test`；`GET /api/storage/target` 任意已登录管理员只读返回 `{ mode }`；子管理员越权 403，未登录 401；响应 `no-store`，不返回任何密钥；OSS 非敏感快照含 `customDomain`、`cdnDomain`、`signedUrlDomain`，设置页展示上传域名与生效签名域名（CDN 加速 / OSS 直连）。切 OSS 前校验配置 + STS AssumeRole + 探针读写删（`<prefix>__arkiv_connection_test__/<uuid>`，`finally` 尽力删除），失败不改原设置；切 LOCAL 始终允许。`GET /api/health` 公开返回 `checks.database`/`checks.storage` 与顶层 `storage: { mode, ready }`（OSS 配置不完整/非法时 503，但应用仍启动、可登录切回 LOCAL），**不调用远端 CDN/OSS/STS**。启动自检对 OSS 配置问题只输出变量名/规则并继续启动。
- 界面语言：简体中文；时间统一按 UTC 存储、接口输出 ISO 8601、前端本地化展示。

## 4. 需求边界（本期明确不做）

不要实现以下内容，除非需求文档更新或用户明确要求：

- 实际部署、安装软件、修改服务器配置、执行 DNS/Nginx/systemd/生产数据库或阿里云控制台操作（部署方案见 `docs/DEPLOYMENT.md`，OSS 控制台操作见 `docs/OSS-PREPARATION.md`，实际执行须用户明确授权）
- 已有文件的存储后端迁移（本地 ↔ OSS）、跨后端复制、迁移工具
- 按文件/按用户选择存储后端的细粒度策略（当前仅系统级全局设置）
- 多 Bucket、多地域、多云厂商、跨账号、OSS 传输加速；多 CDN / 多加速域名 / CDN 边缘缓存（正数 TTL）/ CDN URL 鉴权 / 私有 Bucket 回源 / 经 CDN 上传 / CDN 刷新预热 API / 应用内修改 CDN 控制台配置
- 公开读 Bucket、免登录分享链接、永久公开 URL、图片处理/缩略图/转码/压缩
- 访客/普通用户、自助注册
- 回收站与文件恢复
- 文件夹/多级目录、分类、标签、重命名、移动、覆盖更新、版本历史
- Word / Excel / PPT 在线预览或编辑
- 批量打包下载、秒传/文件去重、上传/下载速度统计大屏、计费/容量配额
- 应用内修改 Bucket/CORS/证书/生命周期/RAM 策略（仍人工在阿里云控制台维护）
- 操作日志/审计日志、登录失败锁定、验证码、找回密码、第三方登录
- 移动端适配、多租户、Docker / Docker Compose / SQLite

## 5. 工程质量要求

- 代码按**生产可用**标准实现，不接受玩具级实现：
  - 流式读写与背压控制（上传写盘、分片合并、下载/预览/Range、OSS SVG 流式代理）；禁止整文件读入内存。
  - MySQL 事务、索引、连接池、参数化查询/ORM，禁止拼 SQL；文件记录与会话完成同事务；删除记录与待删除任务同事务。
  - 统一错误码与异常处理、DTO 入参校验、结构化日志（不打印密码/凭证/签名 URL），错误信息中文可定位。
  - OSS/STS 调用配置合理超时与有限重试；单个慢/失败请求不阻塞登录/列表等接口；清理/恢复按批量/分页、单飞、步骤失败隔离并输出脱敏统计。
  - 健康检查、优雅退出、启动自检（DB 连通性、必要表、数据目录可写、当前存储模式配置状态）；健康检查不调用远端 CDN/OSS/STS；OSS 配置不可用时仍可启动并允许切回 LOCAL。
  - 上传会话归属校验、文件访问鉴权、STS Session Policy 最小权限、对象键完全服务端生成、路径穿越/CRLF/响应头注入/XSS 防护、SVG 代理安全头。
- 安全默认值：不提交 `.env`、`data/`、上传文件、日志与构建产物；不把明文密码、Cookie、令牌、永久 AccessKey/Secret、SecurityToken、签名 URL 写入日志、响应、数据库或文档；`docs/` 仅保留占位符与脱敏信息。CDN 仅用于预览/下载读取且必须 0 秒不缓存、完整透传 query、Range 回源、关闭私有 Bucket 回源与 CDN 鉴权，不得经 CDN 上传或暴露 SVG 无沙箱直链。
- 生产 `.env` 权限统一为 `root:arkiv 640`（systemd 运行用户/组 `arkiv` 只读；root 编辑）；本地单用户开发 `.env` 可为 600；备份 `env.backup` 为 root 600。
- 文档与注释使用简体中文；代码标识符使用英文。

## 6. 工作流程与协作规范

1. **先读文档**：改动前阅读 `需求文档.md`（v0.7）相关章节、`TODO.md` 对应任务与交付记录；需要具体实现/验收细节时查阅 `docs/handoffs/`；涉及 CDN 控制台时阅读 `docs/CDN-ACCELERATION.md`；涉及 OSS 控制台时阅读 `docs/OSS-PREPARATION.md`；涉及部署/运维/生产配置时阅读 `docs/DEPLOYMENT.md`；本地开发与命令以 `README.md` 为准；v0.6 与 MVP 历史实现分别见 `docs/archive/oss-v0.6/`、`docs/archive/mvp-v0.4/`。
2. **按 TODO 推进**：
   - 当前 TODO 为根目录 `TODO.md`（v0.7 阶段 0–3，含每项独立交付测试与交付记录）；按阶段顺序一次聚焦一个功能点实现、验证并补充交付记录。
   - 每项路径：先跑该任务的「独立交付测试 / 完成标准」→ 确认通过后由负责会话/用户勾选复选框并在任务下补交付记录 → 在 `docs/handoffs/` 新增对应交接文档（包含环境、结果、外部阻塞、待复验项、修改文件）。
   - 不要为未验证项、部分完成项或外部阻塞项勾选完成；未完成/外部前置必须显式记录，不得伪造通过。TODO 勾选与需求/阶段进度由用户或主任务会话维护，普通开发会话不要擅自改写需求或跳过流程。
3. **需求变更**：如需调整需求或关键技术决策，先与用户确认；更新 `需求文档.md` 时同步修改版本号和修订记录，并同步 TODO/README/AGENTS/DEPLOYMENT 等相关文档。
4. **文档优先于猜测**：文档未明确的细节，按需求文档的原则选择生产级默认方案，并在实现/交接中记录；不要将未核实的服务器/控制台/浏览器状态写成已验证事实。
5. **Git 提交**：提交信息简短精要（如 `feat: 分片上传接口`、`fix: 修正签名 URL 参数`、`docs: 更新部署说明`）；只提交与当前任务相关的内容，不提交 `.env`、真实密钥、`data/`、构建产物、日志等忽略项；用户未要求时不要执行 commit/push。
6. **目录规划**（当前实际结构，详见 `README.md`）：
   - `server/src/`：
     - `config/`（环境变量校验、OSS 配置解析与 getter、公共配置接口）
     - `prisma/`（PrismaService/连接池 URL）
     - `common/`（错误码/异常过滤、日志脱敏、健康检查、启动自检、中间件与管道等）
     - `auth/`（初始化、登录会话、鉴权/角色守卫、改密）
     - `admins/`（子管理员账号管理）
     - `settings/`（系统存储设置、OSS 配置状态快照、STS 凭证/Session Policy、连接测试、存储目标接口）
     - `files/`（列表检索与存储类型筛选、流式 Range、OSS 签名 URL、SVG 代理、删除与删除待办）
     - `uploads/`（本地分片/合并、OSS 会话准备与对账、分片上报、凭证续期、完成校验/合并/落库/恢复、取消）
     - `storage/`（`StorageService` 抽象、`local-disk.storage.ts`、`storage/oss/` OSS/STS/签名客户端与协议/对象键工具）
     - `tasks/`（清理与恢复定时任务：本地清理 + OSS 删除待办、Abort 重试、孤儿分片、MERGING 恢复）
     - `test-utils/`（测试辅助与 OSS/STS Fake 客户端）
   - `web/src/`：`api/`、`assets/`、`components/`、`layouts/`、`router/`、`stores/`、`types/`、`utils/`、`views/`、`workers/`
   - `docs/`：`CDN-ACCELERATION.md`（CDN 控制台配置与验证手册）、`DEPLOYMENT.md`（部署运维与上线清单）、`OSS-PREPARATION.md`（OSS 控制台准备与手册）、`GO-LIVE-CHECKLIST.md`（上线核对）、`handoffs/`（当前任务交接记录）、`archive/oss-v0.6/`（v0.6 归档）、`archive/mvp-v0.4/`（MVP 归档）
   - `scripts/`：`init-mysql.sql`、`check-mysql.sh`
   - `data/`：本地模式运行时数据（`files/`、`chunks/`、`tmp/`，git 忽略）
   - 根目录：`需求文档.md`、`TODO.md`、`README.md`、`AGENTS.md`、`.env.example`、`package.json`
7. **命令/测试方式以 `README.md` 与 `package.json` 实际脚本为准，不要臆造尚不存在的脚本**：
   - 根脚本：`npm run dev`、`build`、`start`、`lint`、`format:check`、`typecheck`、`test`、`db:migrate`、`db:migrate:dev`、`db:generate`、`db:status`。
   - 后端测试：`npm run test -w server`（Jest，需本机 MySQL，使用 `arkiv_test` 测试库与临时数据目录，`global-setup` 自动 `prisma migrate deploy`）；前端测试：`npm run test -w web`（Vitest）。
   - OSS/STS 自动化测试一律使用 `server/src/test-utils/` 中的 Fake/Stub（`oss-fake.client.ts`、`sts-fake.client.ts`、`oss-fake.signed-url.ts` 等），不依赖真实密钥/网络；不要将真实 OSS 调用写入自动化测试。
   - 真实 OSS 联调仅手工进行：使用本地 `.env` 真实配置与 **`dev/` 前缀**（`NODE_ENV=development`；生产 `NODE_ENV=production` 强制 `arkiv/`），使用临时数据库/临时 `DATA_DIR`，验收后删除测试对象、abort 测试分片任务、确认 `dev/` 无残留并清理临时库/数据/脚本；**不得触碰生产 `arkiv/` 前缀下的对象**。真实 OSS 预览/下载已使用 2026-12-24 补充的最小 `oss:GetObject` 复验通过；重跑真实联调仍须保持该最小权限与 CORS（含本地 3000/5173 源），不得放宽 Session Policy。真实 CDN 链路人工验收使用 `docs/CDN-ACCELERATION.md` 第 3/5 章流程，签名 URL 仅本地使用，不写入文档或提交；不得触碰生产 `arkiv/` 前缀对象，验收后清理 `dev/` 测试对象。
8. **文档同步**：实现或运维变更后同步更新相关文档：`.env.example`、`README.md`（本地/通用）、`docs/DEPLOYMENT.md`（生产/运维）、`docs/OSS-PREPARATION.md`（仅必要的 OSS 控制台前置/状态说明）、`docs/CDN-ACCELERATION.md`（CDN 控制台操作与状态）、`docs/GO-LIVE-CHECKLIST.md`（上线核对）、`TODO.md`（任务勾选与交付记录由主任务/用户维护）、`AGENTS.md`（仓库状态/约束变化），并在 `docs/handoffs/` 留交接记录。文档中不得出现真实 AccessKey/Secret、SecurityToken、完整签名 URL、`.env` 内容或生产数据。

## 7. 常用核对清单

- 修改是否违反「本地 MySQL、不用 Docker / SQLite」或「Node.js ≥ 20 / Prisma / NestJS / Vue 3」约束？
- 是否遵循 `需求文档.md` v0.7 本期范围（CDN 仅用于预览/下载读取；不做经 CDN 上传、CDN 缓存/鉴权/私有 Bucket 回源、多 CDN、迁移、多 Bucket、公开读/分享、秒传/去重等）？
- 是否把某一步写成了非流式整文件读入内存（上传写盘、合并、下载/Range、SVG 代理）？
- 是否在服务端做了权限校验与归属校验，而不是只靠前端隐藏？设置接口是否仅超级管理员？
- 是否可能把永久 AccessKey/Secret、STS 凭证、SecurityToken、签名 URL、Cookie/密码写入前端产物、响应、日志、数据库或文档？
- 双存储语义：是否保持存储类型快照、切换只影响新会话、续传优先原会话、OSS 不可用不静默降级、无自动迁移？
- OSS 安全与最小权限：上传 Session Policy 是否仅当前对象键 `oss:PutObject`？签名 URL Session Policy 是否仅单对象 `oss:GetObject`？角色是否具备最小 `oss:GetObject`（2026-12-24 已补充并复验，调整策略后须重验）？是否未授予 `ListObjects`/`ListBuckets`/Bucket 管理权限？对象键是否完全服务端生成并拒绝路径穿越/控制字符？
- 真实 OSS / CDN 限制：是否尊重 `response-content-type` 不可覆盖（依赖上传 MIME + disposition）？SVG 是否始终走服务端代理并带 `CSP sandbox`/`nosniff`/Range，且无 CDN 直链？上传是否始终走 `OSS_CUSTOM_DOMAIN`（不经过 CDN），预览/下载签名与 302 是否使用 `OSS_CDN_DOMAIN ?? OSS_CUSTOM_DOMAIN`，均不使用 Bucket 默认域名？CDN 是否保持 0 秒不缓存、完整 query、Range 回源、私有 Bucket 回源关闭、CDN 鉴权关闭？
- 健康检查与容错：`/api/health` 是否不调用远端 OSS/STS，且 OSS 配置不可用时仍可启动并允许切回 LOCAL？`storage.mode/ready` 是否正确？连接测试是否不残留探针、不修改设置？
- 清理与一致性：删除是否 DB 立即失效 + 待办重试？Abort/孤儿分片清理是否有限批量、单飞、失败隔离、不误删前缀外对象？是否没有依赖 `ListObjects`？日志统计是否脱敏？
- 测试与密钥：自动化测试是否只用 mock/stub OSS/STS？真实 OSS 联调是否仅用本地 `.env` + `dev/` 前缀并清理测试对象？工作区是否未包含 `.env`、真实密钥、`data/`、构建产物？生产 `.env` 是否保持 `root:arkiv 640`？
- 文档是否与实现/配置一致，是否已更新对应阶段记录（`docs/handoffs/`、`TODO.md`、`README.md`、`docs/DEPLOYMENT.md`、`docs/CDN-ACCELERATION.md`、`docs/GO-LIVE-CHECKLIST.md`、`AGENTS.md`）？是否避免把未验证的外部项（真实 CDN 签名链路验收、缓存规则最终状态、Safari/Firefox、真实短 TTL 长上传自动续期手工复现、生命周期保存状态、证书/预算提醒、曾暴露 AccessKey 轮换/CSV 清理、`response-content-type` 偏差确认、服务器部署与生产 `.env` 状态）写成已完成？
