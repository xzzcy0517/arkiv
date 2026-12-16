# arkiv 开发 TODO（基于需求文档 v0.4）

> 拆解日期：2026-12-14
> 需求来源：`需求文档.md` v0.4
> 使用方式：按阶段顺序推进，每个模块内任务有前后依赖；每完成一项勾选对应复选框。每个任务末尾的「完成标准」就是该功能点的验收口径。

## 总体阶段与实施顺序

| 阶段 | 内容 | 依赖 |
| --- | --- | --- |
| 0 | 工程初始化、MySQL、数据库迁移、后端基础设施、存储抽象 | 无 |
| 1 | 首次初始化、登录会话、修改密码、子管理员管理（后端） | 阶段 0 |
| 2 | 分片上传、断点续传、合并、取消、过期清理（后端核心） | 阶段 0、1 |
| 3 | 文件列表检索、流式下载/预览、Range、删除（后端） | 阶段 2（需要文件记录） |
| 4 | 前端工程、请求层、路由守卫、初始化/登录/账号管理界面 | 阶段 1 |
| 5 | 文件列表界面、上传队列、Web Worker 哈希、断点续传交互 | 阶段 3、4 |
| 6 | 文件预览（PDF/图片/音视频）、下载、删除界面 | 阶段 5 |
| 7 | 安全/性能加固、全量验收、README 启动文档、收尾 | 阶段 0-6 |

## 开工前需确认的技术约定（建议默认值）

- 运行时：Node.js ≥ 20 LTS + TypeScript strict。
- 后端：NestJS（Express 适配器）；ORM 推荐 **Prisma**（需求允许 Prisma / TypeORM，二选一，不混用）；MySQL 8.0（InnoDB、utf8mb4）；密码哈希推荐 **argon2id**（也可 bcrypt cost ≥ 12）。
- 前端：Vue 3 + Vite + TypeScript + Element Plus + Pinia + Vue Router + Axios；PDF 使用 `pdfjs-dist`；哈希使用 Web Worker + `hash-wasm`（增量 SHA-256 / MD5）。
- 目录结构：npm workspaces 单仓，`server/`（后端）、`web/`（前端）、`data/`（运行时存储，git 忽略）。
- 认证：服务端不透明随机会话令牌放 httpOnly Cookie，数据库 `auth_sessions` 只存令牌 SHA-256 哈希，支持服务端立即失效。
- 分页：文件列表使用**游标（keyset）分页**（`uploaded_at DESC, id DESC`），避免大偏移量 `OFFSET`；前端用游标栈实现上一页/下一页。
- 上传：全部走分片流程；客户端计算整文件 SHA-256（Web Worker）+ 元数据生成指纹；每片上传携带 MD5 校验；服务端流式写盘、流式合并、合并后再次校验整文件 SHA-256。
- 存储：原始文件与分片均在 `DATA_DIR` 下，使用服务端随机存储名，按目录规则存放，不放入静态资源目录；存储层做接口抽象。
- 时间：数据库统一存 UTC，接口输出 ISO 8601，前端按浏览器本地时区展示。
- 接口：统一前缀 `/api`；统一错误体 `{ code, message, details? }`；ID 在 JSON 中输出为字符串，文件大小（字节）输出为 number（≤ 10GB 在安全整数内）。
- 环境变量配置清单（建议，全部带默认值）：
  - `PORT=3000`、`DATABASE_URL`、`DB_POOL_SIZE=10`
  - `DATA_DIR=./data`
  - `MAX_FILE_SIZE=10737418240`（10GB）、`CHUNK_SIZE=5242880`（5MB）
  - `UPLOAD_MAX_FILES=3`（同时上传文件数）、`UPLOAD_CHUNK_CONCURRENCY=3`（分片并发）、`UPLOAD_CHUNK_RETRY=3`（单分片自动重试次数）
  - `AUTH_SESSION_TTL_DAYS=7`、`COOKIE_SECURE=false`
  - `UPLOAD_SESSION_TTL_DAYS=7`、`CLEANUP_CRON=0 * * * *`、`MERGE_STALE_MINUTES=30`
  - `PAGE_SIZE=20`、`LOG_LEVEL=info`

---

## 阶段 0：工程初始化与基础设施

### 0.1 仓库结构与根脚本
- [x] 创建 monorepo 目录：`server/`、`web/`、`data/`（运行时生成，加入 `.gitignore`）
- [x] 根 `package.json` 配置 npm workspaces（`server`、`web`）
- [x] 根脚本：`dev`（并行启动后端 dev 与前端 Vite）、`build`、`start`、`db:migrate`、`db:generate`、`test`、`lint`（0.3/0.4/4.1 已全部补齐）
- [x] `.gitignore`：`node_modules/`、`dist/`、`.env`、`data/`、`logs/`、`.DS_Store`、coverage 等
- [x] `.env.example`：列出全部环境变量与默认值/注释
- **完成标准**：根目录安装依赖后，各子项目命令可被根脚本转发执行。

> 2026-12-14（4.1 后补充）：根脚本已补齐 `dev`（concurrently 并行 server+web）、`build`（server+web）、`start`（server 生产）、`lint`/`format:check`/`typecheck`/`test`（双端）、`db:migrate`/`db:migrate:dev`/`db:generate`/`db:status`。
>
> 2026-12-14：已创建目录骨架（`server/src/*`、`web/src/*`、运行目录 `data/`）、根/子包 `package.json`、`.gitignore`、`.env.example`；尚未编写业务代码。
> 2026-12-14（0.3 补充）：根脚本已补齐 server 侧转发：`dev`、`build`、`start`、`lint`、`test`、`typecheck`、`format:check`；`db:migrate`/`db:generate`（0.4）与前端并行 `dev`（4.1）待对应脚手架就绪后补充。

### 0.2 本地 MySQL 8 环境（不使用 Docker）
- [x] 确认本机已安装并启动 MySQL 8.0（记录 macOS/Linux/Windows 的常见启动方式，如 `brew services start mysql`、`systemctl start mysql`）
- [x] 在本机 MySQL 中创建数据库 `arkiv`（字符集 `utf8mb4`、排序规则 `utf8mb4_0900_ai_ci`、存储引擎 `InnoDB`）与应用账号/密码，并授予该库所需权限；脚本化或写入 README 步骤
- [x] 在 `.env` 中配置连接信息（`DATABASE_URL` 指向 `localhost:3306`，可被环境变量覆盖）
- [x] 提供连接/就绪检查方法（脚本或命令，如 `mysqladmin ping` / 应用健康检查）
- **完成标准**：本机 MySQL 服务运行后可用应用账号连接 `arkiv` 库并创建表；不依赖任何容器或 Docker。

> 2026-12-14：已确认本机 MySQL 8.0.46 运行（`/opt/homebrew/opt/mysql@8.0`，端口 3306）；新增 `scripts/init-mysql.sql`（建库 `arkiv`、utf8mb4_0900_ai_ci、应用账号 `arkiv`）与 `scripts/check-mysql.sh` 连通性检查；根目录 `.env` 已配置 `DATABASE_URL`（不提交）。

### 0.3 后端 NestJS 脚手架与配置模块
- [x] 初始化 NestJS + TypeScript strict + ESLint/Prettier
- [x] 全局前缀 `/api`，监听 `PORT`；关闭 `x-powered-by`；启用 shutdown hooks
- [x] `@nestjs/config` 加载 `.env` 并做环境变量校验（类型、范围、必填），校验失败启动即报错并输出明确提示
- [x] 封装类型安全的配置访问（配置命名空间或 ConfigService getter），覆盖「技术约定」中全部变量与默认值
- [x] 接入 `cookie-parser`；确认 JSON/urlencoded body 大小限制合理，且不影响后续分片原始二进制流上传
- **完成标准**：`npm run start:dev -w server` 可启动，缺少关键配置（如 `DATABASE_URL`）时给出清晰错误，日志不打印敏感值。

> 2026-12-14：已完成。NestJS 11 + TypeScript 5.9 strict + ESLint 9/Prettier；`server/src/app.setup.ts` 统一配置 `/api` 前缀、关闭 `x-powered-by`、接入 `cookie-parser` 与 JSON/urlencoded 2MB 上限（`application/octet-stream` 不经过解析器，3MB 原始流实测不被拦截）；`server/src/config/` 完成根目录 `.env` 加载、全部变量类型/范围/必填校验与默认值填充（失败只输出变量名与规则、不回显配置值），`AppConfigService` 提供类型安全 getter；`main.ts` 启用 shutdown hooks，初始化失败时退出码 1 并脱敏输出。验证：`npm run lint`、`npm run format:check`、`npm run typecheck`、`npm run test`（2 个测试套件 11 个用例）、`npm run build` 均通过；`npm run start:dev -w server` 与构建产物启动成功，`GET /api` 返回 200、`/` 返回 404、响应无 `x-powered-by`；缺少/非法 `DATABASE_URL`、非法 `PORT` 启动即报错且日志不含敏感值；SIGTERM 可触发 shutdown hooks 退出；测试后已停止后台进程。

### 0.4 Prisma 接入与数据库表结构迁移
- [x] 初始化 Prisma，连接 MySQL；配置连接池大小（`DB_POOL_SIZE` / `connection_limit`）
- [x] 设计并创建初始迁移（`prisma migrate dev --name init`），表结构满足以下要求：
  - [x] `users`：`id`（BIGINT 无符号自增）、`username`（varchar(64) 唯一）、`display_name`（可空）、`password_hash`、`role`（`SUPER_ADMIN` / `SUB_ADMIN`）、`status`（`ACTIVE` / `DISABLED`）、`created_at`、`updated_at`
  - [x] `auth_sessions`：`id`、`user_id`（FK → users，级联删除）、`token_hash`（唯一，SHA-256 hex）、`expires_at`、`created_at`、`last_used_at`；索引 `(user_id, expires_at)`、`(expires_at)`、`token_hash` 唯一索引
  - [x] `files`：`id`、`original_name`（varchar(255)，唯一约束用于同名去重并发保护）、`storage_key`（唯一）、`extension`、`category`（`PDF/WORD/EXCEL/PPT/IMAGE/VIDEO/AUDIO/OTHER`）、`mime_type`、`size`（BIGINT 无符号）、`fingerprint`（可空）、`file_hash`（整文件 SHA-256，可空）、`uploader_id`（FK → users，`ON DELETE SET NULL`）、`uploader_username`（快照，删除账号后保留显示）、`uploaded_at`、`created_at`；索引 `(uploaded_at, id)`、`(category, uploaded_at, id)`、`(uploader_id)`
  - [x] `upload_sessions`：`id`（UUID/CHAR(36)）、`user_id`、`fingerprint`、`original_name`、`total_size`（BIGINT 无符号）、`chunk_size`、`total_chunks`、`file_hash`、`status`（`ACTIVE/MERGING/COMPLETED/CANCELED/EXPIRED/FAILED`）、`expires_at`、`completed_file_id`（可空 FK → files，SET NULL）、`created_at`、`updated_at`；索引 `(user_id, fingerprint, status, expires_at)`、`(status, expires_at)`
  - [x] `upload_chunks`：`id`、`session_id`（FK → upload_sessions，级联删除）、`chunk_index`、`chunk_size`、`checksum`（MD5 hex）、`storage_key`、`created_at`；唯一约束 `(session_id, chunk_index)`，索引 `session_id`
- [x] 约定并落实时间统一 UTC（MySQL 会话时区/JS Date 一致）、字符集 utf8mb4
- [x] 约定 BigInt/ID 的 JSON 序列化与反序列化方式（ID 转字符串，size 转 number）
- [x] 生成 `prisma migrate deploy` 迁移脚本命令与 root `db:migrate`
- [x] 种子/测试数据脚本（可选，用于列表性能验证；不要在生产默认执行）
- **完成标准**：空库执行 `npm run db:migrate` 一条命令完成建表；重复执行不报错；`prisma migrate status` 正常。

> 2026-12-14：已接入 Prisma 6.19.3（MySQL），初始迁移 `server/prisma/migrations/20261214134220_init`，包含 5 张表（BIGINT UNSIGNED、InnoDB、utf8mb4_0900_ai_ci）、唯一约束、外键与索引；根脚本 `db:migrate`（deploy）/`db:migrate:dev`/`db:generate`/`db:status` 通过 `dotenv-cli` 加载根 `.env`；`PrismaService` 按 `DB_POOL_SIZE` 注入 `connection_limit` 并纳入 AppModule；BigInt 序列化约定见 `server/src/common/bigint.ts`；MySQL 全局时区已 `SET PERSIST time_zone='+00:00'`（写入 `scripts/init-mysql.sql`），Prisma 写入/读取均为 UTC。验证：空库 `npm run db:migrate` 连续执行两次成功、`npm run db:status` 显示 up to date、表排序规则 `utf8mb4_0900_ai_ci`、lint/format/typecheck/test(16)/build 通过、服务启动连接 DB 正常。

### 0.5 通用后端基础设施
- [x] 统一错误码常量与业务异常类（如 `UNAUTHENTICATED`、`FORBIDDEN`、`NOT_FOUND`、`VALIDATION_ERROR`、`SETUP_ALREADY_DONE`、`INVALID_CREDENTIALS`、`FILE_TOO_LARGE`、`SESSION_EXPIRED`、`CHUNK_CHECKSUM_MISMATCH`、`UPLOAD_INCOMPLETE`、`CHUNK_CORRUPTED`、`FILE_HASH_MISMATCH`、`CONFLICT`、`INTERNAL_ERROR` 等）
- [x] 全局异常过滤器：统一输出 `{ code, message, details? }`；校验错误/payload 超限/404/未预期异常分别映射；未预期异常返回通用文案并记录完整堆栈和服务端请求 ID
- [x] 全局 `ValidationPipe`：`whitelist`、`forbidNonWhitelisted`、类型转换；DTO 校验错误信息中文友好
- [x] 结构化日志（pino / nestjs-pino）：请求 ID（`x-request-id` 或生成）、method/path/status/耗时/userId；错误日志带 stack；强制脱敏 `cookie`、`authorization`、`password`、`oldPassword`、`newPassword`、`initialPassword` 等，不记录分片请求体
- [x] 响应头：API 默认 `Cache-Control: no-store`；安全头基础配置
- [x] 健康检查 `GET /api/health`：检查 `SELECT 1` 与数据目录可写，正常 200 / 异常 503（公开接口，不输出敏感信息）
- [x] 优雅退出：收到 SIGTERM/SIGINT 时停止接收新连接、关闭定时任务、断开 Prisma、结束进程（超时兜底）
- **完成标准**：任意业务异常返回统一 JSON；日志能看到请求 ID 与耗时且无明文密码；健康检查能反映 DB/存储异常；`kill -TERM` 能优雅退出。

> 2026-12-14：新增 `common/errors`（错误码常量与 `AppException`）、`AllExceptionsFilter`（统一 `{ code, message, details? }`、未知异常脱敏记录堆栈与 requestId）、全局 `ValidationPipe`（白名单/拒绝未知字段/中文错误）、`nestjs-pino` 结构化请求日志（x-request-id、method/url/status/responseTime/userId、脱敏规则）、安全响应头与 no-store、`GET /api/health`（DB `SELECT 1` + DATA_DIR 可写探测，200/503）、shutdown 日志与 10s 超时兜底。验证：lint/format/typecheck/test（8 套件 28 用例）/build 通过；实测健康检查 200、404 统一 JSON、日志 JSON 含 requestId 与耗时、SIGTERM 后输出退出日志并断开 Prisma。另修复 npm workspace 依赖提升：根 package.json 固定 eslint/jest/typescript devDependencies，确保 @nestjs/* 提升到根 node_modules。

### 0.6 存储层抽象与本地磁盘实现
- [x] 定义 `StorageService` 接口/抽象类（便于后续替换对象存储）：
  - 分片写入（流式）、分片读取（流式）、分片 stat/存在性、删除会话分片目录
  - 临时合并文件写入/删除、最终文件移动/读取（支持 Range）/stat/删除
  - 目录初始化与磁盘空间/可写性检查
- [x] 实现 `LocalDiskStorage`：
  - [x] 路径规则：`data/chunks/<sessionId>/<index>.part`、`data/tmp/merge-<sessionId>-<random>.part`、`data/files/<2位hash前缀>/<uuid><.ext>`（扩展名白名单清洗，存储名随机生成）
  - [x] 禁止使用用户文件名拼接路径；所有最终路径规范化并校验必须位于存储根目录内（防路径穿越）
  - [x] 分片与合并文件先写临时文件再原子 `rename`；写流异常立即清理临时文件
  - [x] 流式读写与背压（`pipeline` / `createReadStream` + `start/end`），不整文件读入内存
  - [x] `stat`/删除等错误分类处理（文件不存在 vs IO 错误）
- [x] 启动时自动创建 `data/files`、`data/chunks`、`data/tmp` 并检查可写
- [x] `data/` 不通过任何静态文件服务暴露
- **完成标准**：单元测试覆盖 key 生成、路径穿越防护、原子写入与 Range 流式读取边界。

> 2026-12-14：新增 `server/src/storage/`：`StorageService` 抽象、`LocalDiskStorage`、路径安全工具 `storage-path.ts`、全局 `StorageModule`；启动自动创建 `data/{files,chunks,tmp}` 并探测可写；分片路径 `chunks/<uuid>/<index>.part`、临时合并 `tmp/merge-<uuid>-<random>.part`、最终文件 `files/<sha256前缀2位>/<uuid>.<清洗扩展名>`；`pipeline` 流式读写 + 临时文件原子 rename + 失败清理；Range 闭区间读取；ENOENT 与 IO 错误分类；健康检查改为调用 `StorageService.checkWritable()`。验证：10 套件 41 用例通过，lint/format/typecheck/build 通过，启动后健康检查 200 且目录创建成功。

### 0.7 启动自检与公共配置接口
- [x] 启动时检查 DB 连通性与必要表存在（未迁移时提示执行 `npm run db:migrate`），检查数据目录可写；失败即快速退出并输出可读错误
- [x] 启动日志输出版本、监听地址、数据目录、关键限制（不输出敏感配置）
- [x] `GET /api/config/public`（无需登录）返回前端需要的运行时配置：`maxFileSize`、`chunkSize`、`uploadMaxFiles`、`uploadChunkConcurrency`、`uploadChunkRetry`、`pageSize`
- **完成标准**：DB 未启动/未迁移/目录不可写时启动有明确提示；公共配置接口返回正确值且无敏感字段。

> 2026-12-14：新增 `StartupCheckService`（`common/startup`）：启动前检查 DB `SELECT 1`、5 张业务表是否存在（缺失提示执行 `npm run db:migrate`）、调用 `StorageService.init()` 检查数据目录；`PrismaService` 改为惰性连接以便统一包装启动错误；`main.ts` 启动自检通过后才监听端口并输出版本/地址/数据目录/关键限制，启动失败用同步 stderr 输出可读中文错误（避免 pino 异步缓冲丢失）并以退出码 1 退出；新增 `GET /api/config/public` 仅返回 6 个前端配置字段。验证：lint/format/typecheck/test（11 套件 46 用例）/build 通过；实测正常启动日志完整、DB 不可用/缺表/缺 DATABASE_URL/DATA_DIR 不可写均退出码 1 且有明确中文提示。

---

## 阶段 1：初始化、认证与管理员账号（后端）

### 1.1 密码哈希与输入规则
- [x] 实现 `hashPassword` / `verifyPassword`（argon2id 或 bcrypt）；密码长度 6-128，禁止空白全为空格以外的限制按需求执行（不过度限制字符集）；不 trim 密码
- [x] 用户名规则：去首尾空格，3-32 位字母/数字/下划线/连字符；明确 MySQL 默认不区分大小写下的用户名唯一语义
- [x] 显示名称可选，最大 50 字符
- [x] 登录时对不存在的用户名执行一次 dummy 哈希校验，缓解时序枚举
- [x] 确保所有日志/响应/错误信息不包含密码或哈希
- **完成标准**：哈希与校验单测通过；DTO 校验给出中文错误提示。

> 2026-12-14：新增 `server/src/auth/password.ts`（`@node-rs/argon2@2.2.2`，argon2id m=19456/t=2/p=1、32 字节输出；`hashPassword`/`verifyPassword`/`validatePasswordRules`/`getDummyPasswordHash`/`verifyPasswordOrDummy`）；`user-rules.ts`（用户名 trim、3-32 位 `[A-Za-z0-9_-]`、大小写不敏感唯一由 utf8mb4_0900_ai_ci 保证并在注释说明；显示名称去空白可选 ≤50）；`validators.ts`（`@IsValidPassword`/`@IsValidUsername`/`@IsValidDisplayName`/`@Trim`/`@TrimToNull`）。验证：13 套件 55 用例通过（含 argon2id 哈希校验、不裁剪密码空白、占位哈希、DTO 中文校验错误）；未在任何日志/响应输出密码或哈希。

### 1.2 首次初始化接口
- [x] `GET /api/setup/status`（公开）：返回 `{ initialized: boolean }`（以是否存在超级管理员判断）
- [x] `POST /api/setup/init`（公开，仅首次有效）：body 含用户名、密码（可选显示名称）
  - [x] 并发安全：使用事务 + 数据库锁/原子检查，保证并发请求只成功创建一个超级管理员，其余返回 `409 SETUP_ALREADY_DONE`
  - [x] 创建 `SUPER_ADMIN` + `ACTIVE` 用户；可选择同时创建登录会话并设置 Cookie 实现自动登录（与前端约定一致）
  - [x] 初始化完成后入口永久关闭
- [x] 无任何重置/重复初始化后门
- **完成标准**：空库首次调用成功并可拿到登录态；再次调用（含并发）返回 409；接口测试覆盖。

> 2026-12-14：新增 `SetupController/SetupService`（`GET /api/setup/status`、`POST /api/setup/init`，成功 201 返回 `PublicUser` 并设置 `arkiv_session` Cookie 自动登录）；`SetupInitDto` 使用 1.1 校验装饰器；新增 `AuthSessionService` 生成 32 字节 base64url 令牌、DB 存 SHA-256、设置 httpOnly Cookie；迁移 `20261214135155_add_setup_state` 增加单行锁表 `setup_state`，初始化事务内 `SELECT ... FOR UPDATE` 串行化并发请求（实测 5 并发仅 1 个 201，其余 409）；新增独立测试库 `arkiv_test` + Jest globalSetup 自动迁移 + `resetTestDatabase`，后续集成测试统一使用测试库。验证：14 套件 60 用例通过（含 HTTP 集成：状态/成功/重复 409/并发/非法参数中文校验），lint/format/typecheck/build 通过。

### 1.3 登录会话与鉴权守卫
- [x] 生成 32 字节安全随机会话令牌（base64url），数据库只存 SHA-256 哈希；Cookie 名 `arkiv_session`，`httpOnly`、`sameSite=lax`、`secure` 由配置控制、`path=/`、`maxAge = AUTH_SESSION_TTL_DAYS`，过期时间同步写 `auth_sessions.expires_at`
- [x] 实现 `SessionAuthGuard`：读取 Cookie → 按 `token_hash` 查会话并关联用户 → 校验未过期、用户存在且 `ACTIVE`；失败统一 401 `UNAUTHENTICATED`；成功挂载 `{ id, username, displayName, role, sessionId }`
- [x] `@Public()` 装饰器标记公开接口；未标记接口默认全部需要登录（全局守卫）
- [x] `@Roles('SUPER_ADMIN')` 装饰器 + 角色守卫，无权限返回 403
- [x] 过期会话清理（可在阶段 2 清理任务统一做，或每次登录时顺手清理）
- [x] 退出、停用、重置密码、删除账号时能立即让相关会话失效
- **完成标准**：未登录访问任意业务接口返回统一 401；停用/删除用户后其旧 Cookie 立即失效；子管理员访问超管接口返回 403。

> 2026-12-14：新增 `SessionAuthGuard` 与 `RolesGuard`（均 APP_GUARD，按顺序注册，全局默认需登录）；`@Public()`/`@Roles()` 装饰器；`AuthSessionService` 增加 `resolveSession`（校验过期/用户 ACTIVE，过期顺手删除）、`deleteSessionByToken`/`deleteSessionById`/`deleteOtherSessions`/`deleteAllSessions`；已给 `GET /api`、`/api/health`、`/api/config/public`、`/api/setup/*` 标 `@Public()`。验证：15 套件 67 用例通过（匿名/无效 Cookie 401、公开接口匿名可访、有效会话 req.user、过期清理、停用/删除立即失效、角色 403、会话清理辅助方法），lint/format/typecheck/build 通过。

### 1.4 登录 / 退出 / 当前用户 / 修改本人密码接口
- [x] `POST /api/auth/login`：body `{ username, password }`；用户不存在、被停用、密码错误统一返回 401 `{ code: 'INVALID_CREDENTIALS', message: '用户名或密码错误' }`；成功创建会话、设置 Cookie、返回用户信息（不含密码哈希）
- [x] `POST /api/auth/logout`：删除当前会话记录并清除 Cookie，幂等
- [x] `GET /api/auth/me`：返回当前登录用户信息
- [x] `PUT /api/auth/password`：body `{ oldPassword, newPassword }`；校验原密码；新密码满足规则；更新哈希；删除该用户**其他**会话（保留当前会话）；不记录明文密码
- **完成标准**：登录失败提示不泄露账号是否存在；退出后旧 Cookie 失效；改密后其他端登录态失效、当前端仍可用。

> 2026-12-14：新增 `AuthController`（`POST /api/auth/login` 200 + Cookie、`POST /api/auth/logout` 204 幂等且标 `@Public()` 手动删会话清 Cookie、`GET /api/auth/me`、`PUT /api/auth/password`）与 `AuthService`、`LoginDto`/`ChangePasswordDto`、`@CurrentUser()` 装饰器。登录对不存在/停用/密码错统一 401 `INVALID_CREDENTIALS`（不存在用户执行占位哈希校验）；原密码错误返回 400 `VALIDATION_ERROR`（details oldPassword）避免前端 401 拦截器误跳登录；改密事务更新哈希并删除该用户其他会话（保留当前 sessionId）。验证：16 套件 73 用例通过（统一错误、大小写不敏感/trim 登录、Cookie/SHA-256、/me、退出幂等、改密其他端失效当前端可用、新旧密码登录、中文校验），lint/format/typecheck/build 通过。

### 1.5 子管理员账号管理接口（仅超级管理员）
- [x] `GET /api/admins`：列出子管理员（用户名、显示名称、状态、创建时间），按创建时间倒序；不返回密码哈希
- [x] `POST /api/admins`：创建子管理员（用户名唯一、初始密码、可选显示名称）；用户名重复返回 409；角色固定 `SUB_ADMIN`
- [x] `PATCH /api/admins/:id/status`：启用/停用；目标只能是子管理员（不可操作超级管理员）；停用时删除该用户全部登录会话；档案不受影响
- [x] `POST /api/admins/:id/reset-password`：设置新密码并删除该用户全部登录会话
- [x] `DELETE /api/admins/:id`：删除子管理员（仅子管理员，禁止删除超级管理员）；删除时级联清除其登录会话，`files.uploader_id` 置空但 `uploader_username` 快照保留；历史文件不变
- [x] 所有接口校验角色，子管理员访问返回 403；不存在的 ID 返回 404
- **完成标准**：覆盖启用/停用/重置密码/删除全流程；删除账号后其上传文件仍可列出且上传人显示原用户名。

> 2026-12-14：新增 `AdminsModule`（`AdminsController` 类级 `@Roles('SUPER_ADMIN')` + `AdminsService` + DTO）：`GET /api/admins` 返回 `{ items: [{ id(string), username, displayName, status, createdAt(ISO) }] }`（仅 SUB_ADMIN，按 createdAt DESC, id DESC，显式 select 不含 passwordHash）；`POST /api/admins` 201（角色固定 SUB_ADMIN/ACTIVE，重复用户名大小写不敏感 409 `CONFLICT`「用户名已存在」）；`PATCH /api/admins/:id/status`（仅子管理员，停用事务内删除全部会话）；`POST /api/admins/:id/reset-password` 200（更新哈希+删除全部会话）；`DELETE /api/admins/:id` 204（仅子管理员；会话级联删除，files.uploader_id SET NULL、uploader_username 快照保留）；操作超管 403、不存在/非法 ID 404。验证：17 套件 79 用例通过（覆盖 401/403、创建/列表倒序/重名 409、启停与旧 Cookie 失效、重置密码、删除保留文件快照、超管保护与 404），lint/format/typecheck/build 通过。

### 1.6 认证与账号测试
- [x] 集成测试（真实 MySQL 测试库或独立 schema）：初始化只成功一次（含并发）、登录/退出/me、错误密码统一提示、停用后无法登录、改密后其他会话失效、重置密码后旧会话失效、删除子管理员保留文件、子管理员无法管理账号
- [x] 检查日志输出确无密码/令牌明文
- **完成标准**：上述用例全部通过。

> 2026-12-14：阶段 1 测试汇总（均针对真实 MySQL 测试库 `arkiv_test`，18 套件 81 用例全部通过）：`setup.spec.ts` 初始化唯一性/5 并发/非法参数；`auth.spec.ts` 登录成功失败统一提示/退出幂等/me/改密后其他端失效；`auth-guard.spec.ts` 401/403、过期清理、停用/删除旧 Cookie 失效、角色权限、会话清理；`admins.spec.ts` 子管理员全生命周期、删除保留文件、子管理员不可管理账号；`logging.module.spec.ts` 验证 pino 脱敏（password/oldPassword/newPassword/initialPassword/token/tokenHash/cookie 等）且 req 序列化器不记录 Cookie/Authorization/请求体。日志/响应/错误信息中均无密码或令牌明文。

---

## 阶段 2：文件上传（后端核心）

> 所有上传（含小文件）统一走分片流程；下表接口均需登录并校验上传会话归属。

### 2.1 文件元数据与命名工具
- [x] 扩展名提取（小写、去点）与文件分类映射：
  - PDF：`pdf`
  - Word：`doc`、`docx`
  - Excel：`xls`、`xlsx`
  - PPT：`ppt`、`pptx`
  - 图片：`jpg`、`jpeg`、`png`、`gif`、`webp`、`bmp`、`svg`
  - 视频：`mp4`、`webm`、`mov` 等常见浏览器格式
  - 音频：`mp3`、`wav`、`m4a` 等常见浏览器格式
  - 其余归 `OTHER`
- [x] MIME 类型映射（`mime-types` 或维护表），未知类型回退 `application/octet-stream`
- [x] 原始文件名安全处理：禁止空名/控制字符/非法路径字符，长度限制（≤255 字符），中文与空格保持原样；下载响应头需防 CRLF 注入
- [x] 同名自动重命名工具：`报告.pdf` → `报告(1).pdf` → `报告(2).pdf`（正确处理无扩展名、多点文件名如 `a.tar.gz` 按最后一个点拆分）
- [x] 分片数计算工具：`totalChunks = totalSize === 0 ? 0 : ceil(totalSize / chunkSize)`；最后一分片大小 = `totalSize - (totalChunks - 1) * chunkSize`
- [x] 单元测试覆盖上述边界
- **完成标准**：工具函数与单测通过，分类结果符合 3.4 需求。

> 2026-12-14：新增 `server/src/files/file-utils.ts`：`extractExtension`（最后一点、小写、≤32）、`categoryForExtension`（PDF/WORD/EXCEL/PPT/IMAGE/VIDEO/AUDIO/OTHER）、`mimeTypeForExtension`（`mime-types@3.0.2` + `@types/mime-types`，未知回退 `application/octet-stream`）、`validateOriginalFileName`（空名/空白/控制字符 CR LF NUL/斜杠反斜杠/`.`/`..` 拒绝，≤255 Unicode 字符，保留中文与空格原样）、`splitFileName`/`dedupeFileName`/`findAvailableFileName`（`报告.pdf`→`报告(1).pdf`，`a.tar.gz`→`a.tar(1).gz`，无扩展名/隐藏文件按最后一点规则）、`calculateTotalChunks`（0 字节为 0，ceil）、`getExpectedChunkSize`（最后一片余数，整倍数时最后一片等于 chunkSize）。验证：19 套件 88 用例通过（覆盖上述全部边界），lint/format/typecheck/build 通过。

### 2.2 上传会话创建 / 恢复接口
- [x] `POST /api/uploads/init`（登录）：
  - 请求体：`{ fileName, totalSize, fingerprint, fileHash }`（`fileHash` 为整文件 SHA-256；`fingerprint` 由客户端按约定公式计算）
  - 校验：`totalSize` 在 `0..MAX_FILE_SIZE`（超限返回明确 `FILE_TOO_LARGE`）；文件名合法；`fingerprint` 格式合法；`fileHash` 为 64 位 hex
  - 服务端决定 `chunkSize`（配置值）与 `totalChunks`；忽略/拒绝客户端提交的不一致分片大小
  - 按 `(userId, fingerprint)` 查找未过期且状态为 `ACTIVE` 的会话：
    - 存在：校验会话中 `totalSize`/`original_name` 与本次一致（不一致视为新文件/冲突，不得误续传）；刷新 `expires_at`；校验已有分片（存在且大小匹配，见 2.6 的一致性规则），返回 `{ sessionId, chunkSize, totalChunks, uploadedChunks, missingChunks, status: 'resumed', expiresAt }`
    - 不存在：创建新 `ACTIVE` 会话（`expiresAt = now + UPLOAD_SESSION_TTL_DAYS`），返回 `{ sessionId, chunkSize, totalChunks, uploadedChunks: [], missingChunks: [...], status: 'created', expiresAt }`
  - 并发安全：同一用户同一指纹同时 init 只保留一个有效会话（事务/锁或冲突重查）
  - 已完成/已取消/已过期会话不复用（不做秒传，同一文件完成后再次上传产生新文件）
  - `totalSize = 0` 时 `totalChunks = 0`，允许直接进入合并
- [x] 关键约定：客户端指纹公式与字段写入文档（建议 `fingerprint = sha256(fileName + '\n' + size + '\n' + lastModified + '\n' + fileHash)`），本地文件变化时指纹变化，不会误续传
- **完成标准**：新建/恢复两种分支返回正确；已完成会话不返回旧分片；超限与非法参数被拒；单测/集成测试覆盖。

> 2026-12-14：新增 `UploadsModule`/`UploadsController`（`POST /api/uploads/init`，200）与 `UploadsService.init`；`InitUploadDto` 使用 `@IsValidFileName` + 64 hex 校验（未知字段如 chunkSize 被拒绝）；服务端计算 chunkSize/totalChunks；事务内 `SELECT id FROM users WHERE id=? FOR UPDATE` 串行同一用户 init，查找 ACTIVE 未过期会话并校验 totalSize/originalName（不一致 409 CONFLICT），命中则刷新 expiresAt 返回 `status: resumed` + 实际 uploaded/missing（核对记录与磁盘存在/大小，损坏记录清理），否则创建 UUID 会话 `status: created`；过期 ACTIVE 会话顺手标 EXPIRED 且不复用；已完成/已取消不复用；totalSize=0 → totalChunks=0；指纹公式 `sha256(fileName + "\n" + totalSize + "\n" + lastModified + "\n" + fileHash)` 已确定。测试环境 DATA_DIR 指向 `/tmp/arkiv-test-data`（test-setup.ts），新增 `test-utils/auth.ts`、`test-utils/storage.ts`。验证：20 套件 96 用例通过（创建/恢复/磁盘缺失/损坏记录/参数不一致/已完成取消过期不复用/0 字节/4 并发 init 唯一/多用户隔离/中文校验/超限），lint/format/typecheck/build 通过。

### 2.3 分片上传接口（幂等、流式、校验）
- [x] `PUT /api/uploads/:sessionId/chunks/:index`（登录）：
  - 校验会话归属（非本人按不存在处理，避免泄露）、状态必须 `ACTIVE`、未过期；`index` 在 `0..totalChunks-1`
  - 校验请求头 `Content-Length` 等于该分片预期大小（最后一分片特殊；缺失或不符返回 400 并提前拒绝）；请求体为 `application/octet-stream` 原始流
  - 请求头校验值：`X-Chunk-MD5`（32 位 hex），缺失/格式错误返回 400
  - 边接收流边写入会话分片临时文件并同步计算 MD5；使用流式 `pipeline` + 背压，不把分片读入内存；接收中断/超限/校验失败时立即销毁流并清理临时文件
  - 校验 MD5 与头一致，否则删除临时文件返回 `400 CHUNK_CHECKSUM_MISMATCH`
  - 落盘采用临时文件 + 原子 rename 到服务端生成的固定分片路径
  - 幂等写入数据库：已存在相同 `(session_id, chunk_index)`：
    - 已存在且大小/校验值一致且磁盘文件完整：直接返回成功（不重复计数、不产生脏数据）
    - 已存在但校验值/大小不同：返回 409 冲突（不静默覆盖，避免异常数据）
    - 已存在记录但磁盘文件丢失：重新写入并修复记录
  - 使用事务/唯一约束处理同分片并发重复上传
  - 成功后更新会话 `expires_at`（滑动续期）/`updated_at`，返回 `{ chunkIndex, size, checksum }`
- [x] 确认 NestJS 全局 body 解析不影响该路由的原始二进制读取
- **完成标准**：分片重复上传幂等；错误校验值/大小被拒；超过 5MB 分片流式处理内存平稳；并发上传同片无脏数据。

> 2026-12-14：新增 `PUT /api/uploads/:sessionId/chunks/:index`（`UploadsController` + `UploadsService.uploadChunk`）：会话归属 404、状态校验（EXPIRED→410 SESSION_EXPIRED、MERGING→409 UPLOAD_IN_PROGRESS、其余非 ACTIVE→409 CONFLICT）、分片序号范围、Content-Type 必须 application/octet-stream、Content-Length 必须等于预期分片大小、X-Chunk-MD5 32hex；原始请求流经 `Transform` 边读边算 MD5/限长，`storage.writeChunk` pipeline 流式原子落盘，失败清理临时文件；同一 `(sessionId, chunkIndex)` 用进程内 `KeyedMutex` 串行 + DB 事务锁会话行完成幂等写入：已有记录且一致/磁盘有效直接成功（丢弃请求流+续期），不一致 409 不覆盖，磁盘缺失/尺寸不符重传修复，新记录写入并续期 expiresAt；返回 `{ chunkIndex, size, checksum }`；修复 storage `isNodeFsError` 仅识别 `/^E[A-Z0-9]+$/` 避免误包业务 AppException；新增 `common/keyed-mutex.ts`。验证：21 套件 107 用例通过（单/多分片含 5MB 尾片、幂等、MD5/头/序号拒绝、冲突不覆盖、磁盘修复、归属 404、状态拒绝、同片并发相同/不同内容），lint/format/typecheck/build 通过。

### 2.4 合并完成接口
- [x] `POST /api/uploads/:sessionId/complete`（登录）：
  - 校验归属；状态处理：
    - `ACTIVE`：执行合并
    - `COMPLETED`：幂等返回已完成文件记录（可选）
    - `MERGING`：返回 409 正在合并
    - `CANCELED/EXPIRED/FAILED`：返回明确错误
  - 并发保护：条件更新 `UPDATE upload_sessions SET status='MERGING' WHERE id=? AND status='ACTIVE'`，受影响行数不为 1 则走上述分支，防止重复合并
  - 完整性预检：分片记录数量 = `totalChunks`、序号齐全；逐片 stat 磁盘文件存在且大小正确；缺失则回退 `ACTIVE` 并返回 `409 UPLOAD_INCOMPLETE` + `missingChunks` 列表（由客户端补传）
  - 流式合并（按分片序号顺序，逐片读取，写入临时合并文件，带背压）：
    - 合并过程中逐片计算 MD5 与记录比对；若某片校验失败：删除该分片记录与磁盘文件、中止合并、回退 `ACTIVE`，返回 `422 CHUNK_CORRUPTED` + `missingChunks: [index]`（保留其他分片，供客户端只补传坏片）
    - 同步增量计算整文件 SHA-256；合并结束校验总字节数 = `totalSize`、整文件哈希 = 会话 `file_hash`（0 字节文件按空文件哈希处理）；不一致时删除临时文件、回退 `ACTIVE`，返回 `422 FILE_HASH_MISMATCH`，保留分片供重试
  - 合并成功：将临时合并文件 `rename` 到最终存储 key（随机 uuid + 清洗后的扩展名，按 hash 前缀分目录）
  - 同名去重与落库事务：
    - 计算最终展示文件名（若已存在同名则 `(1)`、`(2)` 递增）；依赖 `files.original_name` 唯一约束，并发冲突时重试下一个候选名（有限次数）
    - 同一数据库事务中：`INSERT files`（含 `uploader_id`、`uploader_username` 快照）、更新 `upload_sessions` 为 `COMPLETED` 并写 `completed_file_id`、删除该会话 `upload_chunks` 记录
    - 事务失败：删除已移动的最终文件（或交由清理任务），回退会话为 `ACTIVE` 保留分片，返回明确错误
    - 事务提交后尽力删除磁盘分片目录（失败仅记录日志，由清理任务兜底）
  - 返回创建的文件记录（含去重后的最终 `originalName`）
- [x] 合并失败（任何阶段）都保留分片与会话（除确认损坏的分片记录外），确保可重试且不出现半成品文件记录
- [x] 启动/定时恢复 `MERGING` 长时间卡住的会话（超过 `MERGE_STALE_MINUTES` 且非活跃合并时回退 `ACTIVE`；清理其残留临时合并文件）
- [x] 单元/集成测试：0 字节、恰好整分片倍数、普通大小、缺片、坏片、整文件哈希不符、并发 complete、数据库冲突重试
- **完成标准**：合并后文件内容与原文件逐字节一致；内存占用不随文件大小增长；任何失败场景无半成品记录且可重试。

> 2026-12-14：新增 `POST /api/uploads/:sessionId/complete`（200）与 `UploadsService.complete/performMerge`、`FileItem` mapper（`files/file.types.ts`）：状态幂等/409/410 分支；条件更新 `ACTIVE→MERGING` 防并发重复合并并维护 activeMerges；预检缺片/大小不符 → 回退 ACTIVE + 409 `UPLOAD_INCOMPLETE` details.missingChunks；async generator 按序流式读分片，逐片 MD5、整文件增量 SHA-256 与字节数，`storage.writeTempMerge` 流式落临时文件；坏片 → 删除该片记录与磁盘文件、回退 ACTIVE、422 `CHUNK_CORRUPTED` details.missingChunks；大小/哈希不符 → 删临时文件、回退 ACTIVE、保留分片、422 `FILE_HASH_MISMATCH`；成功后 `commitTempToFinal` 原子移动最终文件，事务（锁会话行）内唯一名检索（`报告(1).pdf` 规则）+ INSERT files + 更新会话 COMPLETED/completedFileId + 删除分片记录，P2002 冲突最多重试 10 次；任何失败删除最终/临时文件并回退 ACTIVE；成功提交后尽力删除磁盘分片目录与临时文件（失败仅日志）；`onApplicationBootstrap` 启动恢复超过 `MERGE_STALE_MINUTES` 且非活跃的 MERGING 会话为 ACTIVE 并清理 tmp（定时调用在 2.6 接入）。验证：22 套件 120 用例通过（普通/0字节/整倍数/缺片补传/坏片重传/哈希不符/同名顺序与并发去重/并发 complete/状态与归属/恢复 stale），lint/format/typecheck/build 通过。

### 2.5 会话查询与取消接口
- [x] `GET /api/uploads/:sessionId`（登录，仅创建者）：返回会话状态、`chunkSize`、`totalChunks`、`uploadedChunks`、`missingChunks`、`expiresAt`；核对磁盘分片存在性与大小，返回「实际缺失」列表
- [x] `DELETE /api/uploads/:sessionId`（登录，仅创建者）：
  - `ACTIVE`：标记 `CANCELED`，删除分片记录与分片目录、清理可能的临时合并文件
  - `MERGING`：返回 409（合并进行中，稍后再试）
  - `COMPLETED`：拒绝（已生成文件需走文件删除接口）
  - 幂等：重复取消/已取消返回成功；非本人返回 404；取消后不可再续传或合并
- **完成标准**：取消后磁盘分片与记录被清理；取消会话无法继续上传；查询返回缺失分片准确。

> 2026-12-14：新增 `GET /api/uploads/:sessionId`（200，仅创建者，返回 `{ sessionId, status, originalName, totalSize, chunkSize, totalChunks, fileHash, uploadedChunks, missingChunks, expiresAt }`，ACTIVE 时复用 `getActualChunkState` 核对磁盘实际分片，非 ACTIVE 返回空分片列表）与 `DELETE /api/uploads/:sessionId`（204）：ACTIVE 事务条件更新 ACTIVE→CANCELED + 删除分片记录，提交后清理磁盘分片目录与临时合并文件（失败仅日志）；CANCELED 重复取消幂等并清理残留；MERGING 409 `UPLOAD_IN_PROGRESS`；COMPLETED 409 `CONFLICT` 提示需走文件删除；EXPIRED/FAILED 幂等 204 并清理记录/磁盘/临时文件；非本人/不存在 404。验证：24 套件 127 用例通过（查询实际缺失、磁盘删除反映缺失、归属 401/404、取消清理/幂等/后续拒绝、MERGING/COMPLETED 拒绝、EXPIRED/FAILED 清理），lint/format/typecheck/build 通过。

### 2.6 过期清理与服务重启恢复
- [x] 应用内定时任务（`@nestjs/schedule`，默认每小时，`CLEANUP_CRON` 可配）：
  - [x] 清理超过 `expires_at` 的 `ACTIVE` 上传会话：标记 `EXPIRED`（或直接删除），删除对应 `upload_chunks` 记录、磁盘分片目录、临时合并文件
  - [x] 清理长时间卡在 `MERGING` 的会话（回退 `ACTIVE` 或按恢复逻辑处理，清理残留 tmp）
  - [x] 清理已结束（`COMPLETED/CANCELED/EXPIRED/FAILED`）且超过保留期的会话记录
  - [x] 清理磁盘孤儿：无对应会话的分片目录、超过阈值的 `tmp` 残留文件；可限额扫描并记录日志
  - [x] 顺手清理过期的 `auth_sessions`
  - [x] 任务单飞（防重叠执行）、单项失败不中断整体、记录清理统计日志、优雅退出时停止
- [x] 服务重启恢复：上传会话/分片全在 MySQL 与磁盘，无内存态依赖；重启后 `init`/`GET` 能返回已完成分片继续上传
- [x] 测试：将 TTL 调短验证自动清理；重启进程后继续会话成功
- **完成标准**：过期会话与临时分片按配置自动清理且不误删活跃会话；重启后续传正常。

> 2026-12-14：新增 `@nestjs/schedule@6.1.3` + `cron@4.4.0`，AppModule 导入 `ScheduleModule.forRoot()` 与 `TasksModule`；`CleanupService`（`tasks/cleanup.service.ts`）在 `onApplicationBootstrap` 用 `CronJob.from` 注册按 `CLEANUP_CRON`（UTC 时区、waitForCompletion）的定时任务并注册到 SchedulerRegistry，`onModuleDestroy` 停止/移除；`runCleanup` 单飞（并发触发返回 null）、每步 try/catch 失败不中断、记录 CleanupStats 日志。清理步骤：过期 ACTIVE→EXPIRED 并删 chunk 记录/磁盘分片/临时合并文件；调用 `UploadsService.recoverStaleMergingSessions()` 恢复卡住 MERGING；删除超过 UPLOAD_SESSION_TTL_DAYS 保留期的已结束会话；扫描并删除无会话或已结束会话的 chunks 目录（单次最多 1000，UUID 校验，保留 ACTIVE/MERGING）；清理超时 tmp 残留（跳过 activeMerges 对应文件，单次最多 1000）；清理过期 auth_sessions。StorageService/LocalDiskStorage 新增 `listChunkSessionDirs`、`deleteChunkSessionDir`、`cleanupStaleTempFiles`。验证：27 套件 135 用例通过（后续 2.7/2.8 增至 29 套件 141 用例）（过期清理/孤儿目录/过期 tmp/auth 清理、stale MERGING 恢复、单飞与失败隔离、CronJob 已注册、每秒 cron 自动清理实测、重启新 app 实例后 GET/init 返回已上传分片并成功合并），lint/format/typecheck/build 通过。

### 2.7 上传接口安全与异常处理
- [x] 所有上传接口校验登录态与会话归属；非本人统一 404（不暴露存在性）
- [x] 分片存储路径完全由服务端生成；不使用客户端路径/文件名
- [x] 严格校验 `Content-Length`、分片大小上限与索引范围；对恶意超大请求提前拒绝
- [x] 客户端断开/超时/错误时正确销毁流与清理临时文件，无句柄泄漏
- [x] 合并期间禁止取消/二次合并/分片写入（状态机保证）
- [x] 统一错误码覆盖：超限、校验失败、会话过期/取消/完成、缺片、坏片、哈希不符、合并中
- **完成标准**：安全用例与异常用例测试通过，日志可定位错误且无敏感信息。

> 2026-12-14：完成上传安全复核与补测：所有上传接口（init/GET/PUT chunk/complete/DELETE）均经全局 SessionAuthGuard，GET/PUT/complete/DELETE 通过 `findFirst({id,userId})` 归属校验，非本人统一 404 `NOT_FOUND`「上传会话不存在」；分片/临时/最终路径完全由 storage 服务端生成并校验 UUID/序号/根目录；Content-Type/Content-Length/预期分片大小/索引范围在流式读取前校验，超限或非法直接拒绝；客户端中途断开（原始 http 请求发 10/100 字节后 destroy）触发 aborted/close 监听销毁 Transform 与请求流、清理临时文件、不写 DB 记录且之后可正常重传；并发 complete 与 cancel 通过条件更新互斥并验证最终状态一致；MERGING 状态拒绝分片写入/取消/二次合并（409 `UPLOAD_IN_PROGRESS`）。新增 `uploads-security.spec.ts`（4 用例）。错误码覆盖核对：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST 均有测试覆盖；日志结构化且脱敏，无敏感信息。验证：28 套件 137 用例（含 security spec）通过，lint/format/typecheck/build 通过。

### 2.8 上传模块测试汇总
- [x] 单元测试：分片大小/序号计算、文件名去重、存储路径、校验值
- [x] 集成测试（真实 MySQL + 临时数据目录）：
  - 创建会话 → 并发上传分片 → 完成合并 → 校验最终文件大小/内容哈希
  - 分片重复上传幂等、错误 MD5 拒绝、错误大小拒绝
  - 中断后再 init 只返回缺失分片；损坏/删除某分片后返回正确 missingChunks
  - 同一文件本地变化（不同指纹）创建新会话
  - 取消清理、过期清理、重启后 resume、并发 complete 保护、同名文件并发去重
- **完成标准**：上传相关自动化测试全部通过。

> 2026-12-14：新增端到端 `uploads-flow.spec.ts`（种子多分片会话→5 片并发 PUT→GET 确认完整→complete→最终文件字节/sha256 一致；同一文件名/大小但内容变化导致指纹变化时创建新会话不复用旧会话）。阶段 2 上传模块测试汇总（29 套件 141 用例全部通过）：单元测试覆盖分片计算/文件名去重/存储路径/校验（file-utils、storage-path、keyed-mutex）；集成测试覆盖创建会话并发分片合并及最终内容哈希（uploads-flow）、分片幂等与错误 MD5/大小拒绝（uploads-chunks）、init 恢复/损坏分片缺失列表/本地变化新会话（uploads-init、uploads-flow）、取消清理/过期清理/重启续传/并发 complete/同名并发去重（uploads-session、tasks/cleanup、uploads-restart、uploads-complete）、归属与中断安全（uploads-security）。验证：lint/format/typecheck/test（29 套件 141 用例）/build 均通过。

---

## 阶段 3：文件列表、检索、下载/预览流、删除（后端）

### 3.1 文件列表与详情接口
- [x] `GET /api/files`（登录）：
  - 参数：`keyword`（文件名模糊，trim，限制最大长度）、`category`（枚举）、`cursor`（游标，不透明明文或 base64 编码 `uploadedAt|id`）、`pageSize`（默认取配置 20，最大 100）
  - 默认排序：`uploaded_at DESC, id DESC`；游标条件为 `(uploaded_at, id) < (cursorTime, cursorId)`，使用索引 `(uploaded_at, id)` / `(category, uploaded_at, id)`，避免深分页 `OFFSET`
  - keyword 使用参数化 `LIKE` 并对 `%`、`_`、`\` 转义（MySQL 默认不区分大小写可满足需求）；搜索与分类筛选可组合
  - 返回 `{ items: [...], nextCursor, hasMore }`；每项含 `id`（字符串）、文件名、分类、扩展名、MIME、大小、上传人用户名、上传人 ID、上传时间（ISO）
  - 上传人从 `files.uploader_username` 快照读取（账号删除后仍可显示）
- [x] `GET /api/files/:id`（登录）：返回单个文件完整元数据（预览页使用）；不存在返回 404
- [x] 验证查询计划使用索引（`EXPLAIN`），并准备万级测试数据验证 P95 ≤ 500ms
- [x] 单测/集成测试：分页无重复无遗漏、新数据插入时游标稳定、中文搜索、组合筛选、空结果
- **完成标准**：列表/筛选/搜索/游标分页行为正确且有索引依据。

> 2026-12-14：新增 `FilesModule`/`FilesService`/`FilesController`、`ListFilesQueryDto`、游标工具 `file-cursor.ts`、`escapeLikePattern`；`GET /api/files` 使用 `$queryRaw` + `Prisma.sql` 参数化查询：`(uploaded_at, id) < (?, ?)` keyset 游标（base64url JSON `{t,i}`）、`ORDER BY uploaded_at DESC, id DESC LIMIT pageSize+1`、分类筛选、中文关键字模糊搜索（`LIKE ? ESCAPE '!'` 并转义 `%` `_` `\`，utf8mb4_0900_ai_ci 不区分大小写）、pageSize 默认配置 20 最大 100；返回 `{ items: FileItem[], nextCursor, hasMore }`，上传人取快照；`GET /api/files/:id` 返回 FileItem，非法/不存在 404。验证：31 套件 149 用例通过（后续 3.2 增至 35 套件 163 用例）（分页无重复无遗漏、同时间 id 倒序、新数据插入游标稳定、默认 20/上限 100、中文搜索与通配符转义、分类组合、空结果、详情 404/401）；实测 10,000 条数据 EXPLAIN：无筛选/游标走 `files_uploaded_at_id_idx`，分类/分类+游标走 `files_category_uploaded_at_id_idx`（Backward index scan / ref）；API 40 次请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、深度游标 3.1ms、pageSize=100 3.5ms，全部远低于 500ms。lint/format/typecheck/build 通过。

### 3.2 流式文件读取服务（Range / HEAD）
- [x] 公共流式读取服务（供 `/content` 与 `/download` 复用）：
  - 按文件记录查 `storage_key`，磁盘 stat 获取真实大小（与 DB 大小不一致时记录告警/按实际安全处理）
  - 支持 `Range` 请求：单区间 `bytes=start-end`、`bytes=start-`、`bytes=-suffix`；非法/越界/多区间返回 `416` + `Content-Range: bytes */size`；正常返回 `206` + `Content-Range` + 准确 `Content-Length` + `Accept-Ranges: bytes`
  - 支持 `HEAD` 请求返回同等响应头无 body
  - 无 Range 返回 200 流式响应；使用 `createReadStream(path, { start, end })` + `pipeline` 背压；客户端断开时销毁读流
  - 设置 `Content-Type`（来自记录）、`X-Content-Type-Options: nosniff`、`ETag`（如基于 `id-size-mtime`）和 `Cache-Control: private, no-store`/合理缓存策略
  - 安全：所有文件响应加 `Content-Security-Policy: sandbox; default-src 'none'; style-src 'unsafe-inline'` 或等效隔离策略，避免上传的 SVG/HTML 等在同源直接打开造成 XSS；不支持预览的类型可强制 `application/octet-stream`/附件
  - 错误：记录不存在 404；磁盘缺失 404/410 并记录错误日志；流中错误销毁响应
- **完成标准**：Range（首段/中段/尾段/越界/HEAD）测试正确；大文件内存平稳；播放器可拖动。

> 2026-12-14：新增 `files/range.ts`（严格单区间 Range 解析：`bytes=start-end`、`bytes=start-`、`bytes=-suffix`，end 超长按 RFC 截断，多区间/非法/越界/0 字节带 Range 返回 unsatisfiable）、`files/content-disposition.ts`（RFC 5987 编码 + ASCII 安全回退 + 去控制字符防头注入）、`files/file-stream.service.ts`（`FileStreamService`，已加入 FilesModule providers/exports）：按 ID 查记录 → storage.statFile 取真实大小（DB 大小不一致 warn 并按磁盘实际处理；磁盘缺失 error 日志 + 404）→ 设置 nosniff、`Content-Security-Policy: sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag（id-size-mtime）、Accept-Ranges；Range 合法 206 + Content-Range + Content-Length，无 Range 200，非法 416 + Content-Range bytes */size + JSON `RANGE_NOT_SATISFIABLE`（新增错误码）；HEAD 返回同等头无 body；支持 If-None-Match 304；`pipeline(createFileReadStream, res)` 背压并在客户端断开时销毁流。验证：34 套件 163 用例通过（range 全部边界、Content-Disposition 编码、HTTP 集成 200/206/416/HEAD/304/0 字节/大小不一致/磁盘缺失/未登录 401），lint/format/typecheck/build 通过。

### 3.3 下载与内联内容接口
- [x] `GET /api/files/:id/content`（登录）：用于预览的内联流式响应，复用 3.2；按分类决定是否 inline（仅 PDF/图片/视频/音频可内联；其他类型按附件或安全头处理）
- [x] `GET /api/files/:id/download`（登录）：附件下载，复用 3.2；`Content-Disposition` 正确编码中文与特殊字符：`filename="ascii-fallback"; filename*=UTF-8''<encodeURIComponent(originalName)>`，防止响应头注入
- [x] 两个接口均强制服务端登录校验；直链未登录返回 401（前端由路由/拦截器跳登录）
- [x] 集成测试：下载内容与原文件哈希一致、中文文件名正确、大小一致；Range 下载；未登录 401
- **完成标准**：下载流式、支持 Range、文件名/内容完全还原。

> 2026-12-14：`FilesController` 增加 `GET /api/files/:id/content` 与 `GET /api/files/:id/download`（复用 `FileStreamService`）：`/content` 仅 PDF/IMAGE/VIDEO/AUDIO（含 SVG，CSP sandbox 防护）内联 `inline` + 原 MIME，其余类别强制 `attachment` + `application/octet-stream`；`/download` 始终 `attachment` + 原 MIME，`Content-Disposition` 使用 `buildContentDisposition("attachment", originalName)`（ASCII 回退 + RFC 5987 UTF-8 编码中文/特殊字符，去控制字符防注入）；均支持 Range/HEAD/ETag；`FilesService.getFileRecord` 供详情/内容/下载复用。验证：35 套件 168 用例通过（PDF/图片/SVG/视频/音频 inline 与安全头、视频 Range 206/416、非预览类型强制附件 octet-stream、下载内容/大小/SHA-256 一致、中文文件名编码、Range/HEAD 下载、未登录 401/非法与不存在 404/磁盘缺失 404），lint/format/typecheck/build 通过。

### 3.4 文件删除接口
- [x] `DELETE /api/files/:id`（登录，超管/子管理员均可删任意文件）：
  - 查找文件记录，删除数据库记录（事务/原子操作，避免并发重复删除出错）
  - 提交后删除磁盘原始文件；磁盘删除失败记录日志并由清理策略兜底（数据库记录已删，列表/预览/下载立即不可访问）
  - 返回成功（204 或统一成功体）；不存在返回 404
- [x] 删除后原 `/content`、`/download`、详情接口立即 404
- [x] 集成测试：删除后列表/搜索消失、磁盘文件被清理、访问地址失效
- **完成标准**：删除行为符合 3.7 需求。

> 2026-12-14：新增 `DELETE /api/files/:id`（需登录，超管/子管理员均可删除任意文件，204）：`FilesService.remove` 先查记录（不合法/不存在 404），`deleteMany({ id })` 原子删除（并发重复删除仅一个 204 其余 404），DB 删除成功后调用 `storage.deleteFile` 清理磁盘；磁盘已缺失记 warn、删除磁盘失败记 warn 日志不阻断（DB 已删访问立即 404）；同步在清理任务增加 `cleanupOrphanFiles` 步骤与 `StorageService.listStoredFiles(limit)`：扫描 `files/` 下文件，删除无 DB 记录且 mtime 超过 `MERGE_STALE_MINUTES` 的孤儿最终文件（单次最多 5000，记入 `CleanupStats.orphanFiles`）。验证：36 套件 173 用例通过（删除 204/DB+磁盘清理/详情内容下载列表搜索全部 404/重复 404/非法 ID 404/匿名 401/子管理员删他人文件/超管删除/磁盘缺失仍可删/并发删除 204+404/孤儿最终文件清理仅删旧文件），lint/format/typecheck/build 通过。

### 3.5 后端文件模块测试
- [x] 覆盖所有文件接口的未登录 401、角色权限、404、参数校验
- [x] Range/HEAD/下载文件名/中文/大文件流式测试
- [x] 删除与访问失效测试
- **完成标准**：文件模块自动化测试通过。

> 2026-12-14：新增 2MB 较大文件流式下载/Range 尾段与中段/HEAD 测试；阶段 3 后端文件模块测试汇总（36 套件 174 用例全部通过）：未登录 401 覆盖列表/详情/content/download/delete；角色权限：文件接口对子管理员与超管均开放（所有文件测试使用 SUB_ADMIN，删除测试另覆盖超管删除他人文件），管理员管理接口仅超管（子管理员 403 已测）；404 覆盖非法/不存在 ID 与磁盘缺失；参数校验覆盖分页/keyword/category/cursor/未知 query 中文错误；Range/HEAD/下载中文文件名/SHA-256/2MB 流式读取与删除后访问失效均通过。lint/format/typecheck/build 通过。

---

## 阶段 4：前端基础与账号界面

### 4.1 前端工程初始化
- [x] Vite + Vue 3 + TypeScript strict + Element Plus + Pinia + Vue Router + Axios；配置 ESLint/Prettier
- [x] Element Plus 中文 locale；基础全局样式、PC 端布局规范
- [x] Vite 开发代理：`/api` → 后端地址（支持环境变量覆盖），确保开发时 Cookie 同源
- [x] 引入 `pdfjs-dist`、`hash-wasm` 依赖；规划 Worker 构建方式
- [x] 生产构建约定：NestJS 托管 `web/dist`（`ServeStatic`/SPA fallback，排除 `/api`），或将前端作为静态文件由统一服务启动；与 README 启动方式一致
- **完成标准**：`npm run dev` 可打开前端页面并代理访问 `/api/health`；`npm run build` 成功。

> 2026-12-14：初始化 `web/`：Vue 3.5.47 + Vite 7.3.8 + TypeScript 5.9 strict + Element Plus 2.14.9（`zh-cn` locale 全量引入）+ Pinia 3.0.4 + Vue Router 4.6.5 + Axios 1.22 + pdfjs-dist 6.5.438 + hash-wasm 4.13.0；ESLint 9 flat config（typescript-eslint + eslint-plugin-vue + prettier）、Prettier、Vitest 5.1.2 + @vue/test-utils + jsdom；`vite.config.ts` 开发服务器 127.0.0.1:5173、`/api` 代理到 `VITE_API_TARGET`（默认 http://127.0.0.1:3000）；全局样式与 Element Plus 中文 locale；根脚本已补 `dev`（concurrently 并行 server+web）、`build`、`start`、`lint`、`format:check`、`typecheck`、`test`；NestJS 通过 `@nestjs/serve-static@5.0.5` 在生产构建存在 `web/dist/index.html` 时托管前端（`ServeStaticModule` `exclude: ["/api", "/api/*path"]`，SPA fallback，不暴露 data/）。验证：`npm run lint/format:check/typecheck/test/build` 通过；实测 `npm run dev` 页面 200 且 `http://127.0.0.1:5173/api/health` 代理返回 200；生产构建后 Nest 服务 `/` 与 `/files/...` 返回 index.html、`/api/health` JSON、`/api/not-exists` 统一 404；`npm run build` 成功。

### 4.2 请求层与全局状态
- [x] Axios 实例：`baseURL: '/api'`、`withCredentials: true`、超时设置、统一错误处理（解析 `{ code, message }`、消息提示去重）
- [x] 401 统一处理：清除用户状态并跳转登录页（携带当前路径作为登录后回跳）
- [x] Pinia 用户 store：`user`、`isSuperAdmin`、`fetchMe()`、`logout()`
- [x] Pinia 配置 store：启动拉取 `/api/config/public` 并缓存（文件大小上限、分片配置等）
- [x] 通用工具：日期本地化格式化、文件大小 KB/MB/GB 格式化、文件类型图标/标签映射、确认弹窗封装
- **完成标准**：请求错误有统一中文提示；登录过期自动跳登录；配置可被各页面读取。

> 2026-12-14：新增 `web/src/types.ts`（UserRole/FileCategory/PublicUser/PublicConfig/FileItem/AdminUserItem/UploadInitResponse 等）、`api/http.ts`（Axios 实例 baseURL `/api`、withCredentials、timeout 30s；响应拦截器解析 `{code,message,details}` 为 `ApiError`，网络/超时中文提示，`ElMessage grouping` 去重，401 调用可注入 `setUnauthorizedHandler` 统一处理，`skipErrorToast`/`skipAuthRedirect` 可关闭；导出 get/post/put/patch/del/isApiError/getErrorMessage）、`api/auth.ts`/`api/config.ts`/`api/admins.ts`；`stores/user.ts`（user/loading/isLoggedIn/isSuperAdmin/setUser/reset/fetchMe/login/logout）、`stores/config.ts`（load(force) 缓存+并发共享请求+reset）；`utils/date.ts`、`utils/file.ts`（分类标签与筛选项、1024 进制大小格式化）、`utils/confirm.ts`（统一确认/删除二次确认）；`main.ts` 接入 Pinia、预加载公共配置、注册 401 处理器（清用户状态并按当前路径 redirect 跳登录，4.3 接 router 后改为 router 导航）；Avatar App.vue 占位页保留。验证：web lint/typecheck/build 通过；Vitest 4 文件 9 用例通过（date/file 工具、config store 缓存/并发/强制刷新、http 错误映射/401 处理器/跳过选项/网络与超时中文提示）。

### 4.3 路由与路由守卫
- [x] 路由规划：`/setup`、`/login`、`/files`（首页重定向）、`/files/:id/preview`、`/admins`、404
- [x] 全局前置守卫逻辑：
  - 拉取/缓存 `setup/status`：未初始化 → 非 `/setup` 全部重定向 `/setup`
  - 已初始化访问 `/setup` → 重定向 `/login`（已登录则 `/files`）
  - 业务路由校验登录态（首次 `fetchMe`）；未登录 → `/login?redirect=...`
  - `/admins` 仅超级管理员可进，子管理员访问显示无权限/跳转
- [x] 已登录访问 `/login` 重定向 `/files`
- **完成标准**：初始化前后、登录前后、子管理员访问管理页的跳转逻辑全部正确。

> 2026-12-14：新增 `stores/setup.ts`（setup 状态缓存+并发共享 ensure/setInitialized/reset）、`router/guards.ts`（`routes` 与 `installRouteGuards`）、`router/index.ts`（createAppRouter + createWebHistory 默认 router）、占位视图 Setup/Login/Files/Preview/Admins/NotFound 与 `layouts/MainLayout.vue`；路由：`/setup`、`/login`、`/`→`/files`、`/files`、`/files/:id/preview`、`/admins`（meta.requiresSuperAdmin）、`/:pathMatch(.*)*` 404。守卫逻辑：拉取/缓存 setup/status（失败提示并阻止）→ 未初始化非 /setup 全部重定向 /setup → 已初始化访问 /setup 按登录态跳 /files 或 /login → /login 已登录跳 /files → 404 匿名可访问 → 业务路由首次 fetchMe（userStore.checked 避免重复请求）未登录跳 `/login?redirect=<fullPath>` → /admins 子管理员提示无权限跳 /files。`App.vue` 改 `<router-view/>`；`main.ts` 接入 router 并将 401 处理器改为 router.replace 跳登录携带 redirect。验证：web lint/typecheck/build 通过；Vitest 5 文件 15 用例（新增 guard.spec 6 用例覆盖初始化前后、登录前后、子管理员访问管理页、404、状态接口失败）。

### 4.4 首次初始化页面
- [x] 表单：用户名、密码、确认密码（可选显示名称），前端校验与后端规则一致
- [x] 提交 `POST /api/setup/init`；成功自动登录并进入 `/files`；若返回 409 提示并跳转登录
- [x] 错误提示明确、提交按钮 loading 防重复提交
- **完成标准**：首次访问自动进入初始化页，创建成功后可直接进入系统。

> 2026-12-14：实现 `web/src/views/SetupView.vue`：居中卡片表单（用户名、密码、确认密码、可选显示名称），前端校验规则与后端一致（用户名 trim 后 3-32 位字母数字下划线连字符；密码按 Unicode 码点数 6-128 且禁止全空白、不 trim；确认密码一致；显示名称 ≤50）；`@keyup.enter` 与按钮 loading 防重复提交；`setupInit` 调用配置 skipErrorToast，组件内展示错误 alert；409 `SETUP_ALREADY_DONE` 时标记已初始化并跳转 `/login`；成功后设置 userStore 用户、setupStore.setInitialized(true) 并 `router.replace("/files")`。验证：web lint/typecheck/build 通过。

### 4.5 登录、退出与修改本人密码
- [x] 登录页：用户名/密码、回车提交、loading；失败展示统一错误「用户名或密码错误」；成功后更新用户状态并按 `redirect` 回跳
- [x] 主布局 Header：系统名称、当前用户名/角色展示、菜单（文件管理、管理员管理仅超管可见）、用户下拉（修改密码、退出登录）
- [x] 退出登录调用 `POST /api/auth/logout`，清状态并回登录页
- [x] 修改密码弹窗：原密码、新密码、确认密码；校验规则；成功后提示（当前会话保留）；401 跳登录
- **完成标准**：登录/退出/改密全流程可用，刷新页面登录态保持（Cookie）。

> 2026-12-14：实现 `LoginView.vue`（用户名/密码表单、非空校验、回车提交、loading、失败 inline 展示统一错误「用户名或密码错误」、成功按安全校验后的 `redirect` 回跳否则 `/files`，`resolveSafeRedirect` 工具拒绝外部/协议相对/登录初始化路径）；`MainLayout.vue`（Header 系统名、菜单文件管理/管理员管理仅超管可见、角色标签、当前用户名、账号操作下拉修改密码/退出登录、`ChangePasswordDialog`）；`ChangePasswordDialog.vue`（原密码/新密码/确认密码校验与后端一致，成功提示保留当前会话，原密码错误等 inline 展示，`changePassword` api 设 skipErrorToast 防重复提示）；`userStore.logout` 调接口并始终清本地后 `router.replace("/login")`。验证：web lint/typecheck/build 通过；navigation 工具单测通过（累计 6 测试文件 17+ 用例）。

### 4.6 子管理员管理页面
- [x] 列表：用户名、显示名称、状态标签、创建时间、操作列；加载态/空状态
- [x] 创建弹窗：用户名、初始密码、显示名称；唯一冲突 409 错误展示
- [x] 启用/停用（带确认）、重置密码（弹窗输入新密码）、删除（二次确认并提示文件保留/不可恢复）
- [x] 重名/错误输入校验；操作后刷新列表
- **完成标准**：超管可完成子管理员全生命周期管理；子管理员菜单不可见且直接访问被拒。

> 2026-12-14：实现 `web/src/views/AdminsView.vue`：表格列用户名/显示名称/状态标签（启用 success/停用 info）/创建时间（formatDateTime）/操作列；v-loading、el-empty 空状态、加载失败 alert+重新加载；创建弹窗（用户名/初始密码/显示名称校验与后端一致、409 重名 inline 错误，`createAdmin` 设 skipErrorToast）；启用/停用带确认弹窗（说明停用后会话失效）；重置密码弹窗（新密码+确认校验，`resetAdminPassword` 设 skipErrorToast，说明历史会话失效）；删除二次确认明确提示账号不可恢复、历史文件保留原用户名；操作成功后刷新列表。验证：web lint/typecheck/build 通过；子管理员菜单隐藏与直接访问 403/重定向由守卫与后端 RolesGuard 测试覆盖。

### 4.7 前端基础测试
- [x] 工具函数单测（大小格式化、日期、文件名处理等）
- [x] `npm run lint`、`npm run build` 通过
- [x] 手工验证守卫与账号流程
- **完成标准**：构建与检查无错误。

> 2026-12-14：前端基础测试与验收：Vitest 6 个测试文件 17 用例通过（utils/date 2、utils/file 2、utils/navigation 2、stores/config 2、api/http 3、router/guard 6）；根 `npm run lint`、`format:check`、`typecheck`（server tsc + web vue-tsc）、`test`（server 174 + web 17）、`build`（Nest+web）全部通过。浏览器实测（zCode 内置浏览器 + 测试库）：访问 `/` 未初始化重定向 `/setup` → 填表创建超管自动登录进入 `/files` → 顶部菜单（文件管理/管理员管理）、角色「超级管理员」显示正常 → 管理员管理页创建子管理员 `e2e_sub` 列表刷新成功 → 账号操作下拉退出登录跳 `/login` → 子管理员登录后菜单仅「文件管理」且角色「子管理员」→ 直接访问 `/admins` 被守卫重定向 `/files` 并提示「没有权限访问该页面」。全链路正常。

---

## 阶段 5：文件列表与分片上传（前端）

### 5.1 文件列表页面
- [x] 表格列：文件名（类型图标+名称，过长省略并有 title）、类型、大小（自动 KB/MB/GB）、上传人、上传时间、操作（预览/下载/删除）
- [x] 分页：每页条数取配置（默认 20），采用游标分页；实现上一页/下一页与当前页状态（游标栈），筛选/搜索变化时重置
- [x] 搜索：文件名关键字输入防抖（约 300ms）；类型筛选下拉：全部/PDF/Word/Excel/PPT/图片/视频/音频/其他；搜索与筛选组合生效；请求竞态处理（丢弃过期响应）
- [x] 空状态提示（无数据 vs 无搜索结果）；加载态；错误重试
- [x] 列表状态同步到 URL query（搜索词、分类、游标），从预览页返回时保留现场
- [x] 上传成功后立即刷新/插入列表（与上传队列事件联动）
- [x] 下载：通过同源受鉴权地址 `/api/files/:id/download` 触发浏览器下载（保留中文文件名；大文件不经过内存 blob）
- [x] 删除入口：调用统一删除确认流程（见阶段 6）
- **完成标准**：列表、排序、分页、搜索、筛选、空状态全部符合 3.4。

> 2026-12-14：新增 `web/src/api/files.ts`（listFiles/getFile/deleteFile/getFileContentUrl/getFileDownloadUrl）；实现 `FilesView.vue`：列（类型徽标+文件名省略 title/类型标签/大小 formatFileSize/上传人/上传时间 formatDateTime/操作 预览·下载·删除）；游标分页（pageSize 取 config，游标栈支持上一页/下一页与页码显示）；搜索输入 300ms 防抖、类型下拉筛选（含全部）、组合生效；请求序号竞态丢弃过期响应；加载态 v-loading、错误重试 alert、空状态区分无数据「暂无文件」与无匹配「没有找到匹配的文件」+清除筛选；状态同步 URL query（keyword/category/cursor/cursors 游标栈），刷新或从预览页返回可恢复现场；下载使用同源 `/api/files/:id/download`（window.location，不经过 blob）；删除走 confirmDeleteFile 二次确认+deleteFile+成功后刷新（当前页删空自动上一页）；点击文件名/预览进入 `/files/:id/preview`。验证：web lint/typecheck/test(17)/build 通过。

### 5.2 上传队列与任务状态机（Pinia）
- [x] 建立全局 `uploadStore`（在布局层常驻，路由切换不丢失上传）：任务列表、并发调度（默认同时 3 个文件，取配置）
- [x] 任务状态：`waiting` / `hashing`（指纹计算）/ `uploading` / `paused` / `merging` / `success` / `error`；错误记录原因
- [x] 任务字段：原始 File 引用、文件名、大小、`fingerprint`、`fileHash`、`sessionId`、`chunkSize`、`totalChunks`、`uploadedChunks: Set<number>`、进度、错误信息、AbortController、重试计数
- [x] 队列调度：按等待顺序启动，单个完成/失败/取消后自动启动下一个；最多 `UPLOAD_MAX_FILES` 个同时执行
- [x] 重复选择相同文件时的处理：与当前任务同指纹且进行中则复用/提示，已成功后再选则作为新文件上传（不做秒传）
- [x] 任务完成/失败事件通知文件列表刷新；成功任务保留展示最终文件名（含自动重命名结果）
- **完成标准**：状态流转清晰无死锁；并发数限制生效。

> 2026-12-14：新增 `web/src/stores/upload.ts` Pinia 上传队列：`UploadTask` 全部字段（id/file(原始 File 经 markRaw)/fileName/size/lastModified/status/hashProgress/fingerprint/fileHash/sessionId/chunkSize/totalChunks/uploadedChunks/uploadedBytes/progress/errorMessage/retryCount/finalName/resumedSkipped/createdAt）；状态 waiting/hashing/uploading/paused/merging/success/error；`addFiles` 校验大小上限（配置 maxFileSize，超限返回 rejected 含文件名与中文原因）、文件名非空、同名同大小同 lastModified 且进行中（waiting/hashing/uploading/paused/merging）去重拒绝，成功后再次选择作为新任务；`schedule()` 按 config.uploadMaxFiles（默认3）并发调度等待任务，runTask finally 释放槽位继续调度并维护 running Map；提供 `pauseTask/resumeTask/retryTask/cancelTask/removeTask/clearCompleted`、`completedVersion`/`lastCompletedFile` 供列表刷新；5.4 执行流程一并接入（见 5.4 记录）。

### 5.3 文件指纹与校验值 Web Worker
- [x] 实现 `file-hash.worker.ts`：
  - 增量计算整文件 SHA-256（`hash-wasm` `createSHA256`），按块（如 8MB）读取 `file.slice()`，实时上报进度；不阻塞主线程、不整文件读入内存
  - 按约定公式生成文件指纹（元数据 + fileHash），返回 `fileHash` 与 `fingerprint`
  - 提供取消机制（中止计算/terminate worker），支持任务取消
  - 计算分片 MD5 的 Worker 能力（或独立 worker 池），供上传分片时使用，避免主线程卡顿
- [x] 主线程封装：Promise 化调用、进度回调、取消、Worker 异常处理与重建
- [x] 大文件（≥1GB）验证：页面交互不卡顿，计算中有明确进度/可取消
- **完成标准**：同一文件指纹稳定一致；文件变化（大小/修改时间/内容变化）后指纹变化；Worker 无内存泄漏。

> 2026-12-14：新增 `workers/hash-protocol.ts`（Worker 请求/响应协议）、`workers/hash-core.ts`（`computeFileHashAndFingerprint`：hash-wasm `createSHA256` 增量按 8MB slice 读取并上报进度、可取消，按约定公式 `sha256(fileName + "\n" + size + "\n" + lastModified + "\n" + fileHash)` 生成指纹；`computeBlobMd5` 用 `createMD5` 计算分片 MD5）、`workers/file-hash.worker.ts`（独立 Worker 处理 hash-file/hash-md5/cancel，支持并发请求 id 与取消标记）、`utils/file-hash.ts`（主线程封装：单例 Worker 懒创建、Promise 化、进度回调、AbortSignal 取消发送 cancel 并 reject AbortError、onerror 拒绝所有任务并 terminate 重建）、`utils/abort.ts`（AbortError/sleepWithAbort）；`workers/hash-core.spec.ts` 5 用例验证 SHA-256/指纹稳定性/内容与元数据变化指纹变化/0 字节空哈希/分块进度与取消/MD5 与 Node crypto 一致。

### 5.4 分片上传状态机与断点续传
- [x] 单任务执行流程：
  1. 计算指纹（`hashing` 状态，显示进度）
  2. `POST /api/uploads/init`：保存 `sessionId`、`chunkSize`、`totalChunks`、`uploadedChunks`，计算缺失分片；若为续传显示「已跳过 N 个已完成分片」；若 `totalChunks === 0` 直接进入合并
  3. 分片调度：仅上传缺失分片，块内并发默认 3（取配置）；每片 `file.slice(start, end)` → Worker 计算 MD5 → `PUT /chunks/:index`（原始二进制 + `X-Chunk-MD5`）
  4. 单片失败自动重试默认 3 次（指数退避，如 500ms/1s/2s），不影响其他分片和已完成分片；重试耗尽任务置 `error`
  5. 进度按「已成功分片字节数 / 总大小」实时计算，节流更新 UI
  6. 全部分片成功后置 `merging`，调用 `POST /complete`；若返回缺失/损坏分片列表，将对应分片从已完成集合移除并补传后再次 complete（有限次数）；整文件哈希不符等错误给出明确提示
  7. 成功：更新最终文件名，刷新列表，保留成功记录；失败：显示错误原因与「重试」按钮
- [x] 暂停：停止调度新分片并 abort 在途请求，状态 `paused`；继续时重新查询/init 对齐服务端实际缺失分片并续传
- [x] 取消：abort 全部请求、调用 `DELETE /uploads/:sessionId`、清理本地任务
- [x] 手动重试：从缺失分片继续；若会话过期/取消，自动或提示重新 init
- [x] 断网/网络恢复：失败分片自动重试；彻底失败可手动重试
- [x] 页面刷新/关闭后重新选择同一文件：重新计算指纹后 `init` 返回已完成分片并跳过（与后端联调验证）
- [x] 刷新/关闭页面时若有进行中任务给出 `beforeunload` 提示
- [x] 边界处理：0 字节文件、恰好整分片倍数、最后一片大小、中文/特殊文件名、超限文件前置拒绝
- **完成标准**：暂停/继续/取消/失败重试/刷新后续传/服务重启后续传均按需求工作且不重复上传已完成分片。

> 2026-12-14：`UploadStore` 完整执行流程：hashing（计算指纹+进度）→ initUpload 对齐服务端会话（每次启动/恢复/重试都调用 init，返回 uploadedChunks/missingChunks/status；续传记录 resumedSkipped 数量）→ uploading（分片并发 config.uploadChunkConcurrency 默认 3，仅上传 missingChunks；每片在 Worker 计算 MD5 后 PUT，进度按已成功分片字节数/总大小实时更新；单片失败自动重试 config.uploadChunkRetry 默认 3 次指数退避 500ms/1s/2s，4xx 不重试；单个分片永久失败时通过 batch abort 终止同批在途请求并进入 error）→ merging（complete；若返回 UPLOAD_INCOMPLETE/CHUNK_CORRUPTED 且 details.missingChunks 非空，最多 2 次移除对应已完成分片并补传后重试 complete；FILE_HASH_MISMATCH 等显示明确错误）→ success（finalName、progress=100、completedVersion 自增）。暂停中止在途请求/哈希并保留已传分片，继续时状态回 waiting 重新 init 对齐；取消 abort 请求、移除本地任务并调用 DELETE /uploads/:sessionId；取消/暂停竞态使用 running/task 状态保护（旧 runTask 不覆盖已继续的 waiting）；0 字节文件 totalChunks=0 跳过分片直接合并；`stores/upload.spec.ts` 9 用例覆盖完整状态流转/队列并发限制/分片并发与重试/暂停继续对齐缺失分片/取消/重复与超限拒绝/0字节/complete 缺片坏片补传与哈希不符/clearCompleted（5.6 测试汇总）。

### 5.5 上传界面交互
- [x] 上传区域：点击选择（支持 `multiple` 一次多选）、拖拽文件到区域上传（处理 dragenter/over/leave/drop 样式与防冒泡）；不限制扩展名
- [x] 选择前检查每个文件大小 ≤ 配置上限，超限给出明确文件名与提示且不加入队列
- [x] 全局上传面板/抽屉（可折叠）：展示每个任务的图标、名称、大小、状态、进度条、百分比、已传/总大小、错误原因
- [x] 每个任务操作按钮按状态显示：暂停/继续/取消/重试/移除；支持清理已完成任务
- [x] 合并中、成功、失败有明确状态反馈（Toast + 列表项）；成功后文件立即出现在列表
- [x] 布局层挂载上传管理器，切换页面任务不中断
- **完成标准**：单个、批量、拖拽上传体验完整，状态与操作与 3.3.1 一致。

> 2026-12-14：新增 `UploadDropZone.vue`（点击打开隐藏 `<input type=file multiple>`、dragenter/dragover/dragleave/drop 防冒泡与高亮样式、键盘 Enter/Space 可选文件；不限制扩展名；通过 `uploadStore.addFiles` 校验，超限/重复逐文件 ElMessage.warning 文件名+原因且不入队；同一文件可再次选择，重置 input.value）；新增 `UploadPanel.vue`（Header 内「上传队列」按钮带 el-badge 活动数 + el-drawer 抽屉；任务项类型徽标/文件名/大小/状态/百分比/进度条/已传·总大小/续传跳过分片数/错误原因/重命名后最终文件名与原文件名；操作按钮按状态显示：hashing/uploading 暂停·取消、paused 继续·取消、waiting 取消、merging 取消、error 重试·移除、success 移除；「清除已完成」按钮；通过 watch 检测状态跃迁弹出 Toast：合并中 info、成功 success（含重命名提示）、失败 error，列表项同步展示）；MainLayout Header 挂载 UploadPanel（常驻，路由切换不中断）；FilesView 挂载 UploadDropZone 并 watch `uploadStore.completedVersion` 自动刷新列表；`utils/file.ts` 增加 `extractExtension/categoryFromFileName`。验证：web lint/typecheck/test(31)/build 通过；浏览器实测拖拽上传 5MB+1 字节多分片文件成功，最终磁盘文件 sha256 与浏览器生成内容一致，任务抽屉显示进度/状态/操作，列表立即刷新，删除二次确认及删除后列表更新正常。

### 5.6 前端上传测试
- [x] 单测（Vitest）：状态机转换、并发队列、进度计算、重试逻辑（mock API 与 Worker）
- [x] 手工/联调测试：小文件、多文件、拖拽、暂停继续、断网重试、取消清理、刷新后重选续传、超限拒绝、同名重命名、0 字节文件
- **完成标准**：核心上传流程全部可用且错误可恢复。

> 2026-12-14：`web/src/stores/upload.spec.ts` 9 用例（mock API 与哈希模块）覆盖：完整状态流转 hashing→uploading→merging→success 与进度/最终文件名/完成版本通知；队列并发上限 uploadMaxFiles=1 时等待任务顺序启动；分片并发上限与单分片失败指数退避重试成功、4xx 永久失败进入 error；暂停/继续（重新 init 对齐服务端已有分片、只补传缺失分片、resumedSkipped 记录）；取消中止请求/调用 DELETE 会话/移除本地任务；重复选择进行中拒绝、成功后同文件可新上传；超限拒绝且 0 字节直接合并；complete 缺片/坏片自动补传重试与 FILE_HASH_MISMATCH 错误提示；clearCompleted 仅移除成功任务。`workers/hash-core.spec.ts` 5 用例覆盖 SHA-256/指纹公式稳定性/元数据变化/空文件/分块进度与取消/MD5 一致。浏览器联调：拖拽 5MB+1 字节多分片文件上传成功、任务面板与 Toast、列表刷新、删除确认与删除后列表更新；最终文件内容 sha256 与源一致。web 共 8 套件 31 用例全部通过；阶段 5 完成。

---

## 阶段 6：文件预览、下载与删除（前端）

### 6.1 预览页面框架
- [x] 路由 `/files/:id/preview` 需要登录；进入时请求 `GET /api/files/:id`，加载中/404（已删除或不存在）状态处理
- [x] 顶部信息区：文件名、类型、大小、上传人、上传时间；操作：下载源文件、删除（带确认）、关闭/返回列表
- [x] 按分类渲染对应预览组件；不支持预览类型展示信息卡 + 下载入口 + 提示文案
- [x] 预览加载失败统一兜底提示「无法预览，请下载查看」并给下载按钮
- **完成标准**：预览页信息完整，返回/关闭回到列表并保留原筛选现场（若从列表进入）。

> 2026-12-14：实现 `web/src/views/PreviewView.vue`：`/files/:id/preview` 通过 `getFile` 加载（loading 骨架/404 或加载失败 el-result + 返回列表）；顶部信息区展示返回按钮、类型标签、文件名、上传人、上传时间、类型；操作「下载源文件」（`utils/download.ts` `downloadFile` 同源 `/api/files/:id/download`）与「删除」（`confirmDeleteFile` 二次确认 → `deleteFile` → 成功提示 → `goBackToList`：history.back 为 `/files` 则 `router.back()` 保留列表 query 现场，否则 `router.push("/files")`）；按 category 分发 PdfPreview/ImagePreview/MediaPreview/UnsupportedPreview；`watch(route.params.id)` 支持同路由切换文件；`utils/download.ts` 新增。浏览器实测：从带 keyword query 的列表进入预览点返回，列表 URL query 与搜索结果保留；预览页删除确认后返回 /files 且文件从列表消失。

### 6.2 PDF 预览
- [x] 集成 `pdfjs-dist`：配置 worker（Vite 适配），加载 `/api/files/:id/content`（同源 Cookie 鉴权，利用服务端 Range 按需加载）
- [x] 页面渲染按需/懒加载（IntersectionObserver 或分页渲染 + 虚拟化），大 PDF 不一次性渲染/加载全部页
- [x] 工具栏：上一页/下一页、页码输入/总页数、放大/缩小/适应宽度、全屏
- [x] 加载进度/错误处理（损坏、加密 PDF 给出提示与下载引导）；离开页面释放 pdf.js 资源
- **完成标准**：翻页、缩放、全屏可用；大 PDF 首屏加载快、Range 请求正常。

> 2026-12-14：实现 `PdfPreview.vue`：`pdfjs-dist@6.5.438` + Vite `?url` 引入 `pdf.worker.min.mjs` 配置 `GlobalWorkerOptions.workerSrc`；`getDocument({ url: /api/files/:id/content, withCredentials: true })` 利用服务端 Range 加载；工具栏上一页/下一页/页码输入/总页数/缩小/放大/适应宽度/全屏；仅渲染当前页（分页懒渲染，不一次性渲染全部页）；canvas 按 devicePixelRatio 输出清晰渲染、适应宽度根据容器宽度计算 scale；加载进度通过 onProgress 进度条；加密 PDF（PasswordException）与损坏/解析失败分别给出中文提示 + 下载引导；离开页面取消渲染任务并 destroy loadingTask。浏览器实测预览文档.pdf 成功渲染 canvas（900×600）且工具栏可用。

### 6.3 图片预览
- [x] 支持 jpg/jpeg/png/gif/webp/bmp/svg；使用 `<img>` 加载 `/content`（避免 SVG 脚本执行风险）
- [x] 自适应显示；放大/缩小/重置缩放；全屏查看；加载失败提示并引导下载
- **完成标准**：各图片格式正常显示，缩放与全屏可用。

> 2026-12-14：实现 `ImagePreview.vue`：支持 jpg/jpeg/png/gif/webp/bmp/svg 通过 `<img :src="/api/files/:id/content">` 展示（SVG 不使用 innerHTML/v-html，避免脚本执行）；自适应显示（max-width/max-height）、缩小/重置缩放/放大（25%-500% 宽度缩放、舞台可滚动）、全屏（Fullscreen API + fullscreenchange 同步）、加载中 v-loading、加载失败 `PreviewFallback` 提示「图片加载失败，无法预览，请下载查看」+ 下载按钮。浏览器实测 PNG 与 SVG 均正确加载（naturalWidth 320×200 / 200×120）。

### 6.4 视频与音频预览
- [x] 视频：HTML5 `<video controls preload="metadata">`，src 指向 `/content`；支持播放/暂停、拖动进度、音量、全屏（原生控件）；依赖服务端 Range 实现边下边播与拖动定位
- [x] 音频：HTML5 `<audio controls>`，播放/暂停、进度、音量
- [x] 监听 `error` 事件：浏览器不支持格式/编码失败时展示「当前格式无法在线预览，请下载查看」+ 下载按钮
- [x] 元数据加载中状态；离开页面暂停并释放资源
- **完成标准**：mp4/webm 等可播放且拖动正常；mp3/wav/m4a 可播放；不支持格式有明确提示。

> 2026-12-14：实现 `MediaPreview.vue`：视频使用 `<video controls preload="metadata" :src="/api/files/:id/content">`、音频使用 `<audio controls preload="metadata">`，依赖服务端 Range 边下边播/拖动；未加载完成显示「正在加载媒体信息...」；`error` 事件显示 `PreviewFallback`「当前格式无法在线预览，请下载查看」+ 下载按钮；离开页面 pause + 移除 src + load 释放资源。浏览器实测 WAV（duration 1s, readyState 4）与 MP4（duration 2s, 320×240, readyState 4）正常加载播放。

### 6.5 不支持站内预览的类型
- [x] Word/Excel/PPT、压缩包及其他类型：展示文件信息、提示不支持在线预览、下载源文件按钮
- **完成标准**：符合 3.5 表格要求，不出现空白页。

> 2026-12-14：实现 `UnsupportedPreview.vue`：Word/Excel/PPT/OTHER 展示类型徽标、文件名、类型与格式化大小、提示「该文件类型暂不支持在线预览，请下载源文件后在本地软件中查看。」与「下载源文件」按钮；浏览器实测 DOCX 信息卡正常展示且无空白页。

### 6.6 下载与删除交互
- [x] 列表与预览页均有下载入口；下载走 `/api/files/:id/download`，保留原始中文文件名，大文件流式不占内存
- [x] 删除二次确认：弹窗明确展示文件名并提示删除后不可恢复；确认后调用 `DELETE /api/files/:id`
- [x] 删除成功：从列表移除或从预览页返回列表并刷新；搜索/筛选结果中不再出现；失败给出错误提示
- **完成标准**：下载与删除行为符合 3.6、3.7。

> 2026-12-14：列表页与预览页下载统一使用 `utils/download.ts` 的 `downloadFile(id)`（同源受鉴权 `/api/files/:id/download`，保留中文文件名，大文件流式下载）；删除统一使用 `confirmDeleteFile(originalName)` 二次确认，弹窗显示文件名与「删除后不可恢复，文件将从列表和搜索结果中移除」；列表删除成功后刷新当前页（当前页删空回退上一页），预览页删除成功后提示并返回列表（从列表进入走 router.back 保留搜索/筛选现场，否则 push /files），列表重新加载后搜索/筛选结果不再出现；失败由全局拦截器显示中文错误提示。浏览器实测：列表删除确认与删除后列表更新、预览页删除确认后返回 /files 且对应行消失。

### 6.7 前端预览/下载/删除测试
- [x] 手工验收：PDF（含大文件）、图片、视频拖动、音频、不支持类型、损坏文件；下载内容/文件名/大小一致；删除确认与地址失效
- [x] 检查各预览页在未登录/会话过期时跳转登录
- **完成标准**：验收项全部通过。

> 2026-12-14：新增 `web/src/views/PreviewView.spec.ts`（jsdom + @vue/test-utils，9 用例）：文件信息展示与 PDF 组件分发、IMAGE/VIDEO/AUDIO/WORD/OTHER 分类到正确预览组件、404 文件不存在提示、删除二次确认确认后调用 deleteFile、取消确认不调用。浏览器手工验收（测试库+临时数据目录）：PDF 文档成功渲染（pdf.js canvas 900×600，工具栏可用）、PNG/SVG 图片加载且缩放/全屏工具可用、WAV 音频与 MP4 视频均 readyState=4 且 duration/分辨率正确、DOCX 展示不支持信息卡与下载入口；带 keyword 的列表进入预览后返回保留 URL query 与搜索结果；列表与预览页删除均弹二次确认，删除后列表行消失且返回列表刷新；未登录/会话失效由全局路由守卫重定向 `/login?redirect=...`（守卫单测已覆盖 `/files/12/preview?from=list` 场景）且 content/download API 未登录返回 401（后端测试覆盖）。web 共 9 测试文件 40 用例通过。

---

## 阶段 7：安全/性能加固、验收与文档

### 7.1 安全自查清单
- [x] 所有业务与文件接口在服务端校验登录态与角色（未登录 401、越权 403）
- [x] 上传会话归属、状态、参数、校验值全部服务端校验；分片/文件磁盘路径均为服务端生成且校验根目录范围
- [x] 原始文件名不用于磁盘路径；下载响应头防注入；页面输出由 Vue 默认转义防 XSS；上传文件内容响应加 CSP sandbox 等隔离头
- [x] 密码哈希存储、日志与错误不泄露密码/令牌；Cookie httpOnly/SameSite；生产配置支持 Secure
- [x] 数据库访问全部参数化/ORM；搜索通配符转义
- [x] 初始化接口防并发重复；账号停用/删除/改密/重置后会话失效
- [x] 数据目录不被静态服务直接暴露；`.env` 不进版本库
- [x] 依赖审计（`npm audit`）与无高危问题/记录说明
- **完成标准**：逐项核对通过，形成自查结论。

> 2026-12-14 安全自查结论：① 接口鉴权：路由审计确认仅 `/api`、`/api/health`、`/api/config/public`、`/api/setup/*`、`POST /api/auth/login`、`POST /api/auth/logout` 标 `@Public()`，其余全局 SessionAuthGuard + `/api/admins` 类级 `@Roles("SUPER_ADMIN")`；上传/文件接口归属校验非本人 404（测试覆盖）。② 上传会话状态/参数/Content-Length/索引/MD5/文件哈希全部服务端校验；存储 key 由 storage-path 严格校验 UUID/index/根目录内并拒绝跨越；用户文件名仅用于展示/下载头。③ 原始文件名校验禁止 `/ \`、控制字符与 `..`；Content-Disposition 使用 ASCII 回退 + RFC 5987 编码并剔除控制字符防 CRLF；前端全站无 `v-html`/`innerHTML`（ESLint 禁 `vue/no-v-html`，grep 无匹配），Vue 默认转义；文件响应统一 CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'` + nosniff，非预览类型 /content 强制 attachment + octet-stream。④ argon2id 哈希；pino 自定义序列化不记录 body/Cookie/Authorization，redact 覆盖 password/oldPassword/newPassword/initialPassword/token/tokenHash/cookie 并有 logging.spec 捕获测试；错误响应不返回密码/哈希/令牌；Cookie 安全属性单测（httpOnly/SameSite=Lax/path、COOKIE_SECURE=true 带 Secure）。⑤ 数据库访问全部 Prisma 参数化/Prisma.sql，搜索 LIKE 使用 `ESCAPE '!'` 转义 `! % _ \` 并有测试；生产代码无 `$queryRawUnsafe`（仅测试工具常量）。⑥ 初始化通过 setup_state 行锁 + 5 并发测试；停用/删除/改密/重置后会话立即失效均有测试。⑦ 静态托管仅映射 `web/dist` 且排除 `/api`，`data/` 不在静态目录；git ls-files 确认 `.env`/`data/`/构建产物未跟踪（仅 `.env.example`）。⑧ `npm audit --omit=dev` 报告 4 个 high，均来自 Prisma 6.19.3 CLI 的 @prisma/config 传递依赖 deepmerge-ts@7.1.5 与 effect@3.21.0（devOptional，仅 migrate/generate CLI 使用；服务运行时的 @prisma/client 查询引擎不加载 @prisma/config）；修复需升级 Prisma 7 大版本，记录风险接受并在升级时跟进；`npm audit` 全量另含 dev 工具链 glob/minimatch 等 moderate 项（ESLint/Jest/测试工具，不进入运行时）。无其它高危问题。验证：server 176 用例 + web 40 用例通过。

### 7.2 性能与稳定性验证
- [x] 大文件上传（≥1GB，可加测 5GB）：分片并发上传/合并/下载过程中服务端内存平稳（不随文件大小线性增长）
- [x] 流式合并、下载、预览、视频 Range 均无整文件读入内存
- [x] 列表性能：造万级文件数据，验证分页、搜索、类型筛选 P95 ≤ 500ms，`EXPLAIN` 确认走索引
- [x] 并发验证：多用户同时上传/预览/下载互不阻塞，上传大文件不影响列表/登录响应
- [x] 稳定性：上传中断重试、服务重启续传、过期清理、异常退出/优雅退出验证
- [x] 数据库连接池参数合理，长事务/慢查询排查
- **完成标准**：性能与稳定性目标有实测记录，无明显内存泄漏或阻塞。

> 2026-12-14 实测记录（测试库 arkiv_test + 独立临时 DATA_DIR，构建产物 node dist/main.js）：① 1GB（1,073,741,824 字节，205 片 = 204×5MB + 4MB）文件经 HTTP 分片并发 3 路流式上传耗时 2.535s，流式合并耗时 2.088s，整文件流式下载耗时 0.683s；服务端 RSS 基线 115.6MB，上传峰值 222.3MB，合并峰值 223.9MB，下载峰值 225.1MB，阶段结束 RSS 222.3→223.9→225.1MB，未随文件大小线性增长（流式 pipeline/逐片读取生效）。下载 1,073,741,824 字节 sha256 与原文件 5ac3aa07...75c6f7 完全一致；Range `bytes=-1024` 与中段 1024 字节均 206 且内容逐字节一致。上传期间并发查询 `/api/files` P95=22.4ms（7 次采样），并发登录（argon2id 校验）13.5–18ms，大文件上传不明显阻塞列表/登录。② 10,000 条文件数据 EXPLAIN 使用 `files_uploaded_at_id_idx` / `files_category_uploaded_at_id_idx`，40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、游标 3.1ms、pageSize=100 3.5ms（3.1 实测）。③ 稳定性：中途断开清理重传（uploads-security）、服务重启续传（uploads-restart）、过期/孤儿清理（tasks/cleanup、cleanup-cron）、优雅退出 SIGTERM 停止接收并断开 Prisma/退出（0.5 实测 + 本次 perf 服务 kill -TERM 后进程退出）均有自动化/实测证据。④ DB 连接池默认 DB_POOL_SIZE=10 注入 Prisma connection_limit，pool_timeout=10s；事务仅短事务（setup 初始化行锁、上传分片/合并状态行锁、同名去重事务），大文件处理在事务外流式进行。结论：满足性能与稳定性目标。

### 7.3 对照需求第 5 章逐条验收
- [x] 验收 1：首次初始化 → 登录 → 退出需重登 → 未登录无法访问列表/预览/下载
- [x] 验收 2：创建子管理员、登录、改密、停用不可登、重置密码可登、删除账号后其文件仍在列表且上传人保留
- [x] 验收 3：单个/批量/拖拽上传，进度/暂停继续/失败重试，同名自动重命名，超限提示
- [x] 验收 4：大文件（≥1GB）分片上传合并成功，内容/大小一致，并发分片可用，内存平稳
- [x] 验收 5：暂停继续只传剩余分片；断网/刷新/关闭重开浏览器重选同一文件续传；重启服务后续传；完成后/取消后过期清理生效
- [x] 验收 6：列表分页倒序、搜索、类型筛选、展示信息准确
- [x] 验收 7：PDF/图片/视频预览（视频拖动 Range）、音频播放、Office/压缩包信息+下载、无法预览提示
- [x] 验收 8：下载原文件，中文名/内容/大小一致，大文件流式
- [x] 验收 9：删除二次确认；删除后列表/搜索消失、原预览/下载地址失效、磁盘清理
- [x] 验收 10：重启服务后账号/文件/元数据保留；MySQL 8 + 迁移脚本建表
- [x] 验收 11：README 按文档可完成 MySQL 准备、迁移、启动、访问
- **完成标准**：11 条全部勾选通过。

> 2026-12-14 验收记录（在干净主库 `arkiv` 上按生产构建 `npm run build && npm run start` 单端口实测，验收后已重置主库与 data/ 为空，便于用户从初始化开始验收）：① 生产浏览器访问 `/` → 未初始化重定向 `/setup` → 表单创建超管自动登录进入 `/files`；退出/登录流程在 4.7 浏览器实测通过；未登录访问 `/api/files` 与 `/api/files/1/content` 均 401（验收脚本断言）。② API 脚本实测创建子管理员→登录→改密（原密码失效、另一会话失效、新密码可登）→停用后无法登录且会话立即失效→启用→重置密码（旧密码失效新密码可登）→删除子管理员；删除前子管理员上传的文件在列表中保留，`uploaderUsername` 保留、`uploaderId` 置空。③ 生产浏览器拖拽 5MB+1 字节多分片文件上传成功（Web Worker 在构建产物下工作）并立即出现在列表；单/批量/拖拽选择、暂停/继续、失败重试、超限拒绝、去重由 upload.spec 9 用例覆盖；同名自动重命名 API 实测 `同名验收.txt` / `同名验收(1).txt`。④ 1GB 文件分片上传/合并/下载实测见 7.2：sha256 一致、RSS 峰值 225MB 平稳。⑤ 断点续传/暂停继续/刷新重选/重启续传/取消/过期清理/定时清理均通过自动化测试（upload.spec、uploads-init/chunks/session/restart、tasks/cleanup、cleanup-cron）。⑥ 列表分页倒序、搜索、类型筛选与组合由 API 验收脚本断言通过（分页无重复无遗漏、关键词「同名验收」2 条、category=PDF 正确），10k 性能测试见 3.1/7.2。⑦ 生产构建浏览器验证：PDF 渲染 canvas（1800×1200）、PNG/SVG 图片加载、WAV 音频 readyState=4 duration=1s、MP4 视频 readyState=4 320×240 duration=2s、DOCX 展示不支持卡片；视频 `Range: bytes=0-99` 返回 206 且 Content-Range 正确。⑧ 下载验收：中文文件名 RFC 5987 头正确、内容与 Content-Length 一致、Range 206 内容正确；2MB 与 1GB 流式下载测试通过。⑨ 列表与预览页删除均弹二次确认（含文件名与不可恢复提示）；API 验收删除后详情/content/download 均 404、搜索结果消失、磁盘文件已移除。⑩ 生产服务 kill -TERM 后重启：setup 状态仍为已初始化，管理员登录成功、文件列表 9 条保留、详情与 PDF 下载 200；MySQL 8 迁移表 `_prisma_migrations` 2 条记录。⑪ 按 README 步骤完成 MySQL 准备/检查、配置、安装、`npm run db:migrate`、构建、启动、访问与首次初始化。11 条全部通过。

### 7.4 README 与运行文档
- [x] 环境要求：Node.js ≥ 20、本机 MySQL 8.0（不使用 Docker）
- [x] 快速开始步骤：启动本机 MySQL 服务 → 创建数据库 `arkiv` 与应用账号 → 复制 `.env.example` 为 `.env` 并填写连接信息 → 安装依赖 → 一条命令迁移 → 一条命令启动（开发/生产分别说明）
- [x] 环境变量表（名称、说明、默认值）
- [x] 数据目录说明（files/chunks/tmp、备份注意、不要静态暴露）
- [x] 首次启动初始化超级管理员流程说明
- [x] 测试/代码检查/构建命令
- [x] 常见问题（端口冲突、MySQL 连接失败、未执行迁移、数据目录权限）
- **完成标准**：按 README 从零可跑通全部流程。

> 2026-12-14：重写 `README.md` 与更新 `.env.example`：包含环境要求（Node ≥20 LTS、本机 MySQL 8.0 不用 Docker）、快速开始（启动 MySQL → `scripts/init-mysql.sql` 创建 arkiv/arkiv_test 与账号 → 复制 `.env.example` 为 `.env` → 连通检查 → `npm install` → `npm run db:migrate` → `npm run dev` 或 `npm run build && npm run start` → 首次初始化超管）、完整环境变量表（17 项含默认值与说明）、数据目录说明（files/chunks/tmp、备份注意、不静态暴露）、首次初始化流程、测试/代码检查/构建/数据库命令（含测试库 arkiv_test 与 globalSetup 说明）、常见问题（端口冲突、MySQL 连接失败、未迁移、目录权限、测试库缺失、代理、401/Cookie Secure、大文件配置）、项目结构、Git 说明与文档索引。已按 README 流程在本地实际验证。

### 7.5 收尾检查
- [x] `.gitignore` 确认未提交 `.env`、`data/`、构建产物、测试文件
- [x] 全量 `lint`、`test`、`build` 通过
- [x] 代码中无 TODO 占位实现与调试日志；错误信息为中文且清晰
- [x] 按模块提交代码，提交信息简短精要（如 `feat: 上传会话与分片接口`、`feat: 断点续传上传面板`）
- **完成标准**：仓库干净、构建测试通过、可直接本地演示。

> 2026-12-14：收尾自查：`.gitignore` 覆盖 `.env`、`data/`、`dist/`、`node_modules/`、coverage/日志/tsbuildinfo；`git ls-files` 确认未跟踪 `.env`/`data/`/构建产物（仅 `.env.example`）；`git check-ignore` 验证 `.env`、`data`、`server/dist`、`web/dist`、`node_modules` 均被忽略。全量 `npm run lint`、`format:check`、`typecheck`、`test`（server Jest + web Vitest）、`build` 通过；代码源码无 TODO/FIXME/调试 `console.*`/占位页面，错误信息中文且统一错误体。按模块完成提交并推送至 origin/main；主库 `arkiv` 与 `data/` 已重置为空（保留迁移表与 setup_state 行），`npm run start` 或 `npm run dev` 后首次访问即进入 `/setup` 初始化页，可直接验收。

---

## 阶段 8：生产部署与运维（2026-12-17 基础设施/应用/HTTPS/本机备份已部署，首次初始化与完整验收待完成）

> 部署目标：Ubuntu 22.04 + 本机 MySQL 8.0 + Nginx + Certbot + systemd，访问地址 `https://arkiv.iwujiang.cc`。
> 完整步骤、环境盘点、实际部署记录、备份恢复、升级回滚与排障见 `docs/DEPLOYMENT.md`（1.4 为实际部署记录，第 12 章为更新后的 checklist）。
> 2026-12-17：已按文档完成服务器部署并通过 HTTPS 访问；**待用户立即在 `/setup` 创建超级管理员并完成业务验收**。

### 8.1 部署文档与交接
- [x] 生成 `docs/DEPLOYMENT.md`：服务器环境盘点与缺口、部署架构、系统/MySQL/Nginx/HTTPS/systemd 步骤、首次初始化与验收、备份恢复、日常维护、升级回滚、排障与灾难恢复
- [x] 部署后同步更新 `docs/DEPLOYMENT.md`（1.4 实际部署记录、第 12 章检查清单）、`README.md`、`AGENTS.md`、`docs/HANDOFF.md`、`TODO.md`
- **完成标准**：文档内容与当前仓库代码/服务器实际环境一致，下一次 Agent 可据此直接接手。

### 8.2 服务器基础设施准备（已执行）
- [x] 域名服务商：添加 DNS A 记录 `arkiv.iwujiang.cc → 120.76.43.51` 并验证生效
- [ ] 云控制台：确认固定公网 IP/安全组规则（用户反馈暂未放行；实际 Certbot HTTP-01 校验成功、公网 HTTP/HTTPS 可达，说明 80 实际可达；上线前复核最终仅放行 22/80/443、禁止 3000/3306；如需观察“不放行”效果可临时调整后从外部测试）
- [x] 服务器：创建 2 GB Swap、设置 UTC、安装 `mysql-server`、`nginx`、`certbot`、`python3-certbot-nginx`、`ufw`、`rsync`、`dnsutils`、`jq`
- [x] 配置 UFW（仅放行 22/80/443，默认拒绝入站），公网 3000/3306 测试不可达
- [x] 配置 MySQL 8.0（仅 127.0.0.1、UTC、utf8mb4、内存限制），创建 `arkiv` 库与 `'arkiv'@'127.0.0.1'` 最小权限账号（不使用本地开发脚本的弱密码/`*.*` 授权）
- **完成标准**：MySQL 本地可连接、端口监听与防火墙符合 `docs/DEPLOYMENT.md` 第 2–3 章。（已验证）

### 8.3 应用部署（已执行）
- [x] 创建系统用户 `arkiv`（仅运行服务）；创建 `/opt/arkiv/data` 并归属 `arkiv:arkiv`（750）；代码目录保持 root 持有可读
- [x] 创建生产 `/opt/arkiv/.env`（`NODE_ENV=production`、`COOKIE_SECURE=true`、绝对路径 `DATA_DIR`、强密码 `DATABASE_URL`，`root:arkiv` 权限 640）
- [x] 以 root 执行 `npm ci`、`npm run db:generate`、`npm run db:migrate`（2 个迁移）、`npm run build`，并确认 `server/dist`、`web/dist` 对 `arkiv` 可读
- [x] 创建并启用 `/etc/systemd/system/arkiv.service`，启动服务，本机 `/api/health` 返回 200
- **完成标准**：`systemctl is-active arkiv mysql nginx` 均为 active，应用启动日志无错误。（已验证）

### 8.4 HTTPS 与上线验收（HTTPS 已执行；初始化与完整验收待完成）
- [x] 配置 Nginx 代理片段与站点，Certbot 申请证书（Let's Encrypt，有效期至 2027-03-16），切换 HTTPS 并启用 HTTP→HTTPS 301
- [x] 验证 `certbot renew --dry-run --no-random-sleep-on-renew` 与 `certbot.timer`；已启用 `/api/auth/login` 限流（10r/m，burst 5）
- [ ] **立即**完成 `/setup` 超级管理员初始化，确认入口关闭（当前 `/api/setup/status` 为 `initialized:false`）
- [ ] 按 `docs/DEPLOYMENT.md` 6.2 完成登录/上传（含大文件与断点续传）/预览/下载/删除/账号管理/重启持久化验收；公网 3000/3306 已确认不可达
- **完成标准**：`https://arkiv.iwujiang.cc` 全流程验收通过。

### 8.5 备份、监控与维护（本机备份已执行，异机/监控待完成）
- [x] 安装 `/usr/local/sbin/arkiv-backup` 与 `arkiv-backup.timer`（每日 UTC 03:30），手动执行一次成功（`/var/backups/arkiv/20261216T173838Z/`）
- [x] 使用该备份在临时库 `arkiv_restore_test` 导入验证（7 张表、2 条迁移记录）后清理临时库，恢复演练通过
- [ ] 配置异机/对象存储备份或 ECS 自动快照，并按计划定期演练
- [ ] 配置健康检查/磁盘/内存/证书到期监控告警；可选安装 fail2ban 与 SSH 加固
- **完成标准**：备份可恢复、监控告警可用、维护清单明确。

---

## 附录 A：接口总表（实现对照）

| 模块 | 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- | --- |
| 基础 | GET | `/api/health` | 公开 | 健康检查（DB + 存储） |
| 基础 | GET | `/api/config/public` | 公开 | 前端运行时配置 |
| 初始化 | GET | `/api/setup/status` | 公开 | 是否已初始化 |
| 初始化 | POST | `/api/setup/init` | 公开（仅首次） | 创建超级管理员（可自动登录） |
| 认证 | POST | `/api/auth/login` | 公开 | 登录 |
| 认证 | POST | `/api/auth/logout` | 登录 | 退出 |
| 认证 | GET | `/api/auth/me` | 登录 | 当前用户 |
| 认证 | PUT | `/api/auth/password` | 登录 | 修改本人密码 |
| 账号 | GET | `/api/admins` | 超级管理员 | 子管理员列表 |
| 账号 | POST | `/api/admins` | 超级管理员 | 创建子管理员 |
| 账号 | PATCH | `/api/admins/:id/status` | 超级管理员 | 启用/停用 |
| 账号 | POST | `/api/admins/:id/reset-password` | 超级管理员 | 重置密码 |
| 账号 | DELETE | `/api/admins/:id` | 超级管理员 | 删除子管理员 |
| 上传 | POST | `/api/uploads/init` | 登录 | 创建/恢复上传会话 |
| 上传 | GET | `/api/uploads/:sessionId` | 登录（会话所有者） | 查询会话与缺失分片 |
| 上传 | PUT | `/api/uploads/:sessionId/chunks/:index` | 登录（会话所有者） | 上传分片（幂等） |
| 上传 | POST | `/api/uploads/:sessionId/complete` | 登录（会话所有者） | 合并完成 |
| 上传 | DELETE | `/api/uploads/:sessionId` | 登录（会话所有者） | 取消上传 |
| 文件 | GET | `/api/files` | 登录 | 列表（游标分页/搜索/筛选） |
| 文件 | GET | `/api/files/:id` | 登录 | 文件详情 |
| 文件 | GET | `/api/files/:id/content` | 登录 | 内联流式内容（Range） |
| 文件 | GET | `/api/files/:id/download` | 登录 | 附件流式下载（Range） |
| 文件 | DELETE | `/api/files/:id` | 登录 | 删除文件 |

## 附录 B：关键边界与易错点备忘

- **分片索引与大小**：最后一片大小单独计算；0 字节文件 `totalChunks = 0`；恰好整倍数时最后一片等于 `chunkSize`。
- **幂等与并发**：分片唯一约束 `(session_id, chunk_index)`；同片并发/重传要稳定；`complete` 用条件更新防重复合并；同名文件用唯一约束 + 冲突重试去重。
- **流式处理**：上传写盘、合并读取/写入、下载、预览、Range 响应都必须用流 + 背压；任何环节不得 `readFile` 整文件；客户端 abort 要销毁流与清理临时文件。
- **Range 细节**：200/206/416 状态码、`Content-Range`、`Accept-Ranges`、`Content-Length`、`HEAD` 都要正确；单区间解析，非法回 416。
- **中文文件名下载**：`Content-Disposition` 使用 `filename*=UTF-8''...` 编码；防止头注入。
- **XSS**：`/content` 可能被直接打开（如上传的 HTML/SVG），必须加 `CSP sandbox` + `nosniff`，仅预览类型内联，或对不可预览类型强制附件/octet-stream。
- **续传一致性**：init/GET 返回实际存在的分片（校验文件存在与大小）；合并时校验每片 MD5 与整文件 SHA-256；坏片删除记录并返回缺失列表由客户端补传；本地文件变化（指纹变化）绝不误续传。
- **失败恢复**：合并失败保留分片与会话；数据库事务失败不得留半成品文件记录；进程崩溃残留的分片目录/tmp 由定时清理兜底；`MERGING` 卡死会话可恢复。
- **时间与时区**：DB 存 UTC，接口 ISO 8601，前端本地化；清理任务按同一时区比较。
- **BigInt/ID**：Prisma 的 BIGINT 需统一序列化，避免 JSON 序列化报错或精度丢失。
- **Cookie 与媒体/PDF**：`<video>`/`<audio>`/pdf.js/下载都依赖同源 Cookie，确认 Vite 代理与生产同源部署下 Cookie 自动携带。
- **刷新后的续传**：前端内存任务会丢失，靠重新选择同一文件重新计算指纹 + `init` 恢复；Worker 哈希需支持大文件分段读取与进度。
- **MySQL 排序规则**：用户名/文件名在默认 `utf8mb4_0900_ai_ci` 下不区分大小写，唯一约束与去重逻辑按此保持一致。
