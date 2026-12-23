# AGENTS.md — arkiv 仓库 Agent 协作说明

本文件面向所有读取本仓库的 AI Agent，用于快速理解项目目标、当前阶段、技术约束与协作规范。开始任何工作前请先阅读本文件与 `需求文档.md`（当前 v0.6 已确认版）；MVP 阶段历史文档已归档至 `docs/archive/mvp-v0.4/`。

## 1. 项目概况

- **项目名称**：arkiv
- **项目定位**：内部使用的文档资源管理系统（简体中文、PC 端浏览器）。
- **核心角色**：超级管理员（初始化创建，不可删除/停用）、子管理员（超管创建，管理文件）、未登录访客（仅可访问登录页与初始化页）。
- **核心闭环**：首次初始化 → 登录 → 上传（分片/断点续传）→ 列表检索 → 在线预览 → 下载 → 删除；以及超级管理员对子管理员的账号管理。
- **文档版本**：当前需求以 `需求文档.md`（**v0.6 已确认版：本地 / OSS 双存储扩展**）为准；MVP v0.4 已完成并归档至 `docs/archive/mvp-v0.4/`（含原需求文档、TODO 与 HANDOFF）；新阶段 TODO 待用户下达开发指令后创建。

## 2. 当前仓库状态（重要）

- 当前处于 **MVP 功能开发已完成（阶段 0–7 验收通过）+ 新阶段「本地 / OSS 双存储扩展」需求已确认、待开发阶段**：
  - 现有代码仍只实现本地磁盘存储（`LocalDiskStorage`），已可完整运行并通过原有测试；
  - `需求文档.md` v0.6（已确认，第 11 章）定义了系统内切换本地/OSS、浏览器 STS 直传 OSS 分片上传与断点续传等新需求（生产对象前缀 `arkiv/`，其余按建议默认）；**尚未开始 OSS 相关代码开发**；待用户下达开发指令后先拆 TODO 再实现。
- 仓库现阶段包含：
  - `需求文档.md`：**当前最新需求唯一事实来源**（v0.6，本地 / OSS 双存储扩展已确认版，含数据模型、接口、安全、验收与已确认事项）。
  - `docs/archive/mvp-v0.4/`：MVP 归档目录（`需求文档.md` v0.4、`TODO.md` 阶段 0–7、`HANDOFF.md` 开发交接记录、`README.md` 归档说明）。
  - `AGENTS.md`：本文件。
  - `README.md`：项目功能、本地开发、命令、环境变量与 Git 仓库说明。
  - `docs/DEPLOYMENT.md`：**生产部署与运维文档**（Ubuntu 22.04 + 本机 MySQL 8 + Nginx + Certbot + systemd，目标地址 `https://arkiv.iwujiang.cc`，含环境盘点、服务器准备、部署、HTTPS、备份恢复、升级回滚与排障）。
  - `docs/OSS-PREPARATION.md`：**阿里云 OSS 前期准备与录屏操作手册**（OSS 开通、Bucket、自定义域名与 HTTPS、免费证书 90 天续期、CORS 与本地 localhost 直传、生命周期、RAM/STS 最小权限与 AccessKey 轮换、公开链接/防盗链、验收与排错；OSS 控制台侧的权威准备依据）。
  - 根配置：`package.json`（npm workspaces）、`.gitignore`、`.env.example`。
  - `server/`、`web/`：现有 NestJS 后端与 Vue 3 前端源码、测试与构建配置。
  - `data/`：运行时数据目录（`files/`、`chunks/`、`tmp/`），仅本地/服务器运行生成，已被 `.gitignore` 忽略，不提交。
- 服务器部署现状：MVP 阶段曾完成本地验收并产出部署文档；截至 2026-12-24，`docs/OSS-PREPARATION.md` 记录项目地址 `https://arkiv.iwujiang.cc` 已可访问、OSS 控制台前期准备已完成（Bucket、域名/HTTPS、CORS、RAM 用户/角色/策略），但服务器 `/opt/arkiv` 的具体部署与线上状态以用户最新说明和 `docs/DEPLOYMENT.md` 为准，本轮未核查或改动服务器。
- **除非用户明确要求，否则不要执行实际部署、安装软件或修改服务器配置，也不要提前编写未请求的业务代码或引入依赖。**
- 当前需求确认后，由用户下达指令再创建新阶段 TODO 并逐项实现；部署/运维操作以 `docs/DEPLOYMENT.md` 为准，OSS 控制台操作以 `docs/OSS-PREPARATION.md` 为准。

## 3. 技术栈与硬性约束

以下约束来自需求文档与用户明确要求，不得擅自更改：

- **运行时**：Node.js ≥ 20 LTS，全栈 TypeScript（strict）。
- **后端**：NestJS（Express 适配器）；ORM 统一使用 **Prisma**（`prisma migrate deploy` 管理迁移），不混用其他 ORM。
- **数据库**：**MySQL 8.0**（InnoDB、utf8mb4），所有业务数据、登录会话、上传会话、分片记录均存 MySQL；**不使用 SQLite**。
- **本地环境**：**直接使用本机安装并启动的 MySQL 8.0，不使用 Docker / Docker Compose**。
- **前端**：Vue 3 + TypeScript + Vite + Element Plus + Pinia + Vue Router + Axios；PDF 预览使用 pdf.js；视频/音频使用浏览器原生播放器。
- **文件存储**：当前实现为本地磁盘（存储层 `StorageService` 抽象）；原始文件与分片放在可配置的 `DATA_DIR` 下，**不得放入静态资源目录直接暴露**。v0.6 需求（已确认，待开发）增加阿里云 OSS 双存储：系统内可切换上传目标，OSS 采用浏览器 STS 临时凭证直传自定义域名 + OSS 分片/断点续传；MySQL 仍是元数据唯一事实来源；**OSS 永久 AccessKey 只保存在服务端 `.env`，不得下发前端、写入日志或提交仓库**。
- **任务调度**：单体应用 + 应用内定时任务（`@nestjs/schedule`），不强制依赖 Redis / 消息队列。
- **密码哈希**：argon2id（`@node-rs/argon2`）。
- **哈希计算**：大文件指纹/哈希在浏览器 Web Worker 中计算（如 `hash-wasm`），不得阻塞页面交互。

### 关键技术约定

- 认证：不透明随机令牌写入 httpOnly Cookie，数据库 `auth_sessions` 只存令牌 SHA-256 哈希；默认 7 天免登录，服务端可立即失效。
- 上传：**所有文件统一走分片上传流程**（小文件视为单分片/0 字节特殊处理）；默认单文件上限 10GB、分片 5MB、同时上传文件数 3、分片并发 3、单分片重试 3 次（均可配置）。OSS 模式沿用同一分片/续传交互，走 OSS `InitiateMultipartUpload / UploadPart / ListParts / CompleteMultipartUpload / AbortMultipartUpload`（0 字节特殊处理）。
- 上传接口必须幂等：唯一约束 `(session_id, chunk_index)`；分片带 MD5 校验；合并必须**流式**（不整文件读入内存）；校验分片与整文件哈希；文件记录与上传会话完成状态在同一数据库事务中提交。
- 断点续传：上传会话与分片状态持久化在 MySQL + 磁盘（OSS 会话额外持久化 `uploadId` 与对象键），服务重启、刷新页面、重连网络后均可续传；本地文件变化（指纹变化）不得误续传；返回真实缺失分片列表（OSS 通过 `ListParts` 对账）。
- 文件列表：游标（keyset）分页避免大偏移量 `OFFSET`；按 `uploaded_at DESC, id DESC`；支持文件名模糊搜索与类型筛选组合。
- 文件访问：预览、下载、删除全部服务端鉴权；下载/预览支持 Range 流式响应；下载保留中文原始文件名；通过随机存储名访问磁盘，禁止路径穿越。
- 界面语言：简体中文；时间统一按 UTC 存储、接口输出 ISO 8601、前端本地化展示。

## 4. 需求边界（本期明确不做）

不要实现以下内容，除非需求文档更新或用户明确要求：

- 云服务器部署、域名、HTTPS、反向代理、备份脚本（部署与运维方案已单列在 `docs/DEPLOYMENT.md`；实际执行需用户明确要求，不得擅自部署或修改服务器）
- 访客/普通用户、自助注册、免登录分享链接
- 回收站与文件恢复
- 文件夹/多级目录、分类、标签、重命名、移动、覆盖更新、版本历史
- Word / Excel / PPT 在线预览或编辑
- 批量打包下载、缩略图、转码、秒传/文件去重
- 操作日志/审计日志、登录失败锁定、验证码、找回密码、第三方登录
- 移动端适配、多租户、Docker

## 5. 工程质量要求

- 代码按**生产可用**标准实现，不接受玩具级实现：
  - 流式读写与背压控制（上传写盘、分片合并、下载/预览/Range）
  - MySQL 事务、索引、连接池、参数化查询/ORM，禁止拼 SQL
  - 统一错误码与异常处理、DTO 入参校验、结构化日志（不打印密码/凭证）
  - 健康检查、优雅退出、启动自检（DB 连通性、数据目录可写）
  - 上传会话归属校验、文件访问鉴权、XSS/路径穿越/响应头注入防护
- 安全默认值：不提交 `.env`、`data/`、上传文件、日志与构建产物；不把明文密码、Cookie、令牌写入日志或响应。
- 文档与注释使用简体中文；代码标识符使用英文。

## 6. 工作流程与协作规范

1. **先读文档**：改动前阅读 `需求文档.md`（当前 v0.6 已确认版）相关章节；需要 MVP 历史实现细节时查阅 `docs/archive/mvp-v0.4/`（需求 / TODO / 交接记录）；涉及 OSS 控制台时阅读 `docs/OSS-PREPARATION.md`；涉及部署/运维时阅读 `docs/DEPLOYMENT.md`。
2. **按 TODO 推进**：MVP 阶段 TODO 已归档；**当前需求已确认，但尚未创建新 TODO、未开始开发**。待用户下达开发指令后，先拆分新阶段 TODO，再按阶段顺序一次聚焦一个功能点实现、验证并勾选进度。
3. **需求变更**：如需调整需求或关键技术决策，先与用户确认；更新 `需求文档.md` 时同步修改版本号和修订记录，待新 TODO 建立后同步调整。
4. **文档优先于猜测**：文档未明确的细节，按需求文档的原则选择生产级默认方案，并在实现中保持与新 TODO 一致。
5. **Git 提交**：提交信息简短精要（如 `feat: 分片上传接口`、`docs: 补充启动说明`）；只提交与当前任务相关的内容，不提交忽略项。
6. **目录规划**（当前实际结构，详见 `README.md`）：
   - `server/src/`：NestJS 后端模块 `config/`、`prisma/`、`common/`、`auth/`、`admins/`、`files/`、`uploads/`、`storage/`、`tasks/`
   - `web/src/`：Vue 3 前端目录 `api/`、`assets/`、`components/`、`layouts/`、`router/`、`stores/`、`utils/`、`views/`、`workers/`
   - `docs/`：`DEPLOYMENT.md`（部署运维）、`OSS-PREPARATION.md`（OSS 控制台准备）、`archive/mvp-v0.4/`（MVP 需求/TODO/HANDOFF 归档）
   - `data/`：运行时数据（`files/`、`chunks/`、`tmp/`，git 忽略）
7. 命令/测试方式以 `README.md` 与 `package.json` 实际脚本为准，不要臆造尚不存在的脚本。

## 7. 常用核对清单

- 修改是否违反「本地 MySQL、不用 Docker」或「不用 SQLite」约束？
- 是否遵循 `需求文档.md` 本期范围（不做项不要顺手加）？
- 是否把某一步写成了非流式整文件读入内存？
- 是否在服务端做了权限校验，而不是只靠前端隐藏？
- 是否可能把敏感信息写入日志/响应？
- 是否更新了对应阶段的需求/进度文档（MVP TODO 已归档；新阶段 TODO 创建后同步勾选）？
