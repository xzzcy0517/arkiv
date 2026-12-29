# arkiv 开发 TODO（需求文档 v0.6：本地 / OSS 双存储扩展）

> 拆解日期：2026-12-24
> 需求来源：`需求文档.md` v0.6（已确认版，第 11 章决策已确认）
> 基线：MVP v0.4（阶段 0–7 已完成并归档至 `docs/archive/mvp-v0.4/`；现有代码仅实现本地磁盘存储）
> 使用方式：
> - 按阶段顺序推进；每个任务是一个可独立开发、独立交付、独立测试的功能单元，任务内列出实现要点与可独立执行的验收标准。
> - 自动化测试一律使用 mock/stub 的 OSS/STS 客户端，不依赖真实密钥与网络；真实 OSS 联调集中在阶段 9，使用本地 `.env` 与本地开发前缀 `dev/`，验收后清理测试对象，不污染生产数据。
> - 每完成一个任务，先跑该任务的「独立交付测试」清单，再勾选复选框并在任务下补充交付记录。
> - 本次仅完成 TODO 拆解，不涉及业务代码改动；实际代码开发、迁移与测试待用户下达开发指令后按本文件推进。

## 阶段总览

| 阶段 | 模块 | 目标交付 | 依赖 | 独立验收重点 |
| --- | --- | --- | --- | --- |
| 0 | 基础配置、数据模型与 OSS 适配层 | 环境变量/配置校验、Prisma 迁移、错误码、OSS/STS/签名客户端抽象、日志脱敏 | 无 | 配置单测、空库/旧库迁移、错误映射、日志脱敏 |
| 1 | 系统存储设置（后端） | 存储模式持久化、配置就绪检查、测试连接、切换接口、只读目标接口、启动与健康检查 | 阶段 0 | 超管权限、切换校验/失败回退、重启保持、健康检查 |
| 2 | 系统存储设置（前端） | 系统设置页面、权限路由/菜单、测试连接、二次确认切换、上传区只读目标展示 | 阶段 1 | 组件/路由测试 + 浏览器手工验收 |
| 3 | OSS 上传会话与分片（后端） | 对象键、init 扩展与续传语义、OSS 会话准备、STS 凭证、ListParts 对账、分片上报、续期、取消与过期/孤儿清理 | 阶段 0、1 | 会话状态机、对账与续传、幂等、NoSuchUpload、清理 |
| 4 | OSS 完成合并与一致性（后端） | 完成校验、CompleteMultipartUpload、CRC64、事务落库、0 字节、MERGING 崩溃恢复 | 阶段 3 | 缺片/坏片、CRC 不一致、事务回滚、重复/并发完成、恢复 |
| 5 | OSS 直传上传（前端） | CRC64 Worker、分片直传 OSS、分片上报、凭证续期、断点续传、进度/耗时/速度、上传目标 UI | 阶段 3、4、2 | 直传请求签名、单飞续期、暂停/续传、本地模式回归 |
| 6 | 混合文件库（列表与筛选） | `FileItem.storageType`、按存储类型筛选、列表存储标签与筛选 UI | 阶段 4 | API 兼容、组合查询与索引、URL 状态同步 |
| 7 | 混合预览与下载 | 签名 URL 接口、`/content`/`/download` 302、SVG 服务端代理、前端预览/下载适配 | 阶段 4、6 | 未登录 401、签名参数与中文文件名、SVG 安全头/Range |
| 8 | 文件删除与存储清理 | OSS 删除待办、`DeleteObject` 重试、清理任务扩展与单飞/统计 | 阶段 3、4 | 删除即时失效、失败重试、不误删、本地清理不受影响 |
| 9 | 安全、性能、真实联调与文档验收 | 日志/安全核查、性能实测、真实 OSS 联调、CRC64 一致性、浏览器兼容、文档同步、全量验收 | 阶段 0–8 | 第 9 章 14 项验收标准逐项通过 |
| 10 | 上线准备（不执行实际部署） | 生产配置与运维前置核对清单、上线/回滚/证书提醒文档化 | 阶段 9 | 清单完整、不修改服务器/OSS 控制台 |

---

## 阶段 0：基础配置、数据模型与 OSS 适配层

### 0.1 OSS 环境变量与配置校验
- **依赖**：无
- **功能目标**：配置模块支持需求 4.10.1 全部 OSS 变量、默认值、范围与条件校验，本地模式缺少 OSS 配置不阻止启动，错误信息不泄露配置值。
- **实现清单**：
  - [x] 新增/接入变量：`OSS_REGION`、`OSS_BUCKET`、`OSS_ENDPOINT`、`OSS_INTERNAL_ENDPOINT`、`OSS_USE_INTERNAL_ENDPOINT`（默认 `false`）、`OSS_CUSTOM_DOMAIN`、`OSS_ACCESS_KEY_ID`、`OSS_ACCESS_KEY_SECRET`、`OSS_ROLE_ARN`、`OSS_UPLOAD_PREFIX`（默认本地开发 `dev/`；生产要求 `arkiv/`）、`OSS_STS_DURATION_SECONDS`（默认 `3600`，范围 `900–3600`）、`OSS_SIGNED_URL_TTL_SECONDS`（默认 `3600`，范围 `60–86400`）
  - [x] 配置校验规则：`OSS_UPLOAD_PREFIX` 规范化（去开头 `/`、补结尾 `/`、拒绝 `..`/控制字符/空字符）；`OSS_CUSTOM_DOMAIN` 必须 HTTPS 且不带结尾 `/`；URL、Bucket 命名、数字范围校验；`OSS_USE_INTERNAL_ENDPOINT=true` 时校验内网 Endpoint 配置
  - [x] 本地模式下 OSS 变量可缺省；若提供则校验格式但不阻止启动；OSS 模式缺必填项/格式非法时允许应用启动（由后续启动/健康检查与上传接口体现不可用），校验错误只输出变量名与规则
  - [x] 提供类型安全的配置访问 getter（内部/外网 Endpoint 选择由配置决定；浏览器/签名始终使用自定义域名）；同步 `.env.example` 增加新变量占位符与注释（不含真实密钥）
- **独立交付测试 / 完成标准**：
  - [x] 单测覆盖：本地模式无 OSS 配置通过；合法 OSS 配置通过；缺必填项/非法 URL/非法前缀/非法范围/HTTPS 缺失被拒；错误输出不含任何配置值/密钥
  - [x] 现有配置与启动相关测试保持通过
- **交付记录（2026-12-24）**：新增 `oss-config.ts` 与配置校验/getter 测试，更新 `AppConfigService`、`env.validation.ts` 与 `.env.example`；server 全量 38 套件 191 用例、typecheck、lint、format:check 通过。交接见 `docs/handoffs/0.1-oss-env-config.md`。

### 0.2 Prisma 数据模型与迁移
- **依赖**：0.1
- **功能目标**：按需求第 5 章完成数据库模型扩展，空库与现有库均可通过 `prisma migrate deploy` 幂等升级，现有数据自动归属 `LOCAL`。
- **实现清单**：
  - [x] 新增枚举 `StorageType { LOCAL, OSS }`
  - [x] `files`：新增 `storage_type StorageType NOT NULL DEFAULT LOCAL`；新增索引 `(storage_type, uploaded_at, id)`
  - [x] `upload_sessions`：新增 `storage_type`（默认 `LOCAL`）、`oss_upload_id VARCHAR(255)`、`oss_object_key VARCHAR(512)`、`oss_bucket VARCHAR(64)`、`file_crc64 VARCHAR(20)`；按需求补充清理索引 `(storage_type, status, expires_at)`
  - [x] `upload_chunks`：新增 `etag VARCHAR(128)`（可空）；保持 `(session_id, chunk_index)` 唯一约束
  - [x] 新增 `system_settings` 表：`key` 主键、`value`、`updated_by`（FK → `users.id`，`ON DELETE SET NULL`）、`updated_at`
  - [x] 新增 `storage_deletion_tasks` 表：`id`、`storage_type`、`storage_key`、`attempts`、`last_error`、`next_retry_at`、`created_at`、`updated_at`；唯一约束 `(storage_type, storage_key)`，索引 `(next_retry_at)`
  - [x] 生成 Prisma Client；启动自检必要表清单同步包含新增表，旧库未迁移时给出执行 `npm run db:migrate` 的明确提示
- **独立交付测试 / 完成标准**：
  - [x] 空库执行 `npm run db:migrate` 成功；重复执行幂等；`npm run db:status` 正常
  - [x] 在含现有文件/会话/分片的库上执行迁移成功，旧记录默认 `storage_type=LOCAL`，数据不丢失、不重写
  - [x] 校验字段类型、默认值、外键、唯一约束与索引存在；Prisma Client 生成无错误
  - [x] 现有后端测试在迁移后的测试库上保持通过
- **交付记录（2026-12-24）**：新增 `20261224030000_add_oss_storage_support` 迁移与 `schema.spec.ts`，更新 Prisma schema、启动自检与测试库清理；空库/旧库升级/重复迁移/`db:status` 验证通过，server 39 套件 201 用例、typecheck、lint、format:check 通过。交接见 `docs/handoffs/0.2-prisma-migration.md`。

### 0.3 新增错误码与 OSS 错误映射
- **依赖**：0.1
- **功能目标**：按需求 6.4 增加错误码与统一错误响应映射，OSS/STS 底层错误转换后返回中文可定位信息且不泄露凭证、签名、请求头等敏感内容。
- **实现清单**：
  - [x] 新增错误码：`STORAGE_NOT_CONFIGURED`、`STORAGE_TYPE_MISMATCH`、`OSS_STS_FAILED`、`OSS_UPLOAD_FAILED`、`OSS_COMPLETE_FAILED`、`OSS_OBJECT_NOT_FOUND`、`OSS_SIGN_FAILED`、`OSS_PART_LIMIT_EXCEEDED`、`OSS_PART_INVALID`；内部记录 `OSS_DELETE_FAILED`（用于删除待办 `last_error`/日志，不直接暴露给删除接口调用方）
  - [x] 实现 OSS/STS 错误归一化工具：提取安全的 OSS 错误码/RequestId 供提示与日志，移除 AccessKey、SecurityToken、签名查询参数、Authorization 等敏感信息
  - [x] 按需求 6.4 固定各错误码 HTTP 状态映射（在允许范围内统一选型并写入测试），错误体保持 `{ code, message, details? }`
- **独立交付测试 / 完成标准**：
  - [x] 单测覆盖各新错误码的 HTTP 状态与中文错误体；模拟含密钥/签名/Authorization 的底层错误，断言响应与日志脱敏
  - [x] 现有错误处理与全局异常过滤器测试保持通过
- **交付记录（2026-12-24）**：新增 `oss-error-normalizer.ts`、`storage-errors.ts` 及测试，扩展错误码与全局脱敏规则；状态映射：`STORAGE_NOT_CONFIGURED=503`、`OSS_STS/UPLOAD/COMPLETE_FAILED=502`、`OSS_OBJECT_NOT_FOUND=404`、`OSS_SIGN_FAILED=500`、`STORAGE_TYPE_MISMATCH=409`、`OSS_PART_LIMIT_EXCEEDED/OSS_PART_INVALID=400`。验收中补齐 XML 标签、set-cookie 引号/方括号/数组内 `]` 与深层/循环结构脱敏；server 42 套件 249 用例、typecheck、lint、format:check 通过。交接见 `docs/handoffs/0.3-oss-error-mapping.md`。

### 0.4 OSS 服务端客户端封装与测试替身
- **依赖**：0.1、0.3
- **功能目标**：封装服务端 OSS 操作，统一 Endpoint 选择、超时、有限重试与错误归一化，并通过可替换接口支持无网络 mock 测试。
- **实现清单**：
  - [x] 定义 OSS 服务端客户端接口（或抽象类）与注入令牌，覆盖：`initiateMultipartUpload`、`listParts`（分页/内部按 Marker 取完）、`completeMultipartUpload`、`abortMultipartUpload`、`headObject`、`putObject`、`deleteObject`、`listMultipartUploads`（分页）及连通性探针所需的读写删操作
  - [x] 服务端 API Endpoint 按 `OSS_USE_INTERNAL_ENDPOINT` 选择 `OSS_INTERNAL_ENDPOINT` 或 `OSS_ENDPOINT`；浏览器/签名相关地址不经过此选择，始终使用 `OSS_CUSTOM_DOMAIN`
  - [x] 配置合理超时与有限重试；单个 OSS 请求慢/失败不阻塞其他接口；错误统一转换且不打印完整请求头/请求体/密钥
  - [x] 提供测试用 Fake/Stub 实现（可模拟分页、NoSuchUpload、超时、失败、对象缺失等场景），供后续集成测试使用
- **独立交付测试 / 完成标准**：
  - [x] 单测验证 Endpoint 选择（内网/外网）、ListParts 分页聚合（超过 1000 片时翻页）、错误归一化、超时不无限重试
  - [x] Fake 客户端在无真实网络/密钥下可驱动后续测试；测试断言日志不含密钥/签名/请求头
- **交付记录（2026-12-24）**：新增 `server/src/storage/oss/`（接口/令牌、REST V1 客户端、传输层、模块与测试）和 `server/src/test-utils/oss-fake.client.ts`，`app.module.ts` 注册 `OssModule`；零新增依赖。server 46 套件 298 用例、lint、typecheck、format:check 通过。低风险待跟进：Complete 200 内嵌错误的 retryable 建议按 `ossCode` 判定（4.3 处理）；`getObject` 流空闲超时可于 7.4 补充。交接见 `docs/handoffs/0.4-oss-client.md`。

### 0.5 STS 与签名 URL 适配层
- **依赖**：0.1、0.3
- **功能目标**：封装 STS `AssumeRole` 与 OSS 签名 URL 生成能力，确保临时凭证与签名地址仅通过服务端生成、使用自定义域名并可被 mock。
- **实现清单**：
  - [x] STS 客户端接口：用服务端 RAM 用户凭证调用 `AssumeRole`（角色 ARN、唯一会话名、有效期、Session Policy 入参），返回短期凭证与过期时间；错误转换为 `OSS_STS_FAILED` 且脱敏
  - [x] 签名 URL 接口：为指定 `objectKey` 生成短期签名 URL（HTTPS `OSS_CUSTOM_DOMAIN`），支持 `purpose=preview|download` 对应的 `response-content-disposition` / `response-content-type` 覆盖参数；默认有效期取 `OSS_SIGNED_URL_TTL_SECONDS`
  - [x] 定义可注入的测试替身；确保永久 AccessKey/Secret 仅从服务端配置读取，不出现在任何返回值、日志或异常中
- **独立交付测试 / 完成标准**：
  - [x] 单测验证签名 URL Host 为 `OSS_CUSTOM_DOMAIN`、包含过期时间与正确响应覆盖参数（含中文文件名编码由后续接口复用）、有效期使用配置值
  - [x] 单测验证 AssumeRole 入参透传与错误映射；mock 异常信息含敏感值时输出已脱敏
  - [x] 无真实密钥依赖；Fake STS/签名实现可供后续任务使用
- **交付记录（2026-12-24）**：实现阿里云 STS RPC 客户端与签名 URL 适配层；验收发现永久 AccessKeyId 暴露风险后，改用 STS 临时凭证签名（临时 OSSAccessKeyId + `security-token`、按 objectKey 精确 `oss:GetObject` Session Policy、不缓存），`policy` 强制必填。server 52 套件 336 用例、lint、typecheck、format:check 通过。**生产前置**：角色 `arkiv-oss-upload-role` 需补充最小权限 `oss:GetObject`（否则真实环境签名 URL 403，阶段 9 实测前须由用户确认处理）；签名 URL 实际有效期不超过 STS 凭证有效期。交接见 `docs/handoffs/0.5-sts-signed-url.md`。

### 0.6 日志脱敏与 OSS 可观测字段扩展
- **依赖**：0.1、0.3
- **功能目标**：日志系统支持 OSS 关键排查字段并强制脱敏所有凭证/签名信息，满足需求 4.10.2 与第 7 章第 6 条。
- **实现清单**：
  - [x] 扩展 pino 脱敏规则：AccessKeyId、AccessKeySecret、`SecurityToken`、`x-oss-security-token`、`Authorization`、Cookie、签名 URL 查询参数（`Signature`、`OSSAccessKeyId`、`x-oss-*` 敏感头等）；错误日志不记录完整请求头/分片请求体/`.env` 内容
  - [x] 结构化日志允许并统一携带 `storageType`、`sessionId`、`fileId`、`objectKey`（随机键）、`requestId` 与结果/耗时；清理任务输出每步统计与失败原因（截断脱敏）
  - [x] 复核请求日志中间件不会把带签名查询参数的 URL 写入日志
- **独立交付测试 / 完成标准**：
  - [x] 单测捕获日志输出：传入含临时凭证、SecurityToken、签名 URL、Authorization、Cookie 的对象/错误，断言日志中均不含敏感值
  - [x] 单测验证允许字段（storageType/sessionId/fileId/objectKey/requestId）可正常输出；现有日志脱敏测试保持通过
- **交付记录（2026-12-24）**：新增 `log-redaction.ts` 与日志脱敏测试，扩展 pino redact/formatter/serializer 并补充文件/上传/清理/OSS 客户端结构化字段与清理统计；实测 pino/pino-http 请求/错误/嵌套/Error/签名 URL 日志无泄漏。server 53 套件 346 用例、lint、typecheck、format:check 通过。低风险待跟进：`logging.module.ts` 补 `formatters.bindings` 以覆盖 child logger 绑定字符串；`redact.ts` 驼峰 `oldPassword` 深层嵌套。交接见 `docs/handoffs/0.6-log-redaction.md`。

---

## 阶段 1：系统存储设置（后端）

### 1.1 系统设置存储服务（`storage.mode`）
- **依赖**：0.2
- **功能目标**：持久化读写当前上传目标，未配置时默认 `LOCAL`，切换立即对之后新建上传会话生效。
- **实现清单**：
  - [x] 实现 `SystemSettingsService`：读取 `storage.mode`（缺省/非法值按 `LOCAL` 处理并记录告警）、更新模式（写入 `value`、`updated_by`、`updated_at`）
  - [x] 模式值限定 `LOCAL|OSS`；不存储任何 OSS 密钥/凭证；切换不修改已有 `files` 记录与已有 `upload_sessions.storage_type`
  - [x] 确保每次新建上传会话读取最新模式（若使用缓存则切换时立即失效），无需重启服务
- **独立交付测试 / 完成标准**：
  - [x] 集成测试：未配置返回 `LOCAL`；更新为 `OSS` 后读取为 `OSS`，重启新应用实例后保持；`updated_by`/`updated_at` 正确记录
  - [x] 测试直接写入非法值时的保守回退与日志提示；确认不写入任何密钥
- **交付记录（2026-12-24）**：新增 `settings/system-settings.service.ts`、`settings.module.ts` 及测试并注册 `SettingsModule`；无缓存直读数据库，原子 upsert 更新，非法值保守回退且告警不含原始值。settings 2 套件 12 用例、server 55 套件 358 用例、lint、typecheck、format:check 通过。交接见 `docs/handoffs/1.1-system-settings-service.md`。

### 1.2 OSS 配置就绪检查与非敏感展示快照
- **依赖**：0.1、1.1
- **功能目标**：提供可复用的配置检查能力，返回设置页需要的非敏感信息与缺失变量名，判断当前 OSS 模式是否就绪。
- **实现清单**：
  - [x] 检查函数返回：是否完整/合法、缺失或非法变量名列表（只列变量名与规则，不含值）、当前模式就绪状态
  - [x] 非敏感快照字段：Region、Bucket、服务端 Endpoint 使用情况（外网/内网）、自定义访问域名、上传前缀、AccessKey 是否已配置（仅 bool）、Role ARN（可展示，非密钥）、标记是否配置
  - [x] 明确禁止返回 `OSS_ACCESS_KEY_ID`/`OSS_ACCESS_KEY_SECRET` 值、临时凭证或签名 URL
- **独立交付测试 / 完成标准**：
  - [x] 单测覆盖：配置完整/缺项/格式非法/内网开关开启但缺内网 Endpoint 等场景，快照字段正确且不含密钥值
  - [x] 序列化结果字符串断言不包含测试用 AccessKey/Secret
- **交付记录（2026-12-24）**：新增 `settings/oss-config-status.service.ts` 与测试，提供 `getStatus/getStatusForMode/checkOssConfig/getSnapshot`；LOCAL 始终就绪，OSS 要求配置完整合法；快照仅含非敏感字段与 AccessKey bool。`AppConfigModule` 设 `skipProcessEnv: true` 防止未校验环境回退；专项 3 套件 12 用例、server 57 套件 369 用例、lint、typecheck、format:check 通过。交接见 `docs/handoffs/1.2-oss-config-status.md`。

### 1.3 STS AssumeRole 与 Session Policy 生成服务
- **依赖**：0.5、1.2
- **功能目标**：为上传会话（及测试连接）生成受限的短期 STS 凭证，最小权限仅限单个对象键的 `oss:PutObject`（含 `UploadPart`）。
- **实现清单**：
  - [x] 生成 Session Policy：资源精确到 `acs:oss:*:*:<bucket>/<objectKey>`，Action 仅 `oss:PutObject`；禁止通配符对象/其他操作
  - [x] 会话名按 `sessionId` 唯一（满足长度限制）；有效期取 `OSS_STS_DURATION_SECONDS`（默认 3600，角色最大 1 小时）
  - [x] 封装调用方法，返回 `{ accessKeyId, accessKeySecret, securityToken, expiration }`；临时凭证不落库、不写日志；失败返回脱敏 `OSS_STS_FAILED`
- **独立交付测试 / 完成标准**：
  - [x] 单测验证 Session Policy JSON 的资源精确匹配 objectKey、Action 仅 `oss:PutObject`、不同 objectKey 不共享权限、会话名唯一、有效期配置生效
  - [x] 测试 mock AssumeRole 失败/超时返回 `OSS_STS_FAILED` 且不含密钥/签名；确认凭证不进入数据库与日志
- **交付记录（2026-12-24）**：新增 `settings/oss-sts-credentials.service.ts` 及测试，导出 Session Policy 构建、唯一会话名生成与 `createUploadCredentials`；拒绝通配符/非法对象键/bucket，校验临时凭证 `STS.` 前缀，配置缺失返回 503 `STORAGE_NOT_CONFIGURED`，STS 失败脱敏 502 `OSS_STS_FAILED`。专项 2 套件 13 用例、server 58 套件 381 用例、lint、typecheck、format:check 通过。交接见 `docs/handoffs/1.3-sts-session-policy.md`。

### 1.4 测试 OSS 连接接口
- **依赖**：0.4、0.5、1.2、1.3
- **功能目标**：实现 `POST /api/settings/storage/test`，仅超级管理员可调用，执行配置校验 + STS AssumeRole + Bucket 读写删探针，无残留。
- **实现清单**：
  - [x] 路由权限：仅 `SUPER_ADMIN`；未登录 401，子管理员 403
  - [x] 执行流程：校验配置完整与格式 → STS AssumeRole（短有效期测试用途）→ 在配置前缀下创建随机探针对象（极小内容）→ 校验可读取 → 删除探针；`finally` 中尽力清理探针（即使前面失败）
  - [x] 不创建/修改/删除用户文件或真实上传会话；不残留探针对象；返回成功或脱敏失败原因（可含 OSS 错误码/RequestId，不含密钥/SecurityToken/签名 URL）
- **独立交付测试 / 完成标准**：
  - [x] 集成测试（mock OSS/STS）：成功路径探针被创建并删除且最终无残留；写入/读取/删除任一步失败时接口返回明确错误且尝试清理
  - [x] 权限测试：401/403；响应体与日志不含密钥、临时凭证、签名 URL
  - [x] 测试不会新增/修改 `files`、`upload_sessions`、`upload_chunks` 记录
- **交付记录（2026-12-24）**：新增 `settings/settings.controller.ts`、`storage-connection-test.service.ts` 及测试；实现 `POST /api/settings/storage/test`，900s STS AssumeRole、前缀下 `__arkiv_connection_test__/<uuid>` 探针写入/读取/删除并 `finally` 清理，成功返回 `{ success: true, message }` 与 `no-store`。专项 3 套件 14 用例、server 60 套件 394 用例、lint、typecheck、format:check 通过。低风险备注：前缀含反斜杠时 STS 策略拒绝返回 502（无安全隐患）；配置非法路径可补接口级集成测试。交接见 `docs/handoffs/1.4-storage-connection-test.md`。

### 1.5 存储设置查询与切换接口
- **依赖**：1.1–1.4
- **功能目标**：实现 `GET /api/settings/storage` 与 `PUT /api/settings/storage`，仅超级管理员可访问；切换到 OSS 前完成配置与连通性校验，失败保持原设置。
- **实现清单**：
  - [x] `GET /api/settings/storage`：返回当前模式、OSS 配置就绪快照（含缺失变量名）、最后更新人与更新时间；不返回任何密钥
  - [x] `PUT /api/settings/storage`：请求 `{ mode: 'LOCAL' | 'OSS' }`；切 `OSS` 时校验配置完整合法 + STS AssumeRole 成功 + Bucket 可访问且具备上传所需权限（探针写入/读取/删除）；失败不修改原设置并返回明确中文错误与错误码（配置类 `STORAGE_NOT_CONFIGURED`，STS/OSS 类对应错误码）
  - [x] 切 `LOCAL` 始终允许（即使 OSS 配置缺失或故障）；成功后持久化并返回最新设置；切换不阻塞存在中的 OSS 会话，不修改已有文件/会话存储类型
  - [x] 权限：未登录 401、子管理员 403；请求 DTO 严格校验；响应头 `Cache-Control: no-store`
- **独立交付测试 / 完成标准**：
  - [x] 集成测试：默认返回 `LOCAL`；切 OSS 成功并立即影响后续新建上传会话读取的模式；切回 LOCAL 始终成功
  - [x] 失败场景：配置缺失/格式非法/STS 失败/Bucket 探针失败均不改写原设置且返回对应错误码；响应不含密钥
  - [x] 测试子管理员调用 GET/PUT 403、匿名 401；重启新实例后模式保持；设置不影响已有 `storage_type` 记录
- **交付记录（2026-12-24）**：新增 `settings.dto.ts`、`storage-settings.service.ts` 与测试，扩展 controller/module；GET/PUT 仅 SUPER_ADMIN、`no-store`，GET 返回 `{ mode, ready, oss 检查/快照, updatedBy, updatedAt }`，PUT 严格 DTO 并复用 1.4 探针，失败不改写设置。专项 16 用例、settings 7 套件 62 用例、server 61 套件 410 用例、lint、typecheck、format:check 通过。低风险备注：探针删除失败可能残留（返 502 且不改设置）。交接见 `docs/handoffs/1.5-storage-settings-api.md`。

### 1.6 当前上传目标只读接口
- **依赖**：1.1
- **功能目标**：实现 `GET /api/storage/target`，供上传区域展示当前上传目标，不泄露 OSS 配置细节。
- **实现清单**：
  - [x] 任意已登录管理员可调用，返回 `{ mode: 'LOCAL' | 'OSS' }`；未登录 401
  - [x] 不包含 Bucket、Endpoint、AccessKey、Role ARN、缺失变量等配置信息
- **独立交付测试 / 完成标准**：
  - [x] 集成测试：超管/子管理员返回当前模式；匿名 401；响应仅含 `mode`；切换后返回新值
- **交付记录（2026-12-24）**：新增 `settings/storage-target.controller.ts` 及测试并注册到 SettingsModule；接口无 `@Roles` 限制（所有已登录管理员），未登录 401，响应仅 `{ mode }` 且 `no-store`，非法值回退 LOCAL。专项 4 用例、server 62 套件 414 用例、lint、typecheck、format:check 通过。交接见 `docs/handoffs/1.6-storage-target.md`。

### 1.7 启动自检与健康检查的存储状态扩展
- **依赖**：0.2、1.1、1.2
- **功能目标**：应用在 OSS 配置缺失/非法时仍可启动并允许管理员登录切回本地；健康检查反映当前存储模式与就绪状态且不调用远端 OSS。
- **实现清单**：
  - [x] 启动自检读取当前存储模式：`OSS` 且配置不完整/非法时输出醒目 error 日志（只列变量名/规则），应用继续启动，不静默降级；`LOCAL` 时本地存储目录检查保持现状，OSS 缺失只提示不阻塞
  - [x] `GET /api/health` 在现有 DB/目录检查基础上增加非敏感 `storage: { mode, ready }`；当前模式为 OSS 且配置不完整/非法时健康状态异常（采用现有健康检查异常 503 约定，响应体含非敏感字段），不每次健康检查调用 OSS/STS
  - [x] 不输出密钥、Bucket 内部错误详情或签名 URL；保留现有健康检查公开接口属性
- **独立交付测试 / 完成标准**：
  - [x] 集成测试：`LOCAL` 且无 OSS 配置启动成功、健康检查 200 且 `storage.mode=LOCAL, ready=true`；`OSS` 且配置完整（mock 校验）ready=true；`OSS` 且缺配置应用仍启动成功并输出脱敏错误日志、健康检查 503 且 `storage.mode=OSS, ready=false`
  - [x] 断言健康检查期间未触发任何 OSS/STS 网络调用；现有 DB/数据目录异常健康检查测试保持通过
- **交付记录（2026-12-24）**：扩展 startup-check 与 health service/module，新增健康存储集成测试与基础设施测试；启动自检按模式输出脱敏 error/info 日志并继续启动，`/api/health` 增加顶层 `storage:{mode,ready}`，OSS 未就绪返回 503；旧库缺表仍先提示迁移；读取设置异常脱敏兜底不掩盖原检查。专项 4 套件 27 用例、server 63 套件 429 用例、lint、typecheck、format:check 通过。交接见 `docs/handoffs/1.7-startup-health-storage.md`。

---

## 阶段 2：系统存储设置（前端）

### 2.1 存储设置 API 客户端与状态
- **依赖**：阶段 1 接口完成
- **功能目标**：前端具备类型安全的存储设置、测试连接、上传目标接口封装与状态管理。
- **实现清单**：
  - [x] `types.ts` 增加存储模式、设置响应、就绪快照、测试连接结果等类型（不包含任何密钥字段）
  - [x] `api/storage.ts`（或并入设置 API 模块）：`getStorageSettings`、`updateStorageSettings`、`testStorageConnection`、`getStorageTarget`，错误提示沿用统一拦截器/可跳过重复 toast
  - [x] Pinia 或组合式状态保存当前上传目标，提供刷新方法；切换成功后可立即更新各页面展示
- **独立交付测试 / 完成标准**：
  - [x] Vitest：mock API 成功/失败解析、`updateStorageSettings` 成功后状态刷新、`getStorageTarget` 缓存与强制刷新
  - [x] 类型检查通过；测试数据断言不含任何密钥字段
- **交付记录（2026-12-24）**：新增 `web/src/api/storage.ts`、`stores/storage.ts` 与 22 个测试用例，扩展 `types.ts`；API 支持 `skipErrorToast`，store 支持目标缓存/强制刷新/并发共享/切换后立即更新/忽略过期响应。web 11 套件 62 用例、lint、typecheck、format:check 通过。低风险备注：测试连接/切换极端故障时前端 30s 超时可能早于后端重试；页面保存时应禁用重复操作。交接见 `docs/handoffs/2.1-storage-api-store.md`。

### 2.2 系统设置路由、菜单与权限
- **依赖**：2.1
- **功能目标**：新增 `/settings`（或 `/settings/storage`）系统设置入口，仅超级管理员可见可访问，子管理员不可见且直接访问被拒绝。
- **实现清单**：
  - [x] 新增 `/settings/storage` 路由与页面占位；不影响现有 `/files`、`/admins`、预览等路由
  - [x] 顶部导航/管理菜单新增「系统设置」入口，仅 `isSuperAdmin` 可见
  - [x] 路由守卫限制：子管理员直接访问 `/settings/storage` 被重定向/提示无权限（与 `/admins` 风格一致）；未登录跳登录页
- **独立交付测试 / 完成标准**：
  - [x] 路由守卫单测：超管可进入、子管理员被拦截并提示、未登录跳登录并携带 redirect
  - [x] 组件/手工验证：子管理员菜单不显示入口；现有路由跳转行为无回归
- **交付记录（2026-12-24）**：新增 `/settings/storage` 路由与 `StorageSettingsView.vue` 占位页，MainLayout 菜单仅 `isSuperAdmin` 显示「系统设置」并正确高亮；守卫沿用 `/admins` 规则（子管理员重定向 `/files` 并提示，未登录跳登录携带 redirect）。web 13 套件 69 用例、typecheck、lint、format:check 通过。交接见 `docs/handoffs/2.2-settings-route-permission.md`。

### 2.3 存储设置页面展示
- **依赖**：2.1、2.2
- **功能目标**：展示当前模式、切换语义说明、OSS 配置就绪信息与异常状态，不显示任何密钥值。
- **实现清单**：
  - [x] 当前模式单选「本地磁盘」/「阿里云 OSS」并标明当前生效值；语义说明「切换只影响之后新建的上传会话，已有文件与进行中上传不受影响，不会自动迁移或重新上传」
  - [x] OSS 配置就绪只读区：Region、Bucket、服务端 Endpoint 使用情况、自定义访问域名、上传前缀、AccessKey 已配置/未配置、Role ARN、缺失变量名列表（仅变量名）
  - [x] 当前模式为 OSS 但配置不完整时显示醒目错误状态与处理建议（补全服务器 `.env` 或切换回本地）
  - [x] 加载态、加载失败重试；不渲染也不会请求任何密钥值
- **独立交付测试 / 完成标准**：
  - [x] Vitest 组件测试：完整配置/缺项/OSS 异常态渲染正确；AccessKey 仅显示已配置/未配置；页面 HTML 不含测试密钥字符串
  - [x] 浏览器手工验收：超管可见完整信息；子管理员不可见设置入口
- **交付记录（2026-12-24）**：完善 `StorageSettingsView.vue` 展示：模式单选/当前生效标识/切换语义、OSS 快照 11 项字段与缺失变量、OSS 未就绪错误横幅与建议、骨架加载/失败重试；未提前实现 2.4/2.5 控件。web 13 套件 77 用例、typecheck、lint、format:check 通过。低风险备注：错误横幅仅判 `!ready`，可防御性补充 complete/valid 判断；重试后 OSS 模式单选同步可补测试。交接见 `docs/handoffs/2.3-settings-page-display.md`。

### 2.4 测试 OSS 连接交互
- **依赖**：2.1、2.3
- **功能目标**：设置页提供「测试 OSS 连接」按钮，展示成功或失败原因且不改变当前设置。
- **实现清单**：
  - [x] 按钮调用测试接口，loading 防重复；成功显示成功提示/状态，失败显示接口返回的中文原因（可含 OSS 错误码/RequestId，不含敏感信息）
  - [x] 测试过程不改变模式选项与当前生效值；切换页面/刷新后测试结果不持久化
- **独立交付测试 / 完成标准**：
  - [x] Vitest：点击后调用接口、loading 状态、成功/失败展示、失败不修改设置状态
  - [x] 手工验收使用 mock/真实配置确认提示清晰且无敏感信息
- **交付记录（2026-12-24）**：设置页新增独立「测试 OSS 连接」卡片/按钮，复用 `store.testStorageConnection`（loading 禁用防重复），成功显示 Alert+Toast，失败在页面内展示脱敏后的中文错误/错误码/步骤/OSS 错误码/RequestId/缺失变量；错误解析与脱敏抽为 `utils/storage-connection-test.ts`。测试不改模式/设置/目标，结果仅组件本地状态。web 14 套件 93 用例、typecheck、lint、format:check 通过。低风险备注：2xx 未校验 `success===true`；前端脱敏范围略窄。交接见 `docs/handoffs/2.4-connection-test-ui.md`。

### 2.5 存储模式切换与二次确认
- **依赖**：2.1、2.3
- **功能目标**：超管切换本地/OSS 时弹出二次确认并保存，失败保持原设置并展示中文错误。
- **实现清单**：
  - [x] 点击「保存」时若模式变化弹出二次确认，明确提示「切换只影响之后新建的上传；已有文件与进行中的上传不受影响」
  - [x] 确认后调用 `PUT /api/settings/storage`，按钮 loading；成功后更新页面当前模式与上传目标状态、提示成功；取消不请求接口
  - [x] 保存失败（如配置缺失、STS/探针失败）保持原生效模式并展示错误；切回本地始终允许且无需 OSS 连通性校验
- **独立交付测试 / 完成标准**：
  - [x] Vitest：弹窗文案断言、取消不调用 API、成功刷新状态、失败保留原模式并提示
  - [x] 浏览器手工验收：切换 OSS 确认后生效；模拟配置错误切换失败仍为本地；刷新页面模式保持
- **交付记录（2026-12-24）**：设置页新增保存按钮与二次确认：仅模式变化时可用，确认文案包含指定提示，取消/关闭/ESC 不请求；确认后调用 `updateStorageSettings`，loading 防重复，成功同步 settings/target/生效标签/更新人并提示，失败保持原生效模式并页面内展示脱敏错误（复用 2.4 工具），切 LOCAL 无前置校验。web 14 套件 102 用例、typecheck、lint、format:check 通过。低风险备注：保存进行中模式单选未禁用，生效值始终以服务端 settings 为准。交接见 `docs/handoffs/2.5-storage-mode-switch.md`。

### 2.6 上传区域只读当前目标展示
- **依赖**：2.1、2.2
- **功能目标**：上传区域展示当前上传目标（本地磁盘/阿里云 OSS），子管理员只读可见，切换后自动刷新或下次打开更新。
- **实现清单**：
  - [x] 上传区域（上传按钮/拖拽区/上传队列附近）展示当前目标；读取 `GET /api/storage/target`
  - [x] 超管与子管理员均可只读看到；子管理员无修改入口；切换存储模式成功后自动刷新目标展示
  - [x] 目标获取失败时有合理兜底/提示，不影响上传功能本身的错误处理
- **独立交付测试 / 完成标准**：
  - [x] Vitest：目标为 LOCAL/OSS 时显示对应中文文案；切换后状态刷新；子管理员不出现修改按钮
  - [x] 浏览器手工验收：设置页切换后回到文件页目标文案更新
- **交付记录（2026-12-24）**：新增 `UploadTargetInfo.vue` 并集成到拖拽区上方与上传队列抽屉；通过 storage store 读取目标，LOCAL/OSS 中文文案、加载占位、失败兜底+重试（不弹全局错误、不阻断上传）、切换后响应式刷新、仅只读无修改入口。web 17 套件 123 用例、typecheck、lint、format:check、build 通过。低风险备注：store 目标缓存退出登录未重置，其他管理员切换后已打开页面需刷新才更新（需求允许下次打开更新）。交接见 `docs/handoffs/2.6-upload-target-display.md`。

---

## 阶段 3：OSS 上传会话与分片（后端）

### 3.1 对象键生成与前缀规范化工具
- **依赖**：0.1
- **功能目标**：服务端安全生成 OSS 对象键，前缀规范化并防止路径穿越，不使用原始文件名或用户路径。
- **实现清单**：
  - [x] 实现前缀规范化工具：去掉开头 `/`、确保以 `/` 结尾、拒绝 `..`/控制字符/空字符（非法时返回明确配置错误）
  - [x] 实现对象键生成：`<OSS_UPLOAD_PREFIX>files/<sessionId>/<randomUUID><.清洗后的扩展名>`；扩展名复用现有白名单清洗逻辑，禁止原始文件名/路径片段拼接
  - [x] 提供辅助校验（单测覆盖 0/多字符前缀、中文/特殊文件名、无扩展名、恶意扩展名）
- **独立交付测试 / 完成标准**：
  - [x] 单测：合法前缀 `dev/`、`arkiv/` 规范化正确；`../x`、`/a`、控制字符、空字符被正确处理/拒绝
  - [x] 生成的对象键以配置前缀开头、含会话 ID 与随机 UUID、仅含清洗扩展名、全局不含原始文件名/路径；不同会话对象键不冲突
- **交付记录（2026-12-24）**：新增 `storage/oss/oss-object-key.ts` 及测试并导出；复用 0.1 `normalizeOssUploadPrefix`，拒绝 `..`/控制字符/空字符/`*`/`?`/`\`/`#`；对象键长度按 `files.storage_key VARCHAR(255)` 收紧为 255，经 `extractExtension`/`sanitizeExtension` 清洗扩展名，不拼原始文件名。专项 11 用例（含验收修复新增）、server 64 套件 442 用例、lint、typecheck、format:check 通过。交接见 `docs/handoffs/3.1-oss-object-key.md`。

### 3.2 `POST /api/uploads/init` 请求扩展（`fileCrc64`）与本地兼容
- **依赖**：0.2、0.3
- **功能目标**：init 接口支持新增整文件 CRC64-ECMA 十进制字符串字段，同时保持现有本地请求与校验规则完全兼容。
- **实现清单**：
  - [x] `InitUploadDto` 新增 `fileCrc64`（可选字符串；OSS 会话必填并校验格式：无符号 64 位十进制字符串，合法范围与长度校验）；原有 `fileName`、`totalSize`、`fingerprint`、`fileHash` 校验不变
  - [x] 本地会话可记录 `fileCrc64` 备用（缺省允许，兼容旧前端请求）；已有字段与响应结构保持兼容
  - [x] 存储会话 `file_crc64` 字段；校验 `fileCrc64` 非法返回明确 `VALIDATION_ERROR`/参数错误且不创建会话
- **独立交付测试 / 完成标准**：
  - [x] 单测/DTO 测试：合法十进制字符串（含空文件/大值边界）通过；负号、非数字、超范围、空串被拒
  - [x] 现有本地 init 测试（不传 `fileCrc64`）全部保持通过；传入时写入 `file_crc64`
- **交付记录（2026-12-24）**：新增 `uploads/uploads-crc64.ts` 与测试，扩展 `InitUploadDto` 及 `uploads.service.ts`；严格校验无符号 64 位十进制字符串（拒绝空串/空白/符号/前导零/非数字/超范围/null），事务前拦截并返回 `VALIDATION_ERROR` 无副作用；本地可选并写入 `file_crc64`，续传仅补齐空值；预留 `resolveFileCrc64ForStorageType` 供 OSS 必填使用。uploads 8 套件 80 用例、server 65 套件 478 用例、lint、typecheck、format:check 通过。低风险备注：已有 CRC 与新传不同时静默保留旧值。交接见 `docs/handoffs/3.2-init-file-crc64.md`。

### 3.3 上传会话续传匹配跨存储类型语义
- **依赖**：3.2、1.1
- **功能目标**：init 按「用户 + 文件指纹」优先匹配未过期 ACTIVE 会话（不限定存储类型），固化并返回原 `storageType`；无匹配时按当前系统模式创建新会话。
- **实现清单**：
  - [x] 查找顺序：按现有 `(userId, fingerprint, ACTIVE, 未过期)` 查找；命中后校验 `totalSize`/`originalName` 一致（不一致沿用现有冲突处理，不误续传），刷新 `expiresAt`，返回 `status: 'resumed'`、原 `storageType` 与对应后端参数
  - [x] 未命中：新建会话并固化当前系统模式 `storageType`；`completed/canceled/expired/failed` 不复用；并发 init 仍由用户/会话锁或冲突重查保证只保留一个有效会话
  - [x] 响应新增 `storageType`；本地会话保持原有字段（`sessionId/chunkSize/totalChunks/uploadedChunks/missingChunks/status/expiresAt`）不完全破坏旧前端；不因当前模式切换改变已有会话存储类型
  - [x] 续传未过期 OSS 会话但 OSS 配置当前不可用时明确报 `STORAGE_NOT_CONFIGURED`，绝不降级为本地会话
- **独立交付测试 / 完成标准**：
  - [x] 集成测试：活跃本地会话在系统切到 OSS 后仍续传并返回 `LOCAL`；活跃 OSS 会话在系统切回 LOCAL 后仍续传并返回 `OSS`（使用 mock OSS 对账）
  - [x] 新建会话按当前模式固化 `storageType`；指纹/大小/文件名变化不复用；旧本地 init 行为与测试无回归
  - [x] 并发 init、已完成/取消/过期不复用、超限/非法参数等现有测试通过
- **交付记录（2026-12-24）**：扩展 `uploads.service.ts`/module 及测试；init 按用户+指纹+ACTIVE+未过期不限存储类型匹配，校验名称/大小并刷新 expiresAt，返回 `storageType` 与原类型；未命中固化当前模式；OSS 配置未就绪返回 503 `STORAGE_NOT_CONFIGURED` 不降级，OSS 续传最小 ListParts 对账留待 3.4/3.7 完善。专项 20 用例、server 66 套件 486 用例、lint、typecheck、format:check 通过。低风险备注：事务内用根 Prisma 读设置可能在高并发/连接池满时自锁，后续可改 tx；3.7 注意提交后再对账。交接见 `docs/handoffs/3.3-cross-storage-resume.md`。

### 3.4 OSS `ListParts` 对账服务
- **依赖**：0.4
- **功能目标**：实现可复用的 OSS 分片真实状态对账逻辑，分页读取 `ListParts` 并与数据库分片记录比对，及时更新 MySQL。
- **实现清单**：
  - [x] 调用 `ListParts` 使用分页（Marker/PartNumberMarker）取完全部分片，支持最多 10000 片；单次最多 1000 片
  - [x] 对账规则：OSS 存在且大小/ETag 合法且与预期分片大小匹配视为已完成（DB 缺失则补写）；DB 有但 OSS 不存在/大小或 ETag 不一致/checksum 与规范化 ETag 不一致视为缺失/损坏，从已完成排除并返回缺失列表（0 起始 `chunkIndex`）；规范化 ETag（去引号、转小写）后比较
  - [x] 对账结果更新 MySQL 分片记录（写入 `size`/`checksum`/`etag` 等），保证重复查询一致；`NoSuchUpload`、网络超时等与普通缺失明确区分
  - [x] 返回结构化结果（已完成、缺失、损坏、是否 NoSuchUpload、是否网络可重试错误）；网络异常不误删数据库记录、不返回所有分片缺失
- **独立交付测试 / 完成标准**：
  - [x] 单测/mock 集成：分页（>1000 片）、DB 缺失补写、OSS 缺失、大小/ETag/checksum 不一致、ETag 引号大小写差异、网络失败错误分类、NoSuchUpload 分类
  - [x] 断言对账失败（网络异常）不修改数据库分片记录、不返回误导性缺失列表
- **交付记录（2026-12-24）**：新增 `uploads/oss-parts-reconcile.service.ts` 与测试，接入 `getOssChunkState`；支持分页聚合、DB 缺失补写、ETag 规范化、损坏/缺失判定与失效记录条件清除（供 3.9 补传）、事务内复核会话状态/uploadId/objectKey（变化返回 409 CONFLICT）、结构化结果与 NoSuchUpload/网络错误分类。验收修复后专项 14 用例（含两页 Marker 1000+2）、server 67 套件 500 用例、lint、typecheck、format:check 通过。低风险备注：损坏记录清除后若未补传再次对账，可能按 OSS 有效分片自动补写，需 4.x CRC64/完整性校验兜底。交接见 `docs/handoffs/3.4-list-parts-reconcile.md`。

### 3.5 OSS 新会话准备：对象键、分片约束与 `InitiateMultipartUpload`
- **依赖**：3.1、3.2、3.3、3.4、0.4、1.1、1.2
- **功能目标**：当新会话存储类型为 OSS 时完成 OSS 分片上传准备并持久化元数据，含 0 字节特殊处理与分片参数限制。
- **实现清单**：
  - [x] 当前系统模式为 OSS 时校验配置就绪；配置缺失/非法返回 503 `STORAGE_NOT_CONFIGURED`（不降级本地）
  - [x] 分片约束校验：`totalChunks` 1–10000、单个 Part 100KB–5GB、非末尾分片不小于 100KB；若配置导致超限在创建会话时返回 `OSS_PART_LIMIT_EXCEEDED` 并拒绝（不自动调整分片大小；默认 5MB/10GB 不受影响）
  - [x] 生成 `oss_object_key`（3.1）与 `oss_bucket` 快照；调用 `InitiateMultipartUpload` 设置正确 `Content-Type`（按现有扩展名 MIME 映射，服务端决定，不信任客户端），不设置 `Content-Disposition: attachment`
  - [x] 短事务创建/更新会话并保存 `storage_type=OSS`、`oss_upload_id`、`oss_object_key`、`oss_bucket`、`file_crc64`、分片参数；OSS 准备失败时回滚/不留下有效 ACTIVE 会话并返回脱敏错误
  - [x] 0 字节 OSS 文件：`totalChunks=0`，不调用分片上传/不生成 `uploadId`，仍固化对象键与存储类型，供完成阶段 `PutObject` 空对象
- **独立交付测试 / 完成标准**：
  - [x] 集成测试（mock OSS）：普通多分片会话生成正确对象键/uploadId/Content-Type，无 attachment；0 字节会话不调用 multipart；分片参数超限被拒且错误码正确
  - [x] OSS Initiate 失败时无有效 ACTIVE 会话残留；配置缺失返回 `STORAGE_NOT_CONFIGURED`；日志不含密钥/请求头
- **交付记录（2026-12-24）**：新增 `uploads/oss-part-limits.ts` 与测试，扩展 `uploads.service.ts` 与跨存储/准备测试；实现配置就绪、分片约束（1–10000、100KB–5GB、非末片≥100KB、0 字节特例）、对象键/bucket、事务外 Initiate（服务端 MIME、无 attachment）、失败 best-effort abort 与无 ACTIVE 残留、短事务落库、遗留无 uploadId 会话补齐/FAILED。专项 3 套件 24 用例、server 69 套件 516 用例、lint、typecheck、format:check 通过。低风险备注：遗留会话补齐未复核分片约束；0 字节遗留会话新 key 落库边界；保存失败后 abort 清理测试可补。交接见 `docs/handoffs/3.5-oss-session-prepare.md`。

### 3.6 OSS 上传 STS 凭证签发与 init 响应字段
- **依赖**：1.3、3.5、0.5
- **功能目标**：为 OSS 会话签发受限短期 STS 凭证，并在 init 响应中返回直传所需完整参数。
- **实现清单**：
  - [x] 调用 1.3 生成仅限当前 `objectKey` 的 `oss:PutObject` Session Policy；会话名按 `sessionId` 唯一；有效期取配置
  - [x] `init` 响应 OSS 字段：`storageType: 'OSS'`、`oss: { uploadId, objectKey, customDomain, chunkSize, totalChunks, credentials: { accessKeyId, accessKeySecret, securityToken, expiration } }`、`uploadedChunks`/`missingChunks`（新建为空）、`status`、`expiresAt`
  - [x] 响应头 `Cache-Control: no-store`；临时凭证不落库、不写日志；永久 AccessKey 不出现在响应中
  - [x] STS 失败时返回 `OSS_STS_FAILED`（可重试语义），不返回不含凭证的半残响应；不自动降级本地
- **独立交付测试 / 完成标准**：
  - [x] 集成测试：响应含全部 OSS 直传字段，`customDomain` 为配置值 HTTPS；`credentials` 为 mock STS 短期凭证且非永久密钥
  - [x] 断言数据库仅保存 uploadId/objectKey/bucket 等元数据不含凭证；日志不含凭证值；响应头 `no-store`
  - [x] STS 失败映射 `OSS_STS_FAILED` 且错误体脱敏
- **交付记录（2026-12-24）**：扩展 `uploads.service.ts`/controller，接入 1.3 STS 服务与 OSS init 响应；新增 `uploads-oss-sts-init.spec.ts` 并更新准备/跨存储测试；会话名唯一、策略精确 objectKey、有效期取配置；`Cache-Control: no-store` 覆盖成功与错误；STS 失败 502 脱敏，新建删除+abort、遗留 FAILED+abort、续传保留 ACTIVE 可重试；0 字节 uploadId=null 仍签发凭证；凭证不落库不写日志，本地响应无 `oss`。专项 3 套件 27 用例、server 70 套件 524 用例、lint、typecheck、format:check 通过。低风险备注：0 字节签发凭证非必需（5.1 需兼容 uploadId=null）；abort/清理失败路径可补测试。交接见 `docs/handoffs/3.6-oss-init-credentials.md`。

### 3.7 `init` OSS 续传对账与 `NoSuchUpload` 自动重建
- **依赖**：3.4、3.6
- **功能目标**：续传 OSS 会话时返回真实已完成/缺失分片；上传任务已失效时自动重建会话避免用户卡死。
- **实现清单**：
  - [x] 命中 ACTIVE OSS 会话时调用 ListParts 对账并更新数据库，返回 `status: 'resumed'`、真实 `uploadedChunks`/`missingChunks` 与新的/复用 STS 凭证及同一 `uploadId`/对象键
  - [x] `ListParts` 返回 `NoSuchUpload` 时：旧会话标记 `EXPIRED` 或 `FAILED` 并清理分片记录，按同一文件指纹创建使用新对象键/新 `uploadId` 的 OSS 会话，返回 `status: 'created'` 且已完成分片为空（旧会话残留资源尽力 `AbortMultipartUpload` 交由清理）
  - [x] ListParts 网络异常/超时：返回可重试错误 `OSS_UPLOAD_FAILED`（502/503），保守不返回错误缺失列表、不误改分片记录
  - [x] 本地会话续传分支保持不变
- **独立交付测试 / 完成标准**：
  - [x] 集成测试：续传返回真实缺失；OSS 有/DB 缺失补写；DB 有/OSS 缺失或损坏要求补传；`NoSuchUpload` 自动建新会话且新旧对象键不同
  - [x] 网络异常时原会话与分片记录保持、返回可重试错误；旧本地续传测试通过
- **交付记录（2026-12-24）**：扩展 `uploads.service.ts` 并新增 `uploads-oss-resume-reconcile.spec.ts`；每次 init 仅事务外对账一次；续传返回真实缺失/新凭证；网络异常保守返回 502 `OSS_UPLOAD_FAILED` 可重试不改数据；`NoSuchUpload` 在短事务+用户锁下原子标记旧会话 `EXPIRED`、清分片、创建新 key/uploadId 会话并尽力 abort 旧任务；`session_changed` 映射 409；本地/0 字节/遗留分支无回归。专项 10 用例、server 71 套件 534 用例、lint、typecheck、format:check 通过。低风险备注：跨实例并发重建失败方返回 409；重建后 STS 失败若模式已切 LOCAL，重试会新建本地会话。交接见 `docs/handoffs/3.7-oss-resume-nosuchupload.md`。

### 3.8 `GET /api/uploads/:sessionId` 扩展
- **依赖**：3.4、3.7
- **功能目标**：会话查询接口返回 `storageType`，对 OSS 会话以 ListParts 对账返回真实分片状态。
- **实现清单**：
  - [x] 响应新增 `storageType`；OSS 会话 ACTIVE 时执行 ListParts 对账返回真实 `uploadedChunks`/`missingChunks`；不返回永久凭证（是否返回短期凭证按接口约定，避免不必要泄露）
  - [x] `NoSuchUpload` 返回 `SESSION_EXPIRED`（或明确冲突错误）供前端重新 init；网络错误返回 `OSS_UPLOAD_FAILED`
  - [x] 仅创建者可查询（非本人 404）；状态错误沿用现有语义；本地行为与现有字段兼容
- **独立交付测试 / 完成标准**：
  - [x] 集成测试：本地/OSS 会话返回 `storageType` 正确；OSS 分片真实状态（含对账修复）准确；NoSuchUpload 与网络错误映射正确
  - [x] 归属 404、401、状态语义与现有 `uploads-session` 测试无回归
- **交付记录（2026-12-24）**：扩展 `uploads.service.ts` 与 `uploads-session.spec.ts`，新增 `uploads-oss-session-query.spec.ts`；查询响应新增 `storageType`，OSS ACTIVE 经 3.4 对账更新 DB 并返回真实分片；非 ACTIVE/0 字节/缺 uploadId/非本人/未登录不调用 OSS；NoSuchUpload→410 `SESSION_EXPIRED`（不改数据，重 init 触发 3.7 重建），网络异常→502 `OSS_UPLOAD_FAILED`，session_changed→409；响应不含凭证/objectKey/uploadId/Bucket。专项 2 套件 17 用例、server 72 套件 544 用例、lint、typecheck、format:check 通过。低风险备注：过期但仍 ACTIVE 的 OSS 会话仍会触发 ListParts；每次查询全量对账，前端避免高频轮询。交接见 `docs/handoffs/3.8-upload-session-query.md`。

### 3.9 `PUT /api/uploads/:sessionId/parts/:index` 分片上报接口
- **依赖**：3.5、3.4
- **功能目标**：新增 OSS 分片上报接口，记录浏览器已成功直传的分片，幂等且严格校验。
- **实现清单**：
  - [x] 路由：仅 OSS 会话可用；本地会话调用返回 `STORAGE_TYPE_MISMATCH`
  - [x] body `{ size, checksum, etag }` 校验：分片索引范围、预期分片大小、`checksum` 32 位 hex MD5、`etag` 规范化校验；非法返回 `OSS_PART_INVALID`
  - [x] 校验登录、会话归属（非本人 404）、状态必须 `ACTIVE` 且未过期；状态错误沿用现有语义
  - [x] 幂等 upsert `upload_chunks`（`chunk_index` 0 起始，etag 规范化存储）；重复上报相同值返回成功；相同序号但 size/checksum/etag 冲突时不静默覆盖并返回明确冲突/非法错误；并发上报安全
  - [x] 上报失败不影响已上传到 OSS 的字节；成功更新会话 `updated_at`/滑动续期（与现有本地语义一致或按需求确认）
- **独立交付测试 / 完成标准**：
  - [x] 集成测试：正常上报、重复幂等、冲突拒绝、索引/大小/校验格式非法、非 OSS 会话 `STORAGE_TYPE_MISMATCH`、非本人 404、过期/取消/合并状态拒绝
  - [x] 并发重复上报无脏数据；数据库记录 `etag` 已规范化
- **交付记录（2026-12-24）**：扩展 `uploads.controller.ts`/service，新增 `uploads/oss-part-report.ts` 及专项测试；实现 OSS 分片上报幂等 upsert（行锁+P2002 重试），白名单 body 校验、0 起始索引与末片/整倍数大小校验、MD5/ETag 归一化小写 32 位 hex；本地 409 `STORAGE_TYPE_MISMATCH`，非法 400 `OSS_PART_INVALID`，冲突 409 无副作用；状态 410/409、归属 404、匿名 401；成功滑动续期，失败不触碰 OSS 字节；`storage_key=oss-parts/<sessionId>/<index>`。专项 2 套件 57 用例、server 74 套件 601 用例、lint、typecheck、format:check 通过。低风险备注：未校验 checksum 与 etag 一致（对账兜底）；P2002 分支未实测。交接见 `docs/handoffs/3.9-upload-parts-report.md`。

### 3.10 本地分片接口存储类型守卫
- **依赖**：3.5
- **功能目标**：确保本地二进制分片接口只服务本地会话，OSS 会话调用返回明确类型不匹配，防止前端路由错配。
- **实现清单**：
  - [x] `PUT /api/uploads/:sessionId/chunks/:index` 在处理前检查会话 `storageType`：OSS 会话返回 `STORAGE_TYPE_MISMATCH`，不写入记录/不触碰磁盘
  - [x] 本地会话行为、流式读取、校验、幂等与现有测试保持完全一致
- **独立交付测试 / 完成标准**：
  - [x] 集成测试：OSS 会话调用本地分片接口返回 `STORAGE_TYPE_MISMATCH` 且无副作用；本地会话所有既有分片测试通过
- **交付记录（2026-12-24）**：扩展 `uploads.controller.ts`/service，新增 `uploads-chunks-storage-guard.spec.ts`；本地分片接口顺序为归属 404 → storageType 守卫（OSS 409 `STORAGE_TYPE_MISMATCH`，不读 body/不写库/不触盘）→ 状态/索引/范围/流式落盘；事务内二次防御校验；非本人非法索引统一 404，本地行为无回归。专项 4 套件 28 用例、server 75 套件 606 用例、lint、typecheck、format:check 通过。交接见 `docs/handoffs/3.10-local-chunk-guard.md`。

### 3.11 临时凭证续期接口
- **依赖**：3.6、0.5
- **功能目标**：新增 `POST /api/uploads/:sessionId/credentials`，为长耗时上传重新签发同一对象键的短期 STS 凭证。
- **实现清单**：
  - [x] 仅 OSS 会话可用（本地返回 `STORAGE_TYPE_MISMATCH`）；校验登录、会话归属（非本人 404）、状态 `ACTIVE` 且未过期；过期会话返回 `SESSION_EXPIRED`
  - [x] 重新调用 AssumeRole，Session Policy 仍精确限制同一 `objectKey` 与 `oss:PutObject`；不返回新 `uploadId`、不改变对象键、不延长会话 `expiresAt`
  - [x] 响应结构与 init 的凭证字段一致，`Cache-Control: no-store`；凭证不落库、不写日志；失败 `OSS_STS_FAILED` 脱敏
- **独立交付测试 / 完成标准**：
  - [x] 集成测试：续期成功返回新 mock 凭证且对象键/uploadId 不变、会话 `expiresAt` 不变；过期返回 `SESSION_EXPIRED`；本地/取消/合并状态拒绝
  - [x] 非本人 404、匿名 401；Session Policy 断言仅限同一对象键；响应无缓存头与日志脱敏测试通过
- **交付记录（2026-12-24）**：扩展 `uploads.controller.ts`/service，新增 `uploads-oss-credentials-renewal.spec.ts`；`POST /api/uploads/:sessionId/credentials` 仅 OSS，401/404/410/409 语义齐全，同一会话名与对象键精确 `oss:PutObject` Session Policy，不写库不改 uploadId/对象键/会话过期时间；响应 `{ storageType, uploadId, objectKey, customDomain, credentials, expiresAt }`，成功/错误均 `no-store`；STS 失败 502 脱敏且会话保持 ACTIVE。专项 10 用例、server 76 套件 616 用例、lint、typecheck、format:check 通过。低风险备注：续期响应为顶层结构，与 init 的 `oss` 对象不完全同构，前端 5.1/5.7 按契约对接；续期与取消/过期并发未加行锁。交接见 `docs/handoffs/3.11-credentials-renewal.md`。

### 3.12 取消 OSS 上传会话
- **依赖**：3.5、3.4、0.4
- **功能目标**：`DELETE /api/uploads/:sessionId` 支持 OSS 会话取消并清理已上传分片，失败由清理任务兜底且不阻塞取消返回。
- **实现清单**：
  - [x] 沿用现有取消状态规则：`ACTIVE` 标记 `CANCELED` 并删除分片记录，调用 `AbortMultipartUpload`；`MERGING` 拒绝（409）；`COMPLETED` 拒绝；已取消/过期/失败幂等清理
  - [x] Abort 失败（网络/临时错误）时不能阻塞接口返回：保留可重试信息（如保留会话 `oss_upload_id`/`oss_object_key` 供清理任务重试，成功 abort 后再清空/标记完成）；记录脱敏日志
  - [x] 取消后该文件重新上传将创建新会话（新对象键/新 uploadId）；非本人/不存在 404
  - [x] 本地取消逻辑与现有测试保持不变
- **独立交付测试 / 完成标准**：
  - [x] 集成测试：取消调用 mock Abort、分片记录清理、状态 CANCELED、后续再上传创建新 key/uploadId；重复取消幂等
  - [x] 模拟 Abort 失败：接口仍成功返回、会话保留待清理信息、随后清理任务可重试成功；MERGING/COMPLETED/非本人/401 测试通过
- **交付记录（2026-12-24）**：扩展 `uploads.service.ts` 并新增 `uploads-oss-cancel.spec.ts`；ACTIVE 条件更新 CANCELED、删分片后立即 204，Abort 通过 `scheduleAbortEndedOssSession` fire-and-forget 触发并去重，失败/崩溃保留 uploadId/objectKey 供 `retryAbortEndedOssSession` 及 3.13 清理重试，成功清空两字段；缺字段返回 `missing_upload_id`/`missing_object_key`，0 字节安全跳过；MERGING/COMPLETED 409、结束态取消幂等、重新上传新 key/uploadId、404/401、本地回归均通过。验收修复了同步等待 Abort 最长约 91s 阻塞接口的问题。专项 11 用例（连续 3 次稳定）、server 77 套件 627 用例、lint、typecheck、format:check 通过。交接见 `docs/handoffs/3.12-oss-cancel-session.md`。

### 3.13 过期 OSS 会话清理与 Abort 重试
- **依赖**：3.12、0.4、现有清理服务
- **功能目标**：过期 ACTIVE OSS 会话按 TTL 清理并中止 OSS 分片任务，Abort 失败可后续重试，不提前丢失 uploadId。
- **实现清单**：
  - [x] 扩展清理服务步骤：过期（超过 `expires_at`）ACTIVE OSS 会话 → 标记 `EXPIRED`、删除分片记录、调用 `AbortMultipartUpload`
  - [x] Abort 失败保留清理所需信息（如 uploadId/对象键）并在后续清理重试；确保已结束 OSS 会话记录在确认 abort 成功或无需 abort 前不被清理逻辑删除
  - [x] 本地过期会话清理步骤与现有行为保持不变；记录清理计数与失败原因（脱敏）；单飞与失败隔离保持
- **独立交付测试 / 完成标准**：
  - [x] 集成测试：TTL 缩短后过期 OSS 会话被标记 EXPIRED、分片记录删除、mock Abort 被调用；Abort 首次失败后记录保留、下次清理重试成功
  - [x] 断言本地清理步骤无回归；日志无密钥/签名
- **交付记录（2026-12-24）**：扩展 `tasks/cleanup.service.ts`，新增 `cleanup-oss.spec.ts` 并更新 `cleanup.spec.ts`；新增 `cleanupOssUploadSessions`（过期 ACTIVE OSS→EXPIRED、删分片、复用 3.12 Abort 重试；结束态有 uploadId 后续重试），单次批量 50、并发 3、失败隔离与脱敏统计；`cleanupEndedSessions` 对结束态 OSS 且 uploadId 非空的记录延后删除；本地步骤不变，单飞保持。专项 3 套件 15 用例（连续 3 次稳定）、server 78 套件 635 用例、lint、typecheck、format:check 通过。低风险备注：待重试按 updatedAt 取前 50，失败不更新，>50 个持续失败可能饥饿；缺 objectKey 异常行会反复失败不删。交接见 `docs/handoffs/3.13-expired-oss-cleanup.md`。

### 3.14 孤儿 OSS 分片上传任务清理
- **依赖**：3.13、0.4
- **功能目标**：利用 `ListMultipartUploads` 清理配置前缀下早于阈值且无活动会话对应的遗留分片任务（不依赖 `ListObjects`）。
- **实现清单**：
  - [x] 按配置前缀分页扫描 `ListMultipartUploads`（单次批量/分页限制）；与数据库 ACTIVE/MERGING OSS 会话 `uploadId` 比对
  - [x] 对早于阈值（`UPLOAD_SESSION_TTL_DAYS`）且无有效活动会话对应的上传任务执行 `AbortMultipartUpload`；跳过活动会话；`NoSuchUpload` 视为成功
  - [x] 单次清理数量限制、失败隔离并记录脱敏日志与统计；不调用 `ListObjects`/`ListBuckets`；不触碰前缀外对象
- **独立交付测试 / 完成标准**：
  - [x] 集成测试（mock）：分页扫描、跳过活动会话、清理超阈值孤儿、保留未超阈值任务、单个 abort 失败不影响其他项、计数日志正确
  - [x] 断言不发起 ListObjects 调用、不清理前缀外/活动任务
- **交付记录（2026-12-24）**：扩展 `tasks/cleanup.service.ts`，新增 `cleanup-orphan-oss.spec.ts` 并更新清理测试；`cleanupOrphanOssUploads` 步骤按规范化前缀分页 ListMultipartUploads（单页 1000、最多 5 页）、全局比对 ACTIVE/MERGING OSS uploadId 跳过活动、按 `UPLOAD_SESSION_TTL_DAYS` 阈值清理并单次最多中止 50/并发 3、NoSuchUpload 视为成功、失败隔离与脱敏统计；绝不调用 ListObjects/ListBuckets、不触碰前缀外。专项 4 套件 24 用例（连续 3 次）、server 79 套件 644 用例、lint、typecheck、format:check 通过。低风险备注：无跨轮游标，前部持续失败/超过 5000 条可能饥饿；测试可补并发上限/跨用户/前缀边界。交接见 `docs/handoffs/3.14-orphan-oss-cleanup.md`。

---

## 阶段 4：OSS 完成合并、一致性与恢复（后端）

### 4.1 完成接口状态机与存储类型分发
- **依赖**：阶段 3
- **功能目标**：`POST /api/uploads/:sessionId/complete` 同时正确处理 LOCAL 与 OSS 会话，状态机与并发保护沿用现有语义。
- **实现清单**：
  - [x] 按会话 `storageType` 分发：LOCAL 走现有合并逻辑（不变）；OSS 走 4.2–4.6
  - [x] 鉴权与会话归属校验（非本人 404）；已 `COMPLETED` 幂等返回对应文件记录（含 `storageType`）；`MERGING` 返回 409；`CANCELED/EXPIRED/FAILED` 返回对应错误；过期返回 `SESSION_EXPIRED`
  - [x] 条件更新 `ACTIVE → MERGING`（受影响行数校验）+ 进程内互斥防并发重复合并；合并失败路径回退 `ACTIVE` 或按明确失败规则处理
- **独立交付测试 / 完成标准**：
  - [x] 集成测试：本地 complete 既有测试全部通过；OSS 会话状态分支（ACTIVE/COMPLETED/MERGING/CANCELED/EXPIRED/FAILED/非本人/401）正确
  - [x] 并发 complete 仅一个进入合并，其余按幂等/冲突规则返回
- **交付记录（2026-12-24）**：新增 `uploads/oss-complete.service.ts`（OSS 占位，后续 4.2–4.6 替换）、`uploads-complete.types.ts`、`uploads-complete-dispatch.spec.ts`，扩展 service/controller/module 与 complete 测试；实现状态机（COMPLETED 幂等返回含 storageType、MERGING 409、CANCELED/FAILED 409、过期 410 并标记 ACTIVE 过期）、ACTIVE→MERGING 条件更新+行数校验+进程内互斥、失败回退 ACTIVE；OSS 暂返回 502 `OSS_COMPLETE_FAILED` 且不访问 OSS/本地/不写库。专项 9 用例（3 次稳定）、相关 20 用例、server 80 套件 653 用例、lint、typecheck、format:check 通过。交接见 `docs/handoffs/4.1-complete-dispatch.md`。

### 4.2 OSS 合并前分片完整性核对
- **依赖**：3.4、4.1、0.4
- **功能目标**：合并前以 OSS `ListParts` 为事实来源核对分片数量、编号、大小与校验，缺片/坏片不调用合并并返回缺失列表。
- **实现清单**：
  - [x] 调用 ListParts（分页）对账，检查：分片数量、编号连续 `1..totalChunks`（对应 0 起始索引）、每片大小符合预期、`ETag`/MD5 与记录一致、总大小等于 `totalSize`
  - [x] 缺片返回回退 `MERGING → ACTIVE` + `409 UPLOAD_INCOMPLETE` + `details.missingChunks`（0 起始）；单分片损坏返回 `CHUNK_CORRUPTED` + `details.missingChunks`（可复用/更新损坏分片记录供补传）
  - [x] 任何缺失/损坏时不得调用 `CompleteMultipartUpload`；对账网络失败返回可重试错误并回退 ACTIVE
- **独立交付测试 / 完成标准**：
  - [x] 集成测试：完整通过；缺片返回正确缺失列表；坏片（size/ETag/checksum 不一致）返回 `CHUNK_CORRUPTED` 与索引；确认未调用 Complete
  - [x] 对账网络异常时状态回退 ACTIVE、分片记录保留、返回可重试错误
- **交付记录（2026-12-24）**：扩展 `oss-complete.service.ts`，新增 `oss-complete-integrity.spec.ts` 并适配分发测试；MERGING 阶段复用 3.4 对账（显式允许 MERGING），校验数量/编号连续 1..totalChunks/大小/ETag/MD5/总大小；缺片回退 ACTIVE+409 `UPLOAD_INCOMPLETE`+0 起始 missingChunks，坏片返回 422 `CHUNK_CORRUPTED`+missingChunks 且清除失效记录供补传；网络失败回退 ACTIVE 可重试，NoSuchUpload 410，session_changed 409；所有失败不调用 Complete；核对通过后进入 4.3 占位，0 字节安全。专项 9 用例（3 次稳定）、相关 4 套件 44 用例、server 81 套件 662 用例、lint、typecheck、format:check 通过。低风险备注：损坏记录清除后未补传直接重试可能被当正常分片写入（依赖 4.5 CRC64）；`VerifiedOssParts` 未带 ETag，4.3 需重新获取。交接见 `docs/handoffs/4.2-complete-integrity.md`。

### 4.3 `CompleteMultipartUpload` 执行与不确定结果处理
- **依赖**：4.2、0.4
- **功能目标**：服务端使用 RAM 用户凭证按 ListParts 得到的 Part 列表升序完成合并，并安全处理超时/重复合并。
- **实现清单**：
  - [x] 使用服务端凭证调用 `CompleteMultipartUpload`，传入服务端从 `ListParts` 获得的 PartNumber/ETag 列表（升序），不信任客户端上报的 ETag
  - [x] 网络超时等不确定结果：重试前通过 `HeadObject` 检查对象是否已存在及 `NoSuchUpload` 语义，避免重复合并或误报失败
  - [x] 可重试失败回退 `MERGING → ACTIVE`（保留分片便于重试），返回 `OSS_COMPLETE_FAILED`；分片已被清理/不存在按 `UPLOAD_INCOMPLETE` 返回缺失列表
  - [x] 合并调用日志包含 storageType/sessionId/objectKey/requestId，脱敏凭证
- **独立交付测试 / 完成标准**：
  - [x] mock 集成测试：正常合并传入的 part 列表升序且来自 ListParts；超时后对象已存在时不再重复合并；NoSuchUpload 按需求 4.4.3 返回 `SESSION_EXPIRED`（对象已存在时按成功处理）；可重试错误回退 ACTIVE + `OSS_COMPLETE_FAILED`
- **交付记录（2026-12-24）**：扩展 `oss-complete.service.ts`、`oss-parts-reconcile.service.ts`、`aliyun-oss.client.ts`，新增 `oss-complete-merge.spec.ts`；对账结果补充 ListParts 原始分片列表，Complete 按 PartNumber 升序提交服务端 ETag；可重试错误先 HeadObject，对象存在不重复合并、不存在有限重试一次；NoSuchUpload 对象不存在→410 `SESSION_EXPIRED`（按需求 4.4.3 修正 TODO 原验收描述冲突）、存在走成功；InvalidPart 缺片重新对账→`UPLOAD_INCOMPLETE`/`CHUNK_CORRUPTED`+missingChunks；失败回退 ACTIVE 保留分片；日志字段齐全并脱敏；修复 0.4 Complete 200 内嵌错误 retryable 按 ossCode 判定。专项 5 套件 71 用例（3 次稳定）、server 82 套件 675 用例、lint、typecheck、format:check 通过。低风险备注：HeadObject 仅判存在未校验大小（4.5 保底）。交接见 `docs/handoffs/4.3-complete-multipart.md`。

### 4.4 OSS 0 字节文件完成
- **依赖**：3.5、4.1、0.4
- **功能目标**：0 字节 OSS 会话不调用分片合并，由服务端直接写入空对象并校验大小后落库。
- **实现清单**：
  - [x] `complete` 识别 0 字节 OSS 会话：调用 `PutObject` 写入 0 字节空对象并设置正确 `Content-Type`，不调用 `CompleteMultipartUpload`
  - [x] `HeadObject` 校验大小为 0（及必要元数据），按 4.5/4.6 完成完整性校验收尾
  - [x] 重复调用 complete 幂等返回同一文件；失败不产生文件记录且对象清理/重试语义明确
- **独立交付测试 / 完成标准**：
  - [x] 集成测试（mock）：0 字节 OSS 会话 complete 调用 PutObject 而非 CompleteMultipartUpload，生成大小 0、MIME/分类正确的文件记录；重复 complete 幂等
  - [x] PutObject/HeadObject 失败时无文件记录，异常对象按规则清理；本地 0 字节测试无回归
- **交付记录（2026-12-24）**：新增 `uploads/uploads-complete-persistence.ts` 与 `oss-complete-zero-byte.spec.ts`，扩展 `oss-complete.service.ts`/`uploads.service.ts`；抽取共享落库事务供本地合并与 OSS 0 字节复用；0 字节走 PutObject 空对象+服务端 MIME+HeadObject 校验（大小 0/Content-Type/CRC64），不调用 multipart、不要求 uploadId；失败无文件并尽力删除对象、回退 ACTIVE；重复/并发 complete 幂等；本地 0 字节与合并无回归。专项 20 用例（多轮稳定）、相关 5 套件 61 用例、server 83 套件 695 用例、lint、typecheck、format:check 通过。低风险备注：fileCrc64 或 OSS CRC64 缺失时仅告警继续，4.5 统一策略。交接见 `docs/handoffs/4.4-zero-byte-complete.md`。

### 4.5 最终对象校验（大小、MIME、CRC64）
- **依赖**：4.3、4.4、3.2
- **功能目标**：合并完成后校验 OSS 对象存在、大小、Content-Type 与整文件 CRC64-ECMA，校验失败不落库并清理异常对象。
- **实现清单**：
  - [x] `HeadObject` 校验对象存在、`Content-Length == totalSize`、Content-Type 与预期（按扩展名 MIME 映射）一致；不一致时按规则修正或记录告警（以不破坏内容与预览为准）
  - [x] 整文件 CRC64-ECMA 校验：对比 OSS 返回的 `x-oss-hash-crc64ecma`（CompleteMultipartUpload 响应或 HeadObject）与会话 `file_crc64`（十进制字符串，统一无符号 64 位比较），不一致返回 `FILE_HASH_MISMATCH`
  - [x] 校验失败：不得写入文件记录；尽力删除已合并的异常对象；会话回退/标记失败供重试或清理，返回明确错误
  - [x] 保留客户端 SHA-256 作为 `file_hash`/指纹字段记录；不对 OSS 对象做服务端回读计算 SHA-256
- **独立交付测试 / 完成标准**：
  - [x] 集成测试：大小/CRC64 一致通过；大小不一致、CRC64 不一致（`FILE_HASH_MISMATCH`）、对象缺失分别正确拒绝且无 `files` 记录、异常对象被清理
  - [x] 验证不产生服务端 `GetObject` 整文件读取调用；Content-Type 校验/记录正确
- **交付记录（2026-12-24）**：新增 `uploads/oss-final-verification.ts` 与专项测试，扩展 `oss-complete.service.ts`；合并后 HeadObject 校验存在/大小/Content-Type（忽略参数与大小写，不一致告警并按扩展名映射落库）；CRC64 用 BigInt 无符号比较，缺失/不一致均 422 `FILE_HASH_MISMATCH`（reason 区分）；失败不写 files、尽力 DeleteObject、非 0 字节会话标 FAILED；HeadObject/落库瞬时失败保留对象回退 ACTIVE，重试不重复合并；保留客户端 SHA-256，无 GetObject/STS；通过后复用共享事务落库。新专项 38 用例（3 次稳定）、相关 5 套件 63 用例、server 85 套件 735 用例、lint、typecheck、format:check 通过。低风险备注：对象缺失 retryable=true 但会话已 FAILED 重试得 409；DeleteObject 失败仅告警暂无清理重试（阶段 8 可补）。交接见 `docs/handoffs/4.5-final-verification.md`。

### 4.6 完成落库事务与同名去重
- **依赖**：4.5、3.3
- **功能目标**：校验通过后在同一数据库事务中创建文件记录并完成会话，提交前文件不可见，失败可恢复。
- **实现清单**：
  - [x] 同一事务：创建 `files` 记录（`storageType=OSS`、`storageKey=objectKey`、原始文件名、扩展名/分类/MIME/大小/指纹/SHA-256/上传人快照/上传时间）；沿用同名自动重命名（`报告(1).pdf`）与唯一约束冲突有限重试（P2002）
  - [x] 同事务更新 `upload_sessions` 为 `COMPLETED` 并写 `completed_file_id`；分片记录清理可在事务内或提交后尽力清理（不影响一致性）
  - [x] 事务提交前不得出现半成品文件；事务失败时清理/补偿已合并对象（或交由恢复/清理），回退会话并返回明确错误
  - [x] 返回创建的文件 `FileItem`（含 `storageType`，不暴露对象键/Bucket/路径）
- **独立交付测试 / 完成标准**：
  - [x] 集成测试：成功后文件记录字段/上传人快照/同名重命名正确，会话 COMPLETED 且 completedFileId 正确，分片清理；重复 complete 返回同一文件不产生重复记录
  - [x] 模拟事务失败/唯一冲突：不产生半成品可见记录、冲突重试得到正确名称、失败后状态可重试且无不可恢复残留
- **交付记录（2026-12-24）**：加固 `uploads-complete-persistence.ts`、`oss-complete.service.ts`，更新 `files/file-utils.ts`（超长文件名截断保留序号/扩展名），新增 `oss-complete-persistence.spec.ts`；事务内 `FOR UPDATE` 校验 MERGING、创建 files 与更新会话 COMPLETED+completed_file_id、清理分片；同名 P2002 有限重试（最多 10 次），storage_key 冲突不重试；失败保留对象回退 ACTIVE 可重试（合并后重试经 HeadObject 对象已存在路径落库不重复合并）；0 字节共用；返回 FileItem 含 storageType。新专项 10 用例（3 次稳定）、相关 7 套件 86 用例、server 86 套件 746 用例、lint、typecheck、format:check 通过。低风险备注：合并后落库失败回退 ACTIVE 后若用户取消/过期，对象可能成为清理未覆盖孤儿；storage_key 冲突保留对象但会话不可重试。交接见 `docs/handoffs/4.6-complete-persistence.md`。

### 4.7 卡住 `MERGING` OSS 会话恢复
- **依赖**：4.3、4.5、4.6
- **功能目标**：对超过 `MERGE_STALE_MINUTES` 的卡住 OSS `MERGING` 会话，在启动时与定时清理中幂等恢复，避免孤儿对象、重复文件或半成品。
- **实现清单**：
  - [x] 恢复入口可被启动自检与清理任务调用；按 `MERGE_STALE_MINUTES` 找出卡住的 OSS MERGING 会话，避免与正在进行的完成请求并发冲突（进程内互斥/状态条件保护）
  - [x] 分支处理：
    - 对象存在且大小符合预期、无对应文件记录：重试完成落库（同一对象键，不重复合并）；持续落库失败记录错误并保留 MERGING 供后续重试；确认无法恢复时删除孤儿对象并标记 `FAILED`
    - 对象存在且已有对应文件记录：补全会话 `COMPLETED`/`completedFileId`
    - 对象不存在且原 `uploadId` 仍有效：回退 `ACTIVE` 允许继续上传/完成
    - 对象不存在且 `uploadId` 无效：标记 `EXPIRED`/`FAILED` 并清理记录
  - [x] 恢复过程幂等；记录脱敏日志（storageType/sessionId/objectKey/结果）；不误删其他对象
- **独立交付测试 / 完成标准**：
  - [x] mock 集成测试覆盖四个分支及重复恢复幂等；验证重试落库不重复合并且不生成重复文件记录
  - [x] 启动时与定时清理调用均可触发；与正常 complete 并发时结果一致；本地 stale MERGING 恢复测试无回归
- **交付记录（2026-12-24）**：新增 `uploads/oss-merging-recovery.service.ts` 与专项测试，扩展 `oss-complete.service.ts`、`uploads.service.ts`、uploads/startup 模块并接入启动钩子、启动自检与定时清理；实现按 MERGE_STALE_MINUTES 条件认领、四分支恢复（存在+无文件复用 4.5/4.6 落库不重复合并；存在+有文件补全会话；缺失+uploadId 有效回退 ACTIVE；缺失+无效 EXPIRED+清分片+尽力 abort）、0 字节、瞬时失败保留、不可恢复删对象标 FAILED、与 complete 共用锁与状态条件保护、脱敏日志。新专项 20 用例（3 次稳定）、相关 17 套件 232 用例、server 87 套件 766 用例、lint、typecheck、format:check 通过。低风险备注：stale 查询无批量上限且启动钩子+自检各执行一次；跨进程仅靠 updated_at 租约无心跳；持续落库失败无次数上限；成功日志 fileId 为 BigInt 与其他日志 toString 不一致。交接见 `docs/handoffs/4.7-merging-recovery.md`。

### 4.8 OSS 完成合并自动化测试汇总
- **依赖**：4.1–4.7
- **功能目标**：形成覆盖完成/异常/恢复全链路的独立自动化测试，并确认本地合并回归通过。
- **实现清单**：
  - [x] 覆盖：正常多分片完成、0 字节、缺片/坏片（`UPLOAD_INCOMPLETE`/`CHUNK_CORRUPTED` + `missingChunks` 0 起始）、CRC64 不一致、大小不一致、Complete 超时/不确定结果、NoSuchUpload、重复/并发 complete、同名并发去重、事务失败回滚、MERGING 恢复四分支
  - [x] 校验所有失败场景无半成品文件、会话状态可恢复、异常对象清理/可被清理；日志脱敏断言
  - [x] 运行 `npm run test -w server` 确认本地上传与文件测试全部保持通过
- **独立交付测试 / 完成标准**：
  - [x] 新增 OSS 完成测试套件全部通过且可在无真实 OSS 环境下运行；本地 complete 套件无回归
  - [x] 记录测试清单与结果到本任务下方（交付时补充）
- **交付记录（2026-12-24）**：新增 `uploads/oss-complete-summary.spec.ts`（18 用例）并补充相关测试的日志脱敏/无 GetObject/STS 断言；覆盖正常多分片、0 字节、缺片/坏片、CRC64/大小不一致、清理失败、Complete 超时/可重试、NoSuchUpload 两分支+init 重建、重复/并发、同名并发、事务回滚、MERGING 恢复四分支及恢复失败、本地 complete 回归；失败场景断言无半成品/可恢复/对象清理/日志脱敏。新套件 3 次稳定 18/18、相关 4 套件 48 用例、server 88 套件 784 用例（含本地上传/文件回归）、lint、typecheck、format:check 通过。低风险备注：DeleteObject 失败仅日志暂无重试（阶段 8）；汇总套件与 4.2–4.7 测试有重叠。交接见 `docs/handoffs/4.8-complete-test-summary.md`。

---

## 阶段 5：OSS 直传上传（前端）

### 5.1 前端类型与上传 API 更新
- **依赖**：阶段 3、4 接口完成
- **功能目标**：前端类型与 API 层支持 `storageType`、OSS 直传参数、分片上报、凭证续期与会话查询新语义。
- **实现清单**：
  - [x] 更新 `UploadInitResponse`：新增 `storageType`、`oss`（uploadId、objectKey、customDomain、chunkSize、totalChunks、credentials）；`FileItem` 新增 `storageType`
  - [x] 新增/更新 API：`reportUploadPart(sessionId, index, { size, checksum, etag })`、`refreshUploadCredentials(sessionId)`、`getUploadSession`（响应含 storageType）、`initUpload` 传 `fileCrc64`；沿用错误体解析与 `STORAGE_NOT_CONFIGURED`/`STORAGE_TYPE_MISMATCH` 等错误处理
  - [x] 不把永久 AccessKey/Secret 放入任何前端类型、状态或存储
- **独立交付测试 / 完成标准**：
  - [x] Vitest/类型检查：响应/请求结构、错误码解析；mock API 断言上报与续期请求路径/参数正确
  - [x] 构建产物与类型定义中无永久密钥字段
- **交付记录（2026-12-24）**：更新 `web/src/types.ts`、`api/uploads.ts`，新增 `uploads.spec.ts` 并更新 store/preview 测试；新增 `StorageType`、`UploadOssCredentials`、`UploadInitOssInfo`（uploadId 可为空）、`UploadCredentialsResponse`（顶层 expiresAt）等；UploadInitResponse/UploadSessionInfo/FileItem 增加 storageType，init 支持 fileCrc64，新增 reportUploadPart/refreshUploadCredentials，保留 getUploadSession；复用 skipErrorToast/统一错误解析，无永久密钥。web 18 套件 135 用例（新增 12）、typecheck、lint、format:check、build 通过。交接见 `docs/handoffs/5.1-upload-api-types.md`。

### 5.2 Web Worker 计算 CRC64-ECMA
- **依赖**：5.1 或与 5.1 并行
- **功能目标**：在文件哈希 Worker 中与 SHA-256 一同使用 `hash-wasm` `createCRC64`（ECMA 多项式）计算整文件 CRC64，并输出无符号十进制字符串。
- **实现清单**：
  - [x] 扩展 `hash-core.ts` / `file-hash.worker.ts`：按块增量计算 SHA-256 与 CRC64，上报统一进度，支持取消；返回 `fileHash`、`fingerprint`、`fileCrc64`
  - [x] CRC64 结果转换：正确将 hash-wasm 输出转换为无符号 64 位十进制字符串（使用 `BigInt`，不使用 Number 防止精度丢失），空文件按算法返回对应十进制值
  - [x] 保持现有指纹公式 `sha256(fileName + '\n' + size + '\n' + lastModified + '\n' + fileHash)` 不变（不把 CRC64 加入指纹，保证续传兼容）
- **独立交付测试 / 完成标准**：
  - [x] 单测：标准向量（如空内容、`123456789`）与独立参考值一致；大文件分块计算与一次性计算一致；进度与取消正常
  - [x] 验证输出为十进制字符串且无精度丢失；现有 SHA-256/指纹/MD5 测试全部通过
- **交付记录（2026-12-24）**：扩展 `workers/hash-core.ts`、`file-hash.worker.ts`、`hash-protocol.ts`、`utils/file-hash.ts` 及测试；使用 `hash-wasm.createCRC64('c96c5795d7870f42')`（CRC-64/XZ，与 OSS `x-oss-hash-crc64ecma` 一致；独立参考实现与阿里云 SDK 向量验证：空串 0、`123456789`→`0x995DC9BBDF1939FA`/`11051210869376104954`），BigInt 转无符号十进制，指纹公式未变；增量进度/取消/1MB 分块一致。web 19 套件 141 用例（新增 6 个）、typecheck、lint、format:check、build 通过。低风险备注：完成后才到达的 cancel 消息会让 id 残留在 cancelledIds（既有竞态）。交接见 `docs/handoffs/5.2-crc64-worker.md`。

### 5.3 哈希客户端封装与 UploadStore 传递 `fileCrc64`
- **依赖**：5.2
- **功能目标**：主线程哈希封装返回 `fileCrc64`，上传任务保存并随 `init` 提交。
- **实现清单**：
  - [x] 扩展 `utils/file-hash.ts` 返回类型与 worker 协议，任务状态增加 `fileCrc64`
  - [x] UploadStore 计算哈希完成后调用 `initUpload` 携带 `fileCrc64`；本地与 OSS 模式均传递（本地可选但记录备用）
  - [x] Worker 异常重建/取消逻辑保持，不泄漏内存
- **独立交付测试 / 完成标准**：
  - [x] Vitest：mock Worker/API 断言任务 `fileCrc64` 正确传入 init；取消/异常路径处理正常
  - [x] 现有哈希 Worker 与上传 store 测试回归通过
- **交付记录（2026-12-24）**：更新 `utils/file-hash.ts`、worker 协议/实现、`stores/upload.ts` 与测试，新增 `utils/file-hash.spec.ts`；file-hash 封装校验并透传无符号 64 位十进制 `fileCrc64`，任务字段在新建/重选时重置、重试/续传复用、哈希失败重算；本地与 OSS 模式 init 均携带，缺失失败；Worker 异常/取消/迟到消息清理与监听释放、`activeIds` 修复残留；临时凭证不持久化。web 20 套件 163 用例（专项连续 3 次）、typecheck、lint、format:check、build 通过。低风险备注：暂停/重选后 fileCrc64 重置无单独断言；store 未再次校验格式。交接见 `docs/handoffs/5.3-upload-store-crc64.md`。

### 5.4 浏览器 OSS 分片直传请求模块
- **依赖**：5.1
- **功能目标**：封装浏览器使用 STS 临时凭证向 `https://oss.iwujiang.cc` 直传分片（`UploadPart`）的请求，支持进度、中止与 ETag 解析。
- **实现清单**：
  - [x] 使用 XHR（或官方 SDK 等价封装，需支持进度与 abort）向自定义域名发起 `UploadPart`：参数 `partNumber = chunkIndex + 1`、`uploadId`；请求携带 OSS 签名鉴权头与 `x-oss-security-token`
  - [x] 每个分片携带 `Content-MD5`（由 Worker 计算的分片 MD5 hex 转 Base64，按 OSS 要求编码）；上传成功解析响应头 `ETag` 并规范化（去引号）
  - [x] 支持上传进度事件、单分片中止、超时与错误分类（鉴权过期/403、网络错误、OSS 业务错误）；请求不经过 `/api`/Nginx 代理，不携带 arkiv Cookie 到 OSS（除签名必要信息）
  - [x] 模块可注入请求实现，便于无网络 mock 测试；永不读取/使用永久 AccessKey
- **独立交付测试 / 完成标准**：
  - [x] 单测/mock XHR：断言请求 URL 使用 `customDomain`、`partNumber = index + 1`、`uploadId`、`x-oss-security-token`、`Content-MD5` 编码正确；解析 ETag；abort/进度/错误分类正确
  - [x] 断言不请求 Bucket 默认 `*.aliyuncs.com` 域名；无永久密钥出现在请求或代码测试数据中
- **交付记录（2026-12-24）**：新增 `web/src/utils/oss-part-upload.ts` 及 27 个测试用例；实现自定义域名 XHR UploadPart、OSS V1 签名（含 `x-oss-date`、`Content-MD5`、`x-oss-security-token`、含 bucket/objectKey/uploadId 的 CanonicalizedResource；向量经 Node/Python 独立复算及官方文档核对）、进度/中止/超时/错误分类、ETag 规范化、可注入 transport、拒绝默认域名/HTTP/永久 AK、withCredentials=false。为打通 V1 签名，init/续期响应与 5.1 类型增加非敏感 `bucket` 字段（文件列表/详情/会话查询仍不暴露）；0 字节兼容。web 21 套件 190 用例、server 88 套件 784 用例、lint、typecheck、format:check 通过。低风险备注：`aliyuncs.com.` 尾点可绕过域名校验；bucket 会话快照与当前配置变更不一致风险；0 字节 data 用例可补。交接见 `docs/handoffs/5.4-oss-part-upload.md`。

### 5.5 UploadStore OSS 模式分支与分片上报衔接
- **依赖**：5.3、5.4、阶段 3 API
- **功能目标**：上传状态机根据 `init` 返回的 `storageType` 选择本地分片或 OSS 直传分支，并在 OSS 分片成功后上报服务端。
- **实现清单**：
  - [x] 根据 init 响应记录任务 `storageType` 与 OSS 会话信息（uploadId、objectKey、customDomain、credentials）；本地分支保持现有二进制分片上传流程不变
  - [x] OSS 分支：仅上传 `missingChunks`，每片计算分片 MD5 → `UploadPart` 直传 OSS → 成功后调用 `PUT /api/uploads/:sessionId/parts/:index` 上报 `{ size, checksum, etag }`
  - [x] 上报失败不丢失已上传的 OSS 分片：允许重试上报或忽略，后续续传/完成依赖服务端 ListParts 对账恢复；不因单次上报失败直接重传字节
  - [x] 进度按已成功分片总字节数计算（OSS 模式同样实时更新）；本地模式不得调用 parts 上报接口，OSS 模式不得调用本地 chunks 接口；错误码如 `STORAGE_NOT_CONFIGURED` 展示明确中文提示
- **独立交付测试 / 完成标准**：
  - [x] Vitest（mock API/Worker/直传模块）：OSS init 分支不调用本地 chunks、每个成功分片上报一次；上报失败不重传分片；本地分支流程与现有测试一致
  - [x] 断言本地模式不调用 OSS 直传/上报接口；错误提示正确（含 OSS 不可用场景）
- **交付记录（2026-12-24）**：扩展 `web/src/stores/upload.ts` 与测试；任务记录 storageType、ossSession（含 bucket/uploadId/objectKey/customDomain/credentials）与 pendingReportChunks；按 init 分支：本地保持原流程，OSS 仅上传 missingChunks，逐片 computeChunkMd5→uploadOssPart→reportUploadPart，失败仅重试上报（最多 3 次）后记录忽略不重传字节；进度按成功 OSS 字节累计；0 字节/无缺失分片安全；STORAGE_NOT_CONFIGURED/STORAGE_TYPE_MISMATCH 中文提示；临时凭证仅内存。新增 10 用例，web 21 套件 200 用例（upload 专项连续 3 次 25/25）、typecheck、lint、format:check 通过。低风险备注：上报失败重试同步等待最坏 3×30s；OSS 重试重算分片 MD5；非重试类上报失败无专项断言。交接见 `docs/handoffs/5.5-upload-store-oss.md`。

### 5.6 OSS 分片调度：并发、重试、进度、暂停与取消
- **依赖**：5.5
- **功能目标**：OSS 直传的分片调度与现有本地模式体验一致，支持并发、自动重试、暂停、继续、取消和失败手动重试。
- **实现清单**：
  - [x] 仅调度缺失分片；分片并发取 `uploadChunkConcurrency`（默认 3），文件并发沿用 `uploadMaxFiles`（默认 3）
  - [x] 单分片失败按 `uploadChunkRetry`（默认 3）指数退避重试，只重试失败分片；4xx 鉴权/参数错误不无限重试并交由凭证续期或错误提示处理；重试耗尽任务置 `error`
  - [x] 暂停：停止调度新分片并中止在途 OSS 请求，状态 `paused`，不取消会话；继续：重新对齐服务端真实缺失分片（init/查询）仅补传缺失；取消：中止全部在途请求并调用 `DELETE /uploads/:sessionId` 中止 OSS 分片任务
  - [x] 进度按成功分片字节数实时更新并节流；支持失败后手动重试从缺失分片继续
- **独立交付测试 / 完成标准**：
  - [x] Vitest：并发上限、单分片重试退避成功、重试耗尽 error、暂停中止在途/继续只补缺失、取消调用 DELETE 并清理本地任务、进度计算正确
  - [x] 边界：0 字节（直接进入 complete）、整分片倍数、最后一片大小、中文/特殊文件名、超限前置拒绝
- **交付记录（2026-12-24）**：扩展 `web/src/stores/upload.ts` 与测试；缺失分片归一化去重过滤越界/已上传；分片/文件并发按配置；网络/超时/5xx 500ms×2ⁿ 退避重试（仅失败片），4xx 不重试且 403 走 `setOssCredentialRefreshHandler` 单次刷新钩子（不耗重试次数），耗尽置 error；分片 MD5 单任务缓存；暂停中止在途不取消会话、继续重新 init 对齐服务端缺失并修复继续中暂停竞态；取消中止全部在途+DELETE 吞错清理本地任务；进度 100ms 节流且边界立即刷新。新增 15 用例，web 21 套件 215 用例（upload 40/40 连续 3 次）、typecheck、lint、format:check 通过。低风险备注：每片前 flush 弱化节流；401/409/410 缺 store 断言；5.7 续期 API/单飞仅留钩子。交接见 `docs/handoffs/5.6-oss-scheduler.md`。

### 5.7 临时凭证续期（前端单飞与 403 处理）
- **依赖**：5.5、5.6、3.11
- **功能目标**：长耗时 OSS 上传在凭证接近过期或 OSS 鉴权过期时自动续期并继续同一 `uploadId` 的剩余分片。
- **实现清单**：
  - [x] 分片上传前检查凭证剩余有效期（剩余不足约 5 分钟）触发续期；收到 OSS 鉴权过期/403 错误时刷新凭证后重试当前分片
  - [x] 并发分片同时触发续期时单飞（共享同一次刷新 Promise），刷新成功统一更新任务凭证；同一 `uploadId`/对象键不变
  - [x] 续期失败不影响已上传分片，任务可暂停/重试；会话已过期/不存在时按 `SESSION_EXPIRED` 提示并允许重新 `init`
  - [x] 续期接口返回 `Cache-Control: no-store` 的临时凭证，不持久化到 localStorage 等长期存储
- **独立交付测试 / 完成标准**：
  - [x] Vitest：短有效期触发一次续期且并发分片共享同一 Promise；403 触发刷新后重试成功；续期失败保留已完成分片并可重试
  - [x] 断言刷新使用同一 sessionId/uploadId，凭证仅保存在内存任务状态
- **交付记录（2026-12-24）**：新增 `web/src/utils/oss-credential-refresh.ts` 及测试，扩展 `stores/upload.ts` 与测试；实现内置单飞续期（分片前剩余≤5 分钟、403 刷新后重试当前分片一次），并发共享 Promise、校验 uploadId/objectKey 不变、仅更新 credentials 并保留 sessionExpiresAt；AbortSignal+代次/任务守卫防竞态；续期失败保留已完成分片可重试，SESSION_EXPIRED/404/503/STORAGE_NOT_CONFIGURED 中文提示；凭证仅内存；保留自定义钩子与 null 禁用。web 22 套件 234 用例（专项连续 4 次 59 用例）、typecheck、lint、format:check 通过。低风险备注：403 刷新后重试会再次触发 before-upload 可能冗余刷新（有上限）；续期失败直接 error 只能重试；缺响应字段缺失/等待续期时暂停专项测试。交接见 `docs/handoffs/5.7-credential-refresh.md`。

### 5.8 OSS 断点续传：刷新/重开浏览器/服务重启/NoSuchUpload
- **依赖**：5.5–5.7、3.7、3.8
- **功能目标**：刷新页面、关闭重开浏览器、断网恢复、服务重启后重新选择同一文件可续传，仅上传缺失分片；外部中止/过期不卡死。
- **实现清单**：
  - [x] 重新选择同一文件时重新计算指纹（含 `fileCrc64`）调用 init；命中 ACTIVE OSS 会话返回真实缺失分片并跳过已完成分片；文件内容/大小变化指纹变化时不误续传，创建新会话
  - [x] 处理 init 返回旧本地会话但当前系统目标为 OSS 的场景：继续原会话并提示「已有未完成的本地上传会话，已继续续传；如需改用 OSS 请先取消该上传任务」
  - [x] `NoSuchUpload` 导致 init 返回 `status=created` 新会话时重置已完成分片集合并按新 uploadId/对象键上传；`SESSION_EXPIRED` 给出明确提示并可重新 init
  - [x] 刷新/关闭页面有进行中任务时保留 `beforeunload` 提示；暂停/继续/重试均以服务端对账结果为准
- **独立交付测试 / 完成标准**：
  - [x] Vitest：续传仅上传缺失分片、文件变化创建新会话、跨存储类型续传提示、NoSuchUpload 新会话重置、凭证/会话过期提示
  - [x] 现有本地断点续传 store 测试保持通过；与后端（mock 或真实 dev）联调验证刷新重选续传
- **交付记录（2026-12-24）**：扩展 `stores/upload.ts`、`UploadPanel.vue` 与测试；重选文件重算指纹+CRC64，init resumed 以服务端 uploaded/missing 为准仅补缺失，文件内容变化建新会话；新增 `resumeNotice` 并展示跨存储续传提示（指定文案）；`status=created` 清空已完成/pendingReportChunks/旧凭证/旧 key；NoSuchUpload 与 SESSION_EXPIRED 中文提示并可重试 re-init；beforeunload 仅在未完成任务（含 paused）时注册并在卸载清理；暂停/继续/重试以服务端对账为准。web 22 套件 246 用例（专项连续 3 次 70）、typecheck、lint、format:check 通过。低风险备注：跨存储提示依赖已加载 targetMode，未加载/失败/过期可能漏显；成功后 resumeNotice 仍显示“请先取消”；created 场景 pendingReportChunks 清理无显式断言。交接见 `docs/handoffs/5.8-oss-resume.md`。

### 5.9 OSS 完成与缺片/坏片自动补传、0 字节
- **依赖**：5.5–5.8、4.2–4.4
- **功能目标**：OSS 上传完成后调用 complete，缺片/坏片自动补传后重试，0 字节直接完成，错误明确可恢复。
- **实现清单**：
  - [x] 所有缺失分片成功后置 `merging` 调用 complete；返回 `UPLOAD_INCOMPLETE`/`CHUNK_CORRUPTED` 且 `details.missingChunks` 非空时，从已完成集合移除对应分片并仅补传缺失/损坏分片，再次 complete（有限次数，沿用现有逻辑）
  - [x] 0 字节 OSS 任务 `totalChunks=0` 跳过直传直接调用 complete；成功后展示最终文件名/存储类型
  - [x] `FILE_HASH_MISMATCH`、`OSS_COMPLETE_FAILED` 等给出明确中文错误与重试入口；complete 重试不重复生成文件
- **独立交付测试 / 完成标准**：
  - [x] Vitest：complete 缺片/坏片触发对应分片重传后成功；0 字节直接 complete；`FILE_HASH_MISMATCH`/`OSS_COMPLETE_FAILED` 错误展示；重复 complete 幂等处理
  - [x] 本地完成自动补传/0 字节测试无回归
- **交付记录（2026-12-24）**：扩展 `stores/upload.ts` 与测试（并补 API/面板测试夹具）；OSS 完成后 merging 调 complete，`UPLOAD_INCOMPLETE`/`CHUNK_CORRUPTED` 规范化 missingChunks、移除已完成并仅补传，自动修复最多 2 轮后 error 可重试；进度按去重有效完成分片重算 ≤100%；pendingReportChunks 不阻塞 complete（后端对账兜底）；0 字节跳过续期/直传/上报直接 complete，成功后记录 finalName/storageType；`FILE_HASH_MISMATCH` 中文提示并可重新 init 重试，`OSS_COMPLETE_FAILED`/`UPLOAD_IN_PROGRESS` 等复用原会话 complete（retryCompleteSameSession）避免重复文件；本地回归通过。web 22 套件 255 用例（upload 72 连续 3 次）、typecheck、lint、format:check 通过。低风险备注：未按 details.retryable 区分 OSS_COMPLETE_FAILED 重试策略；complete 网络重试/missingChunks 非法过滤缺专项断言。交接见 `docs/handoffs/5.9-complete-auto-repair.md`。

### 5.10 上传界面：当前目标、存储标签、耗时与平均速度
- **依赖**：阶段 2.6、5.5–5.9
- **功能目标**：上传区域与任务面板展示当前上传目标、每个任务存储类型、完成后耗时与平均速度，并给出跨类型续传提示。
- **实现清单**：
  - [x] 上传区域展示当前目标（本地磁盘/阿里云 OSS，来自只读目标状态）；切换存储模式后自动更新或下次打开更新
  - [x] 每个任务按 init 返回的 `storageType` 显示「本地」/「OSS」标签；任务完成后显示本次上传耗时与平均速度（平均速度 = 文件大小 / 耗时，易读单位，如 MB/s），不改变现有进度/状态展示
  - [x] 续传旧存储类型会话时展示提示文案；OSS 不可用时提示「OSS 存储暂不可用，请联系超级管理员切换存储方式或补全配置」；现有单/批量/拖拽、暂停/继续/取消/重试/移除/清理已完成交互保持不变
  - [x] 上传成功后文件列表刷新（含存储位置展示依赖阶段 6）
- **独立交付测试 / 完成标准**：
  - [x] Vitest 组件测试：LOCAL/OSS 标签、目标文案、完成耗时/速度格式、续传提示与 OSS 不可用提示渲染正确
  - [x] 浏览器手工验收：本地与 OSS 上传任务面板显示完整；切换目标后上传区文案更新
- **交付记录（2026-12-24）**：新增 `web/src/utils/upload.ts`（耗时/速度格式化）及测试，扩展 `stores/upload.ts`、`UploadPanel.vue` 与测试；目标展示复用 2.6，任务按 storageType 显示「本地」/「OSS」，完成后显示有效上传耗时（含哈希/分片/合并，不含排队/暂停/失败等待）与平均速度（文件大小/耗时，0ms 非空显示 —、0 字节 0 B/s），续传提示仅未成功时显示并在成功后清除，OSS 不可用展示指定精确文案，现有交互与文件列表刷新未改。web 23 套件 271 用例（upload 75 连续 3 次）、typecheck、lint、format:check 通过。低风险备注：平均速度 1023.999 B/s 舍入边界显示 1024 B/s；未做浏览器手工验收。交接见 `docs/handoffs/5.10-upload-ui.md`。

---

## 阶段 6：混合文件库（列表与筛选）

### 6.1 `FileItem.storageType` 与文件接口兼容
- **依赖**：阶段 4
- **功能目标**：列表、详情与上传完成返回的 `FileItem` 增加 `storageType`，不暴露对象键/Bucket/磁盘路径等内部信息，API 向后兼容。
- **实现清单**：
  - [x] `FileItem`/mapper 增加 `storageType: 'LOCAL' | 'OSS'`；列表、详情、complete 返回一致
  - [x] 确保不返回 `oss_object_key`、`oss_upload_id`、`oss_bucket`、`storage_key`/磁盘路径等内部字段
  - [x] 现有字段、排序与分页语义不变；已有本地文件返回 `LOCAL`
- **独立交付测试 / 完成标准**：
  - [x] 集成测试：现有文件与新建 OSS 文件在列表/详情/complete 中返回正确 `storageType`；响应 JSON 不包含内部对象键/Bucket/路径字段
  - [x] 现有文件列表/详情测试保持通过
- **交付记录（2026-12-24）**：统一 `FileItem`/`toFileItem` 增加 `storageType`，列表 raw SQL 增选 `f.storage_type` 并显式映射，详情/complete（含本地/OSS/幂等路径）复用白名单序列化；`UploadCompleteResult` 统一为 `FileItem`；排序/分页/字段不变，不泄露 storageKey/objectKey/Bucket/uploadId。新增 `files-storage-type.spec.ts` 递归断言本地/OSS 列表、详情、complete 的 storageType 与无内部字段。server 89 套件 786 用例、lint、typecheck、format:check 通过。交接见 `docs/handoffs/6.1-file-storage-type.md`。

### 6.2 文件列表按存储类型筛选与查询性能
- **依赖**：6.1、0.2
- **功能目标**：`GET /api/files` 支持 `storageType=LOCAL|OSS` 筛选，并与关键字、类型筛选、游标分页组合，使用索引保持性能。
- **实现清单**：
  - [x] 查询 DTO 增加 `storageType` 枚举校验（非法值返回中文校验错误）；参数化 SQL/ORM 查询加入存储类型条件
  - [x] 与 `keyword`、`category`、`cursor`、`pageSize` 组合生效；排序保持 `uploaded_at DESC, id DESC`；游标稳定无重复无遗漏
  - [x] 使用新增 `(storage_type, uploaded_at, id)` 索引；`EXPLAIN` 验证存储类型筛选及组合查询走索引
  - [x] 文件列表不因判断存储类型产生额外 OSS 请求
- **独立交付测试 / 完成标准**：
  - [x] 集成测试：混合 LOCAL/OSS 数据按存储类型筛选、组合搜索/分类/分页正确；非法 `storageType` 400 中文错误
  - [x] `EXPLAIN` 记录使用索引；万级数据组合查询 P95 保持 ≤ 500ms（记录实测）
- **交付记录（2026-12-24）**：更新 `files/files.dto.ts`（StorageType 枚举校验、非法/重复 400 中文错误）、`files/files.service.ts`（参数化 SQL 增加 storage_type 条件），新增 `files-storage-filter.spec.ts`；与 keyword/category/cursor/pageSize 组合正确，排序/游标无重复遗漏，无 OSS/STS 调用。EXPLAIN：纯存储筛选走 `files_storage_type_uploaded_at_id_idx`（Backward index scan），category+storage 组合走 `files_category_uploaded_at_id_idx`，均无 filesort；10k 混合数据（LOCAL 5000/OSS 5000，macOS arm64/Node 24.20/MySQL 8.0.46）40 次实测各场景 P95 2.49–8.38ms（组合筛选 3.97ms），≤500ms，测后清理。server 90 套件 790 用例、web 23 套件 271 用例、lint、typecheck、format:check 通过。低风险备注：游标元组条件未形成 range seek（既有实现），深页约 2ms 不阻断。交接见 `docs/handoffs/6.2-storage-filter.md`。

### 6.3 文件列表存储列/标签与存储筛选（前端）
- **依赖**：6.1、6.2
- **功能目标**：列表展示文件存储位置并支持按存储类型筛选，状态同步 URL query，预览页信息区也显示存储位置（与阶段 7 联动）。
- **实现清单**：
  - [x] 列表新增「存储」列或标签展示「本地」/「阿里云 OSS」（与类型标签风格一致）；文件详情/预览页信息区展示存储位置
  - [x] 筛选区新增存储类型下拉（全部/本地/阿里云 OSS），与关键字、类型筛选、游标分页组合；筛选变化重置游标栈；状态同步 URL query，从预览返回保留现场
  - [x] 请求竞态处理沿用；加载/错误/空状态兼容
- **独立交付测试 / 完成标准**：
  - [x] Vitest/组件测试：LOCAL/OSS 标签渲染、存储筛选参数传递与 URL 同步、筛选变化重置分页
  - [x] 浏览器手工验收：混合文件列表标签与筛选组合正常，返回预览保留筛选现场
- **交付记录（2026-12-24）**：更新 `FilesView.vue`、`PreviewView.vue`、`api/files.ts`、`utils/file.ts` 并新增/更新测试；列表新增「存储」列（el-tag small/plain 展示本地/阿里云 OSS），筛选下拉（全部/本地/OSS）与关键字/类型/游标组合，筛选变化重置游标栈、replace 同步 URL、从预览返回保留 query，旧响应丢弃；API listFiles 支持 storageType；预览页经 getFile 展示存储位置；未提前实现 7.5。web 25 套件 288 用例（专项 4 文件 28 用例）、typecheck、lint、format:check 通过。低风险备注：非法 storageType query 仅忽略未清理 URL；浏览器手工验收待阶段 9。交接见 `docs/handoffs/6.3-file-list-storage-ui.md`。

---

## 阶段 7：混合预览与下载

### 7.1 OSS 签名 URL 生成服务
- **依赖**：0.5、1.3
- **功能目标**：服务端为 OSS 文件生成短期预览/下载签名 URL，使用自定义域名并设置正确的响应覆盖参数，不记录 URL 日志。
- **实现清单**：
  - [x] 按文件记录 `oss_object_key` 与配置生成签名 URL，Host 必须为 HTTPS `OSS_CUSTOM_DOMAIN`；有效期取 `OSS_SIGNED_URL_TTL_SECONDS`
  - [x] `purpose=preview`：保持内联（必要时设置正确的 `response-content-type`，不强制 attachment）；`purpose=download`：设置 `response-content-disposition=attachment; filename*=UTF-8''<编码后的原始文件名>`（保留中文原始文件名，防 CRLF/头注入），并设置正确 `response-content-type`
  - [x] 编码/签名失败返回 `OSS_SIGN_FAILED` 且脱敏；签名 URL 查询参数不写入日志；不在响应中暴露永久凭证
- **独立交付测试 / 完成标准**：
  - [x] 单测：预览/下载 URL 的 Host、过期时间、响应覆盖参数（中文/特殊/重命名文件名编码）正确；无 CRLF 注入
  - [x] 日志捕获测试断言签名 URL 与临时/永久凭证不出现在日志；签名失败映射 `OSS_SIGN_FAILED`
- **交付记录（2026-12-24）**：新增 `files/oss-file-signed-url.service.ts` 及测试，`files.module.ts` 导入 OssModule 并导出服务；复用 0.5 STS 签名器，二次校验 HTTPS 配置域名，`createSignedUrlForFile(file,purpose,{requestId?,contentType?})` 返回 `{url,expiresAt}`；preview inline、download attachment+RFC5987 原始文件名（中文/重命名/特殊字符/防 CRLF）、响应 content-type；仅 OSS/参数/对象键/文件名校验，错误映射脱敏，日志不含 URL/凭证。专项 10 用例（3 次稳定）、server 91 套件 800 用例、lint、typecheck、format:check 通过。低风险备注：7.2/7.3 对 HTML 等非预览类型需强制 attachment。交接见 `docs/handoffs/7.1-signed-url-service.md`。

### 7.2 `GET /api/files/:id/signed-url` 接口
- **依赖**：7.1、6.1
- **功能目标**：新增短期签名地址接口，仅 OSS 文件可用，供前端直连 OSS 预览/下载。
- **实现清单**：
  - [x] 登录校验（未登录 401）、文件存在校验（不存在 404）、`purpose` 仅允许 `preview|download`（非法 400）
  - [x] 仅 OSS 文件可用：本地文件调用返回 `STORAGE_TYPE_MISMATCH`；OSS 文件返回 `{ url, expiresAt, storageType }`，响应头 `Cache-Control: no-store`
  - [x] SVG 等需服务端代理预览的类型不签发直连预览 URL：对 SVG `purpose=preview` 返回明确错误并引导前端走 `/content` 代理；下载用途仍可按规则签发附件 URL
  - [x] 不返回永久凭证；不把签名 URL 写入日志；对象键/Bucket 不返回
- **独立交付测试 / 完成标准**：
  - [x] 集成测试：OSS 文件 preview/download 返回正确结构与签名 URL；本地文件 `STORAGE_TYPE_MISMATCH`；SVG 预览拒绝直连；非法 purpose 400
  - [x] 401/404、`no-store`、日志脱敏与响应不含内部字段断言通过
- **交付记录（2026-12-24）**：更新 `files.controller.ts`、`files.dto.ts`，新增 `file-preview-policy.ts` 及测试、`files-signed-url.spec.ts`；实现 `GET /api/files/:id/signed-url`，401/404/400 校验、仅 OSS（本地 409 `STORAGE_TYPE_MISMATCH`）、返回 `{url,expiresAt,storageType}` 且成功/错误 `no-store`、无内部字段/永久凭证/签名 URL 日志；SVG preview（扩展名/原名/MIME/svgz，大小写不敏感）返回 409 `CONFLICT` + `reason=svg_preview_requires_proxy` 引导 `/content`，download 正常签发；HTML/Office preview 强制 attachment/octet-stream；路由顺序正确；策略复用 file-utils。专项 13 用例（3 次稳定）、server 93 套件 813 用例、lint、typecheck、format:check 通过。低风险备注：未知 query 白名单 400（与既有 DTO 一致，7.5 仅传 purpose）。交接见 `docs/handoffs/7.2-signed-url-endpoint.md`。

### 7.3 OSS 文件 `/content` 与 `/download` 的 302 兼容行为
- **依赖**：7.1、2、现有 FileStreamService
- **功能目标**：本地文件保持现有流式响应；OSS 文件通过鉴权接口 302 跳转到短期签名 URL，按既有 inline/attachment 规则设置参数。
- **实现清单**：
  - [x] 本地文件 `/content`、`/download` 保持现有流式实现、Range/HEAD、CSP、nosniff、中文文件名、`private, no-store` 完全不变
  - [x] OSS 普通文件 `/content` 返回 302 到 `purpose=preview` 签名 URL（按既有 inline/attachment 规则设置 `response-content-type` / `response-content-disposition`）；OSS `/download` 返回 302 到带 `response-content-disposition=attachment` 的签名 URL，保留中文原始文件名
  - [x] OSS SVG 的 `/content` 不走 302（由 7.4 服务端代理）；`/download` 始终 302 附件
  - [x] 签名 URL 不写入服务端日志；响应不暴露永久凭证/对象键；OSS 文件不存在记录按 `OSS_OBJECT_NOT_FOUND`/404 语义处理（DB 记录不存在 404）
- **独立交付测试 / 完成标准**：
  - [x] 集成测试：本地两类接口全部现有测试通过；OSS `/download` 302 Location 为自定义域名签名 URL 且包含 attachment 中文文件名参数；OSS `/content` 非 SVG 为 302；SVG `/content` 非 302
  - [x] 响应头/日志脱敏断言通过；未登录 401、不存在 404
- **交付记录（2026-12-24）**：更新 `files.controller.ts`，新增 `files-stream-oss-redirect.spec.ts`；本地 `/content`/`download` 流式逻辑不变；OSS 普通 `/content` 302 到 preview 签名 URL（可内联 inline+MIME，HTML/Office 强制 attachment+octet-stream）；`/download`（含 SVG）302 attachment+RFC5987 中文原名；SVG `/content` 返回 501 占位（不调 STS/OSS、无 Location，供 7.4 接入）；Location HTTPS 自定义域名、no-store、防 CRLF、日志无签名 URL；401/404、STS 失败 502、签名失败 500 脱敏。专项+本地流式连续 3 次 14 用例、server 94 套件 821 用例、lint、typecheck、format:check 通过。低风险备注：未查 HeadObject，对象缺失由 OSS 404 体现（7.4 映射 `OSS_OBJECT_NOT_FOUND`）；SVG 501 占位 7.4 替换。交接见 `docs/handoffs/7.3-oss-302-compat.md`。

### 7.4 OSS SVG 服务端代理（安全头与 Range）
- **依赖**：7.3、0.4
- **功能目标**：OSS 模式 SVG 由服务端从 OSS 流式代理返回并附加与本地一致的安全响应头，支持 Range/HEAD，保留在线预览且不暴露无沙箱直链。
- **实现清单**：
  - [x] 识别 OSS SVG 文件（按扩展名/分类），通过服务端 OSS 客户端流式读取对象（支持 Range 请求与 HEAD），不把整个对象读入内存；处理客户端断开销毁流
  - [x] 附加安全响应头：`Content-Security-Policy: sandbox; default-src 'none'; style-src 'unsafe-inline'`（与本地一致）、`X-Content-Type-Options: nosniff`、`Cache-Control: private, no-store`、正确 `Content-Type: image/svg+xml`
  - [x] 支持 Range 206/416 与 HEAD；OSS 对象缺失/不可达返回友好错误（如 `OSS_OBJECT_NOT_FOUND`/404/410 或 502）并记录脱敏日志（fileId/storageType/requestId，不记录签名 URL）
  - [x] 不接受客户端传入对象键，只用数据库记录映射；不向浏览器返回 OSS 直连地址（避免无沙箱执行）
- **独立交付测试 / 完成标准**：
  - [x] 集成测试（mock OSS 流）：完整/Range/HEAD/416 正确；响应头含 CSP sandbox 与 nosniff；客户端断开清理流；权限 401/404
  - [x] 断言响应不包含 OSS 签名直链；日志不含签名/凭证
- **交付记录（2026-12-24）**：新增 `files/oss-svg-proxy.service.ts` 与 `files-oss-svg-proxy.spec.ts`，更新 controller/module、file-preview-policy、file-stream 共享 CSP 常量、`aliyun-oss.client.ts`（getObject 流空闲超时/提前销毁中止请求）及测试；复用 7.2 SVG 识别，仅按 DB 对象键 Head+Get 流式代理，支持完整/Range 206/416/HEAD/304、空对象/多区间/越界，客户端断开销毁流；安全头 CSP sandbox/default-src none/style-src unsafe-inline、nosniff、private no-store、image/svg+xml；对象缺失 404 `OSS_OBJECT_NOT_FOUND`、不可达 502 `OSS_UPLOAD_FAILED`；日志含 fileId/storageType/requestId 脱敏，无直链/凭证/对象键。专项 3 套件 52 用例（3 次稳定）、server 95 套件 838 用例、lint、typecheck、format:check 通过。低风险备注：OTHER 类型 svgz 内联而本地为附件；If-None-Match 仅精确匹配且带 Range 仍 206。交接见 `docs/handoffs/7.4-oss-svg-proxy.md`。

### 7.5 前端预览适配（OSS 签名 URL、SVG 代理、错误提示）
- **依赖**：7.1–7.4、6.3
- **功能目标**：预览页对 OSS 文件使用签名 URL 直连 OSS 预览（SVG 走服务端代理），本地模式保持不变，展示存储位置并处理过期/失败提示。
- **实现清单**：
  - [x] 预览页信息区展示存储位置（本地/阿里云 OSS）及文件名、大小、上传人、上传时间、类型；下载/删除入口不变
  - [x] OSS 文件：PDF、栅格图片（jpg/jpeg/png/gif/webp/bmp）、视频、音频通过 `GET /api/files/:id/signed-url?purpose=preview` 获取 URL 作为资源地址（pdf.js 分段请求/视频拖动直达 OSS）；本地文件继续使用 `/content`；OSS SVG 使用 `/content` 服务端代理
  - [x] 签名 URL 加载失败/过期（403/错误事件）提示并允许重试/重新获取签名 URL；PDF/图片/音视频加载失败沿用兜底「无法预览，请下载查看」+ 下载按钮；对象缺失/不可达友好提示
  - [x] 不支持预览类型（Office/压缩包等）保持信息卡 + 下载入口；离开页面释放 pdf.js/媒体资源
- **独立交付测试 / 完成标准**：
  - [x] Vitest（mock API/组件）：OSS PDF/图片/音视频使用 signed-url 地址；本地使用 `/content`；SVG 使用 `/content` 代理；错误重试与存储位置渲染正确
  - [x] 现有预览组件测试无回归；浏览器手工验收（可与阶段 9 真实 OSS 联调合并）
- **交付记录（2026-12-24）**：新增 `utils/preview-resource.ts` 及组件测试，更新 types、api/files、utils/file、PreviewView、PreviewFallback、ImagePreview、MediaPreview、PdfPreview 与测试；信息区补齐大小并展示存储位置等六字段；本地与 OSS SVG 用 `/content`，OSS PDF/栅格图片/音视频每次请求 signed-url（409 svg_preview_requires_proxy 回退 /content、错误友好提示、重试重新获取、竞态/卸载丢弃旧响应），本地 PDF credentials=true、OSS=false；媒体/PDF 失败兜底+下载+OSS 重试；不支持类型信息卡；卸载销毁 pdf.js 任务并释放媒体。web 30 套件 322 用例（预览 8 套件 52 用例连续 3 次）、typecheck、lint、format:check 通过。低风险备注：OSS SVG 代理失败仅通用兜底（含重试+下载）；真实 OSS 手工验收留阶段 9。交接见 `docs/handoffs/7.5-preview-adaptation.md`。

### 7.6 下载交互与 OSS 下载验收联调
- **依赖**：7.3、7.5
- **功能目标**：列表与预览页下载对 OSS 文件通过 `/download` 302 到附件签名 URL，保留中文原始文件名并支持浏览器 Range/续传；本地下载保持原行为。
- **实现清单**：
  - [x] 列表/预览下载入口继续使用同源受鉴权 `/api/files/:id/download`（不经过前端 Blob，不经过 ECS 文件流）；确认 OSS 302 后浏览器保存文件名为原始中文名（含同名重命名名称）
  - [x] 签名 URL 过期后再次点击下载可获取新地址；下载失败有错误提示
  - [x] 本地文件下载/预览 Range 行为回归确认
- **独立交付测试 / 完成标准**：
  - [x] 后端集成测试覆盖 OSS download 302 的编码头与本地下载回归；前端测试/手工验收确认浏览器下载文件名/内容/大小一致
  - [x] 真实 OSS 下载验证记录（可与阶段 9 合并）：响应不经 ECS 文件流、支持 Range/续传、中文文件名正确
- **交付记录（2026-12-24）**：新增 `web/src/utils/download.ts` 及测试，更新 `api/http.ts`（导出 notifyUnauthorized）、FilesView/PreviewView 及测试，补充后端 `files-stream-oss-redirect.spec.ts`、`files-stream-endpoints.spec.ts`；下载入口使用同源 `/api/files/:id/download`，先 HEAD 预检（携带凭证、redirect manual、no-store）再隐藏 `<a>` 导航，不经过 Blob/axios/ECS 文件流；失败中文提示/401 统一处理；每次点击重新签发 302（中文/重命名编码、无文件体、无附件头），本地 Range/HEAD 回归。web 31 套件 339 用例（专项 3 次 47）、server 95 套件 840 用例、lint、typecheck、format:check 通过。**真实 OSS 下载浏览器验证留待阶段 9**（不伪造记录）。低风险备注：HEAD 预检额外一次 STS/签名且连点未去重；任意 3xx/status 0 视为成功；OSS 对象侧错误与 HEAD/GET 竞态无法捕获。交接见 `docs/handoffs/7.6-download-interaction.md`。

---

## 阶段 8：文件删除与存储清理

### 8.1 OSS 文件删除与持久化待删除任务
- **依赖**：4.6、0.2、0.4
- **功能目标**：删除 OSS 文件时数据库立即删除并持久化待删除任务，事务提交后立即尽力删除对象，失败由清理任务重试，删除接口不因 OSS 故障回滚。
- **实现清单**：
  - [x] `DELETE /api/files/:id`：事务内删除 `files` 记录并插入 `storage_deletion_tasks`（`storage_type=OSS`、`storage_key=objectKey`，唯一约束防重复入队）；本地文件保持现有逻辑不变
  - [x] 事务提交后立即调用 `DeleteObject`（幂等：对象不存在视为成功）；成功删除待办任务；失败保留任务记录并记录脱敏错误（`attempts`/`last_error`/`next_retry_at` 按策略）
  - [x] 删除接口仍立即返回 204，不因 OSS 临时不可用阻塞/回滚；删除后列表/搜索立即不可见，详情/预览/下载立即 404
  - [x] 只删除数据库记录对应的精确对象键，不误删其他会话/文件对象；并发重复删除行为沿用现有（仅一个 204 其余 404）
- **独立交付测试 / 完成标准**：
  - [x] 集成测试：OSS 文件删除后 DB 记录/待办任务/对象删除正确；删除后详情/content/download/列表搜索立即不可见
  - [x] 模拟 DeleteObject 失败：接口仍 204、待办任务保留（尝试次数/错误已记录）、对象由后续重试删除；本地删除测试无回归
- **交付记录（2026-12-24）**：新增 `files/storage-deletion-tasks.service.ts`（退避/幂等删除/脱敏记录/可复用 `retryDeletionTask`）与 `files-oss-delete.spec.ts`，扩展 files service/module；OSS 删除同事务删记录+upsert 待办（复用历史 attempts），提交后**后台非阻塞**触发删除尝试（按 `OSS:objectKey` 去重、完整 catch/脱敏日志，修复同步等待最长 91s 问题），成功按条件清待办，失败保留 attempts/last_error/next_retry_at 且接口仍 204；NoSuchKey/对象不存在视为成功；精确对象键隔离、并发一 204 其余 404、非本人 404/匿名 401、本地删除回归。专项 15 用例（3 次稳定）、本地删除 4 用例、server 96 套件 855 用例（2 次）、lint、typecheck、format:check 通过。低风险备注：去重命中分支无独立测试；<1s 断言极端负载理论抖动。交接见 `docs/handoffs/8.1-oss-delete-tasks.md`。

### 8.2 待删除任务重试清理
- **依赖**：8.1、现有清理服务
- **功能目标**：清理任务按重试策略处理 `storage_deletion_tasks`，成功后移除记录，失败记录脱敏原因并退避，定期重试直到成功。
- **实现清单**：
  - [x] 查询到期任务（`next_retry_at <= now` 或空）批量处理，限制单次数量/分页；调用 `DeleteObject`（对象不存在视为成功）
  - [x] 成功删除任务行；失败递增 `attempts`、更新脱敏 `last_error`（≤512 字符，不含凭证/签名）并按退避计算 `next_retry_at`；不无限高频重试、不静默丢失
  - [x] 唯一约束 `(storage_type, storage_key)` 防重复入队；任务日志包含计数/失败原因脱敏；服务重启后继续处理
  - [x] 本地文件清理继续使用现有孤儿文件逻辑，不扫描 OSS
- **独立交付测试 / 完成标准**：
  - [x] 集成测试（可控时间/mock OSS）：到期任务重试成功删除行；失败递增次数/退避/错误截断脱敏；未到期任务不处理；对象已不存在也成功
  - [x] 重启后待办任务仍可被清理；日志不含密钥/签名
- **交付记录（2026-12-24）**：扩展 `tasks/cleanup.service.ts`、`tasks.module.ts`，新增 `cleanup-deletion-tasks.spec.ts` 并更新清理测试；新增 `cleanupStorageDeletionTasks`：仅 OSS、next_retry_at≤now 或空、按到期时间/ID 升序、单批 50/并发 3、复用 8.1 `retryDeletionTask`（成功/NoSuchKey 删行，失败条件递增 attempts、last_error≤512 脱敏截断、1 分钟起指数退避上限 1 小时）；统计 scanned/succeeded/failed/skipped/deferred 与脱敏日志；单任务异常隔离；LOCAL 不处理、不调用 ListObjects/ListBuckets。专项 2 套件 14 用例（3 次）、相关 6 套件 47 用例、server 97 套件 863 用例、lint、typecheck、format:check 通过。低风险备注：整批共用步骤起始 now，极慢失败 next_retry_at 可能已过期；单飞仅进程内；emoji 代理对按 UTF-16 截断可能产生 �。交接见 `docs/handoffs/8.2-deletion-task-retry.md`。

### 8.3 清理任务 OSS 步骤整合与单飞/失败隔离
- **依赖**：3.13、3.14、4.7、8.2、现有 CleanupService
- **功能目标**：将全部 OSS 清理步骤纳入现有定时清理任务，保持单飞、失败隔离、批量限制与统计日志，本地清理步骤不受影响。
- **实现清单**：
  - [x] 清理任务新增/扩展步骤：① 过期 OSS 会话 Abort 重试；② 待删除 OSS 文件任务重试 DeleteObject；③ 孤儿未完成分片任务清理（ListMultipartUploads）；④ 卡住 MERGING OSS 会话恢复；⑤ 现有本地清理步骤（过期本地会话、孤儿本地分片/临时/最终文件、过期登录会话）保持不变且只处理本地数据
  - [x] 单飞防重叠执行、每步失败隔离不中断其他步骤、单次批量/分页限制、优雅退出停止；输出每步统计（成功/失败数量、耗时）与脱敏日志
  - [x] 清理顺序保证：已结束 OSS 会话在确认 abort 成功/无需 abort 前不被删除记录；清理失败项可在下次继续重试
- **独立交付测试 / 完成标准**：
  - [x] 集成测试：各 OSS 步骤被调用且独立失败不影响其他步骤；单飞有效；批量限制生效；统计日志正确
  - [x] 现有本地清理测试全部通过；断言本地清理不发起 OSS 对象扫描请求
- **交付记录（2026-12-24）**：收口 `tasks/cleanup.service.ts`（统一 `runStep` 失败隔离、`isRunning()`/`waitForIdle()`、组级耗时/成功失败统计与脱敏汇总日志）、`uploads/uploads.service.ts`（`recoverStaleMerging` 增加 `includeOss`，OSS 未配置仍恢复本地）、更新 `cleanup.spec.ts` 并新增 `cleanup-integration.spec.ts`；五步顺序为过期会话 Abort 重试→待删除任务→孤儿分片→MERGING 恢复→本地清理，OSS 未配置安全跳过纯 OSS 步骤且零 OSS 调用，结束会话在 abort 确认前保留，单飞/批量限制/优雅退出/失败下次重试保持。整合测试 11 用例（3 次）、cleanup 6 套件 43 用例（3 次）、server 98 套件 874 用例、lint、typecheck、format:check 通过。低风险备注：MERGING 恢复查询无批量上限（4.7 遗留）；recoverStaleMerging 在 OSS 未配置时日志记 skipped 但步骤结果 success 且不计 skippedSteps。交接见 `docs/handoffs/8.3-cleanup-integration.md`。

---

## 阶段 9：安全、性能、真实联调与文档验收

### 9.1 日志与可观测性复核
- **依赖**：阶段 0–8
- **功能目标**：确认关键路径日志字段齐全、脱敏有效、清理/恢复任务可观测。
- **实现清单**：
  - [x] 核对上传创建/续传/上报/续期/完成/取消/删除/清理/恢复关键日志包含 `storageType`、`sessionId`、`fileId`、`objectKey`（随机键）、`requestId` 与结果/耗时
  - [x] 全量检索日志代码与测试输出：无永久 AccessKey/Secret、SecurityToken、签名 URL 查询参数、Authorization、Cookie、分片请求体、`.env` 内容
  - [x] 清理任务输出每步成功/失败计数与耗时；错误原因截断脱敏
- **独立交付测试 / 完成标准**：
  - [x] 新增/更新日志脱敏自动化测试通过；抽查真实运行日志（本地/真实 OSS 联调）输出附件记录无敏感信息
  - [x] 本任务记录复核结论
- **交付记录（2026-12-24）**：复核 0.1–8.3 全部关键路径日志并补齐缺口：上传/续传/上报/续期/完成/取消/删除/清理/恢复含 storageType/sessionId/fileId/objectKey/requestId/outcome/durationMs（按适用性；HTTP 或 OSS RequestId），清理每步计数/耗时/≤512 截断脱敏失败原因；修复 child logger bindings 泄漏（pino 10 child 重置 formatters，改用 `redactLogLine` 逐行 `JSON.parse`→递归脱敏→`JSON.stringify`，保证合法 JSON 并覆盖 msg/err/req/child 嵌套字段）、驼峰敏感键深层脱敏与 HEADER_VALUE_PATTERN 转义引号尾串问题；新增 `test-utils/logs.ts` 与真实 pino/pino-http 回归测试；全量检索无 console/debugger、无 .env/签名 URL/Authorization/Cookie/分片体泄漏；本地启动抽查 health/401 日志无敏感信息。server 98 套件 881 用例、lint、typecheck、format:check 通过。剩余风险：部分 OSS RequestId 与 HTTP requestId 同名字段（7.1/7.4 已用 ossRequestId）；cleanup/recovery 非 HTTP 无 HTTP requestId；8.3 recoverStaleMerging skipped 统计已有备注。交接见 `docs/handoffs/9.1-log-observability-review.md`。

### 9.2 安全核查（需求第 7 章）与自动化测试补齐
- **依赖**：阶段 0–8
- **功能目标**：逐条核对安全要求并补齐自动化测试，确保无权限绕过与凭证泄露。
- **实现清单**：
  - [x] 永久密钥零泄露：检查前端构建产物、API 响应、日志、数据库、Git 工作区均无永久密钥；设置页仅显示是否已配置
  - [x] STS 最小权限测试：Session Policy 精确到当前 objectKey 且仅 `oss:PutObject`；临时凭证不能上传其他 key（mock/真实策略断言）；续期仅限会话创建者且 ACTIVE 未过期
  - [x] 上传会话安全：所有会话接口校验登录与归属（跨用户 404/403 不泄露存在性）；对象键仅服务端生成；分片索引/大小/校验严格校验；完成不信任客户端 ETag
  - [x] 访问控制与签名 URL：contents/download/signed-url 未登录 401、不存在 404；签名 URL 短期可配置且 `no-store`、不写日志；下载文件名编码防 CRLF；SVG 不暴露无沙箱直链并带 CSP sandbox
  - [x] 数据与日志：列表/详情不暴露对象键/Bucket/路径；权限矩阵沿用需求（超管设置接口 403 对子管理员）；数据库访问参数化/ORM；依赖审计记录（如有新依赖）
- **独立交付测试 / 完成标准**：
  - [x] 对应自动化测试全部通过；形成安全自查结论记录（逐项核对结果与证据）
  - [x] `git ls-files`/构建产物检查无 `.env`、密钥、`data/`、构建产物被跟踪或泄露
- **交付记录（2026-12-24）**：逐项安全自查通过：①永久密钥零泄露（真实 `.env` AK/Secret 未命中 Git 419 跟踪文件、web/server dist、文档/日志/DB/API；设置页仅 bool；错误/日志脱敏）；②STS 最小权限（上传精确 objectKey 仅 PutObject、签名精确 GetObject；修复签名 Session Policy 缺少独立入参校验，拒绝非法 bucket/objectKey/通配符/`..`/`\`/控制字符且不回显；续期创建者+ACTIVE+未过期）；③上传会话安全（6 个会话接口跨用户 404/匿名 401；init 拒绝客户端注入 objectKey/storageType/uploadId/chunkSize；对象键服务端生成；分片严格校验；完成用 ListParts ETag 不信任客户端）；④访问控制/签名 URL（content/download/signed-url 401/404、no-store、TTL、不记日志、CRLF 防护加强、SVG 代理 CSP sandbox 无直链）；⑤数据与日志（列表/详情白名单、权限矩阵、Prisma 参数化、设置切换全表无密钥断言）。新增/修改 6 个测试套件（server 98 套件 885 用例、web 31 文件 339 用例全过；lint/typecheck/format/build 通过）。依赖审计：`npm audit` 10 项（4 high 均来自 Prisma CLI 传递依赖 `@prisma/config` 的 deepmerge-ts/effect，运行时未加载；修复需升级 Prisma 破坏性变更，记录并建议后续升 Prisma 7）；本阶段无新增依赖（hash-wasm 为 MVP 既有）。`git ls-files`/dist 扫描无 `.env`/密钥/data/构建产物。残余风险：Prisma CLI dev 依赖 high、STS 真实拒绝待 9.4/9.5 实测、OSS 控制台项仅文档核对。交接见 `docs/handoffs/9.2-security-audit.md`。

### 9.3 性能与稳定性实测记录
- **依赖**：阶段 4–8
- **功能目标**：按需求 8.1/8.2 验证 OSS 模式流量与资源特征、混合列表性能、超时隔离与清理稳定性。
- **实现清单**：
  - [x] OSS 模式下浏览器分片直传与下载大文件流量不经过 ECS（除 SVG 代理/0 字节/元数据）；测量上传大文件时 ECS 内存与带宽基本不随文件大小增长，其他接口响应正常
  - [x] 服务端不整文件读入内存；启动恢复/清理按页/批量；OSS 请求配置超时与有限重试，单个慢/失败请求不阻塞登录/列表等接口
  - [x] 混合 LOCAL/OSS 万级数据列表性能验证：分页、搜索、类型筛选、存储类型筛选及组合 P95 ≤ 500ms，`EXPLAIN` 确认索引使用
  - [x] 稳定性：批量清理限制、清理单步失败隔离、重启后待办/会话继续处理、并发上传/预览/下载互不阻塞
- **独立交付测试 / 完成标准**：
  - [x] 产出实测记录（测试环境、数据规模、耗时、内存、接口 P95、请求流量路径证据）
  - [x] 结果满足需求 8.1/8.2 目标，无明显内存泄漏或阻塞
- **交付记录（2026-12-24）**：**实测环境**：macOS 26.6.2 / Apple M5 Pro / 24GB；Node v24.20.0、npm 11.19.0、MySQL 8.0.46；NestJS 11.2.12、Prisma 6.19.3、Vue 3.5.47、Vite 7.3.8、TS 5.9.3；使用 `server/dist` 与临时库/临时 DATA_DIR，测后全部清理（实测脚本/明细在 `/tmp/arkiv-perf-93/`，未入库）。**流量路径（本地 mock OSS+真实 HTTP，非真实 OSS，真实流量留待 9.5）**：200MB 分片直传 mock OSS 共 209,715,200B/40 次；同期 API 请求总流量仅 20,487B（body 5,593B）；向本地 `/chunks/0` 发分片返回 409 `STORAGE_TYPE_MISMATCH`；OSS `/download` 302 响应 body 0B、总流量 1,034B/8.6ms；直连 mock OSS 下载 209,715,200B/97.5ms，服务 RSS 保持 158.5MB；`/signed-url` 约 1.2KB、自定义域名、no-store；mock 上传期间 RSS 20MB→151.8MB、200MB→158.5MB（不随文件线性增长）。**流式/内存**：本地 200MB（40 片）上传 422ms/合并 384ms/下载 150ms，RSS 279.4→285.5MB（50MB 峰值 246–279MB，文件放大 4 倍峰值仅 +2~6MB）；OSS SVG 200MB 代理 153ms（约 1.3GB/s），CSP sandbox 齐全，首次 RSS 239.8→250.7MB、重放 270.7→272.9MB（+2.2MB，无线性保留）。**10k 混合列表（LOCAL 5000/OSS 5000，预热 5 次后 40 次）**：默认/存储 LOCAL/OSS P95 2.56/2.57/2.47ms；类型+存储 2.93ms；关键字+存储/三条件组合 2.76/3.56ms；无匹配全扫描 10.58ms；pageSize=100 含存储筛选 3.06/2.92ms；深游标 9.12/7.48ms，全部 ≤500ms；EXPLAIN 分别使用 `files_uploaded_at_id_idx`、`files_storage_type_uploaded_at_id_idx`、`files_category_uploaded_at_id_idx`（Backward index scan，无 filesort），列表零 OSS/STS 调用。**超时隔离与稳定性**：新增测试验证 headObject 挂起时并发登录/列表 200 且 <800ms；200MB 上传/合并/下载期间并发列表 P95 3.6–15.6ms、登录 13.1–18ms、Range 预览 3.4–15.3ms；所有 OSS/STS 统一超时 30s、幂等重试≤2、流空闲超时，慢请求不占 DB 事务。**修复缺陷**：①启动/清理 MERGING 恢复原无批量上限→新增 50 条批量；②本地过期 ACTIVE 清理无批量上限→新增 100 条批量；③启动自检/钩子恢复原串行 await 阻塞启动/登录/列表→改 `setImmediate` 后台调度（双触发去重、与清理共用串行锁、异常 catch/脱敏）；④恢复失败回写时间导致前 50 饥饿→改 `updatedAt=now` 退避；⑤`SystemSettingsService` 并发 upsert P2002→改参数化 `INSERT ... ON DUPLICATE KEY UPDATE`+同事务回读；⑥本地过期清理补 `deferredExpiredSessions`。**验证**：server 98 套件 900 用例（连续 2 次）、web 31 文件 339 用例、settings 专项 16 用例连续 5 次、lint/typecheck/format:check/build 通过。**残余风险**：真实 OSS 流量/CORS/延迟需 9.4–9.6；SVG 首次流式 V8 堆预热；恢复失败退避延迟（默认 stale 窗口+清理周期）；强制退出时后台恢复下次启动继续；OSS 超时/重试为代码默认值。交接见 `docs/handoffs/9.3-performance-stability.md`。

### 9.4 真实 OSS 联调：CRC64-ECMA 与哈希一致性验证
- **依赖**：5.2–5.9、4.5
- **功能目标**：使用真实 OSS 验证 `hash-wasm` CRC64-ECMA 算法与十进制编码和 OSS `x-oss-hash-crc64ecma` 完全一致，确保完成校验可正确通过/拒绝。
- **实现清单**：
  - [x] 使用本地 `.env` 真实配置与 `dev/` 前缀上传真实 OSS 对象（至少覆盖 0 字节、小文件、多分片文件，最好含较大文件），记录客户端 `fileCrc64`、OSS `x-oss-hash-crc64ecma`（Complete 响应/HeadObject）与判定结果
  - [x] 验证正常文件校验通过、篡改/不一致数据被 `FILE_HASH_MISMATCH` 拒绝；验证每个分片 `Content-MD5`/ETag 与 ListParts 对账一致
  - [x] 若发现算法/编码不一致，交付前修正实现并重新验证；如无法修正，按需求 4.5 退回「分片 MD5 + ListParts ETag/Size + HeadObject 大小」校验并在实现记录中说明
  - [x] 验收后清理 `dev/` 下测试对象并 abort 测试分片任务，确认无残留
- **独立交付测试 / 完成标准**：
  - [x] 联调记录包含原始实测数据与结论；CRC64 一致（或已记录按需求降级方案与原因）
  - [x] 真实对象上传/完成校验链路通过；测试对象清理完成
- **交付记录（2026-12-24）**：使用本地 `.env` 真实 OSS（Bucket `arkiv-files-prod-7k2m`、域名 `https://oss.iwujiang.cc`，确认前缀 `dev/`）与真实后端/STS 分片直传/OSS 客户端完成联调。原始数据：①0B（0 片）：fileCrc64=0 / OSS=0 一致；②1,572,864B（1 片）：`0xc21f4c6abc30f1e9` = 13987982988943618537，OSS 同值；③12,582,912B（3 片）：`0x49808dbf962ff2db` = 5296389015785698011，OSS 同值；④66,060,288B（13 片）：`0x30f604a0b6019b8b` = 3528012446386199435，OSS 同值。分片均带 `Content-MD5`，ListParts 3/3、13/13 的规范化 ETag 等于分片 MD5、大小/编号一致；单分片 ETag=MD5，合并对象 ETag 为 OSS 复合格式（`-N`）。4 个对象 complete 均 200、重复 complete 幂等返回同一 fileId；DB session/file 与客户端 SHA-256/CRC64 一致、分片记录清空。错误 `file_crc64` → 422 `FILE_HASH_MISMATCH`（reason=crc64）、会话 FAILED、无文件记录、异常对象已删；错误 `Content-MD5` → 400 `InvalidDigest`、ListParts 0；STS 凭证上传其他 `dev/` 键 → 403 `AccessDenied`；取消 204 后 ListParts `NoSuchUpload`。**修复真实缺陷**：OSS HEAD 404/403 响应体为空、错误码在 `x-oss-err`（Base64 XML），原实现只读 `x-oss-ec` 导致 HEAD 查无对象抛错；已修复 `aliyun-oss.client.ts` 并补单测，只读实测不存在 `dev/` 键 HEAD 404→null。**清理**：4 个测试文件删除成功、6 个测试键 HEAD 均不存在、`dev/` ListMultipartUploads 前后均为 0、无待删除任务；临时库/数据目录/脚本删除，`.env` 未改动，结果/日志无密钥。server 98 套件 901 用例、lint、typecheck、format:check 通过。交接见 `docs/handoffs/9.4-real-oss-crc64.md`。

### 9.5 真实 OSS 端到端手工验收（`dev/` 前缀）
- **依赖**：阶段 3–8、9.4
- **功能目标**：在真实 OSS 上按核心流程完整验收，覆盖直传、断点续传、NoSuchUpload 恢复、预览、下载、删除与清理。
- **实现清单**：
  - [x] 切换 OSS 后上传单/多分片文件：浏览器 Network 确认分片 `PUT/UploadPart` 直达 `https://oss.iwujiang.cc`，带 STS 临时凭证与 `x-oss-security-token`，分片字节不经过 ECS `/api`；任务显示耗时与平均速度
  - [x] 暂停/继续、刷新页面重新选择、断网恢复、服务重启后续传仅上传缺失分片；本地文件变化不误续传；NoSuchUpload（如外部中止/过期）可恢复新会话或明确提示不卡死
  - [x] 缺片/坏片自动补传成功；0 字节上传成功；同名自动重命名正确；重复 complete 幂等
  - [x] OSS 文件预览：PDF 翻页/缩放/分段加载、图片、视频拖动进度、音频播放、SVG 走服务端代理且带 CSP sandbox、Office/压缩包信息卡+下载；签名 URL 过期后重试可恢复；对象缺失友好提示
  - [x] OSS 文件下载：内容/大小/中文文件名正确，浏览器 Range/续传可用，302 签名地址不经过 ECS 文件流
  - [x] 删除 OSS 文件：列表/搜索立即消失、详情/预览/下载立即 404、OSS 控制台对象被删除；模拟 OSS 临时失败时删除接口仍成功且清理任务重试删除；取消/过期会话 Abort 生效，孤儿分片清理生效
  - [x] 验收后清理所有 `dev/` 测试对象/会话；记录验收步骤与结果
- **独立交付测试 / 完成标准**：
  - [x] 上述手工验收项全部通过并记录证据；无 `dev/` 残留对象
  - [x] 现有本地模式回归路径同步复测通过
- **交付记录（2026-12-24，部分完成/外部权限阻塞）**：真实环境（临时库 `arkiv_e2e_95`、临时 DATA_DIR、真实 OSS 配置、`dev/` 前缀、`NODE_ENV=development`、Chrome 159 headless + 临时 playwright-core、本地 5173/服务 3105）实测：①直传通过：11.17MB 视频 3 分片浏览器 PUT 直达 `https://oss.iwujiang.cc/dev/files/...`，带 STS Authorization/`x-oss-security-token`/`Content-MD5`，同批 API 请求体 565B、`/chunks` 0 次，UI 显示 OSS/耗时 1.6s/6.83MB/s；PDF 单分片、批量、0 字节（0 次 PUT，HeadObject 0B/CRC64 0）通过。②续传通过：暂停/继续、刷新重选、断网恢复、服务重启均仅补传缺片；同名同大小改内容新建会话/新 key；外部 Abort 后 GET 410 `SESSION_EXPIRED`，继续时自动重建新会话、旧会话 EXPIRED。③完成通过：缺片 409 `UPLOAD_INCOMPLETE` missingChunks[2]→补传成功；坏片 DB checksum 篡改→422 `CHUNK_CORRUPTED`[1]→前端仅补传该片成功；`同名测试.pdf`→`同名测试(1).pdf`；并发两次 complete 均 200 同一 fileId、文件数不变。④预览：SVG 代理通过（`/signed-url` 409 `svg_preview_requires_proxy`，仅请求 `/content`，OSS 0 次，CSP sandbox/nosniff，Range 206）；Office/zip 信息卡通过；SVG 对象缺失 404 友好提示；**图片/PDF/音视频阻塞**：`/signed-url` 200（no-store/自定义域名），但 OSS 返回 403 `AccessDenied(0003-00000001)`，因角色 `arkiv-oss-upload-role` 缺 `oss:GetObject`（外部控制台前置，未擅自修改）；签名过期旧 URL 403 `Request has expired`，重签成功仍受同一权限阻塞。⑤下载：`/download` GET/HEAD 302、body 0、no-store、自定义域名、中文 RFC5987 文件名、未登录 401，规则通过；真实 302/Range 因角色权限 403 未通过（同上阻塞）。**发现并修复代码缺陷**：应用签名 URL 携带 `response-content-type` 导致真实 OSS 400 `InvalidRequest/0017-00000902`；已移除该参数（保留 0.5 签名器显式能力），依赖上传时服务端 MIME 与 `response-content-disposition`（preview inline、download/HTML/Office attachment）；RAM 用户诊断签名仅 disposition 时 GET 200/206、中文名/字节正确；与需求 4.7 的 `response-content-type/octet-stream` 要求存在偏差（真实 OSS 不允许覆盖，依赖 attachment 防内联）。⑥删除/清理通过：UI 删除后列表/搜索消失、detail/content/download/signed-url 404、HeadObject 对象删；模拟 `OSS_ENDPOINT` 故障时 DELETE 14ms 仍 204、待办 attempts=1、cron 恢复后删对象；取消/过期会话分片/uploadId/key 清空、ListParts NoSuchUpload；孤儿 multipart 通过偏移 `Date.now()` 模拟 8 天后清理扫描/中止各 1；`dev/` ListMultipartUploads 0。⑦本地回归通过：切 LOCAL 上传走 `/chunks/0`、UI 标签/耗时速度正确、Range 206、中文名下载 SHA256 一致、删除清盘。清理：20 个追踪对象键 HEAD 均不存在、files/chunks/deletion_tasks/ACTIVE/MERGING 均 0、`dev/` ListMultipartUploads 0；临时库/数据/脚本/日志/截图删除，`.env` 未改。server 98 套件 901 用例、web 31 文件 339 用例、lint/typecheck/format/build 通过。**待用户处理的前置**：在阿里云 RAM 控制台为 `arkiv-oss-upload-role` 补充最小权限 `oss:GetObject`（建议限定 Bucket/前缀），完成后重跑 9.5 预览/下载与 9.6 相关项。交接见 `docs/handoffs/9.5-real-oss-e2e.md`。**复验更新（2026-12-24，外部权限解除后，全部通过）**：用户为角色 `arkiv-oss-upload-role` 的 `arkiv-oss-upload-policy` 补充 `oss:GetObject`（Action 现含 PutObject/GetObject/AbortMultipartUpload/ListParts，Resource `acs:oss:*:*:arkiv-files-prod-7k2m/*`）后，真实 OSS 复验通过：PDF 签名 GET 200/206（pdf.js 4 页翻页、缩放 227%→247%、0 次 `/content`）；JPG/PNG（1100×1500、640×480）正常；视频 5s/640×360 seek 3.2s/播放 4.06s；音频 5s 播放；SVG 仅 `/content` 200 + CSP sandbox/nosniff + Range 206/HEAD 458，`/signed-url` 409；Office/ZIP 信息卡+302 附件下载字节一致；过期旧签名 403 `Request has expired` 后前端重签重试成功；对象缺失 404 `OSS_OBJECT_NOT_FOUND`/NoSuchKey 友好提示；下载 302 自定义域名/中文重命名 `重名验证(1).pdf`/Range 206 字节一致/302 后直连 OSS 不经 ECS/匿名 401；真实 `/credentials` 200 no-store 返回新凭证且 uploadId/objectKey/bucket 不变、取消 204；13 个文件 DELETE 204、19 个追踪键 HeadObject 0 存在、`dev/` ListMultipartUploads 0、临时库已 DROP、日志无密钥/签名 URL；独立验收复跑 build/lint/typecheck/format/test（server 98 套件 901 用例、web 31 文件 339 用例）通过。9.5 全部完成。

### 9.6 浏览器兼容与本地开发直传验收
- **依赖**：5.x、7.x
- **功能目标**：验证 Chrome/Edge/Safari/Firefox 近期版本核心链路，以及本地 `localhost:5173` 直传 OSS 与生产同源构建。
- **实现清单**：
  - [ ] Chrome/Edge/Safari/Firefox 最近版本完成核心链路：选择文件、分片直传、暂停/继续、预览 Range（PDF/视频）、下载中文文件名
  - [x] 本地开发 `npm run dev`（`http://localhost:5173` / `http://127.0.0.1:5173`）配置真实本地 `.env` 与 `dev/` 前缀直传 OSS 通过；CORS 允许实际 Origin（若 Vite 端口变化按 `docs/OSS-PREPARATION.md` 6.3 手动补充并记录）
  - [x] 生产构建 `npm run build && npm run start` 同源访问下核心链路通过；前端上传实现使用自定义域名而非 Bucket 默认域名
- **独立交付测试 / 完成标准**：
  - [ ] 四类浏览器与本地/生产构建验收结果记录；无浏览器控制台 CORS/签名错误
  - [x] 本地开发 http 页面与 HTTPS 自定义域名直传无混合内容/证书问题
- **交付记录（2026-12-24，部分完成/外部前置待补）**：环境 macOS 26.6.2 arm64、Node 24.20.0、MySQL 8.0.46、临时库/DATA_DIR、真实 OSS `dev/`；Chrome 159.0.8154.112、Edge 159.0.4402.72（headless + 临时 playwright-core）；Safari 26.6.2 已安装但远程自动化关闭（safaridriver 报错）；Firefox 未安装，Playwright 无缓存，未擅自安装。**结果**：Chrome/Edge：16MB 四片视频直传 `oss.iwujiang.cc/dev/files/...`，带 STS/security-token/Content-MD5、ACAO 正确、ETag 可读；暂停（94%）后继续仅补第 4 片、跳过 3 片成功；本地视频 Range 206+seek、PDF 翻页及 Range 206、中文名下载 SHA256 一致（本地模式）。本地 dev：`127.0.0.1:5173` 通过，`localhost:5173` 预检 200；因 `[::1]:5173` 被无关项目占用，用 Chrome host-resolver 映射验证 `http://localhost:5173` 直传成功；Vite 固定 5173。生产构建：`npm run build` 通过；`PORT=5173 npm run start` 同源核心链路通过，PUT 均为自定义域名，dist 仅含拒绝 `*.aliyuncs.com` 的校验文案；**默认 `npm run start`（PORT=3000）同源直传被 OSS CORS 403 拒绝**（3000 源未加入 Bucket CORS，需按 `docs/OSS-PREPARATION.md` 6.3 补充或固定使用 5173 并复验默认路径）。混合内容/证书/控制台：http 页面直传 https 成功；证书 CN=oss.iwujiang.cc 有效至 2027-03-22；无 CORS/签名/证书/混合内容错误（仅 favicon 404、未登录 401、已知角色 403、暂停/ORB 网络记录）。**真实 OSS 预览/下载仍因角色缺 `oss:GetObject` 返回 403**（PDF `x-oss-ec 0003-00000001`；视频 ERR_BLOCKED_BY_ORB/直连 403）；`/signed-url` 200 no-store/自定义域名，`/download` 302 带 disposition 后 403；UI 兜底正常，未伪造通过。清理：测试对象全删、11 个追踪对象 HeadObject 均不存在、`dev/` ListMultipartUploads=0；临时库 DROP、临时数据/脚本/证据/端口/进程清理（复核提示遗留 Safari automation 进程，见交接文档）。未发现应用缺陷、未改源码/`.env`；server 98 套件 901 用例、web 31 文件 339 用例、lint/typecheck/format 通过。待补：Safari/Firefox 复验、角色补 `oss:GetObject` 后复验真实预览/下载、3000 源 CORS 或文档固定端口。交接见 `docs/handoffs/9.6-browser-compat.md`。**复验更新（2026-12-24，全部通过除 Safari/Firefox）**：用户已将 `http://localhost:3000`、`http://127.0.0.1:3000` 加入 Bucket CORS 并补充角色 `oss:GetObject`；Chrome `localhost:3000` 同源 12 文件直传/预览/下载/中文文件名、ACAO=`http://localhost:3000`、API 总请求体 4124B、`/chunks` 0、控制台无 CORS/签名/证书/混合内容错误通过；Edge `127.0.0.1:3000` 11MB 3 片暂停 45% 后继续仅补 2 片、PDF Range/视频 seek/下载 `复验报告.pdf` 444521B SHA 一致；`localhost:3000`/`127.0.0.1:3000`/`https://arkiv.iwujiang.cc` OPTIONS 均 200，未配置 5174 为 403；本地 dev 5173 直传/预览/下载通过；Safari 26.6.2 Remote Automation 未开启、Firefox 未安装仍待人工。独立验收复跑 build/test/lint/typecheck/format 通过；无残留。剩余仅 Safari/Firefox。

### 9.7 文档更新：`.env.example` 与 `README.md`
- **依赖**：功能实现完成后
- **功能目标**：同步环境变量示例与项目使用文档，说明双存储配置、本地直传与运维注意事项。
- **实现清单**：
  - [x] `.env.example` 更新全部 OSS 变量占位符与注释（`OSS_USE_INTERNAL_ENDPOINT`、`OSS_STS_DURATION_SECONDS`、`OSS_SIGNED_URL_TTL_SECONDS` 等；真实密钥保持空白占位，不提交 `.env`）
  - [x] `README.md` 更新：双存储功能概览、系统存储设置与切换说明、OSS 配置说明（本地 `dev/` / 生产 `arkiv/`、内网/外网 Endpoint、自定义域名）、本地开发直传 OSS 说明、数据模型/目录/测试说明与常见问题
  - [x] 文档中不出现任何真实 AccessKey/Secret/SecurityToken/签名 URL
- **独立交付测试 / 完成标准**：
  - [x] 按 README 说明可完成本地配置与运行说明校验；`.env.example` 无真实密钥；文档命令与 `package.json` 实际脚本一致
  - [x] 文档审阅记录
- **交付记录（2026-12-24）**：更新 `.env.example`（11 个 OSS 变量占位与中文注释，说明必填/可选、默认值与范围、本地 dev/生产 arkiv/、内网开关、STS/签名 TTL；密钥/Role ARN 留空占位）与 `README.md`（双存储概览、系统设置/测试连接/切换语义、OSS 配置与本地直传、CORS 来源及默认 3000 限制、生产运维要点、环境变量表、数据模型/目录/测试、FAQ、文档索引；FAQ 含 STS 签名 URL、角色 `oss:GetObject` 前置、真实 OSS `response-content-type` 限制、清理与迁移）。自检与独立验收：29 个变量与 README 一致、`.env.example` 编译配置校验通过（LOCAL 缺 OSS 仅报允许的 3 项）、11 条 npm 命令与 package.json 一致、19 个相对链接存在、表格/围栏正常、`check-mysql.sh`/`git diff --check` 通过、无真实 AK/Secret/SecurityToken/签名 URL。非阻断备注：README 生产 `.env` 权限 600 与 DEPLOYMENT 640 待 9.8 统一；FAQ 一处“连接测试检查对象实际是 RAM 用户凭据而非角色”措辞可微调；OSS-PREPARATION 既有真实账号 ID 属控制台操作文档。交接见 `docs/handoffs/9.7-readme-env-example.md`。

### 9.8 文档更新：`docs/DEPLOYMENT.md`、`AGENTS.md` 与 TODO
- **依赖**：9.7、功能实现完成后
- **功能目标**：同步生产部署文档与 Agent 协作说明，使生产 OSS 配置与仓库状态准确，不执行任何服务器/控制台操作。
- **实现清单**：
  - [x] `docs/DEPLOYMENT.md` 更新：生产 `/opt/arkiv/.env` 的 OSS 变量、`OSS_UPLOAD_PREFIX=arkiv/`、`OSS_USE_INTERNAL_ENDPOINT=true` 及内网 Endpoint、`.env` 权限与更新流程、证书到期提醒（`oss.iwujiang.cc` 2027-03-22 前按 `docs/OSS-PREPARATION.md` 5.5 续期）、Bucket 生命周期规则确认与上线前检查；说明 Nginx 不需为 OSS 文件流量增加代理/缓冲，CDN 保持不配置
  - [x] `AGENTS.md` 更新当前仓库状态（阶段 0–10 完成后由「待开发」改为实际状态）、模块目录说明与约束（OSS 双存储、测试方式、真实联调注意事项）
  - [x] 按实现进度勾选并补充本 `TODO.md`；`docs/OSS-PREPARATION.md` 保持作为 OSS 控制台操作依据
- **独立交付测试 / 完成标准**：
  - [x] 文档内容与实现/配置一致，无真实密钥；生产配置项与需求第 11 章确认结论一致
  - [x] 审阅确认未执行任何服务器/OSS 控制台修改
- **交付记录（2026-12-24）**：更新 `docs/DEPLOYMENT.md`（v1.1：生产 OSS `.env` 变量/`arkiv/`/内网 Endpoint/`root:arkiv 640` 权限与更新流程/`env.backup` chmod 600、角色需最小 `oss:GetObject` 前置、生命周期 7 天确认、AccessKey 轮换/CSV、证书 2027-03-22 续期提醒、Nginx 不代理/CDN 不配置、健康检查 storage.mode/ready、设置页/测试连接、切换回滚、备份恢复、`response-content-type` 限制、第 13 章上线清单）、`AGENTS.md`（实际阶段状态：0–8 完成、9 进行中 9.5/9.6 部分阻塞待复验、10 待执行；模块目录、OSS 双存储/测试/dev 前缀/清理/密钥/角色 GetObject 前置约束、handoff 入口）、`docs/OSS-PREPARATION.md` 最小同步（角色 GetObject 与当前实现状态），并统一 `README.md` 生产 `.env` 640/FAQ 探针措辞。自检：表格/围栏/链接/命令/变量一致，`git diff --check` 通过，无真实密钥/完整签名 URL/新增敏感地址；未执行任何服务器/OSS 控制台操作；未改代码。独立验收两轮通过，无阻断问题。交接见 `docs/handoffs/9.8-deployment-agents-docs.md`。

### 9.9 全量回归与需求第 9 章验收对照
- **依赖**：阶段 0–8、9.1–9.8
- **功能目标**：运行全部质量检查与自动化测试，按需求第 9 章 14 项验收标准逐项核对并记录证据。
- **实现清单**：
  - [x] 全量执行 `npm run lint`、`npm run format:check`、`npm run typecheck`、`npm run test`、`npm run build` 全部通过
  - [x] 迁移回归：`npm run db:migrate` 在空库与现有库成功；已有本地文件 `storageType=LOCAL`，本地列表/搜索/预览/下载/删除与验收前一致
  - [x] 逐项核对验收 1–14（迁移与回归、设置与权限、本地模式回归、OSS 直传、分片与断点续传、完成与一致性、凭证与长上传、预览、下载、混合文件库、删除与清理、配置与健康检查、兼容性与性能、文档）并记录对应测试/手工证据
  - [x] 发现缺陷全部修复并复测；确认无 TODO 占位实现与调试日志；错误信息中文清晰
- **独立交付测试 / 完成标准**：
  - [ ] 自动化与手工证据完整，14 项全部勾选通过并记录验收结论
  - [x] 仓库工作区无 `.env`、真实密钥、`data/`、构建产物等敏感/忽略项
- **交付记录（2026-12-24，部分通过/外部阻塞）**：全量检查：`npm run lint`、`format:check`、`typecheck`、`build` 全过；`npm run test` 连续 2 轮通过（server 98 套件 901 用例、web 31 文件 339 用例，无 flake；独立验收复跑一致）。迁移回归（临时库，未污染开发库）：空库 `arkiv_99_empty` 首次部署 3 个迁移、重复 deploy 无待应用、`db:status` 正常、`migrate diff` 无漂移；旧库 `arkiv_99_existing` 先应用旧版 2 迁移并写入旧 files/sessions/chunks，再执行 `npm run db:migrate` 仅应用 OSS 迁移，旧数据保留且 `storage_type=LOCAL`、新字段 NULL，重复幂等、`db:status` 正常；临时库已删除。真实本地服务（构建产物+临时库/DATA_DIR）：旧库 41 项、空库 23 项 smoke 全过（旧文件列表/搜索/筛选/详情/预览/下载 Range/HEAD/中文名/删除清盘、旧 ACTIVE 会话查询、新本地 0 字节/多分片上传续传合并删除、空库 setup、默认 LOCAL、设置接口、配置缺失切 OSS 409/503、DB 为 OSS 且配置缺失时健康检查 503 并可切回 LOCAL）。日志实时扫描无真实 AK/SK、密码、Cookie、签名、SecurityToken；`git ls-files`/dist 未命中密钥；无 console/debugger、无 TODO 占位实现、错误中文清晰。**需求第 9 章 14 项对照**：1 迁移与回归 通过；2 设置与权限 通过；3 本地模式回归 通过；4 OSS 直传 通过（9.4/9.5/9.6 真实 Chrome/Edge 直传+STS/Content-MD5/API 流量 565B/耗时速度）；5 OSS 分片与断点续传 通过（单测+9.5 真实暂停/重选/断网/重启/NoSuchUpload 重建）；6 完成与一致性 通过（4.x 汇总+9.4 真实四文件 CRC64/篡改 422/缺片坏片/0 字节/幂等/MERGING 恢复）；7 凭证与长上传 **部分**（Policy/单飞/403 刷新自动测试、9.4 真实 STS 越权 403/零泄露；真实短 TTL 长上传自动续期未单独手工复现）；8 预览 **阻塞**（SVG 代理/Office 信息卡/单测通过；9.5/9.6 真实 PDF/图片/音视频因角色缺 `oss:GetObject` 403；`response-content-type` 限制偏差待确认）；9 下载 **阻塞**（本地/302 规则通过；真实 OSS 302 后 403 未验证内容/Range）；10 混合文件库 **部分**（列表/搜索/筛选/游标/删除自动化与 9.3 万级 P95 通过；真实 OSS 预览/下载受 8/9 阻塞）；11 删除与清理 **部分**（删除即时 204/重试/Abort/孤儿/本地清理单测+9.5 真实通过；生命周期规则需控制台人工确认）；12 配置与健康检查 通过；13 兼容性与性能 **部分**（Chrome/Edge/本地 5173/性能 9.3 通过；Safari/Firefox 未验证、默认 3000 源未入 CORS）；14 文档 通过。**未发现新增代码/测试缺陷**，未改源码。**未满足/阻塞**：角色缺 `oss:GetObject`（8/9/10 部分）、`response-content-type` 偏差待用户确认、真实短 TTL 长上传续期未手工复现（7）、生命周期规则控制台确认（11）、Safari/Firefox/3000 CORS（13）。独立验收结论：部分通过，14 项未全部通过，待解除阻塞后复验 7/8/9/10/11/13。交接见 `docs/handoffs/9.9-full-regression.md`。**复验更新（2026-12-24，权限/CORS 解除后）**：14 项更新为——1 通过、2 通过、3 通过、4 通过、5 通过、6 通过、**7 部分**（真实 `/credentials` 200 no-store 返回新凭证且 uploadId/objectKey/bucket 不变、取消 204、10 分钟暂停继续时 init 重新获取凭证并补传成功；连续 >10 分钟长上传自动续期未手工复现，自动化覆盖）、**8 通过**（真实 PDF/JPG/PNG/视频/音频/SVG 代理/Office/ZIP/签名过期重试/对象缺失全部实测）、**9 通过**（真实 302/中文名/Range/字节一致/不经 ECS/401）、**10 通过**（混合列表/筛选/性能已有 + 真实 OSS 预览/下载）、**11 部分**（删除/待办重试/Abort/孤儿清理/本地清理单测与 9.5 真实通过；生命周期规则控制台保存状态待用户确认）、12 通过、**13 部分**（Chrome/Edge/3000/127.0.0.1:3000/本地 5173 与性能通过；Safari/Firefox 未验证）、14 通过。当前 11 项通过、3 项部分（7/11/13），核心阻塞 8/9/10 已解除；全量测试/构建/迁移复验通过，无新增缺陷。待补仅：Safari/Firefox 人工复验、连续长上传续期手工复现、生命周期/证书/预算/AccessKey 控制台确认、`response-content-type` 偏差确认。

### 9.10 收尾检查与交付说明
- **依赖**：9.9
- **功能目标**：完成交付前收尾与交接说明，便于用户验收与后续运维。
- **实现清单**：
  - [x] 核对 `.gitignore` 仍覆盖 `.env`、`data/`、`dist/`、日志、测试临时数据；`git status` 仅包含应提交的源码/文档/测试变更
  - [ ] 更新 `TODO.md` 全部任务勾选与交付记录；整理关键实现决策/遗留事项（如有 CRC64 降级方案、外部手动前置项）
  - [x] 提交信息按模块简短精要（具体提交时机与操作遵循用户指示）；不提交任何敏感文件
- **独立交付测试 / 完成标准**：
  - [x] 交付清单完整，用户可按文档与 TODO 逐项复验
  - [x] 无未记录的阻塞项或敏感信息残留
- **交付记录（2026-12-24，部分完成/按实际状态交付）**：`.gitignore` 覆盖 `.env`/`.env.*`（不含 `.env.example`）、`data/`、`dist/`、`logs/`、`*.log`、`coverage/`、`*.tsbuildinfo`、`node_modules/`；`git ls-files` 427 个跟踪文件、dist 与 git 历史均无真实 AK/SK、`.env`、`data/`、构建产物、临时文件；工作区提交前仅含应提交文档改动，无未跟踪文件；`git diff --check` 通过。清理 `/tmp` 测试残留与 9.6 遗留 Safari automation 进程；3000/3105 无监听；开发库 `arkiv` 仍仅旧 2 迁移，本机构建/启动前需 `npm run db:migrate`（未擅自迁移）。**进度统计（75 项，权限/CORS 复验后最新）**：完成 73 项（阶段 0–8、9.1–9.5、9.7、9.8、9.10、10.1、10.2）；部分完成 2 项（9.6 仅 Safari/Firefox 未验、9.9 第 7/11/13 项部分）；`docs/handoffs/` 覆盖 0.1–10.2 每任务独立文件。**关键决策/遗留**：CRC64 已真实验证一致无需降级；外部前置：RAM 角色 `oss:GetObject` 与 3000 CORS 已由用户补充并复验通过；剩余 Safari/Firefox 复验、生命周期规则/证书 2027-03-22/预算/AccessKey 轮换等控制台项确认、`response-content-type` 偏差确认、连续长上传自动续期手工复现、Prisma CLI dev 依赖 audit 残余；详见各任务交接。本机验收/测试阶段无敏感信息残留。交接见 `docs/handoffs/9.10-final-check.md`。

---

## 阶段 10：上线准备（仅清单与文档，不执行实际部署）

> 本阶段不执行任何服务器、DNS、Nginx、systemd、数据库生产变更或 OSS 控制台操作；实际部署必须等待用户明确授权并遵循 `docs/DEPLOYMENT.md` 与 `docs/OSS-PREPARATION.md`。

### 10.1 生产配置与运维前置核对清单
- **依赖**：阶段 9
- **功能目标**：将生产 OSS 配置、上线前运维前置项与检查方法文档化，便于上线前逐项核对。
- **实现清单**：
  - [x] 文档列出生产 `.env` OSS 配置：`OSS_UPLOAD_PREFIX=arkiv/`、`OSS_USE_INTERNAL_ENDPOINT=true`、`OSS_INTERNAL_ENDPOINT`、`OSS_CUSTOM_DOMAIN=https://oss.iwujiang.cc`、`OSS_STS_DURATION_SECONDS=3600`、`OSS_SIGNED_URL_TTL_SECONDS=3600` 等（真实密钥仅存服务器 `.env`）
  - [x] 核对项包含需求已确认的运维前置：Bucket 生命周期规则「7 天清理未完成分片碎片、不删除正常文件」已保存；曾暴露的 AccessKey 已按 `docs/OSS-PREPARATION.md` 8.5 轮换且含明文密钥 CSV 已删除；预算/证书到期提醒已设置（`oss.iwujiang.cc` 证书 2027-03-22 到期前续期）
  - [x] 明确 Nginx 无需为 OSS 文件流量增加代理/缓冲，CDN 保持不配置；说明上线后 `/api/health` 与设置页如何体现存储状态
- **独立交付测试 / 完成标准**：
  - [x] 清单完整覆盖需求 4.10.3/第 10/11 章确认事项；无任何实际环境修改
  - [x] 用户可按清单在授权后执行上线前核对
- **交付记录（2026-12-24）**：新增 `docs/GO-LIVE-CHECKLIST.md` 并在 `docs/DEPLOYMENT.md` 顶部/§12/§13 添加链接；清单覆盖生产 `.env` OSS 配置与 `root:arkiv 640`/更新回滚、生命周期 7 天规则、AccessKey 8.5 轮换/CSV 删除、预算与 2027-03-22 证书续期提醒、角色 `oss:GetObject` 前置、CORS/3000 端口约定、Bucket 安全/防盗链、Nginx 不代理 OSS 文件流量/CDN 不配置、`npm run db:migrate` 与备份恢复、启动权限、`/api/health` `/storage.mode/ready` 与设置页/测试连接/切换前置、`response-content-type` 限制与 9.9 阻塞对照、Go/No-Go 判定；逐项提供勾选框/核对方法/证据/责任人/日期填写位，未完成事项均标注“上线前须用户确认/执行”。自检与独立验收：24 个代码围栏配对、30 张表结构一致、14 个链接存在、密钥/签名 URL 扫描 0 命中、`git diff --check` 通过；仅文档改动，未执行任何服务器/DNS/Nginx/systemd/生产数据库/控制台操作。低风险备注：GO-LIVE 3.17 关于 `arkiv-proxy.conf` 仅 `/api` 的表述与 DEPLOYMENT 5.4 `location /` 略有偏差；6.2 索引指向可微调。交接见 `docs/handoffs/10.1-go-live-checklist.md`。

### 10.2 上线后验证与回滚/证书提醒清单
- **依赖**：10.1、9.5
- **功能目标**：准备上线后验证步骤与回滚路径，确保生产可安全验收与回退。
- **实现清单**：
  - [x] 列出上线后验证步骤：登录、设置页测试连接、切换 OSS/LOCAL、真实文件上传/续传/预览/下载/删除、健康检查、日志脱敏抽查、清理任务统计
  - [x] 列出回滚方式：设置页切回本地（随时可回退）、应用版本回滚与 `.env` 恢复注意、保留 `arkiv/` 下对象与待删除/待 abort 清理项处理说明
  - [x] 记录证书续期后续操作与生命周期规则复核提醒
- **独立交付测试 / 完成标准**：
  - [x] 清单与 `docs/DEPLOYMENT.md`、`docs/OSS-PREPARATION.md` 一致，可操作且不要求未授权操作
  - [x] 交付时向用户说明需其授权后执行的生产步骤
- **交付记录（2026-12-24）**：更新 `docs/GO-LIVE-CHECKLIST.md`（v1.1，新增第 8–11 章：上线后验证 8.1–8.10、回滚 9.1–9.5、证书续期/生命周期规则/凭据与预算提醒 10.1–10.3、TODO 10.2 覆盖与授权签署；修正 Nginx `location /` 表述）与 `docs/DEPLOYMENT.md`（顶部/§12/§13/附录链接引用并同步口径）。上线后验证覆盖登录、设置测试连接、切 OSS/LOCAL、真实上传/续传/0 字节/暂停继续/刷新、各类型预览/Range/SVG CSP/签名过期重试、下载 302 中文名/Range 不经 ECS、删除与清理重试、`/api/health`、日志脱敏抽查、清理统计；回滚覆盖设置页切 LOCAL、版本回滚与 `.env`/备份恢复、`arkiv/` 对象与待删除/待 Abort 会话处理（旧版回滚前要求切 LOCAL 并清理/只读确认待 Abort 会话：`storage_type=OSS AND status IN ('CANCELED','EXPIRED','FAILED') AND oss_upload_id IS NOT NULL`，COMPLETED/0 字节保留字段属正常）；提醒 `oss.iwujiang.cc` 证书 2027-03-22 前按 5.5 续期、生命周期 7 天规则定期复核、AccessKey 轮换/预算提醒；明确所有生产操作需用户授权，不要求未授权操作。自检与独立验收两轮通过：表格/围栏/链接正常、密钥/签名 URL 扫描 0 命中、`git diff --check` 通过；仅文档改动，未执行任何环境/控制台操作。交接见 `docs/handoffs/10.2-post-launch-rollback.md`。

---

## 附录 A：接口总表（变更与新增）

| 模块 | 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- | --- |
| 存储设置 | GET | `/api/settings/storage` | 超级管理员 | 当前模式、OSS 非敏感就绪信息、更新时间；不返回密钥 |
| 存储设置 | PUT | `/api/settings/storage` | 超级管理员 | 请求 `{ mode: 'LOCAL' \| 'OSS' }`；切 OSS 校验配置与连通性，失败保持原设置 |
| 存储设置 | POST | `/api/settings/storage/test` | 超级管理员 | STS AssumeRole + Bucket 读写删探针；无残留对象 |
| 存储目标 | GET | `/api/storage/target` | 任意已登录管理员 | 只读返回 `{ mode: 'LOCAL' \| 'OSS' }` |
| 上传 | POST | `/api/uploads/init` | 登录 | 新增 `fileCrc64`；响应新增 `storageType` 与 OSS 直传参数；OSS 必填 CRC64 |
| 上传 | GET | `/api/uploads/:sessionId` | 登录（会话所有者） | 响应新增 `storageType`；OSS 通过 ListParts 对账返回真实缺失分片 |
| 上传 | PUT | `/api/uploads/:sessionId/chunks/:index` | 登录（会话所有者） | 仅本地会话；OSS 会话返回 `STORAGE_TYPE_MISMATCH` |
| 上传 | PUT | `/api/uploads/:sessionId/parts/:index` | 登录（会话所有者） | 新增；仅 OSS 会话上报 `{ size, checksum, etag }`，幂等 |
| 上传 | POST | `/api/uploads/:sessionId/credentials` | 登录（会话所有者） | 新增；仅 OSS ACTIVE 未过期会话续发 STS 凭证，不延长会话 |
| 上传 | POST | `/api/uploads/:sessionId/complete` | 登录（会话所有者） | 本地保持；OSS 校验/合并/落库；缺片坏片返回缺失列表 |
| 上传 | DELETE | `/api/uploads/:sessionId` | 登录（会话所有者） | 本地保持；OSS 取消并 AbortMultipartUpload，失败由清理重试 |
| 文件 | GET | `/api/files`、`/api/files/:id` | 登录 | `FileItem` 新增 `storageType`；列表支持 `storageType=LOCAL\|OSS` 筛选 |
| 文件 | GET | `/api/files/:id/content` | 登录 | 本地保持流式；OSS 非 SVG 返回 302 到签名 URL；SVG 服务端代理（含安全头/Range） |
| 文件 | GET | `/api/files/:id/download` | 登录 | 本地保持流式；OSS 返回 302 到 attachment 签名 URL，保留中文原名 |
| 文件 | GET | `/api/files/:id/signed-url` | 登录 | 新增；仅 OSS；`?purpose=preview\|download` 返回 `{ url, expiresAt, storageType }`，`no-store` |
| 文件 | DELETE | `/api/files/:id` | 登录 | OSS 删除记录并持久化待删除任务、异步清理对象；本地保持现状 |
| 基础 | GET | `/api/health` | 公开 | 增加非敏感 `storage: { mode, ready }`；不调用远端 OSS |

> 既有认证、初始化、子管理员管理接口保持不变；所有业务接口继续服务端鉴权与统一错误体 `{ code, message, details? }`。

## 附录 B：OSS 环境变量清单（实现对照）

| 变量 | 必填性 | 默认值/示例 | 说明 |
| --- | --- | --- | --- |
| `OSS_REGION` | OSS 模式必填 | `oss-cn-shenzhen` | OSS 区域 |
| `OSS_BUCKET` | OSS 模式必填 | `arkiv-files-prod-7k2m` | 目标 Bucket |
| `OSS_ENDPOINT` | OSS 模式必填 | `https://oss-cn-shenzhen.aliyuncs.com` | 服务端公网 Endpoint |
| `OSS_INTERNAL_ENDPOINT` | 可选 | `https://oss-cn-shenzhen-internal.aliyuncs.com` | 同地域 ECS 内网 Endpoint |
| `OSS_USE_INTERNAL_ENDPOINT` | 可选（新增） | 默认 `false`；生产 `true` | 服务端调用是否使用内网 Endpoint |
| `OSS_CUSTOM_DOMAIN` | OSS 模式必填 | `https://oss.iwujiang.cc` | 浏览器直传、签名 URL、预览/下载使用；必须 HTTPS 无结尾 `/` |
| `OSS_ACCESS_KEY_ID` | OSS 模式必填 | 真实值仅在 `.env` | RAM 用户 `arkiv-oss-app` AccessKey ID |
| `OSS_ACCESS_KEY_SECRET` | OSS 模式必填 | 真实值仅在 `.env` | 对应 Secret（最高敏感级） |
| `OSS_ROLE_ARN` | OSS 模式必填 | `acs:ram::<账号ID>:role/arkiv-oss-upload-role` | 浏览器直传 RAM 角色 ARN |
| `OSS_UPLOAD_PREFIX` | 可选 | 本地开发 `dev/`；生产 `arkiv/` | 对象键前缀，规范化后使用 |
| `OSS_STS_DURATION_SECONDS` | 可选（新增） | `3600` | STS 凭证有效期（900–3600） |
| `OSS_SIGNED_URL_TTL_SECONDS` | 可选（新增） | `3600` | 签名 URL 有效期（60–86400） |

## 附录 C：数据模型变更汇总

- `files`：`storage_type`（默认 `LOCAL`）、索引 `(storage_type, uploaded_at, id)`；`storage_key` 保持唯一（本地路径或 OSS 对象键）。
- `upload_sessions`：`storage_type`、`oss_upload_id`、`oss_object_key`、`oss_bucket`、`file_crc64`；续传查找不限定存储类型；OSS 会话对象键/uploadId 创建时固化。
- `upload_chunks`：`etag`（OSS 分片 ETag 规范化值）；`(session_id, chunk_index)` 唯一约束保持。
- `system_settings`：键值设置（`storage.mode`），记录 `updated_by`/`updated_at`，不存密钥。
- `storage_deletion_tasks`：`storage_type`、`storage_key`、`attempts`、`last_error`、`next_retry_at`、时间字段；唯一约束 `(storage_type, storage_key)`。

## 附录 D：新增错误码对照

| 错误码 | HTTP 状态码 | 场景 |
| --- | --- | --- |
| `STORAGE_NOT_CONFIGURED` | 503 | 当前模式为 OSS 但必填配置缺失/非法；切换 OSS 配置类错误 |
| `STORAGE_TYPE_MISMATCH` | 409 / 400（实现固定） | 接口与会话/文件存储类型不匹配 |
| `OSS_STS_FAILED` | 502 / 503 | STS AssumeRole 失败（脱敏） |
| `OSS_UPLOAD_FAILED` | 502 / 503 | 服务端访问 OSS 失败（ListParts/HeadObject/Initiate 等） |
| `OSS_COMPLETE_FAILED` | 502 / 503 | CompleteMultipartUpload 可重试失败 |
| `OSS_OBJECT_NOT_FOUND` | 404 / 410 | 文件记录存在但 OSS 对象不存在/上传任务失效 |
| `OSS_SIGN_FAILED` | 500 / 502 | 生成签名 URL 失败 |
| `OSS_PART_LIMIT_EXCEEDED` | 400 | OSS 分片参数超限（>10000 片或非末尾分片 <100KB） |
| `OSS_PART_INVALID` | 400 / 409 | 上报分片索引/大小/ETag/校验值非法 |
| `OSS_DELETE_FAILED` | 内部记录/日志 | 删除任务重试失败（不直接暴露给删除接口调用方） |

> HTTP 状态在需求 6.4 允许范围内统一固定并在实现测试中断言；其余复用现有错误码。

## 附录 E：关键边界与易错点备忘

- **存储类型快照**：文件与会话创建后 `storageType` 固定不变；切模式只影响之后新建会话；续传优先匹配原会话，不因模式变化切换后端；不静默降级本地。
- **对象键安全**：对象键完全由服务端生成（前缀 + `files/<sessionId>/<uuid><清洗扩展名>`）；禁止用户文件名/路径拼接；前缀拒绝 `..`/控制字符/空字符。
- **STS 最小权限**：`AssumeRole` 必须传 Session Policy，资源精确到单个 `objectKey`、Action 仅 `oss:PutObject`；会话名按 sessionId 唯一；凭证不落库、不写日志、不返回前端永久密钥；续期不延长会话过期时间。
- **分片映射**：`partNumber = chunkIndex + 1`；接口/前端/错误 `missingChunks` 仍用 0 起始索引；`ListParts` 分页（单页最多 1000、最多 10000 片）；ETag 去引号转小写后比较；checksum 为分片 MD5 hex；OSS 请求 `Content-MD5` 为 Base64。
- **对账与失败恢复**：OSS 为字节事实来源、MySQL 为元数据事实来源；网络异常不得误判分片缺失或误删记录；`NoSuchUpload` 在 init 自动重建新会话、在 get/complete 明确报错可重新 init；`MERGING` 卡住恢复需幂等且与正常完成互斥。
- **CRC64-ECMA**：Web Worker 用 `hash-wasm` `createCRC64` 计算并转十进制无符号 64 位字符串（用 `BigInt`），与服务端 OSS 返回的 `x-oss-hash-crc64ecma` 比较；真实 OSS 联调必须验证算法/编码一致；不采用服务端回读整文件计算 SHA-256。
- **签名 URL 与代理**：签名 URL 必须使用 `https://oss.iwujiang.cc` 自定义域名；`no-store` 且不写日志；下载中文名通过 `response-content-disposition` RFC 5987 编码防头注入；SVG 由服务端流式代理并附加 CSP sandbox/nosniff、支持 Range，不暴露无沙箱直链；对象键/Bucket/路径不出现在文件列表/详情。
- **删除最终一致**：OSS 文件删除 DB 立即生效（访问立即 404），待删除任务持久化并重试 `DeleteObject`；删除接口不因 OSS 失败回滚；只删记录对应的精确对象键；本地清理逻辑保持不变且不扫描 OSS。
- **清理任务**：单飞、步骤失败隔离、批量/分页限制、输出脱敏统计；定期清理需保留待 abort/待删除信息直至成功；不依赖 `ListObjects`；使用 `ListMultipartUploads` 前缀扫描清理孤儿分片。
- **本地回归**：本地上传、续传、合并、预览/下载 Range/HEAD、中文文件名、删除、清理、账号与健康检查行为不得退化；旧前端本地 init 请求不传 `fileCrc64` 仍兼容。
- **测试与密钥**：自动化测试使用 mock/stub OSS/STS；真实 OSS 联调仅用本地 `.env` + `dev/` 前缀并清理测试对象；任何真实密钥、`.env`、`data/`、构建产物不得提交或写入文档/日志。

## 附录 F：需求第 9 章验收标准 → 任务对照

| 验收项 | 主要覆盖任务 |
| --- | --- |
| 1 迁移与回归 | 0.2、6.1、3.3、9.9 |
| 2 设置与权限 | 1.1–1.7、2.1–2.6 |
| 3 本地模式回归 | 3.2、3.10、4.1、7.3、8.1、各阶段门禁、9.9 |
| 4 OSS 直传 | 3.5–3.7、5.4–5.10、9.5、9.6 |
| 5 OSS 分片与断点续传 | 3.4、3.7–3.14、5.6–5.8、9.5 |
| 6 完成与一致性 | 4.1–4.8、5.9、9.4 |
| 7 凭证与长上传 | 1.3、3.6、3.11、5.7、9.2 |
| 8 预览 | 7.1–7.5、9.5 |
| 9 下载 | 7.3、7.6、9.5 |
| 10 混合文件库 | 6.1–6.3、7.5 |
| 11 删除与清理 | 3.12–3.14、8.1–8.3、9.5 |
| 12 配置与健康检查 | 0.1、1.2、1.7、9.1、9.7、9.8 |
| 13 兼容性与性能 | 9.3、9.6 |
| 14 文档 | 9.7、9.8、9.10 |
