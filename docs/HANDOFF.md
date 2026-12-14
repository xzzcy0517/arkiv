# arkiv 开发交接文档

> 本文件是跨会话交接的唯一入口，用于避免长上下文幻觉。**每完成一个功能点（TODO 编号项）必须更新本文件**，并保证与代码、TODO 一致。
> 最后更新：2026-12-14 ｜ 最近完成：0.2 ｜ 下一待办：0.3

## 1. 当前进度

- 当前阶段：阶段 0（工程初始化与基础设施）
- 下一待办：**0.3 后端 NestJS 脚手架与配置模块**
- 已完成功能点与提交记录（最新在上）：

| 任务 | 提交 | 验证方式 |
| --- | --- | --- |
| 0.2 本地 MySQL 8 环境 | 见本提交 | `bash scripts/check-mysql.sh` 输出 OK |

> 0.1 中「根脚本」一项依赖 0.3 / 4.1 脚手架，已在脚手架就绪后补齐，不在本轮重复勾选。

## 2. 每次新会话的固定流程

1. 先读：`AGENTS.md`、`需求文档.md`（按需读相关章节）、`TODO.md` 当前待办项、本文件。
2. 一次只做一个功能点（TODO 的编号项，如 0.3）。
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
  - 初始化脚本：`scripts/init-mysql.sql`；连通性检查：`bash scripts/check-mysql.sh`
  - 根目录 `.env` 已配置（被 git 忽略），示例见 `.env.example`。
- ORM 采用 Prisma；密码哈希采用 argon2id；认证用不透明令牌 + httpOnly Cookie `arkiv_session`，数据库只存 SHA-256。
- 所有上传走分片流程；文件与分片存放在 `DATA_DIR`（默认根目录 `./data`），不通过静态服务暴露。
- 时间存 UTC，接口输出 ISO 8601；ID 在 JSON 中输出字符串，文件大小输出 number。
- 代码注释与文档用简体中文，标识符用英文；不实现需求文档第 6 章排除项。
- 电脑防休眠：`caffeinate -dimsu -t 86400` 已在后台运行（pid 记录在 `/tmp/arkiv-caffeinate.pid`）。

## 4. 已完成实现说明

### 0.2 本地 MySQL 8 环境
- `scripts/init-mysql.sql`：创建 `arkiv` 库（utf8mb4_0900_ai_ci）和 `arkiv@localhost`、`arkiv@127.0.0.1` 账号并授 `arkiv.*` 全部权限。
- `scripts/check-mysql.sh`：用 `mysqladmin ping` + 应用账号 `SELECT 1` 检查连通性。注意 shell 变量需用 `${VAR}` 包裹，避免中文全角标点粘连变量名（曾出现 `DB_PORT）` 解析错误）。
- `.env` 已配置 `DATABASE_URL="mysql://arkiv:arkiv_dev_password@localhost:3306/arkiv"`。

## 5. 下一步任务（0.3）要点

- 初始化 NestJS + TS strict + ESLint/Prettier（server workspace，建议 NestJS 11 + Express）。
- 全局前缀 `/api`，监听 `PORT`，关闭 `x-powered-by`，启用 shutdown hooks。
- `@nestjs/config` 加载根目录 `.env`（及可能的 `server/.env`），做环境变量类型/范围/必填校验，启动失败输出清晰中文提示、不打印敏感值。
- 类型安全配置访问，覆盖 `TODO.md` 技术约定中的全部变量与默认值。
- 接入 `cookie-parser`，确认 JSON/urlencoded body 上限，不影响后续原始二进制分片上传（上传路由需原始流解析）。
- 完成标准：`npm run start:dev -w server` 可启动；缺少 `DATABASE_URL` 时给出清晰错误；日志不打印敏感值。

## 6. 交接模板（新建会话时把下一待办编号与验收要求写清楚）

> 请先阅读 `AGENTS.md`、`TODO.md` 中「0.x」、`docs/HANDOFF.md`，然后按其中「每次新会话的固定流程」完成 **0.x**：实现、测试、更新 `TODO.md` 与 `docs/HANDOFF.md`、提交并推送。
