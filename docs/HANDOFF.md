# arkiv 开发交接文档

> 本文件是跨会话交接的唯一入口，用于避免长上下文幻觉。**每完成一个功能点（TODO 编号项）必须更新本文件**，并保证与代码、TODO 一致。
> 最后更新：2026-12-14 ｜ 最近完成：2.5 ｜ 下一待办：2.6

## 1. 当前进度

- 当前阶段：阶段 0（工程初始化与基础设施）
- 下一待办：**2.6 过期清理与服务重启恢复**
- 已完成功能点与提交记录（最新在上）：

| 任务 | 提交 | 验证方式 |
| --- | --- | --- |
| 2.5 会话查询与取消 | 见本提交 | 127 测试（实际缺失/取消清理/幂等/状态拒绝/归属） |
| 2.4 合并完成接口 | `73723cd` | 120 测试（0字节/整倍数/缺片/坏片/哈希不符/同名并发/并发complete/恢复） |
| 2.3 分片上传接口 | `c2ca0aa` | 107 测试（流式 MD5/幂等/冲突/并发/修复/状态拒绝） |
| 2.2 上传会话创建/恢复 | `b9bcab2` | 96 测试（init 分支/磁盘核对/并发/校验） |
| 2.1 文件元数据与命名工具 | `cbca680` | 88 测试（分类/MIME/文件名校验/同名重命名/分片计算） |
| 1.6 认证与账号测试 | `bad2267` | 81 测试（真实测试库全量 + 日志脱敏单测） |
| 1.5 子管理员账号管理 | `cce96cd` | 79 测试（401/403、CRUD、启停、重置密码、删除保留文件） |
| 1.4 登录/退出/me/修改密码 | `acce027` | 73 测试（统一登录错误/Cookie/退出幂等/改密多会话） |
| 1.3 登录会话与鉴权守卫 | `a5a04ca` | 67 测试（401/403/角色/过期/停用删除失效/会话清理） |
| 1.2 首次初始化接口 | `44a17c4` | 60 测试（含 5 并发初始化、Cookie/会话、测试库集成）+ build |
| 1.1 密码哈希与输入规则 | `30c5e55` | 55 测试（argon2id/密码与用户名规则/DTO 中文提示） |
| 0.7 启动自检与公共配置接口 | `6642ef9` | 46 测试 + 实测 4 种启动失败场景与 `/api/config/public` |
| 0.6 存储层抽象与本地磁盘实现 | `47a5ba8` | 41 测试（路径穿越/原子写/Range/清理）+ lint/typecheck/build/启动健康检查 |
| 0.5 通用后端基础设施 | `e0e9257` | 28 测试（异常过滤器/健康检查/ValidationPipe/HTTP 集成）+ 实测日志与 SIGTERM |
| 0.4 Prisma 接入与表结构迁移 | `8c6af01` | 空库 `db:migrate`×2、`db:status`、排序规则/UTC 核验、lint/typecheck/test(16)/build |
| 0.3 后端 NestJS 脚手架与配置模块 | `908da60` | lint / format:check / typecheck / test（11 用例）/ build / 启动与异常配置实测 |
| 0.2 本地 MySQL 8 环境 | 见对应提交 | `bash scripts/check-mysql.sh` 输出 OK |

> 0.1 中「根脚本」一项：0.3 已补齐 server 侧转发（`dev`、`build`、`start`、`lint`、`test`、`typecheck`、`format:check`）；0.4 已补 `db:migrate`/`db:generate`/`db:migrate:dev`/`db:status`；前端并行 `dev`/web build 待 4.1，因此暂不勾选。

## 2. 每次新会话的固定流程

1. 先读：`AGENTS.md`、`需求文档.md`（按需读相关章节）、`TODO.md` 当前待办项、本文件。
2. 一次只做一个功能点（TODO 的编号项，如 0.4）。
3. 实现后自己测试（单测 / 集成测试 / 接口实测 / 启动验证），发现问题及时修复并同步文档。
4. 更新 `TODO.md`：勾选对应复选框，在完成标准下方补一行日期与验证说明。
5. 更新本文件：当前进度、已完成清单、下一待办、关键实现说明与坑。
6. 提交并推送：`git add` 相关文件 → `git commit -m "..."`（简短约定式前缀）→ `git push origin main`。不要提交 `.env`、`data/`、`node_modules/`、构建产物。

## 3. 固定环境与约定

- 工作目录：`/Users/admin/Desktop/code/arkiv`，分支 `main`，远端 `origin` = `git@github.com:xzzcy0517/arkiv.git`。
- Node.js：v24.20.0（要求 ≥ 20 LTS）；npm 11.19.0。
- 本机 MySQL 8.0.46 已启动（Homebrew `/opt/homebrew/opt/mysql@8.0`，端口 3306，root 免密本地登录）。
  - 数据库：`arkiv`（utf8mb4 / utf8mb4_0900_ai_ci / InnoDB）
  - 应用账号：`arkiv` / `arkiv_dev_password`（仅本地开发）
  - 测试数据目录：`DATA_DIR=/tmp/arkiv-test-data`（`server/src/test-setup.ts` 设置）；上传测试在 `beforeEach` 调用 `resetTestStorage(storage)` 清空；helper 在 `server/src/test-utils/{app,auth,database,storage}.ts`。
  - 初始化脚本：`scripts/init-mysql.sql`（创建 `arkiv` 与测试库 `arkiv_test`，并授予本地 `arkiv` 账号全部权限以支持 Prisma shadow DB；生产应使用最小权限账号，见 7.x）；连通性检查：`bash scripts/check-mysql.sh`
  - 测试库：`arkiv_test`；Jest 配置 `setupFiles: src/test-setup.ts`（强制 `DATABASE_URL` 指向测试库）与 `globalSetup: server/test/global-setup.js`（自动 `prisma migrate deploy`）；集成测试在 `beforeEach` 调用 `resetTestDatabase(prisma)`；Jest `maxWorkers: 1` 串行避免 DB 测试交叉污染。
  - 根目录 `.env` 已配置（被 git 忽略），示例见 `.env.example`。
- 后端依赖（NestJS 11.2.12、@nestjs/config 4.0.4、nestjs-pino 5.3.2 + pino 10、class-validator 0.15.1、class-transformer 0.5.1、cookie-parser 1.4.7、Prisma 6.19.3）；根 package.json 固定 devDependencies `typescript ~5.9.3`/`jest ^29.7.0`/`eslint ^9.39.5`，否则 npm 自动安装更新的 peer 版本会把 @nestjs/platform-express 嵌套到 server/node_modules，导致 `@nestjs/core` 的 loadPackage 找不到适配器。**不要删除这三个根 devDependencies；若依赖树异常，删除 node_modules + package-lock.json 后根目录 `npm install` 重建。**
- ORM 采用 Prisma；密码哈希采用 argon2id；认证用不透明令牌 + httpOnly Cookie `arkiv_session`，数据库只存 SHA-256。
- 所有上传走分片流程；文件与分片存放在 `DATA_DIR`（默认根目录 `./data`），不通过静态服务暴露。
- 时间存 UTC，接口输出 ISO 8601；ID 在 JSON 中输出字符串，文件大小输出 number。
- 代码注释与文档用简体中文，标识符用英文；不实现需求文档第 6 章排除项。
- 电脑防休眠：`caffeinate -dimsu -t 86400` 已在后台运行（pid 记录在 `/tmp/arkiv-caffeinate.pid`）。

## 4. 已完成实现说明

### 0.3 后端 NestJS 脚手架与配置模块

**目录与脚本**
- 根 `package.json` 脚本：`dev`（目前仅 `start:dev -w server`，4.1 接入前端后改为并行）、`build`、`start`（= server `start:prod`，需先 `build`）、`lint`、`format:check`、`typecheck`、`test`，均已实测可从根目录执行。
- `server/package.json` 脚本：`build`（`nest build`）、`start` / `start:dev` / `start:debug` / `start:prod`、`lint` / `lint:fix`、`format` / `format:check`、`typecheck`、`test` / `test:watch` / `test:cov`；Jest 配置内联在 `server/package.json`（`rootDir: src`，`*.spec.ts`）。
- 工具链配置：`server/tsconfig.json`（strict + `noFallthroughCasesInSwitch` + `forceConsistentCasingInFileNames`，CommonJS，ES2022）、`server/tsconfig.build.json`、`server/nest-cli.json`、`server/eslint.config.mjs`（typescript-eslint recommendedTypeChecked + prettier）、`server/.prettierrc`（单引号、printWidth 100、trailingComma all、LF）、`server/.prettierignore`。
- `.gitignore` 已覆盖 `node_modules/`（含嵌套）、`dist/`、`coverage/`、`*.tsbuildinfo`、`.env*`、`data/`；根 `package-lock.json` 需提交以保证依赖可复现。

**启动与 Express 配置**
- `server/src/app.setup.ts`：导出 `configureApplication(app)`，负责 `disable('x-powered-by')`、`setGlobalPrefix('api')`、`use(cookieParser())`、`use(json({ limit: '2mb' }))`、`use(urlencoded({ extended: true, limit: '2mb' }))`。main 与测试共用。
- `server/src/main.ts`：`NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false, abortOnError: false })` → `configureApplication(app)` → `app.enableShutdownHooks()` → `app.listen(config.port)`。`abortOnError: false` 避免 Nest 初始化失败时 `process.abort()` 产生 core dump，让 `bootstrap().catch` 统一输出并以退出码 1 退出。启动日志只输出端口与 `/api`，不输出任何配置值。
- 失败日志：`EnvironmentValidationError` 输出中文校验提示；其他异常消息与堆栈用正则把 `mysql://...` 整段替换为 `mysql://***`。
- `server/src/app.controller.ts`：仅提供脚手架验证用的 `GET /api` → `{ "name": "arkiv", "status": "ok" }`（非业务接口，无敏感信息）。
- `server/src/app.module.ts`：导入 `AppConfigModule` 与 `AppController`。

**配置加载与校验**
- `server/src/config/config-paths.ts`：从 `__dirname` 向上查找 `package.json` 中 `workspaces` 含 `"server"` 的目录作为 `PROJECT_ROOT`（兼容 src、dist、ts-jest）。`ENV_FILE_PATHS = [根 .env, server/.env]`，同名变量根 `.env` 优先；不开启变量展开（`expandVariables: false`）。
- `server/src/config/env.validation.ts`：`validateEnvironment(raw)` 收集全部问题后一次性抛出 `EnvironmentValidationError`；错误信息只含变量名与规则，**不回显任何配置值**（含 DATABASE_URL 中的密码）。`EnvironmentValidationError` 将 `stack` 置为 `undefined` 且将 `issues` 设为不可枚举，减少 Nest 默认异常日志重复输出。
- `server/src/config/app-config.service.ts`：`AppConfigService` 通过 `ConfigService<ValidatedEnv, true>` 暴露类型安全 getter：`nodeEnv` / `isProduction` / `port` / `logLevel` / `databaseUrl` / `dbPoolSize` / `dataDir` / `maxFileSize` / `chunkSize` / `uploadMaxFiles` / `uploadChunkConcurrency` / `uploadChunkRetry` / `authSessionTtlDays` / `cookieSecure` / `uploadSessionTtlDays` / `cleanupCron` / `mergeStaleMinutes` / `pageSize`。后续模块统一注入它，禁止直接读 `process.env`。
- `server/src/config/app-config.module.ts`：`@Global()` 模块，`ConfigModule.forRoot({ isGlobal: true, cache: true, expandVariables: false, envFilePath: ENV_FILE_PATHS, validate: validateEnvironment })`，导出 `AppConfigService`。

| 变量 | 默认值 | 校验规则/说明 |
| --- | --- | --- |
| `NODE_ENV` | `development` | `development` / `test` / `production` |
| `PORT` | `3000` | 整数 1–65535 |
| `LOG_LEVEL` | `info` | `error` / `warn` / `info` / `debug` / `verbose` |
| `DATABASE_URL` | 必填 | 合法 `mysql://` URL，须有主机与库名；报错不回显 |
| `DB_POOL_SIZE` | `10` | 整数 1–100 |
| `DATA_DIR` | `./data` | 相对路径基于 `PROJECT_ROOT` 解析为绝对路径，最终 `config.dataDir` 为绝对路径 |
| `MAX_FILE_SIZE` | `10737418240`（10GB） | 安全整数 1–`Number.MAX_SAFE_INTEGER` |
| `CHUNK_SIZE` | `5242880`（5MB） | 整数 1024（1KB）– 1073741824（1GB） |
| `UPLOAD_MAX_FILES` | `3` | 整数 1–32 |
| `UPLOAD_CHUNK_CONCURRENCY` | `3` | 整数 1–32 |
| `UPLOAD_CHUNK_RETRY` | `3` | 整数 0–10 |
| `AUTH_SESSION_TTL_DAYS` | `7` | 整数 1–365 |
| `COOKIE_SECURE` | `false` | `true` / `false`（大小写不敏感） |
| `UPLOAD_SESSION_TTL_DAYS` | `7` | 整数 1–365 |
| `CLEANUP_CRON` | `0 * * * *` | 5 段或 6 段 cron，字符合法性检查（后续 2.6 接入 `@nestjs/schedule`） |
| `MERGE_STALE_MINUTES` | `30` | 整数 1–1440 |
| `PAGE_SIZE` | `20` | 整数 1–100 |

**测试**
- `server/src/config/env.validation.spec.ts`：默认值、显式值/类型转换、相对 DATA_DIR 解析、缺少 DATABASE_URL、非法连接串不回显密码、多错误收集、布尔值大小写、`AppConfigService` getter 共 8 例。
- `server/src/app.setup.spec.ts`：用临时 `ProbeModule` + 真实 Express 实例验证 `/api` 前缀、cookie-parser 解析、关闭 `x-powered-by`、小 JSON 解析、>2MB JSON 返回 413、3MB `application/octet-stream` 原始流不被 body 限制拦截，共 3 例。

**实测记录（2026-12-14）**
- `npm run start:dev -w server`（`PORT=3103`）启动成功，`GET /api` 200；`GET /` 404；响应头无 `x-powered-by`。
- 缺少 `DATABASE_URL`（`DATABASE_URL=` 覆盖 `.env`）退出码 1，明确提示 `DATABASE_URL 为必填项…`；非法协议连接串退出码 1 且日志不含密码；`PORT=99999` 退出码 1。
- JSON 2MB+ 返回 413；3MB `application/octet-stream` 到未定义路由返回 404（证明不经过 JSON 解析器、不被大小限制拦截）。分片上传接口后续需直接读取 `req` 原始流，不要加 body parser。
- `kill -TERM` 触发了 Nest shutdown hooks（默认清理完成后按原信号退出，退出码 143；0.5 再补优雅退出超时兜底）。
- 测试后已停止所有后台进程。

### 0.2 本地 MySQL 8 环境
- `scripts/init-mysql.sql`：创建 `arkiv` 库（utf8mb4_0900_ai_ci）和 `arkiv@localhost`、`arkiv@127.0.0.1` 账号并授 `arkiv.*` 全部权限。
- `scripts/check-mysql.sh`：用 `mysqladmin ping` + 应用账号 `SELECT 1` 检查连通性。注意 shell 变量需用 `${VAR}` 包裹，避免中文全角标点粘连变量名（曾出现 `DB_PORT）` 解析错误）。
- `.env` 已配置 `DATABASE_URL="mysql://arkiv:arkiv_dev_password@localhost:3306/arkiv"`。

### 0.4 Prisma 接入与数据库表结构迁移

- 版本：Prisma / @prisma/client `6.19.3`；`dotenv-cli@8` 放 server devDependencies。
- `server/prisma/schema.prisma`：5 张表 `users`、`auth_sessions`、`files`、`upload_sessions`、`upload_chunks`；所有 BIGINT（ID/FK/size/totalSize）使用 `@db.UnsignedBigInt`（Prisma 6.19.3 支持）；`files.original_name` 唯一、`storage_key` 唯一；分片 `(session_id, chunk_index)` 唯一；外键：登录会话/上传会话随用户级联删、文件上传人 SET NULL、上传会话→完成文件 SET NULL、分片随会话级联删；索引按 TODO 0.4 建立。
- 迁移 `server/prisma/migrations/20261214134220_init/migration.sql`：手工将 Prisma 默认 `utf8mb4_unicode_ci` 改为 `utf8mb4_0900_ai_ci`（后续新增表的迁移也需同样处理）。空库 `npm run db:migrate` 连续执行两次幂等通过。
- 根脚本：`db:migrate`=`dotenv -e .env -- prisma migrate deploy --schema server/prisma/schema.prisma`；`db:migrate:dev`、`db:generate`、`db:status` 类似。npm workspace 下用 dotenv-cli 加载根 `.env`。
- 本地 shadow DB：`scripts/init-mysql.sql` 额外授予 `arkiv` 账号 `CREATE, DROP ON *.*`（仅本地开发 `migrate dev` 需要）。
- UTC：`scripts/init-mysql.sql` 含 `SET PERSIST time_zone='+00:00'`，已在本机执行；Prisma 读写 DATETIME 均按 UTC（实测 `createdAt` 写入 UTC 且读回 ISO Z）。
- 代码：`server/src/prisma/prisma.service.ts`（按 `DB_POOL_SIZE` 拼 `connection_limit`/`pool_timeout`）、`prisma.module.ts`（@Global，已导入 AppModule）、`database-url.ts`；`server/src/common/bigint.ts` 提供 `bigIntToId`/`bigIntToNumber`/`parseBigIntId`（ID→字符串、size→安全整数）。
- 坑：`dotenv-cli` 直接 `./node_modules/.bin/dotenv` 调用时 PATH 不含 node_modules/.bin，需通过 `npm run` 调用；`parseBigIntId` 需允许 20 位无符号最大 ID。

### 0.5 通用后端基础设施

- 错误码：`server/src/common/errors/error-codes.ts`（包含 TODO 要求的全部 code，另含 BAD_REQUEST / PAYLOAD_TOO_LARGE / METHOD_NOT_ALLOWED / UPLOAD_IN_PROGRESS / SERVICE_UNAVAILABLE）；`app.exception.ts` 提供 `AppException` 与 `unauthenticated/forbidden/notFound/badRequest/validationError/conflict` 工厂。
- 全局异常过滤器 `common/filters/all-exceptions.filter.ts`（APP_FILTER）：`AppException` 原样输出，HttpException 按状态映射中文，未知异常返回 500 通用文案并记录脱敏堆栈/requestId；`headersSent` 时 `res.destroy()`。
- 全局 ValidationPipe `common/pipes/validation.pipe.ts`（APP_PIPE）：whitelist + forbidNonWhitelisted + transform；`extractValidationIssues` 输出 `{ field, message }[]` 中文错误，写入 `VALIDATION_ERROR.details`。后续 DTO 建议显式写中文 message。
- 日志：`common/logging/logging.module.ts` 用 `nestjs-pino`（测试环境 silent）；请求日志含 requestId/method/url/status/responseTime/userId（认证后 req.user 自动带上），自定义 req/res serializer 不记录 body，redact 覆盖 cookie/authorization/password/oldPassword/newPassword/initialPassword/token/tokenHash。`main.ts` 使用 `bufferLogs: true` + `app.useLogger(app.get(Logger))`。
- 请求 ID / 响应头：`common/middleware/request-id.middleware.ts` 接受合法 `x-request-id`（`[A-Za-z0-9._-]{1,128}`）否则生成 UUID，并回写响应头；`security-headers.middleware.ts` 设置 nosniff / X-Frame-Options DENY / Referrer-Policy no-referrer / Cache-Control no-store。均在 `app.setup.ts` 中先于 cookieParser/body parser 注册。
- 健康检查：`GET /api/health`（`common/health/*`）并行检查 Prisma `SELECT 1` 与 DATA_DIR 临时文件写入，返回 `{ status, checks: { database, storage }, timestamp }`，失败 503，不输出错误细节。
- 优雅退出：保留 `app.enableShutdownHooks()`，`common/shutdown/shutdown.ts` 注册 SIGTERM/SIGINT 日志与 10s 超时强制退出；`PrismaService.onModuleDestroy` 断开并记录日志。实测 SIGTERM 输出日志并退出。
- 验证：`npm run lint / format:check / typecheck / test`（8 套件 28 用例）/ `build` 全部通过；手动 curl `/api/health` 200、404 统一 JSON、日志为单行 JSON 且含 requestId 与 responseTime。

### 0.6 存储层抽象与本地磁盘实现

- `server/src/storage/storage.types.ts`：`StorageService` 抽象类与 `StorageError`（INVALID_PATH/IO_ERROR/INSUFFICIENT_SPACE/WRITE_FAILED）、`StorageFileStat`、`StorageReadRange`（闭区间 start/end）、`StorageWriteResult`、`StorageDiskSpace`。
- `server/src/storage/local-disk.storage.ts`：`LocalDiskStorage` implements OnModuleInit → `init()` 创建 `files/chunks/tmp` 并探测可写；方法：writeChunk/createChunkReadStream/statChunk/deleteChunk/deleteSessionChunks；writeTempMerge/commitTempToFinal/deleteTemp/deleteTempMergeFiles；statFile/createFileReadStream/deleteFile；checkWritable/getDiskSpace。分片与临时文件先写唯一临时文件再 `rename`，失败 `rm` 清理并保留源流业务异常；FS 错误映射 StorageError（ENOSPC → INSUFFICIENT_SPACE），stat/delete 对 ENOENT 返回 null/false，非普通文件/其他 IO 错误抛错。
- `server/src/storage/storage-path.ts`：assertSessionId（UUID）、assertChunkIndex、sanitizeExtension（小写 alnum ≤16）、generateFinalStorageKey（`files/<uuid的sha256前2位>/<uuid>[.ext]`）、generateTempMergeKey/assertTempMergeKey、assertFinalStorageKey（必须 `files/<2>/<file>`）、resolveWithinRoot（拒绝绝对路径/反斜杠/./../空段/NUL 并校验前缀）。**后续任何存储 key 都必须经这些校验，禁止用户文件名拼路径。**
- `StorageModule` 为 @Global，`AppModule` 已导入；`HealthService` 改为注入 `StorageService` 调 `checkWritable()`。
- `data/` 无任何静态服务暴露；后续托管前端 `web/dist` 时注意排除 `data/`。
- 测试：storage-path.spec.ts（key/扩展名/路径穿越）+ local-disk.storage.spec.ts（分片读写删、失败清理临时文件、临时合并→最终文件、Range 首/中/尾/越界、清理会话临时文件、非法 key、非普通文件 IO 错误）。

### 0.7 启动自检与公共配置接口

- `server/src/common/startup/startup-check.service.ts`：`StartupCheckService.assertReady()` 顺序检查：DB `SELECT 1`（失败提示启动 MySQL 与检查 DATABASE_URL，不含配置值）→ 查询 `information_schema.TABLES` 确认 `users/auth_sessions/files/upload_sessions/upload_chunks` 5 张表（缺失提示执行 `npm run db:migrate`）→ `StorageService.init()` 创建目录并检查可写。`REQUIRED_TABLES` 常量导出。`StartupCheckError` 只带 message。
- `server/src/prisma/prisma.service.ts`：移除 `OnModuleInit` 的 `$connect()`（Prisma 惰性连接），使 DB 不可用错误由 StartupCheckService 统一包装；保留 `onModuleDestroy` 的 `$disconnect` + 日志。
- `server/src/main.ts`：`app.get(StartupCheckService).assertReady()` 在 `app.listen` 之前执行；成功后输出 `arkiv v<版本>`、监听地址、数据目录、关键限制（不含 DATABASE_URL 等敏感值）；版本读取 `server/package.json`（`config/version.ts`）。启动失败 catch 使用 `process.stderr.write` 同步输出中文错误（之前的 pino 异步日志会被 `process.exit(1)` 丢弃导致空日志，已修复），对未知错误保留脱敏 stack，并 `app?.close()` 后退出码 1。
- `server/src/config/public-config.controller.ts`：`GET /api/config/public` 返回仅 6 个字段：`maxFileSize/chunkSize/uploadMaxFiles/uploadChunkConcurrency/uploadChunkRetry/pageSize`（当前 1.3 尚未有全局守卫，公开访问；1.3 需标 `@Public()`）。
- 验证：11 套件 46 用例；实测正常启动、DB 端口不可用、数据库未迁移、缺 DATABASE_URL、DATA_DIR=/dev/null/arkiv 均得到清晰中文报错并退出码 1；`GET /api/config/public` 返回正确 JSON 且无敏感字段。

### 1.1 密码哈希与输入规则

- 依赖：`@node-rs/argon2@2.2.2`（预编译原生绑定，无需构建脚本）；argon2id 参数 m=19456 KiB、t=2、p=1、outputLen=32。
- `server/src/auth/password.ts`：`validatePasswordRules`（6-128 个 Unicode 码点、禁止全空白、不 trim、不限字符集，返回中文错误或 null）；`hashPassword`；`verifyPassword`（非法哈希返回 false）；`getDummyPasswordHash`（懒生成并缓存）；`verifyPasswordOrDummy(password, hash|null)`（1.4 登录必须用它做占位校验防时序枚举）。
- `server/src/auth/user-rules.ts`：`normalizeUsername`（trim）、`validateUsernameRules`（trim 后 3-32 位字母/数字/下划线/连字符）、`normalizeDisplayName`（trim 后空串转 null）、`validateDisplayNameRules`（可选，≤50 Unicode 字符）。**用户名大小写不敏感唯一**由 MySQL utf8mb4_0900_ai_ci 保证，保存时保留原始大小写、查询/唯一约束按不区分大小写匹配。
- `server/src/auth/validators.ts`：自定义 class-validator 装饰器 `@IsValidPassword()` / `@IsValidUsername()` / `@IsValidDisplayName()` + class-transformer 装饰器 `@Trim()` / `@TrimToNull()`；后续 DTO 直接用它们获得中文错误。
- 测试：password.spec.ts（argon2id、盐随机、不裁剪空白、规则边界、占位哈希）+ user-rules.spec.ts（规则、DTO 转换与中文 VALIDATION_ERROR details）。

### 1.2 首次初始化接口

- 迁移 `20261214135155_add_setup_state/migration.sql`：新增 `setup_state(id INT PRIMARY KEY)` 单行表并插入 id=1（utf8mb4_0900_ai_ci）。并发锁：
  - `SetupService.init` 先 `INSERT IGNORE INTO setup_state (id) VALUES (1)`（单条自动提交语句），事务外先查是否已有超管，事务外计算 argon2 哈希；
  - `prisma.$transaction`（timeout 10s）内先 `SELECT id FROM setup_state WHERE id = 1 FOR UPDATE`，再 count SUPER_ADMIN；>0 抛 409 `SETUP_ALREADY_DONE`，否则创建 SUPER_ADMIN+ACTIVE。
  - **坑：不要把 INSERT IGNORE 放进事务与 FOR UPDATE 同事务，否则 5 并发会死锁（MySQL 1213 / Prisma P2010）；已修复并测试。**
- `AuthSessionService`（`server/src/auth/auth-session.service.ts`）：`createSession(userId)` 生成 32 字节 base64url 令牌、SHA-256 hex 存 `auth_sessions.token_hash`、`expiresAt = now + AUTH_SESSION_TTL_DAYS`；`setSessionCookie` 设置 `arkiv_session`（httpOnly、sameSite=lax、secure 按配置、path=/、maxAge 同步）；`clearSessionCookie`。`hashSessionToken` 导出供 1.3/1.4 使用。
- `AuthModule`（`server/src/auth/auth.module.ts`）已导入 AppModule；`SetupController`：`GET /api/setup/status` → `{ initialized }`（以是否存在 SUPER_ADMIN 判断）；`POST /api/setup/init`（201）→ 返回 `{ id, username, displayName, role }` 并 Set-Cookie；初始化后入口由 super admin 存在性永久关闭，无后门。
- `SetupInitDto`：`@Trim() @IsValidUsername() username`、`@IsValidPassword() password`、`@IsOptional() @TrimToNull() @IsValidDisplayName() displayName`。
- 测试基础设施：`server/src/test-utils/app.ts`（createTestApp，使用真实 AppModule + 测试库）、`test-utils/database.ts`（resetTestDatabase 清空业务表并重置 setup_state 行）；`setup.spec.ts` 集成测试覆盖 status、成功初始化/Cookie/SHA-256 存储、密码不 trim、重复 409、5 并发仅一个成功、非法参数中文校验与未知字段拒绝。注意 main 启动自检不受影响：setup_state 行由迁移种子 + 每次 init 的 INSERT IGNORE 保证，不在 OnModuleInit 中访问 DB。
### 1.3 登录会话与鉴权守卫

- `server/src/auth/decorators/public.decorator.ts`：`@Public()` → `IS_PUBLIC_KEY`；`roles.decorator.ts`：`@Roles(...roles)` → `ROLES_KEY`（参数类型 UserRole）。
- `SessionAuthGuard`（`session-auth.guard.ts`，APP_GUARD 第一个）：`@Public()` 跳过；读取 `req.cookies[arkiv_session]`（长度 1..512），调用 `AuthSessionService.resolveSession` 校验哈希/过期/用户 ACTIVE；失败抛 `unauthenticated`（401 `UNAUTHENTICATED`）；成功后设置 `req.user = { id(string), username, displayName, role, sessionId(string) }`。
- `RolesGuard`（`roles.guard.ts`，APP_GUARD 第二个）：读取 handler/class 的 `@Roles`，无角色要求放行；未认证抛 401；角色不匹配抛 `forbidden`（403 `FORBIDDEN`）。
- `AuthSessionService.resolveSession(token)` 查询 auth_sessions + user；过期则 deleteMany 清理并返回 null；非 ACTIVE 返回 null。新增删除方法：`deleteSessionByToken`（1.4 logout）、`deleteSessionById`、`deleteOtherSessions(userId, keepSessionId)`（1.4 改密）、`deleteAllSessions(userId)`（1.5 停用/重置/删除）。
- 已标注 `@Public()`：`AppController GET /api`、`HealthController`、`PublicConfigController`、`SetupController`。后续 1.4 的 login 也必须标 @Public；logout/me/password 需登录。
- 测试：`auth-guard.spec.ts` 用测试专用 `DebugController`（/debug/protected、/debug/super、/debug/sub）集成验证 401/403、有效会话 req.user、过期清理、停用/删除失效、deleteOtherSessions/deleteAllSessions。注意：tests 使用真实 AppModule + arkiv_test，测试模块额外注册 DebugController。
### 1.4 登录 / 退出 / 当前用户 / 修改本人密码接口

- `server/src/auth/auth.controller.ts`：
  - `POST /api/auth/login`（@Public，200）：`LoginDto`（username trim、非空 ≤128；password 非 trim、非空 ≤512）；成功调用 `AuthService.login` → `AuthSessionService.createSession` → setSessionCookie → 返回 `PublicUser`。
  - `POST /api/auth/logout`（@Public，204）：为幂等设计为公开接口，手动读 Cookie 有 token 则 `deleteSessionByToken`，始终 `clearSessionCookie`；重复/无 Cookie/无效 token 均 204。
  - `GET /api/auth/me`：需登录，`@CurrentUser()` 返回 `{ id, username, displayName, role }`（不含 sessionId/passwordHash）。
  - `PUT /api/auth/password`（200 `{ success: true }`）：`ChangePasswordDto`（oldPassword 非空、newPassword 用 `@IsValidPassword()`）；通过 `parseBigIntId` 解析 userId/sessionId。
- `AuthService.login`：用户名 `normalizeUsername` + `findUnique`（MySQL 大小写不敏感）；用户不存在调用 `verifyPasswordOrDummy(password, null)` 后抛 401 `INVALID_CREDENTIALS`「用户名或密码错误」；用户停用/密码错同样统一 401（停用仍执行 verify 保持耗时）；登录前顺手删除该用户过期会话。
- `AuthService.changePassword`：原密码错误返回 **400 `VALIDATION_ERROR`「原密码不正确」details `[{field:"oldPassword"}]`**（不可返回 401，否则前端 401 拦截器会误判登录过期跳转登录页）；新密码 argon2id 哈希后用 `$transaction([user.update, authSession.deleteMany({ userId, id: { not: currentSessionId } })])` 原子提交，保留当前会话。
- 测试：`auth.spec.ts` 覆盖统一登录失败、大小写不敏感与 trim、密码不 trim、Cookie 属性/SHA-256、/me、退出幂等与 Cookie 清除、改密原密码错误/新密码规则/成功（其他端 401、当前端 200、旧密码 401、新密码 200）、参数中文校验。
### 1.5 子管理员账号管理接口（仅超级管理员）

- 文件：`server/src/admins/{admins.module.ts, admins.controller.ts, admins.service.ts, admins.dto.ts, admins.spec.ts}`；AppModule 导入 `AdminsModule`。
- 权限：`AdminsController` 类级 `@Roles('SUPER_ADMIN')`；全局 SessionAuthGuard + RolesGuard 生效：未登录 401、子管理员 403 `FORBIDDEN`。
- 响应形状：`AdminUserItem = { id: string, username, displayName, status, createdAt: ISO 8601 }`；列表 `GET /api/admins` 返回 `{ items }`，仅 SUB_ADMIN，`orderBy [{createdAt: desc}, {id: desc}]`，Prisma 显式 `select` 不含 passwordHash。
- `POST /api/admins`（201）：`CreateAdminDto`（1.1 用户名/密码/显示名称校验），固定 SUB_ADMIN/ACTIVE；Prisma P2002 捕获 → 409 `{ code: "CONFLICT", message: "用户名已存在", details? }`（用户名大小写不敏感由数据库排序规则保证）。
- `PATCH /api/admins/:id/status`：`UpdateAdminStatusDto` status 只能 ACTIVE/DISABLED；`findSubAdmin` 找不到 404，目标为 SUPER_ADMIN 返回 403 `FORBIDDEN`；禁用时事务更新状态 + 删除该用户全部 auth_sessions。
- `POST /api/admins/:id/reset-password`（200 `{ success: true }`）：`ResetAdminPasswordDto` password 使用 `@IsValidPassword()`；事务更新 passwordHash + 删除该用户全部会话。
- `DELETE /api/admins/:id`（204）：仅子管理员，禁止删除超管；删除后 auth_sessions 级联清除，`files.uploader_id` 由外键 SET NULL、`uploader_username` 快照保留。
- `parseAdminId`：非法/不存在 ID 统一 404「管理员不存在」。
- 测试：`admins.spec.ts` 使用真实测试库与 HTTP 集成，覆盖权限矩阵、列表倒序/字段、重名 409、启停与旧 Cookie 失效/重登、重置密码、删除保留文件与快照、超管保护与 404。
### 1.6 认证与账号测试

- 集成测试全部跑在真实 MySQL 测试库 `arkiv_test`（`server/src/test-setup.ts` 覆写 DATABASE_URL，`server/test/global-setup.js` 自动 `prisma migrate deploy`，`maxWorkers: 1`）。
- 覆盖用例：初始化只成功一次（含 5 并发）→ setup.spec；登录/退出/me、错误密码统一提示 → auth.spec；停用不可登录、改密其他会话失效、重置密码旧会话失效 → auth.spec/admins.spec；删除子管理员保留文件 → admins.spec；子管理员无法管理账号 → admins.spec。
- 日志脱敏：`server/src/common/logging/logging.spec.ts` 使用 `buildPinoHttpOptions` + pino 捕获输出，验证 password/oldPassword/newPassword/initialPassword/token/tokenHash/cookie 及嵌套 password 均被替换为 `[REDACTED]`，req 序列化器不包含 Cookie/Authorization/body。
- 当前阶段 1 全部完成，共 18 套件 81 用例通过。
## 5. 下一步任务（2.1）要点

- 阶段 2 开始（所有上传含小文件统一分片流程）。先读 `TODO.md` 2.1 与需求文档 3.3、3.4。
- 实现工具函数并单测：扩展名提取（小写去点）+ 文件分类映射（PDF: pdf；WORD: doc/docx；EXCEL: xls/xlsx；PPT: ppt/pptx；IMAGE: jpg/jpeg/png/gif/webp/bmp/svg；VIDEO: mp4/webm/mov 等常见浏览器格式；AUDIO: mp3/wav/m4a 等；其余 OTHER）；MIME 映射（mime-types 依赖或维护表，未知回退 application/octet-stream）；原始文件名安全处理（空名/控制字符/非法路径字符禁止、≤255 字符、中文空格保持、下载响应头防 CRLF）；同名自动重命名 `报告.pdf` → `报告(1).pdf`（正确处理无扩展名、多点文件名 a.tar.gz 按最后一个点拆分）；分片数计算（totalSize=0 时 0，否则 ceil(totalSize/chunkSize)，最后一片大小公式）。
- 计划放在 `server/src/files/`（或 uploads 公共工具），供 2.2–3.x 复用；测试放同目录 *.spec.ts。

## 6. 交接模板（新建会话时把下一待办编号与验收要求写清楚）

> 请先阅读 `AGENTS.md`、`TODO.md` 中「0.x」、`docs/HANDOFF.md`，然后按其中「每次新会话的固定流程」完成 **0.x**：实现、测试、更新 `TODO.md` 与 `docs/HANDOFF.md`、提交并推送。### 2.1 文件元数据与命名工具

- 依赖：`mime-types@3.0.2`（生产）+ `@types/mime-types`（开发）。
- `server/src/files/file-utils.ts`：extractExtension（≤32 字符）、categoryForExtension（包含需求列出的全部扩展名，视频含 mp4/webm/mov/m4v/ogv/avi/mkv，音频含 mp3/wav/m4a/ogg/flac/aac/opus）、mimeTypeForExtension（lookup 未知回退 application/octet-stream）、validateOriginalFileName（禁止空/全空白、控制字符 0x00-0x1f/0x7f、`/` `\`、`.`/`..`；≤255 Unicode 码点；不修改原文件名）、splitFileName/dedupeFileName/findAvailableFileName、calculateTotalChunks、getExpectedChunkSize。
- 注意：`validateOriginalFileName` 中控制字符检测用 charCodeAt 循环，避免 ESLint `no-control-regex`。
### 2.2 上传会话创建 / 恢复接口

- 文件：`server/src/uploads/{uploads.module.ts, uploads.controller.ts, uploads.service.ts, uploads.dto.ts, uploads-init.spec.ts}`、`server/src/files/file-validators.ts`（`@IsValidFileName`）；AppModule 已导入 `UploadsModule`。
- `POST /api/uploads/init`（需登录，200）：DTO `InitUploadDto`（fileName 不 trim、`@IsValidFileName`；totalSize `@Type(Number)` + IsInt + Min(0) + Max(MAX_SAFE_INTEGER)；fingerprint/fileHash `@Matches(/^[0-9a-fA-F]{64}$/)`）。服务端再校验：总大小 > `MAX_FILE_SIZE` → 400 `FILE_TOO_LARGE`（details.maxFileSize）；hash 小写规范化；chunkSize 用配置值，totalChunks 由 `calculateTotalChunks` 得出。
- 会话并发与复用：`$transaction` 内 `SELECT id FROM users WHERE id = ${userId} FOR UPDATE` 串行同一用户 init；先把该用户+指纹下已过期仍 ACTIVE 的会话批量标 `EXPIRED`；查 `(userId, fingerprint, ACTIVE, expiresAt > now)`；存在时校验 `totalSize` 与 `originalName` 一致，否则 409 `CONFLICT`；一致则刷新 `expiresAt` 并返回 `resumed`；不存在则创建 UUID(id)、`expiresAt = now + UPLOAD_SESSION_TTL_DAYS`，返回 `created`。已完成/已取消/已过期会话不复用（不做秒传）。
- 响应：`{ sessionId, chunkSize, totalChunks, uploadedChunks, missingChunks, status: "created"|"resumed", expiresAt(ISO) }`；`getActualChunkState(session)` 查分片记录并批量（并发 32）`statChunk` 校验磁盘存在与大小，按索引返回真实 uploaded/missing；记录 index/size/checksum/storageKey 异常时删除损坏记录与磁盘文件；磁盘缺失保留记录以便 2.3 重传修复。
- 指纹约定：`fingerprint = sha256(fileName + "\n" + totalSize + "\n" + lastModified + "\n" + fileHash)`（fileName 原样、lastModified 毫秒整数、fileHash 小写 64 hex）；服务端只校验 64 hex 并小写存储。
- 测试：uploads-init.spec.ts（401、中文校验/未知字段拒绝/FILE_TOO_LARGE、创建落库、0 字节、resume 刷新/磁盘缺失/大小不符/损坏记录、参数不一致 409、completed/canceled/expired 不复用、4 并发 init 唯一、多用户隔离）。
### 2.3 分片上传接口（幂等、流式、校验）

- 路由：`PUT /api/uploads/:sessionId/chunks/:index`（需登录）；controller 解析 index（`^\d{1,15}$`），service `uploadChunk(userId, sessionId, chunkIndex, req)`。
- 校验顺序：会话归属（`findFirst {id,userId}`，非本人/不存在 404 NOT_FOUND）→ 状态（EXPIRED 或 ACTIVE 过期 → 410 SESSION_EXPIRED；MERGING → 409 UPLOAD_IN_PROGRESS；CANCELED/COMPLETED/FAILED → 409 CONFLICT）→ index 范围 → 头校验（Content-Type `application/octet-stream`；Content-Length 必须为数字且等于 `getExpectedChunkSize`；X-Chunk-MD5 32 hex；否则 400 BAD_REQUEST）。
- 请求流：`createChunkVerifier`（Transform）累计字节并计算 MD5，超出预期立即报错、flush 时校验长度与 MD5（不匹配 400 `CHUNK_CHECKSUM_MISMATCH`）；`req.once("aborted"/"error"/"close")` 中断时销毁 verifier；verifier 加 no-op error 监听避免 pipeline 接管前未处理异常；finally 移除监听；错误时 `req.unpipe`/destroy 并清理临时文件。**注意 Nest 全局 JSON/urlencoded 解析器不处理 application/octet-stream，此路由直接读取 req 流。**
- 幂等并发：`UploadsService` 内置 `KeyedMutex` 按 `${sessionId}:${chunkIndex}` 串行；先查已有记录：校验值/大小一致且磁盘 `statChunk` 存在且大小一致 → `req.resume()` 丢弃请求体、刷新 expiresAt 并返回成功；不一致 → 409 CONFLICT（不读取流、不覆盖）；磁盘缺失/大小不符 → 继续流式写入修复。写入后事务内 `SELECT id FROM upload_sessions WHERE id=? FOR UPDATE` 锁定会话行，重查状态与记录：状态失效返回对应错误（MERGING 时不删除文件，其余删除）；记录存在且一致成功；存在但不同 409 并删除本次文件；不存在则 create（唯一约束兜底）+ update expiresAt。事务异常 catch 删除本次文件。
- `local-disk.storage.ts` 修复：`isNodeFsError` 用 `/^E[A-Z0-9]+$/` 判定 Node 错误码，AppException（如 CHUNK_CHECKSUM_MISMATCH）原样透传不被包成 IO_ERROR。
- 测试：`uploads-chunks.spec.ts` 覆盖单分片、多分片（5MB+1 字节尾片）、幂等、MD5 错误清理临时文件、非法头/序号/长度、已有分片冲突不覆盖、磁盘缺失/损坏修复、归属 404/匿名 401、过期/合并/取消拒绝、并发相同内容与不同内容。
### 2.4 合并完成接口

- `POST /api/uploads/:sessionId/complete`（需登录、归属校验，200 返回 `FileItem`）：
  - `FileItem`（`server/src/files/file.types.ts`）：`{ id, originalName, extension, category, mimeType, size(number), uploaderId(string|null), uploaderUsername, uploadedAt(ISO), createdAt(ISO) }`，由 `toFileItem` 映射。3.x 文件接口复用。
  - 状态：COMPLETED → 幂等返回 completedFileId 对应文件（缺失则 409）；MERGING → 409 `UPLOAD_IN_PROGRESS`；EXPIRED 或 ACTIVE 过期（顺手标 EXPIRED）→ 410 `SESSION_EXPIRED`；CANCELED/FAILED → 409 `CONFLICT`；ACTIVE 用 `updateMany({ id,userId,status:ACTIVE,expiresAt>now } → MERGING)` 条件抢占，失败重查状态分支。
  - activeMerges Set 记录当前合并会话；`complete` try/catch 失败回退（updateMany MERGING→ACTIVE）并删除临时/最终文件；`performMerge` 内部也处理缺片/坏片/哈希不符回退。
  - 预检 `precheckMergeChunks`：记录覆盖 0..totalChunks-1、chunkSize 等于预期、checksum 32hex、批量(32) statChunk 存在且大小相等；缺失返回 409 `UPLOAD_INCOMPLETE` details `{ missingChunks }`。
  - 合并流：async generator `mergedChunks()` 用 `storage.createChunkReadStream` 顺序读，逐片 `createHash("md5")` 校验并增量更新整文件 sha256 与 totalBytes，`yield` Buffer 交给 `Readable.from` → `storage.writeTempMerge`（流式背压到临时合并文件，失败自动清理）；0 字节 generator 直接结束生成空文件；空文件哈希 `e3b0c442...`。
  - 异常：`ChunkCorruptedError`（MD5 不匹配、大小差异、读取异常）→ 删除该片 DB 记录与磁盘文件、回退 ACTIVE、422 `CHUNK_CORRUPTED` details `{ missingChunks:[index] }`；`FileHashMismatchError`（totalBytes/temp.size ≠ totalSize 或整文件 sha256 ≠ session.fileHash）→ 删除临时文件、回退 ACTIVE、保留分片、422 `FILE_HASH_MISMATCH` details `{ reason: "size"|"hash" }`。
  - 成功落库：`storage.commitTempToFinal(tempKey, extension)` 生成 `files/<2位>/<uuid>.<清洗扩展名>`；`persistCompletedFile` 事务内 `SELECT ... FOR UPDATE` 锁会话行确认仍 MERGING，按 `dedupeFileName` 从 0 递增查询唯一名（最多 1000 个候选），INSERT file（含 uploaderId/uploaderUsername 快照、fingerprint、fileHash）、UPDATE session COMPLETED + completedFileId、DELETE upload_chunks；P2002 冲突最多重试 10 次；事务失败由外层 catch 删除最终文件、回退 ACTIVE 保留分片。提交后尽力 `deleteSessionChunks` 与 `deleteTempMergeFiles`，失败仅 warn 日志。
  - 恢复：`recoverStaleMergingSessions()` 查 `status=MERGING AND updatedAt <= now - MERGE_STALE_MINUTES`，跳过 activeMerges，更新为 ACTIVE 并清理该 session 的临时合并文件；`UploadsService.onApplicationBootstrap` 启动时调用（定时调用在 2.6 接入）。
- 测试：`uploads-complete.spec.ts` 覆盖普通单分片、0 字节、恰好整分片倍数、多分片缺片→补传成功、坏片→删除并重传成功、整文件哈希不符、同名顺序/并发去重、并发 complete 幂等、状态与归属（401/404/409/410）、stale MERGING 恢复。
### 2.5 会话查询与取消接口

- `GET /api/uploads/:sessionId`（需登录、仅创建者，非本人/不存在 404）：返回 `UploadSessionQueryResult`（sessionId、status、originalName、totalSize(number)、chunkSize、totalChunks、fileHash、uploadedChunks、missingChunks、expiresAt ISO）；仅 ACTIVE 时调用 `getActualChunkState` 核对磁盘存在与大小，其他状态返回空数组。
- `DELETE /api/uploads/:sessionId`（需登录、仅创建者，204）：
  - ACTIVE：事务内 `updateMany({ id,userId,status:ACTIVE } → CANCELED)` + `uploadChunk.deleteMany`；count=0 时在同一事务重查最新状态走对应分支（避免与 complete 的 ACTIVE→MERGING 竞争）；
  - CANCELED：幂等成功；MERGING → 409 `UPLOAD_IN_PROGRESS`；COMPLETED → 409 `CONFLICT`「上传已完成，如需删除请使用文件删除功能」；EXPIRED/FAILED → 幂等 204；
  - cleanup（ACTIVE/CANCELED/EXPIRED/FAILED 均执行）：删除该会话 chunk 记录 + `deleteSessionChunks` + `deleteTempMergeFiles`，磁盘清理失败仅 warn 日志。取消后 chunk 上传/complete 返回状态错误，init 创建新会话。
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。
## 5. 下一步任务（2.6）要点

- 安装 `@nestjs/schedule`（与 Nest 11 兼容的版本）并接入 `ScheduleModule.forRoot()`；用 `SchedulerRegistry.addCronJob` + `CronJob`（或等价方式）按配置 `CLEANUP_CRON` 调度（UTC 时区），优雅退出时停止/移除任务。
- 新增 `server/src/tasks/` 清理服务（单飞标志防重叠；每项独立 try/catch 不中断整体；记录统计日志）：
  1. 过期 ACTIVE 上传会话（expiresAt <= now）：条件更新为 EXPIRED，删除 upload_chunks 记录、磁盘分片目录、临时合并文件；不误删未过期活跃会话。
  2. 卡住 MERGING 会话：调用 `UploadsService.recoverStaleMergingSessions()`（超过 MERGE_STALE_MINUTES 且不在 activeMerges；回退 ACTIVE 清理 tmp）。
  3. 清理已结束（COMPLETED/CANCELED/EXPIRED/FAILED）且超过保留期（建议用 UPLOAD_SESSION_TTL_DAYS 天，按 updatedAt）的 upload_sessions 记录（级联删除 chunks；files 不受影响）。
  4. 清理磁盘孤儿：无对应会话或会话已结束的 chunks/<sessionId> 目录（限额扫描）；超过阈值的 tmp 残留文件（跳过 activeMerges 的临时文件）；需给 StorageService/LocalDiskStorage 增加列出/清理方法并补测试。
  5. 清理过期 auth_sessions（expiresAt <= now）。
- 服务重启恢复：上传会话/分片全在 MySQL+磁盘，重启后 init/GET 返回已完成分片继续上传；写集成测试模拟新建 app 实例恢复续传。
- 测试：将 TTL 调短或直接构造过期数据验证清理；单飞、单项失败不中断、统计日志；重启续传测试；放在 tasks/cleanup.spec.ts 与 uploads 相关 spec。

## 6. 交接模板（新建会话时把下一待办编号与验收要求写清楚）

> 请先阅读 `AGENTS.md`、`TODO.md` 中「0.x」、`docs/HANDOFF.md`，然后按其中「每次新会话的固定流程」完成 **0.x**：实现、测试、更新 `TODO.md` 与 `docs/HANDOFF.md`、提交并推送。### 2.1 文件元数据与命名工具

- 依赖：`mime-types@3.0.2`（生产）+ `@types/mime-types`（开发）。
- `server/src/files/file-utils.ts`：extractExtension（≤32 字符）、categoryForExtension（包含需求列出的全部扩展名，视频含 mp4/webm/mov/m4v/ogv/avi/mkv，音频含 mp3/wav/m4a/ogg/flac/aac/opus）、mimeTypeForExtension（lookup 未知回退 application/octet-stream）、validateOriginalFileName（禁止空/全空白、控制字符 0x00-0x1f/0x7f、`/` `\`、`.`/`..`；≤255 Unicode 码点；不修改原文件名）、splitFileName/dedupeFileName/findAvailableFileName、calculateTotalChunks、getExpectedChunkSize。
- 注意：`validateOriginalFileName` 中控制字符检测用 charCodeAt 循环，避免 ESLint `no-control-regex`。
### 2.2 上传会话创建 / 恢复接口

- 文件：`server/src/uploads/{uploads.module.ts, uploads.controller.ts, uploads.service.ts, uploads.dto.ts, uploads-init.spec.ts}`、`server/src/files/file-validators.ts`（`@IsValidFileName`）；AppModule 已导入 `UploadsModule`。
- `POST /api/uploads/init`（需登录，200）：DTO `InitUploadDto`（fileName 不 trim、`@IsValidFileName`；totalSize `@Type(Number)` + IsInt + Min(0) + Max(MAX_SAFE_INTEGER)；fingerprint/fileHash `@Matches(/^[0-9a-fA-F]{64}$/)`）。服务端再校验：总大小 > `MAX_FILE_SIZE` → 400 `FILE_TOO_LARGE`（details.maxFileSize）；hash 小写规范化；chunkSize 用配置值，totalChunks 由 `calculateTotalChunks` 得出。
- 会话并发与复用：`$transaction` 内 `SELECT id FROM users WHERE id = ${userId} FOR UPDATE` 串行同一用户 init；先把该用户+指纹下已过期仍 ACTIVE 的会话批量标 `EXPIRED`；查 `(userId, fingerprint, ACTIVE, expiresAt > now)`；存在时校验 `totalSize` 与 `originalName` 一致，否则 409 `CONFLICT`；一致则刷新 `expiresAt` 并返回 `resumed`；不存在则创建 UUID(id)、`expiresAt = now + UPLOAD_SESSION_TTL_DAYS`，返回 `created`。已完成/已取消/已过期会话不复用（不做秒传）。
- 响应：`{ sessionId, chunkSize, totalChunks, uploadedChunks, missingChunks, status: "created"|"resumed", expiresAt(ISO) }`；`getActualChunkState(session)` 查分片记录并批量（并发 32）`statChunk` 校验磁盘存在与大小，按索引返回真实 uploaded/missing；记录 index/size/checksum/storageKey 异常时删除损坏记录与磁盘文件；磁盘缺失保留记录以便 2.3 重传修复。
- 指纹约定：`fingerprint = sha256(fileName + "\n" + totalSize + "\n" + lastModified + "\n" + fileHash)`（fileName 原样、lastModified 毫秒整数、fileHash 小写 64 hex）；服务端只校验 64 hex 并小写存储。
- 测试：uploads-init.spec.ts（401、中文校验/未知字段拒绝/FILE_TOO_LARGE、创建落库、0 字节、resume 刷新/磁盘缺失/大小不符/损坏记录、参数不一致 409、completed/canceled/expired 不复用、4 并发 init 唯一、多用户隔离）。
### 2.3 分片上传接口（幂等、流式、校验）

- 路由：`PUT /api/uploads/:sessionId/chunks/:index`（需登录）；controller 解析 index（`^\d{1,15}$`），service `uploadChunk(userId, sessionId, chunkIndex, req)`。
- 校验顺序：会话归属（`findFirst {id,userId}`，非本人/不存在 404 NOT_FOUND）→ 状态（EXPIRED 或 ACTIVE 过期 → 410 SESSION_EXPIRED；MERGING → 409 UPLOAD_IN_PROGRESS；CANCELED/COMPLETED/FAILED → 409 CONFLICT）→ index 范围 → 头校验（Content-Type `application/octet-stream`；Content-Length 必须为数字且等于 `getExpectedChunkSize`；X-Chunk-MD5 32 hex；否则 400 BAD_REQUEST）。
- 请求流：`createChunkVerifier`（Transform）累计字节并计算 MD5，超出预期立即报错、flush 时校验长度与 MD5（不匹配 400 `CHUNK_CHECKSUM_MISMATCH`）；`req.once("aborted"/"error"/"close")` 中断时销毁 verifier；verifier 加 no-op error 监听避免 pipeline 接管前未处理异常；finally 移除监听；错误时 `req.unpipe`/destroy 并清理临时文件。**注意 Nest 全局 JSON/urlencoded 解析器不处理 application/octet-stream，此路由直接读取 req 流。**
- 幂等并发：`UploadsService` 内置 `KeyedMutex` 按 `${sessionId}:${chunkIndex}` 串行；先查已有记录：校验值/大小一致且磁盘 `statChunk` 存在且大小一致 → `req.resume()` 丢弃请求体、刷新 expiresAt 并返回成功；不一致 → 409 CONFLICT（不读取流、不覆盖）；磁盘缺失/大小不符 → 继续流式写入修复。写入后事务内 `SELECT id FROM upload_sessions WHERE id=? FOR UPDATE` 锁定会话行，重查状态与记录：状态失效返回对应错误（MERGING 时不删除文件，其余删除）；记录存在且一致成功；存在但不同 409 并删除本次文件；不存在则 create（唯一约束兜底）+ update expiresAt。事务异常 catch 删除本次文件。
- `local-disk.storage.ts` 修复：`isNodeFsError` 用 `/^E[A-Z0-9]+$/` 判定 Node 错误码，AppException（如 CHUNK_CHECKSUM_MISMATCH）原样透传不被包成 IO_ERROR。
- 测试：`uploads-chunks.spec.ts` 覆盖单分片、多分片（5MB+1 字节尾片）、幂等、MD5 错误清理临时文件、非法头/序号/长度、已有分片冲突不覆盖、磁盘缺失/损坏修复、归属 404/匿名 401、过期/合并/取消拒绝、并发相同内容与不同内容。
### 2.4 合并完成接口

- `POST /api/uploads/:sessionId/complete`（需登录、归属校验，200 返回 `FileItem`）：
  - `FileItem`（`server/src/files/file.types.ts`）：`{ id, originalName, extension, category, mimeType, size(number), uploaderId(string|null), uploaderUsername, uploadedAt(ISO), createdAt(ISO) }`，由 `toFileItem` 映射。3.x 文件接口复用。
  - 状态：COMPLETED → 幂等返回 completedFileId 对应文件（缺失则 409）；MERGING → 409 `UPLOAD_IN_PROGRESS`；EXPIRED 或 ACTIVE 过期（顺手标 EXPIRED）→ 410 `SESSION_EXPIRED`；CANCELED/FAILED → 409 `CONFLICT`；ACTIVE 用 `updateMany({ id,userId,status:ACTIVE,expiresAt>now } → MERGING)` 条件抢占，失败重查状态分支。
  - activeMerges Set 记录当前合并会话；`complete` try/catch 失败回退（updateMany MERGING→ACTIVE）并删除临时/最终文件；`performMerge` 内部也处理缺片/坏片/哈希不符回退。
  - 预检 `precheckMergeChunks`：记录覆盖 0..totalChunks-1、chunkSize 等于预期、checksum 32hex、批量(32) statChunk 存在且大小相等；缺失返回 409 `UPLOAD_INCOMPLETE` details `{ missingChunks }`。
  - 合并流：async generator `mergedChunks()` 用 `storage.createChunkReadStream` 顺序读，逐片 `createHash("md5")` 校验并增量更新整文件 sha256 与 totalBytes，`yield` Buffer 交给 `Readable.from` → `storage.writeTempMerge`（流式背压到临时合并文件，失败自动清理）；0 字节 generator 直接结束生成空文件；空文件哈希 `e3b0c442...`。
  - 异常：`ChunkCorruptedError`（MD5 不匹配、大小差异、读取异常）→ 删除该片 DB 记录与磁盘文件、回退 ACTIVE、422 `CHUNK_CORRUPTED` details `{ missingChunks:[index] }`；`FileHashMismatchError`（totalBytes/temp.size ≠ totalSize 或整文件 sha256 ≠ session.fileHash）→ 删除临时文件、回退 ACTIVE、保留分片、422 `FILE_HASH_MISMATCH` details `{ reason: "size"|"hash" }`。
  - 成功落库：`storage.commitTempToFinal(tempKey, extension)` 生成 `files/<2位>/<uuid>.<清洗扩展名>`；`persistCompletedFile` 事务内 `SELECT ... FOR UPDATE` 锁会话行确认仍 MERGING，按 `dedupeFileName` 从 0 递增查询唯一名（最多 1000 个候选），INSERT file（含 uploaderId/uploaderUsername 快照、fingerprint、fileHash）、UPDATE session COMPLETED + completedFileId、DELETE upload_chunks；P2002 冲突最多重试 10 次；事务失败由外层 catch 删除最终文件、回退 ACTIVE 保留分片。提交后尽力 `deleteSessionChunks` 与 `deleteTempMergeFiles`，失败仅 warn 日志。
  - 恢复：`recoverStaleMergingSessions()` 查 `status=MERGING AND updatedAt <= now - MERGE_STALE_MINUTES`，跳过 activeMerges，更新为 ACTIVE 并清理该 session 的临时合并文件；`UploadsService.onApplicationBootstrap` 启动时调用（定时调用在 2.6 接入）。
- 测试：`uploads-complete.spec.ts` 覆盖普通单分片、0 字节、恰好整分片倍数、多分片缺片→补传成功、坏片→删除并重传成功、整文件哈希不符、同名顺序/并发去重、并发 complete 幂等、状态与归属（401/404/409/410）、stale MERGING 恢复。
## 5. 下一步任务（2.5）要点

- `GET /api/uploads/:sessionId`（登录仅创建者，非本人 404）：返回会话状态、`chunkSize`、`totalChunks`、`uploadedChunks`、`missingChunks`、`expiresAt`（ISO）；核对磁盘分片存在性与大小返回实际缺失列表（复用 `getActualChunkState`）；建议同时返回 `originalName/totalSize/fileHash/status` 便于前端；非 ACTIVE 状态处理明确。
- `DELETE /api/uploads/:sessionId`（登录仅创建者，非本人 404）：ACTIVE → 事务条件更新 ACTIVE→CANCELED + 删除 upload_chunks 记录，提交后删除磁盘分片目录与临时合并文件（失败日志兜底）；MERGING → 409 `UPLOAD_IN_PROGRESS`；COMPLETED → 拒绝（409 CONFLICT 提示走文件删除）；CANCELED 重复取消返回成功（幂等 204）；EXPIRED/FAILED 返回成功或明确结果（建议 204 不报错）；取消后不可续传/合并（init 创建新会话，chunk/complete 状态拒绝）。
- 使用条件更新防 cancel 与 complete 并发竞争：ACTIVE→CANCELED 与 ACTIVE→MERGING 互斥，失败后重查状态返回对应结果。
- 测试：uploads-session.spec.ts：GET 返回实际 uploaded/missing（含删除磁盘分片后）、归属 404、DELETE ACTIVE 清理 DB+磁盘+临时文件、重复取消幂等、取消后 init 新建会话/chunk/complete 拒绝、MERGING 取消 409、COMPLETED 取消失败。

## 6. 交接模板（新建会话时把下一待办编号与验收要求写清楚）

> 请先阅读 `AGENTS.md`、`TODO.md` 中「0.x」、`docs/HANDOFF.md`，然后按其中「每次新会话的固定流程」完成 **0.x**：实现、测试、更新 `TODO.md` 与 `docs/HANDOFF.md`、提交并推送。### 2.1 文件元数据与命名工具

- 依赖：`mime-types@3.0.2`（生产）+ `@types/mime-types`（开发）。
- `server/src/files/file-utils.ts`：extractExtension（≤32 字符）、categoryForExtension（包含需求列出的全部扩展名，视频含 mp4/webm/mov/m4v/ogv/avi/mkv，音频含 mp3/wav/m4a/ogg/flac/aac/opus）、mimeTypeForExtension（lookup 未知回退 application/octet-stream）、validateOriginalFileName（禁止空/全空白、控制字符 0x00-0x1f/0x7f、`/` `\`、`.`/`..`；≤255 Unicode 码点；不修改原文件名）、splitFileName/dedupeFileName/findAvailableFileName、calculateTotalChunks、getExpectedChunkSize。
- 注意：`validateOriginalFileName` 中控制字符检测用 charCodeAt 循环，避免 ESLint `no-control-regex`。
### 2.2 上传会话创建 / 恢复接口

- 文件：`server/src/uploads/{uploads.module.ts, uploads.controller.ts, uploads.service.ts, uploads.dto.ts, uploads-init.spec.ts}`、`server/src/files/file-validators.ts`（`@IsValidFileName`）；AppModule 已导入 `UploadsModule`。
- `POST /api/uploads/init`（需登录，200）：DTO `InitUploadDto`（fileName 不 trim、`@IsValidFileName`；totalSize `@Type(Number)` + IsInt + Min(0) + Max(MAX_SAFE_INTEGER)；fingerprint/fileHash `@Matches(/^[0-9a-fA-F]{64}$/)`）。服务端再校验：总大小 > `MAX_FILE_SIZE` → 400 `FILE_TOO_LARGE`（details.maxFileSize）；hash 小写规范化；chunkSize 用配置值，totalChunks 由 `calculateTotalChunks` 得出。
- 会话并发与复用：`$transaction` 内 `SELECT id FROM users WHERE id = ${userId} FOR UPDATE` 串行同一用户 init；先把该用户+指纹下已过期仍 ACTIVE 的会话批量标 `EXPIRED`；查 `(userId, fingerprint, ACTIVE, expiresAt > now)`；存在时校验 `totalSize` 与 `originalName` 一致，否则 409 `CONFLICT`；一致则刷新 `expiresAt` 并返回 `resumed`；不存在则创建 UUID(id)、`expiresAt = now + UPLOAD_SESSION_TTL_DAYS`，返回 `created`。已完成/已取消/已过期会话不复用（不做秒传）。
- 响应：`{ sessionId, chunkSize, totalChunks, uploadedChunks, missingChunks, status: "created"|"resumed", expiresAt(ISO) }`；`getActualChunkState(session)` 查分片记录并批量（并发 32）`statChunk` 校验磁盘存在与大小，按索引返回真实 uploaded/missing；记录 index/size/checksum/storageKey 异常时删除损坏记录与磁盘文件；磁盘缺失保留记录以便 2.3 重传修复。
- 指纹约定：`fingerprint = sha256(fileName + "\n" + totalSize + "\n" + lastModified + "\n" + fileHash)`（fileName 原样、lastModified 毫秒整数、fileHash 小写 64 hex）；服务端只校验 64 hex 并小写存储。
- 测试：uploads-init.spec.ts（401、中文校验/未知字段拒绝/FILE_TOO_LARGE、创建落库、0 字节、resume 刷新/磁盘缺失/大小不符/损坏记录、参数不一致 409、completed/canceled/expired 不复用、4 并发 init 唯一、多用户隔离）。
### 2.3 分片上传接口（幂等、流式、校验）

- 路由：`PUT /api/uploads/:sessionId/chunks/:index`（需登录）；controller 解析 index（`^\d{1,15}$`），service `uploadChunk(userId, sessionId, chunkIndex, req)`。
- 校验顺序：会话归属（`findFirst {id,userId}`，非本人/不存在 404 NOT_FOUND）→ 状态（EXPIRED 或 ACTIVE 过期 → 410 SESSION_EXPIRED；MERGING → 409 UPLOAD_IN_PROGRESS；CANCELED/COMPLETED/FAILED → 409 CONFLICT）→ index 范围 → 头校验（Content-Type `application/octet-stream`；Content-Length 必须为数字且等于 `getExpectedChunkSize`；X-Chunk-MD5 32 hex；否则 400 BAD_REQUEST）。
- 请求流：`createChunkVerifier`（Transform）累计字节并计算 MD5，超出预期立即报错、flush 时校验长度与 MD5（不匹配 400 `CHUNK_CHECKSUM_MISMATCH`）；`req.once("aborted"/"error"/"close")` 中断时销毁 verifier；verifier 加 no-op error 监听避免 pipeline 接管前未处理异常；finally 移除监听；错误时 `req.unpipe`/destroy 并清理临时文件。**注意 Nest 全局 JSON/urlencoded 解析器不处理 application/octet-stream，此路由直接读取 req 流。**
- 幂等并发：`UploadsService` 内置 `KeyedMutex` 按 `${sessionId}:${chunkIndex}` 串行；先查已有记录：校验值/大小一致且磁盘 `statChunk` 存在且大小一致 → `req.resume()` 丢弃请求体、刷新 expiresAt 并返回成功；不一致 → 409 CONFLICT（不读取流、不覆盖）；磁盘缺失/大小不符 → 继续流式写入修复。写入后事务内 `SELECT id FROM upload_sessions WHERE id=? FOR UPDATE` 锁定会话行，重查状态与记录：状态失效返回对应错误（MERGING 时不删除文件，其余删除）；记录存在且一致成功；存在但不同 409 并删除本次文件；不存在则 create（唯一约束兜底）+ update expiresAt。事务异常 catch 删除本次文件。
- `local-disk.storage.ts` 修复：`isNodeFsError` 用 `/^E[A-Z0-9]+$/` 判定 Node 错误码，AppException（如 CHUNK_CHECKSUM_MISMATCH）原样透传不被包成 IO_ERROR。
- 测试：`uploads-chunks.spec.ts` 覆盖单分片、多分片（5MB+1 字节尾片）、幂等、MD5 错误清理临时文件、非法头/序号/长度、已有分片冲突不覆盖、磁盘缺失/损坏修复、归属 404/匿名 401、过期/合并/取消拒绝、并发相同内容与不同内容。
## 5. 下一步任务（2.4）要点

- 实现 `POST /api/uploads/:sessionId/complete`（需登录、会话归属）：状态分支 ACTIVE 合并 / COMPLETED 幂等返回文件 / MERGING 409 `UPLOAD_IN_PROGRESS` / CANCELED/EXPIRED/FAILED 明确错误（EXPIRED 410，其余 409）。
- 并发保护：条件更新 `updateMany({ where: { id, userId, status: ACTIVE }, data: { status: MERGING } })`，受影响行数 0 走状态分支；任何失败回退 ACTIVE（保留分片）并清理临时合并文件；维护进程内 activeMerges Set 供恢复任务判断。
- 合并前预检：分片记录数量=totalChunks、序号 0..totalChunks-1 齐全、每片 `statChunk` 存在且大小=record.chunkSize；缺失则回退 ACTIVE 并 `409 UPLOAD_INCOMPLETE` details `{ missingChunks }`。0 字节 totalChunks=0 直接进入合并。
- 流式合并：async generator 按序读取分片（或 storage pipe），逐片计算 MD5 与记录比对，同时增量计算整文件 SHA-256 与总字节数，写入 `storage.writeTempMerge`（临时合并文件，失败自动清理）；某片 MD5/大小不符或读取错误 → 删除该分片记录与磁盘文件、回退 ACTIVE、返回 422 `CHUNK_CORRUPTED` details `{ missingChunks:[index] }`；总大小或整文件 SHA-256 与 session.fileHash 不符（含 0 字节空哈希）→ 删除临时文件、回退 ACTIVE、返回 422 `FILE_HASH_MISMATCH`。
- 成功后：`storage.commitTempToFinal(tempKey, extension)` 原子移动到 `files/<hash前缀>/<uuid>.<ext>`；同名去重（按 2.1 规则 `报告(1).pdf`，DB unique original_name + 冲突重试有限次数）；同一事务内 INSERT files（uploaderId/uploaderUsername 快照）、UPDATE upload_sessions 为 COMPLETED 并写 completed_file_id、DELETE upload_chunks 记录；事务失败删除最终文件、回退 ACTIVE 保留分片；成功提交后尽力删除磁盘分片目录（失败仅日志）。返回文件记录（定义 `FileItem`/mapper 供 3.x 复用：id 字符串、originalName、extension、category、mimeType、size number、uploaderId/uploaderUsername、uploadedAt/createdAt ISO）。
- 启动/定时恢复卡住的 MERGING（超过 MERGE_STALE_MINUTES 且不在 activeMerges）回退 ACTIVE 并清理临时文件（2.6 定时任务统一接入，2.4 先提供恢复方法并可在 2.6 调度）。
- 测试：create 0 字节、恰好整分片倍数、普通、缺片、坏片（篡改磁盘内容）、整文件哈希不符、并发 complete、同名并发去重、事务失败回滚；放在 uploads-complete.spec.ts。

## 6. 交接模板（新建会话时把下一待办编号与验收要求写清楚）

> 请先阅读 `AGENTS.md`、`TODO.md` 中「0.x」、`docs/HANDOFF.md`，然后按其中「每次新会话的固定流程」完成 **0.x**：实现、测试、更新 `TODO.md` 与 `docs/HANDOFF.md`、提交并推送。### 2.1 文件元数据与命名工具

- 依赖：`mime-types@3.0.2`（生产）+ `@types/mime-types`（开发）。
- `server/src/files/file-utils.ts`：extractExtension（≤32 字符）、categoryForExtension（包含需求列出的全部扩展名，视频含 mp4/webm/mov/m4v/ogv/avi/mkv，音频含 mp3/wav/m4a/ogg/flac/aac/opus）、mimeTypeForExtension（lookup 未知回退 application/octet-stream）、validateOriginalFileName（禁止空/全空白、控制字符 0x00-0x1f/0x7f、`/` `\`、`.`/`..`；≤255 Unicode 码点；不修改原文件名）、splitFileName/dedupeFileName/findAvailableFileName、calculateTotalChunks、getExpectedChunkSize。
- 注意：`validateOriginalFileName` 中控制字符检测用 charCodeAt 循环，避免 ESLint `no-control-regex`。
### 2.2 上传会话创建 / 恢复接口

- 文件：`server/src/uploads/{uploads.module.ts, uploads.controller.ts, uploads.service.ts, uploads.dto.ts, uploads-init.spec.ts}`、`server/src/files/file-validators.ts`（`@IsValidFileName`）；AppModule 已导入 `UploadsModule`。
- `POST /api/uploads/init`（需登录，200）：DTO `InitUploadDto`（fileName 不 trim、`@IsValidFileName`；totalSize `@Type(Number)` + IsInt + Min(0) + Max(MAX_SAFE_INTEGER)；fingerprint/fileHash `@Matches(/^[0-9a-fA-F]{64}$/)`）。服务端再校验：总大小 > `MAX_FILE_SIZE` → 400 `FILE_TOO_LARGE`（details.maxFileSize）；hash 小写规范化；chunkSize 用配置值，totalChunks 由 `calculateTotalChunks` 得出。
- 会话并发与复用：`$transaction` 内 `SELECT id FROM users WHERE id = ${userId} FOR UPDATE` 串行同一用户 init；先把该用户+指纹下已过期仍 ACTIVE 的会话批量标 `EXPIRED`；查 `(userId, fingerprint, ACTIVE, expiresAt > now)`；存在时校验 `totalSize` 与 `originalName` 一致，否则 409 `CONFLICT`；一致则刷新 `expiresAt` 并返回 `resumed`；不存在则创建 UUID(id)、`expiresAt = now + UPLOAD_SESSION_TTL_DAYS`，返回 `created`。已完成/已取消/已过期会话不复用（不做秒传）。
- 响应：`{ sessionId, chunkSize, totalChunks, uploadedChunks, missingChunks, status: "created"|"resumed", expiresAt(ISO) }`；`getActualChunkState(session)` 查分片记录并批量（并发 32）`statChunk` 校验磁盘存在与大小，按索引返回真实 uploaded/missing；记录 index/size/checksum/storageKey 异常时删除损坏记录与磁盘文件；磁盘缺失保留记录以便 2.3 重传修复。
- 指纹约定：`fingerprint = sha256(fileName + "\n" + totalSize + "\n" + lastModified + "\n" + fileHash)`（fileName 原样、lastModified 毫秒整数、fileHash 小写 64 hex）；服务端只校验 64 hex 并小写存储。
- 测试：uploads-init.spec.ts（401、中文校验/未知字段拒绝/FILE_TOO_LARGE、创建落库、0 字节、resume 刷新/磁盘缺失/大小不符/损坏记录、参数不一致 409、completed/canceled/expired 不复用、4 并发 init 唯一、多用户隔离）。
## 5. 下一步任务（2.3）要点

- 实现 `PUT /api/uploads/:sessionId/chunks/:index`（需登录）：校验会话归属（非本人 404 NOT_FOUND）、状态 ACTIVE 且未过期（过期 410 SESSION_EXPIRED，MERGING 409 UPLOAD_IN_PROGRESS，其他状态 409 CONFLICT）；index 范围 0..totalChunks-1；校验 `Content-Type: application/octet-stream`、`Content-Length` 等于该片预期大小、`X-Chunk-MD5` 32 位 hex，缺失/不符 400 提前拒绝（不读取 body）。
- 原始二进制流：controller 用 `@Req()` 获取 request 流，不能用 body parser/`@Body`；用 Transform 边读边计算 MD5、限制字节数（超过预期立即报错），`pipeline` 背压写入；校验失败/中断立即销毁流、storage 清理临时文件；成功则 storage.writeChunk 原子 rename；注意修复 `local-disk.storage.ts` 的 `isNodeFsError`（目前把 AppException 的字符串 code 当作 Node FS 错误，需仅识别 `/^E[A-Z0-9]+$/` 或 `syscall`），保留业务异常。
- 幂等与并发：已存在同 `(sessionId, chunkIndex)`：先查记录，校验值/大小一致且磁盘存在且大小匹配 → 消费/丢弃请求流后直接返回成功；校验值/大小不同 → 409 CONFLICT（不覆盖、不更新记录）；磁盘缺失/大小不符但记录一致 → 重新写入修复磁盘；不存在 → 流式校验写盘后 `uploadChunk.create`，捕获 P2002 唯一冲突后重查：相同则成功，不同则清理本次文件并 409；成功后滑动续期 `expiresAt = now + TTL` 并返回 `{ chunkIndex, size, checksum }`。
- 状态在写入后再次检查（会话可能已被并发取消/合并）；非本人统一 404。存储路径只用 storage 生成的 `chunks/<sessionId>/<index>.part`，不用客户端文件名。
- 集成测试：重复上传幂等、错误 MD5/错误大小/缺失头/非法 index、磁盘丢失重传修复、并发同片（含不同 checksum 冲突）、归属 404、过期/取消/合并状态拒绝、超 5MB 不整文件入内存（至少用 5MB 分片测试流式路径）；测试放在 uploads-chunks.spec.ts。

## 6. 交接模板（新建会话时把下一待办编号与验收要求写清楚）

> 请先阅读 `AGENTS.md`、`TODO.md` 中「0.x」、`docs/HANDOFF.md`，然后按其中「每次新会话的固定流程」完成 **0.x**：实现、测试、更新 `TODO.md` 与 `docs/HANDOFF.md`、提交并推送。### 2.1 文件元数据与命名工具

- 依赖：`mime-types@3.0.2`（生产）+ `@types/mime-types`（开发）。
- `server/src/files/file-utils.ts`：extractExtension（≤32 字符）、categoryForExtension（包含需求列出的全部扩展名，视频含 mp4/webm/mov/m4v/ogv/avi/mkv，音频含 mp3/wav/m4a/ogg/flac/aac/opus）、mimeTypeForExtension（lookup 未知回退 application/octet-stream）、validateOriginalFileName（禁止空/全空白、控制字符 0x00-0x1f/0x7f、`/` `\`、`.`/`..`；≤255 Unicode 码点；不修改原文件名）、splitFileName/dedupeFileName/findAvailableFileName、calculateTotalChunks、getExpectedChunkSize。
- 注意：`validateOriginalFileName` 中控制字符检测用 charCodeAt 循环，避免 ESLint `no-control-regex`。
## 5. 下一步任务（2.2）要点

- 实现 `POST /api/uploads/init`（需登录）：body `{ fileName, totalSize, fingerprint, fileHash }`，DTO 校验（fileName 用 validateOriginalFileName、totalSize 0..MAX_FILE_SIZE 超限返回 `FILE_TOO_LARGE`、fingerprint/fileHash 64 hex 小写规范化）；服务端决定 chunkSize 与 totalChunks（totalSize=0 → totalChunks=0）。
- 客户端指纹公式：`fingerprint = sha256(fileName + "\n" + totalSize + "\n" + lastModified + "\n" + fileHash)`（fileName 为原始 File.name，lastModified 为毫秒整数，fileHash 为整文件 SHA-256 小写 hex）；写入文档供前端 5.3 对齐。
- 按 `(userId, fingerprint)` 查找 `status=ACTIVE AND expiresAt > now` 的会话：存在且 totalSize/originalName 一致 → 校验已有分片记录 + 磁盘存在与大小，刷新 expiresAt，返回 `{ sessionId, chunkSize, totalChunks, uploadedChunks, missingChunks, status: "resumed", expiresAt }`；参数不一致 → 409 CONFLICT 不得误续传；不存在 → 创建新 ACTIVE 会话（id 用 crypto.randomUUID()，expiresAt=now+UPLOAD_SESSION_TTL_DAYS），返回 `status: "created"`。
- 并发安全：同一用户同一指纹并发 init 只保留一个有效 ACTIVE 会话（可用事务内 `SELECT id FROM users WHERE id=? FOR UPDATE` 串行化同一用户 init；注意不要与 1.2 的 setup_state 死锁问题混淆）。已完成/取消/过期会话不复用（不做秒传）；totalSize=0 时 uploaded/missing 均为 [] 可直接 complete。
- 会话归属校验（3.x/2.3 复用）：非本人按 404 处理；新增 `UploadsModule` 并在 AppModule 导入；测试放在 `server/src/uploads/uploads-init.spec.ts`，使用 `createTestApp` + 测试库 + 临时 DATA_DIR（建议在 test-setup.ts 设置 DATA_DIR 到 os.tmpdir 唯一目录并清理）。

## 6. 交接模板（新建会话时把下一待办编号与验收要求写清楚）

> 请先阅读 `AGENTS.md`、`TODO.md` 中「0.x」、`docs/HANDOFF.md`，然后按其中「每次新会话的固定流程」完成 **0.x**：实现、测试、更新 `TODO.md` 与 `docs/HANDOFF.md`、提交并推送。
