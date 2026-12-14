# arkiv 开发交接文档

> 本文件是跨会话交接的唯一入口，用于避免长上下文幻觉。**每完成一个功能点（TODO 编号项）必须更新本文件**，并保证与代码、TODO 一致。
> 最后更新：2026-12-14 ｜ 最近完成：7.2 ｜ 下一待办：7.3

## 1. 当前进度

- 当前阶段：阶段 0（工程初始化与基础设施）
- 下一待办：**7.3 对照需求第 5 章逐条验收**
- 已完成功能点与提交记录（最新在上）：

| 任务 | 提交 | 验证方式 |
| --- | --- | --- |
| 7.2 性能与稳定性验证 | 见本提交 | 1GB 上传/合并/下载 RSS 峰值 225MB、列表 P95 22.4ms |
| 7.1 安全自查 | `5298a7b` | 路由/路径/日志/依赖审查 + Cookie 属性单测 |
| 6.7 预览/下载/删除测试 | `96b60ea` | web 9 套件 40 用例 + 浏览器手工验收记录 |
| 6.6 下载与删除交互 | 见本提交 | FilesView 统一 downloadFile + 浏览器列表/预览删除实测 |
| 6.1-6.5 预览页面与各类型预览 | `6028f84` | web lint/typecheck/test(31)/build + 浏览器实测 PDF/PNG/SVG/WAV/MP4/DOCX、返回保留 query、预览页删除 |
| 5.6 前端上传测试 | `e77f501` | web Vitest 8 套件 31 用例 + 浏览器联调 |
| 5.5 上传界面交互 | `fc763a0` | web lint/typecheck/test(31)/build + 浏览器拖拽多分片上传/删除实测 |
| 5.2-5.4 上传队列/Worker/断点续传 | `2d20a65` | web Vitest 13 新增相关用例 + lint/typecheck/build |
| 5.1 文件列表页面 | `a4c8dde` | web lint/typecheck/test(17)/build 通过 |
| 4.7 前端基础测试 | `a3b96a2` | 根 lint/format/typecheck/test/build + 浏览器实测全流程 |
| 4.6 子管理员管理页面 | `5d6135c` | lint/typecheck/build 通过 |
| 4.5 登录/退出/修改密码 | `0b6f51c` | lint/typecheck/build + navigation 单测 |
| 4.4 首次初始化页面 | `2d918a0` | lint/typecheck/build 通过（表单规则/409/自动登录跳转） |
| 4.3 路由与路由守卫 | `b175202` | web Vitest 15 用例（含守卫 6 用例）+ build |
| 4.2 请求层与全局状态 | `8e39789` | web Vitest 9 用例 + lint/typecheck/build |
| 4.1 前端工程初始化 | `5730fdc` | lint/typecheck/test/build + dev 代理与生产静态托管实测 |
| 3.5 后端文件模块测试 | `9e35264` | 174 测试（+2MB 流式下载/Range/HEAD；阶段 3 测试汇总） |
| 3.4 文件删除接口 | `4a41268` | 173 测试（删除/并发/磁盘缺失/越权角色/孤儿文件清理） |
| 3.3 下载与内联内容接口 | `08b8ae3` | 168 测试（inline/attachment/中文文件名/Range/HEAD/401/404） |
| 3.2 流式文件读取服务 | `190c7b1` | 163 测试（Range 全边界/HEAD/416/安全头/流式销毁） |
| 3.1 文件列表与详情 | `1732d02` | 149 测试 + 10k 数据 EXPLAIN/P95 实测（≤5.2ms） |
| 2.8 上传测试汇总 | `176b004` | 141 测试（端到端并发多片流程 + 全模块测试清单核对） |
| 2.7 上传安全与异常处理 | `7abc94c` | 137 测试（归属 404/中途断开清理/并发互斥/MERGING 拒绝） |
| 2.6 过期清理与重启恢复 | `7127be1` | 135 测试（清理步骤/单飞/Cron 自动触发/重启续传） |
| 2.5 会话查询与取消 | `a28e83b` | 127 测试（实际缺失/取消清理/幂等/状态拒绝/归属） |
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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 3.5 后端文件模块测试

- `files-stream-endpoints.spec.ts` 增加 2MB 文件：完整下载内容/sha256、`bytes=-1024` 尾段、中段 Range、HEAD Content-Length 校验均通过。
- 阶段 3 完成（后端接口总览）：`GET /api/files`、`GET /api/files/:id`、`GET /api/files/:id/content`、`GET /api/files/:id/download`、`DELETE /api/files/:id`；均为登录接口，文件操作对 SUPER_ADMIN/SUB_ADMIN 开放。
- 后端阶段 0-3 共 36 套件 174 用例全部通过；所有接口统一 `/api` 前缀，错误体 `{code,message,details?}`。
## 5. 下一步任务（4.1）要点

- 阶段 4 前端初始化：`web/` 使用 Vite + Vue 3 + TS strict + Element Plus + Pinia + Vue Router + Axios + ESLint/Prettier；Element Plus 中文 locale；全局样式 PC 布局；Vite 开发代理 `/api` → 后端地址（env 可覆盖）；引入 `pdfjs-dist`、`hash-wasm` 并规划 Worker；生产构建由 NestJS 托管 `web/dist`（SPA fallback，排除 `/api`，不得暴露 data/）或统一静态服务，与 README 启动方式一致。
- 根脚本需接入：`dev` 并行 server+web（如 concurrently），`build` 构建 server+web，`start` 生产启动，`lint`/`test` 覆盖双端（注意根固定 devDependencies 问题，安装前端依赖后确认 @nestjs 仍提升在根 node_modules，必要时调整根 devDeps 或 npm overrides）。
- 完成后验证 `npm run dev` 打开前端并代理访问 `/api/health`；`npm run build` 成功；更新根脚本/README/handoff，勾选 4.1。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 4.1 前端工程初始化

- 依赖版本：vue 3.5.47、vite 7.3.8、@vitejs/plugin-vue 6.1.1、typescript ~5.9.3、vue-tsc 3.4.1、element-plus 2.14.9、pinia 3.0.4、vue-router 4.6.5、axios 1.22、pdfjs-dist 6.5.438、hash-wasm 4.13.0、vitest 5.1.2、@vue/test-utils 2.6、jsdom 31.3；根 devDependency `concurrently@10.1.0`；server 新增 `@nestjs/serve-static@5.0.5`。**注意：根 package.json 仍固定 eslint@9/jest@29/typescript@5.9，且 @nestjs/* 仍全部提升在根 node_modules；后续安装前端依赖后要复查 `ls node_modules/@nestjs`。**
- `web/` 配置：`vite.config.ts`（host 127.0.0.1、port `VITE_WEB_PORT` 默认 5173、strictPort、proxy `/api` → `VITE_API_TARGET` 默认 `http://127.0.0.1:3000`、outDir dist）；`vitest.config.ts`（environment node，include src/**/*.spec.ts）；`tsconfig.json` strict + Bundler + noUnused* + types vite/client；`eslint.config.mjs`（js recommended + tseslint recommended + pluginVue flat/essential + prettier，禁用 multi-word-component-names，禁止 v-html）；`.prettierrc`/`.prettierignore`。
- `web/src/` 当前：`main.ts`（createApp + ElementPlus zhCn locale + element-plus CSS + assets/styles.css）；`App.vue` 为 4.1 占位页（fetch `/api/health` 展示状态，4.3/4.5 会替换为路由/布局）；`env.d.ts`；`assets/styles.css`。
- 根脚本：`dev` = `concurrently -k -n server,web -c cyan,green "npm run start:dev -w server" "npm run dev -w web"`；`build` = server build && web build（web build 内含 `vue-tsc --noEmit`）；`start` = server `start:prod`；`lint`/`format:check`/`typecheck`/`test` 顺序执行双端。
- 生产静态托管：`server/src/app.module.ts` 在模块加载时检查 `web/dist/index.html` 是否存在，存在则导入 `ServeStaticModule.forRoot({ rootPath: WEB_DIST_DIR, exclude: ["/api", "/api/*path"] })`（Express 5 下必须用 `*path` 而非 `(.*)`）；`data/` 不在静态目录内。
- 验证记录：root `npm run dev` 启动后 `http://127.0.0.1:5173/` 200、`/api/health` 200；生产 `node dist/main.js` 下 `/`、`/files/123/preview` 返回 index.html，`/api/health` 200，`/api/not-exists` 统一 JSON 404；build 有 Element Plus 全量引入导致的 chunk >500kB 警告（后续可优化按需/分包，不影响功能）。
### 4.2 请求层与全局状态

- `web/src/api/http.ts`：`http = axios.create({ baseURL: "/api", withCredentials: true, timeout: 30000 })`；导出 `get/post/put/patch/del` 返回 `response.data`；拦截器将 AxiosError 转 `ApiError(code,message,status,details)`：超时 `TIMEOUT`「请求超时，请稍后重试」、无响应 `NETWORK_ERROR`「网络异常，请检查网络连接后重试」、响应体取 `code/message/details`，缺省 `HTTP_ERROR`；非 cancel 错误默认 `ElMessage({type:"error", message, grouping:true})`；401 且未 `skipAuthRedirect` 调用 `setUnauthorizedHandler` 注册回调。自定义 AxiosRequestConfig 字段 `skipErrorToast`/`skipAuthRedirect` 已做模块增强。**登录/退出/me 接口均传 skipErrorToast+skipAuthRedirect；登录页自行展示错误。**
- `web/src/api/auth.ts`：fetchSetupStatus、setupInit、login(skip toast/redirect)、logout(skip)、fetchMe(skip)、changePassword；`api/admins.ts`：listAdmins/createAdmin/updateAdminStatus/resetAdminPassword/deleteAdmin；`api/config.ts`：fetchPublicConfig。
- `stores/user.ts`（setup store）：`user/loading/isLoggedIn/isSuperAdmin/setUser/reset/fetchMe/login/logout`；fetchMe 失败清空并抛出；logout 无论接口是否成功 finally 清空本地。
- `stores/config.ts`：`config/loading/load(force)/reset`；并发 load 共享同一 pending promise；成功后缓存；`main.ts` 启动时 `void useConfigStore(pinia).load().catch(()=>undefined)` 预加载。
- `utils/`：date.ts `formatDateTime`/`formatDate`（本地时区 `YYYY-MM-DD HH:mm:ss`，非法→`—`）；file.ts `FILE_CATEGORY_LABELS/FILE_CATEGORY_OPTIONS/formatFileSize/getCategoryLabel`；confirm.ts `confirmAction`/`confirmDeleteFile`（ElMessageBox，确认 true 取消/关闭 false）。
- `main.ts`：createPinia + ElementPlus + setUnauthorizedHandler（当前用 `window.location.assign("/login?redirect=...")`，4.3 应改为 router.replace 并避免与守卫重复跳转）；App.vue 仍为占位页。
- 测试：`utils/date.spec.ts`、`utils/file.spec.ts`、`stores/config.spec.ts`、`api/http.spec.ts`（mock element-plus ElMessage 与 axios adapter，验证错误映射、401 处理、skip 选项、网络/超时提示）。
### 4.4 首次初始化页面

- `web/src/views/SetupView.vue`：Element Plus 表单与卡片布局；校验函数 validateUsername/validatePassword/validateConfirmPassword/validateDisplayName 与后端规则一致；`submitting` 防重复、回车提交；错误通过 alert 展示（`api/auth.setupInit` 已加 `skipErrorToast: true`）；409 或 code SETUP_ALREADY_DONE → setupStore.setInitialized(true) + 提示 + `router.replace("/login")`；成功 → userStore.setUser、setupStore.setInitialized(true)、`router.replace("/files")`。
- 注意：密码输入框 v-model 不加 trim；用户名与显示名称提交时 trim；显示名称空串转 null。
### 4.6 子管理员管理页面

- `AdminsView.vue` 完整实现：列表 + 加载/错误/空状态；创建/启用停用/重置密码/删除 4 类操作；`confirmAction` 统一确认弹窗；`formatDateTime` 展示创建时间；`getErrorMessage` 处理创建/重置 inline 错误；`api/admins.ts` 中 createAdmin/resetAdminPassword 设 skipErrorToast。
- 页面依赖后端 `/api/admins` 仅 SUPER_ADMIN 可访问；菜单隐藏由 MainLayout `v-if="userStore.isSuperAdmin"`，直接访问 `/admins` 由路由守卫 + RolesGuard 拦截。
### 4.7 前端基础测试

- Vitest：6 文件 17 用例（date/file/navigation/config store/http/guard）。
- 根脚本全量验证通过：lint、format:check、typecheck、test、build。
- 浏览器实测记录：初始化 → 自动登录进入文件页 → 管理员页创建子管理员 → 退出 → 子管理员登录（菜单隐藏、直接访问 /admins 被重定向并提示无权限）。测试使用测试库 `arkiv_test` 与临时 DATA_DIR，结束后已清理进程与数据。
- 阶段 4 完成。后续前端页面继续复用：`types.ts`、`api/http.ts`（支持 skip 选项与 ApiError）、`stores/{user,config,setup}.ts`、`utils/*`、`MainLayout`、`ChangePasswordDialog`。
### 5.2–5.4 上传队列、Web Worker 哈希与断点续传

- `web/src/api/uploads.ts`：initUpload/getUploadSession/putUploadChunk（Content-Type octet-stream、X-Chunk-MD5、timeout:0、skipErrorToast、signal）/completeUpload/cancelUpload；`types.ts` 增加 UploadSessionStatus/UploadSessionInfo。
- `web/src/stores/upload.ts`：结构见 TODO 5.2/5.4 记录；关键决策：每次执行（包括继续/重试）都调用 initUpload 对齐服务端实际 missingChunks（指纹相同则续传）；分片批次使用独立 AbortController 并在任一永久失败时 abort 其余在途分片；pause 时 abort 任务 controller 且 runTask catch 仅在状态仍为 hashing/uploading/merging 时置 paused，避免用户快速点击继续时旧 runTask 覆盖 waiting；成功通过 completedVersion 通知列表刷新。
- `workers/hash-core.ts`/`file-hash.worker.ts`/`utils/file-hash.ts`：真实浏览器中已验证 5MB+1 字节多分片文件上传：Worker 增量 SHA-256/指纹、Worker 分片 MD5、并发分片 PUT、合并成功，最终磁盘文件 sha256 与浏览器生成内容一致（576501ba...）。
- 测试：`workers/hash-core.spec.ts` 5 用例；`stores/upload.spec.ts` 9 用例（将在 5.6 提交并汇总）。
### 5.5 上传界面交互

- `UploadDropZone.vue`、`UploadPanel.vue` 已实现并接入 MainLayout/FilesView；说明见 TODO 5.5 记录。
- 浏览器实测：登录后拖拽 5MB+1 字节文件到上传区域 → 任务进入队列并成功 → Toast 提示合并中与上传成功 → 列表自动刷新显示新文件（5 MB）→ 服务端最终文件 sha256 与浏览器生成内容一致（576501ba...）→ 上传抽屉展示成功任务、100%、移除/清除已完成 → 表格删除按钮弹出二次确认并删除成功。
### 5.6 前端上传测试

- 提交 `web/src/stores/upload.spec.ts`（9 用例）与 `web/tsconfig.json`（types 加 node 以支持测试中 node:crypto/Buffer）。
- 阶段 5 完成：前端文件列表 + 上传队列 + Web Worker 哈希 + 断点续传 + 上传 UI 全部实现；web 8 测试文件 31 用例通过；浏览器联调通过。
- 前端后续复用：`api/files.ts`、`api/uploads.ts`、`stores/upload.ts`（completedVersion/lastCompletedFile）、`components/UploadPanel.vue`/`UploadDropZone.vue`、`utils/file-hash.ts`、`workers/*`。
### 6.1–6.5 预览页面框架与各类型预览

- 文件：`views/PreviewView.vue`、`components/PreviewFallback.vue`、`components/UnsupportedPreview.vue`、`components/PdfPreview.vue`、`components/ImagePreview.vue`、`components/MediaPreview.vue`、`utils/download.ts`；`env.d.ts` 增加 `declare module "*?url"`。
- PDF.js v6 注意：`PDFDocumentProxy` 没有 `destroy()`，销毁使用 `loadingTask.destroy()`；`page.render({ canvas, canvasContext, viewport })` 需要同时传 canvas 与 viewport；输出清晰度使用 scale*dpr 生成 outputViewport 并设置 canvas 宽高与 CSS 宽高；`RenderingCancelledException`/PasswordException 需识别。
- 浏览器实测记录：PDF 渲染成功；PNG/SVG natural size 正确；WAV/MP4 readyState=4、duration/分辨率正确；DOCX 不支持卡片正常；列表带 query 进预览返回保留 query；预览页删除确认返回 /files 且行消失。
### 6.6 下载与删除交互

- FilesView `handleDownload` 改为调用 `downloadFile(item.id)`（`utils/download.ts`）；PreviewView 此前已接入。删除确认/返回/刷新逻辑浏览器实测通过。
### 6.7 前端预览/下载/删除测试

- 新增 `PreviewView.spec.ts` 9 用例；浏览器验收记录见 TODO 6.7 备注。
- 阶段 6 完成；前端全部功能页面已实现：登录/初始化/账号管理/文件列表/上传队列/预览（PDF/图片/音视频/不支持）/下载/删除。
## 5. 下一步任务（7.1）要点

- 阶段 7：按 TODO 7.1 安全自查逐项核对（服务端鉴权/归属/路径/响应头/XSS/密码日志/Cookie/参数化查询/初始化并发/会话失效/数据目录隔离/.env 忽略/npm audit），必要时补充修复与测试；随后 7.2 性能稳定性、7.3 验收 11 条、7.4 README、7.5 收尾。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 3.5 后端文件模块测试

- `files-stream-endpoints.spec.ts` 增加 2MB 文件：完整下载内容/sha256、`bytes=-1024` 尾段、中段 Range、HEAD Content-Length 校验均通过。
- 阶段 3 完成（后端接口总览）：`GET /api/files`、`GET /api/files/:id`、`GET /api/files/:id/content`、`GET /api/files/:id/download`、`DELETE /api/files/:id`；均为登录接口，文件操作对 SUPER_ADMIN/SUB_ADMIN 开放。
- 后端阶段 0-3 共 36 套件 174 用例全部通过；所有接口统一 `/api` 前缀，错误体 `{code,message,details?}`。
## 5. 下一步任务（4.1）要点

- 阶段 4 前端初始化：`web/` 使用 Vite + Vue 3 + TS strict + Element Plus + Pinia + Vue Router + Axios + ESLint/Prettier；Element Plus 中文 locale；全局样式 PC 布局；Vite 开发代理 `/api` → 后端地址（env 可覆盖）；引入 `pdfjs-dist`、`hash-wasm` 并规划 Worker；生产构建由 NestJS 托管 `web/dist`（SPA fallback，排除 `/api`，不得暴露 data/）或统一静态服务，与 README 启动方式一致。
- 根脚本需接入：`dev` 并行 server+web（如 concurrently），`build` 构建 server+web，`start` 生产启动，`lint`/`test` 覆盖双端（注意根固定 devDependencies 问题，安装前端依赖后确认 @nestjs 仍提升在根 node_modules，必要时调整根 devDeps 或 npm overrides）。
- 完成后验证 `npm run dev` 打开前端并代理访问 `/api/health`；`npm run build` 成功；更新根脚本/README/handoff，勾选 4.1。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 4.1 前端工程初始化

- 依赖版本：vue 3.5.47、vite 7.3.8、@vitejs/plugin-vue 6.1.1、typescript ~5.9.3、vue-tsc 3.4.1、element-plus 2.14.9、pinia 3.0.4、vue-router 4.6.5、axios 1.22、pdfjs-dist 6.5.438、hash-wasm 4.13.0、vitest 5.1.2、@vue/test-utils 2.6、jsdom 31.3；根 devDependency `concurrently@10.1.0`；server 新增 `@nestjs/serve-static@5.0.5`。**注意：根 package.json 仍固定 eslint@9/jest@29/typescript@5.9，且 @nestjs/* 仍全部提升在根 node_modules；后续安装前端依赖后要复查 `ls node_modules/@nestjs`。**
- `web/` 配置：`vite.config.ts`（host 127.0.0.1、port `VITE_WEB_PORT` 默认 5173、strictPort、proxy `/api` → `VITE_API_TARGET` 默认 `http://127.0.0.1:3000`、outDir dist）；`vitest.config.ts`（environment node，include src/**/*.spec.ts）；`tsconfig.json` strict + Bundler + noUnused* + types vite/client；`eslint.config.mjs`（js recommended + tseslint recommended + pluginVue flat/essential + prettier，禁用 multi-word-component-names，禁止 v-html）；`.prettierrc`/`.prettierignore`。
- `web/src/` 当前：`main.ts`（createApp + ElementPlus zhCn locale + element-plus CSS + assets/styles.css）；`App.vue` 为 4.1 占位页（fetch `/api/health` 展示状态，4.3/4.5 会替换为路由/布局）；`env.d.ts`；`assets/styles.css`。
- 根脚本：`dev` = `concurrently -k -n server,web -c cyan,green "npm run start:dev -w server" "npm run dev -w web"`；`build` = server build && web build（web build 内含 `vue-tsc --noEmit`）；`start` = server `start:prod`；`lint`/`format:check`/`typecheck`/`test` 顺序执行双端。
- 生产静态托管：`server/src/app.module.ts` 在模块加载时检查 `web/dist/index.html` 是否存在，存在则导入 `ServeStaticModule.forRoot({ rootPath: WEB_DIST_DIR, exclude: ["/api", "/api/*path"] })`（Express 5 下必须用 `*path` 而非 `(.*)`）；`data/` 不在静态目录内。
- 验证记录：root `npm run dev` 启动后 `http://127.0.0.1:5173/` 200、`/api/health` 200；生产 `node dist/main.js` 下 `/`、`/files/123/preview` 返回 index.html，`/api/health` 200，`/api/not-exists` 统一 JSON 404；build 有 Element Plus 全量引入导致的 chunk >500kB 警告（后续可优化按需/分包，不影响功能）。
### 4.2 请求层与全局状态

- `web/src/api/http.ts`：`http = axios.create({ baseURL: "/api", withCredentials: true, timeout: 30000 })`；导出 `get/post/put/patch/del` 返回 `response.data`；拦截器将 AxiosError 转 `ApiError(code,message,status,details)`：超时 `TIMEOUT`「请求超时，请稍后重试」、无响应 `NETWORK_ERROR`「网络异常，请检查网络连接后重试」、响应体取 `code/message/details`，缺省 `HTTP_ERROR`；非 cancel 错误默认 `ElMessage({type:"error", message, grouping:true})`；401 且未 `skipAuthRedirect` 调用 `setUnauthorizedHandler` 注册回调。自定义 AxiosRequestConfig 字段 `skipErrorToast`/`skipAuthRedirect` 已做模块增强。**登录/退出/me 接口均传 skipErrorToast+skipAuthRedirect；登录页自行展示错误。**
- `web/src/api/auth.ts`：fetchSetupStatus、setupInit、login(skip toast/redirect)、logout(skip)、fetchMe(skip)、changePassword；`api/admins.ts`：listAdmins/createAdmin/updateAdminStatus/resetAdminPassword/deleteAdmin；`api/config.ts`：fetchPublicConfig。
- `stores/user.ts`（setup store）：`user/loading/isLoggedIn/isSuperAdmin/setUser/reset/fetchMe/login/logout`；fetchMe 失败清空并抛出；logout 无论接口是否成功 finally 清空本地。
- `stores/config.ts`：`config/loading/load(force)/reset`；并发 load 共享同一 pending promise；成功后缓存；`main.ts` 启动时 `void useConfigStore(pinia).load().catch(()=>undefined)` 预加载。
- `utils/`：date.ts `formatDateTime`/`formatDate`（本地时区 `YYYY-MM-DD HH:mm:ss`，非法→`—`）；file.ts `FILE_CATEGORY_LABELS/FILE_CATEGORY_OPTIONS/formatFileSize/getCategoryLabel`；confirm.ts `confirmAction`/`confirmDeleteFile`（ElMessageBox，确认 true 取消/关闭 false）。
- `main.ts`：createPinia + ElementPlus + setUnauthorizedHandler（当前用 `window.location.assign("/login?redirect=...")`，4.3 应改为 router.replace 并避免与守卫重复跳转）；App.vue 仍为占位页。
- 测试：`utils/date.spec.ts`、`utils/file.spec.ts`、`stores/config.spec.ts`、`api/http.spec.ts`（mock element-plus ElMessage 与 axios adapter，验证错误映射、401 处理、skip 选项、网络/超时提示）。
### 4.4 首次初始化页面

- `web/src/views/SetupView.vue`：Element Plus 表单与卡片布局；校验函数 validateUsername/validatePassword/validateConfirmPassword/validateDisplayName 与后端规则一致；`submitting` 防重复、回车提交；错误通过 alert 展示（`api/auth.setupInit` 已加 `skipErrorToast: true`）；409 或 code SETUP_ALREADY_DONE → setupStore.setInitialized(true) + 提示 + `router.replace("/login")`；成功 → userStore.setUser、setupStore.setInitialized(true)、`router.replace("/files")`。
- 注意：密码输入框 v-model 不加 trim；用户名与显示名称提交时 trim；显示名称空串转 null。
### 4.6 子管理员管理页面

- `AdminsView.vue` 完整实现：列表 + 加载/错误/空状态；创建/启用停用/重置密码/删除 4 类操作；`confirmAction` 统一确认弹窗；`formatDateTime` 展示创建时间；`getErrorMessage` 处理创建/重置 inline 错误；`api/admins.ts` 中 createAdmin/resetAdminPassword 设 skipErrorToast。
- 页面依赖后端 `/api/admins` 仅 SUPER_ADMIN 可访问；菜单隐藏由 MainLayout `v-if="userStore.isSuperAdmin"`，直接访问 `/admins` 由路由守卫 + RolesGuard 拦截。
### 4.7 前端基础测试

- Vitest：6 文件 17 用例（date/file/navigation/config store/http/guard）。
- 根脚本全量验证通过：lint、format:check、typecheck、test、build。
- 浏览器实测记录：初始化 → 自动登录进入文件页 → 管理员页创建子管理员 → 退出 → 子管理员登录（菜单隐藏、直接访问 /admins 被重定向并提示无权限）。测试使用测试库 `arkiv_test` 与临时 DATA_DIR，结束后已清理进程与数据。
- 阶段 4 完成。后续前端页面继续复用：`types.ts`、`api/http.ts`（支持 skip 选项与 ApiError）、`stores/{user,config,setup}.ts`、`utils/*`、`MainLayout`、`ChangePasswordDialog`。
### 5.2–5.4 上传队列、Web Worker 哈希与断点续传

- `web/src/api/uploads.ts`：initUpload/getUploadSession/putUploadChunk（Content-Type octet-stream、X-Chunk-MD5、timeout:0、skipErrorToast、signal）/completeUpload/cancelUpload；`types.ts` 增加 UploadSessionStatus/UploadSessionInfo。
- `web/src/stores/upload.ts`：结构见 TODO 5.2/5.4 记录；关键决策：每次执行（包括继续/重试）都调用 initUpload 对齐服务端实际 missingChunks（指纹相同则续传）；分片批次使用独立 AbortController 并在任一永久失败时 abort 其余在途分片；pause 时 abort 任务 controller 且 runTask catch 仅在状态仍为 hashing/uploading/merging 时置 paused，避免用户快速点击继续时旧 runTask 覆盖 waiting；成功通过 completedVersion 通知列表刷新。
- `workers/hash-core.ts`/`file-hash.worker.ts`/`utils/file-hash.ts`：真实浏览器中已验证 5MB+1 字节多分片文件上传：Worker 增量 SHA-256/指纹、Worker 分片 MD5、并发分片 PUT、合并成功，最终磁盘文件 sha256 与浏览器生成内容一致（576501ba...）。
- 测试：`workers/hash-core.spec.ts` 5 用例；`stores/upload.spec.ts` 9 用例（将在 5.6 提交并汇总）。
### 5.5 上传界面交互

- `UploadDropZone.vue`、`UploadPanel.vue` 已实现并接入 MainLayout/FilesView；说明见 TODO 5.5 记录。
- 浏览器实测：登录后拖拽 5MB+1 字节文件到上传区域 → 任务进入队列并成功 → Toast 提示合并中与上传成功 → 列表自动刷新显示新文件（5 MB）→ 服务端最终文件 sha256 与浏览器生成内容一致（576501ba...）→ 上传抽屉展示成功任务、100%、移除/清除已完成 → 表格删除按钮弹出二次确认并删除成功。
### 5.6 前端上传测试

- 提交 `web/src/stores/upload.spec.ts`（9 用例）与 `web/tsconfig.json`（types 加 node 以支持测试中 node:crypto/Buffer）。
- 阶段 5 完成：前端文件列表 + 上传队列 + Web Worker 哈希 + 断点续传 + 上传 UI 全部实现；web 8 测试文件 31 用例通过；浏览器联调通过。
- 前端后续复用：`api/files.ts`、`api/uploads.ts`、`stores/upload.ts`（completedVersion/lastCompletedFile）、`components/UploadPanel.vue`/`UploadDropZone.vue`、`utils/file-hash.ts`、`workers/*`。
### 6.1–6.5 预览页面框架与各类型预览

- 文件：`views/PreviewView.vue`、`components/PreviewFallback.vue`、`components/UnsupportedPreview.vue`、`components/PdfPreview.vue`、`components/ImagePreview.vue`、`components/MediaPreview.vue`、`utils/download.ts`；`env.d.ts` 增加 `declare module "*?url"`。
- PDF.js v6 注意：`PDFDocumentProxy` 没有 `destroy()`，销毁使用 `loadingTask.destroy()`；`page.render({ canvas, canvasContext, viewport })` 需要同时传 canvas 与 viewport；输出清晰度使用 scale*dpr 生成 outputViewport 并设置 canvas 宽高与 CSS 宽高；`RenderingCancelledException`/PasswordException 需识别。
- 浏览器实测记录：PDF 渲染成功；PNG/SVG natural size 正确；WAV/MP4 readyState=4、duration/分辨率正确；DOCX 不支持卡片正常；列表带 query 进预览返回保留 query；预览页删除确认返回 /files 且行消失。
### 6.6 下载与删除交互

- FilesView `handleDownload` 改为调用 `downloadFile(item.id)`（`utils/download.ts`）；PreviewView 此前已接入。删除确认/返回/刷新逻辑浏览器实测通过。
### 7.1 安全自查清单

- 新增 `auth-session.service.spec.ts` 验证 Cookie httpOnly/sameSite=lax/path/secure 属性及清除 Cookie；逐项自查结果见 TODO 7.1 备注（接口鉴权、归属、路径、XSS、日志脱敏、SQL 参数化、初始化并发、会话失效、静态隔离、依赖审计说明）。
- 依赖审计注意：`npm audit --omit=dev` 的 4 high 来自 Prisma CLI `@prisma/config` 的 deepmerge-ts/effect（devOptional，运行时未加载）；升级 Prisma 7 需要 prisma.config.ts/驱动适配器改动，暂记录接受。
### 7.2 性能与稳定性验证

- 1GB 实测结果见 TODO 7.2 备注；关键：RSS 峰值 225MB（基线 116MB）跨上传/合并/下载保持平稳，1GB 文件 sha256 与 Range 校验一致，上传期间列表 P95 22.4ms、登录 13.5–18ms。
- 10k 列表 P95≤5.2ms（3.1 记录）；稳定性自动化测试与 SIGTERM 优雅退出已验证；Prisma 池默认 10、事务保持短小。
## 5. 下一步任务（7.3）要点

- 在真实本地dev库 `arkiv` 上按 README 从零跑通全流程并逐项验收 11 条（初始化/登录/退出/未登录 401；子管理员生命周期与文件保留；单个/批量/拖拽上传、暂停继续、失败重试、同名重命名、超限提示；1GB 分片上传合并一致；断点续传/刷新重选/服务重启续传/清理；列表分页倒序搜索筛选；PDF/图片/视频/音频/Office 预览与下载提示；下载中文名/内容/大小；删除二次确认与失效/磁盘清理；重启保留数据/MySQL 迁移；README 可复现启动）。必要时用浏览器与 curl 实测并修复问题。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 3.5 后端文件模块测试

- `files-stream-endpoints.spec.ts` 增加 2MB 文件：完整下载内容/sha256、`bytes=-1024` 尾段、中段 Range、HEAD Content-Length 校验均通过。
- 阶段 3 完成（后端接口总览）：`GET /api/files`、`GET /api/files/:id`、`GET /api/files/:id/content`、`GET /api/files/:id/download`、`DELETE /api/files/:id`；均为登录接口，文件操作对 SUPER_ADMIN/SUB_ADMIN 开放。
- 后端阶段 0-3 共 36 套件 174 用例全部通过；所有接口统一 `/api` 前缀，错误体 `{code,message,details?}`。
## 5. 下一步任务（4.1）要点

- 阶段 4 前端初始化：`web/` 使用 Vite + Vue 3 + TS strict + Element Plus + Pinia + Vue Router + Axios + ESLint/Prettier；Element Plus 中文 locale；全局样式 PC 布局；Vite 开发代理 `/api` → 后端地址（env 可覆盖）；引入 `pdfjs-dist`、`hash-wasm` 并规划 Worker；生产构建由 NestJS 托管 `web/dist`（SPA fallback，排除 `/api`，不得暴露 data/）或统一静态服务，与 README 启动方式一致。
- 根脚本需接入：`dev` 并行 server+web（如 concurrently），`build` 构建 server+web，`start` 生产启动，`lint`/`test` 覆盖双端（注意根固定 devDependencies 问题，安装前端依赖后确认 @nestjs 仍提升在根 node_modules，必要时调整根 devDeps 或 npm overrides）。
- 完成后验证 `npm run dev` 打开前端并代理访问 `/api/health`；`npm run build` 成功；更新根脚本/README/handoff，勾选 4.1。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 4.1 前端工程初始化

- 依赖版本：vue 3.5.47、vite 7.3.8、@vitejs/plugin-vue 6.1.1、typescript ~5.9.3、vue-tsc 3.4.1、element-plus 2.14.9、pinia 3.0.4、vue-router 4.6.5、axios 1.22、pdfjs-dist 6.5.438、hash-wasm 4.13.0、vitest 5.1.2、@vue/test-utils 2.6、jsdom 31.3；根 devDependency `concurrently@10.1.0`；server 新增 `@nestjs/serve-static@5.0.5`。**注意：根 package.json 仍固定 eslint@9/jest@29/typescript@5.9，且 @nestjs/* 仍全部提升在根 node_modules；后续安装前端依赖后要复查 `ls node_modules/@nestjs`。**
- `web/` 配置：`vite.config.ts`（host 127.0.0.1、port `VITE_WEB_PORT` 默认 5173、strictPort、proxy `/api` → `VITE_API_TARGET` 默认 `http://127.0.0.1:3000`、outDir dist）；`vitest.config.ts`（environment node，include src/**/*.spec.ts）；`tsconfig.json` strict + Bundler + noUnused* + types vite/client；`eslint.config.mjs`（js recommended + tseslint recommended + pluginVue flat/essential + prettier，禁用 multi-word-component-names，禁止 v-html）；`.prettierrc`/`.prettierignore`。
- `web/src/` 当前：`main.ts`（createApp + ElementPlus zhCn locale + element-plus CSS + assets/styles.css）；`App.vue` 为 4.1 占位页（fetch `/api/health` 展示状态，4.3/4.5 会替换为路由/布局）；`env.d.ts`；`assets/styles.css`。
- 根脚本：`dev` = `concurrently -k -n server,web -c cyan,green "npm run start:dev -w server" "npm run dev -w web"`；`build` = server build && web build（web build 内含 `vue-tsc --noEmit`）；`start` = server `start:prod`；`lint`/`format:check`/`typecheck`/`test` 顺序执行双端。
- 生产静态托管：`server/src/app.module.ts` 在模块加载时检查 `web/dist/index.html` 是否存在，存在则导入 `ServeStaticModule.forRoot({ rootPath: WEB_DIST_DIR, exclude: ["/api", "/api/*path"] })`（Express 5 下必须用 `*path` 而非 `(.*)`）；`data/` 不在静态目录内。
- 验证记录：root `npm run dev` 启动后 `http://127.0.0.1:5173/` 200、`/api/health` 200；生产 `node dist/main.js` 下 `/`、`/files/123/preview` 返回 index.html，`/api/health` 200，`/api/not-exists` 统一 JSON 404；build 有 Element Plus 全量引入导致的 chunk >500kB 警告（后续可优化按需/分包，不影响功能）。
### 4.2 请求层与全局状态

- `web/src/api/http.ts`：`http = axios.create({ baseURL: "/api", withCredentials: true, timeout: 30000 })`；导出 `get/post/put/patch/del` 返回 `response.data`；拦截器将 AxiosError 转 `ApiError(code,message,status,details)`：超时 `TIMEOUT`「请求超时，请稍后重试」、无响应 `NETWORK_ERROR`「网络异常，请检查网络连接后重试」、响应体取 `code/message/details`，缺省 `HTTP_ERROR`；非 cancel 错误默认 `ElMessage({type:"error", message, grouping:true})`；401 且未 `skipAuthRedirect` 调用 `setUnauthorizedHandler` 注册回调。自定义 AxiosRequestConfig 字段 `skipErrorToast`/`skipAuthRedirect` 已做模块增强。**登录/退出/me 接口均传 skipErrorToast+skipAuthRedirect；登录页自行展示错误。**
- `web/src/api/auth.ts`：fetchSetupStatus、setupInit、login(skip toast/redirect)、logout(skip)、fetchMe(skip)、changePassword；`api/admins.ts`：listAdmins/createAdmin/updateAdminStatus/resetAdminPassword/deleteAdmin；`api/config.ts`：fetchPublicConfig。
- `stores/user.ts`（setup store）：`user/loading/isLoggedIn/isSuperAdmin/setUser/reset/fetchMe/login/logout`；fetchMe 失败清空并抛出；logout 无论接口是否成功 finally 清空本地。
- `stores/config.ts`：`config/loading/load(force)/reset`；并发 load 共享同一 pending promise；成功后缓存；`main.ts` 启动时 `void useConfigStore(pinia).load().catch(()=>undefined)` 预加载。
- `utils/`：date.ts `formatDateTime`/`formatDate`（本地时区 `YYYY-MM-DD HH:mm:ss`，非法→`—`）；file.ts `FILE_CATEGORY_LABELS/FILE_CATEGORY_OPTIONS/formatFileSize/getCategoryLabel`；confirm.ts `confirmAction`/`confirmDeleteFile`（ElMessageBox，确认 true 取消/关闭 false）。
- `main.ts`：createPinia + ElementPlus + setUnauthorizedHandler（当前用 `window.location.assign("/login?redirect=...")`，4.3 应改为 router.replace 并避免与守卫重复跳转）；App.vue 仍为占位页。
- 测试：`utils/date.spec.ts`、`utils/file.spec.ts`、`stores/config.spec.ts`、`api/http.spec.ts`（mock element-plus ElMessage 与 axios adapter，验证错误映射、401 处理、skip 选项、网络/超时提示）。
### 4.4 首次初始化页面

- `web/src/views/SetupView.vue`：Element Plus 表单与卡片布局；校验函数 validateUsername/validatePassword/validateConfirmPassword/validateDisplayName 与后端规则一致；`submitting` 防重复、回车提交；错误通过 alert 展示（`api/auth.setupInit` 已加 `skipErrorToast: true`）；409 或 code SETUP_ALREADY_DONE → setupStore.setInitialized(true) + 提示 + `router.replace("/login")`；成功 → userStore.setUser、setupStore.setInitialized(true)、`router.replace("/files")`。
- 注意：密码输入框 v-model 不加 trim；用户名与显示名称提交时 trim；显示名称空串转 null。
### 4.6 子管理员管理页面

- `AdminsView.vue` 完整实现：列表 + 加载/错误/空状态；创建/启用停用/重置密码/删除 4 类操作；`confirmAction` 统一确认弹窗；`formatDateTime` 展示创建时间；`getErrorMessage` 处理创建/重置 inline 错误；`api/admins.ts` 中 createAdmin/resetAdminPassword 设 skipErrorToast。
- 页面依赖后端 `/api/admins` 仅 SUPER_ADMIN 可访问；菜单隐藏由 MainLayout `v-if="userStore.isSuperAdmin"`，直接访问 `/admins` 由路由守卫 + RolesGuard 拦截。
### 4.7 前端基础测试

- Vitest：6 文件 17 用例（date/file/navigation/config store/http/guard）。
- 根脚本全量验证通过：lint、format:check、typecheck、test、build。
- 浏览器实测记录：初始化 → 自动登录进入文件页 → 管理员页创建子管理员 → 退出 → 子管理员登录（菜单隐藏、直接访问 /admins 被重定向并提示无权限）。测试使用测试库 `arkiv_test` 与临时 DATA_DIR，结束后已清理进程与数据。
- 阶段 4 完成。后续前端页面继续复用：`types.ts`、`api/http.ts`（支持 skip 选项与 ApiError）、`stores/{user,config,setup}.ts`、`utils/*`、`MainLayout`、`ChangePasswordDialog`。
### 5.2–5.4 上传队列、Web Worker 哈希与断点续传

- `web/src/api/uploads.ts`：initUpload/getUploadSession/putUploadChunk（Content-Type octet-stream、X-Chunk-MD5、timeout:0、skipErrorToast、signal）/completeUpload/cancelUpload；`types.ts` 增加 UploadSessionStatus/UploadSessionInfo。
- `web/src/stores/upload.ts`：结构见 TODO 5.2/5.4 记录；关键决策：每次执行（包括继续/重试）都调用 initUpload 对齐服务端实际 missingChunks（指纹相同则续传）；分片批次使用独立 AbortController 并在任一永久失败时 abort 其余在途分片；pause 时 abort 任务 controller 且 runTask catch 仅在状态仍为 hashing/uploading/merging 时置 paused，避免用户快速点击继续时旧 runTask 覆盖 waiting；成功通过 completedVersion 通知列表刷新。
- `workers/hash-core.ts`/`file-hash.worker.ts`/`utils/file-hash.ts`：真实浏览器中已验证 5MB+1 字节多分片文件上传：Worker 增量 SHA-256/指纹、Worker 分片 MD5、并发分片 PUT、合并成功，最终磁盘文件 sha256 与浏览器生成内容一致（576501ba...）。
- 测试：`workers/hash-core.spec.ts` 5 用例；`stores/upload.spec.ts` 9 用例（将在 5.6 提交并汇总）。
### 5.5 上传界面交互

- `UploadDropZone.vue`、`UploadPanel.vue` 已实现并接入 MainLayout/FilesView；说明见 TODO 5.5 记录。
- 浏览器实测：登录后拖拽 5MB+1 字节文件到上传区域 → 任务进入队列并成功 → Toast 提示合并中与上传成功 → 列表自动刷新显示新文件（5 MB）→ 服务端最终文件 sha256 与浏览器生成内容一致（576501ba...）→ 上传抽屉展示成功任务、100%、移除/清除已完成 → 表格删除按钮弹出二次确认并删除成功。
### 5.6 前端上传测试

- 提交 `web/src/stores/upload.spec.ts`（9 用例）与 `web/tsconfig.json`（types 加 node 以支持测试中 node:crypto/Buffer）。
- 阶段 5 完成：前端文件列表 + 上传队列 + Web Worker 哈希 + 断点续传 + 上传 UI 全部实现；web 8 测试文件 31 用例通过；浏览器联调通过。
- 前端后续复用：`api/files.ts`、`api/uploads.ts`、`stores/upload.ts`（completedVersion/lastCompletedFile）、`components/UploadPanel.vue`/`UploadDropZone.vue`、`utils/file-hash.ts`、`workers/*`。
### 6.1–6.5 预览页面框架与各类型预览

- 文件：`views/PreviewView.vue`、`components/PreviewFallback.vue`、`components/UnsupportedPreview.vue`、`components/PdfPreview.vue`、`components/ImagePreview.vue`、`components/MediaPreview.vue`、`utils/download.ts`；`env.d.ts` 增加 `declare module "*?url"`。
- PDF.js v6 注意：`PDFDocumentProxy` 没有 `destroy()`，销毁使用 `loadingTask.destroy()`；`page.render({ canvas, canvasContext, viewport })` 需要同时传 canvas 与 viewport；输出清晰度使用 scale*dpr 生成 outputViewport 并设置 canvas 宽高与 CSS 宽高；`RenderingCancelledException`/PasswordException 需识别。
- 浏览器实测记录：PDF 渲染成功；PNG/SVG natural size 正确；WAV/MP4 readyState=4、duration/分辨率正确；DOCX 不支持卡片正常；列表带 query 进预览返回保留 query；预览页删除确认返回 /files 且行消失。
### 6.6 下载与删除交互

- FilesView `handleDownload` 改为调用 `downloadFile(item.id)`（`utils/download.ts`）；PreviewView 此前已接入。删除确认/返回/刷新逻辑浏览器实测通过。
### 6.7 前端预览/下载/删除测试

- 新增 `PreviewView.spec.ts` 9 用例；浏览器验收记录见 TODO 6.7 备注。
- 阶段 6 完成；前端全部功能页面已实现：登录/初始化/账号管理/文件列表/上传队列/预览（PDF/图片/音视频/不支持）/下载/删除。
## 5. 下一步任务（7.1）要点

- 阶段 7：按 TODO 7.1 安全自查逐项核对（服务端鉴权/归属/路径/响应头/XSS/密码日志/Cookie/参数化查询/初始化并发/会话失效/数据目录隔离/.env 忽略/npm audit），必要时补充修复与测试；随后 7.2 性能稳定性、7.3 验收 11 条、7.4 README、7.5 收尾。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 3.5 后端文件模块测试

- `files-stream-endpoints.spec.ts` 增加 2MB 文件：完整下载内容/sha256、`bytes=-1024` 尾段、中段 Range、HEAD Content-Length 校验均通过。
- 阶段 3 完成（后端接口总览）：`GET /api/files`、`GET /api/files/:id`、`GET /api/files/:id/content`、`GET /api/files/:id/download`、`DELETE /api/files/:id`；均为登录接口，文件操作对 SUPER_ADMIN/SUB_ADMIN 开放。
- 后端阶段 0-3 共 36 套件 174 用例全部通过；所有接口统一 `/api` 前缀，错误体 `{code,message,details?}`。
## 5. 下一步任务（4.1）要点

- 阶段 4 前端初始化：`web/` 使用 Vite + Vue 3 + TS strict + Element Plus + Pinia + Vue Router + Axios + ESLint/Prettier；Element Plus 中文 locale；全局样式 PC 布局；Vite 开发代理 `/api` → 后端地址（env 可覆盖）；引入 `pdfjs-dist`、`hash-wasm` 并规划 Worker；生产构建由 NestJS 托管 `web/dist`（SPA fallback，排除 `/api`，不得暴露 data/）或统一静态服务，与 README 启动方式一致。
- 根脚本需接入：`dev` 并行 server+web（如 concurrently），`build` 构建 server+web，`start` 生产启动，`lint`/`test` 覆盖双端（注意根固定 devDependencies 问题，安装前端依赖后确认 @nestjs 仍提升在根 node_modules，必要时调整根 devDeps 或 npm overrides）。
- 完成后验证 `npm run dev` 打开前端并代理访问 `/api/health`；`npm run build` 成功；更新根脚本/README/handoff，勾选 4.1。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 4.1 前端工程初始化

- 依赖版本：vue 3.5.47、vite 7.3.8、@vitejs/plugin-vue 6.1.1、typescript ~5.9.3、vue-tsc 3.4.1、element-plus 2.14.9、pinia 3.0.4、vue-router 4.6.5、axios 1.22、pdfjs-dist 6.5.438、hash-wasm 4.13.0、vitest 5.1.2、@vue/test-utils 2.6、jsdom 31.3；根 devDependency `concurrently@10.1.0`；server 新增 `@nestjs/serve-static@5.0.5`。**注意：根 package.json 仍固定 eslint@9/jest@29/typescript@5.9，且 @nestjs/* 仍全部提升在根 node_modules；后续安装前端依赖后要复查 `ls node_modules/@nestjs`。**
- `web/` 配置：`vite.config.ts`（host 127.0.0.1、port `VITE_WEB_PORT` 默认 5173、strictPort、proxy `/api` → `VITE_API_TARGET` 默认 `http://127.0.0.1:3000`、outDir dist）；`vitest.config.ts`（environment node，include src/**/*.spec.ts）；`tsconfig.json` strict + Bundler + noUnused* + types vite/client；`eslint.config.mjs`（js recommended + tseslint recommended + pluginVue flat/essential + prettier，禁用 multi-word-component-names，禁止 v-html）；`.prettierrc`/`.prettierignore`。
- `web/src/` 当前：`main.ts`（createApp + ElementPlus zhCn locale + element-plus CSS + assets/styles.css）；`App.vue` 为 4.1 占位页（fetch `/api/health` 展示状态，4.3/4.5 会替换为路由/布局）；`env.d.ts`；`assets/styles.css`。
- 根脚本：`dev` = `concurrently -k -n server,web -c cyan,green "npm run start:dev -w server" "npm run dev -w web"`；`build` = server build && web build（web build 内含 `vue-tsc --noEmit`）；`start` = server `start:prod`；`lint`/`format:check`/`typecheck`/`test` 顺序执行双端。
- 生产静态托管：`server/src/app.module.ts` 在模块加载时检查 `web/dist/index.html` 是否存在，存在则导入 `ServeStaticModule.forRoot({ rootPath: WEB_DIST_DIR, exclude: ["/api", "/api/*path"] })`（Express 5 下必须用 `*path` 而非 `(.*)`）；`data/` 不在静态目录内。
- 验证记录：root `npm run dev` 启动后 `http://127.0.0.1:5173/` 200、`/api/health` 200；生产 `node dist/main.js` 下 `/`、`/files/123/preview` 返回 index.html，`/api/health` 200，`/api/not-exists` 统一 JSON 404；build 有 Element Plus 全量引入导致的 chunk >500kB 警告（后续可优化按需/分包，不影响功能）。
### 4.2 请求层与全局状态

- `web/src/api/http.ts`：`http = axios.create({ baseURL: "/api", withCredentials: true, timeout: 30000 })`；导出 `get/post/put/patch/del` 返回 `response.data`；拦截器将 AxiosError 转 `ApiError(code,message,status,details)`：超时 `TIMEOUT`「请求超时，请稍后重试」、无响应 `NETWORK_ERROR`「网络异常，请检查网络连接后重试」、响应体取 `code/message/details`，缺省 `HTTP_ERROR`；非 cancel 错误默认 `ElMessage({type:"error", message, grouping:true})`；401 且未 `skipAuthRedirect` 调用 `setUnauthorizedHandler` 注册回调。自定义 AxiosRequestConfig 字段 `skipErrorToast`/`skipAuthRedirect` 已做模块增强。**登录/退出/me 接口均传 skipErrorToast+skipAuthRedirect；登录页自行展示错误。**
- `web/src/api/auth.ts`：fetchSetupStatus、setupInit、login(skip toast/redirect)、logout(skip)、fetchMe(skip)、changePassword；`api/admins.ts`：listAdmins/createAdmin/updateAdminStatus/resetAdminPassword/deleteAdmin；`api/config.ts`：fetchPublicConfig。
- `stores/user.ts`（setup store）：`user/loading/isLoggedIn/isSuperAdmin/setUser/reset/fetchMe/login/logout`；fetchMe 失败清空并抛出；logout 无论接口是否成功 finally 清空本地。
- `stores/config.ts`：`config/loading/load(force)/reset`；并发 load 共享同一 pending promise；成功后缓存；`main.ts` 启动时 `void useConfigStore(pinia).load().catch(()=>undefined)` 预加载。
- `utils/`：date.ts `formatDateTime`/`formatDate`（本地时区 `YYYY-MM-DD HH:mm:ss`，非法→`—`）；file.ts `FILE_CATEGORY_LABELS/FILE_CATEGORY_OPTIONS/formatFileSize/getCategoryLabel`；confirm.ts `confirmAction`/`confirmDeleteFile`（ElMessageBox，确认 true 取消/关闭 false）。
- `main.ts`：createPinia + ElementPlus + setUnauthorizedHandler（当前用 `window.location.assign("/login?redirect=...")`，4.3 应改为 router.replace 并避免与守卫重复跳转）；App.vue 仍为占位页。
- 测试：`utils/date.spec.ts`、`utils/file.spec.ts`、`stores/config.spec.ts`、`api/http.spec.ts`（mock element-plus ElMessage 与 axios adapter，验证错误映射、401 处理、skip 选项、网络/超时提示）。
### 4.4 首次初始化页面

- `web/src/views/SetupView.vue`：Element Plus 表单与卡片布局；校验函数 validateUsername/validatePassword/validateConfirmPassword/validateDisplayName 与后端规则一致；`submitting` 防重复、回车提交；错误通过 alert 展示（`api/auth.setupInit` 已加 `skipErrorToast: true`）；409 或 code SETUP_ALREADY_DONE → setupStore.setInitialized(true) + 提示 + `router.replace("/login")`；成功 → userStore.setUser、setupStore.setInitialized(true)、`router.replace("/files")`。
- 注意：密码输入框 v-model 不加 trim；用户名与显示名称提交时 trim；显示名称空串转 null。
### 4.6 子管理员管理页面

- `AdminsView.vue` 完整实现：列表 + 加载/错误/空状态；创建/启用停用/重置密码/删除 4 类操作；`confirmAction` 统一确认弹窗；`formatDateTime` 展示创建时间；`getErrorMessage` 处理创建/重置 inline 错误；`api/admins.ts` 中 createAdmin/resetAdminPassword 设 skipErrorToast。
- 页面依赖后端 `/api/admins` 仅 SUPER_ADMIN 可访问；菜单隐藏由 MainLayout `v-if="userStore.isSuperAdmin"`，直接访问 `/admins` 由路由守卫 + RolesGuard 拦截。
### 4.7 前端基础测试

- Vitest：6 文件 17 用例（date/file/navigation/config store/http/guard）。
- 根脚本全量验证通过：lint、format:check、typecheck、test、build。
- 浏览器实测记录：初始化 → 自动登录进入文件页 → 管理员页创建子管理员 → 退出 → 子管理员登录（菜单隐藏、直接访问 /admins 被重定向并提示无权限）。测试使用测试库 `arkiv_test` 与临时 DATA_DIR，结束后已清理进程与数据。
- 阶段 4 完成。后续前端页面继续复用：`types.ts`、`api/http.ts`（支持 skip 选项与 ApiError）、`stores/{user,config,setup}.ts`、`utils/*`、`MainLayout`、`ChangePasswordDialog`。
### 5.2–5.4 上传队列、Web Worker 哈希与断点续传

- `web/src/api/uploads.ts`：initUpload/getUploadSession/putUploadChunk（Content-Type octet-stream、X-Chunk-MD5、timeout:0、skipErrorToast、signal）/completeUpload/cancelUpload；`types.ts` 增加 UploadSessionStatus/UploadSessionInfo。
- `web/src/stores/upload.ts`：结构见 TODO 5.2/5.4 记录；关键决策：每次执行（包括继续/重试）都调用 initUpload 对齐服务端实际 missingChunks（指纹相同则续传）；分片批次使用独立 AbortController 并在任一永久失败时 abort 其余在途分片；pause 时 abort 任务 controller 且 runTask catch 仅在状态仍为 hashing/uploading/merging 时置 paused，避免用户快速点击继续时旧 runTask 覆盖 waiting；成功通过 completedVersion 通知列表刷新。
- `workers/hash-core.ts`/`file-hash.worker.ts`/`utils/file-hash.ts`：真实浏览器中已验证 5MB+1 字节多分片文件上传：Worker 增量 SHA-256/指纹、Worker 分片 MD5、并发分片 PUT、合并成功，最终磁盘文件 sha256 与浏览器生成内容一致（576501ba...）。
- 测试：`workers/hash-core.spec.ts` 5 用例；`stores/upload.spec.ts` 9 用例（将在 5.6 提交并汇总）。
### 5.5 上传界面交互

- `UploadDropZone.vue`、`UploadPanel.vue` 已实现并接入 MainLayout/FilesView；说明见 TODO 5.5 记录。
- 浏览器实测：登录后拖拽 5MB+1 字节文件到上传区域 → 任务进入队列并成功 → Toast 提示合并中与上传成功 → 列表自动刷新显示新文件（5 MB）→ 服务端最终文件 sha256 与浏览器生成内容一致（576501ba...）→ 上传抽屉展示成功任务、100%、移除/清除已完成 → 表格删除按钮弹出二次确认并删除成功。
### 5.6 前端上传测试

- 提交 `web/src/stores/upload.spec.ts`（9 用例）与 `web/tsconfig.json`（types 加 node 以支持测试中 node:crypto/Buffer）。
- 阶段 5 完成：前端文件列表 + 上传队列 + Web Worker 哈希 + 断点续传 + 上传 UI 全部实现；web 8 测试文件 31 用例通过；浏览器联调通过。
- 前端后续复用：`api/files.ts`、`api/uploads.ts`、`stores/upload.ts`（completedVersion/lastCompletedFile）、`components/UploadPanel.vue`/`UploadDropZone.vue`、`utils/file-hash.ts`、`workers/*`。
### 6.1–6.5 预览页面框架与各类型预览

- 文件：`views/PreviewView.vue`、`components/PreviewFallback.vue`、`components/UnsupportedPreview.vue`、`components/PdfPreview.vue`、`components/ImagePreview.vue`、`components/MediaPreview.vue`、`utils/download.ts`；`env.d.ts` 增加 `declare module "*?url"`。
- PDF.js v6 注意：`PDFDocumentProxy` 没有 `destroy()`，销毁使用 `loadingTask.destroy()`；`page.render({ canvas, canvasContext, viewport })` 需要同时传 canvas 与 viewport；输出清晰度使用 scale*dpr 生成 outputViewport 并设置 canvas 宽高与 CSS 宽高；`RenderingCancelledException`/PasswordException 需识别。
- 浏览器实测记录：PDF 渲染成功；PNG/SVG natural size 正确；WAV/MP4 readyState=4、duration/分辨率正确；DOCX 不支持卡片正常；列表带 query 进预览返回保留 query；预览页删除确认返回 /files 且行消失。
### 6.6 下载与删除交互

- FilesView `handleDownload` 改为调用 `downloadFile(item.id)`（`utils/download.ts`）；PreviewView 此前已接入。删除确认/返回/刷新逻辑浏览器实测通过。
### 7.1 安全自查清单

- 新增 `auth-session.service.spec.ts` 验证 Cookie httpOnly/sameSite=lax/path/secure 属性及清除 Cookie；逐项自查结果见 TODO 7.1 备注（接口鉴权、归属、路径、XSS、日志脱敏、SQL 参数化、初始化并发、会话失效、静态隔离、依赖审计说明）。
- 依赖审计注意：`npm audit --omit=dev` 的 4 high 来自 Prisma CLI `@prisma/config` 的 deepmerge-ts/effect（devOptional，运行时未加载）；升级 Prisma 7 需要 prisma.config.ts/驱动适配器改动，暂记录接受。
## 5. 下一步任务（7.2）要点

- 实测 ≥1GB 大文件分片上传/合并/下载：监控服务端 RSS 峰值、最终文件 sha256 一致、并发期间列表/登录接口延迟；Range 下载；10k 列表 P95/EXPLAIN（3.1 已测，可复测记录）；稳定性：中断重试/重启续传（已有自动化测试）、清理与优雅退出验证。完成后更新文档与勾选 7.2。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 3.5 后端文件模块测试

- `files-stream-endpoints.spec.ts` 增加 2MB 文件：完整下载内容/sha256、`bytes=-1024` 尾段、中段 Range、HEAD Content-Length 校验均通过。
- 阶段 3 完成（后端接口总览）：`GET /api/files`、`GET /api/files/:id`、`GET /api/files/:id/content`、`GET /api/files/:id/download`、`DELETE /api/files/:id`；均为登录接口，文件操作对 SUPER_ADMIN/SUB_ADMIN 开放。
- 后端阶段 0-3 共 36 套件 174 用例全部通过；所有接口统一 `/api` 前缀，错误体 `{code,message,details?}`。
## 5. 下一步任务（4.1）要点

- 阶段 4 前端初始化：`web/` 使用 Vite + Vue 3 + TS strict + Element Plus + Pinia + Vue Router + Axios + ESLint/Prettier；Element Plus 中文 locale；全局样式 PC 布局；Vite 开发代理 `/api` → 后端地址（env 可覆盖）；引入 `pdfjs-dist`、`hash-wasm` 并规划 Worker；生产构建由 NestJS 托管 `web/dist`（SPA fallback，排除 `/api`，不得暴露 data/）或统一静态服务，与 README 启动方式一致。
- 根脚本需接入：`dev` 并行 server+web（如 concurrently），`build` 构建 server+web，`start` 生产启动，`lint`/`test` 覆盖双端（注意根固定 devDependencies 问题，安装前端依赖后确认 @nestjs 仍提升在根 node_modules，必要时调整根 devDeps 或 npm overrides）。
- 完成后验证 `npm run dev` 打开前端并代理访问 `/api/health`；`npm run build` 成功；更新根脚本/README/handoff，勾选 4.1。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 4.1 前端工程初始化

- 依赖版本：vue 3.5.47、vite 7.3.8、@vitejs/plugin-vue 6.1.1、typescript ~5.9.3、vue-tsc 3.4.1、element-plus 2.14.9、pinia 3.0.4、vue-router 4.6.5、axios 1.22、pdfjs-dist 6.5.438、hash-wasm 4.13.0、vitest 5.1.2、@vue/test-utils 2.6、jsdom 31.3；根 devDependency `concurrently@10.1.0`；server 新增 `@nestjs/serve-static@5.0.5`。**注意：根 package.json 仍固定 eslint@9/jest@29/typescript@5.9，且 @nestjs/* 仍全部提升在根 node_modules；后续安装前端依赖后要复查 `ls node_modules/@nestjs`。**
- `web/` 配置：`vite.config.ts`（host 127.0.0.1、port `VITE_WEB_PORT` 默认 5173、strictPort、proxy `/api` → `VITE_API_TARGET` 默认 `http://127.0.0.1:3000`、outDir dist）；`vitest.config.ts`（environment node，include src/**/*.spec.ts）；`tsconfig.json` strict + Bundler + noUnused* + types vite/client；`eslint.config.mjs`（js recommended + tseslint recommended + pluginVue flat/essential + prettier，禁用 multi-word-component-names，禁止 v-html）；`.prettierrc`/`.prettierignore`。
- `web/src/` 当前：`main.ts`（createApp + ElementPlus zhCn locale + element-plus CSS + assets/styles.css）；`App.vue` 为 4.1 占位页（fetch `/api/health` 展示状态，4.3/4.5 会替换为路由/布局）；`env.d.ts`；`assets/styles.css`。
- 根脚本：`dev` = `concurrently -k -n server,web -c cyan,green "npm run start:dev -w server" "npm run dev -w web"`；`build` = server build && web build（web build 内含 `vue-tsc --noEmit`）；`start` = server `start:prod`；`lint`/`format:check`/`typecheck`/`test` 顺序执行双端。
- 生产静态托管：`server/src/app.module.ts` 在模块加载时检查 `web/dist/index.html` 是否存在，存在则导入 `ServeStaticModule.forRoot({ rootPath: WEB_DIST_DIR, exclude: ["/api", "/api/*path"] })`（Express 5 下必须用 `*path` 而非 `(.*)`）；`data/` 不在静态目录内。
- 验证记录：root `npm run dev` 启动后 `http://127.0.0.1:5173/` 200、`/api/health` 200；生产 `node dist/main.js` 下 `/`、`/files/123/preview` 返回 index.html，`/api/health` 200，`/api/not-exists` 统一 JSON 404；build 有 Element Plus 全量引入导致的 chunk >500kB 警告（后续可优化按需/分包，不影响功能）。
### 4.2 请求层与全局状态

- `web/src/api/http.ts`：`http = axios.create({ baseURL: "/api", withCredentials: true, timeout: 30000 })`；导出 `get/post/put/patch/del` 返回 `response.data`；拦截器将 AxiosError 转 `ApiError(code,message,status,details)`：超时 `TIMEOUT`「请求超时，请稍后重试」、无响应 `NETWORK_ERROR`「网络异常，请检查网络连接后重试」、响应体取 `code/message/details`，缺省 `HTTP_ERROR`；非 cancel 错误默认 `ElMessage({type:"error", message, grouping:true})`；401 且未 `skipAuthRedirect` 调用 `setUnauthorizedHandler` 注册回调。自定义 AxiosRequestConfig 字段 `skipErrorToast`/`skipAuthRedirect` 已做模块增强。**登录/退出/me 接口均传 skipErrorToast+skipAuthRedirect；登录页自行展示错误。**
- `web/src/api/auth.ts`：fetchSetupStatus、setupInit、login(skip toast/redirect)、logout(skip)、fetchMe(skip)、changePassword；`api/admins.ts`：listAdmins/createAdmin/updateAdminStatus/resetAdminPassword/deleteAdmin；`api/config.ts`：fetchPublicConfig。
- `stores/user.ts`（setup store）：`user/loading/isLoggedIn/isSuperAdmin/setUser/reset/fetchMe/login/logout`；fetchMe 失败清空并抛出；logout 无论接口是否成功 finally 清空本地。
- `stores/config.ts`：`config/loading/load(force)/reset`；并发 load 共享同一 pending promise；成功后缓存；`main.ts` 启动时 `void useConfigStore(pinia).load().catch(()=>undefined)` 预加载。
- `utils/`：date.ts `formatDateTime`/`formatDate`（本地时区 `YYYY-MM-DD HH:mm:ss`，非法→`—`）；file.ts `FILE_CATEGORY_LABELS/FILE_CATEGORY_OPTIONS/formatFileSize/getCategoryLabel`；confirm.ts `confirmAction`/`confirmDeleteFile`（ElMessageBox，确认 true 取消/关闭 false）。
- `main.ts`：createPinia + ElementPlus + setUnauthorizedHandler（当前用 `window.location.assign("/login?redirect=...")`，4.3 应改为 router.replace 并避免与守卫重复跳转）；App.vue 仍为占位页。
- 测试：`utils/date.spec.ts`、`utils/file.spec.ts`、`stores/config.spec.ts`、`api/http.spec.ts`（mock element-plus ElMessage 与 axios adapter，验证错误映射、401 处理、skip 选项、网络/超时提示）。
### 4.4 首次初始化页面

- `web/src/views/SetupView.vue`：Element Plus 表单与卡片布局；校验函数 validateUsername/validatePassword/validateConfirmPassword/validateDisplayName 与后端规则一致；`submitting` 防重复、回车提交；错误通过 alert 展示（`api/auth.setupInit` 已加 `skipErrorToast: true`）；409 或 code SETUP_ALREADY_DONE → setupStore.setInitialized(true) + 提示 + `router.replace("/login")`；成功 → userStore.setUser、setupStore.setInitialized(true)、`router.replace("/files")`。
- 注意：密码输入框 v-model 不加 trim；用户名与显示名称提交时 trim；显示名称空串转 null。
### 4.6 子管理员管理页面

- `AdminsView.vue` 完整实现：列表 + 加载/错误/空状态；创建/启用停用/重置密码/删除 4 类操作；`confirmAction` 统一确认弹窗；`formatDateTime` 展示创建时间；`getErrorMessage` 处理创建/重置 inline 错误；`api/admins.ts` 中 createAdmin/resetAdminPassword 设 skipErrorToast。
- 页面依赖后端 `/api/admins` 仅 SUPER_ADMIN 可访问；菜单隐藏由 MainLayout `v-if="userStore.isSuperAdmin"`，直接访问 `/admins` 由路由守卫 + RolesGuard 拦截。
### 4.7 前端基础测试

- Vitest：6 文件 17 用例（date/file/navigation/config store/http/guard）。
- 根脚本全量验证通过：lint、format:check、typecheck、test、build。
- 浏览器实测记录：初始化 → 自动登录进入文件页 → 管理员页创建子管理员 → 退出 → 子管理员登录（菜单隐藏、直接访问 /admins 被重定向并提示无权限）。测试使用测试库 `arkiv_test` 与临时 DATA_DIR，结束后已清理进程与数据。
- 阶段 4 完成。后续前端页面继续复用：`types.ts`、`api/http.ts`（支持 skip 选项与 ApiError）、`stores/{user,config,setup}.ts`、`utils/*`、`MainLayout`、`ChangePasswordDialog`。
### 5.2–5.4 上传队列、Web Worker 哈希与断点续传

- `web/src/api/uploads.ts`：initUpload/getUploadSession/putUploadChunk（Content-Type octet-stream、X-Chunk-MD5、timeout:0、skipErrorToast、signal）/completeUpload/cancelUpload；`types.ts` 增加 UploadSessionStatus/UploadSessionInfo。
- `web/src/stores/upload.ts`：结构见 TODO 5.2/5.4 记录；关键决策：每次执行（包括继续/重试）都调用 initUpload 对齐服务端实际 missingChunks（指纹相同则续传）；分片批次使用独立 AbortController 并在任一永久失败时 abort 其余在途分片；pause 时 abort 任务 controller 且 runTask catch 仅在状态仍为 hashing/uploading/merging 时置 paused，避免用户快速点击继续时旧 runTask 覆盖 waiting；成功通过 completedVersion 通知列表刷新。
- `workers/hash-core.ts`/`file-hash.worker.ts`/`utils/file-hash.ts`：真实浏览器中已验证 5MB+1 字节多分片文件上传：Worker 增量 SHA-256/指纹、Worker 分片 MD5、并发分片 PUT、合并成功，最终磁盘文件 sha256 与浏览器生成内容一致（576501ba...）。
- 测试：`workers/hash-core.spec.ts` 5 用例；`stores/upload.spec.ts` 9 用例（将在 5.6 提交并汇总）。
### 5.5 上传界面交互

- `UploadDropZone.vue`、`UploadPanel.vue` 已实现并接入 MainLayout/FilesView；说明见 TODO 5.5 记录。
- 浏览器实测：登录后拖拽 5MB+1 字节文件到上传区域 → 任务进入队列并成功 → Toast 提示合并中与上传成功 → 列表自动刷新显示新文件（5 MB）→ 服务端最终文件 sha256 与浏览器生成内容一致（576501ba...）→ 上传抽屉展示成功任务、100%、移除/清除已完成 → 表格删除按钮弹出二次确认并删除成功。
### 5.6 前端上传测试

- 提交 `web/src/stores/upload.spec.ts`（9 用例）与 `web/tsconfig.json`（types 加 node 以支持测试中 node:crypto/Buffer）。
- 阶段 5 完成：前端文件列表 + 上传队列 + Web Worker 哈希 + 断点续传 + 上传 UI 全部实现；web 8 测试文件 31 用例通过；浏览器联调通过。
- 前端后续复用：`api/files.ts`、`api/uploads.ts`、`stores/upload.ts`（completedVersion/lastCompletedFile）、`components/UploadPanel.vue`/`UploadDropZone.vue`、`utils/file-hash.ts`、`workers/*`。
### 6.1–6.5 预览页面框架与各类型预览

- 文件：`views/PreviewView.vue`、`components/PreviewFallback.vue`、`components/UnsupportedPreview.vue`、`components/PdfPreview.vue`、`components/ImagePreview.vue`、`components/MediaPreview.vue`、`utils/download.ts`；`env.d.ts` 增加 `declare module "*?url"`。
- PDF.js v6 注意：`PDFDocumentProxy` 没有 `destroy()`，销毁使用 `loadingTask.destroy()`；`page.render({ canvas, canvasContext, viewport })` 需要同时传 canvas 与 viewport；输出清晰度使用 scale*dpr 生成 outputViewport 并设置 canvas 宽高与 CSS 宽高；`RenderingCancelledException`/PasswordException 需识别。
- 浏览器实测记录：PDF 渲染成功；PNG/SVG natural size 正确；WAV/MP4 readyState=4、duration/分辨率正确；DOCX 不支持卡片正常；列表带 query 进预览返回保留 query；预览页删除确认返回 /files 且行消失。
### 6.6 下载与删除交互

- FilesView `handleDownload` 改为调用 `downloadFile(item.id)`（`utils/download.ts`）；PreviewView 此前已接入。删除确认/返回/刷新逻辑浏览器实测通过。
### 6.7 前端预览/下载/删除测试

- 新增 `PreviewView.spec.ts` 9 用例；浏览器验收记录见 TODO 6.7 备注。
- 阶段 6 完成；前端全部功能页面已实现：登录/初始化/账号管理/文件列表/上传队列/预览（PDF/图片/音视频/不支持）/下载/删除。
## 5. 下一步任务（7.1）要点

- 阶段 7：按 TODO 7.1 安全自查逐项核对（服务端鉴权/归属/路径/响应头/XSS/密码日志/Cookie/参数化查询/初始化并发/会话失效/数据目录隔离/.env 忽略/npm audit），必要时补充修复与测试；随后 7.2 性能稳定性、7.3 验收 11 条、7.4 README、7.5 收尾。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 3.5 后端文件模块测试

- `files-stream-endpoints.spec.ts` 增加 2MB 文件：完整下载内容/sha256、`bytes=-1024` 尾段、中段 Range、HEAD Content-Length 校验均通过。
- 阶段 3 完成（后端接口总览）：`GET /api/files`、`GET /api/files/:id`、`GET /api/files/:id/content`、`GET /api/files/:id/download`、`DELETE /api/files/:id`；均为登录接口，文件操作对 SUPER_ADMIN/SUB_ADMIN 开放。
- 后端阶段 0-3 共 36 套件 174 用例全部通过；所有接口统一 `/api` 前缀，错误体 `{code,message,details?}`。
## 5. 下一步任务（4.1）要点

- 阶段 4 前端初始化：`web/` 使用 Vite + Vue 3 + TS strict + Element Plus + Pinia + Vue Router + Axios + ESLint/Prettier；Element Plus 中文 locale；全局样式 PC 布局；Vite 开发代理 `/api` → 后端地址（env 可覆盖）；引入 `pdfjs-dist`、`hash-wasm` 并规划 Worker；生产构建由 NestJS 托管 `web/dist`（SPA fallback，排除 `/api`，不得暴露 data/）或统一静态服务，与 README 启动方式一致。
- 根脚本需接入：`dev` 并行 server+web（如 concurrently），`build` 构建 server+web，`start` 生产启动，`lint`/`test` 覆盖双端（注意根固定 devDependencies 问题，安装前端依赖后确认 @nestjs 仍提升在根 node_modules，必要时调整根 devDeps 或 npm overrides）。
- 完成后验证 `npm run dev` 打开前端并代理访问 `/api/health`；`npm run build` 成功；更新根脚本/README/handoff，勾选 4.1。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 4.1 前端工程初始化

- 依赖版本：vue 3.5.47、vite 7.3.8、@vitejs/plugin-vue 6.1.1、typescript ~5.9.3、vue-tsc 3.4.1、element-plus 2.14.9、pinia 3.0.4、vue-router 4.6.5、axios 1.22、pdfjs-dist 6.5.438、hash-wasm 4.13.0、vitest 5.1.2、@vue/test-utils 2.6、jsdom 31.3；根 devDependency `concurrently@10.1.0`；server 新增 `@nestjs/serve-static@5.0.5`。**注意：根 package.json 仍固定 eslint@9/jest@29/typescript@5.9，且 @nestjs/* 仍全部提升在根 node_modules；后续安装前端依赖后要复查 `ls node_modules/@nestjs`。**
- `web/` 配置：`vite.config.ts`（host 127.0.0.1、port `VITE_WEB_PORT` 默认 5173、strictPort、proxy `/api` → `VITE_API_TARGET` 默认 `http://127.0.0.1:3000`、outDir dist）；`vitest.config.ts`（environment node，include src/**/*.spec.ts）；`tsconfig.json` strict + Bundler + noUnused* + types vite/client；`eslint.config.mjs`（js recommended + tseslint recommended + pluginVue flat/essential + prettier，禁用 multi-word-component-names，禁止 v-html）；`.prettierrc`/`.prettierignore`。
- `web/src/` 当前：`main.ts`（createApp + ElementPlus zhCn locale + element-plus CSS + assets/styles.css）；`App.vue` 为 4.1 占位页（fetch `/api/health` 展示状态，4.3/4.5 会替换为路由/布局）；`env.d.ts`；`assets/styles.css`。
- 根脚本：`dev` = `concurrently -k -n server,web -c cyan,green "npm run start:dev -w server" "npm run dev -w web"`；`build` = server build && web build（web build 内含 `vue-tsc --noEmit`）；`start` = server `start:prod`；`lint`/`format:check`/`typecheck`/`test` 顺序执行双端。
- 生产静态托管：`server/src/app.module.ts` 在模块加载时检查 `web/dist/index.html` 是否存在，存在则导入 `ServeStaticModule.forRoot({ rootPath: WEB_DIST_DIR, exclude: ["/api", "/api/*path"] })`（Express 5 下必须用 `*path` 而非 `(.*)`）；`data/` 不在静态目录内。
- 验证记录：root `npm run dev` 启动后 `http://127.0.0.1:5173/` 200、`/api/health` 200；生产 `node dist/main.js` 下 `/`、`/files/123/preview` 返回 index.html，`/api/health` 200，`/api/not-exists` 统一 JSON 404；build 有 Element Plus 全量引入导致的 chunk >500kB 警告（后续可优化按需/分包，不影响功能）。
### 4.2 请求层与全局状态

- `web/src/api/http.ts`：`http = axios.create({ baseURL: "/api", withCredentials: true, timeout: 30000 })`；导出 `get/post/put/patch/del` 返回 `response.data`；拦截器将 AxiosError 转 `ApiError(code,message,status,details)`：超时 `TIMEOUT`「请求超时，请稍后重试」、无响应 `NETWORK_ERROR`「网络异常，请检查网络连接后重试」、响应体取 `code/message/details`，缺省 `HTTP_ERROR`；非 cancel 错误默认 `ElMessage({type:"error", message, grouping:true})`；401 且未 `skipAuthRedirect` 调用 `setUnauthorizedHandler` 注册回调。自定义 AxiosRequestConfig 字段 `skipErrorToast`/`skipAuthRedirect` 已做模块增强。**登录/退出/me 接口均传 skipErrorToast+skipAuthRedirect；登录页自行展示错误。**
- `web/src/api/auth.ts`：fetchSetupStatus、setupInit、login(skip toast/redirect)、logout(skip)、fetchMe(skip)、changePassword；`api/admins.ts`：listAdmins/createAdmin/updateAdminStatus/resetAdminPassword/deleteAdmin；`api/config.ts`：fetchPublicConfig。
- `stores/user.ts`（setup store）：`user/loading/isLoggedIn/isSuperAdmin/setUser/reset/fetchMe/login/logout`；fetchMe 失败清空并抛出；logout 无论接口是否成功 finally 清空本地。
- `stores/config.ts`：`config/loading/load(force)/reset`；并发 load 共享同一 pending promise；成功后缓存；`main.ts` 启动时 `void useConfigStore(pinia).load().catch(()=>undefined)` 预加载。
- `utils/`：date.ts `formatDateTime`/`formatDate`（本地时区 `YYYY-MM-DD HH:mm:ss`，非法→`—`）；file.ts `FILE_CATEGORY_LABELS/FILE_CATEGORY_OPTIONS/formatFileSize/getCategoryLabel`；confirm.ts `confirmAction`/`confirmDeleteFile`（ElMessageBox，确认 true 取消/关闭 false）。
- `main.ts`：createPinia + ElementPlus + setUnauthorizedHandler（当前用 `window.location.assign("/login?redirect=...")`，4.3 应改为 router.replace 并避免与守卫重复跳转）；App.vue 仍为占位页。
- 测试：`utils/date.spec.ts`、`utils/file.spec.ts`、`stores/config.spec.ts`、`api/http.spec.ts`（mock element-plus ElMessage 与 axios adapter，验证错误映射、401 处理、skip 选项、网络/超时提示）。
### 4.4 首次初始化页面

- `web/src/views/SetupView.vue`：Element Plus 表单与卡片布局；校验函数 validateUsername/validatePassword/validateConfirmPassword/validateDisplayName 与后端规则一致；`submitting` 防重复、回车提交；错误通过 alert 展示（`api/auth.setupInit` 已加 `skipErrorToast: true`）；409 或 code SETUP_ALREADY_DONE → setupStore.setInitialized(true) + 提示 + `router.replace("/login")`；成功 → userStore.setUser、setupStore.setInitialized(true)、`router.replace("/files")`。
- 注意：密码输入框 v-model 不加 trim；用户名与显示名称提交时 trim；显示名称空串转 null。
### 4.6 子管理员管理页面

- `AdminsView.vue` 完整实现：列表 + 加载/错误/空状态；创建/启用停用/重置密码/删除 4 类操作；`confirmAction` 统一确认弹窗；`formatDateTime` 展示创建时间；`getErrorMessage` 处理创建/重置 inline 错误；`api/admins.ts` 中 createAdmin/resetAdminPassword 设 skipErrorToast。
- 页面依赖后端 `/api/admins` 仅 SUPER_ADMIN 可访问；菜单隐藏由 MainLayout `v-if="userStore.isSuperAdmin"`，直接访问 `/admins` 由路由守卫 + RolesGuard 拦截。
### 4.7 前端基础测试

- Vitest：6 文件 17 用例（date/file/navigation/config store/http/guard）。
- 根脚本全量验证通过：lint、format:check、typecheck、test、build。
- 浏览器实测记录：初始化 → 自动登录进入文件页 → 管理员页创建子管理员 → 退出 → 子管理员登录（菜单隐藏、直接访问 /admins 被重定向并提示无权限）。测试使用测试库 `arkiv_test` 与临时 DATA_DIR，结束后已清理进程与数据。
- 阶段 4 完成。后续前端页面继续复用：`types.ts`、`api/http.ts`（支持 skip 选项与 ApiError）、`stores/{user,config,setup}.ts`、`utils/*`、`MainLayout`、`ChangePasswordDialog`。
### 5.2–5.4 上传队列、Web Worker 哈希与断点续传

- `web/src/api/uploads.ts`：initUpload/getUploadSession/putUploadChunk（Content-Type octet-stream、X-Chunk-MD5、timeout:0、skipErrorToast、signal）/completeUpload/cancelUpload；`types.ts` 增加 UploadSessionStatus/UploadSessionInfo。
- `web/src/stores/upload.ts`：结构见 TODO 5.2/5.4 记录；关键决策：每次执行（包括继续/重试）都调用 initUpload 对齐服务端实际 missingChunks（指纹相同则续传）；分片批次使用独立 AbortController 并在任一永久失败时 abort 其余在途分片；pause 时 abort 任务 controller 且 runTask catch 仅在状态仍为 hashing/uploading/merging 时置 paused，避免用户快速点击继续时旧 runTask 覆盖 waiting；成功通过 completedVersion 通知列表刷新。
- `workers/hash-core.ts`/`file-hash.worker.ts`/`utils/file-hash.ts`：真实浏览器中已验证 5MB+1 字节多分片文件上传：Worker 增量 SHA-256/指纹、Worker 分片 MD5、并发分片 PUT、合并成功，最终磁盘文件 sha256 与浏览器生成内容一致（576501ba...）。
- 测试：`workers/hash-core.spec.ts` 5 用例；`stores/upload.spec.ts` 9 用例（将在 5.6 提交并汇总）。
### 5.5 上传界面交互

- `UploadDropZone.vue`、`UploadPanel.vue` 已实现并接入 MainLayout/FilesView；说明见 TODO 5.5 记录。
- 浏览器实测：登录后拖拽 5MB+1 字节文件到上传区域 → 任务进入队列并成功 → Toast 提示合并中与上传成功 → 列表自动刷新显示新文件（5 MB）→ 服务端最终文件 sha256 与浏览器生成内容一致（576501ba...）→ 上传抽屉展示成功任务、100%、移除/清除已完成 → 表格删除按钮弹出二次确认并删除成功。
### 5.6 前端上传测试

- 提交 `web/src/stores/upload.spec.ts`（9 用例）与 `web/tsconfig.json`（types 加 node 以支持测试中 node:crypto/Buffer）。
- 阶段 5 完成：前端文件列表 + 上传队列 + Web Worker 哈希 + 断点续传 + 上传 UI 全部实现；web 8 测试文件 31 用例通过；浏览器联调通过。
- 前端后续复用：`api/files.ts`、`api/uploads.ts`、`stores/upload.ts`（completedVersion/lastCompletedFile）、`components/UploadPanel.vue`/`UploadDropZone.vue`、`utils/file-hash.ts`、`workers/*`。
### 6.1–6.5 预览页面框架与各类型预览

- 文件：`views/PreviewView.vue`、`components/PreviewFallback.vue`、`components/UnsupportedPreview.vue`、`components/PdfPreview.vue`、`components/ImagePreview.vue`、`components/MediaPreview.vue`、`utils/download.ts`；`env.d.ts` 增加 `declare module "*?url"`。
- PDF.js v6 注意：`PDFDocumentProxy` 没有 `destroy()`，销毁使用 `loadingTask.destroy()`；`page.render({ canvas, canvasContext, viewport })` 需要同时传 canvas 与 viewport；输出清晰度使用 scale*dpr 生成 outputViewport 并设置 canvas 宽高与 CSS 宽高；`RenderingCancelledException`/PasswordException 需识别。
- 浏览器实测记录：PDF 渲染成功；PNG/SVG natural size 正确；WAV/MP4 readyState=4、duration/分辨率正确；DOCX 不支持卡片正常；列表带 query 进预览返回保留 query；预览页删除确认返回 /files 且行消失。
### 6.6 下载与删除交互

- FilesView `handleDownload` 改为调用 `downloadFile(item.id)`（`utils/download.ts`）；PreviewView 此前已接入。删除确认/返回/刷新逻辑浏览器实测通过。
## 5. 下一步任务（6.7）要点

- 提交 `PreviewView.spec.ts` 组件测试（分类分发、404、删除确认调用/取消不删除）；汇总前端预览/下载/删除手工验收记录（PDF/PNG/SVG/WAV/MP4/DOCX、下载与中文文件名由后端测试覆盖、删除失效）；阶段 6 完成后进入阶段 7 加固与全量验收。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 3.5 后端文件模块测试

- `files-stream-endpoints.spec.ts` 增加 2MB 文件：完整下载内容/sha256、`bytes=-1024` 尾段、中段 Range、HEAD Content-Length 校验均通过。
- 阶段 3 完成（后端接口总览）：`GET /api/files`、`GET /api/files/:id`、`GET /api/files/:id/content`、`GET /api/files/:id/download`、`DELETE /api/files/:id`；均为登录接口，文件操作对 SUPER_ADMIN/SUB_ADMIN 开放。
- 后端阶段 0-3 共 36 套件 174 用例全部通过；所有接口统一 `/api` 前缀，错误体 `{code,message,details?}`。
## 5. 下一步任务（4.1）要点

- 阶段 4 前端初始化：`web/` 使用 Vite + Vue 3 + TS strict + Element Plus + Pinia + Vue Router + Axios + ESLint/Prettier；Element Plus 中文 locale；全局样式 PC 布局；Vite 开发代理 `/api` → 后端地址（env 可覆盖）；引入 `pdfjs-dist`、`hash-wasm` 并规划 Worker；生产构建由 NestJS 托管 `web/dist`（SPA fallback，排除 `/api`，不得暴露 data/）或统一静态服务，与 README 启动方式一致。
- 根脚本需接入：`dev` 并行 server+web（如 concurrently），`build` 构建 server+web，`start` 生产启动，`lint`/`test` 覆盖双端（注意根固定 devDependencies 问题，安装前端依赖后确认 @nestjs 仍提升在根 node_modules，必要时调整根 devDeps 或 npm overrides）。
- 完成后验证 `npm run dev` 打开前端并代理访问 `/api/health`；`npm run build` 成功；更新根脚本/README/handoff，勾选 4.1。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 4.1 前端工程初始化

- 依赖版本：vue 3.5.47、vite 7.3.8、@vitejs/plugin-vue 6.1.1、typescript ~5.9.3、vue-tsc 3.4.1、element-plus 2.14.9、pinia 3.0.4、vue-router 4.6.5、axios 1.22、pdfjs-dist 6.5.438、hash-wasm 4.13.0、vitest 5.1.2、@vue/test-utils 2.6、jsdom 31.3；根 devDependency `concurrently@10.1.0`；server 新增 `@nestjs/serve-static@5.0.5`。**注意：根 package.json 仍固定 eslint@9/jest@29/typescript@5.9，且 @nestjs/* 仍全部提升在根 node_modules；后续安装前端依赖后要复查 `ls node_modules/@nestjs`。**
- `web/` 配置：`vite.config.ts`（host 127.0.0.1、port `VITE_WEB_PORT` 默认 5173、strictPort、proxy `/api` → `VITE_API_TARGET` 默认 `http://127.0.0.1:3000`、outDir dist）；`vitest.config.ts`（environment node，include src/**/*.spec.ts）；`tsconfig.json` strict + Bundler + noUnused* + types vite/client；`eslint.config.mjs`（js recommended + tseslint recommended + pluginVue flat/essential + prettier，禁用 multi-word-component-names，禁止 v-html）；`.prettierrc`/`.prettierignore`。
- `web/src/` 当前：`main.ts`（createApp + ElementPlus zhCn locale + element-plus CSS + assets/styles.css）；`App.vue` 为 4.1 占位页（fetch `/api/health` 展示状态，4.3/4.5 会替换为路由/布局）；`env.d.ts`；`assets/styles.css`。
- 根脚本：`dev` = `concurrently -k -n server,web -c cyan,green "npm run start:dev -w server" "npm run dev -w web"`；`build` = server build && web build（web build 内含 `vue-tsc --noEmit`）；`start` = server `start:prod`；`lint`/`format:check`/`typecheck`/`test` 顺序执行双端。
- 生产静态托管：`server/src/app.module.ts` 在模块加载时检查 `web/dist/index.html` 是否存在，存在则导入 `ServeStaticModule.forRoot({ rootPath: WEB_DIST_DIR, exclude: ["/api", "/api/*path"] })`（Express 5 下必须用 `*path` 而非 `(.*)`）；`data/` 不在静态目录内。
- 验证记录：root `npm run dev` 启动后 `http://127.0.0.1:5173/` 200、`/api/health` 200；生产 `node dist/main.js` 下 `/`、`/files/123/preview` 返回 index.html，`/api/health` 200，`/api/not-exists` 统一 JSON 404；build 有 Element Plus 全量引入导致的 chunk >500kB 警告（后续可优化按需/分包，不影响功能）。
### 4.2 请求层与全局状态

- `web/src/api/http.ts`：`http = axios.create({ baseURL: "/api", withCredentials: true, timeout: 30000 })`；导出 `get/post/put/patch/del` 返回 `response.data`；拦截器将 AxiosError 转 `ApiError(code,message,status,details)`：超时 `TIMEOUT`「请求超时，请稍后重试」、无响应 `NETWORK_ERROR`「网络异常，请检查网络连接后重试」、响应体取 `code/message/details`，缺省 `HTTP_ERROR`；非 cancel 错误默认 `ElMessage({type:"error", message, grouping:true})`；401 且未 `skipAuthRedirect` 调用 `setUnauthorizedHandler` 注册回调。自定义 AxiosRequestConfig 字段 `skipErrorToast`/`skipAuthRedirect` 已做模块增强。**登录/退出/me 接口均传 skipErrorToast+skipAuthRedirect；登录页自行展示错误。**
- `web/src/api/auth.ts`：fetchSetupStatus、setupInit、login(skip toast/redirect)、logout(skip)、fetchMe(skip)、changePassword；`api/admins.ts`：listAdmins/createAdmin/updateAdminStatus/resetAdminPassword/deleteAdmin；`api/config.ts`：fetchPublicConfig。
- `stores/user.ts`（setup store）：`user/loading/isLoggedIn/isSuperAdmin/setUser/reset/fetchMe/login/logout`；fetchMe 失败清空并抛出；logout 无论接口是否成功 finally 清空本地。
- `stores/config.ts`：`config/loading/load(force)/reset`；并发 load 共享同一 pending promise；成功后缓存；`main.ts` 启动时 `void useConfigStore(pinia).load().catch(()=>undefined)` 预加载。
- `utils/`：date.ts `formatDateTime`/`formatDate`（本地时区 `YYYY-MM-DD HH:mm:ss`，非法→`—`）；file.ts `FILE_CATEGORY_LABELS/FILE_CATEGORY_OPTIONS/formatFileSize/getCategoryLabel`；confirm.ts `confirmAction`/`confirmDeleteFile`（ElMessageBox，确认 true 取消/关闭 false）。
- `main.ts`：createPinia + ElementPlus + setUnauthorizedHandler（当前用 `window.location.assign("/login?redirect=...")`，4.3 应改为 router.replace 并避免与守卫重复跳转）；App.vue 仍为占位页。
- 测试：`utils/date.spec.ts`、`utils/file.spec.ts`、`stores/config.spec.ts`、`api/http.spec.ts`（mock element-plus ElMessage 与 axios adapter，验证错误映射、401 处理、skip 选项、网络/超时提示）。
### 4.4 首次初始化页面

- `web/src/views/SetupView.vue`：Element Plus 表单与卡片布局；校验函数 validateUsername/validatePassword/validateConfirmPassword/validateDisplayName 与后端规则一致；`submitting` 防重复、回车提交；错误通过 alert 展示（`api/auth.setupInit` 已加 `skipErrorToast: true`）；409 或 code SETUP_ALREADY_DONE → setupStore.setInitialized(true) + 提示 + `router.replace("/login")`；成功 → userStore.setUser、setupStore.setInitialized(true)、`router.replace("/files")`。
- 注意：密码输入框 v-model 不加 trim；用户名与显示名称提交时 trim；显示名称空串转 null。
### 4.6 子管理员管理页面

- `AdminsView.vue` 完整实现：列表 + 加载/错误/空状态；创建/启用停用/重置密码/删除 4 类操作；`confirmAction` 统一确认弹窗；`formatDateTime` 展示创建时间；`getErrorMessage` 处理创建/重置 inline 错误；`api/admins.ts` 中 createAdmin/resetAdminPassword 设 skipErrorToast。
- 页面依赖后端 `/api/admins` 仅 SUPER_ADMIN 可访问；菜单隐藏由 MainLayout `v-if="userStore.isSuperAdmin"`，直接访问 `/admins` 由路由守卫 + RolesGuard 拦截。
### 4.7 前端基础测试

- Vitest：6 文件 17 用例（date/file/navigation/config store/http/guard）。
- 根脚本全量验证通过：lint、format:check、typecheck、test、build。
- 浏览器实测记录：初始化 → 自动登录进入文件页 → 管理员页创建子管理员 → 退出 → 子管理员登录（菜单隐藏、直接访问 /admins 被重定向并提示无权限）。测试使用测试库 `arkiv_test` 与临时 DATA_DIR，结束后已清理进程与数据。
- 阶段 4 完成。后续前端页面继续复用：`types.ts`、`api/http.ts`（支持 skip 选项与 ApiError）、`stores/{user,config,setup}.ts`、`utils/*`、`MainLayout`、`ChangePasswordDialog`。
### 5.2–5.4 上传队列、Web Worker 哈希与断点续传

- `web/src/api/uploads.ts`：initUpload/getUploadSession/putUploadChunk（Content-Type octet-stream、X-Chunk-MD5、timeout:0、skipErrorToast、signal）/completeUpload/cancelUpload；`types.ts` 增加 UploadSessionStatus/UploadSessionInfo。
- `web/src/stores/upload.ts`：结构见 TODO 5.2/5.4 记录；关键决策：每次执行（包括继续/重试）都调用 initUpload 对齐服务端实际 missingChunks（指纹相同则续传）；分片批次使用独立 AbortController 并在任一永久失败时 abort 其余在途分片；pause 时 abort 任务 controller 且 runTask catch 仅在状态仍为 hashing/uploading/merging 时置 paused，避免用户快速点击继续时旧 runTask 覆盖 waiting；成功通过 completedVersion 通知列表刷新。
- `workers/hash-core.ts`/`file-hash.worker.ts`/`utils/file-hash.ts`：真实浏览器中已验证 5MB+1 字节多分片文件上传：Worker 增量 SHA-256/指纹、Worker 分片 MD5、并发分片 PUT、合并成功，最终磁盘文件 sha256 与浏览器生成内容一致（576501ba...）。
- 测试：`workers/hash-core.spec.ts` 5 用例；`stores/upload.spec.ts` 9 用例（将在 5.6 提交并汇总）。
### 5.5 上传界面交互

- `UploadDropZone.vue`、`UploadPanel.vue` 已实现并接入 MainLayout/FilesView；说明见 TODO 5.5 记录。
- 浏览器实测：登录后拖拽 5MB+1 字节文件到上传区域 → 任务进入队列并成功 → Toast 提示合并中与上传成功 → 列表自动刷新显示新文件（5 MB）→ 服务端最终文件 sha256 与浏览器生成内容一致（576501ba...）→ 上传抽屉展示成功任务、100%、移除/清除已完成 → 表格删除按钮弹出二次确认并删除成功。
### 5.6 前端上传测试

- 提交 `web/src/stores/upload.spec.ts`（9 用例）与 `web/tsconfig.json`（types 加 node 以支持测试中 node:crypto/Buffer）。
- 阶段 5 完成：前端文件列表 + 上传队列 + Web Worker 哈希 + 断点续传 + 上传 UI 全部实现；web 8 测试文件 31 用例通过；浏览器联调通过。
- 前端后续复用：`api/files.ts`、`api/uploads.ts`、`stores/upload.ts`（completedVersion/lastCompletedFile）、`components/UploadPanel.vue`/`UploadDropZone.vue`、`utils/file-hash.ts`、`workers/*`。
### 6.1–6.5 预览页面框架与各类型预览

- 文件：`views/PreviewView.vue`、`components/PreviewFallback.vue`、`components/UnsupportedPreview.vue`、`components/PdfPreview.vue`、`components/ImagePreview.vue`、`components/MediaPreview.vue`、`utils/download.ts`；`env.d.ts` 增加 `declare module "*?url"`。
- PDF.js v6 注意：`PDFDocumentProxy` 没有 `destroy()`，销毁使用 `loadingTask.destroy()`；`page.render({ canvas, canvasContext, viewport })` 需要同时传 canvas 与 viewport；输出清晰度使用 scale*dpr 生成 outputViewport 并设置 canvas 宽高与 CSS 宽高；`RenderingCancelledException`/PasswordException 需识别。
- 浏览器实测记录：PDF 渲染成功；PNG/SVG natural size 正确；WAV/MP4 readyState=4、duration/分辨率正确；DOCX 不支持卡片正常；列表带 query 进预览返回保留 query；预览页删除确认返回 /files 且行消失。
## 5. 下一步任务（6.6）要点

- 统一列表与预览页下载入口（FilesView 也改用 `utils/download.ts` 的 downloadFile），确认删除二次确认明确文件名称与不可恢复提示；删除成功后列表移除/预览返回列表并刷新；失败提示（全局拦截器）。完成后勾选 6.6。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 3.5 后端文件模块测试

- `files-stream-endpoints.spec.ts` 增加 2MB 文件：完整下载内容/sha256、`bytes=-1024` 尾段、中段 Range、HEAD Content-Length 校验均通过。
- 阶段 3 完成（后端接口总览）：`GET /api/files`、`GET /api/files/:id`、`GET /api/files/:id/content`、`GET /api/files/:id/download`、`DELETE /api/files/:id`；均为登录接口，文件操作对 SUPER_ADMIN/SUB_ADMIN 开放。
- 后端阶段 0-3 共 36 套件 174 用例全部通过；所有接口统一 `/api` 前缀，错误体 `{code,message,details?}`。
## 5. 下一步任务（4.1）要点

- 阶段 4 前端初始化：`web/` 使用 Vite + Vue 3 + TS strict + Element Plus + Pinia + Vue Router + Axios + ESLint/Prettier；Element Plus 中文 locale；全局样式 PC 布局；Vite 开发代理 `/api` → 后端地址（env 可覆盖）；引入 `pdfjs-dist`、`hash-wasm` 并规划 Worker；生产构建由 NestJS 托管 `web/dist`（SPA fallback，排除 `/api`，不得暴露 data/）或统一静态服务，与 README 启动方式一致。
- 根脚本需接入：`dev` 并行 server+web（如 concurrently），`build` 构建 server+web，`start` 生产启动，`lint`/`test` 覆盖双端（注意根固定 devDependencies 问题，安装前端依赖后确认 @nestjs 仍提升在根 node_modules，必要时调整根 devDeps 或 npm overrides）。
- 完成后验证 `npm run dev` 打开前端并代理访问 `/api/health`；`npm run build` 成功；更新根脚本/README/handoff，勾选 4.1。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 4.1 前端工程初始化

- 依赖版本：vue 3.5.47、vite 7.3.8、@vitejs/plugin-vue 6.1.1、typescript ~5.9.3、vue-tsc 3.4.1、element-plus 2.14.9、pinia 3.0.4、vue-router 4.6.5、axios 1.22、pdfjs-dist 6.5.438、hash-wasm 4.13.0、vitest 5.1.2、@vue/test-utils 2.6、jsdom 31.3；根 devDependency `concurrently@10.1.0`；server 新增 `@nestjs/serve-static@5.0.5`。**注意：根 package.json 仍固定 eslint@9/jest@29/typescript@5.9，且 @nestjs/* 仍全部提升在根 node_modules；后续安装前端依赖后要复查 `ls node_modules/@nestjs`。**
- `web/` 配置：`vite.config.ts`（host 127.0.0.1、port `VITE_WEB_PORT` 默认 5173、strictPort、proxy `/api` → `VITE_API_TARGET` 默认 `http://127.0.0.1:3000`、outDir dist）；`vitest.config.ts`（environment node，include src/**/*.spec.ts）；`tsconfig.json` strict + Bundler + noUnused* + types vite/client；`eslint.config.mjs`（js recommended + tseslint recommended + pluginVue flat/essential + prettier，禁用 multi-word-component-names，禁止 v-html）；`.prettierrc`/`.prettierignore`。
- `web/src/` 当前：`main.ts`（createApp + ElementPlus zhCn locale + element-plus CSS + assets/styles.css）；`App.vue` 为 4.1 占位页（fetch `/api/health` 展示状态，4.3/4.5 会替换为路由/布局）；`env.d.ts`；`assets/styles.css`。
- 根脚本：`dev` = `concurrently -k -n server,web -c cyan,green "npm run start:dev -w server" "npm run dev -w web"`；`build` = server build && web build（web build 内含 `vue-tsc --noEmit`）；`start` = server `start:prod`；`lint`/`format:check`/`typecheck`/`test` 顺序执行双端。
- 生产静态托管：`server/src/app.module.ts` 在模块加载时检查 `web/dist/index.html` 是否存在，存在则导入 `ServeStaticModule.forRoot({ rootPath: WEB_DIST_DIR, exclude: ["/api", "/api/*path"] })`（Express 5 下必须用 `*path` 而非 `(.*)`）；`data/` 不在静态目录内。
- 验证记录：root `npm run dev` 启动后 `http://127.0.0.1:5173/` 200、`/api/health` 200；生产 `node dist/main.js` 下 `/`、`/files/123/preview` 返回 index.html，`/api/health` 200，`/api/not-exists` 统一 JSON 404；build 有 Element Plus 全量引入导致的 chunk >500kB 警告（后续可优化按需/分包，不影响功能）。
### 4.2 请求层与全局状态

- `web/src/api/http.ts`：`http = axios.create({ baseURL: "/api", withCredentials: true, timeout: 30000 })`；导出 `get/post/put/patch/del` 返回 `response.data`；拦截器将 AxiosError 转 `ApiError(code,message,status,details)`：超时 `TIMEOUT`「请求超时，请稍后重试」、无响应 `NETWORK_ERROR`「网络异常，请检查网络连接后重试」、响应体取 `code/message/details`，缺省 `HTTP_ERROR`；非 cancel 错误默认 `ElMessage({type:"error", message, grouping:true})`；401 且未 `skipAuthRedirect` 调用 `setUnauthorizedHandler` 注册回调。自定义 AxiosRequestConfig 字段 `skipErrorToast`/`skipAuthRedirect` 已做模块增强。**登录/退出/me 接口均传 skipErrorToast+skipAuthRedirect；登录页自行展示错误。**
- `web/src/api/auth.ts`：fetchSetupStatus、setupInit、login(skip toast/redirect)、logout(skip)、fetchMe(skip)、changePassword；`api/admins.ts`：listAdmins/createAdmin/updateAdminStatus/resetAdminPassword/deleteAdmin；`api/config.ts`：fetchPublicConfig。
- `stores/user.ts`（setup store）：`user/loading/isLoggedIn/isSuperAdmin/setUser/reset/fetchMe/login/logout`；fetchMe 失败清空并抛出；logout 无论接口是否成功 finally 清空本地。
- `stores/config.ts`：`config/loading/load(force)/reset`；并发 load 共享同一 pending promise；成功后缓存；`main.ts` 启动时 `void useConfigStore(pinia).load().catch(()=>undefined)` 预加载。
- `utils/`：date.ts `formatDateTime`/`formatDate`（本地时区 `YYYY-MM-DD HH:mm:ss`，非法→`—`）；file.ts `FILE_CATEGORY_LABELS/FILE_CATEGORY_OPTIONS/formatFileSize/getCategoryLabel`；confirm.ts `confirmAction`/`confirmDeleteFile`（ElMessageBox，确认 true 取消/关闭 false）。
- `main.ts`：createPinia + ElementPlus + setUnauthorizedHandler（当前用 `window.location.assign("/login?redirect=...")`，4.3 应改为 router.replace 并避免与守卫重复跳转）；App.vue 仍为占位页。
- 测试：`utils/date.spec.ts`、`utils/file.spec.ts`、`stores/config.spec.ts`、`api/http.spec.ts`（mock element-plus ElMessage 与 axios adapter，验证错误映射、401 处理、skip 选项、网络/超时提示）。
### 4.4 首次初始化页面

- `web/src/views/SetupView.vue`：Element Plus 表单与卡片布局；校验函数 validateUsername/validatePassword/validateConfirmPassword/validateDisplayName 与后端规则一致；`submitting` 防重复、回车提交；错误通过 alert 展示（`api/auth.setupInit` 已加 `skipErrorToast: true`）；409 或 code SETUP_ALREADY_DONE → setupStore.setInitialized(true) + 提示 + `router.replace("/login")`；成功 → userStore.setUser、setupStore.setInitialized(true)、`router.replace("/files")`。
- 注意：密码输入框 v-model 不加 trim；用户名与显示名称提交时 trim；显示名称空串转 null。
### 4.6 子管理员管理页面

- `AdminsView.vue` 完整实现：列表 + 加载/错误/空状态；创建/启用停用/重置密码/删除 4 类操作；`confirmAction` 统一确认弹窗；`formatDateTime` 展示创建时间；`getErrorMessage` 处理创建/重置 inline 错误；`api/admins.ts` 中 createAdmin/resetAdminPassword 设 skipErrorToast。
- 页面依赖后端 `/api/admins` 仅 SUPER_ADMIN 可访问；菜单隐藏由 MainLayout `v-if="userStore.isSuperAdmin"`，直接访问 `/admins` 由路由守卫 + RolesGuard 拦截。
### 4.7 前端基础测试

- Vitest：6 文件 17 用例（date/file/navigation/config store/http/guard）。
- 根脚本全量验证通过：lint、format:check、typecheck、test、build。
- 浏览器实测记录：初始化 → 自动登录进入文件页 → 管理员页创建子管理员 → 退出 → 子管理员登录（菜单隐藏、直接访问 /admins 被重定向并提示无权限）。测试使用测试库 `arkiv_test` 与临时 DATA_DIR，结束后已清理进程与数据。
- 阶段 4 完成。后续前端页面继续复用：`types.ts`、`api/http.ts`（支持 skip 选项与 ApiError）、`stores/{user,config,setup}.ts`、`utils/*`、`MainLayout`、`ChangePasswordDialog`。
### 5.2–5.4 上传队列、Web Worker 哈希与断点续传

- `web/src/api/uploads.ts`：initUpload/getUploadSession/putUploadChunk（Content-Type octet-stream、X-Chunk-MD5、timeout:0、skipErrorToast、signal）/completeUpload/cancelUpload；`types.ts` 增加 UploadSessionStatus/UploadSessionInfo。
- `web/src/stores/upload.ts`：结构见 TODO 5.2/5.4 记录；关键决策：每次执行（包括继续/重试）都调用 initUpload 对齐服务端实际 missingChunks（指纹相同则续传）；分片批次使用独立 AbortController 并在任一永久失败时 abort 其余在途分片；pause 时 abort 任务 controller 且 runTask catch 仅在状态仍为 hashing/uploading/merging 时置 paused，避免用户快速点击继续时旧 runTask 覆盖 waiting；成功通过 completedVersion 通知列表刷新。
- `workers/hash-core.ts`/`file-hash.worker.ts`/`utils/file-hash.ts`：真实浏览器中已验证 5MB+1 字节多分片文件上传：Worker 增量 SHA-256/指纹、Worker 分片 MD5、并发分片 PUT、合并成功，最终磁盘文件 sha256 与浏览器生成内容一致（576501ba...）。
- 测试：`workers/hash-core.spec.ts` 5 用例；`stores/upload.spec.ts` 9 用例（将在 5.6 提交并汇总）。
### 5.5 上传界面交互

- `UploadDropZone.vue`、`UploadPanel.vue` 已实现并接入 MainLayout/FilesView；说明见 TODO 5.5 记录。
- 浏览器实测：登录后拖拽 5MB+1 字节文件到上传区域 → 任务进入队列并成功 → Toast 提示合并中与上传成功 → 列表自动刷新显示新文件（5 MB）→ 服务端最终文件 sha256 与浏览器生成内容一致（576501ba...）→ 上传抽屉展示成功任务、100%、移除/清除已完成 → 表格删除按钮弹出二次确认并删除成功。
### 5.6 前端上传测试

- 提交 `web/src/stores/upload.spec.ts`（9 用例）与 `web/tsconfig.json`（types 加 node 以支持测试中 node:crypto/Buffer）。
- 阶段 5 完成：前端文件列表 + 上传队列 + Web Worker 哈希 + 断点续传 + 上传 UI 全部实现；web 8 测试文件 31 用例通过；浏览器联调通过。
- 前端后续复用：`api/files.ts`、`api/uploads.ts`、`stores/upload.ts`（completedVersion/lastCompletedFile）、`components/UploadPanel.vue`/`UploadDropZone.vue`、`utils/file-hash.ts`、`workers/*`。
## 5. 下一步任务（6.1）要点

- 预览页框架 `PreviewView.vue`（路由 `/files/:id/preview`）：进入时 `getFile(id)` 加载，loading/404（已删除或不存在）状态；顶部信息区：文件名、类型、大小、上传人、上传时间（formatDateTime），操作：下载源文件（`getFileDownloadUrl`）、删除（confirmDeleteFile + deleteFile，成功后 `router.back()`/回 `/files` 保留列表现场）、关闭/返回列表（`router.back()` 或 `/files` 带原 query）；按分类渲染子组件；不支持预览类型（WORD/EXCEL/PPT/OTHER）展示信息卡 + 下载引导；预览加载失败统一兜底「无法预览，请下载查看」+ 下载按钮。
- 注意保留列表 URL 状态：列表 push 预览页后，返回用 `router.back()` 可恢复列表 URL query；若直接打开预览页没有历史则 `router.push("/files")`。
- 6.1 可先完成框架与不支持类型/错误状态，6.2-6.5 再接入 PDF/图片/音视频具体预览组件。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 3.5 后端文件模块测试

- `files-stream-endpoints.spec.ts` 增加 2MB 文件：完整下载内容/sha256、`bytes=-1024` 尾段、中段 Range、HEAD Content-Length 校验均通过。
- 阶段 3 完成（后端接口总览）：`GET /api/files`、`GET /api/files/:id`、`GET /api/files/:id/content`、`GET /api/files/:id/download`、`DELETE /api/files/:id`；均为登录接口，文件操作对 SUPER_ADMIN/SUB_ADMIN 开放。
- 后端阶段 0-3 共 36 套件 174 用例全部通过；所有接口统一 `/api` 前缀，错误体 `{code,message,details?}`。
## 5. 下一步任务（4.1）要点

- 阶段 4 前端初始化：`web/` 使用 Vite + Vue 3 + TS strict + Element Plus + Pinia + Vue Router + Axios + ESLint/Prettier；Element Plus 中文 locale；全局样式 PC 布局；Vite 开发代理 `/api` → 后端地址（env 可覆盖）；引入 `pdfjs-dist`、`hash-wasm` 并规划 Worker；生产构建由 NestJS 托管 `web/dist`（SPA fallback，排除 `/api`，不得暴露 data/）或统一静态服务，与 README 启动方式一致。
- 根脚本需接入：`dev` 并行 server+web（如 concurrently），`build` 构建 server+web，`start` 生产启动，`lint`/`test` 覆盖双端（注意根固定 devDependencies 问题，安装前端依赖后确认 @nestjs 仍提升在根 node_modules，必要时调整根 devDeps 或 npm overrides）。
- 完成后验证 `npm run dev` 打开前端并代理访问 `/api/health`；`npm run build` 成功；更新根脚本/README/handoff，勾选 4.1。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 4.1 前端工程初始化

- 依赖版本：vue 3.5.47、vite 7.3.8、@vitejs/plugin-vue 6.1.1、typescript ~5.9.3、vue-tsc 3.4.1、element-plus 2.14.9、pinia 3.0.4、vue-router 4.6.5、axios 1.22、pdfjs-dist 6.5.438、hash-wasm 4.13.0、vitest 5.1.2、@vue/test-utils 2.6、jsdom 31.3；根 devDependency `concurrently@10.1.0`；server 新增 `@nestjs/serve-static@5.0.5`。**注意：根 package.json 仍固定 eslint@9/jest@29/typescript@5.9，且 @nestjs/* 仍全部提升在根 node_modules；后续安装前端依赖后要复查 `ls node_modules/@nestjs`。**
- `web/` 配置：`vite.config.ts`（host 127.0.0.1、port `VITE_WEB_PORT` 默认 5173、strictPort、proxy `/api` → `VITE_API_TARGET` 默认 `http://127.0.0.1:3000`、outDir dist）；`vitest.config.ts`（environment node，include src/**/*.spec.ts）；`tsconfig.json` strict + Bundler + noUnused* + types vite/client；`eslint.config.mjs`（js recommended + tseslint recommended + pluginVue flat/essential + prettier，禁用 multi-word-component-names，禁止 v-html）；`.prettierrc`/`.prettierignore`。
- `web/src/` 当前：`main.ts`（createApp + ElementPlus zhCn locale + element-plus CSS + assets/styles.css）；`App.vue` 为 4.1 占位页（fetch `/api/health` 展示状态，4.3/4.5 会替换为路由/布局）；`env.d.ts`；`assets/styles.css`。
- 根脚本：`dev` = `concurrently -k -n server,web -c cyan,green "npm run start:dev -w server" "npm run dev -w web"`；`build` = server build && web build（web build 内含 `vue-tsc --noEmit`）；`start` = server `start:prod`；`lint`/`format:check`/`typecheck`/`test` 顺序执行双端。
- 生产静态托管：`server/src/app.module.ts` 在模块加载时检查 `web/dist/index.html` 是否存在，存在则导入 `ServeStaticModule.forRoot({ rootPath: WEB_DIST_DIR, exclude: ["/api", "/api/*path"] })`（Express 5 下必须用 `*path` 而非 `(.*)`）；`data/` 不在静态目录内。
- 验证记录：root `npm run dev` 启动后 `http://127.0.0.1:5173/` 200、`/api/health` 200；生产 `node dist/main.js` 下 `/`、`/files/123/preview` 返回 index.html，`/api/health` 200，`/api/not-exists` 统一 JSON 404；build 有 Element Plus 全量引入导致的 chunk >500kB 警告（后续可优化按需/分包，不影响功能）。
### 4.2 请求层与全局状态

- `web/src/api/http.ts`：`http = axios.create({ baseURL: "/api", withCredentials: true, timeout: 30000 })`；导出 `get/post/put/patch/del` 返回 `response.data`；拦截器将 AxiosError 转 `ApiError(code,message,status,details)`：超时 `TIMEOUT`「请求超时，请稍后重试」、无响应 `NETWORK_ERROR`「网络异常，请检查网络连接后重试」、响应体取 `code/message/details`，缺省 `HTTP_ERROR`；非 cancel 错误默认 `ElMessage({type:"error", message, grouping:true})`；401 且未 `skipAuthRedirect` 调用 `setUnauthorizedHandler` 注册回调。自定义 AxiosRequestConfig 字段 `skipErrorToast`/`skipAuthRedirect` 已做模块增强。**登录/退出/me 接口均传 skipErrorToast+skipAuthRedirect；登录页自行展示错误。**
- `web/src/api/auth.ts`：fetchSetupStatus、setupInit、login(skip toast/redirect)、logout(skip)、fetchMe(skip)、changePassword；`api/admins.ts`：listAdmins/createAdmin/updateAdminStatus/resetAdminPassword/deleteAdmin；`api/config.ts`：fetchPublicConfig。
- `stores/user.ts`（setup store）：`user/loading/isLoggedIn/isSuperAdmin/setUser/reset/fetchMe/login/logout`；fetchMe 失败清空并抛出；logout 无论接口是否成功 finally 清空本地。
- `stores/config.ts`：`config/loading/load(force)/reset`；并发 load 共享同一 pending promise；成功后缓存；`main.ts` 启动时 `void useConfigStore(pinia).load().catch(()=>undefined)` 预加载。
- `utils/`：date.ts `formatDateTime`/`formatDate`（本地时区 `YYYY-MM-DD HH:mm:ss`，非法→`—`）；file.ts `FILE_CATEGORY_LABELS/FILE_CATEGORY_OPTIONS/formatFileSize/getCategoryLabel`；confirm.ts `confirmAction`/`confirmDeleteFile`（ElMessageBox，确认 true 取消/关闭 false）。
- `main.ts`：createPinia + ElementPlus + setUnauthorizedHandler（当前用 `window.location.assign("/login?redirect=...")`，4.3 应改为 router.replace 并避免与守卫重复跳转）；App.vue 仍为占位页。
- 测试：`utils/date.spec.ts`、`utils/file.spec.ts`、`stores/config.spec.ts`、`api/http.spec.ts`（mock element-plus ElMessage 与 axios adapter，验证错误映射、401 处理、skip 选项、网络/超时提示）。
### 4.4 首次初始化页面

- `web/src/views/SetupView.vue`：Element Plus 表单与卡片布局；校验函数 validateUsername/validatePassword/validateConfirmPassword/validateDisplayName 与后端规则一致；`submitting` 防重复、回车提交；错误通过 alert 展示（`api/auth.setupInit` 已加 `skipErrorToast: true`）；409 或 code SETUP_ALREADY_DONE → setupStore.setInitialized(true) + 提示 + `router.replace("/login")`；成功 → userStore.setUser、setupStore.setInitialized(true)、`router.replace("/files")`。
- 注意：密码输入框 v-model 不加 trim；用户名与显示名称提交时 trim；显示名称空串转 null。
### 4.6 子管理员管理页面

- `AdminsView.vue` 完整实现：列表 + 加载/错误/空状态；创建/启用停用/重置密码/删除 4 类操作；`confirmAction` 统一确认弹窗；`formatDateTime` 展示创建时间；`getErrorMessage` 处理创建/重置 inline 错误；`api/admins.ts` 中 createAdmin/resetAdminPassword 设 skipErrorToast。
- 页面依赖后端 `/api/admins` 仅 SUPER_ADMIN 可访问；菜单隐藏由 MainLayout `v-if="userStore.isSuperAdmin"`，直接访问 `/admins` 由路由守卫 + RolesGuard 拦截。
### 4.7 前端基础测试

- Vitest：6 文件 17 用例（date/file/navigation/config store/http/guard）。
- 根脚本全量验证通过：lint、format:check、typecheck、test、build。
- 浏览器实测记录：初始化 → 自动登录进入文件页 → 管理员页创建子管理员 → 退出 → 子管理员登录（菜单隐藏、直接访问 /admins 被重定向并提示无权限）。测试使用测试库 `arkiv_test` 与临时 DATA_DIR，结束后已清理进程与数据。
- 阶段 4 完成。后续前端页面继续复用：`types.ts`、`api/http.ts`（支持 skip 选项与 ApiError）、`stores/{user,config,setup}.ts`、`utils/*`、`MainLayout`、`ChangePasswordDialog`。
### 5.2–5.4 上传队列、Web Worker 哈希与断点续传

- `web/src/api/uploads.ts`：initUpload/getUploadSession/putUploadChunk（Content-Type octet-stream、X-Chunk-MD5、timeout:0、skipErrorToast、signal）/completeUpload/cancelUpload；`types.ts` 增加 UploadSessionStatus/UploadSessionInfo。
- `web/src/stores/upload.ts`：结构见 TODO 5.2/5.4 记录；关键决策：每次执行（包括继续/重试）都调用 initUpload 对齐服务端实际 missingChunks（指纹相同则续传）；分片批次使用独立 AbortController 并在任一永久失败时 abort 其余在途分片；pause 时 abort 任务 controller 且 runTask catch 仅在状态仍为 hashing/uploading/merging 时置 paused，避免用户快速点击继续时旧 runTask 覆盖 waiting；成功通过 completedVersion 通知列表刷新。
- `workers/hash-core.ts`/`file-hash.worker.ts`/`utils/file-hash.ts`：真实浏览器中已验证 5MB+1 字节多分片文件上传：Worker 增量 SHA-256/指纹、Worker 分片 MD5、并发分片 PUT、合并成功，最终磁盘文件 sha256 与浏览器生成内容一致（576501ba...）。
- 测试：`workers/hash-core.spec.ts` 5 用例；`stores/upload.spec.ts` 9 用例（将在 5.6 提交并汇总）。
### 5.5 上传界面交互

- `UploadDropZone.vue`、`UploadPanel.vue` 已实现并接入 MainLayout/FilesView；说明见 TODO 5.5 记录。
- 浏览器实测：登录后拖拽 5MB+1 字节文件到上传区域 → 任务进入队列并成功 → Toast 提示合并中与上传成功 → 列表自动刷新显示新文件（5 MB）→ 服务端最终文件 sha256 与浏览器生成内容一致（576501ba...）→ 上传抽屉展示成功任务、100%、移除/清除已完成 → 表格删除按钮弹出二次确认并删除成功。
## 5. 下一步任务（5.6）要点

- 提交 `stores/upload.spec.ts` 9 用例并汇总上传前端测试；人工/联调验证项记录；阶段 5 完成后进入阶段 6 预览页。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 3.5 后端文件模块测试

- `files-stream-endpoints.spec.ts` 增加 2MB 文件：完整下载内容/sha256、`bytes=-1024` 尾段、中段 Range、HEAD Content-Length 校验均通过。
- 阶段 3 完成（后端接口总览）：`GET /api/files`、`GET /api/files/:id`、`GET /api/files/:id/content`、`GET /api/files/:id/download`、`DELETE /api/files/:id`；均为登录接口，文件操作对 SUPER_ADMIN/SUB_ADMIN 开放。
- 后端阶段 0-3 共 36 套件 174 用例全部通过；所有接口统一 `/api` 前缀，错误体 `{code,message,details?}`。
## 5. 下一步任务（4.1）要点

- 阶段 4 前端初始化：`web/` 使用 Vite + Vue 3 + TS strict + Element Plus + Pinia + Vue Router + Axios + ESLint/Prettier；Element Plus 中文 locale；全局样式 PC 布局；Vite 开发代理 `/api` → 后端地址（env 可覆盖）；引入 `pdfjs-dist`、`hash-wasm` 并规划 Worker；生产构建由 NestJS 托管 `web/dist`（SPA fallback，排除 `/api`，不得暴露 data/）或统一静态服务，与 README 启动方式一致。
- 根脚本需接入：`dev` 并行 server+web（如 concurrently），`build` 构建 server+web，`start` 生产启动，`lint`/`test` 覆盖双端（注意根固定 devDependencies 问题，安装前端依赖后确认 @nestjs 仍提升在根 node_modules，必要时调整根 devDeps 或 npm overrides）。
- 完成后验证 `npm run dev` 打开前端并代理访问 `/api/health`；`npm run build` 成功；更新根脚本/README/handoff，勾选 4.1。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 4.1 前端工程初始化

- 依赖版本：vue 3.5.47、vite 7.3.8、@vitejs/plugin-vue 6.1.1、typescript ~5.9.3、vue-tsc 3.4.1、element-plus 2.14.9、pinia 3.0.4、vue-router 4.6.5、axios 1.22、pdfjs-dist 6.5.438、hash-wasm 4.13.0、vitest 5.1.2、@vue/test-utils 2.6、jsdom 31.3；根 devDependency `concurrently@10.1.0`；server 新增 `@nestjs/serve-static@5.0.5`。**注意：根 package.json 仍固定 eslint@9/jest@29/typescript@5.9，且 @nestjs/* 仍全部提升在根 node_modules；后续安装前端依赖后要复查 `ls node_modules/@nestjs`。**
- `web/` 配置：`vite.config.ts`（host 127.0.0.1、port `VITE_WEB_PORT` 默认 5173、strictPort、proxy `/api` → `VITE_API_TARGET` 默认 `http://127.0.0.1:3000`、outDir dist）；`vitest.config.ts`（environment node，include src/**/*.spec.ts）；`tsconfig.json` strict + Bundler + noUnused* + types vite/client；`eslint.config.mjs`（js recommended + tseslint recommended + pluginVue flat/essential + prettier，禁用 multi-word-component-names，禁止 v-html）；`.prettierrc`/`.prettierignore`。
- `web/src/` 当前：`main.ts`（createApp + ElementPlus zhCn locale + element-plus CSS + assets/styles.css）；`App.vue` 为 4.1 占位页（fetch `/api/health` 展示状态，4.3/4.5 会替换为路由/布局）；`env.d.ts`；`assets/styles.css`。
- 根脚本：`dev` = `concurrently -k -n server,web -c cyan,green "npm run start:dev -w server" "npm run dev -w web"`；`build` = server build && web build（web build 内含 `vue-tsc --noEmit`）；`start` = server `start:prod`；`lint`/`format:check`/`typecheck`/`test` 顺序执行双端。
- 生产静态托管：`server/src/app.module.ts` 在模块加载时检查 `web/dist/index.html` 是否存在，存在则导入 `ServeStaticModule.forRoot({ rootPath: WEB_DIST_DIR, exclude: ["/api", "/api/*path"] })`（Express 5 下必须用 `*path` 而非 `(.*)`）；`data/` 不在静态目录内。
- 验证记录：root `npm run dev` 启动后 `http://127.0.0.1:5173/` 200、`/api/health` 200；生产 `node dist/main.js` 下 `/`、`/files/123/preview` 返回 index.html，`/api/health` 200，`/api/not-exists` 统一 JSON 404；build 有 Element Plus 全量引入导致的 chunk >500kB 警告（后续可优化按需/分包，不影响功能）。
### 4.2 请求层与全局状态

- `web/src/api/http.ts`：`http = axios.create({ baseURL: "/api", withCredentials: true, timeout: 30000 })`；导出 `get/post/put/patch/del` 返回 `response.data`；拦截器将 AxiosError 转 `ApiError(code,message,status,details)`：超时 `TIMEOUT`「请求超时，请稍后重试」、无响应 `NETWORK_ERROR`「网络异常，请检查网络连接后重试」、响应体取 `code/message/details`，缺省 `HTTP_ERROR`；非 cancel 错误默认 `ElMessage({type:"error", message, grouping:true})`；401 且未 `skipAuthRedirect` 调用 `setUnauthorizedHandler` 注册回调。自定义 AxiosRequestConfig 字段 `skipErrorToast`/`skipAuthRedirect` 已做模块增强。**登录/退出/me 接口均传 skipErrorToast+skipAuthRedirect；登录页自行展示错误。**
- `web/src/api/auth.ts`：fetchSetupStatus、setupInit、login(skip toast/redirect)、logout(skip)、fetchMe(skip)、changePassword；`api/admins.ts`：listAdmins/createAdmin/updateAdminStatus/resetAdminPassword/deleteAdmin；`api/config.ts`：fetchPublicConfig。
- `stores/user.ts`（setup store）：`user/loading/isLoggedIn/isSuperAdmin/setUser/reset/fetchMe/login/logout`；fetchMe 失败清空并抛出；logout 无论接口是否成功 finally 清空本地。
- `stores/config.ts`：`config/loading/load(force)/reset`；并发 load 共享同一 pending promise；成功后缓存；`main.ts` 启动时 `void useConfigStore(pinia).load().catch(()=>undefined)` 预加载。
- `utils/`：date.ts `formatDateTime`/`formatDate`（本地时区 `YYYY-MM-DD HH:mm:ss`，非法→`—`）；file.ts `FILE_CATEGORY_LABELS/FILE_CATEGORY_OPTIONS/formatFileSize/getCategoryLabel`；confirm.ts `confirmAction`/`confirmDeleteFile`（ElMessageBox，确认 true 取消/关闭 false）。
- `main.ts`：createPinia + ElementPlus + setUnauthorizedHandler（当前用 `window.location.assign("/login?redirect=...")`，4.3 应改为 router.replace 并避免与守卫重复跳转）；App.vue 仍为占位页。
- 测试：`utils/date.spec.ts`、`utils/file.spec.ts`、`stores/config.spec.ts`、`api/http.spec.ts`（mock element-plus ElMessage 与 axios adapter，验证错误映射、401 处理、skip 选项、网络/超时提示）。
### 4.4 首次初始化页面

- `web/src/views/SetupView.vue`：Element Plus 表单与卡片布局；校验函数 validateUsername/validatePassword/validateConfirmPassword/validateDisplayName 与后端规则一致；`submitting` 防重复、回车提交；错误通过 alert 展示（`api/auth.setupInit` 已加 `skipErrorToast: true`）；409 或 code SETUP_ALREADY_DONE → setupStore.setInitialized(true) + 提示 + `router.replace("/login")`；成功 → userStore.setUser、setupStore.setInitialized(true)、`router.replace("/files")`。
- 注意：密码输入框 v-model 不加 trim；用户名与显示名称提交时 trim；显示名称空串转 null。
### 4.6 子管理员管理页面

- `AdminsView.vue` 完整实现：列表 + 加载/错误/空状态；创建/启用停用/重置密码/删除 4 类操作；`confirmAction` 统一确认弹窗；`formatDateTime` 展示创建时间；`getErrorMessage` 处理创建/重置 inline 错误；`api/admins.ts` 中 createAdmin/resetAdminPassword 设 skipErrorToast。
- 页面依赖后端 `/api/admins` 仅 SUPER_ADMIN 可访问；菜单隐藏由 MainLayout `v-if="userStore.isSuperAdmin"`，直接访问 `/admins` 由路由守卫 + RolesGuard 拦截。
### 4.7 前端基础测试

- Vitest：6 文件 17 用例（date/file/navigation/config store/http/guard）。
- 根脚本全量验证通过：lint、format:check、typecheck、test、build。
- 浏览器实测记录：初始化 → 自动登录进入文件页 → 管理员页创建子管理员 → 退出 → 子管理员登录（菜单隐藏、直接访问 /admins 被重定向并提示无权限）。测试使用测试库 `arkiv_test` 与临时 DATA_DIR，结束后已清理进程与数据。
- 阶段 4 完成。后续前端页面继续复用：`types.ts`、`api/http.ts`（支持 skip 选项与 ApiError）、`stores/{user,config,setup}.ts`、`utils/*`、`MainLayout`、`ChangePasswordDialog`。
### 5.2–5.4 上传队列、Web Worker 哈希与断点续传

- `web/src/api/uploads.ts`：initUpload/getUploadSession/putUploadChunk（Content-Type octet-stream、X-Chunk-MD5、timeout:0、skipErrorToast、signal）/completeUpload/cancelUpload；`types.ts` 增加 UploadSessionStatus/UploadSessionInfo。
- `web/src/stores/upload.ts`：结构见 TODO 5.2/5.4 记录；关键决策：每次执行（包括继续/重试）都调用 initUpload 对齐服务端实际 missingChunks（指纹相同则续传）；分片批次使用独立 AbortController 并在任一永久失败时 abort 其余在途分片；pause 时 abort 任务 controller 且 runTask catch 仅在状态仍为 hashing/uploading/merging 时置 paused，避免用户快速点击继续时旧 runTask 覆盖 waiting；成功通过 completedVersion 通知列表刷新。
- `workers/hash-core.ts`/`file-hash.worker.ts`/`utils/file-hash.ts`：真实浏览器中已验证 5MB+1 字节多分片文件上传：Worker 增量 SHA-256/指纹、Worker 分片 MD5、并发分片 PUT、合并成功，最终磁盘文件 sha256 与浏览器生成内容一致（576501ba...）。
- 测试：`workers/hash-core.spec.ts` 5 用例；`stores/upload.spec.ts` 9 用例（将在 5.6 提交并汇总）。
## 5. 下一步任务（5.5）要点

- `UploadDropZone.vue`（拖拽/点击选择、multiple、超限/重复提示）；`UploadPanel.vue`（Header 上传队列按钮 + el-drawer 抽屉，任务列表/进度/操作/状态反馈 Toast+列表项/清除已完成/过渡提示）；MainLayout 挂载 UploadPanel；FilesView 挂载 UploadDropZone 并 watch uploadStore.completedVersion 刷新列表（浏览器已验证：拖拽上传→Worker/分片→列表立即出现新文件→删除二次确认生效）。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 3.5 后端文件模块测试

- `files-stream-endpoints.spec.ts` 增加 2MB 文件：完整下载内容/sha256、`bytes=-1024` 尾段、中段 Range、HEAD Content-Length 校验均通过。
- 阶段 3 完成（后端接口总览）：`GET /api/files`、`GET /api/files/:id`、`GET /api/files/:id/content`、`GET /api/files/:id/download`、`DELETE /api/files/:id`；均为登录接口，文件操作对 SUPER_ADMIN/SUB_ADMIN 开放。
- 后端阶段 0-3 共 36 套件 174 用例全部通过；所有接口统一 `/api` 前缀，错误体 `{code,message,details?}`。
## 5. 下一步任务（4.1）要点

- 阶段 4 前端初始化：`web/` 使用 Vite + Vue 3 + TS strict + Element Plus + Pinia + Vue Router + Axios + ESLint/Prettier；Element Plus 中文 locale；全局样式 PC 布局；Vite 开发代理 `/api` → 后端地址（env 可覆盖）；引入 `pdfjs-dist`、`hash-wasm` 并规划 Worker；生产构建由 NestJS 托管 `web/dist`（SPA fallback，排除 `/api`，不得暴露 data/）或统一静态服务，与 README 启动方式一致。
- 根脚本需接入：`dev` 并行 server+web（如 concurrently），`build` 构建 server+web，`start` 生产启动，`lint`/`test` 覆盖双端（注意根固定 devDependencies 问题，安装前端依赖后确认 @nestjs 仍提升在根 node_modules，必要时调整根 devDeps 或 npm overrides）。
- 完成后验证 `npm run dev` 打开前端并代理访问 `/api/health`；`npm run build` 成功；更新根脚本/README/handoff，勾选 4.1。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 4.1 前端工程初始化

- 依赖版本：vue 3.5.47、vite 7.3.8、@vitejs/plugin-vue 6.1.1、typescript ~5.9.3、vue-tsc 3.4.1、element-plus 2.14.9、pinia 3.0.4、vue-router 4.6.5、axios 1.22、pdfjs-dist 6.5.438、hash-wasm 4.13.0、vitest 5.1.2、@vue/test-utils 2.6、jsdom 31.3；根 devDependency `concurrently@10.1.0`；server 新增 `@nestjs/serve-static@5.0.5`。**注意：根 package.json 仍固定 eslint@9/jest@29/typescript@5.9，且 @nestjs/* 仍全部提升在根 node_modules；后续安装前端依赖后要复查 `ls node_modules/@nestjs`。**
- `web/` 配置：`vite.config.ts`（host 127.0.0.1、port `VITE_WEB_PORT` 默认 5173、strictPort、proxy `/api` → `VITE_API_TARGET` 默认 `http://127.0.0.1:3000`、outDir dist）；`vitest.config.ts`（environment node，include src/**/*.spec.ts）；`tsconfig.json` strict + Bundler + noUnused* + types vite/client；`eslint.config.mjs`（js recommended + tseslint recommended + pluginVue flat/essential + prettier，禁用 multi-word-component-names，禁止 v-html）；`.prettierrc`/`.prettierignore`。
- `web/src/` 当前：`main.ts`（createApp + ElementPlus zhCn locale + element-plus CSS + assets/styles.css）；`App.vue` 为 4.1 占位页（fetch `/api/health` 展示状态，4.3/4.5 会替换为路由/布局）；`env.d.ts`；`assets/styles.css`。
- 根脚本：`dev` = `concurrently -k -n server,web -c cyan,green "npm run start:dev -w server" "npm run dev -w web"`；`build` = server build && web build（web build 内含 `vue-tsc --noEmit`）；`start` = server `start:prod`；`lint`/`format:check`/`typecheck`/`test` 顺序执行双端。
- 生产静态托管：`server/src/app.module.ts` 在模块加载时检查 `web/dist/index.html` 是否存在，存在则导入 `ServeStaticModule.forRoot({ rootPath: WEB_DIST_DIR, exclude: ["/api", "/api/*path"] })`（Express 5 下必须用 `*path` 而非 `(.*)`）；`data/` 不在静态目录内。
- 验证记录：root `npm run dev` 启动后 `http://127.0.0.1:5173/` 200、`/api/health` 200；生产 `node dist/main.js` 下 `/`、`/files/123/preview` 返回 index.html，`/api/health` 200，`/api/not-exists` 统一 JSON 404；build 有 Element Plus 全量引入导致的 chunk >500kB 警告（后续可优化按需/分包，不影响功能）。
### 4.2 请求层与全局状态

- `web/src/api/http.ts`：`http = axios.create({ baseURL: "/api", withCredentials: true, timeout: 30000 })`；导出 `get/post/put/patch/del` 返回 `response.data`；拦截器将 AxiosError 转 `ApiError(code,message,status,details)`：超时 `TIMEOUT`「请求超时，请稍后重试」、无响应 `NETWORK_ERROR`「网络异常，请检查网络连接后重试」、响应体取 `code/message/details`，缺省 `HTTP_ERROR`；非 cancel 错误默认 `ElMessage({type:"error", message, grouping:true})`；401 且未 `skipAuthRedirect` 调用 `setUnauthorizedHandler` 注册回调。自定义 AxiosRequestConfig 字段 `skipErrorToast`/`skipAuthRedirect` 已做模块增强。**登录/退出/me 接口均传 skipErrorToast+skipAuthRedirect；登录页自行展示错误。**
- `web/src/api/auth.ts`：fetchSetupStatus、setupInit、login(skip toast/redirect)、logout(skip)、fetchMe(skip)、changePassword；`api/admins.ts`：listAdmins/createAdmin/updateAdminStatus/resetAdminPassword/deleteAdmin；`api/config.ts`：fetchPublicConfig。
- `stores/user.ts`（setup store）：`user/loading/isLoggedIn/isSuperAdmin/setUser/reset/fetchMe/login/logout`；fetchMe 失败清空并抛出；logout 无论接口是否成功 finally 清空本地。
- `stores/config.ts`：`config/loading/load(force)/reset`；并发 load 共享同一 pending promise；成功后缓存；`main.ts` 启动时 `void useConfigStore(pinia).load().catch(()=>undefined)` 预加载。
- `utils/`：date.ts `formatDateTime`/`formatDate`（本地时区 `YYYY-MM-DD HH:mm:ss`，非法→`—`）；file.ts `FILE_CATEGORY_LABELS/FILE_CATEGORY_OPTIONS/formatFileSize/getCategoryLabel`；confirm.ts `confirmAction`/`confirmDeleteFile`（ElMessageBox，确认 true 取消/关闭 false）。
- `main.ts`：createPinia + ElementPlus + setUnauthorizedHandler（当前用 `window.location.assign("/login?redirect=...")`，4.3 应改为 router.replace 并避免与守卫重复跳转）；App.vue 仍为占位页。
- 测试：`utils/date.spec.ts`、`utils/file.spec.ts`、`stores/config.spec.ts`、`api/http.spec.ts`（mock element-plus ElMessage 与 axios adapter，验证错误映射、401 处理、skip 选项、网络/超时提示）。
### 4.4 首次初始化页面

- `web/src/views/SetupView.vue`：Element Plus 表单与卡片布局；校验函数 validateUsername/validatePassword/validateConfirmPassword/validateDisplayName 与后端规则一致；`submitting` 防重复、回车提交；错误通过 alert 展示（`api/auth.setupInit` 已加 `skipErrorToast: true`）；409 或 code SETUP_ALREADY_DONE → setupStore.setInitialized(true) + 提示 + `router.replace("/login")`；成功 → userStore.setUser、setupStore.setInitialized(true)、`router.replace("/files")`。
- 注意：密码输入框 v-model 不加 trim；用户名与显示名称提交时 trim；显示名称空串转 null。
### 4.6 子管理员管理页面

- `AdminsView.vue` 完整实现：列表 + 加载/错误/空状态；创建/启用停用/重置密码/删除 4 类操作；`confirmAction` 统一确认弹窗；`formatDateTime` 展示创建时间；`getErrorMessage` 处理创建/重置 inline 错误；`api/admins.ts` 中 createAdmin/resetAdminPassword 设 skipErrorToast。
- 页面依赖后端 `/api/admins` 仅 SUPER_ADMIN 可访问；菜单隐藏由 MainLayout `v-if="userStore.isSuperAdmin"`，直接访问 `/admins` 由路由守卫 + RolesGuard 拦截。
### 4.7 前端基础测试

- Vitest：6 文件 17 用例（date/file/navigation/config store/http/guard）。
- 根脚本全量验证通过：lint、format:check、typecheck、test、build。
- 浏览器实测记录：初始化 → 自动登录进入文件页 → 管理员页创建子管理员 → 退出 → 子管理员登录（菜单隐藏、直接访问 /admins 被重定向并提示无权限）。测试使用测试库 `arkiv_test` 与临时 DATA_DIR，结束后已清理进程与数据。
- 阶段 4 完成。后续前端页面继续复用：`types.ts`、`api/http.ts`（支持 skip 选项与 ApiError）、`stores/{user,config,setup}.ts`、`utils/*`、`MainLayout`、`ChangePasswordDialog`。
## 5. 下一步任务（5.1）要点

- 创建前端文件 API（`web/src/api/files.ts`）：`listFiles(params)`（GET /api/files，keyword/category/cursor/pageSize）、`getFile(id)`、`deleteFile(id)`、`getFileContentUrl(id)`/`getFileDownloadUrl(id)` 返回 `/api/files/:id/content|download`。类型复用 `types.ts` FileItem/FileListResponse。
- 实现 `FilesView.vue`：表格列文件名（类型图标/标签+名称省略 title）、类型、大小 formatFileSize、上传人、上传时间 formatDateTime、操作（预览/下载/删除）；游标分页（pageSize 取 config store，默认 20）上一页/下一页 + 当前页游标栈，筛选/搜索变化重置；搜索输入防抖 300ms；类型筛选下拉（全部/PDF/Word/Excel/PPT/图片/视频/音频/其他）；搜索与筛选组合；请求竞态处理（递增 requestId 丢弃过期响应）；空状态区分无数据 vs 无搜索结果；加载态/错误重试；列表状态同步到 URL query（keyword/category/cursor? 分页游标栈建议同步 cursor 或 page 栈说明），从预览页返回保留现场；上传成功后（5.2/5.4 后续）刷新/插入列表；下载用 `<a href="/api/files/:id/download">` 或 window.location 触发同源下载（大文件不走 blob）；删除走统一确认（6.6 完善，可先用 confirmDeleteFile + deleteFile API）。
- 可在 5.1 先实现下载/删除基础交互（删除确认+成功后刷新列表），6.6 再统一下载/删除交互细节。预览按钮先跳转 `/files/:id/preview`（6.x 页面实现）。
- 注意：5.1 完成标准：列表、排序、分页、搜索、筛选、空状态全部符合需求 3.4；补组件/工具测试或浏览器验证。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 3.5 后端文件模块测试

- `files-stream-endpoints.spec.ts` 增加 2MB 文件：完整下载内容/sha256、`bytes=-1024` 尾段、中段 Range、HEAD Content-Length 校验均通过。
- 阶段 3 完成（后端接口总览）：`GET /api/files`、`GET /api/files/:id`、`GET /api/files/:id/content`、`GET /api/files/:id/download`、`DELETE /api/files/:id`；均为登录接口，文件操作对 SUPER_ADMIN/SUB_ADMIN 开放。
- 后端阶段 0-3 共 36 套件 174 用例全部通过；所有接口统一 `/api` 前缀，错误体 `{code,message,details?}`。
## 5. 下一步任务（4.1）要点

- 阶段 4 前端初始化：`web/` 使用 Vite + Vue 3 + TS strict + Element Plus + Pinia + Vue Router + Axios + ESLint/Prettier；Element Plus 中文 locale；全局样式 PC 布局；Vite 开发代理 `/api` → 后端地址（env 可覆盖）；引入 `pdfjs-dist`、`hash-wasm` 并规划 Worker；生产构建由 NestJS 托管 `web/dist`（SPA fallback，排除 `/api`，不得暴露 data/）或统一静态服务，与 README 启动方式一致。
- 根脚本需接入：`dev` 并行 server+web（如 concurrently），`build` 构建 server+web，`start` 生产启动，`lint`/`test` 覆盖双端（注意根固定 devDependencies 问题，安装前端依赖后确认 @nestjs 仍提升在根 node_modules，必要时调整根 devDeps 或 npm overrides）。
- 完成后验证 `npm run dev` 打开前端并代理访问 `/api/health`；`npm run build` 成功；更新根脚本/README/handoff，勾选 4.1。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 4.1 前端工程初始化

- 依赖版本：vue 3.5.47、vite 7.3.8、@vitejs/plugin-vue 6.1.1、typescript ~5.9.3、vue-tsc 3.4.1、element-plus 2.14.9、pinia 3.0.4、vue-router 4.6.5、axios 1.22、pdfjs-dist 6.5.438、hash-wasm 4.13.0、vitest 5.1.2、@vue/test-utils 2.6、jsdom 31.3；根 devDependency `concurrently@10.1.0`；server 新增 `@nestjs/serve-static@5.0.5`。**注意：根 package.json 仍固定 eslint@9/jest@29/typescript@5.9，且 @nestjs/* 仍全部提升在根 node_modules；后续安装前端依赖后要复查 `ls node_modules/@nestjs`。**
- `web/` 配置：`vite.config.ts`（host 127.0.0.1、port `VITE_WEB_PORT` 默认 5173、strictPort、proxy `/api` → `VITE_API_TARGET` 默认 `http://127.0.0.1:3000`、outDir dist）；`vitest.config.ts`（environment node，include src/**/*.spec.ts）；`tsconfig.json` strict + Bundler + noUnused* + types vite/client；`eslint.config.mjs`（js recommended + tseslint recommended + pluginVue flat/essential + prettier，禁用 multi-word-component-names，禁止 v-html）；`.prettierrc`/`.prettierignore`。
- `web/src/` 当前：`main.ts`（createApp + ElementPlus zhCn locale + element-plus CSS + assets/styles.css）；`App.vue` 为 4.1 占位页（fetch `/api/health` 展示状态，4.3/4.5 会替换为路由/布局）；`env.d.ts`；`assets/styles.css`。
- 根脚本：`dev` = `concurrently -k -n server,web -c cyan,green "npm run start:dev -w server" "npm run dev -w web"`；`build` = server build && web build（web build 内含 `vue-tsc --noEmit`）；`start` = server `start:prod`；`lint`/`format:check`/`typecheck`/`test` 顺序执行双端。
- 生产静态托管：`server/src/app.module.ts` 在模块加载时检查 `web/dist/index.html` 是否存在，存在则导入 `ServeStaticModule.forRoot({ rootPath: WEB_DIST_DIR, exclude: ["/api", "/api/*path"] })`（Express 5 下必须用 `*path` 而非 `(.*)`）；`data/` 不在静态目录内。
- 验证记录：root `npm run dev` 启动后 `http://127.0.0.1:5173/` 200、`/api/health` 200；生产 `node dist/main.js` 下 `/`、`/files/123/preview` 返回 index.html，`/api/health` 200，`/api/not-exists` 统一 JSON 404；build 有 Element Plus 全量引入导致的 chunk >500kB 警告（后续可优化按需/分包，不影响功能）。
### 4.2 请求层与全局状态

- `web/src/api/http.ts`：`http = axios.create({ baseURL: "/api", withCredentials: true, timeout: 30000 })`；导出 `get/post/put/patch/del` 返回 `response.data`；拦截器将 AxiosError 转 `ApiError(code,message,status,details)`：超时 `TIMEOUT`「请求超时，请稍后重试」、无响应 `NETWORK_ERROR`「网络异常，请检查网络连接后重试」、响应体取 `code/message/details`，缺省 `HTTP_ERROR`；非 cancel 错误默认 `ElMessage({type:"error", message, grouping:true})`；401 且未 `skipAuthRedirect` 调用 `setUnauthorizedHandler` 注册回调。自定义 AxiosRequestConfig 字段 `skipErrorToast`/`skipAuthRedirect` 已做模块增强。**登录/退出/me 接口均传 skipErrorToast+skipAuthRedirect；登录页自行展示错误。**
- `web/src/api/auth.ts`：fetchSetupStatus、setupInit、login(skip toast/redirect)、logout(skip)、fetchMe(skip)、changePassword；`api/admins.ts`：listAdmins/createAdmin/updateAdminStatus/resetAdminPassword/deleteAdmin；`api/config.ts`：fetchPublicConfig。
- `stores/user.ts`（setup store）：`user/loading/isLoggedIn/isSuperAdmin/setUser/reset/fetchMe/login/logout`；fetchMe 失败清空并抛出；logout 无论接口是否成功 finally 清空本地。
- `stores/config.ts`：`config/loading/load(force)/reset`；并发 load 共享同一 pending promise；成功后缓存；`main.ts` 启动时 `void useConfigStore(pinia).load().catch(()=>undefined)` 预加载。
- `utils/`：date.ts `formatDateTime`/`formatDate`（本地时区 `YYYY-MM-DD HH:mm:ss`，非法→`—`）；file.ts `FILE_CATEGORY_LABELS/FILE_CATEGORY_OPTIONS/formatFileSize/getCategoryLabel`；confirm.ts `confirmAction`/`confirmDeleteFile`（ElMessageBox，确认 true 取消/关闭 false）。
- `main.ts`：createPinia + ElementPlus + setUnauthorizedHandler（当前用 `window.location.assign("/login?redirect=...")`，4.3 应改为 router.replace 并避免与守卫重复跳转）；App.vue 仍为占位页。
- 测试：`utils/date.spec.ts`、`utils/file.spec.ts`、`stores/config.spec.ts`、`api/http.spec.ts`（mock element-plus ElMessage 与 axios adapter，验证错误映射、401 处理、skip 选项、网络/超时提示）。
### 4.4 首次初始化页面

- `web/src/views/SetupView.vue`：Element Plus 表单与卡片布局；校验函数 validateUsername/validatePassword/validateConfirmPassword/validateDisplayName 与后端规则一致；`submitting` 防重复、回车提交；错误通过 alert 展示（`api/auth.setupInit` 已加 `skipErrorToast: true`）；409 或 code SETUP_ALREADY_DONE → setupStore.setInitialized(true) + 提示 + `router.replace("/login")`；成功 → userStore.setUser、setupStore.setInitialized(true)、`router.replace("/files")`。
- 注意：密码输入框 v-model 不加 trim；用户名与显示名称提交时 trim；显示名称空串转 null。
### 4.6 子管理员管理页面

- `AdminsView.vue` 完整实现：列表 + 加载/错误/空状态；创建/启用停用/重置密码/删除 4 类操作；`confirmAction` 统一确认弹窗；`formatDateTime` 展示创建时间；`getErrorMessage` 处理创建/重置 inline 错误；`api/admins.ts` 中 createAdmin/resetAdminPassword 设 skipErrorToast。
- 页面依赖后端 `/api/admins` 仅 SUPER_ADMIN 可访问；菜单隐藏由 MainLayout `v-if="userStore.isSuperAdmin"`，直接访问 `/admins` 由路由守卫 + RolesGuard 拦截。
### 5.1 文件列表页面

- `web/src/api/files.ts`：`listFiles({keyword,category,cursor,pageSize})` 用 query params；`getFile`、`deleteFile`；`getFileContentUrl`/`getFileDownloadUrl` 返回 `/api/files/:id/content|download`。
- `FilesView.vue` 状态与函数：keywordInput/keyword（debounce 300ms watch）、category（el-select change 调 applyFilters；**不要用 watch(category) 否则 URL 恢复时重复重置**）、cursorStack（[初始 ""]；下一页 push nextCursor，上一页 pop；同步 query `cursors` 逗号连接和 `cursor` 当前游标）、requestSeq 竞态保护、configStore.load() 获取 pageSize（失败回退 20）、onMounted parseStateFromRoute 恢复 query 状态后再加载。
- URL query：keyword/category/cursor/cursors；`router.replace({ path:"/files", query })`；从预览页 `router.back()` 回来按 URL 恢复关键词/筛选/页码栈。
- UI：工具栏搜索（clearable maxlength255）+ 分类下拉（全部类型 + 8 类）+ 清除筛选；表格列与配色徽标（utils/file `FILE_CATEGORY_BADGES`）；分页栏「第 N 页 + 上一页/下一页」；下载 `window.location.assign(getFileDownloadUrl(id))`；删除确认后调用 deleteFile，若当前页唯一项且非第一页则回退一页再加载。
- 后续 5.5 将把上传区域/上传面板放到该页面顶部（FilesView 中插入 UploadPanel/UploadDropZone 并对接 uploadStore 完成事件刷新列表）。
## 5. 下一步任务（5.2）要点

- 实现 `web/src/stores/upload.ts` Pinia 上传队列：
  - 任务类型 UploadTask：id、file: File、fileName、size、lastModified、status（waiting/hashing/uploading/paused/merging/success/error）、fingerprint、fileHash、sessionId、chunkSize、totalChunks、uploadedChunks: Set<number>（Pinia reactive 需注意用 new Set 并替换/常规 set 响应式；可用 ref 或 reactive Map）、progress（已传字节/总字节，按已成功分片字节/总大小计算）、uploadedBytes、errorMessage、abortController、retryCount、finalName（成功后原始返回名）等；为便于测试，状态机操作应为可单测的 action。
  - 队列调度：最多 config.uploadMaxFiles（默认 3）个任务同时执行；等待队列按创建顺序启动；任务完成/失败/暂停/取消后自动调度下一个；手动重试/继续进入队列或直接启动。
  - 重复选择相同文件：同指纹且进行中（waiting/hashing/uploading/paused/merging）提示并复用/忽略；已成功后再选作为新任务上传（不做秒传）。
  - 事件/状态通知：任务列表响应式；提供事件回调或计数器（如 completedVersion / onCompleted hooks）供文件列表刷新/插入；成功任务保留最终文件名（后端重命名结果）与记录；提供 clearFinished() 清理已完成。
  - 5.2 此步先实现任务模型与调度骨架/状态迁移，具体哈希与上传执行在 5.3/5.4 接入；仍要保证 lint/typecheck/build 通过，并写基础单测（可用 mock 任务执行器）覆盖并发限制与队列调度。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 3.5 后端文件模块测试

- `files-stream-endpoints.spec.ts` 增加 2MB 文件：完整下载内容/sha256、`bytes=-1024` 尾段、中段 Range、HEAD Content-Length 校验均通过。
- 阶段 3 完成（后端接口总览）：`GET /api/files`、`GET /api/files/:id`、`GET /api/files/:id/content`、`GET /api/files/:id/download`、`DELETE /api/files/:id`；均为登录接口，文件操作对 SUPER_ADMIN/SUB_ADMIN 开放。
- 后端阶段 0-3 共 36 套件 174 用例全部通过；所有接口统一 `/api` 前缀，错误体 `{code,message,details?}`。
## 5. 下一步任务（4.1）要点

- 阶段 4 前端初始化：`web/` 使用 Vite + Vue 3 + TS strict + Element Plus + Pinia + Vue Router + Axios + ESLint/Prettier；Element Plus 中文 locale；全局样式 PC 布局；Vite 开发代理 `/api` → 后端地址（env 可覆盖）；引入 `pdfjs-dist`、`hash-wasm` 并规划 Worker；生产构建由 NestJS 托管 `web/dist`（SPA fallback，排除 `/api`，不得暴露 data/）或统一静态服务，与 README 启动方式一致。
- 根脚本需接入：`dev` 并行 server+web（如 concurrently），`build` 构建 server+web，`start` 生产启动，`lint`/`test` 覆盖双端（注意根固定 devDependencies 问题，安装前端依赖后确认 @nestjs 仍提升在根 node_modules，必要时调整根 devDeps 或 npm overrides）。
- 完成后验证 `npm run dev` 打开前端并代理访问 `/api/health`；`npm run build` 成功；更新根脚本/README/handoff，勾选 4.1。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 4.1 前端工程初始化

- 依赖版本：vue 3.5.47、vite 7.3.8、@vitejs/plugin-vue 6.1.1、typescript ~5.9.3、vue-tsc 3.4.1、element-plus 2.14.9、pinia 3.0.4、vue-router 4.6.5、axios 1.22、pdfjs-dist 6.5.438、hash-wasm 4.13.0、vitest 5.1.2、@vue/test-utils 2.6、jsdom 31.3；根 devDependency `concurrently@10.1.0`；server 新增 `@nestjs/serve-static@5.0.5`。**注意：根 package.json 仍固定 eslint@9/jest@29/typescript@5.9，且 @nestjs/* 仍全部提升在根 node_modules；后续安装前端依赖后要复查 `ls node_modules/@nestjs`。**
- `web/` 配置：`vite.config.ts`（host 127.0.0.1、port `VITE_WEB_PORT` 默认 5173、strictPort、proxy `/api` → `VITE_API_TARGET` 默认 `http://127.0.0.1:3000`、outDir dist）；`vitest.config.ts`（environment node，include src/**/*.spec.ts）；`tsconfig.json` strict + Bundler + noUnused* + types vite/client；`eslint.config.mjs`（js recommended + tseslint recommended + pluginVue flat/essential + prettier，禁用 multi-word-component-names，禁止 v-html）；`.prettierrc`/`.prettierignore`。
- `web/src/` 当前：`main.ts`（createApp + ElementPlus zhCn locale + element-plus CSS + assets/styles.css）；`App.vue` 为 4.1 占位页（fetch `/api/health` 展示状态，4.3/4.5 会替换为路由/布局）；`env.d.ts`；`assets/styles.css`。
- 根脚本：`dev` = `concurrently -k -n server,web -c cyan,green "npm run start:dev -w server" "npm run dev -w web"`；`build` = server build && web build（web build 内含 `vue-tsc --noEmit`）；`start` = server `start:prod`；`lint`/`format:check`/`typecheck`/`test` 顺序执行双端。
- 生产静态托管：`server/src/app.module.ts` 在模块加载时检查 `web/dist/index.html` 是否存在，存在则导入 `ServeStaticModule.forRoot({ rootPath: WEB_DIST_DIR, exclude: ["/api", "/api/*path"] })`（Express 5 下必须用 `*path` 而非 `(.*)`）；`data/` 不在静态目录内。
- 验证记录：root `npm run dev` 启动后 `http://127.0.0.1:5173/` 200、`/api/health` 200；生产 `node dist/main.js` 下 `/`、`/files/123/preview` 返回 index.html，`/api/health` 200，`/api/not-exists` 统一 JSON 404；build 有 Element Plus 全量引入导致的 chunk >500kB 警告（后续可优化按需/分包，不影响功能）。
### 4.2 请求层与全局状态

- `web/src/api/http.ts`：`http = axios.create({ baseURL: "/api", withCredentials: true, timeout: 30000 })`；导出 `get/post/put/patch/del` 返回 `response.data`；拦截器将 AxiosError 转 `ApiError(code,message,status,details)`：超时 `TIMEOUT`「请求超时，请稍后重试」、无响应 `NETWORK_ERROR`「网络异常，请检查网络连接后重试」、响应体取 `code/message/details`，缺省 `HTTP_ERROR`；非 cancel 错误默认 `ElMessage({type:"error", message, grouping:true})`；401 且未 `skipAuthRedirect` 调用 `setUnauthorizedHandler` 注册回调。自定义 AxiosRequestConfig 字段 `skipErrorToast`/`skipAuthRedirect` 已做模块增强。**登录/退出/me 接口均传 skipErrorToast+skipAuthRedirect；登录页自行展示错误。**
- `web/src/api/auth.ts`：fetchSetupStatus、setupInit、login(skip toast/redirect)、logout(skip)、fetchMe(skip)、changePassword；`api/admins.ts`：listAdmins/createAdmin/updateAdminStatus/resetAdminPassword/deleteAdmin；`api/config.ts`：fetchPublicConfig。
- `stores/user.ts`（setup store）：`user/loading/isLoggedIn/isSuperAdmin/setUser/reset/fetchMe/login/logout`；fetchMe 失败清空并抛出；logout 无论接口是否成功 finally 清空本地。
- `stores/config.ts`：`config/loading/load(force)/reset`；并发 load 共享同一 pending promise；成功后缓存；`main.ts` 启动时 `void useConfigStore(pinia).load().catch(()=>undefined)` 预加载。
- `utils/`：date.ts `formatDateTime`/`formatDate`（本地时区 `YYYY-MM-DD HH:mm:ss`，非法→`—`）；file.ts `FILE_CATEGORY_LABELS/FILE_CATEGORY_OPTIONS/formatFileSize/getCategoryLabel`；confirm.ts `confirmAction`/`confirmDeleteFile`（ElMessageBox，确认 true 取消/关闭 false）。
- `main.ts`：createPinia + ElementPlus + setUnauthorizedHandler（当前用 `window.location.assign("/login?redirect=...")`，4.3 应改为 router.replace 并避免与守卫重复跳转）；App.vue 仍为占位页。
- 测试：`utils/date.spec.ts`、`utils/file.spec.ts`、`stores/config.spec.ts`、`api/http.spec.ts`（mock element-plus ElMessage 与 axios adapter，验证错误映射、401 处理、skip 选项、网络/超时提示）。
### 4.4 首次初始化页面

- `web/src/views/SetupView.vue`：Element Plus 表单与卡片布局；校验函数 validateUsername/validatePassword/validateConfirmPassword/validateDisplayName 与后端规则一致；`submitting` 防重复、回车提交；错误通过 alert 展示（`api/auth.setupInit` 已加 `skipErrorToast: true`）；409 或 code SETUP_ALREADY_DONE → setupStore.setInitialized(true) + 提示 + `router.replace("/login")`；成功 → userStore.setUser、setupStore.setInitialized(true)、`router.replace("/files")`。
- 注意：密码输入框 v-model 不加 trim；用户名与显示名称提交时 trim；显示名称空串转 null。
### 4.6 子管理员管理页面

- `AdminsView.vue` 完整实现：列表 + 加载/错误/空状态；创建/启用停用/重置密码/删除 4 类操作；`confirmAction` 统一确认弹窗；`formatDateTime` 展示创建时间；`getErrorMessage` 处理创建/重置 inline 错误；`api/admins.ts` 中 createAdmin/resetAdminPassword 设 skipErrorToast。
- 页面依赖后端 `/api/admins` 仅 SUPER_ADMIN 可访问；菜单隐藏由 MainLayout `v-if="userStore.isSuperAdmin"`，直接访问 `/admins` 由路由守卫 + RolesGuard 拦截。
### 4.7 前端基础测试

- Vitest：6 文件 17 用例（date/file/navigation/config store/http/guard）。
- 根脚本全量验证通过：lint、format:check、typecheck、test、build。
- 浏览器实测记录：初始化 → 自动登录进入文件页 → 管理员页创建子管理员 → 退出 → 子管理员登录（菜单隐藏、直接访问 /admins 被重定向并提示无权限）。测试使用测试库 `arkiv_test` 与临时 DATA_DIR，结束后已清理进程与数据。
- 阶段 4 完成。后续前端页面继续复用：`types.ts`、`api/http.ts`（支持 skip 选项与 ApiError）、`stores/{user,config,setup}.ts`、`utils/*`、`MainLayout`、`ChangePasswordDialog`。
## 5. 下一步任务（5.1）要点

- 创建前端文件 API（`web/src/api/files.ts`）：`listFiles(params)`（GET /api/files，keyword/category/cursor/pageSize）、`getFile(id)`、`deleteFile(id)`、`getFileContentUrl(id)`/`getFileDownloadUrl(id)` 返回 `/api/files/:id/content|download`。类型复用 `types.ts` FileItem/FileListResponse。
- 实现 `FilesView.vue`：表格列文件名（类型图标/标签+名称省略 title）、类型、大小 formatFileSize、上传人、上传时间 formatDateTime、操作（预览/下载/删除）；游标分页（pageSize 取 config store，默认 20）上一页/下一页 + 当前页游标栈，筛选/搜索变化重置；搜索输入防抖 300ms；类型筛选下拉（全部/PDF/Word/Excel/PPT/图片/视频/音频/其他）；搜索与筛选组合；请求竞态处理（递增 requestId 丢弃过期响应）；空状态区分无数据 vs 无搜索结果；加载态/错误重试；列表状态同步到 URL query（keyword/category/cursor? 分页游标栈建议同步 cursor 或 page 栈说明），从预览页返回保留现场；上传成功后（5.2/5.4 后续）刷新/插入列表；下载用 `<a href="/api/files/:id/download">` 或 window.location 触发同源下载（大文件不走 blob）；删除走统一确认（6.6 完善，可先用 confirmDeleteFile + deleteFile API）。
- 可在 5.1 先实现下载/删除基础交互（删除确认+成功后刷新列表），6.6 再统一下载/删除交互细节。预览按钮先跳转 `/files/:id/preview`（6.x 页面实现）。
- 注意：5.1 完成标准：列表、排序、分页、搜索、筛选、空状态全部符合需求 3.4；补组件/工具测试或浏览器验证。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 3.5 后端文件模块测试

- `files-stream-endpoints.spec.ts` 增加 2MB 文件：完整下载内容/sha256、`bytes=-1024` 尾段、中段 Range、HEAD Content-Length 校验均通过。
- 阶段 3 完成（后端接口总览）：`GET /api/files`、`GET /api/files/:id`、`GET /api/files/:id/content`、`GET /api/files/:id/download`、`DELETE /api/files/:id`；均为登录接口，文件操作对 SUPER_ADMIN/SUB_ADMIN 开放。
- 后端阶段 0-3 共 36 套件 174 用例全部通过；所有接口统一 `/api` 前缀，错误体 `{code,message,details?}`。
## 5. 下一步任务（4.1）要点

- 阶段 4 前端初始化：`web/` 使用 Vite + Vue 3 + TS strict + Element Plus + Pinia + Vue Router + Axios + ESLint/Prettier；Element Plus 中文 locale；全局样式 PC 布局；Vite 开发代理 `/api` → 后端地址（env 可覆盖）；引入 `pdfjs-dist`、`hash-wasm` 并规划 Worker；生产构建由 NestJS 托管 `web/dist`（SPA fallback，排除 `/api`，不得暴露 data/）或统一静态服务，与 README 启动方式一致。
- 根脚本需接入：`dev` 并行 server+web（如 concurrently），`build` 构建 server+web，`start` 生产启动，`lint`/`test` 覆盖双端（注意根固定 devDependencies 问题，安装前端依赖后确认 @nestjs 仍提升在根 node_modules，必要时调整根 devDeps 或 npm overrides）。
- 完成后验证 `npm run dev` 打开前端并代理访问 `/api/health`；`npm run build` 成功；更新根脚本/README/handoff，勾选 4.1。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 4.1 前端工程初始化

- 依赖版本：vue 3.5.47、vite 7.3.8、@vitejs/plugin-vue 6.1.1、typescript ~5.9.3、vue-tsc 3.4.1、element-plus 2.14.9、pinia 3.0.4、vue-router 4.6.5、axios 1.22、pdfjs-dist 6.5.438、hash-wasm 4.13.0、vitest 5.1.2、@vue/test-utils 2.6、jsdom 31.3；根 devDependency `concurrently@10.1.0`；server 新增 `@nestjs/serve-static@5.0.5`。**注意：根 package.json 仍固定 eslint@9/jest@29/typescript@5.9，且 @nestjs/* 仍全部提升在根 node_modules；后续安装前端依赖后要复查 `ls node_modules/@nestjs`。**
- `web/` 配置：`vite.config.ts`（host 127.0.0.1、port `VITE_WEB_PORT` 默认 5173、strictPort、proxy `/api` → `VITE_API_TARGET` 默认 `http://127.0.0.1:3000`、outDir dist）；`vitest.config.ts`（environment node，include src/**/*.spec.ts）；`tsconfig.json` strict + Bundler + noUnused* + types vite/client；`eslint.config.mjs`（js recommended + tseslint recommended + pluginVue flat/essential + prettier，禁用 multi-word-component-names，禁止 v-html）；`.prettierrc`/`.prettierignore`。
- `web/src/` 当前：`main.ts`（createApp + ElementPlus zhCn locale + element-plus CSS + assets/styles.css）；`App.vue` 为 4.1 占位页（fetch `/api/health` 展示状态，4.3/4.5 会替换为路由/布局）；`env.d.ts`；`assets/styles.css`。
- 根脚本：`dev` = `concurrently -k -n server,web -c cyan,green "npm run start:dev -w server" "npm run dev -w web"`；`build` = server build && web build（web build 内含 `vue-tsc --noEmit`）；`start` = server `start:prod`；`lint`/`format:check`/`typecheck`/`test` 顺序执行双端。
- 生产静态托管：`server/src/app.module.ts` 在模块加载时检查 `web/dist/index.html` 是否存在，存在则导入 `ServeStaticModule.forRoot({ rootPath: WEB_DIST_DIR, exclude: ["/api", "/api/*path"] })`（Express 5 下必须用 `*path` 而非 `(.*)`）；`data/` 不在静态目录内。
- 验证记录：root `npm run dev` 启动后 `http://127.0.0.1:5173/` 200、`/api/health` 200；生产 `node dist/main.js` 下 `/`、`/files/123/preview` 返回 index.html，`/api/health` 200，`/api/not-exists` 统一 JSON 404；build 有 Element Plus 全量引入导致的 chunk >500kB 警告（后续可优化按需/分包，不影响功能）。
### 4.2 请求层与全局状态

- `web/src/api/http.ts`：`http = axios.create({ baseURL: "/api", withCredentials: true, timeout: 30000 })`；导出 `get/post/put/patch/del` 返回 `response.data`；拦截器将 AxiosError 转 `ApiError(code,message,status,details)`：超时 `TIMEOUT`「请求超时，请稍后重试」、无响应 `NETWORK_ERROR`「网络异常，请检查网络连接后重试」、响应体取 `code/message/details`，缺省 `HTTP_ERROR`；非 cancel 错误默认 `ElMessage({type:"error", message, grouping:true})`；401 且未 `skipAuthRedirect` 调用 `setUnauthorizedHandler` 注册回调。自定义 AxiosRequestConfig 字段 `skipErrorToast`/`skipAuthRedirect` 已做模块增强。**登录/退出/me 接口均传 skipErrorToast+skipAuthRedirect；登录页自行展示错误。**
- `web/src/api/auth.ts`：fetchSetupStatus、setupInit、login(skip toast/redirect)、logout(skip)、fetchMe(skip)、changePassword；`api/admins.ts`：listAdmins/createAdmin/updateAdminStatus/resetAdminPassword/deleteAdmin；`api/config.ts`：fetchPublicConfig。
- `stores/user.ts`（setup store）：`user/loading/isLoggedIn/isSuperAdmin/setUser/reset/fetchMe/login/logout`；fetchMe 失败清空并抛出；logout 无论接口是否成功 finally 清空本地。
- `stores/config.ts`：`config/loading/load(force)/reset`；并发 load 共享同一 pending promise；成功后缓存；`main.ts` 启动时 `void useConfigStore(pinia).load().catch(()=>undefined)` 预加载。
- `utils/`：date.ts `formatDateTime`/`formatDate`（本地时区 `YYYY-MM-DD HH:mm:ss`，非法→`—`）；file.ts `FILE_CATEGORY_LABELS/FILE_CATEGORY_OPTIONS/formatFileSize/getCategoryLabel`；confirm.ts `confirmAction`/`confirmDeleteFile`（ElMessageBox，确认 true 取消/关闭 false）。
- `main.ts`：createPinia + ElementPlus + setUnauthorizedHandler（当前用 `window.location.assign("/login?redirect=...")`，4.3 应改为 router.replace 并避免与守卫重复跳转）；App.vue 仍为占位页。
- 测试：`utils/date.spec.ts`、`utils/file.spec.ts`、`stores/config.spec.ts`、`api/http.spec.ts`（mock element-plus ElMessage 与 axios adapter，验证错误映射、401 处理、skip 选项、网络/超时提示）。
### 4.4 首次初始化页面

- `web/src/views/SetupView.vue`：Element Plus 表单与卡片布局；校验函数 validateUsername/validatePassword/validateConfirmPassword/validateDisplayName 与后端规则一致；`submitting` 防重复、回车提交；错误通过 alert 展示（`api/auth.setupInit` 已加 `skipErrorToast: true`）；409 或 code SETUP_ALREADY_DONE → setupStore.setInitialized(true) + 提示 + `router.replace("/login")`；成功 → userStore.setUser、setupStore.setInitialized(true)、`router.replace("/files")`。
- 注意：密码输入框 v-model 不加 trim；用户名与显示名称提交时 trim；显示名称空串转 null。
### 4.6 子管理员管理页面

- `AdminsView.vue` 完整实现：列表 + 加载/错误/空状态；创建/启用停用/重置密码/删除 4 类操作；`confirmAction` 统一确认弹窗；`formatDateTime` 展示创建时间；`getErrorMessage` 处理创建/重置 inline 错误；`api/admins.ts` 中 createAdmin/resetAdminPassword 设 skipErrorToast。
- 页面依赖后端 `/api/admins` 仅 SUPER_ADMIN 可访问；菜单隐藏由 MainLayout `v-if="userStore.isSuperAdmin"`，直接访问 `/admins` 由路由守卫 + RolesGuard 拦截。
## 5. 下一步任务（4.7）要点

- 确认前端工具函数单测覆盖（file/date/navigation/http/config/guard 已覆盖）、`npm run lint`、`npm run build` 通过；手工/浏览器验证初始化→登录→文件页→管理员管理→修改密码→退出→子管理员守卫流程。完成后阶段 4 结束，进入阶段 5 文件列表与上传。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 3.5 后端文件模块测试

- `files-stream-endpoints.spec.ts` 增加 2MB 文件：完整下载内容/sha256、`bytes=-1024` 尾段、中段 Range、HEAD Content-Length 校验均通过。
- 阶段 3 完成（后端接口总览）：`GET /api/files`、`GET /api/files/:id`、`GET /api/files/:id/content`、`GET /api/files/:id/download`、`DELETE /api/files/:id`；均为登录接口，文件操作对 SUPER_ADMIN/SUB_ADMIN 开放。
- 后端阶段 0-3 共 36 套件 174 用例全部通过；所有接口统一 `/api` 前缀，错误体 `{code,message,details?}`。
## 5. 下一步任务（4.1）要点

- 阶段 4 前端初始化：`web/` 使用 Vite + Vue 3 + TS strict + Element Plus + Pinia + Vue Router + Axios + ESLint/Prettier；Element Plus 中文 locale；全局样式 PC 布局；Vite 开发代理 `/api` → 后端地址（env 可覆盖）；引入 `pdfjs-dist`、`hash-wasm` 并规划 Worker；生产构建由 NestJS 托管 `web/dist`（SPA fallback，排除 `/api`，不得暴露 data/）或统一静态服务，与 README 启动方式一致。
- 根脚本需接入：`dev` 并行 server+web（如 concurrently），`build` 构建 server+web，`start` 生产启动，`lint`/`test` 覆盖双端（注意根固定 devDependencies 问题，安装前端依赖后确认 @nestjs 仍提升在根 node_modules，必要时调整根 devDeps 或 npm overrides）。
- 完成后验证 `npm run dev` 打开前端并代理访问 `/api/health`；`npm run build` 成功；更新根脚本/README/handoff，勾选 4.1。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 4.1 前端工程初始化

- 依赖版本：vue 3.5.47、vite 7.3.8、@vitejs/plugin-vue 6.1.1、typescript ~5.9.3、vue-tsc 3.4.1、element-plus 2.14.9、pinia 3.0.4、vue-router 4.6.5、axios 1.22、pdfjs-dist 6.5.438、hash-wasm 4.13.0、vitest 5.1.2、@vue/test-utils 2.6、jsdom 31.3；根 devDependency `concurrently@10.1.0`；server 新增 `@nestjs/serve-static@5.0.5`。**注意：根 package.json 仍固定 eslint@9/jest@29/typescript@5.9，且 @nestjs/* 仍全部提升在根 node_modules；后续安装前端依赖后要复查 `ls node_modules/@nestjs`。**
- `web/` 配置：`vite.config.ts`（host 127.0.0.1、port `VITE_WEB_PORT` 默认 5173、strictPort、proxy `/api` → `VITE_API_TARGET` 默认 `http://127.0.0.1:3000`、outDir dist）；`vitest.config.ts`（environment node，include src/**/*.spec.ts）；`tsconfig.json` strict + Bundler + noUnused* + types vite/client；`eslint.config.mjs`（js recommended + tseslint recommended + pluginVue flat/essential + prettier，禁用 multi-word-component-names，禁止 v-html）；`.prettierrc`/`.prettierignore`。
- `web/src/` 当前：`main.ts`（createApp + ElementPlus zhCn locale + element-plus CSS + assets/styles.css）；`App.vue` 为 4.1 占位页（fetch `/api/health` 展示状态，4.3/4.5 会替换为路由/布局）；`env.d.ts`；`assets/styles.css`。
- 根脚本：`dev` = `concurrently -k -n server,web -c cyan,green "npm run start:dev -w server" "npm run dev -w web"`；`build` = server build && web build（web build 内含 `vue-tsc --noEmit`）；`start` = server `start:prod`；`lint`/`format:check`/`typecheck`/`test` 顺序执行双端。
- 生产静态托管：`server/src/app.module.ts` 在模块加载时检查 `web/dist/index.html` 是否存在，存在则导入 `ServeStaticModule.forRoot({ rootPath: WEB_DIST_DIR, exclude: ["/api", "/api/*path"] })`（Express 5 下必须用 `*path` 而非 `(.*)`）；`data/` 不在静态目录内。
- 验证记录：root `npm run dev` 启动后 `http://127.0.0.1:5173/` 200、`/api/health` 200；生产 `node dist/main.js` 下 `/`、`/files/123/preview` 返回 index.html，`/api/health` 200，`/api/not-exists` 统一 JSON 404；build 有 Element Plus 全量引入导致的 chunk >500kB 警告（后续可优化按需/分包，不影响功能）。
### 4.2 请求层与全局状态

- `web/src/api/http.ts`：`http = axios.create({ baseURL: "/api", withCredentials: true, timeout: 30000 })`；导出 `get/post/put/patch/del` 返回 `response.data`；拦截器将 AxiosError 转 `ApiError(code,message,status,details)`：超时 `TIMEOUT`「请求超时，请稍后重试」、无响应 `NETWORK_ERROR`「网络异常，请检查网络连接后重试」、响应体取 `code/message/details`，缺省 `HTTP_ERROR`；非 cancel 错误默认 `ElMessage({type:"error", message, grouping:true})`；401 且未 `skipAuthRedirect` 调用 `setUnauthorizedHandler` 注册回调。自定义 AxiosRequestConfig 字段 `skipErrorToast`/`skipAuthRedirect` 已做模块增强。**登录/退出/me 接口均传 skipErrorToast+skipAuthRedirect；登录页自行展示错误。**
- `web/src/api/auth.ts`：fetchSetupStatus、setupInit、login(skip toast/redirect)、logout(skip)、fetchMe(skip)、changePassword；`api/admins.ts`：listAdmins/createAdmin/updateAdminStatus/resetAdminPassword/deleteAdmin；`api/config.ts`：fetchPublicConfig。
- `stores/user.ts`（setup store）：`user/loading/isLoggedIn/isSuperAdmin/setUser/reset/fetchMe/login/logout`；fetchMe 失败清空并抛出；logout 无论接口是否成功 finally 清空本地。
- `stores/config.ts`：`config/loading/load(force)/reset`；并发 load 共享同一 pending promise；成功后缓存；`main.ts` 启动时 `void useConfigStore(pinia).load().catch(()=>undefined)` 预加载。
- `utils/`：date.ts `formatDateTime`/`formatDate`（本地时区 `YYYY-MM-DD HH:mm:ss`，非法→`—`）；file.ts `FILE_CATEGORY_LABELS/FILE_CATEGORY_OPTIONS/formatFileSize/getCategoryLabel`；confirm.ts `confirmAction`/`confirmDeleteFile`（ElMessageBox，确认 true 取消/关闭 false）。
- `main.ts`：createPinia + ElementPlus + setUnauthorizedHandler（当前用 `window.location.assign("/login?redirect=...")`，4.3 应改为 router.replace 并避免与守卫重复跳转）；App.vue 仍为占位页。
- 测试：`utils/date.spec.ts`、`utils/file.spec.ts`、`stores/config.spec.ts`、`api/http.spec.ts`（mock element-plus ElMessage 与 axios adapter，验证错误映射、401 处理、skip 选项、网络/超时提示）。
### 4.4 首次初始化页面

- `web/src/views/SetupView.vue`：Element Plus 表单与卡片布局；校验函数 validateUsername/validatePassword/validateConfirmPassword/validateDisplayName 与后端规则一致；`submitting` 防重复、回车提交；错误通过 alert 展示（`api/auth.setupInit` 已加 `skipErrorToast: true`）；409 或 code SETUP_ALREADY_DONE → setupStore.setInitialized(true) + 提示 + `router.replace("/login")`；成功 → userStore.setUser、setupStore.setInitialized(true)、`router.replace("/files")`。
- 注意：密码输入框 v-model 不加 trim；用户名与显示名称提交时 trim；显示名称空串转 null。
## 5. 下一步任务（4.5）要点

- 登录页 `LoginView.vue`：用户名/密码表单（前端非空校验）、回车提交、loading；调用 `userStore.login`；失败展示统一错误「用户名或密码错误」（后端 INVALID_CREDENTIALS 的 message；用 inline alert 展示并保持提示统一）；成功后按 `route.query.redirect` 校验为站内路径（以 `/` 开头且不以 `//` 开头，非 `/login` `/setup`）回跳，否则跳 `/files`；若已登录守卫会拦截。
- 主布局 `MainLayout.vue`：顶部 Header 系统名称 arkiv、菜单（文件管理 `/files`、管理员管理 `/admins` 仅超管可见）、当前用户名/角色展示、用户下拉（修改密码、退出登录）。子页面通过 `<router-view/>` 展示；布局适配 PC。
- 修改密码弹窗（可在 MainLayout 或独立组件 `ChangePasswordDialog.vue`）：原密码、新密码、确认密码；前端校验规则与后端一致；调用 `changePassword`；成功提示「密码修改成功」并关闭（当前会话保留，其他端失效）；原密码错误等后端 400 显示中文错误（拦截器全局提示或弹窗内提示）；成功后不退出登录。
- 退出登录：调用 `userStore.logout()`（内部调 POST /auth/logout 并清理本地），清空本地后 `router.replace("/login")`；失败也清理本地。
- 菜单高亮当前路由；超管/子管理员角色显示中文标签（超级管理员/子管理员）；刷新页面登录态由守卫 fetchMe 恢复（Cookie）。
- 完成后更新文档；4.7 手工验证守卫与账号流程。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 3.5 后端文件模块测试

- `files-stream-endpoints.spec.ts` 增加 2MB 文件：完整下载内容/sha256、`bytes=-1024` 尾段、中段 Range、HEAD Content-Length 校验均通过。
- 阶段 3 完成（后端接口总览）：`GET /api/files`、`GET /api/files/:id`、`GET /api/files/:id/content`、`GET /api/files/:id/download`、`DELETE /api/files/:id`；均为登录接口，文件操作对 SUPER_ADMIN/SUB_ADMIN 开放。
- 后端阶段 0-3 共 36 套件 174 用例全部通过；所有接口统一 `/api` 前缀，错误体 `{code,message,details?}`。
## 5. 下一步任务（4.1）要点

- 阶段 4 前端初始化：`web/` 使用 Vite + Vue 3 + TS strict + Element Plus + Pinia + Vue Router + Axios + ESLint/Prettier；Element Plus 中文 locale；全局样式 PC 布局；Vite 开发代理 `/api` → 后端地址（env 可覆盖）；引入 `pdfjs-dist`、`hash-wasm` 并规划 Worker；生产构建由 NestJS 托管 `web/dist`（SPA fallback，排除 `/api`，不得暴露 data/）或统一静态服务，与 README 启动方式一致。
- 根脚本需接入：`dev` 并行 server+web（如 concurrently），`build` 构建 server+web，`start` 生产启动，`lint`/`test` 覆盖双端（注意根固定 devDependencies 问题，安装前端依赖后确认 @nestjs 仍提升在根 node_modules，必要时调整根 devDeps 或 npm overrides）。
- 完成后验证 `npm run dev` 打开前端并代理访问 `/api/health`；`npm run build` 成功；更新根脚本/README/handoff，勾选 4.1。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 4.1 前端工程初始化

- 依赖版本：vue 3.5.47、vite 7.3.8、@vitejs/plugin-vue 6.1.1、typescript ~5.9.3、vue-tsc 3.4.1、element-plus 2.14.9、pinia 3.0.4、vue-router 4.6.5、axios 1.22、pdfjs-dist 6.5.438、hash-wasm 4.13.0、vitest 5.1.2、@vue/test-utils 2.6、jsdom 31.3；根 devDependency `concurrently@10.1.0`；server 新增 `@nestjs/serve-static@5.0.5`。**注意：根 package.json 仍固定 eslint@9/jest@29/typescript@5.9，且 @nestjs/* 仍全部提升在根 node_modules；后续安装前端依赖后要复查 `ls node_modules/@nestjs`。**
- `web/` 配置：`vite.config.ts`（host 127.0.0.1、port `VITE_WEB_PORT` 默认 5173、strictPort、proxy `/api` → `VITE_API_TARGET` 默认 `http://127.0.0.1:3000`、outDir dist）；`vitest.config.ts`（environment node，include src/**/*.spec.ts）；`tsconfig.json` strict + Bundler + noUnused* + types vite/client；`eslint.config.mjs`（js recommended + tseslint recommended + pluginVue flat/essential + prettier，禁用 multi-word-component-names，禁止 v-html）；`.prettierrc`/`.prettierignore`。
- `web/src/` 当前：`main.ts`（createApp + ElementPlus zhCn locale + element-plus CSS + assets/styles.css）；`App.vue` 为 4.1 占位页（fetch `/api/health` 展示状态，4.3/4.5 会替换为路由/布局）；`env.d.ts`；`assets/styles.css`。
- 根脚本：`dev` = `concurrently -k -n server,web -c cyan,green "npm run start:dev -w server" "npm run dev -w web"`；`build` = server build && web build（web build 内含 `vue-tsc --noEmit`）；`start` = server `start:prod`；`lint`/`format:check`/`typecheck`/`test` 顺序执行双端。
- 生产静态托管：`server/src/app.module.ts` 在模块加载时检查 `web/dist/index.html` 是否存在，存在则导入 `ServeStaticModule.forRoot({ rootPath: WEB_DIST_DIR, exclude: ["/api", "/api/*path"] })`（Express 5 下必须用 `*path` 而非 `(.*)`）；`data/` 不在静态目录内。
- 验证记录：root `npm run dev` 启动后 `http://127.0.0.1:5173/` 200、`/api/health` 200；生产 `node dist/main.js` 下 `/`、`/files/123/preview` 返回 index.html，`/api/health` 200，`/api/not-exists` 统一 JSON 404；build 有 Element Plus 全量引入导致的 chunk >500kB 警告（后续可优化按需/分包，不影响功能）。
### 4.2 请求层与全局状态

- `web/src/api/http.ts`：`http = axios.create({ baseURL: "/api", withCredentials: true, timeout: 30000 })`；导出 `get/post/put/patch/del` 返回 `response.data`；拦截器将 AxiosError 转 `ApiError(code,message,status,details)`：超时 `TIMEOUT`「请求超时，请稍后重试」、无响应 `NETWORK_ERROR`「网络异常，请检查网络连接后重试」、响应体取 `code/message/details`，缺省 `HTTP_ERROR`；非 cancel 错误默认 `ElMessage({type:"error", message, grouping:true})`；401 且未 `skipAuthRedirect` 调用 `setUnauthorizedHandler` 注册回调。自定义 AxiosRequestConfig 字段 `skipErrorToast`/`skipAuthRedirect` 已做模块增强。**登录/退出/me 接口均传 skipErrorToast+skipAuthRedirect；登录页自行展示错误。**
- `web/src/api/auth.ts`：fetchSetupStatus、setupInit、login(skip toast/redirect)、logout(skip)、fetchMe(skip)、changePassword；`api/admins.ts`：listAdmins/createAdmin/updateAdminStatus/resetAdminPassword/deleteAdmin；`api/config.ts`：fetchPublicConfig。
- `stores/user.ts`（setup store）：`user/loading/isLoggedIn/isSuperAdmin/setUser/reset/fetchMe/login/logout`；fetchMe 失败清空并抛出；logout 无论接口是否成功 finally 清空本地。
- `stores/config.ts`：`config/loading/load(force)/reset`；并发 load 共享同一 pending promise；成功后缓存；`main.ts` 启动时 `void useConfigStore(pinia).load().catch(()=>undefined)` 预加载。
- `utils/`：date.ts `formatDateTime`/`formatDate`（本地时区 `YYYY-MM-DD HH:mm:ss`，非法→`—`）；file.ts `FILE_CATEGORY_LABELS/FILE_CATEGORY_OPTIONS/formatFileSize/getCategoryLabel`；confirm.ts `confirmAction`/`confirmDeleteFile`（ElMessageBox，确认 true 取消/关闭 false）。
- `main.ts`：createPinia + ElementPlus + setUnauthorizedHandler（当前用 `window.location.assign("/login?redirect=...")`，4.3 应改为 router.replace 并避免与守卫重复跳转）；App.vue 仍为占位页。
- 测试：`utils/date.spec.ts`、`utils/file.spec.ts`、`stores/config.spec.ts`、`api/http.spec.ts`（mock element-plus ElMessage 与 axios adapter，验证错误映射、401 处理、skip 选项、网络/超时提示）。
## 5. 下一步任务（4.3）要点

- 路由规划（`web/src/router/index.ts`）：`/setup`、`/login`、`/files`（首页 `/` 重定向 `/files`）、`/files/:id/preview`、`/admins`、404（`/:pathMatch(.*)*`）。视图文件可先占位（4.4/4.5/4.6 替换内容），但需路由组件存在并能构建。
- 全局前置守卫逻辑：
  - 拉取/缓存 `setup/status`（避免每次重复请求；初始化成功后清缓存/更新状态）：未初始化 → 非 `/setup` 全部重定向 `/setup`；
  - 已初始化访问 `/setup` → 重定向 `/login`（已登录则 `/files`）；
  - 业务路由校验登录态：首次调用 `userStore.fetchMe()`（并发/失败处理：401 视为未登录，其他错误给提示/可重试，避免死循环）；未登录 → `/login?redirect=<fullPath>`；
  - `/admins` 仅 SUPER_ADMIN：子管理员访问显示无权限或跳转 `/files`（建议跳转并 ElMessage 警告「没有权限访问该页面」）；
  - 已登录访问 `/login` → 重定向 `/files`（或 redirect 参数？已登录访问 login 直接 /files）；已登录访问 `/setup` 同上。
- 登录页/404 页面可先创建简单占位，4.4-4.6 再补全表单与交互；`main.ts` 接入 router，`App.vue` 改为 `<router-view />`；401 处理器改为使用 router 导航并避免循环。
- 注意守卫需要 Pinia 实例；在 router 模块中使用 `useUserStore()` 需在 main 中先 app.use(pinia) 或把 pinia 实例传入（推荐创建 `web/src/stores/index.ts` 导出 pinia 或在 main 注册守卫/在 router.beforeEach 内调用 store，此时 activePinia 已设置）。测试用 Vitest 可测守卫逻辑（可抽纯函数）或 4.7 手工验证。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 3.5 后端文件模块测试

- `files-stream-endpoints.spec.ts` 增加 2MB 文件：完整下载内容/sha256、`bytes=-1024` 尾段、中段 Range、HEAD Content-Length 校验均通过。
- 阶段 3 完成（后端接口总览）：`GET /api/files`、`GET /api/files/:id`、`GET /api/files/:id/content`、`GET /api/files/:id/download`、`DELETE /api/files/:id`；均为登录接口，文件操作对 SUPER_ADMIN/SUB_ADMIN 开放。
- 后端阶段 0-3 共 36 套件 174 用例全部通过；所有接口统一 `/api` 前缀，错误体 `{code,message,details?}`。
## 5. 下一步任务（4.1）要点

- 阶段 4 前端初始化：`web/` 使用 Vite + Vue 3 + TS strict + Element Plus + Pinia + Vue Router + Axios + ESLint/Prettier；Element Plus 中文 locale；全局样式 PC 布局；Vite 开发代理 `/api` → 后端地址（env 可覆盖）；引入 `pdfjs-dist`、`hash-wasm` 并规划 Worker；生产构建由 NestJS 托管 `web/dist`（SPA fallback，排除 `/api`，不得暴露 data/）或统一静态服务，与 README 启动方式一致。
- 根脚本需接入：`dev` 并行 server+web（如 concurrently），`build` 构建 server+web，`start` 生产启动，`lint`/`test` 覆盖双端（注意根固定 devDependencies 问题，安装前端依赖后确认 @nestjs 仍提升在根 node_modules，必要时调整根 devDeps 或 npm overrides）。
- 完成后验证 `npm run dev` 打开前端并代理访问 `/api/health`；`npm run build` 成功；更新根脚本/README/handoff，勾选 4.1。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 4.1 前端工程初始化

- 依赖版本：vue 3.5.47、vite 7.3.8、@vitejs/plugin-vue 6.1.1、typescript ~5.9.3、vue-tsc 3.4.1、element-plus 2.14.9、pinia 3.0.4、vue-router 4.6.5、axios 1.22、pdfjs-dist 6.5.438、hash-wasm 4.13.0、vitest 5.1.2、@vue/test-utils 2.6、jsdom 31.3；根 devDependency `concurrently@10.1.0`；server 新增 `@nestjs/serve-static@5.0.5`。**注意：根 package.json 仍固定 eslint@9/jest@29/typescript@5.9，且 @nestjs/* 仍全部提升在根 node_modules；后续安装前端依赖后要复查 `ls node_modules/@nestjs`。**
- `web/` 配置：`vite.config.ts`（host 127.0.0.1、port `VITE_WEB_PORT` 默认 5173、strictPort、proxy `/api` → `VITE_API_TARGET` 默认 `http://127.0.0.1:3000`、outDir dist）；`vitest.config.ts`（environment node，include src/**/*.spec.ts）；`tsconfig.json` strict + Bundler + noUnused* + types vite/client；`eslint.config.mjs`（js recommended + tseslint recommended + pluginVue flat/essential + prettier，禁用 multi-word-component-names，禁止 v-html）；`.prettierrc`/`.prettierignore`。
- `web/src/` 当前：`main.ts`（createApp + ElementPlus zhCn locale + element-plus CSS + assets/styles.css）；`App.vue` 为 4.1 占位页（fetch `/api/health` 展示状态，4.3/4.5 会替换为路由/布局）；`env.d.ts`；`assets/styles.css`。
- 根脚本：`dev` = `concurrently -k -n server,web -c cyan,green "npm run start:dev -w server" "npm run dev -w web"`；`build` = server build && web build（web build 内含 `vue-tsc --noEmit`）；`start` = server `start:prod`；`lint`/`format:check`/`typecheck`/`test` 顺序执行双端。
- 生产静态托管：`server/src/app.module.ts` 在模块加载时检查 `web/dist/index.html` 是否存在，存在则导入 `ServeStaticModule.forRoot({ rootPath: WEB_DIST_DIR, exclude: ["/api", "/api/*path"] })`（Express 5 下必须用 `*path` 而非 `(.*)`）；`data/` 不在静态目录内。
- 验证记录：root `npm run dev` 启动后 `http://127.0.0.1:5173/` 200、`/api/health` 200；生产 `node dist/main.js` 下 `/`、`/files/123/preview` 返回 index.html，`/api/health` 200，`/api/not-exists` 统一 JSON 404；build 有 Element Plus 全量引入导致的 chunk >500kB 警告（后续可优化按需/分包，不影响功能）。
### 4.3 路由与路由守卫

- `web/src/router/guards.ts` 导出 `routes` 与 `installRouteGuards(router)`；`web/src/router/index.ts` 创建默认浏览器 router（测试导入 guards.ts 避免 node 下 createWebHistory 报错）。
- 路由表：`/setup`（SetupView）、`/login`（LoginView）、`/`（MainLayout，redirect `/files`，子路由 `files`、`files/:id/preview`、`admins` meta.requiresSuperAdmin）、`/:pathMatch(.*)*` NotFoundView；视图均为占位组件（4.4–4.6 替换）。
- 守卫：setupStore.ensure() 缓存；失败 ElMessage.error 并 return false；未初始化仅 `/setup` 放行；已初始化 `/setup` 已登录→`/files` 否则 `/login`；`/login` 已登录→`/files`；404 直接放行；其余业务路由若 `!userStore.checked` 调 `fetchMe()`（失败静默），未登录返回 `{ path:"/login", query:{ redirect: to.fullPath } }`；`/admins` 非超管 ElMessage.warning 并转 `/files`。
- `stores/user.ts` 新增 `checked` 状态：fetchMe 成功/401 时置 true，网络错误保留 false 可重试；login 成功置 true；reset 置 true 防止跳转后重复请求。
- `main.ts`：app.use(pinia) → app.use(router) → ElementPlus；401 处理器改为 `router.replace({ path:"/login", query:{ redirect } })`（排除 login/setup）。
- 测试：`router/guard.spec.ts` 使用 createMemoryHistory + 模拟 api/auth 与 ElMessage，覆盖 6 种守卫场景；`vitest.config.ts` 加入 `@vitejs/plugin-vue` 支持导入 .vue 视图。
### 4.5 登录、退出与修改本人密码

- `LoginView.vue`：表单用户名（trim）密码（不 trim）非空校验（async-validator 自定义 validator 回调）、回车提交、loading；`userStore.login` 失败时 401/INVALID_CREDENTIALS 统一显示「用户名或密码错误」，其他显示 getErrorMessage；成功 ElMessage.success 并 `router.replace(resolveSafeRedirect(route.query.redirect))`。
- `utils/navigation.ts` `resolveSafeRedirect`：仅允许以 `/` 开头且不以 `//` 开头、且非 `/login` `/setup`（含查询串变体）的路径，否则 `/files`。
- `MainLayout.vue`：顶部 Header；el-menu 横向（activeMenu 根据路径 `/admins` 或 `/files`）+ router；仅 `userStore.isSuperAdmin` 显示管理员管理；右侧角色标签（超级管理员/子管理员）、displayName||username、el-dropdown（修改密码/退出登录）；`handleLogout` 调 userStore.logout() → 成功提示 → replace `/login`；挂载 `ChangePasswordDialog`。
- `ChangePasswordDialog.vue`：el-dialog 宽 440；原密码必填、新密码 6-128 Unicode 且非全空白、确认一致；提交 loading；`changePassword` 成功提示「密码修改成功...」并关闭重置；400 时 inline 错误（原密码不正确等）；关闭/成功后重置；`api/auth.changePassword` 设 `skipErrorToast: true` 由弹窗自行提示。
- 注意：`api/auth.login/logout/fetchMe/setupInit/changePassword` 均已设 `skipErrorToast: true`；其他接口错误由全局拦截器 ElMessage 提示。
## 5. 下一步任务（4.6）要点

- `AdminsView.vue`：表格（用户名、显示名称、状态标签、格式化创建时间、操作列），加载态 v-loading、空状态 el-empty、加载失败重试提示；创建弹窗（用户名/初始密码/显示名称，校验同后端，409 重名 inline 错误），启用/停用确认弹窗，重置密码弹窗（新密码+确认），删除二次确认明确提示文件保留/不可恢复；操作后刷新列表。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 3.5 后端文件模块测试

- `files-stream-endpoints.spec.ts` 增加 2MB 文件：完整下载内容/sha256、`bytes=-1024` 尾段、中段 Range、HEAD Content-Length 校验均通过。
- 阶段 3 完成（后端接口总览）：`GET /api/files`、`GET /api/files/:id`、`GET /api/files/:id/content`、`GET /api/files/:id/download`、`DELETE /api/files/:id`；均为登录接口，文件操作对 SUPER_ADMIN/SUB_ADMIN 开放。
- 后端阶段 0-3 共 36 套件 174 用例全部通过；所有接口统一 `/api` 前缀，错误体 `{code,message,details?}`。
## 5. 下一步任务（4.1）要点

- 阶段 4 前端初始化：`web/` 使用 Vite + Vue 3 + TS strict + Element Plus + Pinia + Vue Router + Axios + ESLint/Prettier；Element Plus 中文 locale；全局样式 PC 布局；Vite 开发代理 `/api` → 后端地址（env 可覆盖）；引入 `pdfjs-dist`、`hash-wasm` 并规划 Worker；生产构建由 NestJS 托管 `web/dist`（SPA fallback，排除 `/api`，不得暴露 data/）或统一静态服务，与 README 启动方式一致。
- 根脚本需接入：`dev` 并行 server+web（如 concurrently），`build` 构建 server+web，`start` 生产启动，`lint`/`test` 覆盖双端（注意根固定 devDependencies 问题，安装前端依赖后确认 @nestjs 仍提升在根 node_modules，必要时调整根 devDeps 或 npm overrides）。
- 完成后验证 `npm run dev` 打开前端并代理访问 `/api/health`；`npm run build` 成功；更新根脚本/README/handoff，勾选 4.1。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 4.1 前端工程初始化

- 依赖版本：vue 3.5.47、vite 7.3.8、@vitejs/plugin-vue 6.1.1、typescript ~5.9.3、vue-tsc 3.4.1、element-plus 2.14.9、pinia 3.0.4、vue-router 4.6.5、axios 1.22、pdfjs-dist 6.5.438、hash-wasm 4.13.0、vitest 5.1.2、@vue/test-utils 2.6、jsdom 31.3；根 devDependency `concurrently@10.1.0`；server 新增 `@nestjs/serve-static@5.0.5`。**注意：根 package.json 仍固定 eslint@9/jest@29/typescript@5.9，且 @nestjs/* 仍全部提升在根 node_modules；后续安装前端依赖后要复查 `ls node_modules/@nestjs`。**
- `web/` 配置：`vite.config.ts`（host 127.0.0.1、port `VITE_WEB_PORT` 默认 5173、strictPort、proxy `/api` → `VITE_API_TARGET` 默认 `http://127.0.0.1:3000`、outDir dist）；`vitest.config.ts`（environment node，include src/**/*.spec.ts）；`tsconfig.json` strict + Bundler + noUnused* + types vite/client；`eslint.config.mjs`（js recommended + tseslint recommended + pluginVue flat/essential + prettier，禁用 multi-word-component-names，禁止 v-html）；`.prettierrc`/`.prettierignore`。
- `web/src/` 当前：`main.ts`（createApp + ElementPlus zhCn locale + element-plus CSS + assets/styles.css）；`App.vue` 为 4.1 占位页（fetch `/api/health` 展示状态，4.3/4.5 会替换为路由/布局）；`env.d.ts`；`assets/styles.css`。
- 根脚本：`dev` = `concurrently -k -n server,web -c cyan,green "npm run start:dev -w server" "npm run dev -w web"`；`build` = server build && web build（web build 内含 `vue-tsc --noEmit`）；`start` = server `start:prod`；`lint`/`format:check`/`typecheck`/`test` 顺序执行双端。
- 生产静态托管：`server/src/app.module.ts` 在模块加载时检查 `web/dist/index.html` 是否存在，存在则导入 `ServeStaticModule.forRoot({ rootPath: WEB_DIST_DIR, exclude: ["/api", "/api/*path"] })`（Express 5 下必须用 `*path` 而非 `(.*)`）；`data/` 不在静态目录内。
- 验证记录：root `npm run dev` 启动后 `http://127.0.0.1:5173/` 200、`/api/health` 200；生产 `node dist/main.js` 下 `/`、`/files/123/preview` 返回 index.html，`/api/health` 200，`/api/not-exists` 统一 JSON 404；build 有 Element Plus 全量引入导致的 chunk >500kB 警告（后续可优化按需/分包，不影响功能）。
### 4.2 请求层与全局状态

- `web/src/api/http.ts`：`http = axios.create({ baseURL: "/api", withCredentials: true, timeout: 30000 })`；导出 `get/post/put/patch/del` 返回 `response.data`；拦截器将 AxiosError 转 `ApiError(code,message,status,details)`：超时 `TIMEOUT`「请求超时，请稍后重试」、无响应 `NETWORK_ERROR`「网络异常，请检查网络连接后重试」、响应体取 `code/message/details`，缺省 `HTTP_ERROR`；非 cancel 错误默认 `ElMessage({type:"error", message, grouping:true})`；401 且未 `skipAuthRedirect` 调用 `setUnauthorizedHandler` 注册回调。自定义 AxiosRequestConfig 字段 `skipErrorToast`/`skipAuthRedirect` 已做模块增强。**登录/退出/me 接口均传 skipErrorToast+skipAuthRedirect；登录页自行展示错误。**
- `web/src/api/auth.ts`：fetchSetupStatus、setupInit、login(skip toast/redirect)、logout(skip)、fetchMe(skip)、changePassword；`api/admins.ts`：listAdmins/createAdmin/updateAdminStatus/resetAdminPassword/deleteAdmin；`api/config.ts`：fetchPublicConfig。
- `stores/user.ts`（setup store）：`user/loading/isLoggedIn/isSuperAdmin/setUser/reset/fetchMe/login/logout`；fetchMe 失败清空并抛出；logout 无论接口是否成功 finally 清空本地。
- `stores/config.ts`：`config/loading/load(force)/reset`；并发 load 共享同一 pending promise；成功后缓存；`main.ts` 启动时 `void useConfigStore(pinia).load().catch(()=>undefined)` 预加载。
- `utils/`：date.ts `formatDateTime`/`formatDate`（本地时区 `YYYY-MM-DD HH:mm:ss`，非法→`—`）；file.ts `FILE_CATEGORY_LABELS/FILE_CATEGORY_OPTIONS/formatFileSize/getCategoryLabel`；confirm.ts `confirmAction`/`confirmDeleteFile`（ElMessageBox，确认 true 取消/关闭 false）。
- `main.ts`：createPinia + ElementPlus + setUnauthorizedHandler（当前用 `window.location.assign("/login?redirect=...")`，4.3 应改为 router.replace 并避免与守卫重复跳转）；App.vue 仍为占位页。
- 测试：`utils/date.spec.ts`、`utils/file.spec.ts`、`stores/config.spec.ts`、`api/http.spec.ts`（mock element-plus ElMessage 与 axios adapter，验证错误映射、401 处理、skip 选项、网络/超时提示）。
### 4.4 首次初始化页面

- `web/src/views/SetupView.vue`：Element Plus 表单与卡片布局；校验函数 validateUsername/validatePassword/validateConfirmPassword/validateDisplayName 与后端规则一致；`submitting` 防重复、回车提交；错误通过 alert 展示（`api/auth.setupInit` 已加 `skipErrorToast: true`）；409 或 code SETUP_ALREADY_DONE → setupStore.setInitialized(true) + 提示 + `router.replace("/login")`；成功 → userStore.setUser、setupStore.setInitialized(true)、`router.replace("/files")`。
- 注意：密码输入框 v-model 不加 trim；用户名与显示名称提交时 trim；显示名称空串转 null。
## 5. 下一步任务（4.5）要点

- 登录页 `LoginView.vue`：用户名/密码表单（前端非空校验）、回车提交、loading；调用 `userStore.login`；失败展示统一错误「用户名或密码错误」（后端 INVALID_CREDENTIALS 的 message；用 inline alert 展示并保持提示统一）；成功后按 `route.query.redirect` 校验为站内路径（以 `/` 开头且不以 `//` 开头，非 `/login` `/setup`）回跳，否则跳 `/files`；若已登录守卫会拦截。
- 主布局 `MainLayout.vue`：顶部 Header 系统名称 arkiv、菜单（文件管理 `/files`、管理员管理 `/admins` 仅超管可见）、当前用户名/角色展示、用户下拉（修改密码、退出登录）。子页面通过 `<router-view/>` 展示；布局适配 PC。
- 修改密码弹窗（可在 MainLayout 或独立组件 `ChangePasswordDialog.vue`）：原密码、新密码、确认密码；前端校验规则与后端一致；调用 `changePassword`；成功提示「密码修改成功」并关闭（当前会话保留，其他端失效）；原密码错误等后端 400 显示中文错误（拦截器全局提示或弹窗内提示）；成功后不退出登录。
- 退出登录：调用 `userStore.logout()`（内部调 POST /auth/logout 并清理本地），清空本地后 `router.replace("/login")`；失败也清理本地。
- 菜单高亮当前路由；超管/子管理员角色显示中文标签（超级管理员/子管理员）；刷新页面登录态由守卫 fetchMe 恢复（Cookie）。
- 完成后更新文档；4.7 手工验证守卫与账号流程。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 3.5 后端文件模块测试

- `files-stream-endpoints.spec.ts` 增加 2MB 文件：完整下载内容/sha256、`bytes=-1024` 尾段、中段 Range、HEAD Content-Length 校验均通过。
- 阶段 3 完成（后端接口总览）：`GET /api/files`、`GET /api/files/:id`、`GET /api/files/:id/content`、`GET /api/files/:id/download`、`DELETE /api/files/:id`；均为登录接口，文件操作对 SUPER_ADMIN/SUB_ADMIN 开放。
- 后端阶段 0-3 共 36 套件 174 用例全部通过；所有接口统一 `/api` 前缀，错误体 `{code,message,details?}`。
## 5. 下一步任务（4.1）要点

- 阶段 4 前端初始化：`web/` 使用 Vite + Vue 3 + TS strict + Element Plus + Pinia + Vue Router + Axios + ESLint/Prettier；Element Plus 中文 locale；全局样式 PC 布局；Vite 开发代理 `/api` → 后端地址（env 可覆盖）；引入 `pdfjs-dist`、`hash-wasm` 并规划 Worker；生产构建由 NestJS 托管 `web/dist`（SPA fallback，排除 `/api`，不得暴露 data/）或统一静态服务，与 README 启动方式一致。
- 根脚本需接入：`dev` 并行 server+web（如 concurrently），`build` 构建 server+web，`start` 生产启动，`lint`/`test` 覆盖双端（注意根固定 devDependencies 问题，安装前端依赖后确认 @nestjs 仍提升在根 node_modules，必要时调整根 devDeps 或 npm overrides）。
- 完成后验证 `npm run dev` 打开前端并代理访问 `/api/health`；`npm run build` 成功；更新根脚本/README/handoff，勾选 4.1。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 4.1 前端工程初始化

- 依赖版本：vue 3.5.47、vite 7.3.8、@vitejs/plugin-vue 6.1.1、typescript ~5.9.3、vue-tsc 3.4.1、element-plus 2.14.9、pinia 3.0.4、vue-router 4.6.5、axios 1.22、pdfjs-dist 6.5.438、hash-wasm 4.13.0、vitest 5.1.2、@vue/test-utils 2.6、jsdom 31.3；根 devDependency `concurrently@10.1.0`；server 新增 `@nestjs/serve-static@5.0.5`。**注意：根 package.json 仍固定 eslint@9/jest@29/typescript@5.9，且 @nestjs/* 仍全部提升在根 node_modules；后续安装前端依赖后要复查 `ls node_modules/@nestjs`。**
- `web/` 配置：`vite.config.ts`（host 127.0.0.1、port `VITE_WEB_PORT` 默认 5173、strictPort、proxy `/api` → `VITE_API_TARGET` 默认 `http://127.0.0.1:3000`、outDir dist）；`vitest.config.ts`（environment node，include src/**/*.spec.ts）；`tsconfig.json` strict + Bundler + noUnused* + types vite/client；`eslint.config.mjs`（js recommended + tseslint recommended + pluginVue flat/essential + prettier，禁用 multi-word-component-names，禁止 v-html）；`.prettierrc`/`.prettierignore`。
- `web/src/` 当前：`main.ts`（createApp + ElementPlus zhCn locale + element-plus CSS + assets/styles.css）；`App.vue` 为 4.1 占位页（fetch `/api/health` 展示状态，4.3/4.5 会替换为路由/布局）；`env.d.ts`；`assets/styles.css`。
- 根脚本：`dev` = `concurrently -k -n server,web -c cyan,green "npm run start:dev -w server" "npm run dev -w web"`；`build` = server build && web build（web build 内含 `vue-tsc --noEmit`）；`start` = server `start:prod`；`lint`/`format:check`/`typecheck`/`test` 顺序执行双端。
- 生产静态托管：`server/src/app.module.ts` 在模块加载时检查 `web/dist/index.html` 是否存在，存在则导入 `ServeStaticModule.forRoot({ rootPath: WEB_DIST_DIR, exclude: ["/api", "/api/*path"] })`（Express 5 下必须用 `*path` 而非 `(.*)`）；`data/` 不在静态目录内。
- 验证记录：root `npm run dev` 启动后 `http://127.0.0.1:5173/` 200、`/api/health` 200；生产 `node dist/main.js` 下 `/`、`/files/123/preview` 返回 index.html，`/api/health` 200，`/api/not-exists` 统一 JSON 404；build 有 Element Plus 全量引入导致的 chunk >500kB 警告（后续可优化按需/分包，不影响功能）。
### 4.2 请求层与全局状态

- `web/src/api/http.ts`：`http = axios.create({ baseURL: "/api", withCredentials: true, timeout: 30000 })`；导出 `get/post/put/patch/del` 返回 `response.data`；拦截器将 AxiosError 转 `ApiError(code,message,status,details)`：超时 `TIMEOUT`「请求超时，请稍后重试」、无响应 `NETWORK_ERROR`「网络异常，请检查网络连接后重试」、响应体取 `code/message/details`，缺省 `HTTP_ERROR`；非 cancel 错误默认 `ElMessage({type:"error", message, grouping:true})`；401 且未 `skipAuthRedirect` 调用 `setUnauthorizedHandler` 注册回调。自定义 AxiosRequestConfig 字段 `skipErrorToast`/`skipAuthRedirect` 已做模块增强。**登录/退出/me 接口均传 skipErrorToast+skipAuthRedirect；登录页自行展示错误。**
- `web/src/api/auth.ts`：fetchSetupStatus、setupInit、login(skip toast/redirect)、logout(skip)、fetchMe(skip)、changePassword；`api/admins.ts`：listAdmins/createAdmin/updateAdminStatus/resetAdminPassword/deleteAdmin；`api/config.ts`：fetchPublicConfig。
- `stores/user.ts`（setup store）：`user/loading/isLoggedIn/isSuperAdmin/setUser/reset/fetchMe/login/logout`；fetchMe 失败清空并抛出；logout 无论接口是否成功 finally 清空本地。
- `stores/config.ts`：`config/loading/load(force)/reset`；并发 load 共享同一 pending promise；成功后缓存；`main.ts` 启动时 `void useConfigStore(pinia).load().catch(()=>undefined)` 预加载。
- `utils/`：date.ts `formatDateTime`/`formatDate`（本地时区 `YYYY-MM-DD HH:mm:ss`，非法→`—`）；file.ts `FILE_CATEGORY_LABELS/FILE_CATEGORY_OPTIONS/formatFileSize/getCategoryLabel`；confirm.ts `confirmAction`/`confirmDeleteFile`（ElMessageBox，确认 true 取消/关闭 false）。
- `main.ts`：createPinia + ElementPlus + setUnauthorizedHandler（当前用 `window.location.assign("/login?redirect=...")`，4.3 应改为 router.replace 并避免与守卫重复跳转）；App.vue 仍为占位页。
- 测试：`utils/date.spec.ts`、`utils/file.spec.ts`、`stores/config.spec.ts`、`api/http.spec.ts`（mock element-plus ElMessage 与 axios adapter，验证错误映射、401 处理、skip 选项、网络/超时提示）。
## 5. 下一步任务（4.3）要点

- 路由规划（`web/src/router/index.ts`）：`/setup`、`/login`、`/files`（首页 `/` 重定向 `/files`）、`/files/:id/preview`、`/admins`、404（`/:pathMatch(.*)*`）。视图文件可先占位（4.4/4.5/4.6 替换内容），但需路由组件存在并能构建。
- 全局前置守卫逻辑：
  - 拉取/缓存 `setup/status`（避免每次重复请求；初始化成功后清缓存/更新状态）：未初始化 → 非 `/setup` 全部重定向 `/setup`；
  - 已初始化访问 `/setup` → 重定向 `/login`（已登录则 `/files`）；
  - 业务路由校验登录态：首次调用 `userStore.fetchMe()`（并发/失败处理：401 视为未登录，其他错误给提示/可重试，避免死循环）；未登录 → `/login?redirect=<fullPath>`；
  - `/admins` 仅 SUPER_ADMIN：子管理员访问显示无权限或跳转 `/files`（建议跳转并 ElMessage 警告「没有权限访问该页面」）；
  - 已登录访问 `/login` → 重定向 `/files`（或 redirect 参数？已登录访问 login 直接 /files）；已登录访问 `/setup` 同上。
- 登录页/404 页面可先创建简单占位，4.4-4.6 再补全表单与交互；`main.ts` 接入 router，`App.vue` 改为 `<router-view />`；401 处理器改为使用 router 导航并避免循环。
- 注意守卫需要 Pinia 实例；在 router 模块中使用 `useUserStore()` 需在 main 中先 app.use(pinia) 或把 pinia 实例传入（推荐创建 `web/src/stores/index.ts` 导出 pinia 或在 main 注册守卫/在 router.beforeEach 内调用 store，此时 activePinia 已设置）。测试用 Vitest 可测守卫逻辑（可抽纯函数）或 4.7 手工验证。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 3.5 后端文件模块测试

- `files-stream-endpoints.spec.ts` 增加 2MB 文件：完整下载内容/sha256、`bytes=-1024` 尾段、中段 Range、HEAD Content-Length 校验均通过。
- 阶段 3 完成（后端接口总览）：`GET /api/files`、`GET /api/files/:id`、`GET /api/files/:id/content`、`GET /api/files/:id/download`、`DELETE /api/files/:id`；均为登录接口，文件操作对 SUPER_ADMIN/SUB_ADMIN 开放。
- 后端阶段 0-3 共 36 套件 174 用例全部通过；所有接口统一 `/api` 前缀，错误体 `{code,message,details?}`。
## 5. 下一步任务（4.1）要点

- 阶段 4 前端初始化：`web/` 使用 Vite + Vue 3 + TS strict + Element Plus + Pinia + Vue Router + Axios + ESLint/Prettier；Element Plus 中文 locale；全局样式 PC 布局；Vite 开发代理 `/api` → 后端地址（env 可覆盖）；引入 `pdfjs-dist`、`hash-wasm` 并规划 Worker；生产构建由 NestJS 托管 `web/dist`（SPA fallback，排除 `/api`，不得暴露 data/）或统一静态服务，与 README 启动方式一致。
- 根脚本需接入：`dev` 并行 server+web（如 concurrently），`build` 构建 server+web，`start` 生产启动，`lint`/`test` 覆盖双端（注意根固定 devDependencies 问题，安装前端依赖后确认 @nestjs 仍提升在根 node_modules，必要时调整根 devDeps 或 npm overrides）。
- 完成后验证 `npm run dev` 打开前端并代理访问 `/api/health`；`npm run build` 成功；更新根脚本/README/handoff，勾选 4.1。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 4.1 前端工程初始化

- 依赖版本：vue 3.5.47、vite 7.3.8、@vitejs/plugin-vue 6.1.1、typescript ~5.9.3、vue-tsc 3.4.1、element-plus 2.14.9、pinia 3.0.4、vue-router 4.6.5、axios 1.22、pdfjs-dist 6.5.438、hash-wasm 4.13.0、vitest 5.1.2、@vue/test-utils 2.6、jsdom 31.3；根 devDependency `concurrently@10.1.0`；server 新增 `@nestjs/serve-static@5.0.5`。**注意：根 package.json 仍固定 eslint@9/jest@29/typescript@5.9，且 @nestjs/* 仍全部提升在根 node_modules；后续安装前端依赖后要复查 `ls node_modules/@nestjs`。**
- `web/` 配置：`vite.config.ts`（host 127.0.0.1、port `VITE_WEB_PORT` 默认 5173、strictPort、proxy `/api` → `VITE_API_TARGET` 默认 `http://127.0.0.1:3000`、outDir dist）；`vitest.config.ts`（environment node，include src/**/*.spec.ts）；`tsconfig.json` strict + Bundler + noUnused* + types vite/client；`eslint.config.mjs`（js recommended + tseslint recommended + pluginVue flat/essential + prettier，禁用 multi-word-component-names，禁止 v-html）；`.prettierrc`/`.prettierignore`。
- `web/src/` 当前：`main.ts`（createApp + ElementPlus zhCn locale + element-plus CSS + assets/styles.css）；`App.vue` 为 4.1 占位页（fetch `/api/health` 展示状态，4.3/4.5 会替换为路由/布局）；`env.d.ts`；`assets/styles.css`。
- 根脚本：`dev` = `concurrently -k -n server,web -c cyan,green "npm run start:dev -w server" "npm run dev -w web"`；`build` = server build && web build（web build 内含 `vue-tsc --noEmit`）；`start` = server `start:prod`；`lint`/`format:check`/`typecheck`/`test` 顺序执行双端。
- 生产静态托管：`server/src/app.module.ts` 在模块加载时检查 `web/dist/index.html` 是否存在，存在则导入 `ServeStaticModule.forRoot({ rootPath: WEB_DIST_DIR, exclude: ["/api", "/api/*path"] })`（Express 5 下必须用 `*path` 而非 `(.*)`）；`data/` 不在静态目录内。
- 验证记录：root `npm run dev` 启动后 `http://127.0.0.1:5173/` 200、`/api/health` 200；生产 `node dist/main.js` 下 `/`、`/files/123/preview` 返回 index.html，`/api/health` 200，`/api/not-exists` 统一 JSON 404；build 有 Element Plus 全量引入导致的 chunk >500kB 警告（后续可优化按需/分包，不影响功能）。
### 4.3 路由与路由守卫

- `web/src/router/guards.ts` 导出 `routes` 与 `installRouteGuards(router)`；`web/src/router/index.ts` 创建默认浏览器 router（测试导入 guards.ts 避免 node 下 createWebHistory 报错）。
- 路由表：`/setup`（SetupView）、`/login`（LoginView）、`/`（MainLayout，redirect `/files`，子路由 `files`、`files/:id/preview`、`admins` meta.requiresSuperAdmin）、`/:pathMatch(.*)*` NotFoundView；视图均为占位组件（4.4–4.6 替换）。
- 守卫：setupStore.ensure() 缓存；失败 ElMessage.error 并 return false；未初始化仅 `/setup` 放行；已初始化 `/setup` 已登录→`/files` 否则 `/login`；`/login` 已登录→`/files`；404 直接放行；其余业务路由若 `!userStore.checked` 调 `fetchMe()`（失败静默），未登录返回 `{ path:"/login", query:{ redirect: to.fullPath } }`；`/admins` 非超管 ElMessage.warning 并转 `/files`。
- `stores/user.ts` 新增 `checked` 状态：fetchMe 成功/401 时置 true，网络错误保留 false 可重试；login 成功置 true；reset 置 true 防止跳转后重复请求。
- `main.ts`：app.use(pinia) → app.use(router) → ElementPlus；401 处理器改为 `router.replace({ path:"/login", query:{ redirect } })`（排除 login/setup）。
- 测试：`router/guard.spec.ts` 使用 createMemoryHistory + 模拟 api/auth 与 ElMessage，覆盖 6 种守卫场景；`vitest.config.ts` 加入 `@vitejs/plugin-vue` 支持导入 .vue 视图。
## 5. 下一步任务（4.4）要点

- 实现 `web/src/views/SetupView.vue`：居中卡片表单（系统名称/初始化超级管理员），字段：用户名（必填，3-32 字母数字下划线连字符，前端规则与后端一致）、密码（6-128）、确认密码（必须一致，不 trim 密码）、显示名称（可选 ≤50）；Element Plus 表单校验（中文提示、回车提交/按钮 loading 防重复提交）。
- 提交 `POST /api/setup/init`（用 api/auth.setupInit；注意错误提示统一展示：409 SETUP_ALREADY_DONE 提示并跳转登录；校验错误展示后端 message/字段 details）；成功后更新 userStore 用户与 setupStore.setInitialized(true)，进入 `/files`（router.replace）。
- 若提交前 setup 已完成（页面被直接打开且 status 显示已初始化），守卫已拦截；409 时提示并跳 `/login`。
- 添加基础测试或 4.7 统一测；样式使用 Element Plus 与全局样式，PC 居中卡片；完成后更新文档/勾选 4.4。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 3.5 后端文件模块测试

- `files-stream-endpoints.spec.ts` 增加 2MB 文件：完整下载内容/sha256、`bytes=-1024` 尾段、中段 Range、HEAD Content-Length 校验均通过。
- 阶段 3 完成（后端接口总览）：`GET /api/files`、`GET /api/files/:id`、`GET /api/files/:id/content`、`GET /api/files/:id/download`、`DELETE /api/files/:id`；均为登录接口，文件操作对 SUPER_ADMIN/SUB_ADMIN 开放。
- 后端阶段 0-3 共 36 套件 174 用例全部通过；所有接口统一 `/api` 前缀，错误体 `{code,message,details?}`。
## 5. 下一步任务（4.1）要点

- 阶段 4 前端初始化：`web/` 使用 Vite + Vue 3 + TS strict + Element Plus + Pinia + Vue Router + Axios + ESLint/Prettier；Element Plus 中文 locale；全局样式 PC 布局；Vite 开发代理 `/api` → 后端地址（env 可覆盖）；引入 `pdfjs-dist`、`hash-wasm` 并规划 Worker；生产构建由 NestJS 托管 `web/dist`（SPA fallback，排除 `/api`，不得暴露 data/）或统一静态服务，与 README 启动方式一致。
- 根脚本需接入：`dev` 并行 server+web（如 concurrently），`build` 构建 server+web，`start` 生产启动，`lint`/`test` 覆盖双端（注意根固定 devDependencies 问题，安装前端依赖后确认 @nestjs 仍提升在根 node_modules，必要时调整根 devDeps 或 npm overrides）。
- 完成后验证 `npm run dev` 打开前端并代理访问 `/api/health`；`npm run build` 成功；更新根脚本/README/handoff，勾选 4.1。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 4.1 前端工程初始化

- 依赖版本：vue 3.5.47、vite 7.3.8、@vitejs/plugin-vue 6.1.1、typescript ~5.9.3、vue-tsc 3.4.1、element-plus 2.14.9、pinia 3.0.4、vue-router 4.6.5、axios 1.22、pdfjs-dist 6.5.438、hash-wasm 4.13.0、vitest 5.1.2、@vue/test-utils 2.6、jsdom 31.3；根 devDependency `concurrently@10.1.0`；server 新增 `@nestjs/serve-static@5.0.5`。**注意：根 package.json 仍固定 eslint@9/jest@29/typescript@5.9，且 @nestjs/* 仍全部提升在根 node_modules；后续安装前端依赖后要复查 `ls node_modules/@nestjs`。**
- `web/` 配置：`vite.config.ts`（host 127.0.0.1、port `VITE_WEB_PORT` 默认 5173、strictPort、proxy `/api` → `VITE_API_TARGET` 默认 `http://127.0.0.1:3000`、outDir dist）；`vitest.config.ts`（environment node，include src/**/*.spec.ts）；`tsconfig.json` strict + Bundler + noUnused* + types vite/client；`eslint.config.mjs`（js recommended + tseslint recommended + pluginVue flat/essential + prettier，禁用 multi-word-component-names，禁止 v-html）；`.prettierrc`/`.prettierignore`。
- `web/src/` 当前：`main.ts`（createApp + ElementPlus zhCn locale + element-plus CSS + assets/styles.css）；`App.vue` 为 4.1 占位页（fetch `/api/health` 展示状态，4.3/4.5 会替换为路由/布局）；`env.d.ts`；`assets/styles.css`。
- 根脚本：`dev` = `concurrently -k -n server,web -c cyan,green "npm run start:dev -w server" "npm run dev -w web"`；`build` = server build && web build（web build 内含 `vue-tsc --noEmit`）；`start` = server `start:prod`；`lint`/`format:check`/`typecheck`/`test` 顺序执行双端。
- 生产静态托管：`server/src/app.module.ts` 在模块加载时检查 `web/dist/index.html` 是否存在，存在则导入 `ServeStaticModule.forRoot({ rootPath: WEB_DIST_DIR, exclude: ["/api", "/api/*path"] })`（Express 5 下必须用 `*path` 而非 `(.*)`）；`data/` 不在静态目录内。
- 验证记录：root `npm run dev` 启动后 `http://127.0.0.1:5173/` 200、`/api/health` 200；生产 `node dist/main.js` 下 `/`、`/files/123/preview` 返回 index.html，`/api/health` 200，`/api/not-exists` 统一 JSON 404；build 有 Element Plus 全量引入导致的 chunk >500kB 警告（后续可优化按需/分包，不影响功能）。
### 4.2 请求层与全局状态

- `web/src/api/http.ts`：`http = axios.create({ baseURL: "/api", withCredentials: true, timeout: 30000 })`；导出 `get/post/put/patch/del` 返回 `response.data`；拦截器将 AxiosError 转 `ApiError(code,message,status,details)`：超时 `TIMEOUT`「请求超时，请稍后重试」、无响应 `NETWORK_ERROR`「网络异常，请检查网络连接后重试」、响应体取 `code/message/details`，缺省 `HTTP_ERROR`；非 cancel 错误默认 `ElMessage({type:"error", message, grouping:true})`；401 且未 `skipAuthRedirect` 调用 `setUnauthorizedHandler` 注册回调。自定义 AxiosRequestConfig 字段 `skipErrorToast`/`skipAuthRedirect` 已做模块增强。**登录/退出/me 接口均传 skipErrorToast+skipAuthRedirect；登录页自行展示错误。**
- `web/src/api/auth.ts`：fetchSetupStatus、setupInit、login(skip toast/redirect)、logout(skip)、fetchMe(skip)、changePassword；`api/admins.ts`：listAdmins/createAdmin/updateAdminStatus/resetAdminPassword/deleteAdmin；`api/config.ts`：fetchPublicConfig。
- `stores/user.ts`（setup store）：`user/loading/isLoggedIn/isSuperAdmin/setUser/reset/fetchMe/login/logout`；fetchMe 失败清空并抛出；logout 无论接口是否成功 finally 清空本地。
- `stores/config.ts`：`config/loading/load(force)/reset`；并发 load 共享同一 pending promise；成功后缓存；`main.ts` 启动时 `void useConfigStore(pinia).load().catch(()=>undefined)` 预加载。
- `utils/`：date.ts `formatDateTime`/`formatDate`（本地时区 `YYYY-MM-DD HH:mm:ss`，非法→`—`）；file.ts `FILE_CATEGORY_LABELS/FILE_CATEGORY_OPTIONS/formatFileSize/getCategoryLabel`；confirm.ts `confirmAction`/`confirmDeleteFile`（ElMessageBox，确认 true 取消/关闭 false）。
- `main.ts`：createPinia + ElementPlus + setUnauthorizedHandler（当前用 `window.location.assign("/login?redirect=...")`，4.3 应改为 router.replace 并避免与守卫重复跳转）；App.vue 仍为占位页。
- 测试：`utils/date.spec.ts`、`utils/file.spec.ts`、`stores/config.spec.ts`、`api/http.spec.ts`（mock element-plus ElMessage 与 axios adapter，验证错误映射、401 处理、skip 选项、网络/超时提示）。
## 5. 下一步任务（4.3）要点

- 路由规划（`web/src/router/index.ts`）：`/setup`、`/login`、`/files`（首页 `/` 重定向 `/files`）、`/files/:id/preview`、`/admins`、404（`/:pathMatch(.*)*`）。视图文件可先占位（4.4/4.5/4.6 替换内容），但需路由组件存在并能构建。
- 全局前置守卫逻辑：
  - 拉取/缓存 `setup/status`（避免每次重复请求；初始化成功后清缓存/更新状态）：未初始化 → 非 `/setup` 全部重定向 `/setup`；
  - 已初始化访问 `/setup` → 重定向 `/login`（已登录则 `/files`）；
  - 业务路由校验登录态：首次调用 `userStore.fetchMe()`（并发/失败处理：401 视为未登录，其他错误给提示/可重试，避免死循环）；未登录 → `/login?redirect=<fullPath>`；
  - `/admins` 仅 SUPER_ADMIN：子管理员访问显示无权限或跳转 `/files`（建议跳转并 ElMessage 警告「没有权限访问该页面」）；
  - 已登录访问 `/login` → 重定向 `/files`（或 redirect 参数？已登录访问 login 直接 /files）；已登录访问 `/setup` 同上。
- 登录页/404 页面可先创建简单占位，4.4-4.6 再补全表单与交互；`main.ts` 接入 router，`App.vue` 改为 `<router-view />`；401 处理器改为使用 router 导航并避免循环。
- 注意守卫需要 Pinia 实例；在 router 模块中使用 `useUserStore()` 需在 main 中先 app.use(pinia) 或把 pinia 实例传入（推荐创建 `web/src/stores/index.ts` 导出 pinia 或在 main 注册守卫/在 router.beforeEach 内调用 store，此时 activePinia 已设置）。测试用 Vitest 可测守卫逻辑（可抽纯函数）或 4.7 手工验证。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 3.5 后端文件模块测试

- `files-stream-endpoints.spec.ts` 增加 2MB 文件：完整下载内容/sha256、`bytes=-1024` 尾段、中段 Range、HEAD Content-Length 校验均通过。
- 阶段 3 完成（后端接口总览）：`GET /api/files`、`GET /api/files/:id`、`GET /api/files/:id/content`、`GET /api/files/:id/download`、`DELETE /api/files/:id`；均为登录接口，文件操作对 SUPER_ADMIN/SUB_ADMIN 开放。
- 后端阶段 0-3 共 36 套件 174 用例全部通过；所有接口统一 `/api` 前缀，错误体 `{code,message,details?}`。
## 5. 下一步任务（4.1）要点

- 阶段 4 前端初始化：`web/` 使用 Vite + Vue 3 + TS strict + Element Plus + Pinia + Vue Router + Axios + ESLint/Prettier；Element Plus 中文 locale；全局样式 PC 布局；Vite 开发代理 `/api` → 后端地址（env 可覆盖）；引入 `pdfjs-dist`、`hash-wasm` 并规划 Worker；生产构建由 NestJS 托管 `web/dist`（SPA fallback，排除 `/api`，不得暴露 data/）或统一静态服务，与 README 启动方式一致。
- 根脚本需接入：`dev` 并行 server+web（如 concurrently），`build` 构建 server+web，`start` 生产启动，`lint`/`test` 覆盖双端（注意根固定 devDependencies 问题，安装前端依赖后确认 @nestjs 仍提升在根 node_modules，必要时调整根 devDeps 或 npm overrides）。
- 完成后验证 `npm run dev` 打开前端并代理访问 `/api/health`；`npm run build` 成功；更新根脚本/README/handoff，勾选 4.1。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 4.1 前端工程初始化

- 依赖版本：vue 3.5.47、vite 7.3.8、@vitejs/plugin-vue 6.1.1、typescript ~5.9.3、vue-tsc 3.4.1、element-plus 2.14.9、pinia 3.0.4、vue-router 4.6.5、axios 1.22、pdfjs-dist 6.5.438、hash-wasm 4.13.0、vitest 5.1.2、@vue/test-utils 2.6、jsdom 31.3；根 devDependency `concurrently@10.1.0`；server 新增 `@nestjs/serve-static@5.0.5`。**注意：根 package.json 仍固定 eslint@9/jest@29/typescript@5.9，且 @nestjs/* 仍全部提升在根 node_modules；后续安装前端依赖后要复查 `ls node_modules/@nestjs`。**
- `web/` 配置：`vite.config.ts`（host 127.0.0.1、port `VITE_WEB_PORT` 默认 5173、strictPort、proxy `/api` → `VITE_API_TARGET` 默认 `http://127.0.0.1:3000`、outDir dist）；`vitest.config.ts`（environment node，include src/**/*.spec.ts）；`tsconfig.json` strict + Bundler + noUnused* + types vite/client；`eslint.config.mjs`（js recommended + tseslint recommended + pluginVue flat/essential + prettier，禁用 multi-word-component-names，禁止 v-html）；`.prettierrc`/`.prettierignore`。
- `web/src/` 当前：`main.ts`（createApp + ElementPlus zhCn locale + element-plus CSS + assets/styles.css）；`App.vue` 为 4.1 占位页（fetch `/api/health` 展示状态，4.3/4.5 会替换为路由/布局）；`env.d.ts`；`assets/styles.css`。
- 根脚本：`dev` = `concurrently -k -n server,web -c cyan,green "npm run start:dev -w server" "npm run dev -w web"`；`build` = server build && web build（web build 内含 `vue-tsc --noEmit`）；`start` = server `start:prod`；`lint`/`format:check`/`typecheck`/`test` 顺序执行双端。
- 生产静态托管：`server/src/app.module.ts` 在模块加载时检查 `web/dist/index.html` 是否存在，存在则导入 `ServeStaticModule.forRoot({ rootPath: WEB_DIST_DIR, exclude: ["/api", "/api/*path"] })`（Express 5 下必须用 `*path` 而非 `(.*)`）；`data/` 不在静态目录内。
- 验证记录：root `npm run dev` 启动后 `http://127.0.0.1:5173/` 200、`/api/health` 200；生产 `node dist/main.js` 下 `/`、`/files/123/preview` 返回 index.html，`/api/health` 200，`/api/not-exists` 统一 JSON 404；build 有 Element Plus 全量引入导致的 chunk >500kB 警告（后续可优化按需/分包，不影响功能）。
## 5. 下一步任务（4.2）要点

- 实现 `web/src/api/http.ts` Axios 实例：`baseURL: "/api"`、`withCredentials: true`、合理 timeout（如 30s；上传分片请求单独创建无超时或长超时/使用 XHR/axios 实例）；响应错误统一解析 `{ code, message }`，ElMessage 提示去重；401 统一处理：清除用户状态，跳转 `/login?redirect=<当前路径>`（注意登录接口自身 401 不应重复跳转/提示，需跳过或由调用方处理；避免在登录页重复跳转）。
- Pinia 用户 store（`stores/user.ts`）：`user`、`isSuperAdmin`、`fetchMe()`、`logout()`、`reset()`；登录后设置用户；`fetchMe` 失败清空；logout 调 `POST /api/auth/logout` 清状态；与 http 401 拦截器协作避免循环依赖（可用回调或动态 import 或事件）。
- Pinia 配置 store（`stores/config.ts`）：启动拉取 `GET /api/config/public` 并缓存（`maxFileSize/chunkSize/uploadMaxFiles/uploadChunkConcurrency/uploadChunkRetry/pageSize`），提供 `loadConfig()`；失败可重试/提示。
- 通用工具（`web/src/utils/`）：日期本地化格式化 `formatDateTime(iso)`（按浏览器本地时区，YYYY-MM-DD HH:mm:ss）、文件大小格式化 `formatFileSize`（B/KB/MB/GB，边界处理）、文件类型标签/图标映射（复用分类枚举字符串）、确认弹窗封装（ElMessageBox 中文按钮/不可恢复提示）、错误消息提取；单测（Vitest）将在 4.7 补，4.2 可先写纯函数并加基础测试。
- 需要在 `main.ts` 接入 Pinia、Vue Router（4.3 实现路由）——4.2 可先创建 pinia 实例并 app.use(pinia)；`App.vue` 仍占位但可显示配置加载。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
### 3.5 后端文件模块测试

- `files-stream-endpoints.spec.ts` 增加 2MB 文件：完整下载内容/sha256、`bytes=-1024` 尾段、中段 Range、HEAD Content-Length 校验均通过。
- 阶段 3 完成（后端接口总览）：`GET /api/files`、`GET /api/files/:id`、`GET /api/files/:id/content`、`GET /api/files/:id/download`、`DELETE /api/files/:id`；均为登录接口，文件操作对 SUPER_ADMIN/SUB_ADMIN 开放。
- 后端阶段 0-3 共 36 套件 174 用例全部通过；所有接口统一 `/api` 前缀，错误体 `{code,message,details?}`。
## 5. 下一步任务（4.1）要点

- 阶段 4 前端初始化：`web/` 使用 Vite + Vue 3 + TS strict + Element Plus + Pinia + Vue Router + Axios + ESLint/Prettier；Element Plus 中文 locale；全局样式 PC 布局；Vite 开发代理 `/api` → 后端地址（env 可覆盖）；引入 `pdfjs-dist`、`hash-wasm` 并规划 Worker；生产构建由 NestJS 托管 `web/dist`（SPA fallback，排除 `/api`，不得暴露 data/）或统一静态服务，与 README 启动方式一致。
- 根脚本需接入：`dev` 并行 server+web（如 concurrently），`build` 构建 server+web，`start` 生产启动，`lint`/`test` 覆盖双端（注意根固定 devDependencies 问题，安装前端依赖后确认 @nestjs 仍提升在根 node_modules，必要时调整根 devDeps 或 npm overrides）。
- 完成后验证 `npm run dev` 打开前端并代理访问 `/api/health`；`npm run build` 成功；更新根脚本/README/handoff，勾选 4.1。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
### 3.4 文件删除接口

- `FilesController` `DELETE /api/files/:id`（需登录，`@HttpCode(204)`，超管/子管理员均可删任意文件）→ `FilesService.remove`：`parseBigIntId` 失败/记录不存在 404；`deleteMany({ where: { id } })` 原子删除（并发删除 count=0 返回 404）；成功后 `storage.deleteFile(storageKey)`，磁盘不存在或删除失败只记 warn 日志（DB 已删除，详情/content/download/列表立即不可访问）。
- 清理兜底：`StorageService/LocalDiskStorage` 新增 `listStoredFiles(limit=5000)`（遍历 `files/` 下两级目录，返回 `{storageKey, mtimeMs}[]`）；`CleanupService.runCleanup` 新增 `cleanupOrphanFiles` 步骤（在 orphanChunkDirs 与 staleTempFiles 之间）：查询 DB 中 storageKey 在列表内的记录，删除不在 DB 且 mtime <= now - MERGE_STALE_MINUTES 的最终文件，统计 `stats.orphanFiles`（CleanupStats 新增字段），失败逐文件 warn。
- 测试 `files-delete.spec.ts` 覆盖删除成功与访问失效、重复/非法/不存在 404、匿名 401、子管理员删除他人文件、超管删除、磁盘缺失仍可删除、并发删除一成一败；`tasks/cleanup.spec.ts` 补孤儿最终文件清理（旧孤儿删、新孤儿与有效文件保留）。
## 5. 下一步任务（3.5）要点

- 补一个较大文件（如 2MB）的流式 Range/HEAD 下载测试，确认跨缓冲区读取正确；核对所有文件接口的 401/角色权限/404/参数校验覆盖后汇总阶段 3 测试并更新文档。
- 阶段 3 完成后进入阶段 4 前端初始化。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
### 3.3 下载与内联内容接口

- `FilesService.getFileRecord(rawId)`：解析 ID + 查记录，非法/不存在 404「文件不存在」；`getById` 复用之。
- `FilesController`（均需登录，全局 SessionAuthGuard）：
  - `GET /api/files/:id/content`：`INLINE_PREVIEW_CATEGORIES = {PDF, IMAGE, VIDEO, AUDIO}` → `serveFile(..., { disposition: "inline", contentType: file.mimeType || application/octet-stream })`；其他类别（WORD/EXCEL/PPT/OTHER）强制 `attachment` + `application/octet-stream`；两种均带 CSP sandbox / nosniff。
  - `GET /api/files/:id/download`：`serveFile(..., { disposition: "attachment", contentType: file.mimeType || application/octet-stream })`；`Content-Disposition` 由 `buildContentDisposition` 生成 `attachment; filename="<ascii fallback>"; filename*=UTF-8''<encoded>`。
  - 路由使用 `@Res()` 直接交给 FileStreamService 流式输出；Express 自动将 HEAD 路由到 GET handler，service 检测 `req.method === "HEAD"` 仅返回头。
- 测试 `files-stream-endpoints.spec.ts`：内联类型（PDF/PNG/SVG/MP4/MP3）inline+MIME+CSP+nosniff；视频 Range 206/416；非预览类型（DOCX/HTML/ZIP/XLSX）content 强制 attachment octet-stream；下载中文文件名（含空格/括号）RFC 5987 精确编码、SHA-256 与大小一致、Range 206、HEAD 无 body；匿名 401、非法/不存在 404、磁盘缺失 404。
## 5. 下一步任务（3.4）要点

- 在 FilesController 增加 `DELETE /api/files/:id`（需登录，超管/子管理员均可删除任意文件）：查记录或直接 deleteMany 原子删除（避免并发重复删除报错）；不存在 404；DB 删除成功后 `storage.deleteFile(storageKey)` 清理磁盘，磁盘删除失败仅记录日志（DB 记录已删，后续访问立即 404）；返回 204（或统一成功体，建议 204）。
- 删除后 GET 详情/content/download 均 404；列表/搜索不再出现。
- 测试 `files-delete.spec.ts`：删除成功 204、DB 记录消失、磁盘文件删除、详情/content/download 404、列表搜索消失、重复删除 404、非数字 ID 404、未登录 401、子管理员也可删除他人文件、磁盘已缺失时仍可删除 DB 记录成功（日志告警）。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
### 3.2 流式文件读取服务（Range / HEAD）

- `server/src/files/range.ts`：`parseRangeHeader(header, fileSize)` 返回 `{kind:"none"}` | `{kind:"range", start, end, length}` | `{kind:"unsatisfiable"}`。严格语法（不 trim 内部空白）：仅 `bytes=` 单区间；`start-end` end 超出截断为 size-1；`start-`；`-suffix`（suffix=0/空/非法/多区间/越界/文件 0 字节带 Range 均 unsatisfiable）。
- `server/src/files/content-disposition.ts`：`encodeRfc5987`、`asciiFallbackFileName`（非 ASCII/引号/反斜杠替换 `_`，空回退 `download`）、`buildContentDisposition(type, originalName)` 输出 `type; filename="fallback"; filename*=UTF-8''<encoded>`，用 charCode 循环去控制字符（避免 ESLint no-control-regex）。
- `server/src/files/file-stream.service.ts`：`FileStreamService` 注入 PrismaService/StorageService/PinoLogger，方法 `serveFileById(req,res,rawId,{disposition,contentType})` 与 `serveFile(req,res,file,options)`：
  - 查记录（非法/不存在 404「文件不存在」）→ `statFile`；缺失记 error 日志（含 requestId）并 404「文件内容不存在或已被移除」；DB size 与磁盘 size 不一致 warn 并按磁盘实际大小。
  - 公共头：nosniff、CSP `sandbox; default-src 'none'; style-src 'unsafe-inline'`、`Cache-Control: private, no-store`、ETag `"<id>-<size>-<mtimeMs>"`、`Accept-Ranges: bytes`；合法响应再设置 Content-Type 与 Content-Disposition（这样 416 可返回 `application/json; charset=utf-8`）。
  - Range：none→200/全量；range→206 + Content-Range + Content-Length；unsatisfiable→416 + `Content-Range: bytes */size` + `{code:"RANGE_NOT_SATISFIABLE", message:"请求的范围无法满足"}`。HEAD（含 Range）仅设置头并 `res.end()` 无 body；0 字节 GET 200 无 body；`If-None-Match` 与 ETag 一致且无 Range 返回 304。
  - 流式：`pipeline(storage.createFileReadStream(...), res)`；客户端断开/流错误时若 headersSent 则 `res.destroy()`，否则抛出交由异常过滤器；不整文件读入内存。
- 3.3 接口将调用 `serveFileById`，按分类传 disposition/contentType；测试 `file-stream.service.spec.ts` 用测试控制器挂载 `/api/stream-test/:id` 验证完整 GET、各类 Range、416、HEAD、0 字节、大小不一致、磁盘缺失、304、401。
## 5. 下一步任务（3.3）要点

- 在 `FilesController` 增加：`GET /api/files/:id/content`（登录）：预览内联流式，复用 FileStreamService；仅 PDF/IMAGE/AUDIO/VIDEO（FileCategory）可 inline（Content-Type 用 file.mimeType），其余类型强制 `application/octet-stream` + attachment（同时利用 CSP sandbox/nosniff）；`GET /api/files/:id/download`（登录）：附件下载，Content-Type 可用 file.mimeType（或 octet-stream 需一致），Content-Disposition 使用 `buildContentDisposition("attachment", originalName)` 保留中文/特殊字符并防注入。两者都支持 Range/HEAD。
- 需要按 ID 查 File 记录（内容接口）——FileStreamService.serveFileById 已封装；download/content 均通过全局 SessionAuthGuard 鉴权，未登录 401。
- 集成测试 `files-stream-endpoints.spec.ts`：对 PDF/图片/视频/音频 /content 返回 inline 与原 MIME；对 WORD/OTHER（含 HTML/SVG? SVG 属于 IMAGE 但 CSP sandbox；HTML 归 OTHER 强制 attachment octet-stream）验证安全头；下载内容与原文件 SHA-256 一致、Content-Disposition 含 UTF-8 中文文件名与 ascii 回退、大小一致；Range 下载（206/416）；HEAD；未登录 401；不存在 404；磁盘缺失 404；未授权/其他角色可下载（登录即可）。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
### 3.1 文件列表与详情接口

- 文件：`server/src/files/{files.module.ts, files.controller.ts, files.service.ts, files.dto.ts, file-cursor.ts, file-cursor.spec.ts, files-list.spec.ts}`；AppModule 已导入 `FilesModule`。
- `GET /api/files`（需登录）：`ListFilesQueryDto`：keyword（trim，≤255）、category（FileCategory 枚举）、cursor（≤512）、pageSize（可选 int 1..100，默认 config.pageSize=20）；未知 query 参数被全局 ValidationPipe 拒绝。
- SQL（`$queryRaw` + `Prisma.sql`/`Prisma.join` 全参数化）：`SELECT ... FROM files f [WHERE ...] ORDER BY f.uploaded_at DESC, f.id DESC LIMIT ${pageSize+1}`；条件：`f.category = ?`；`f.original_name LIKE ? ESCAPE '!'`（`escapeLikePattern` 将 `! % _ \` 前加 `!`，避免通配符注入）；`(f.uploaded_at, f.id) < (?, ?)`；游标为 base64url JSON `{ t: uploadedAtISO, i: idString }`，decode 严格校验非法则 400 VALIDATION_ERROR details field cursor。
- 分页：取 pageSize+1 判断 hasMore；`nextCursor` 为最后一条的游标，无更多返回 null；mapper 用 `toFileItem`（raw row snake_case → FileItem）。
- `GET /api/files/:id`（需登录）：`parseBigIntId` 非法或不存在均 404 `NOT_FOUND`「文件不存在」。
- 性能验证（未提交数据脚本，手动执行于 `arkiv_test` 10,000 条）：EXPLAIN 使用 `files_uploaded_at_id_idx`（无筛选/游标）、`files_category_uploaded_at_id_idx`（分类/分类+游标，Backward index scan）；40 次 API 请求 P95：默认 3.5ms、分类 2.9ms、关键字 2.7ms、组合 5.2ms、cursor 3.1ms、pageSize=100 3.5ms。
- 测试：`files-list.spec.ts` 覆盖分页顺序/同时间 id 倒序/无重复遗漏、游标稳定性（新插入数据不影响下一页）、默认20上限100与非法参数中文错误、中文搜索/LIKE 转义/分类/组合/空结果、快照上传人、详情 404/401。
## 5. 下一步任务（3.2）要点

- 新建公共流式文件读取服务（如 `FilesStreamService` 或放入 FilesService），供 `/content` 与 `/download` 复用：按文件记录 `storage_key`，`storage.statFile(storageKey)` 取磁盘真实大小（与 DB size 不一致时记录告警并以磁盘实际安全处理），文件不存在 404/410+日志；`storage.createFileReadStream(storageKey, {start,end})` + `pipeline`；客户端断开时销毁读流。
- Range 解析：仅单区间；支持 `bytes=start-end`（闭区间）、`bytes=start-`、`bytes=-suffix`；非法/越界/多区间/start>end/suffix=0 返回 416 + `Content-Range: bytes */<size>`；合法返回 206 + `Content-Range: bytes start-end/size` + 精确 `Content-Length` + `Accept-Ranges: bytes`；无 Range 返回 200 流式；HEAD 返回同等头无 body（Express `@Head` 或自动处理注意不要写 body）。
- 响应头：Content-Type 来自记录（不支持预览类型可强制 application/octet-stream/附件，3.3 决定）、`X-Content-Type-Options: nosniff`、`ETag`（如 `"id-size-mtime"` / 弱 ETag）、`Cache-Control: private, no-store`（或合理缓存策略，注意 0.5 中间件默认 no-store）；可选 `If-None-Match` 304 或简单 ETag；安全头 `Content-Security-Policy: sandbox; default-src 'none'; style-src 'unsafe-inline'`（避免 SVG/HTML 同源 XSS）用于 /content；下载可不同处理（见 3.3）。
- 错误：记录不存在 404；磁盘缺失 404/410 并日志；流中错误销毁响应不泄露堆栈；Range 头解析函数单独导出并单测全部边界（首段/中段/尾段/开放尾/后缀/越界/多区间/非法单位/HEAD/0 字节）。
- 测试：`files-stream.spec.ts` 建临时文件/记录，通过 HTTP 校验 200/206/416/HEAD 的头与内容字节、多区间、非法 Range、磁盘缺失；大文件流式（用几千字节+Range 即可，另 7.2 做真大文件内存验证）。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
### 2.8 上传模块测试汇总

- 新增 `server/src/uploads/uploads-flow.spec.ts`：5 分片并发 PUT 上传→查询 uploadedChunks=[0..4]/missing=[]→complete→最终文件内容与 sha256 一致；同一文件名与大小但内容/指纹变化时 init 创建新 ACTIVE 会话不复用旧会话，原指纹仍可恢复原会话。
- 阶段 2 完成：后端上传闭环全部实现并通过 29 套件 141 用例；所有上传接口前缀 `/api/uploads`。
- 前端对接要点（阶段 5）：init fingerprint 公式；chunk PUT 需要 `Content-Type: application/octet-stream` + `X-Chunk-MD5`（32 hex）且分片字节数与预期一致；complete 返回 `FileItem`；错误 details：UPLOAD_INCOMPLETE/CHUNK_CORRUPTED → `details.missingChunks`（补传后重试 complete），FILE_HASH_MISMATCH → `details.reason`；状态 410 SESSION_EXPIRED 需重新 init，409 UPLOAD_IN_PROGRESS 需等待重试。
## 5. 下一步任务（3.1）要点

- 阶段 3 开始（文件列表/详情/流式下载预览/删除，后端）。先读 TODO 3.1 与需求文档 3.4/3.6。
- `GET /api/files`（登录）：参数 `keyword`（trim、最大长度限制，LIKE 参数化并转义 `%` `_` `\`）、`category`（FileCategory 枚举）、`cursor`（base64 编码 `uploadedAt|id` 或等价不透明游标）、`pageSize`（默认 PAGE_SIZE=20，最大 100）；排序 `uploadedAt DESC, id DESC`；游标条件 `(uploaded_at, id) < (cursorTime, cursorId)`，查询走索引 `(uploaded_at, id)` / `(category, uploaded_at, id)`；返回 `{ items: FileItem[], nextCursor, hasMore }`；上传人取 `files.uploader_username` 快照；item 用现有 `files/file.types.ts` 的 FileItem 映射（id string、size number、时间 ISO）。
- `GET /api/files/:id`（登录）：返回单个文件完整元数据（FileItem），非法/不存在 ID 404 NOT_FOUND。
- 实现 `FilesModule`/`FilesService`/`FilesController`，导入 AppModule；参数 DTO 中文校验；cursor 解码校验失败 400 或忽略（按设计明确）。
- 单测/集成测试（真实测试库）：分页无重复无遗漏、新数据插入时游标稳定、中文搜索（含 `%`/`_` 转义）、分类筛选与组合、空结果、pageSize 上限、非法 cursor。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
### 2.7 上传接口安全与异常处理

- 归属校验：`UploadsService.requireSessionForUser` 统一 `findFirst({ id: sessionId, userId })`，非本人/不存在返回 404 `NOT_FOUND`（`uploads-security.spec.ts` 对 GET/PUT/complete/DELETE 并发验证）。
- 流中断清理：raw http 发头与 10/100 字节后 destroy → `req.once("aborted"/"error"/"close")` 销毁 verifier，`storage.writeChunk` pipeline 失败删除临时文件，catch 中 unpipe/destroy，无 DB 记录；随后完整重传成功（测试见 `uploads-security.spec.ts`）。
- 并发状态：complete 与 cancel 通过 `updateMany` 条件状态更新互斥（ACTIVE→MERGING / ACTIVE→CANCELED）；cancel 遇 MERGING 返回 409 `UPLOAD_IN_PROGRESS`，complete 遇 COMPLETED 返回同一文件或 CANCELED 返回 409 `CONFLICT`；MERGING 拒绝 PUT chunk / DELETE / complete（均 409 `UPLOAD_IN_PROGRESS`）。
- 错误码清单已在测试中覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED、VALIDATION_ERROR、BAD_REQUEST。
- 注意：测试文件 `uploads-security.spec.ts` 在 beforeAll 调用 `app.listen(0, "127.0.0.1")` 获取端口用于原始 http 中断测试（其余 spec 用 supertest 默认）。
## 5. 下一步任务（2.8）要点

- 汇总上传模块测试：补一个端到端流程 spec（并发上传多分片→完成→最终文件内容/hash 校验；本地文件指纹变化新会话不复用旧会话）；核对 TODO 2.8 列出的所有单元/集成场景均已有覆盖，更新 TODO 勾选与交接文档。
- 上传模块（阶段 2）完成后进入阶段 3 文件列表/检索/流式下载预览/删除（见 TODO.md 3.1+）。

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
- 测试：`uploads-session.spec.ts` 覆盖 GET 详情与磁盘删除后缺失、完成态查询、归属 404/401、DELETE 清理 DB+磁盘+tmp、重复取消、取消后拒绝 chunk/complete 且 init 新会话、MERGING 拒绝、COMPLETED 拒绝、EXPIRED/FAILED 清理、归属校验。### 2.6 过期清理与服务重启恢复

- 依赖：`@nestjs/schedule@6.1.3` + `cron@4.4.0`；`AppModule` imports `ScheduleModule.forRoot()` 与 `TasksModule`。
- `server/src/tasks/cleanup.service.ts`：onApplicationBootstrap 创建 `CronJob.from({ cronTime: config.cleanupCron, onTick: () => void this.runCleanup("cron"), timeZone: "UTC", waitForCompletion: true })` 并 addCronJob("arkiv-upload-cleanup")/start；onModuleDestroy stop + deleteCronJob。
- `runCleanup(trigger)`：running 标志单飞（并发第二次返回 null 并 warn）；按步骤 expireUploadSessions → recoverStaleMerging → cleanupEndedSessions → cleanupOrphanChunkDirs → cleanupStaleTempFiles → cleanupExpiredAuthSessions，每步 try/catch 记录 failedSteps 与错误日志；结束 info 日志输出 CleanupStats（包含 startedAt/finishedAt 各计数）。
- 过期 ACTIVE：查出 expiresAt<=now 的 ACTIVE，逐条条件更新 `ACTIVE→EXPIRED`（防与滑动续期/取消竞争），成功后删 upload_chunks 记录、deleteSessionChunks、deleteTempMergeFiles。
- 已结束会话保留期：`status in COMPLETED/CANCELED/EXPIRED/FAILED AND updatedAt <= now - UPLOAD_SESSION_TTL_DAYS` 批量 deleteMany（chunks 级联删，files 不受影响）。
- 孤儿分片目录：`storage.listChunkSessionDirs()`（最多取 1000 个），只处理 UUID 目录；会话不存在或状态非 ACTIVE/MERGING → `deleteChunkSessionDir(name)`；失败逐目录 warn 继续。注意 `deleteChunkSessionDir` 校验目录名不含路径分隔符/../NUL 并通过 resolveWithinRoot。
- tmp 残留：`storage.cleanupStaleTempFiles(cutoff=now-MERGE_STALE_MINUTES, activeSessionIds=uploadsService.getActiveMergeSessionIds(), maxDelete=1000)`；跳过活跃合并会话的 merge 文件（按文件名解析 sessionId）；含旧 `.writing-*` 文件；逐文件按 mtime 过滤。
- 过期 auth_sessions：`deleteMany({ expiresAt: { lte: now } })`。
- 重启恢复验证：`uploads-restart.spec.ts` 用两个独立 createTestApp 实例（先关闭 app1 再创建 app2）验证 GET 会话/init resumed/complete 成功；`cleanup-cron.spec.ts` 通过动态 import AppModule 并将 CLEANUP_CRON 设为每秒（`*/1 * * * * *`）验证定时任务自动清理过期会话与登录会话。
- 测试：`tasks/cleanup.spec.ts` 覆盖五类清理、不误删活跃会话/新鲜文件、stale MERGING 恢复、单飞与失败隔离、CronJob 注册。
## 5. 下一步任务（2.7）要点

- 复核并补强：(1) 所有上传接口（init/GET/PUT chunk/POST complete/DELETE）服务端登录 + 会话归属，非本人统一 404（已有测试部分覆盖，补全每个接口）；(2) 分片路径完全由服务端生成（storage-path 已校验 UUID/index）；(3) Content-Length/分片大小上限/索引范围提前拒绝（已有）；对超限/非法未知字段校验；(4) 客户端断开/错误时正确销毁流、清理临时文件、无句柄泄漏——补集成测试用原始 http 请求中途断开（发送部分分片后 abort），验证无临时文件残留、无 DB 记录、后续可重传；(5) 合并期间禁止取消/二次合并/分片写入（状态机已有；补集成测试：手工置 MERGING 或并发验证）；(6) 统一错误码覆盖：FILE_TOO_LARGE、CHUNK_CHECKSUM_MISMATCH、SESSION_EXPIRED、UPLOAD_IN_PROGRESS、UPLOAD_INCOMPLETE、CHUNK_CORRUPTED、FILE_HASH_MISMATCH、CONFLICT、NOT_FOUND、UNAUTHENTICATED 等清单核对与缺失测试补齐。
- 完成后更新文档并勾选 2.7。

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
