# arkiv

内部使用的**文档资源管理系统**：超级管理员与子管理员登录后，可以上传文件、集中管理、在线预览常见文件、下载源文件并删除文件。

> 当前仓库已完成**项目目录骨架、本地 MySQL 环境与后端 NestJS 脚手架（进度 0.1–0.3）**，尚未编写业务接口。后续将按 `TODO.md` 分阶段实现。

## 功能概览

- **角色与权限**
  - 超级管理员：首次启动时初始化创建；管理子管理员账号（创建、启用/停用、重置密码、删除）；拥有全部文件操作权限。
  - 子管理员：上传、查看、预览、下载、删除文件；可修改本人登录密码；不能管理其他账号。
  - 未登录用户：仅可访问登录页与首次初始化页，不能访问任何文件页面与直链。
- **文件上传（重点）**
  - 单个 / 批量 / 拖拽上传；大文件分片上传与断点续传。
  - 暂停 / 继续 / 取消、失败自动重试、手动重试；同名文件自动重命名。
  - 客户端 Web Worker 计算文件哈希与指纹；服务端流式写盘、流式合并与完整性校验。
  - 支持刷新页面、断网重连、服务重启后的续传。
- **文件管理**
  - 列表分页（游标分页，默认每页 20 条，按上传时间倒序）、文件名模糊搜索、按类型筛选（PDF / Word / Excel / PPT / 图片 / 视频 / 音频 / 其他）。
- **在线预览**
  - PDF（pdf.js，按需加载）、图片（缩放 / 全屏）、视频 / 音频（HTML5 原生播放器，支持 Range 拖动）。
  - Word / Excel / PPT / 压缩包等展示文件信息与下载入口。
- **下载与删除**
  - 流式下载、支持 Range、保留原始中文文件名；删除前二次确认，删除后立即不可访问并清理磁盘文件。
- **账号与安全**
  - 密码哈希存储；登录态存 MySQL 可服务端立即失效；所有业务与文件接口服务端鉴权。

## 技术栈

| 层次 | 选型 |
| --- | --- |
| 运行时 | Node.js ≥ 20 LTS、TypeScript |
| 后端 | NestJS（Express 适配器） |
| 数据访问 | Prisma 或 TypeORM（含数据库迁移） |
| 数据库 | **MySQL 8.0**（InnoDB、utf8mb4；使用本机 MySQL，不使用 Docker / SQLite） |
| 前端 | Vue 3 + TypeScript + Vite + Element Plus + Pinia + Vue Router + Axios |
| 预览与哈希 | pdf.js、浏览器原生音视频播放器、Web Worker（hash-wasm） |
| 文件存储 | 本地磁盘（存储层做接口抽象，后续可替换为对象存储） |
| 定时任务 | 应用内定时任务（过期上传会话与临时分片清理） |

## 仓库当前结构

当前已完成目录骨架与基础配置初始化，尚未编写业务代码：

```text
arkiv/
├── 需求文档.md          # 需求文档（唯一需求事实来源，当前 v0.4）
├── TODO.md              # 开发任务拆解与进度清单（唯一进度事实来源）
├── AGENTS.md            # 面向 AI Agent 的仓库协作说明
├── README.md            # 项目与 Git 仓库说明（本文件）
├── package.json         # 根包，npm workspaces（server、web）
├── .env.example         # 环境变量示例
├── .gitignore
├── server/              # NestJS 后端（已完成后端脚手架与配置模块）
│   └── src/
│       ├── config/      # 配置加载、环境变量校验与类型安全访问
│       ├── prisma/      # ORM / 数据库迁移
│       ├── common/      # 通用异常、拦截器、日志等
│       ├── auth/        # 初始化、登录会话、改密
│       ├── admins/      # 子管理员账号管理
│       ├── files/       # 文件列表、预览、下载、删除
│       ├── uploads/     # 分片上传、合并、断点续传
│       ├── storage/     # 存储层抽象与本地磁盘实现
│       └── tasks/       # 过期会话与临时文件清理任务
├── web/                 # Vue 3 前端（占位 package.json，待初始化框架）
│   └── src/
│       ├── api/         # 请求封装
│       ├── assets/      # 静态资源
│       ├── components/  # 通用组件
│       ├── layouts/     # 页面布局
│       ├── router/      # 路由与守卫
│       ├── stores/      # Pinia 状态（含上传队列）
│       ├── utils/       # 工具函数
│       ├── views/       # 页面
│       └── workers/     # Web Worker（文件哈希/分片校验）
└── data/                # 运行时数据：files/ chunks/ tmp/（git 忽略）
```

## 文档索引

- [需求文档.md](./需求文档.md)：功能需求、权限矩阵、分片上传与断点续传流程、数据库设计、性能/安全/验收标准。
- [TODO.md](./TODO.md)：按阶段拆解的实现任务清单（阶段 0–7）、接口总表、关键边界与易错点备忘。
- [AGENTS.md](./AGENTS.md)：给 AI Agent 的项目约束、协作规范与工作流程。

## 开发路线（详见 TODO.md）

1. **阶段 0**：工程初始化、本地 MySQL 环境、数据库迁移、后端通用基础设施、存储层抽象。
2. **阶段 1**：首次初始化、登录会话、修改密码、子管理员管理（后端）。
3. **阶段 2**：分片上传、断点续传、合并校验、取消、过期清理（后端核心）。
4. **阶段 3**：文件列表/检索、流式下载与预览、Range、删除（后端）。
5. **阶段 4**：前端工程、路由守卫、初始化/登录/账号管理界面。
6. **阶段 5**：文件列表、上传队列、Web Worker 指纹计算与断点续传交互。
7. **阶段 6**：PDF/图片/音视频预览、下载与删除界面。
8. **阶段 7**：安全与性能加固、按需求第 5 章逐条验收、启动文档。

## 本地运行说明

> 完整启动步骤将在阶段 7 完善到本文件与 `TODO.md`。

### 环境要求

- Node.js ≥ 20 LTS
- 本机已安装并启动的 **MySQL 8.0**（不使用 Docker）

### 本地 MySQL 准备（macOS / Linux / Windows 通用）

1. 启动本机 MySQL 8.0 服务：macOS Homebrew 可执行 `brew services start mysql@8.0` 或 `mysql.server start`；Linux 可执行 `sudo systemctl start mysql`；Windows 启动 MySQL80 服务。
2. 使用 root 账号创建数据库 `arkiv`（`utf8mb4` / `utf8mb4_0900_ai_ci`）与应用账号：

   ```bash
   mysql -uroot -p < scripts/init-mysql.sql
   ```

   脚本默认创建应用账号 `arkiv`，密码 `arkiv_dev_password`（仅本地开发用，可按需修改脚本与 `.env`），并将 MySQL 全局时区设置为 UTC（`SET PERSIST time_zone='+00:00'`）。
3. 复制环境变量示例并确认连接信息：

   ```bash
   cp .env.example .env
   # 编辑 .env，将 DATABASE_URL 设为：mysql://arkiv:arkiv_dev_password@localhost:3306/arkiv
   ```

4. 检查连通性：

   ```bash
   bash scripts/check-mysql.sh
   ```

### 当前可用命令（后端脚手架）

```bash
npm install            # 安装根与 workspaces 依赖
npm run dev            # 启动后端开发模式（nest start --watch）
npm run build          # 构建后端到 server/dist
npm run start          # 运行构建产物（需先 build）
npm run lint           # ESLint 检查
npm run format:check   # Prettier 格式检查
npm run typecheck      # TypeScript 严格类型检查
npm run test           # 后端单元/集成测试（Jest）
npm run db:migrate     # 执行数据库迁移（prisma migrate deploy，幂等）
npm run db:migrate:dev -- --name <名称>  # 开发创建迁移（需要 shadow database 权限）
npm run db:generate    # 生成 Prisma Client
npm run db:status      # 查看迁移状态
```

- 启动后端前需存在 `server/` 或项目根目录 `.env`（以根目录 `.env` 为主，已提供 `DATABASE_URL`）；环境变量缺失或非法时启动会直接失败并给出中文提示，不输出敏感值。
- 全局 API 前缀为 `/api`，健康检查、业务接口与数据库迁移将在后续阶段补充。

### 启动流程（随后续阶段补充）

- 配置 `.env` → 安装依赖 → 一条命令执行数据库迁移 → 一条命令启动服务 → 首次访问引导创建超级管理员。
- 运行时数据保存在 `DATA_DIR`（默认 `./data`），包含原始文件、分片临时文件与临时合并文件。

## Git 仓库说明

- **仓库名称**：arkiv
- **远端地址**：`git@github.com:xzzcy0517/arkiv.git`
- **默认分支**：`main`
- **当前状态**：已完成文档、目录骨架与基础配置初始化，尚未编写业务代码；后续按 `TODO.md` 分阶段实现。
- **提交规范**：提交信息简短精要，使用约定式前缀，例如：
  - `docs: ...` 文档变更
  - `feat: ...` 新功能
  - `fix: ...` 修复
  - `chore: ...` 工程配置/杂项
- **不应提交的内容**：`.env`、`data/`（上传文件与分片）、`node_modules/`、构建产物、日志文件、测试临时数据。
- **协作约定**：需求变更需同步更新 `需求文档.md`（递增版本号与修订记录）和 `TODO.md`；完成功能点后勾选 `TODO.md` 中对应项。
- **需求边界**：部署/域名/HTTPS、回收站、文件夹/分类、Office 在线预览、秒传、操作日志等本期不做，详见 `需求文档.md` 第 6 章。
