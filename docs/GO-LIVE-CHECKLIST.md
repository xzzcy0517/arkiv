# arkiv 上线前核对清单（生产配置与运维前置）

| 项目 | 内容 |
| --- | --- |
| 文档版本 | v1.0 |
| 编写日期 | 2026-12-24 |
| 对应需求 | [需求文档.md](../需求文档.md) v0.6（4.10.3、第 9/10/11 章） |
| 对应任务 | [TODO.md](../TODO.md) 10.1（阶段 10：上线准备，仅文档核对，不执行实际部署） |
| 关联文档 | [docs/DEPLOYMENT.md](./DEPLOYMENT.md)、[docs/OSS-PREPARATION.md](./OSS-PREPARATION.md)、[README.md](../README.md)、[AGENTS.md](../AGENTS.md) |
| 当前状态 | **初版清单；未执行任何服务器、DNS、Nginx、systemd、生产数据库或阿里云控制台操作。** 所有核对项默认未勾选，须在用户授权后逐项执行并填写证据。 |

> 重要声明：
> - 本清单是上线前的逐项核对与证据记录表，不替代 [docs/DEPLOYMENT.md](./DEPLOYMENT.md) 第 13 章与 [docs/OSS-PREPARATION.md](./OSS-PREPARATION.md)；控制台逐步操作以 OSS 准备手册为准，服务器操作以部署文档为准。若本清单与需求文档或上述文档存在差异，以 `需求文档.md` 与 `docs/DEPLOYMENT.md`、`docs/OSS-PREPARATION.md` 为准。
> - 截至 2026-12-24，本次编写**未核查或修改**服务器 `/opt/arkiv`、DNS、Nginx、systemd、生产数据库或阿里云控制台；服务器实际部署、迁移与线上状态以现场核查为准。
> - 标注 **上线前须用户确认/执行** 的事项涉及阿里云控制台、RAM/费用/证书/提醒或用户决策，必须由用户确认或授权执行；标注 **待用户授权后在服务器执行** 的事项涉及服务器命令/服务/数据库操作，均须用户明确授权后按部署文档执行。本清单不构成执行记录，也不代表任何一项已通过。

## 0. 使用说明与当前已知前置

### 0.1 本清单范围与使用方式

- **适用范围**：本地 / OSS 双存储上线前（启用 OSS 或明确决定先以 LOCAL 上线）的生产配置、OSS 控制台运维前置、服务器迁移/备份/启动权限、上线后健康检查与设置页状态、真实 OSS 已知限制及 Go/No-Go 判定；上线后验证、回滚与证书持续提醒见 TODO 10.2 及 `docs/DEPLOYMENT.md` 第 13 章。
- **填写方式**：
  - `结果` 列统一以 `- [ ] 待核对` 开始；核对通过改为 `- [x] 通过`，阻塞改为 `- [ ] 阻塞：<原因>`，不适用改为 `- [x] 不适用：<原因>`。
  - `证据/记录` 填写截图文件名、控制台路径、命令输出摘要或交接记录链接；`责任人` 填写实际核对人；`日期` 填写核对日期（建议 `YYYY-MM-DD`，涉及 UTC 时间点请注明时区）。
  - 证据文件/截图必须**遮挡密钥、Secret、SecurityToken、Cookie、完整签名 URL 与数据库密码**；不要把 `.env` 内容、真实 AccessKey、完整签名 URL 复制到本清单、聊天或仓库。
  - 未核对/未完成事项必须保留未勾选状态，并在 Go/No-Go 记录中说明；**不得将未执行的控制台操作、未验证的权限或待复验项预先勾选为通过**。
- **证据基线说明**：9.4/9.5/9.6/9.9 等交接记录中的通过项属于开发/测试环境证据（部分为真实 OSS `dev/` 前缀实测），**不等于生产环境已核对**；生产上线前仍须按本清单与 TODO 10.2 复核并记录。
- **先以 LOCAL 上线的情况**：如用户决定暂缓启用 OSS、先以 LOCAL 模式上线，须在 7.4 明确记录该决定；OSS 相关项标记为「暂缓」，不得标记为通过，待启用 OSS 前再按本清单完成。

### 0.2 截至 2026-12-24 的已知阻塞与待确认事项

以下事项来自 TODO 9.5/9.6/9.9/9.10 与交接记录，均**未解除或未确认**；上线前须由用户确认/执行（或书面接受并记录例外）：

| # | 事项 | 截至 2026-12-24 已知状态与影响 | 上线前处理 | 标注 |
| --- | --- | --- | --- | --- |
| 1 | RAM 角色 `arkiv-oss-upload-role` 缺少最小权限 `oss:GetObject` | 9.5/9.6 真实 OSS 预览/下载返回 403 `AccessDenied`（`x-oss-ec 0003-00000001`）；签名 URL 接口本身 200 但 OSS 拒绝；导致 9.9 第 8/9 项阻塞、第 10 项部分 | 在阿里云 RAM 控制台为角色补充最小权限 `oss:GetObject`（建议限定 Bucket 的 `arkiv/` 前缀），完成后按 9.5/9.6 复验预览 Range 与中文文件名下载；**未完成前不得把预览/下载项当就绪** | **上线前须用户确认/执行** |
| 2 | Bucket 生命周期规则保存状态未核验 | 规则 `arkiv-incomplete-multipart-cleanup` 的保存状态无法由应用凭据核验；9.9 第 11 项因此为部分 | 在 OSS 控制台确认「整个 Bucket、文件执行策略不启用、碎片 7 天」已保存并记录截图/日期 | **上线前须用户确认/执行** |
| 3 | 曾暴露 AccessKey 轮换与明文 CSV 清理 | 录屏/创建结果 CSV 曾暴露 RAM 用户 AccessKey；9.9/9.10 将轮换与 CSV 清理列为外部前置，完成状态未确认 | 按 `docs/OSS-PREPARATION.md` 8.5 禁用/删除旧 AK、生成新 AK、更新本地与服务器 `.env` 并验证旧 AK 失效；删除含明文密钥的 CSV | **上线前须用户确认/执行** |
| 4 | 费用预算与证书到期提醒 | 9.10/OSS-PREPARATION 17.1 记录预算提醒、证书提醒尚未确认设置 | 在阿里云费用中心设置预算/余额提醒；设置 2027-02-20 申请新证书、2027-03-15 前完成 OSS 证书托管提醒（当前证书到期 2027-03-22 23:59） | **上线前须用户确认/执行** |
| 5 | 真实 OSS `response-content-type` 限制与需求偏差 | 真实 OSS 对 GET 带 `response-content-type` 返回 400 `InvalidRequest`（`x-oss-ec 0017-00000902`）；当前实现改为不带该参数，依赖上传 MIME + `response-content-disposition`；与需求 4.7/4.8 文字存在偏差 | 用户确认接受当前限制，或决定调整需求/实现（如不可预览类型上传时写入 `application/octet-stream`）；确认结果记入 §5.1 | **上线前须用户确认/执行** |
| 6 | Safari/Firefox 与本地 3000 源 CORS | Chrome/Edge、本地 5173 已验证；Safari/Firefox 未完成核心链路验收；默认 `3000` 本地构建预览源未加入 Bucket CORS（生产 `https://arkiv.iwujiang.cc` 已在 CORS） | 用户确认浏览器覆盖范围并安排 Safari/Firefox 复验；若使用默认 `npm run start`（3000）做本地构建预览，须按 OSS-PREPARATION 6.3 补充 `http://localhost:3000`、`http://127.0.0.1:3000`，或固定使用 `PORT=5173 npm run start` | **上线前须用户确认/执行** |
| 7 | 真实短 TTL 长上传自动续期未单独手工复现 | 自动化测试覆盖 STS Session Policy/续期单飞/403 刷新；9.4 验证 STS 越权 403/零泄露；真实短 TTL 长上传自动续期尚未单独手工复现（9.9 第 7 项部分） | 用户确认是否需要在 Go 前单独手工复现（建议纳入 10.2 验收或使用测试环境缩短 TTL 验证）；自动化证据作为参考 | **上线前须用户确认/执行** |
| 8 | 生产服务器部署、迁移与备份状态未核查 | 9.10 记录本机开发库仍只有旧 2 个迁移，本机未擅自迁移；生产 `/opt/arkiv` 部署、构建、备份与迁移状态以现场为准 | 用户授权后在服务器核对/执行 `npm run db:migrate`、构建、备份与权限检查（见 §3）；本清单未执行 | **上线前须用户确认/执行（授权后）** |
| 9 | Prisma CLI 传递依赖 audit 残余 | `npm audit` 有 4 个 high 来自 Prisma CLI 传递依赖（运行时未加载，修复需升级 Prisma 破坏性变更），9.2/9.10 已记录 | 记录为后续评估项；若团队安全策略要求零 high，须在 Go 前另行决策（不阻塞常规上线，但需在签署记录中注明） | 记录/后续评估 |

> 以上为编写时已知事项，不代表完整清单；现场核对可能发现其他问题，均须按本清单记录并按 7.1 判定 Go/No-Go。

### 0.3 TODO 10.1 要求覆盖索引

| TODO 10.1 / 阶段 10 要求 | 本清单章节 |
| --- | --- |
| 生产 `.env` OSS 配置（`arkiv/`、内网 Endpoint、自定义域名、TTL、占位符、密钥仅存服务器 `.env`、`root:arkiv 640` 与更新流程） | §1 |
| 运维前置：生命周期、AccessKey 轮换/CSV、预算与证书提醒、角色 `oss:GetObject`、CORS/本地端口、Bucket 私有/公共访问阻止/版本控制/防盗链/HTTPS、Nginx 不代理/不缓冲、CDN 不配置、数据库迁移、备份恢复、服务启动权限 | §2、§3 |
| 上线后 `/api/health`（`storage.mode/ready`）与系统设置页状态、测试连接与切换 OSS/LOCAL 前置 | §4 |
| `response-content-type` 实际限制与 disposition 策略、真实 OSS 已知验证/阻塞（9.9 对照）、未完成/待用户控制台操作标注 | §0.2、§5、§7.3 |
| 需求 4.10.3 / 第 10/11 章确认事项覆盖 | §6 |
| Go/No-Go 判定与授权后执行顺序 | §7 |

## 1. 生产 `.env` 配置与权限

> 生产环境变量文件固定为 `/opt/arkiv/.env`（根目录 `.env`），**不要创建 `server/.env`**。真实 AccessKey/Secret/Role ARN 只写服务器 `.env`，不得写入本清单、仓库、日志、聊天或截图。

### 1.1 生产 `.env` 核对模板（占位符）

以下为生产启用 OSS 时的建议内容模板；`<...>` 为占位符，实际值仅在服务器 `.env` 中填写，**本文件不记录真实值**。完整说明见 `docs/DEPLOYMENT.md` 4.2 与附录 B：

```dotenv
NODE_ENV=production
PORT=3000
LOG_LEVEL=info

# 本机 MySQL 8.0（不是 Docker/SQLite）；密码使用强随机值，建议 hex 避免 URL 编码问题
DATABASE_URL="mysql://arkiv:<ARKIV_DB_PASSWORD>@127.0.0.1:3306/arkiv"
DB_POOL_SIZE=10

# 绝对路径；归属 arkiv:arkiv，可写
DATA_DIR=/opt/arkiv/data

MAX_FILE_SIZE=10737418240
CHUNK_SIZE=5242880
UPLOAD_MAX_FILES=3
UPLOAD_CHUNK_CONCURRENCY=3
UPLOAD_CHUNK_RETRY=3

AUTH_SESSION_TTL_DAYS=7
# 生产 HTTPS 必须为 true；HTTP 访问会无法登录
COOKIE_SECURE=true

UPLOAD_SESSION_TTL_DAYS=7
CLEANUP_CRON="0 * * * *"
MERGE_STALE_MINUTES=30
PAGE_SIZE=20

# ===== 阿里云 OSS（生产启用 OSS 时；真实密钥只写服务器 .env）=====
OSS_REGION=oss-cn-shenzhen
OSS_BUCKET=arkiv-files-prod-7k2m
OSS_ENDPOINT=https://oss-cn-shenzhen.aliyuncs.com
OSS_INTERNAL_ENDPOINT=https://oss-cn-shenzhen-internal.aliyuncs.com
OSS_USE_INTERNAL_ENDPOINT=true
OSS_CUSTOM_DOMAIN=https://oss.iwujiang.cc
OSS_ACCESS_KEY_ID=<RAM 用户 arkiv-oss-app 的 AccessKey ID>
OSS_ACCESS_KEY_SECRET=<RAM 用户 arkiv-oss-app 的 AccessKey Secret>
OSS_ROLE_ARN=acs:ram::<账号ID>:role/arkiv-oss-upload-role
OSS_UPLOAD_PREFIX=arkiv/
OSS_STS_DURATION_SECONDS=3600
OSS_SIGNED_URL_TTL_SECONDS=3600
```

> 说明：`OSS_ENDPOINT` 即使启用内网 Endpoint 仍需配置且合法；`OSS_USE_INTERNAL_ENDPOINT=true` 时 `OSS_INTERNAL_ENDPOINT` 必填且合法，仅服务端调用 OSS API 使用；浏览器直传、签名 URL、预览/下载**始终**使用 `OSS_CUSTOM_DOMAIN`，不使用内网端点或 Bucket 默认 `*.aliyuncs.com` 域名。修改 `.env` 后需重启 `arkiv` 生效（仅改 OSS 变量不需要重新构建）。

### 1.2 生产 `.env` 逐项核对表

> 核对 `.env` 时不要 `cat`/`sed` 整文件或把含密钥行输出到终端/截图；对 AccessKey/Secret/数据库密码只检查是否存在/非空或通过设置页布尔值与测试连接验证。以下命令均为只读；涉及服务器命令须**待用户授权后在服务器执行**。

| # | 核对项与上线要求 | 核对方法 | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- |
| 1.1 | `/opt/arkiv/.env` 存在、归属 `root:arkiv`、权限 `640`；`arkiv` 服务用户可读不可写；存在根 `.env` 且无 `server/.env`；未被 Git 跟踪 | `stat -c '%U:%G %a' /opt/arkiv/.env` 应为 `root:arkiv 640`；`runuser -u arkiv -- test -r /opt/arkiv/.env`；`if runuser -u arkiv -- test -w /opt/arkiv/.env; then echo WRITABLE; else echo read-only; fi` 应为 read-only；`test ! -e /opt/arkiv/server/.env`；`git -C /opt/arkiv ls-files -- '.env'` 应为空 | - [ ] 待核对 | （填写：命令输出摘要/截图，不含密钥） | （填写） | （填写） |
| 1.2 | 基础生产变量：`NODE_ENV=production`、`PORT=3000`、`COOKIE_SECURE=true`、`DATA_DIR=/opt/arkiv/data`、`DATABASE_URL` 指向 `127.0.0.1:3306/arkiv` 的专用强密码账号（非本地弱密码） | 只读查看非敏感行（见下方命令块）；`DATABASE_URL` 仅检查形态/通过启动健康检查验证，不输出密码；确认 `DATA_DIR` 绝对路径且可写（§3.2） | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 1.3 | `OSS_REGION=oss-cn-shenzhen`、`OSS_BUCKET=arkiv-files-prod-7k2m`、`OSS_ENDPOINT=https://oss-cn-shenzhen.aliyuncs.com`，与 OSS 控制台 Bucket 实际属性一致 | 只读查看非敏感行；与 OSS 控制台 Bucket 概览（地域/Bucket 名）核对；设置页快照应显示相同 Region/Bucket 与服务端 Endpoint | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 1.4 | `OSS_USE_INTERNAL_ENDPOINT=true`；`OSS_INTERNAL_ENDPOINT=https://oss-cn-shenzhen-internal.aliyuncs.com`（合法 http/https URL）；`OSS_ENDPOINT` 仍配置合法；仅服务端 API 使用内网 Endpoint，浏览器/签名 URL 不使用内网 Endpoint | 只读查看非敏感行；设置页快照「服务端 Endpoint」显示「内网」及内网地址；启动/测试连接成功（§4.3/§4.4） | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 1.5 | `OSS_CUSTOM_DOMAIN=https://oss.iwujiang.cc`：必须 HTTPS、不带结尾 `/`；与 Bucket 自定义域名、HTTPS 证书及 CORS 一致 | 只读查看非敏感行；设置页「自定义访问域名」显示一致；`openssl` 核对证书主题/有效期（§2.1） | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 1.6 | `OSS_ACCESS_KEY_ID` 与 `OSS_ACCESS_KEY_SECRET` 已填写为 RAM 用户 `arkiv-oss-app` 的**新 AccessKey**（非主账号 AK、非已暴露旧 AK）；真实值仅存服务器 `.env` | 仅检查非空：`grep -cE '^OSS_ACCESS_KEY_ID=.+' /opt/arkiv/.env` 与 `grep -cE '^OSS_ACCESS_KEY_SECRET=.+' /opt/arkiv/.env` 均为 1（不输出值）；设置页 AccessKey 仅显示「已配置」；确认轮换完成（§2.5）；测试连接成功 | - [ ] 待核对 | （填写：仅记录「已配置/已轮换」与日期，不记录密钥） | （填写） | （填写） |
| 1.7 | `OSS_ROLE_ARN` 与阿里云 RAM 角色 `arkiv-oss-upload-role` 的 ARN 一致（形如 `acs:ram::<账号ID>:role/arkiv-oss-upload-role`）；角色信任当前账号、最大会话 1 小时、策略含上传/取消/对账及最小 `oss:GetObject` | 设置页「Role ARN」显示已配置且值正确；与 RAM 控制台角色详情核对；检查角色策略（§2.4）；不在文档记录真实账号 ID 之外的新敏感信息 | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 1.8 | `OSS_UPLOAD_PREFIX=arkiv/`（生产强制）；不含 `..`、控制字符、空字符、`* ? \ #`；与本地开发 `dev/` 严格隔离，不触碰生产前缀下的测试对象 | 只读查看非敏感行；设置页「上传前缀」显示 `arkiv/`；确认本地 `.env` 仍为 `dev/`；`NODE_ENV=production` 时设为其他值会被配置校验拒绝 | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 1.9 | `OSS_STS_DURATION_SECONDS=3600`（允许 900–3600，不超过角色最大会话 1 小时）；`OSS_SIGNED_URL_TTL_SECONDS=3600`（允许 60–86400，实际不超过临时凭证剩余有效期） | 只读查看非敏感行；设置页或启动日志无配置问题（`missingVariables`/`issues` 为空）；无需为上线调整默认值 | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 1.10 | 其他运行配置与部署文档附录 B 一致（`MAX_FILE_SIZE`、`CHUNK_SIZE`、`UPLOAD_*`、`AUTH_SESSION_TTL_DAYS`、`UPLOAD_SESSION_TTL_DAYS=7`、`CLEANUP_CRON`、`MERGE_STALE_MINUTES`、`PAGE_SIZE` 等）；未直接使用本地开发 `scripts/init-mysql.sql` 或弱密码 | 只读查看非敏感行；对照 `docs/DEPLOYMENT.md` 4.2/附录 B；启动健康检查与业务验收通过 | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 1.11 | 仓库、构建产物、文档、日志、聊天中无真实 AccessKey/Secret/SecurityToken/完整签名 URL/`.env` 内容；本地 `.env`（`dev/`）与服务器 `.env`（`arkiv/`）不混淆、不互相复制密钥到文档 | 按 §5.4 仓库与日志抽查；`git -C /opt/arkiv ls-files` 不含 `.env`；不把 `.env` 提交、不打印；截图遮挡 | - [ ] 待核对 | （填写：扫描计数/结果） | （填写） | （填写） |

**只读查看非敏感变量（在服务器执行，不输出密钥与数据库连接串）：**

```bash
grep -E '^(NODE_ENV|COOKIE_SECURE|PORT|DATA_DIR|OSS_REGION|OSS_BUCKET|OSS_ENDPOINT|OSS_INTERNAL_ENDPOINT|OSS_USE_INTERNAL_ENDPOINT|OSS_CUSTOM_DOMAIN|OSS_UPLOAD_PREFIX|OSS_STS_DURATION_SECONDS|OSS_SIGNED_URL_TTL_SECONDS)=' /opt/arkiv/.env
```

请只把上述命令输出中不含密钥的行粘贴到证据记录；`DATABASE_URL`、`OSS_ACCESS_KEY_ID`、`OSS_ACCESS_KEY_SECRET` 的核对应仅通过非空计数/启动健康检查/设置页与测试连接完成。

### 1.3 权限、更新与回滚流程

- **权限要求**：生产 `.env` 固定 `root:arkiv 640`（root 编辑，systemd `User=arkiv`、`Group=arkiv` 只读）；不要设为 `644`（其他用户可读）或 root 所有的 `600`（`arkiv` 服务读不到导致启动失败）。仅在单用户本地开发环境，`.env` 归属当前用户时可用 `600`。备份脚本复制出的 `env.backup` 显式 `chmod 600`（root 600），同属最高敏感级。
- **更新流程（仅在用户授权并需要修改 `.env` 时执行，按 `docs/DEPLOYMENT.md` 4.2）**：

```bash
# 1. 先做仅 root 可读的备份（不覆盖旧备份）
install -m 600 /opt/arkiv/.env "/root/arkiv-env.backup.$(date -u +%Y%m%dT%H%M%SZ)"
# 2. 编辑 /opt/arkiv/.env（不要在命令行参数、日志、聊天中回显密钥）
# 3. 保持属主与权限
chown root:arkiv /opt/arkiv/.env && chmod 640 /opt/arkiv/.env
# 4. 确认服务用户可读（不输出文件内容）
runuser -u arkiv -- test -r /opt/arkiv/.env && echo "arkiv can read .env"
# 5. 重启并检查健康状态（仅改 OSS 变量不需要重新构建）
systemctl restart arkiv
curl -fsS http://127.0.0.1:3000/api/health | python3 -m json.tool
```

- 更改 OSS 配置（含轮换 AccessKey）后，须由超级管理员在「系统设置 → 存储设置」执行「测试 OSS 连接」，并按 TODO 10.2 做一次真实上传/预览/下载验证；若配置错误导致 OSS 模式不可用：应用仍会启动，`/api/health` 返回 503 且 `storage.ready=false`（不会调用远端 OSS），可修正 `.env` 后重启，或登录后在设置页切回「本地磁盘」。
- 回滚 `.env`：用备份恢复（保持 `root:arkiv 640`）→ 重启 → 核对 `/api/health` 与设置页测试连接；不要用旧备份覆盖后不检查权限。
- 安全：不要在 shell 历史、终端录屏、聊天或截图中暴露密钥；如怀疑泄露，按 `docs/OSS-PREPARATION.md` 8.5 立即轮换并记录。

| # | 核对项 | 核对方法 | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- |
| 1.12 | 初始权限与属主符合 `root:arkiv 640`；服务用户只读、root 可写 | 同 §1.2 第 1.1 项命令；记录 `stat` 输出 | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 1.13 | 已确认并演练更新流程：备份 600 → 编辑 → 权限保持 → 可读检查 → 重启 → 健康检查 → 设置页测试连接；备份路径与回滚步骤已记录 | 记录操作人/授权范围/命令执行结果；仅在用户授权后实际更新；未实际执行的项保留未勾选 | - [ ] 待核对 | （填写：备份文件名/授权记录） | （填写） | （填写） |
| 1.14 | 备份脚本产出的 `env.backup` 权限为 root `600`；备份目录与备份介质权限受控 | 见 §3.3；`stat -c '%a %U:%G' /var/backups/arkiv/<时间戳>/env.backup` | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 1.15 | 已阅读并接受：`OSS` 故障不自动降级本地；配置不完整时应用仍启动但健康检查 503；切回 LOCAL 始终允许且不影响已有文件/会话 | 阅读需求 4.1/4.10 与 `docs/DEPLOYMENT.md` 13.3/13.4；在 Go/No-Go 记录确认 | - [ ] 待核对 | （填写） | （填写） | （填写） |

## 2. 阿里云 OSS 控制台运维前置（上线前须用户确认/执行）

> 以下事项涉及阿里云 OSS/RAM/费用中心/日历提醒，**均须由用户确认或执行**；本清单编写时未执行任何控制台操作。`docs/OSS-PREPARATION.md` 中记录已于 2026-12-23/24 完成的配置（Bucket、自定义域名/HTTPS、CORS 等）上线前仍须在控制台复核当前状态并记录证据。控制台路径与详细截图核对以 `docs/OSS-PREPARATION.md` 为准。

### 2.1 Bucket 安全、自定义域名与 HTTPS

| # | 核对项与上线要求 | 核对方法 | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- |
| 2.1 | Bucket `arkiv-files-prod-7k2m`（华南 1 深圳）、标准存储、**私有**、**阻止公共访问开启**、**版本控制关闭**；不改为公共读、不开启公共读前缀 | OSS 控制台 → Bucket 概览/权限控制/版本控制；与 `docs/OSS-PREPARATION.md` 9.1 对照；**上线前须用户确认/执行**（OSS-PREPARATION 记录已创建，复核当前状态） | - [ ] 待核对 | （填写：截图文件名/日期） | （填写） | （填写） |
| 2.2 | 自定义域名 `oss.iwujiang.cc` 已绑定并生效；CNAME 指向该 Bucket；HTTPS 证书托管有效；当前证书 `cert-aia78` 到期 **2027-03-22 23:59**（到期前按 OSS-PREPARATION 5.5 续期） | 控制台 → Bucket 配置 → 域名管理/证书托管；执行下方 `openssl` 核对 subject/issuer/notAfter；确认首页/无痕访问 HTTPS 无证书告警；**上线前须用户确认/执行** | - [ ] 待核对 | （填写：openssl 输出摘要） | （填写） | （填写） |
| 2.3 | 不配置公开读 Bucket Policy/公共读前缀；不将 Bucket ACL 改为公共读；「强制 HTTPS Bucket Policy」为可选加固（OSS-PREPARATION 附录 A），默认不启用，如用户另行确认启用则记录 | 控制台 → 权限控制/Bucket Policy/阻止公共访问；可选：匿名访问测试对象应返回 403 `AccessDenied`（验证私有，不暴露正式文件）；**上线前须用户确认/执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |

**HTTPS 证书到期核对（只读，在可访问公网的机器执行）：**

```bash
openssl s_client -connect oss.iwujiang.cc:443 -servername oss.iwujiang.cc </dev/null 2>/dev/null \
  | openssl x509 -noout -subject -issuer -dates
```

> 预期当前证书 `CN=oss.iwujiang.cc`、有效至 2027-03-22；若结果不同，以控制台实际证书为准并记录。证书过期会导致直传、预览、下载全部失败；到期前按 `docs/OSS-PREPARATION.md` 5.5 重新申请并覆盖 OSS 证书托管（免费证书不支持续费/自动同步）。

### 2.2 CORS 与本地端口约定

- Bucket CORS 来源必须**精确匹配协议 + 主机 + 端口**，每行一个，不使用 `*`，不带结尾 `/`；规则按顺序匹配，CORS 规则生效可能有延迟（控制台提示最长约 15 分钟），浏览器可能缓存预检结果。
- 现行约定（详见 `docs/OSS-PREPARATION.md` 6.1/6.3 与 `docs/DEPLOYMENT.md` 13.1）：
  - 生产来源：`https://arkiv.iwujiang.cc`；
  - 本地开发：`http://localhost:5173`、`http://127.0.0.1:5173`；
  - **默认 `3000` 本地生产构建预览源当前未包含**：如使用默认 `npm run start`（PORT=3000）做本地构建预览，须按 OSS-PREPARATION 6.3 补充 `http://localhost:3000`、`http://127.0.0.1:3000`；或使用 `PORT=5173 npm run start` 访问 5173（已在 CORS 中）。生产部署页面为 `https://arkiv.iwujiang.cc`，不依赖 3000 源；若修改本地端口/主机或使用 `localhost` 与 `127.0.0.1` 不同写法，须按实际 Origin 同步补充。

| # | 核对项与上线要求 | 核对方法 | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- |
| 2.4 | CORS 来源精确列出生产 `https://arkiv.iwujiang.cc` 与约定本地来源 `http://localhost:5173`、`http://127.0.0.1:5173`；如使用 3000 本地构建预览则已补充 `http://localhost:3000`、`http://127.0.0.1:3000`；不使用 `*`、无结尾 `/` | OSS 控制台 → 数据安全 → 跨域设置；核对来源列表；执行下方预检命令；**上线前须用户确认/执行**（OSS-PREPARATION 6.1 记录生产+5173 已保存并预检通过，复核当前状态） | - [ ] 待核对 | （填写：来源列表摘要/截图） | （填写） | （填写） |
| 2.5 | 允许 Methods：`GET`、`POST`、`PUT`、`DELETE`、`HEAD`；允许 Headers：`*`；暴露 Headers 每行一个：`ETag`、`x-oss-request-id`、`Content-Range`、`Accept-Ranges`、`Content-Length`、`Content-Disposition`；缓存时间 `600` 秒；勾选 `Vary: Origin` | 控制台跨域设置逐项核对；预检响应应包含 `Access-Control-Allow-Origin`（与请求 Origin 一致）、`Access-Control-Allow-Methods`、`Access-Control-Expose-Headers` 六项、`Vary: Origin`；**上线前须用户确认/执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 2.6 | CORS 预检实测通过：生产来源返回 200/204 且响应头正确；本地 5173 返回对应来源；如使用 3000 源则 3000 预检也已通过（当前未加入时应返回 403，属已知本地构建限制） | 执行下方 `curl -X OPTIONS` 预检；等待最长约 15 分钟生效，必要时清缓存/无痕窗口重试；记录 HTTP 状态与关键响应头（不记录任何密钥）；**上线前须用户确认/执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 2.7 | 用户已确认本地浏览器/端口范围与 3000 源处理方式（补充 CORS 或固定 5173）；若选择补充 3000 源，已按 OSS-PREPARATION 6.3 保存并复验 | 记录决定、操作人与日期；如补充 3000 源，等待生效后用 3000 来源预检 | - [ ] 待核对 | （填写：决定/日期） | （填写） | （填写） |

**CORS 预检（只读，公网机器执行）：**

```bash
# 生产来源
curl -i -X OPTIONS 'https://oss.iwujiang.cc/' \
  -H 'Origin: https://arkiv.iwujiang.cc' \
  -H 'Access-Control-Request-Method: PUT' \
  -H 'Access-Control-Request-Headers: content-type,x-oss-security-token'

# 本地开发来源
curl -i -X OPTIONS 'https://oss.iwujiang.cc/' \
  -H 'Origin: http://localhost:5173' \
  -H 'Access-Control-Request-Method: PUT' \
  -H 'Access-Control-Request-Headers: content-type,x-oss-security-token'

# 可选：如计划使用默认 3000 本地构建预览，须先完成 CORS 补充再验证
curl -i -X OPTIONS 'https://oss.iwujiang.cc/' \
  -H 'Origin: http://localhost:3000' \
  -H 'Access-Control-Request-Method: PUT' \
  -H 'Access-Control-Request-Headers: content-type,x-oss-security-token'
```

> 预期生产与已配置来源返回 `Access-Control-Allow-Origin` 等于请求 Origin，暴露 Headers 含六项，`Vary: Origin`；当前未配置 3000 源时返回 403 属已知限制（9.6 记录），不能作为生产阻塞（生产页面为 `https://arkiv.iwujiang.cc`），但若决定使用 3000 本地预览则须补充并复验。

### 2.3 生命周期规则（7 天清理未完成分片碎片）

| # | 核对项与上线要求 | 核对方法 | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- |
| 2.8 | 规则 `arkiv-incomplete-multipart-cleanup` 已保存：生效范围为**整个 Bucket**；对象标签/文件大小关闭；排除部分对象/允许前缀重叠关闭；**文件执行策略为「不启用」**；**碎片执行策略为指定天数 `7` 天**；规则列表显示已保存 | OSS 控制台 → Bucket → 数据管理 → 生命周期，查看规则列表并点开核对；按 `docs/OSS-PREPARATION.md` 7.1 逐项核对：只清理超过 7 天的未完成分片碎片、**不删除正常文件、不转储正常文件**；保存截图并记录确认日期；**上线前须用户确认/执行**（应用凭据无法核验保存状态，9.9 第 11 项待确认） | - [ ] 待核对 | （填写：控制台截图/日期） | （填写） | （填写） |
| 2.9 | 不存在会删除/转换正常文件的文件生命周期规则；生命周期仅作为应用清理任务（取消/过期 Abort、孤儿分片扫描）的兜底 | 检查生命周期规则文件执行策略为不启用；确认没有「文件过期删除」「存储类型转换」等规则；记录本季度复核计划；**上线前须用户确认/执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |

> 说明：生命周期规则创建后 24 小时内加载，加载完成后每天执行；它只清理未完成多段上传的碎片，不会删除已完成的正常对象。应用自身清理任务仍是主路径（`UPLOAD_SESSION_TTL_DAYS=7` 对齐）。不要在此配置正常文件过期删除或存储类型转换。上线前与每季度按 `docs/DEPLOYMENT.md` 13.7 复核保存状态。

### 2.4 RAM 用户、RAM 角色与最小权限（含 `oss:GetObject` 阻塞）

| # | 核对项与上线要求 | 核对方法 | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- |
| 2.10 | RAM 用户 `arkiv-oss-app` 仅编程访问、非控制台登录；绑定 `arkiv-oss-app-policy`：对象 `PutObject`/`GetObject`/`DeleteObject`/`AbortMultipartUpload`/`ListParts`，Bucket 级 `ListMultipartUploads`，限定到 `arkiv-oss-upload-role` 的 `sts:AssumeRole`；无 `ListObjects`/`ListBuckets`/Bucket 管理权限；未使用主账号 AK | RAM 控制台 → 身份管理 → 用户 → `arkiv-oss-app` → 权限管理/凭证管理；核对策略 JSON（`docs/OSS-PREPARATION.md` 8.2）；确认 AccessKey 仅为新的 RAM 用户 AK；**上线前须用户确认/执行** | - [ ] 待核对 | （填写：策略名/核对人，不含密钥） | （填写） | （填写） |
| 2.11 | RAM 角色 `arkiv-oss-upload-role` 信任当前云账号、最大会话 1 小时、ARN 与 `.env` 的 `OSS_ROLE_ARN` 一致；仅绑定 `arkiv-oss-upload-policy`（不绑定 `arkiv-oss-app-policy`）；含上传/取消/对账最小权限 `oss:PutObject`、`oss:AbortMultipartUpload`、`oss:ListParts`；不含 `DeleteObject`/`ListObjects`/`ListBuckets`/Bucket 管理权限 | RAM 控制台 → 角色 → 权限管理/信任策略；核对策略 JSON；确认 `OSS_ROLE_ARN` 一致；**上线前须用户确认/执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 2.12 | **角色具备最小权限 `oss:GetObject`**（用于 STS 签名 URL 预览/下载）；建议资源限定到 `arkiv-files-prod-7k2m/arkiv/*`，不扩大到不必要范围；上传 Session Policy 仍仅对单对象 `oss:PutObject`，签名 Session Policy 仅对单对象 `oss:GetObject` | **当前阻塞，尚未具备（9.5/9.6 真实预览/下载 403 `AccessDenied`）**。RAM 控制台 → 角色 `arkiv-oss-upload-role` → 权限管理 → 编辑 `arkiv-oss-upload-policy` 增加 `oss:GetObject`（示意策略见下）；保存后**按 9.5/9.6 复验真实预览（图片/PDF/音视频/Range）与 OSS 下载（中文名/Range/续传）**；**未完成前不得把预览/下载项当就绪**；**上线前须用户确认/执行** | - [ ] 待核对 | （填写：策略保存截图/复验记录与日期） | （填写） | （填写） |
| 2.13 | 已理解「测试 OSS 连接」不验证角色 `oss:GetObject`/角色实际 OSS 权限与浏览器直传，不能以连接测试成功代替真实预览/下载验收 | 阅读 §4.3/§5.4；在 7.3 记录真实预览/下载复验结果；**上线前须用户确认/执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |

角色 `arkiv-oss-upload-policy` 最小权限示意（**仅示意，须由用户在控制台确认/应用；不要把真实密钥写入策略）**：

```json
{
  "Version": "1",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "oss:PutObject",
        "oss:GetObject",
        "oss:AbortMultipartUpload",
        "oss:ListParts"
      ],
      "Resource": "acs:oss:*:*:arkiv-files-prod-7k2m/arkiv/*"
    }
  ]
}
```

> 策略说明：资源按生产前缀 `arkiv/*` 最小化；如控制台已有策略使用 Bucket 全对象范围，按 `docs/OSS-PREPARATION.md` 8.3 的实现后补充建议收紧到 `arkiv/` 前缀。`oss:GetObject` 是签名 URL 预览/下载必需；Session Policy 只能收窄、不能放大角色自身权限，因此角色本身必须具备该权限。不要给角色 `oss:DeleteObject`、`oss:ListObjects`、`oss:ListBuckets` 或 Bucket 管理权限。角色最大会话时间保持 1 小时与 `OSS_STS_DURATION_SECONDS=3600` 匹配。

### 2.5 AccessKey 轮换与明文 CSV 清理

| # | 核对项与上线要求 | 核对方法 | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- |
| 2.14 | 如果创建/录屏/聊天曾暴露 RAM 用户 `arkiv-oss-app` 的 AccessKey：已按 `docs/OSS-PREPARATION.md` 8.5 禁用旧 AK、创建新 AK、更新本地与服务器 `/opt/arkiv/.env`（`root:arkiv 640`）、重启并验证新 AK 可用、旧 AK 调用失败（`InvalidAccessKeyId`/签名错误类） | RAM 控制台 → `arkiv-oss-app` → AccessKey 管理，确认仅新 AK 处于启用状态、旧 AK 已禁用/删除（必要时清理回收站）；用新 AK 在设置页测试连接成功；**上线前须用户确认/执行**（9.9/9.10 列为未确认外部前置） | - [ ] 待核对 | （填写：遮罩后的控制台截图/验证时间；不记录 AK 值） | （填写） | （填写） |
| 2.15 | 含明文密钥的 AccessKey 创建结果 CSV 已彻底删除；未在多端同步盘、下载目录、仓库、聊天/录屏中留存；未使用主账号 AK | 搜索本机下载/桌面/同步盘/项目目录中的 AccessKey CSV 并删除；确认回收站/最近文件不残留；记录删除日期/核对人；**上线前须用户确认/执行** | - [ ] 待核对 | （填写：删除确认与日期） | （填写） | （填写） |
| 2.16 | 本地 `.env` 与服务器 `.env` 均更新为新 AK（本地保持 `dev/` 前缀、服务器保持 `arkiv/` 前缀）；不把新密钥写入文档、聊天或截图 | 按 §1.2/§1.3 核对服务器 `.env`；本地仅通过非空/设置页确认；确认两边 `.env` 权限与 Git 忽略；**上线前须用户确认/执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |

> 注意：禁用/删除旧永久 AK 后，之前签发的 STS 临时凭证在有效期内可能直到到期才失效（通常 1 小时内）；可按需观察访问审计/账单，确认无异常调用。旧 AK 删除后如仍在回收站，处于不可用状态；如需彻底清除可在控制台回收站执行彻底删除。

### 2.6 费用预算与证书到期提醒

| # | 核对项与上线要求 | 核对方法 | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- |
| 2.17 | 阿里云费用中心已设置月度预算/余额提醒（阈值与通知方式按团队要求），用于监控 OSS 存储与请求费用；确认当前无异常欠费/资源 | 阿里云费用中心 → 预算管理/余额预警；设置并保存；记录阈值/通知人/截图；定期查看 Bucket 用量与请求费用；**上线前须用户确认/执行** | - [ ] 待核对 | （填写：预算阈值/通知人/截图） | （填写） | （填写） |
| 2.18 | 已设置 `oss.iwujiang.cc` 证书续期提醒：**2027-02-20 开始申请新证书**、**2027-03-15 前完成 OSS 证书托管**（当前证书到期 2027-03-22 23:59）；续期按 `docs/OSS-PREPARATION.md` 5.5 执行 | 在手机日历/提醒事项/团队提醒中创建两次提醒并截图；确认当前证书到期日（§2.1 `openssl`）；到期前重新申请免费证书并在 OSS 完成证书托管，续期后更新提醒与记录；**上线前须用户确认/执行** | - [ ] 待核对 | （填写：提醒截图/当前 notAfter） | （填写） | （填写） |
| 2.19 | 已了解证书到期影响与续期方式：免费证书 90 天、不支持续费/自动同步，到期需重新申请并覆盖 OSS 证书托管；过期会导致直传、预览、下载全部失败 | 阅读 `docs/OSS-PREPARATION.md` 5.4/5.5 与 `docs/DEPLOYMENT.md` 13.7；在 Go 记录确认 | - [ ] 待核对 | （填写） | （填写） | （填写） |

### 2.7 防盗链与公共读前缀

| # | 核对项与上线要求 | 核对方法 | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- |
| 2.20 | 防盗链默认保持**未启用/未配置**（当前内部文档采用私有 Bucket + 登录鉴权 + 短期签名 URL，不依赖 Referer 防护）；不新增公开读前缀/公共读链接。如后续确需启用防盗链，属于产品范围调整，须先经用户确认并按 `docs/OSS-PREPARATION.md` 14.4 配置（白名单、开启「允许空 Referer」等，否则直接打开链接会 403） | OSS 控制台 → 数据安全 → 防盗链，确认当前状态并记录；检查未配置公开读前缀/Bucket Policy 公共读；**上线前须用户确认/执行**（保持未配置或按确认方案配置） | - [ ] 待核对 | （填写：当前状态/确认日期） | （填写） | （填写） |
| 2.21 | 未在应用内或控制台提供公开链接/公共读能力；免登录分享链接不在本期需求范围，不因 OSS 上线而放宽 Bucket 私有策略 | 核对 Bucket 私有/阻止公共访问状态（§2.1）；确认需求第 10 章范围；**上线前须用户确认/执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |

> CDN 保持不配置的核对在 §3.4（同时涉及 OSS 控制台域名管理）；Nginx 无需为 OSS 文件流量增加代理/缓冲也见 §3.4。

## 3. 服务器部署、迁移、备份与服务启动权限（待用户授权后在服务器执行）

> 以下项涉及服务器命令、数据库迁移、构建、systemd、备份与 Nginx/网络；**均待用户明确授权后执行**。本清单编写时未核查或修改服务器 `/opt/arkiv`；如服务器尚未首次部署，先按 `docs/DEPLOYMENT.md` 第 2–5 章完成基础部署。服务器操作由 root 执行（Git 拉取、`npm ci`、迁移、构建），systemd 服务以 `arkiv` 用户运行。

### 3.1 代码、构建与数据库迁移

| # | 核对项与上线要求 | 核对方法 | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- |
| 3.1 | `/opt/arkiv` 代码处于预期提交（分支 `main`、与远端一致）；包含本地/OSS 双存储实现与迁移 `20261224030000_add_oss_storage_support`；工作区无未提交敏感文件 | 在服务器执行 `git -C /opt/arkiv log -1 --oneline`、`git -C /opt/arkiv status --short`；记录提交号；**待用户授权后在服务器执行** | - [ ] 待核对 | （填写：提交号/status 摘要） | （填写） | （填写） |
| 3.2 | 依赖与构建：以 root 在 `/opt/arkiv` 执行 `npm ci`（不用 `npm install` 改锁文件）、`npm run db:generate`、`npm run build`；产物 `server/dist/main.js` 与 `web/dist/index.html` 存在且对 `arkiv` 可读 | 按 `docs/DEPLOYMENT.md` 4.3 执行；`runuser -u arkiv -- test -r /opt/arkiv/server/dist/main.js`、`runuser -u arkiv -- test -r /opt/arkiv/web/dist/index.html`；确认构建成功；**待用户授权后在服务器执行** | - [ ] 待核对 | （填写：构建结果/产物时间） | （填写） | （填写） |
| 3.3 | **迁移前备份已完成**（`.env` 备份 600、数据库 dump、`/opt/arkiv/data`、OSS 对象保护方案见 §3.3）；确认备份可读/可恢复后再迁移 | 见 §3.3；记录备份路径/大小/时间；**待用户授权后在服务器执行** | - [ ] 待核对 | （填写：备份路径/时间） | （填写） | （填写） |
| 3.4 | 执行 `npm run db:migrate`（Prisma `migrate deploy`，幂等）成功；`npm run db:status` 显示 3 个迁移全部已应用，含 `20261224030000_add_oss_storage_support`；旧库/空库升级行为与 9.9 一致，已有本地文件 `storage_type=LOCAL`，新字段/表正确；迁移只新增字段/表、不重写已有数据；生产不执行 `npm run test`（测试需要 `arkiv_test`） | 执行 `npm run db:migrate` 与 `npm run db:status`；只读查询迁移与 `files` 分布（见下方 SQL）；记录输出摘要；**待用户授权后在服务器执行** | - [ ] 待核对 | （填写：db:status/SQL 摘要） | （填写） | （填写） |
| 3.5 | 生产 `.env` 指向 `arkiv` 生产库（非测试库/本地开发库），数据库账号最小权限且仅监听 `127.0.0.1`；迁移后无未处理失败 | 核对 `DATABASE_URL` 形态（不打印密码）；`ss -lntp` 确认 mysqld 仅 127.0.0.1:3306；检查 `npm run db:status`；**待用户授权后在服务器执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |

**迁移状态只读核对（服务器执行；密码交互输入，不写入命令行/文档）：**

```bash
cd /opt/arkiv
npm run db:status
mysql -uroot -p arkiv -e "SELECT migration_name, finished_at, rolled_back_at FROM _prisma_migrations ORDER BY started_at;"
mysql -uroot -p arkiv -e "SELECT storage_type, COUNT(*) AS cnt FROM files GROUP BY storage_type;"
```

> 预期：`db:status` 无待应用迁移；3 个迁移（含 `20261224030000_add_oss_storage_support`）已应用；旧文件记录 `LOCAL`。若为空库首次部署，同样应有 3 个迁移全部应用。不要把 `_prisma_migrations` 中的敏感信息或数据库密码复制到文档。

### 3.2 服务启动、运行用户与文件权限

| # | 核对项与上线要求 | 核对方法 | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- |
| 3.6 | 运行用户 `arkiv` 为系统用户、无登录 shell；`/opt/arkiv/data` 归属 `arkiv:arkiv`、权限 `750`、服务用户可写；代码目录保持 root 所有但对 `arkiv` 可读；`/opt/arkiv/.env` 为 `root:arkiv 640`、服务用户只读 | `id arkiv`；`stat -c '%U:%G %a' /opt/arkiv/data /opt/arkiv/.env`；`runuser -u arkiv -- test -w /opt/arkiv/data`；`runuser -u arkiv -- test -r /opt/arkiv/.env`；**待用户授权后在服务器执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 3.7 | systemd 单元 `/etc/systemd/system/arkiv.service` 符合部署文档 4.4：`User=arkiv`、`Group=arkiv`、`WorkingDirectory=/opt/arkiv`、`ExecStart=/usr/bin/node /opt/arkiv/server/dist/main.js`、`ProtectSystem=strict`、`ReadWritePaths=/opt/arkiv/data`、`NoNewPrivileges=true`、`PrivateTmp=true`、`Restart=on-failure`、`TimeoutStopSec=30`、`LimitNOFILE=65536`；不以 root 运行应用 | `systemctl cat arkiv` 核对；修改后 `systemctl daemon-reload`；**待用户授权后在服务器执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 3.8 | 服务启动/重启成功：`systemctl enable --now arkiv` 或 `systemctl restart arkiv` 后 `arkiv`、`mysql`、`nginx` 均为 `active`；启动日志无配置错误；`/api/health` 返回 200、`status=ok`、`checks.database/storage=ok`、`storage.mode` 与当前模式一致且 `ready=true` | 执行下方启动与健康检查命令；`journalctl -u arkiv -n 100 --no-pager` 查看启动自检（只记录摘要，不粘贴敏感行）；**待用户授权后在服务器执行** | - [ ] 待核对 | （填写：health JSON 摘要/日志摘要） | （填写） | （填写） |
| 3.9 | 重启持久化与开机自启：`systemctl is-enabled arkiv mysql nginx` 均为 enabled；`systemctl restart arkiv`（或在维护窗口重启 ECS）后登录态/文件列表/存储模式设置保持；未完成的本地/OSS 上传会话可续传（10.2 验证） | `systemctl is-enabled ...`；`systemctl restart arkiv` 后复查 `/api/health` 与设置页；重启验证安排在用户授权窗口；**待用户授权后在服务器执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 3.10 | 启动日志与健康响应不含密钥/数据库密码/签名；无 `.env` 内容打印；日志中存储模式就绪/缺失变量提示仅含变量名与规则（脱敏） | `journalctl -u arkiv -n 200 --no-pager` 抽查；按 §5.4 计数扫描；**待用户授权后在服务器执行** | - [ ] 待核对 | （填写：扫描计数） | （填写） | （填写） |

**启动与健康检查（服务器执行）：**

```bash
systemctl is-active arkiv mysql nginx
systemctl is-enabled arkiv mysql nginx
journalctl -u arkiv -n 100 --no-pager
curl -fsS http://127.0.0.1:3000/api/health | python3 -m json.tool
ss -lntp | grep -E ':(80|443|3306|3000)\b'
```

> 当前模式为 OSS 且配置完整时，健康检查应返回 `storage: { mode: "OSS", ready: true }`；当前模式为 LOCAL 时为 `mode: "LOCAL", ready: true`。若 OSS 模式配置不完整/非法，应用仍启动但健康检查返回 503、`ready=false`，启动日志输出缺失变量/规则（仅变量名，不含值），须先修复 `.env` 或由超管在设置页切回 LOCAL。

### 3.3 备份、恢复与 OSS 对象数据保护

| # | 核对项与上线要求 | 核对方法 | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- |
| 3.11 | 备份脚本 `/usr/local/sbin/arkiv-backup` 与 `arkiv-backup.timer` 已安装并启用；已手动执行成功一次；备份目录含 `arkiv.sql.gz`、`data/`、`env.backup`；`env.backup` 权限为 root `600`；保留策略（默认 7 天）已确认 | `systemctl list-timers arkiv-backup.timer`；`systemctl status arkiv-backup.timer`；查看 `/var/backups/arkiv/<时间戳>/`；`stat -c '%a %U:%G' /var/backups/arkiv/<时间戳>/env.backup`；**待用户授权后在服务器执行**（备份会短暂停止应用，需安排在授权窗口） | - [ ] 待核对 | （填写：备份目录/大小/权限） | （填写） | （填写） |
| 3.12 | 已配置异机/离线备份和/或阿里云 ECS 自动快照策略；确认本机备份不能防止磁盘/ECS 故障；备份介质访问受控 | 检查云控制台快照策略/异机备份位置与保留期；记录路径/策略；**上线前须用户确认/执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 3.13 | **OSS Bucket 对象数据单独保护**：应用备份脚本**不会**复制 OSS 对象；已规划并配置 Bucket 跨区域复制/定期同步到备份 Bucket/异地或经确认的 OSS 保护方案，并尽量与数据库备份时间点对齐；避免仅恢复数据库导致「记录存在但对象缺失」 | 按 `docs/DEPLOYMENT.md` 7.1 核对 OSS 侧备份/复制/同步策略（控制台）；记录策略、覆盖前缀、RPO/负责人；**上线前须用户确认/执行** | - [ ] 待核对 | （填写：保护方案/控制台截图摘要） | （填写） | （填写） |
| 3.14 | 已完成或已安排恢复演练：使用备份恢复 MySQL + `/opt/arkiv/data` + `.env` + OSS 对象，核对登录、文件列表、本地与 OSS 文件预览/下载/删除、`storage.mode` 设置；记录恢复步骤与问题 | 按 `docs/DEPLOYMENT.md` 7.4 与 13.4 执行（在测试环境或获授权的恢复演练窗口）；记录演练日期/结果；**待用户授权后在服务器执行** | - [ ] 待核对 | （填写：演练记录） | （填写） | （填写） |
| 3.15 | 升级/回滚备份就绪：保留迁移前数据库/数据/.env 备份；升级回滚按 `docs/DEPLOYMENT.md` 9.2/13.4；回滚时不要删除 `arkiv/` 下对象或 `storage_deletion_tasks` 待办；旧版本不支持 OSS 时需评估 | 记录备份位置、版本/提交号与回滚负责人；**待用户授权后在服务器执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |

> 说明：数据库记录与 OSS 对象必须保持一致；恢复时若仅恢复数据库或仅恢复本地 `data/` 都不完整。OSS 对象数据保护属于上线前必须确认的独立方案（`docs/DEPLOYMENT.md` 7.1）。`env.backup` 含最高敏感级密钥，必须限制权限并加密/受控存放。

### 3.4 Nginx、CDN、HTTPS、网络与安全

| # | 核对项与上线要求 | 核对方法 | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- |
| 3.16 | Nginx 配置正确且运行中：`nginx -t` 通过；HTTPS 443 正常、HTTP→HTTPS 301；`certbot.timer` 已启用、`certbot renew --dry-run` 通过；`arkiv.iwujiang.cc` 证书由 Let's Encrypt/Certbot 管理 | `nginx -t`；`systemctl is-active nginx`；`certbot renew --dry-run`；`systemctl list-timers certbot.timer`；`curl -I http://arkiv.iwujiang.cc` 应 301；**待用户授权后在服务器执行**（`certbot renew --dry-run` 只读演练） | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 3.17 | **Nginx 无需为 OSS 文件流量增加代理/缓冲配置**：OSS 文件体流量（分片 PUT 直传、预览签名 URL、下载 302）直达 `https://oss.iwujiang.cc`，不经过 ECS/Nginx；未新增 OSS 代理、缓冲、大 body 或额外 `location`；现有 `arkiv-proxy.conf` 仅服务 `/api`（含本地上传/下载、SVG 服务端代理、设置与签名接口），`proxy_buffering off`/长超时保持现状；SVG 预览为唯一小流量例外（走 `/content` 服务端流式代理并带 CSP sandbox/nosniff，支持 Range） | 只读查看 `/etc/nginx/sites-available/arkiv` 与 `/etc/nginx/snippets/arkiv-proxy.conf`（或以 `nginx -T` 摘要核对）；确认没有为 `oss.iwujiang.cc` 增加 upstream/location/proxy_buffer/大 `client_max_body_size`；`client_max_body_size` 只需覆盖本地分片上传（默认 16m 足够，OSS 直传不受限制）；**待用户授权后在服务器执行** | - [ ] 待核对 | （填写：配置核对摘要） | （填写） | （填写） |
| 3.18 | **CDN 保持不配置**：OSS 控制台 Bucket 域名管理中「阿里云 CDN 加速」为未配置；`oss.iwujiang.cc` 的 CNAME 直接指向 OSS 而非 CDN；不在 Nginx/应用层新增 CDN 相关配置 | OSS 控制台 → Bucket 配置 → 域名管理，核对 CDN 状态与 CNAME；`docs/OSS-PREPARATION.md` 5.6；**上线前须用户确认/执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 3.19 | 网络与防火墙/安全组：公网仅放行 22（建议限制来源）、80、443；**禁止公网访问 3000、3306、33060**；应用监听 `0.0.0.0:3000` 因此必须由云安全组 + UFW 阻断；从外部验证 `120.76.43.51:3000` 与 `:3306` 不可达 | 服务器 `ufw status`；云控制台安全组入方向规则；在服务器外执行端口探测（只读，见下）；记录结果；**待用户授权后在服务器/云控制台核对** | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 3.20 | 服务器时间同步与 UTC 时区：`timedatectl` 显示时区 UTC、NTP 已同步，避免 TLS/STS 签名因时钟偏移失败；出方向可访问 STS 与 OSS API（生产使用内网 Endpoint 时 ECS 同地域可访问；安全组出方向允许对应 HTTPS） | 服务器 `timedatectl status`；确认 NTP 服务/时钟同步状态；通过设置页测试连接验证 STS/OSS 可达（§4.3）；**待用户授权后在服务器执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 3.21 | 安全收尾：`/setup` 已初始化并关闭（`/api/setup/status` 返回 `initialized:true`，匿名访问 `/setup` 跳转登录）；已创建超级管理员并妥善保存密码；登录 Cookie 在 HTTPS 下带 `Secure`；可选 Nginx 登录限流已评估 | `curl -fsS https://arkiv.iwujiang.cc/api/setup/status`；无痕访问 `/setup`；检查浏览器 Cookie 属性；阅读部署文档 5.5/6.1；**待用户授权后核对** | - [ ] 待核对 | （填写） | （填写） | （填写） |

**外部端口不可达验证（在服务器外的受信网络执行，只读）：**

```bash
# 预期连接失败/超时（不可访问）；若返回 200 则说明 3000 暴露，须立即通过安全组/UFW 阻断
curl -m 5 -sS -o /dev/null -w '%{http_code}\n' http://120.76.43.51:3000/api/health || true
# 预期连接失败/超时
nc -vz -w 5 120.76.43.51 3306 || true
```

> 注意：不要把以上端口探测与生产发布脚本混用；只做只读核对。应用监听 `0.0.0.0:3000`（代码未提供 `HOST` 配置），必须由防火墙/安全组阻断公网直连 3000。SSH 建议限制来源 IP，避免长时间 `0.0.0.0/0`。

## 4. 上线后存储状态体现：`/api/health` 与系统设置页

### 4.1 `GET /api/health` 的字段与判定

- 接口公开（无需登录）且不返回敏感信息：`GET https://arkiv.iwujiang.cc/api/health`（本机 `http://127.0.0.1:3000/api/health`）。响应示例（LOCAL 就绪）：

```json
{"status":"ok","checks":{"database":"ok","storage":"ok"},"storage":{"mode":"LOCAL","ready":true},"timestamp":"2026-12-24T00:00:00.000Z"}
```

OSS 就绪示例：

```json
{"status":"ok","checks":{"database":"ok","storage":"ok"},"storage":{"mode":"OSS","ready":true},"timestamp":"2026-12-24T00:00:00.000Z"}
```

| 字段 | 取值/来源 | 说明 |
| --- | --- | --- |
| HTTP 状态码 | 200 / 503 | 仅当数据库、本地存储目录、当前存储配置就绪三者均正常时为 200，否则 503 |
| `status` | `ok` / `error` | 与 HTTP 状态码一致 |
| `checks.database` | `ok` / `error` | 服务端执行数据库连通性检查（`SELECT 1`） |
| `checks.storage` | `ok` / `error` | 检查本地 `DATA_DIR` 可写；**无论 LOCAL/OSS 模式都检查本地目录**（本地文件与临时文件仍使用它），不代表 OSS 可用 |
| `storage.mode` | `LOCAL` / `OSS` | 读取 MySQL `system_settings` 的 `storage.mode`；未设置默认 `LOCAL` |
| `storage.ready` | `true` / `false` | 当前模式配置是否就绪：`LOCAL` 恒为 `true`；`OSS` 要求所有 OSS 必填项齐全且格式/范围/条件合法（含生产前缀 `arkiv/`、内网开关与 Endpoint、自定义域名 HTTPS 等） |
| `timestamp` | ISO 8601 UTC | 服务端时间 |

**判定要点（上线验收必读）：**

1. **健康检查不调用远端 OSS/STS**：`storage.ready=true` 只说明当前模式配置完整/合法，不证明 OSS 网络可达、RAM 角色权限正确（例如角色缺 `oss:GetObject` 时健康检查仍可能 200）或浏览器 CORS 正常；必须结合设置页「测试 OSS 连接」与 TODO 10.2 真实业务验收判断。
2. **OSS 模式配置不完整/非法**：应用仍可启动（输出醒目脱敏 error 日志，只列变量名/规则）；`/api/health` 返回 503、`status=error`、`storage.mode=OSS`、`storage.ready=false`；不静默降级本地；超级管理员仍可登录，修复 `.env` 后重启或切回 LOCAL；新的 OSS 上传初始化返回 503 `STORAGE_NOT_CONFIGURED`。
3. **LOCAL 模式缺少/非法 OSS 配置**：不阻止启动与本地模式上传；健康检查 200、`storage.mode=LOCAL`、`ready=true`；设置页会显示 OSS 配置缺失/问题，但仅影响切换到 OSS 的能力。
4. **数据库不可用**：`/api/health` 返回 503、`checks.database=error`；存储状态读取异常时返回默认模式且 `ready=false`；需先恢复 MySQL。
5. **环境变量修改后**：必须重启 `arkiv` 才加载新配置；重启后重新查看 `/api/health` 与设置页快照。

**上线前/上线后健康检查核对表：**

| # | 核对项 | 核对方法 | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- |
| 4.1 | 公开 HTTPS 与本机 `/api/health` 均可访问；响应不含密钥、Bucket 内部错误详情或签名 URL；`checks.database/storage` 均为 `ok`；`storage.mode` 与当前模式一致、`ready=true` | `curl -fsS http://127.0.0.1:3000/api/health` 与 `curl -fsS https://arkiv.iwujiang.cc/api/health`；记录 JSON 摘要；**待用户授权后在服务器/受信环境执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 4.2 | 切换到 OSS 后 `/api/health` 返回 200 且 `storage: { mode: "OSS", ready: true }`；`systemctl restart arkiv` 后仍保持 OSS/ready=true（模式持久化） | 切换 OSS 后执行健康检查；重启后复查；记录切换时间/重启时间；**待用户授权后执行（与 TODO 10.2 联动）** | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 4.3 | 已知异常分支已通过自动化/9.9 测试覆盖（OSS 配置缺失 → health 503/ready=false、应用仍启动、可登录切回 LOCAL；LOCAL 缺少 OSS 配置仍可上传）；生产不要求人为破坏 `.env` 演练，如需演练须用户同意并先备份 `.env`、在维护窗口执行并恢复 | 参考 `docs/handoffs/9.9-full-regression.md`；如做生产演练，记录审批/备份/恢复时间与结果；**上线前须用户确认/执行** | - [ ] 待核对 | （填写：接受测试证据或演练记录） | （填写） | （填写） |

### 4.2 系统设置页（`/settings/storage`）与接口

- **入口与权限**：超级管理员登录后顶部导航「系统设置 → 存储设置」（`https://arkiv.iwujiang.cc/settings/storage`）；子管理员菜单不可见、路由被拦截、接口返回 403；未登录返回 401。前端隐藏入口不替代服务端权限校验。

| 接口 | 权限 | 作用 | 关键行为 |
| --- | --- | --- | --- |
| `GET /api/settings/storage` | 超级管理员 | 查询当前存储模式、就绪状态、OSS 配置检查与非敏感快照、最后更新人与时间 | `Cache-Control: no-store`；不触发 OSS/STS 网络调用；绝不返回 AccessKey/Secret、临时凭证或签名 URL |
| `PUT /api/settings/storage` | 超级管理员 | 请求 `{ "mode": "LOCAL" \| "OSS" }` 切换存储模式 | 切 OSS 前执行配置校验 + STS AssumeRole + Bucket 探针读写删；任一步失败不写库、原模式保持；切 LOCAL 始终允许且不做 OSS 校验；仅影响之后新建上传会话 |
| `POST /api/settings/storage/test` | 超级管理员 | 测试 OSS 连接 | 配置校验 → 900 秒短期 STS AssumeRole → 使用 RAM 用户凭据在 `<prefix>__arkiv_connection_test__/<uuid>` 写入/读取/删除探针并尽力清理；不触碰用户文件/会话；不改变模式；失败返回脱敏中文错误/错误码/缺失变量/OSS 错误码/RequestId |
| `GET /api/storage/target` | 任意已登录管理员 | 只读返回当前上传目标 `{ "mode": "LOCAL" \| "OSS" }` | 供上传区域只读展示；不泄露 OSS 配置细节 |

- **页面展示内容（均为非敏感快照，来自服务器环境变量与 MySQL 设置）**：
  - 「当前存储模式」：显示当前生效模式（本地磁盘 / 阿里云 OSS）、模式选择与保存（保存前二次确认，明确提示「切换只影响之后新建的上传；已有文件与进行中的上传不受影响」）、最后更新信息。切换失败时提示错误且当前生效模式保持不变。
  - 「OSS 配置就绪信息」：显示 OSS 配置状态（就绪/不完整/非法等，由 `complete`/`valid` 决定）、Region、Bucket、服务端 Endpoint（内网/外网标签 + 实际 Endpoint）、自定义访问域名、上传前缀、AccessKey（仅「已配置/未配置」布尔，不展示 ID/Secret）、Role ARN（已配置时展示 ARN）、缺失的必填变量列表、配置问题列表（变量名 + 规则）。**任何字段都不包含密钥值。**
  - 当前模式为 OSS 但配置不完整/非法时：页面顶部显示错误横幅，列出缺失变量/配置问题，并提示在服务器 `.env` 补全并重启，或切回「本地磁盘」。
  - 「测试 OSS 连接」：显示测试说明与结果（成功/失败原因、错误码/失败步骤/OSS 错误码/RequestId、缺失变量/问题）；测试结果仅保存在当前页面状态，切换页面/刷新后不保留；测试不改变当前模式与生效设置。
- **切换语义（与 `docs/DEPLOYMENT.md` 13.4 一致）**：
  - `storage.mode` 为系统级全局设置，仅影响之后新建上传会话；已有文件与进行中会话的 `storageType` 固定，不自动迁移、不重新上传；续传优先匹配原会话并按其存储类型继续。
  - OSS 故障不自动降级本地；当前模式为 OSS 且配置不完整/非法时，新 OSS 上传初始化返回 503 `STORAGE_NOT_CONFIGURED`，应用仍可启动；超管可随时切回 LOCAL（立即对新会话生效），已有 OSS 文件仍依赖 OSS 与角色权限。
  - 切换 OSS 失败（配置缺失/非法、STS 失败、Bucket 探针失败）时原模式与更新时间保持不变；`.env` 修复后需重启使新配置生效，再测试/切换。

**设置页与权限核对表：**

| # | 核对项 | 核对方法 | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- |
| 4.4 | 超管可打开 `/settings/storage`；页面显示的 Region、Bucket、服务端 Endpoint（内网+内网地址）、自定义访问域名、上传前缀 `arkiv/`、Role ARN 与服务器 `.env` 一致；AccessKey 仅显示「已配置」；缺失变量/配置问题为空（配置就绪时）；响应 `Cache-Control: no-store` 且无密钥 | 浏览器登录超管账号逐项核对；开发者工具 Network 查看 `GET /api/settings/storage` 响应头与字段（不复制密钥值，实际也应为布尔）；**待用户授权后执行** | - [ ] 待核对 | （填写：截图/字段摘要） | （填写） | （填写） |
| 4.5 | 权限矩阵：子管理员看不到「系统设置」入口/路由且调用设置接口返回 403；未登录访问返回 401；`GET /api/storage/target` 任意已登录管理员仅返回 `{mode}`；`POST /api/settings/storage/test` 仅超管可用 | 使用现有子管理员账号（如无，经用户授权创建临时子管理员验证后删除，不留测试账号）与无痕未登录窗口核对；记录接口状态码；**待用户授权后执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 4.6 | 「测试 OSS 连接」成功：返回「OSS 连接测试成功」且探针已清理；结果仅当前页面显示，不改变模式/设置；失败时仅显示脱敏中文原因（可含错误码/OSS 错误码/RequestId） | 超管在设置页点击测试；记录时间/结果摘要；不要记录任何 Token/签名；**待用户授权后执行** | - [ ] 待核对 | （填写：测试时间/成功摘要） | （填写） | （填写） |
| 4.7 | 切换 OSS 前已满足全部前置（§4.3）；切换时出现二次确认，确认后保存成功；响应/页面显示模式变为 OSS、更新人与时间正确；切换失败场景原模式不变（以自动化/9.9 证据或测试环境验证为准，生产不人为制造失败） | 在完成 7.3 前置后由超管执行；记录切换前后模式、更新时间、错误情况（如有）；**待用户授权后执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 4.8 | 切回 LOCAL 路径可用且无需 OSS 校验：切换后新上传走本地，已有 OSS 文件仍可按原类型访问（依赖 OSS 与角色权限）；不自动迁移/删除 OSS 对象 | 按 TODO 10.2 在上线后验证；记录结果；**待用户授权后执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |

### 4.3 测试连接与切换 OSS/LOCAL 的前置和语义

| # | 前置项 | 要求 | 核对方法 | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 4.9 | 服务运行与配置加载 | `arkiv` 已运行；修改 `.env` 后已重启；配置校验 `complete=true`、`valid=true`，`missingVariables`/`issues` 为空；生产前缀 `arkiv/`、内网开关/Endpoint、自定义域名、TTL 合法 | `systemctl is-active arkiv`；设置页 OSS 配置就绪信息显示就绪；`/api/health` 符合预期；**待用户授权后执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 4.10 | 超管登录与权限 | 超级管理员账号存在且可登录（HTTPS + `COOKIE_SECURE=true`）；子管理员无权限；未登录 401 | 浏览器登录超管/无痕/子管理员账号核对；**待用户授权后执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 4.11 | RAM 用户凭据与权限 | `arkiv-oss-app` 的新 AccessKey 有效且不是主账号 AK；`arkiv-oss-app-policy` 含限定角色的 `sts:AssumeRole` 与 OSS 对象 `PutObject`/`GetObject`/`DeleteObject`/`AbortMultipartUpload`/`ListParts`、Bucket 级 `ListMultipartUploads`；无 `ListObjects`/`ListBuckets`/Bucket 管理权限；AccessKey 仅存服务器 `.env` | RAM 控制台核对策略 JSON/用户状态（§2.4、§2.5）；通过测试连接验证 STS 与探针读写删；**上线前须用户确认/执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 4.12 | RAM 角色与 ARN | 角色 `arkiv-oss-upload-role` 存在、信任当前账号、最大会话 1 小时、ARN 与 `OSS_ROLE_ARN` 一致；绑定 `arkiv-oss-upload-policy`（含上传/取消/对账与最小 `oss:GetObject`）；不要绑定 `arkiv-oss-app-policy` | RAM 控制台核对角色详情/策略；设置页 Role ARN 与 `.env` 一致；**角色 `oss:GetObject` 补充与真实预览/下载复验见 §2.4/§7.3**；**上线前须用户确认/执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 4.13 | 网络、Endpoint 与时钟 | 服务器可访问 STS 与 OSS API：生产 ECS 与 Bucket 同地域，`OSS_USE_INTERNAL_ENDPOINT=true` 时使用 `OSS_INTERNAL_ENDPOINT`（ECS 内网可达）；安全组出方向允许 HTTPS；服务器时间同步（NTP），避免签名时间偏移 | 通过设置页测试连接验证 STS/OSS 可达；`timedatectl status`；`docs/DEPLOYMENT.md` 2.1；**待用户授权后执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 4.14 | 测试连接覆盖范围认知 | 测试连接会校验配置、900 秒 STS AssumeRole、RAM 用户凭据在配置前缀下探针写入/读取/删除；**不验证角色实际 OSS 权限（包括 `oss:GetObject` 与浏览器直传相关权限）、Bucket CORS 与浏览器链路**；测试成功不等于真实业务链路就绪 | 记录已阅读/确认；测试成功后仍按 10.2 做真实上传/预览/下载/删除验收；**上线前须用户确认/执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |

> 语法提示：`PUT /api/settings/storage` 的请求体为 `{"mode":"LOCAL"}` 或 `{"mode":"OSS"}`（页面操作即可，不需要手动 curl）；切换 OSS 失败时可能返回 `STORAGE_NOT_CONFIGURED`、`OSS_STS_FAILED`、`OSS_UPLOAD_FAILED` 等脱敏错误，原模式保持不变；切 LOCAL 始终允许。

### 4.4 健康检查、设置页与真实 OSS 可用性对照

| 场景 | `/api/health` | 系统设置页 | 实际 OSS 业务可用性 / 运维动作 |
| --- | --- | --- | --- |
| LOCAL 模式，OSS 配置缺失/不完整 | 200，`status=ok`，`storage.mode=LOCAL`、`ready=true`（前提 DB/本地目录正常） | 当前模式本地磁盘；OSS 配置就绪信息显示未配置/不完整与缺失变量，但不阻塞本地；测试连接/切换 OSS 会被配置校验拒绝 | 本地上传/预览/下载/删除正常；OSS 未就绪；补全 `.env` 并重启后再测试/切换 |
| LOCAL 模式，OSS 配置完整且合法 | 200，`storage.mode=LOCAL`、`ready=true` | 配置就绪；可点击测试 OSS 连接；保存切换 OSS 前需二次确认 | 仍上传本地；测试连接成功后可切换 OSS；切换仅影响新会话 |
| OSS 模式，配置完整合法，**角色缺 `oss:GetObject`**（当前已知阻塞） | 200，`status=ok`，`storage.mode=OSS`、`ready=true`（健康检查不检查角色权限） | 配置状态就绪、无缺失变量/问题；测试连接可能成功（探针用 RAM 用户，不验证角色 GetObject） | 上传/续传/完成/删除等按角色现有权限工作；**真实图片/PDF/音视频预览与 OSS 下载会 403 `AccessDenied`**，预览/下载不可视为就绪；用户补 `oss:GetObject` 后按 9.5/9.6 复验 |
| OSS 模式，配置缺失/非法 | 503，`status=error`，`storage.mode=OSS`、`ready=false`；应用仍启动可登录 | 页面错误横幅列出缺失变量/配置问题；可切回「本地磁盘」；测试/切 OSS 失败 | 新 OSS 上传初始化返回 503 `STORAGE_NOT_CONFIGURED`，不静默降级本地；修复 `.env` 重启或由超管切回 LOCAL；已有 OSS 文件访问仍依赖 OSS/角色 |
| OSS 模式，配置合法但 OSS 网络/权限故障（非配置缺失） | 可能仍为 200、`mode=OSS`、`ready=true`（不调用远端 OSS） | 配置快照仍就绪；测试连接失败并显示脱敏原因（错误码/OSS 错误码/RequestId） | 上传/完成/预览/下载等调用报错；删除接口数据库记录立即失效并写待删除任务，清理任务重试；不自动降级；排查网络/权限，或切回 LOCAL 供新上传（已有 OSS 文件仍依赖 OSS） |
| 数据库不可用 | 503，`checks.database=error`；存储状态读取失败时返回默认模式且 `ready=false` | 无法读取/切换设置（依赖 DB）；登录不可用 | 先恢复 MySQL；检查备份/迁移；恢复后重新核对健康检查与设置 |

## 5. 真实 OSS 已知行为、验证边界与阻塞项

### 5.1 `response-content-type` 限制与 disposition 策略

- **真实 OSS 限制（9.5 发现并已修复代码）**：真实 OSS 对 GET 请求携带 `response-content-type` 返回 400 `InvalidRequest`（`x-oss-ec 0017-00000902`，“Can not override response header on content-type”）。当前业务签名 URL 已移除 `response-content-type`；0.5 签名器保留显式传入能力但不再默认注入。**该行为与需求 4.7/4.8 文字中「设置正确 `response-content-type` / 强制附件 + `application/octet-stream`」存在偏差，上线前须用户确认/执行（确认是否接受）**。
- **当前实现策略**：
  - **对象 Content-Type**：上传/完成时由服务端按扩展名写入正确 MIME（图片 `image/*`、PDF `application/pdf`、视频/音频对应类型）；真实 OSS 读取时沿用对象 MIME。
  - **预览**：`GET /api/files/:id/signed-url?purpose=preview` 使用 STS 临时凭证（`OSSAccessKeyId` 为 `STS.` 开头，带 `security-token`）签名单对象 `oss:GetObject`，Host 为 `https://oss.iwujiang.cc`，不携带 `response-content-type`；可预览类型使用内联 disposition（`inline`），由前端直接加载 PDF/图片/音视频（保证 Range）；SVG 不走签名直链，`/signed-url` 返回 409 `svg_preview_requires_proxy`，预览经服务端 `GET /api/files/:id/content` 从 OSS 流式代理，附加 `CSP sandbox`、`X-Content-Type-Options: nosniff` 等安全头并支持 Range（不暴露无沙箱直链）。
  - **下载**：`GET /api/files/:id/download` 返回 302 到短期签名 URL，带 `response-content-disposition=attachment; filename*=UTF-8''<RFC 5987 编码的原始中文文件名>`；不携带 `response-content-type`；HTML/Office/压缩包/其他不可内联类型强制 `attachment` 防内联执行；可预览类型也以 `attachment` 下载。对象字节由浏览器从 OSS 下载，不经过 ECS 文件流；支持浏览器 Range/续传；签名过期后重新点击获取新地址。
  - **安全与日志**：签名 URL 仅使用 STS 临时凭证，不暴露永久 AccessKey；有效期受 `OSS_SIGNED_URL_TTL_SECONDS` 与临时凭证剩余有效期共同限制；响应 `Cache-Control: no-store`；不写日志、不返回给未登录用户（401/404）；下载中文名经 RFC 5987 编码防 CRLF/头注入；对象键/Bucket 不在列表/详情暴露。
  - **兼容行为**：`/content` 对 OSS 非 SVG 返回 302 到签名 URL（按既有 inline/attachment 规则）；本地文件保持原流式接口与安全头不变。SVG 对象缺失返回友好 404 提示（9.5 实测）。
- **处理选项（须用户确认，不在本清单执行）**：
  1. **接受当前约束**：以「上传时服务端 MIME + `response-content-disposition`（inline/attachment）+ SVG 服务端代理」为准，更新需求/验收表述；当前代码与 9.5 修复即按此运行。
  2. **调整实现（另行评估/实现）**：如必须严格满足「不可预览类型下载为 `application/octet-stream`」，可在上传/完成时对不可预览类型将对象 Content-Type 写为 `application/octet-stream`（需评估对对象元数据/预览策略的影响），或研究其他 OSS 支持的方式；不能在 GET 上传递 `response-content-type`。该选项涉及代码/测试/需求变更，须用户确认后另开任务，不在上线前擅自修改。

| # | 核对项 | 核对方法 | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- |
| 5.1 | 用户已确认 `response-content-type` 限制与 disposition 策略（接受当前约束，或明确另行调整需求/实现）；确认结果记录在案 | 由用户确认后填写本表；**上线前须用户确认/执行**；未确认前不得将该项标为通过 | - [ ] 待核对 | （填写：确认人/日期/结论） | （填写） | （填写） |
| 5.2 | 签名 URL 不携带 `response-content-type`；下载带 attachment + RFC 5987 中文文件名；SVG 走服务端代理并带 `CSP sandbox`/`nosniff`、支持 Range；不可内联类型强制附件 | 参考 9.5 修复与自动化测试（`files-signed-url`、`files-stream-oss-redirect`、`oss-file-signed-url`、`files-oss-svg-proxy` 等）；真实 OSS 复验须在角色补充 `oss:GetObject` 后按 TODO 10.2 执行；检查签名 URL 时只看参数名，不记录完整 URL | - [ ] 待核对 | （填写：测试/复验记录） | （填写） | （填写） |
| 5.3 | 已确认签名 URL 仅使用 STS 临时凭证、有效期不超过临时凭证剩余有效期、响应 `no-store`、不写日志；日志无签名参数/Token | 自动化测试/9.5 证据 + §5.4 日志扫描；真实复验在 10.2 记录 | - [ ] 待核对 | （填写） | （填写） | （填写） |

### 5.2 9.9 全量回归与需求第 9 章 14 项对照

> 来源：`docs/handoffs/9.9-full-regression.md`（独立验收结论：**部分通过，14 项未全部通过**）。以下为对照摘要；阻塞/部分项必须在解除外部前置后复验，不能将 9.9 部分通过表述为全部通过。

| 需求第 9 章验收项 | 9.9 结论 | 阻塞/待确认说明 | 本清单覆盖 |
| --- | --- | --- | --- |
| 1 迁移与回归 | 通过 | 空库/旧库迁移、重复部署、`db:status`、旧数据 `storage_type=LOCAL`；全量测试连续 2 轮；旧库本地真实回归 | §3.1 |
| 2 设置与权限 | 通过 | 设置接口/页面/权限/失败保持/重启保持；实时 smoke 配置缺失拒绝/切回 LOCAL | §4.2/§7.2 |
| 3 本地模式回归 | 通过 | 本地 0 字节/多分片/续传/合并/预览/下载 Range/中文名/删除/清理 | §4/§5 |
| 4 OSS 直传 | 通过 | 9.5/9.6 Chrome/Edge 真实直传自定义域名/STS/Content-MD5、API 流量 565B、耗时速度展示 | §2.2/§4.3 |
| 5 OSS 分片与断点续传 | 通过 | 暂停/继续、刷新重选、断网、重启、NoSuchUpload 重建/外部 Abort | §5.3 |
| 6 完成与一致性 | 通过 | 9.4 四文件 CRC64 一致、篡改 422、缺片/坏片、0 字节、幂等、MERGING 恢复 | §5.3 |
| 7 凭证与长上传 | **部分** | 自动化覆盖 Policy/续期单飞/403 刷新；9.4 真实 STS 越权 403/零泄露；**真实短 TTL 长上传自动续期未单独手工复现** | §0.2 第 7 项 |
| 8 预览 | **阻塞** | SVG 代理/Office 信息卡/签名 URL 前端测试通过；**真实 PDF/图片/音视频因角色缺 `oss:GetObject` 403**；`response-content-type` 偏差待确认 | §2.4/§5.1 |
| 9 下载 | **阻塞** | 本地下载/Range/中文名与 302 规则通过；**真实 OSS 302 后 403，未验证内容/Range**（角色缺 `oss:GetObject`） | §2.4/§5.1 |
| 10 混合文件库 | **部分** | 列表/搜索/存储类型筛选/游标/性能通过；真实 OSS 预览/下载受 8/9 阻塞 | §5 |
| 11 删除与清理 | **部分** | 删除即时 204/待办重试/Abort/孤儿分片/本地清理通过；**生命周期规则保存状态需控制台人工确认** | §2.3 |
| 12 配置与健康检查 | 通过 | 配置校验/health 集成/日志脱敏；实时健康 200/503、缺失变量列表、切回 LOCAL | §4/§5.4 |
| 13 兼容性与性能 | **部分** | Chrome/Edge、本地 5173、9.3 性能实测通过；**Safari/Firefox 未验证、默认 3000 源未入 Bucket CORS** | §2.2/§5.3 |
| 14 文档 | 通过 | 9.7/9.8 文档完成；无真实密钥；无 `.env`/`data/`/`dist` 被跟踪 | §6 |

> 9.9 明确列出未满足/阻塞清单：① 角色缺 `oss:GetObject` 阻塞 8/9/10 部分；② `response-content-type` 偏差待用户确认；③ 真实短 TTL 长上传自动续期未单独手工复现；④ 生命周期保存状态待控制台确认；⑤ Safari/Firefox 未验证、默认生产构建 3000 源未加入 CORS。解除阻塞后建议复跑 9.5/9.6 及 9.9 第 7/8/9/10/11/13 项。**上线前不得将上述阻塞项视为已通过。**

### 5.3 9.4/9.5/9.6 已验证事实与未完成项

- **9.4 真实 OSS CRC64 一致性（已完成）**：使用真实 OSS 验证 0 字节、约 1.5MB、12MB、66MB 四文件，客户端 `fileCrc64` 与 OSS `x-oss-hash-crc64ecma` 全部一致；分片 ListParts ETag/Size 核对通过；错误 CRC 返回 422 `FILE_HASH_MISMATCH`、错误 Content-MD5 被 OSS 拒绝、STS 临时凭证上传其他对象键 403 `AccessDenied`；取消后 ListParts 返回 `NoSuchUpload`；修复了真实 OSS HEAD 404/403 响应体为空、从 `x-oss-err` 解析错误的缺陷。算法确认无需降级。详见 [9.4 交接](./handoffs/9.4-real-oss-crc64.md)。
- **9.5 真实 OSS 端到端（部分完成/外部阻塞）**：真实上传 11.17MB 3 分片直达 `https://oss.iwujiang.cc/dev/files/...`，携带 STS/`x-oss-security-token`/`Content-MD5`，同批 API 请求体总计 565B、`/chunks` 0 次；暂停/继续、刷新重选、断网恢复、服务重启、外部 Abort 后重建会话均通过；缺片/坏片自动补传、同名去重、并发 complete 幂等通过；SVG 代理、Office/zip 信息卡通过；删除/待办重试/取消/过期/孤儿清理通过；本地回归通过。**阻塞**：图片/PDF/音视频预览与 OSS 下载因角色缺 `oss:GetObject` 返回 403；已发现并修复 `response-content-type` 400 缺陷（随后真实 RAM 诊断签名仅 disposition 时 200/206 中文名正确）。详见 [9.5 交接](./handoffs/9.5-real-oss-e2e.md)。
- **9.6 浏览器兼容与本地直传（部分完成）**：Chrome 159/Edge 159 完成分片直传、暂停续传、本地视频/PDF Range、本地中文名下载；本地 `127.0.0.1:5173` 通过、`localhost:5173` 预检通过；`PORT=5173 npm run start` 生产构建同源链路通过；**默认 `PORT=3000` 同源直传被 OSS CORS 403 拒绝**（3000 源未加入 Bucket CORS）；证书 `CN=oss.iwujiang.cc` 有效至 2027-03-22；无 CORS/签名/证书/混合内容错误；真实 OSS 预览/下载同样被角色缺 `oss:GetObject` 阻塞；**Safari/Firefox 未验证**（Safari 远程自动化关闭、Firefox 未安装）。详见 [9.6 交接](./handoffs/9.6-browser-compat.md)。
- **9.3 性能与 9.9 回归基线**：10k 混合列表（LOCAL/OSS 各 5000）各筛选/游标查询 P95 均远低于 500ms；200MB 上传/下载/合并内存稳定、不随文件线性增长；服务端 98 套件 901 用例、前端 31 文件 339 用例连续 2 轮通过；`lint`/`typecheck`/`format:check`/`build` 通过。详见 [9.3 交接](./handoffs/9.3-performance-stability.md)、[9.9 交接](./handoffs/9.9-full-regression.md)、[9.10 交接](./handoffs/9.10-final-check.md)。
- **生产上线仍需完成**：上述证据不能替代生产环境实测；须按 §7.2/§7.3 解除外部前置、完成生产配置与 TODO 10.2 上线后验证。

### 5.4 健康检查/连接测试不能替代的验证与日志脱敏抽查

- **不能仅凭健康检查或测试连接下结论**：
  - `/api/health` **不调用 OSS/STS**：`storage.ready=true` 只代表配置完整/合法，不验证 OSS 网络、角色权限（包括 `oss:GetObject`）、Bucket CORS、HTTPS 证书（浏览器侧）或真实文件操作。
  - 「测试 OSS 连接」验证配置、STS AssumeRole（上传 Session Policy 合法）与 RAM 用户凭据的探针写入/读取/删除；**不验证 RAM 角色的实际 OSS 权限（包括 `oss:GetObject` 与浏览器直传相关权限）、Bucket CORS、浏览器直传、真实签名 URL 预览 Range、下载中文文件名/Range/续传、清理任务与生命周期规则**。
  - 因此上线后必须按 TODO 10.2 完成真实上传（含多分片/0 字节/续传）、预览（PDF/图片/音频/视频/SVG 代理）、下载（中文名/Range）、删除/清理与切回 LOCAL 验证；预览/下载项须在角色补 `oss:GetObject` 后复验。

**上线前/上线后日志与仓库脱敏抽查表（只读；须用户授权后在服务器/受信机器执行）：**

| # | 核对项 | 核对方法 | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- |
| 5.4 | 应用日志（`journalctl -u arkiv`）中无真实 AccessKey/Secret/SecurityToken/完整签名 URL/Cookie/数据库密码；不输出敏感原始日志行，只记录命中计数 | 执行下方计数命令，期望为 0；若大于 0，不要粘贴命中内容，按安全事件处理（脱敏/轮换/修复日志）并记录；**待用户授权后执行** | - [ ] 待核对 | （填写：时间范围/命中计数） | （填写） | （填写） |
| 5.5 | 仓库/构建产物无 `.env` 或真实密钥：`git ls-files` 不含 `.env`；仅 `.env.example` 为占位符；无真实密钥进入 docs/聊天/日志/构建产物 | `git -C /opt/arkiv ls-files -- '*.env' '.env'`；用测试脚本/密钥扫描器扫描仓库与 `server/dist`、`web/dist`（只记录计数，不输出命中值）；参考 9.10 结论；**待用户授权后执行** | - [ ] 待核对 | （填写：扫描计数/范围） | （填写） | （填写） |
| 5.6 | 日志中清理/上传/完成/删除包含 `storageType`/`sessionId`/`fileId`/`objectKey`/结果等排查字段，且无密钥/签名参数（上线后抽查） | 上线后按 TODO 10.2 抽查清理与上传关键日志；确认失败原因已截断脱敏；**上线后须用户授权执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 5.7 | 签名 URL 抽查不含 `response-content-type`，且不在文档/日志记录完整 URL（只看参数名/脚本判断） | 上线切换 OSS 后由自动化/脚本检查 `/signed-url`、`/download` Location 的参数名；不把完整 URL 写入文件/聊天；TODO 10.2 执行 | - [ ] 待核对 | （填写） | （填写） | （填写） |

**日志敏感信息计数命令（只输出计数，不输出原始行）：**

```bash
journalctl -u arkiv --since "2026-12-24 00:00:00" --no-pager \
  | grep -Eic 'SecurityToken|OSSAccessKeyId|Signature=|x-oss-security-token|arkiv_session=|Cookie:' || true
```

> 预期输出 `0`。不要用 `grep` 不带 `-c` 直接打印匹配行，以免把泄漏内容复制到终端历史/截图/聊天。若命中计数非 0，停止对外分享，按安全事件核查日志脱敏配置与凭证轮换流程。真实 AccessKey 特征扫描请使用既有脱敏测试/扫描脚本，只记录是否命中与处理结果。

## 6. 需求 4.10.3 / 第 10/11 章确认事项覆盖对照

### 6.1 需求 4.10.3 与第 10 章

| 需求条款 | 要求/确认内容 | 本清单覆盖 | 当前状态与说明 |
| --- | --- | --- | --- |
| 4.10.3 文档同步 | 实现后同步更新 `.env.example`、`README.md`、`docs/DEPLOYMENT.md`、`AGENTS.md`、新阶段 TODO；OSS-PREPARATION 保持参考 | §0、§1 | 9.7/9.8 已完成相关文档更新；本清单为 10.1 新增，TODO 勾选与交接由主任务维护 |
| 4.10.3 Nginx | Nginx 不需要为 OSS 文件流量增加代理/缓冲；现有本地上传/下载配置保持不变 | §3.4（3.17） | 上线前须核对服务器 Nginx 配置，确认未新增 OSS 代理/缓冲；SVG 代理沿用现有 `/api` 代理 |
| 4.10.3 证书维护 | `oss.iwujiang.cc` 证书 90 天（2027-03-22 到期），到期前按 `docs/OSS-PREPARATION.md` 5.5 重新申请并做 OSS 证书托管；属上线运行前置提醒 | §2.1、§2.6 | 当前证书有效期需上线前用控制台/`openssl` 确认；提醒设置须用户完成 |
| 4.10.3 CDN | CDN 保持不配置；如后续需要单独阶段设计 | §3.4（3.18） | 上线前在 OSS 控制台域名管理确认未配置 CDN、CNAME 直连 OSS；**上线前须用户确认/执行** |
| 4.10.3 上线前运维前置 | 确认生命周期 7 天规则已保存；按 OSS-PREPARATION 8.5 轮换曾暴露 AccessKey 并删除含明文密钥 CSV；生产 `.env` 设置 `OSS_UPLOAD_PREFIX=arkiv/`、`OSS_USE_INTERNAL_ENDPOINT=true` | §1.2、§2.3、§2.5 | 这些均为待用户确认/执行项，截至 2026-12-24 未确认；**上线前须用户确认/执行** |
| 4.10.1 环境变量 | OSS 变量完整表、默认值/范围/条件校验；LOCAL 缺失不阻塞启动；OSS 缺失/非法仍可启动并可切回；错误不回显值 | §1、§4 | 实现/自动化与 9.9 已覆盖；生产需按 §1/§4 核对实际 `.env` 与健康/设置页行为 |
| 4.10.2 启动/健康/日志 | 启动自检输出缺失变量/规则；健康检查 `storage.mode/ready` 且不调用远端；日志脱敏、不打印密钥/请求头/分片体 | §4、§5.4 | 自动化/9.9 已覆盖；生产需按 §4 与日志抽查复核 |
| 第 10 章后续事项 | 实际代码实现已完成；上线前运维前置与生产 `.env` 更新/部署属本清单；迁移工具、CDN、分享链接、统计排行等可选优化不在本期，不配置 | §0、§1、§2、§3 | 不擅自执行可选优化；上线前仍以用户授权为准 |

### 6.2 第 11 章已确认事项（2026-12-24）

| # | 确认事项 | 确认结论 | 本清单覆盖 | 当前状态/说明 |
| --- | --- | --- | --- | --- |
| 1 | 存储切换粒度 | 系统级全局设置（上传区域只读展示当前目标） | §4.2/§4.3 | 实现/9.9 通过；生产按 §4 核对 |
| 2 | 切换权限 | 仅超级管理员；子管理员只读看到当前上传目标，接口越权 403 | §4.2（4.5） | 生产按 §4.5 核对（可用现有子管理员或授权后临时创建并删除） |
| 3 | 整文件完整性校验 | 分片 MD5（Content-MD5）+ ListParts ETag/Size + HeadObject 大小 + CRC64-ECMA；SHA-256 作为文件哈希记录；不采用服务端回读计算 SHA-256 | §5.2 第 6 项、§5.3 | 9.4 真实 OSS 四文件 CRC64 已验证一致，无需降级；生产按 10.2 复验 |
| 4 | 合并调用方 | 服务端调用 `CompleteMultipartUpload`（浏览器 STS 仅 `UploadPart`） | §5.2 第 6 项 | 实现/9.4/9.5 通过；生产业务验收复验 |
| 5 | 预览取址方式 | 新增 `/api/files/:id/signed-url`，前端直连 OSS；`/content`、`/download` 支持 302；SVG 走服务端代理 | §5.1、§5.2 第 8 项 | 接口/302 规则与前端测试通过；**真实图片/PDF/音视频预览与 OSS 下载受角色缺 `oss:GetObject` 阻塞，须解除后复验** |
| 6 | SVG 等主动内容安全 | OSS 模式下 SVG 由服务端代理流式返回并加 CSP sandbox（支持 Range），不暴露无沙箱直链 | §5.1、§5.2 第 8 项 | 9.5 真实 SVG 代理通过；生产按 10.2 复验 |
| 7 | 列表按存储类型筛选 | 支持 `storageType=LOCAL/OSS` 筛选，与关键字/类型/游标组合；列表与预览展示存储位置 | §5.2 第 10 项 | 自动化/9.3/9.9 通过；真实 OSS 预览/下载仍受第 5 项阻塞影响（部分） |
| 8 | 上传耗时/平均速度 | 任务完成后展示本次上传耗时与平均速度 | §5.2 第 4 项 | 9.5/9.6 实测通过；生产业务验收复验 |
| 9 | OSS 生产对象前缀 | **生产 `arkiv/`**；本地开发 `dev/`（与 `OSS_UPLOAD_PREFIX` 一致，环境隔离） | §1.1、§1.2（1.8） | 生产 `.env` 必须设置 `arkiv/`；本地保持 `dev/`；上线前核对 |
| 10 | 默认 TTL | STS `3600` 秒、签名 URL `3600` 秒、上传会话 7 天不变（可配置） | §1.1、§1.2（1.9） | 生产 `.env` 设置 3600/3600；上传会话保持 7 天；范围校验由服务端保证 |
| 11 | OSS 故障降级 | 不自动降级；明确报错，管理员可切回本地后重试/重新上传 | §4.1、§4.2、§4.4 | 行为已实现/9.9 通过；生产需确认超管可登录并切回 LOCAL（10.2） |
| 12 | OSS 分片参数超限 | 默认 5MB/10GB 无需调整；若 >10000 片或非末尾分片 <100KB，创建会话拒绝并返回 `OSS_PART_LIMIT_EXCEEDED`（不自动调整分片大小） | §5.2 第 6/12 项 | 默认配置保持不变；代码/测试已覆盖；生产不调整默认分片参数 |
| 13 | 服务端内网 Endpoint 开关 | 新增 `OSS_USE_INTERNAL_ENDPOINT`：默认 false；生产 true，本地 false；浏览器/签名始终用 `https://oss.iwujiang.cc` | §1.2（1.4）、§4.3（4.13） | 生产 `.env` 必须 `true` + 合法内网 Endpoint；测试连接验证可达；浏览器/签名始终自定义域名 |
| 14 | 数据模型 | 按第 5 章实现：`files.storage_type` 及索引、`upload_sessions.{storage_type,oss_upload_id,oss_object_key,oss_bucket,file_crc64}`、`upload_chunks.etag`、`system_settings`、`storage_deletion_tasks` | §3.1（3.4） | 第 3 个迁移 `20261224030000_add_oss_storage_support`；生产执行 `npm run db:migrate` 并核对 `db:status` 与旧数据 `LOCAL` |
| 15 | 上线前运维前置 | 生命周期 7 天规则已保存；按 OSS-PREPARATION 8.5 轮换曾暴露 AccessKey 并删除明文 CSV；生产 `.env` 设置 `arkiv/`、`OSS_USE_INTERNAL_ENDPOINT=true` | §2.3、§2.5、§1.2 | 均须上线前用户确认/执行；另角色 `oss:GetObject`、预算/证书提醒见 §0.2/§7.3 |

## 7. Go/No-Go 判定、执行顺序与签署记录

### 7.1 Go 条件与 No-Go 条件

**Go（须全部满足，或用户书面接受例外并记录在 7.4）：**

1. **用户控制台前置**：§2 中所有必填项已由用户确认/执行并记录证据——Bucket 私有/阻止公共访问/版本控制关闭/自定义域名 HTTPS 有效；CORS 来源与本地端口约定确认；生命周期规则「7 天清理碎片、不删除正常文件」已保存；曾暴露 AccessKey 已按 8.5 轮换且明文 CSV 已删除；预算/证书提醒已设置；**角色 `arkiv-oss-upload-role` 已补最小 `oss:GetObject` 且 9.5/9.6 真实预览/下载复验通过**；`response-content-type` 限制处理已确认；Safari/Firefox 与 3000 源范围已确认；防盗链/公共读/CDN 状态确认。
2. **生产 `.env`**：§1 全部核对通过——`root:arkiv 640`；生产 OSS 变量完整合法（`arkiv/`、`OSS_USE_INTERNAL_ENDPOINT=true`、合法内网 Endpoint、自定义域名、TTL 3600/3600、真实 AK/Role ARN 仅存服务器 `.env`）；启动日志无 OSS 配置错误；无密钥进入仓库/文档/日志。
3. **服务器部署**：§3 核对通过——代码/构建产物就绪；**迁移前备份完成**；`npm run db:migrate` 成功且 `db:status` 3 个迁移已应用、旧数据 `LOCAL`；运行用户/数据目录/`.env`/systemd 权限正确；服务 active；`/api/health` 200 且 `storage.mode/ready` 正确；Nginx/证书正常且**未为 OSS 增加代理/缓冲**；**CDN 未配置**；3000/3306 公网不可达；NTP/UTC 正常；`/setup` 已关闭且超管已创建。
4. **设置与连接测试**：§4 核对通过——超管可访问 `/settings/storage`、快照无密钥且与 `.env` 一致；子管理员 403/无入口、未登录 401；「测试 OSS 连接」成功；切换 OSS 后 `/api/health` 为 `storage.mode=OSS, ready=true` 且重启保持；配置缺失/非法时 503/ready=false 的已知行为已由测试覆盖。
5. **上线后验证（TODO 10.2）**：真实 OSS 上传（0 字节/小文件/多分片/续传）、预览（PDF/图片/音视频/SVG 代理安全头/Range）、下载（中文名/内容一致/Range/302）、删除与清理、切回 LOCAL 回归均通过或例外已明确记录；预览/下载项不得在角色 `oss:GetObject` 未验证前标记通过；日志脱敏抽查通过。
6. **记录与签署**：§7.3 待确认事项全部有结论/证据；§7.4 已由用户/责任人签署 Go 结论；无未关闭的阻塞项。

**No-Go（任一即不可上线，除非用户明确重新决策并记录）：**

- 任一必填 OSS `.env` 缺失/非法，或生产模式 OSS 时 `/api/health` 为 503/`ready=false`，或测试连接/切换 OSS 失败。
- 角色 `arkiv-oss-upload-role` 仍未补 `oss:GetObject` 或未完成真实预览/下载复验；仍将预览/下载项视为就绪。
- 生命周期规则未在控制台确认保存；曾暴露 AccessKey 未轮换或明文 CSV 未删除；证书/预算提醒未设置；证书已过期或即将到期未安排续期。
- `response-content-type` 偏差未获用户确认；安全/存储策略仍为公共读、CDN 被误配置、防盗链/公共读范围未经确认。
- 未完成迁移前备份/恢复演练或 OSS 对象保护方案；`npm run db:migrate` 未成功/未核对；服务用户权限或 `.env` 权限错误；Nginx 被错误添加 OSS 代理/缓冲；公网暴露 3000/3306；`/setup` 未关闭。
- Safari/Firefox 覆盖或本地 3000 预览被用户列为上线条件但未完成且未记录接受；真实短 TTL 长上传续期被列为上线条件但未验证且未记录接受。

> **有条件 Go（仅限非安全/非权限/非备份类例外）**：如仅存在已记录的用户接受项（例如暂缓 Safari/Firefox 或短 TTL 手工复现），可在 7.4 写明条件、责任人与完成期限；不得对密钥零泄露、角色最小权限、生产 `.env` 权限、备份恢复、数据库迁移、Bucket 私有/安全等基础项做例外放行。若用户决定先以 **LOCAL** 模式上线、暂缓 OSS，须明确记录，且所有 OSS 项标为「暂缓/不适用（未启用）」，不得标为通过；启用 OSS 前必须重新按本清单核对。

### 7.2 建议执行顺序（须用户授权）

1. **用户确认/执行控制台前置（§2）**：生命周期、AccessKey 轮换/CSV 清理、预算/证书提醒、RAM 角色 `oss:GetObject` 及真实预览/下载复验、CORS/3000 决策、`response-content-type` 确认、防盗链/公共读/CDN 状态、证书有效期核对；更新本地与服务器 `.env` 中的新 AK（如已轮换）。
2. **准备生产 `.env` 与权限（§1）**：填好生产 OSS 变量（真实值仅写服务器 `.env`），保持 `root:arkiv 640`；不打印/不提交；确认本地 `.env` 保持 `dev/`。
3. **服务器部署与备份（§3）**：获授权后先做迁移前备份（DB + `data/` + `.env`，并确认 OSS 对象保护方案）→ `git` 确认提交 → `npm ci` → `npm run db:generate` → `npm run db:migrate` → `npm run build` → 核对 dist 权限 → 重启/启动 systemd → 健康检查/日志 → 核对 Nginx/CDN/网络/权限。
4. **设置页测试与切换（§4）**：超管登录 `/settings/storage` → 核对快照与缺失变量/问题为空 → 「测试 OSS 连接」成功 → 确认切换 OSS（二次确认）→ `/api/health` 验证 `OSS/ready=true` → 重启服务确认模式持久化 → 核对子管理员/未登录权限矩阵。
5. **上线后真实业务验证（TODO 10.2）**：按 `docs/DEPLOYMENT.md` 13.6 验证上传、续传、完成、预览（含 SVG 代理与 Range）、下载（中文名/Range）、删除/清理、切回 LOCAL 回归、日志脱敏与清理统计；收集证据并处理例外。
6. **签署与放行（§7.4）**：确认 §7.3 全部有结论，无未关闭阻塞；填写 Go/No-Go 结论、条件与日期；通知相关人员与回滚责任人。

> 上述步骤**均未在本清单编写时执行**；每一步实际执行须用户明确授权，服务器操作按 `docs/DEPLOYMENT.md`，控制台操作按 `docs/OSS-PREPARATION.md`，并遵守变更窗口与备份要求。

### 7.3 上线前须用户确认/执行事项汇总表

| # | 事项 | 上线要求 | 当前状态（截至 2026-12-24） | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | RAM 角色 `arkiv-oss-upload-role` 补最小权限 `oss:GetObject` | 角色策略增加 `oss:GetObject`（建议限定 `arkiv/` 前缀）；完成后按 9.5/9.6 复验真实预览（图片/PDF/音视频/Range）与 OSS 下载（中文名/Range/续传）；未完成前不得将预览/下载项当就绪 | **待用户执行**（当前阻塞：9.5/9.6 真实预览/下载 403） | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 2 | `response-content-type` 限制处理 | 用户确认接受当前「上传 MIME + disposition + SVG 代理」策略，或决定另行调整需求/实现并开任务 | **待用户确认**（9.5/9.9 已标注偏差） | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 3 | 生命周期规则 `arkiv-incomplete-multipart-cleanup` | 控制台确认已保存：整个 Bucket、文件执行策略不启用、碎片 7 天、对象标签/文件大小/排除/前缀重叠关闭；只清未完成碎片不删正常文件 | **待用户确认**（保存状态未核验） | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 4 | 曾暴露 AccessKey 轮换 + 明文 CSV 清理 | 按 OSS-PREPARATION 8.5 禁用/删除旧 AK、生成新 AK、更新本地与服务器 `.env`（`root:arkiv 640`）、重启并验证新可用/旧失效；彻底删除明文 CSV | **待用户确认/执行**（完成状态未确认） | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 5 | 预算与证书到期提醒 | 阿里云费用中心设置预算/余额提醒；设置 2027-02-20 开始申请新证书、2027-03-15 前完成 OSS 证书托管提醒；确认当前证书 2027-03-22 23:59 到期 | **待用户确认/执行**（提醒未确认） | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 6 | CORS 来源与本地端口约定 | 生产 `https://arkiv.iwujiang.cc` + `http://localhost:5173` + `http://127.0.0.1:5173` 已确认；如使用默认 3000 本地构建预览，补充 `http://localhost:3000`、`http://127.0.0.1:3000`（OSS-PREPARATION 6.3）或固定 `PORT=5173 npm run start`；不使用 `*` | **待用户确认/执行**（3000 源当前未加入；生产源在 CORS） | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 7 | Safari/Firefox 与 3000 本地预览范围 | 用户确认是否将 Safari/Firefox 核心链路验收列为上线条件（如列则完成，否则记录接受范围）；确认 3000 源处理方式并记录 | **待用户确认**（未验证/未配置 3000） | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 8 | 真实短 TTL 长上传自动续期 | 用户确认是否需要在 Go 前单独手工复现（自动化已覆盖），或纳入 10.2/后续测试并记录接受；如需缩短 TTL 验证，在测试环境/授权窗口执行，不直接改生产 `.env` | **待用户确认**（自动化覆盖，真实手工未复现） | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 9 | 生产服务器部署/迁移/备份/启动权限 | 获授权后按 §3 核对/执行：代码构建、迁移前备份、`npm run db:migrate`/`db:status`、`root:arkiv 640`/data 权限、systemd 启动、`/api/health`、Nginx 无 OSS 代理、CDN 未配置、端口封闭、时间同步、`/setup` 关闭 | **待用户授权后执行**（本次未核查服务器） | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 10 | 防盗链、公共读与 CDN 状态 | 确认防盗链保持未启用（或按 OSS-PREPARATION 14.4 配置并获用户确认）；无公共读前缀/公共读 Policy；CDN 保持未配置；Bucket 私有/阻止公共访问/版本控制关闭 | **待用户确认**（默认未配置防盗链/CDN，复核控制台状态） | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 11 | 真实 OSS 业务验收与阻塞复验（TODO 10.2） | 角色补 `oss:GetObject` 后复验预览/下载；完成上传/续传/完成/预览/下载/删除/清理/切回 LOCAL 真实验收；日志脱敏抽查 | **待用户授权后执行**（9.9 部分通过，14 项未全部通过） | - [ ] 待核对 | （填写） | （填写） | （填写） |

### 7.4 签署记录

| 角色 | 姓名/责任人 | 结论（Go / No-Go / 有条件 Go） | 条件、例外与完成期限 | 日期 |
| --- | --- | --- | --- | --- |
| 用户/业务负责人 | （填写） | （填写） | （填写：如暂缓 OSS/接受 `response-content-type` 限制/Safari 范围等） | （填写） |
| 运维执行人 | （填写） | （填写） | （填写） | （填写） |
| 开发/验收负责人 | （填写） | （填写） | （填写） | （填写） |

> 签署前确认：§7.3 所有事项已有结论（通过/阻塞/暂缓/不适用）与证据；§2/§3 中标注待用户确认/执行项已由用户确认或明确接受；真实 OSS 预览/下载验证在角色 `oss:GetObject` 补充后进行；本清单未执行任何实际环境操作，签署即代表用户授权与上线决策。

## 8. 修订记录

| 版本 | 日期 | 说明 |
| --- | --- | --- |
| v1.0 | 2026-12-24 | 初版：依据 TODO 10.1 创建，覆盖生产 `.env` 配置与权限/更新流程、OSS 控制台运维前置、服务器迁移/备份/启动权限、`/api/health` 与系统设置页状态、`response-content-type` 限制与 disposition 策略、9.9 阻塞项对照、需求 4.10.3/第 10/11 章覆盖与 Go/No-Go；仅文档，未执行任何服务器/控制台操作。 |
