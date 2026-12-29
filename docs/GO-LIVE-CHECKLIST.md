# arkiv 生产上线核对清单（上线前配置 · 上线后验证 · 回滚与持续提醒）

| 项目 | 内容 |
| --- | --- |
| 文档版本 | v1.3 |
| 编写日期 | 2026-12-24 |
| 最近更新日期 | 2026-12-30（增补需求 v0.7 CDN 加速项：`cdn.iwujiang.cc` 仅预览/下载读取、`OSS_CDN_DOMAIN`、缓存/回源/CORS 红线、证书/费用提醒与回退；v0.6 交接链接改指 `docs/archive/oss-v0.6/handoffs/`） |
| 最近更新 | 2026-12-30（新增需求 v0.7 OSS CDN 加速扩展核对项：CDN 仅用于预览/下载读取、`OSS_CDN_DOMAIN=https://cdn.iwujiang.cc`、上传仍走 `oss.iwujiang.cc`、0 秒不缓存/私有 Bucket 回源关闭/CDN 鉴权关闭、双证书与费用提醒、回退演练；2026-12-29 外部只读验证结果见 `docs/CDN-ACCELERATION.md` 3.8；带签名 URL 的 CDN 验收与生产部署仍未执行） |
| 对应需求 | [需求文档.md](../需求文档.md) v0.7（4.10.3、第 9/10/11 章；v0.6 基线已归档至 `docs/archive/oss-v0.6/`） |
| 对应任务 | [TODO.md](../TODO.md) v0.7 阶段 3.2（真实 CDN 人工验收）、3.3（生产部署与上线后验证）；v0.6 10.1/10.2 清单继续有效（本文档保留并增补 CDN 项，仅文档核对，不执行实际部署） |
| 关联文档 | [docs/DEPLOYMENT.md](./DEPLOYMENT.md)、[docs/OSS-PREPARATION.md](./OSS-PREPARATION.md)、[docs/CDN-ACCELERATION.md](./CDN-ACCELERATION.md)、[README.md](../README.md)、[AGENTS.md](../AGENTS.md) |
| 当前状态 | **v1.0 上线前清单 + v1.1 上线后验证/回滚/持续提醒章节 + v1.2 状态同步 + v1.3 CDN 增补；未执行任何服务器、DNS、Nginx、systemd、生产数据库或阿里云控制台操作。** 角色 `oss:GetObject` 与 CORS 3000 已补充并实测（2026-12-24）；CDN 已开通（`cdn.iwujiang.cc`，2026-12-29 外部只读验证通过：DNS/HTTPS 证书/TLS/HTTP 301/未签名 403/CORS/`X-Cache: MISS`）；CDN 真实签名链路验收、生产 `.env` 增加 `OSS_CDN_DOMAIN` 并部署、生命周期/双证书/预算提醒、AccessKey 轮换与 `response-content-type` 偏差仍待用户确认/执行。其余核对项默认未勾选，须在用户授权后逐项执行并填写证据。 |

> 重要声明：
> - 本清单是上线前核对（第 0–7 章）与上线后验证/回滚/持续提醒（第 8–11 章）的逐项核对与证据记录表，不替代 [docs/DEPLOYMENT.md](./DEPLOYMENT.md) 第 13 章、[docs/OSS-PREPARATION.md](./OSS-PREPARATION.md) 与 [docs/CDN-ACCELERATION.md](./CDN-ACCELERATION.md)；控制台逐步操作以 OSS/CDN 手册为准，服务器操作以部署文档为准。若本清单与需求文档或上述文档存在差异，以 `需求文档.md` 与上述文档为准。
> - 截至 2026-12-30，本次编写**未核查或修改**服务器 `/opt/arkiv`、DNS、Nginx、systemd、生产数据库或阿里云控制台；2026-12-29 CDN 控制台配置与外部只读验证结果由用户/手册记录，带签名 URL 的 CDN 链路、生产部署与服务器实际状态以现场核查为准。
> - 标注 **上线前须用户确认/执行** 的事项涉及阿里云控制台、RAM/费用/证书/提醒或用户决策，必须由用户确认或授权执行；标注 **待用户授权后在服务器执行** 的事项涉及服务器命令/服务/数据库操作，均须用户明确授权后按部署文档执行。本清单不构成执行记录，也不代表任何一项已通过。
> - 第 8–11 章为上线后验证、回滚与证书/生命周期/凭据持续提醒（TODO 10.2），**所有生产验证、服务器命令/重启、数据库只读查询、OSS 控制台操作、证书/生命周期/RAM/费用设置均须用户明确授权或由用户执行**；文档编写时未执行任何上述动作。

## 0. 使用说明与当前已知前置

### 0.1 本清单范围与使用方式

- **适用范围**：本地 / OSS 双存储上线前（启用 OSS 或明确决定先以 LOCAL 上线）的生产配置、OSS 控制台运维前置、服务器迁移/备份/启动权限、上线后健康检查与设置页状态、真实 OSS 已知限制及 Go/No-Go 判定（第 0–7 章）；上线后验证步骤、回滚方式与证书/生命周期/凭据持续提醒见第 8–11 章（TODO 10.2）及 `docs/DEPLOYMENT.md` 第 13 章。
- **填写方式**：
  - 第 0–7 章 `结果` 列统一以 `- [ ] 待核对` 开始；第 8 章 `结果` 列以 `- [ ] 待验证` 开始。核对/验证通过改为 `- [x] 通过`，阻塞改为 `- [ ] 阻塞：<原因>`，不通过改为 `- [ ] 未通过：<原因>`，不适用改为 `- [x] 不适用：<原因>`。
  - `证据/记录` 填写截图文件名、控制台路径、命令输出摘要或交接记录链接；`责任人` 填写实际核对人；`日期` 填写核对日期（建议 `YYYY-MM-DD`，涉及 UTC 时间点请注明时区）。
  - 证据文件/截图必须**遮挡密钥、Secret、SecurityToken、Cookie、完整签名 URL 与数据库密码**；不要把 `.env` 内容、真实 AccessKey、完整签名 URL 复制到本清单、聊天或仓库。Network 截图须遮挡 `Authorization`、`x-oss-security-token`、`OSSAccessKeyId`、`Signature`、`security-token` 等参数值，只保留 Host/路径/状态码与参数名。
  - 未核对/未完成事项必须保留未勾选状态，并在 Go/No-Go 或验证结论中说明；**不得将未执行的控制台操作、未验证的权限或待复验项预先勾选为通过**。
- **证据基线说明**：9.4/9.5/9.6/9.9 等交接记录中的通过项属于开发/测试环境证据（部分为真实 OSS `dev/` 前缀实测），**不等于生产环境已核对**；生产上线前仍须按本清单与第 8 章复核并记录。
- **先以 LOCAL 上线的情况**：如用户决定暂缓启用 OSS、先以 LOCAL 模式上线，须在 7.4 明确记录该决定；OSS 相关项标记为「暂缓」，不得标记为通过，待启用 OSS 前再按本清单完成。

### 0.2 截至 2026-12-24 的已知阻塞与待确认事项（含最新验收更新）

以下事项来自 TODO 9.5/9.6/9.9/9.10、交接记录与 2026-12-24 后续真实 OSS 复验记录。**角色 `oss:GetObject` 与 CORS 3000 源已解决并实测通过（9.5 已完成）；其余控制台/手工项仍未解除或未确认**，上线前须由用户确认/执行（或书面接受并记录例外）：

| # | 事项 | 截至 2026-12-24 已知状态与影响 | 上线前处理 | 标注 |
| --- | --- | --- | --- | --- |
| 1 | RAM 角色 `arkiv-oss-upload-role` 最小权限 `oss:GetObject`（**2026-12-24 已补充并实测通过**） | 2026-12-24 已在 RAM 控制台为 `arkiv-oss-upload-policy` 补充 `oss:GetObject`（Action 现含 `PutObject`/`GetObject`/`AbortMultipartUpload`/`ListParts`，Resource 保持 `acs:oss:*:*:arkiv-files-prod-7k2m/*`）；真实 OSS 预览（PDF Range/翻页缩放、JPG/PNG、视频 seek、音频、SVG 服务端代理 `CSP sandbox` 无直链、Office/ZIP 信息卡、签名过期重试、对象缺失友好提示）与下载（302 自定义域名、中文重命名、Range 206、字节一致、不经 ECS、匿名 401）复验通过，9.5 已完成。`arkiv-oss-app-policy`（RAM 用户）已含 GetObject/Delete/ListMultipartUploads/AssumeRole，**无需改动、也不要绑给角色** | 无需上线前补权限；上线前复核策略仍含 `oss:GetObject`、Resource 保持 `acs:oss:*:*:arkiv-files-prod-7k2m/*`、未误加 `DeleteObject`/`ListObjects`/`ListBuckets`/Bucket 管理权限（见 §2.4）；后续调整策略须重新复验预览/下载 | **已解决/已实测（2026-12-24，上线前复核）** |
| 2 | Bucket 生命周期规则保存状态未核验 | 规则 `arkiv-incomplete-multipart-cleanup` 的保存状态无法由应用凭据核验；9.9 第 11 项因此为部分 | 在 OSS 控制台确认「整个 Bucket、文件执行策略不启用、碎片 7 天」已保存并记录截图/日期 | **上线前须用户确认/执行** |
| 3 | 曾暴露 AccessKey 轮换与明文 CSV 清理 | 录屏/创建结果 CSV 曾暴露 RAM 用户 AccessKey；9.9/9.10 将轮换与 CSV 清理列为外部前置，完成状态未确认 | 按 `docs/OSS-PREPARATION.md` 8.5 禁用/删除旧 AK、生成新 AK、更新本地与服务器 `.env` 并验证旧 AK 失效；删除含明文密钥的 CSV | **上线前须用户确认/执行** |
| 4 | 费用预算与证书到期提醒 | 9.10 与 `docs/OSS-PREPARATION.md` 17.2（预算提醒）、17.1（证书提醒）记录相关提醒尚未确认设置 | 在阿里云费用中心设置预算/余额提醒；设置 2027-02-20 申请新证书、2027-03-15 前完成 OSS 证书托管提醒（当前证书到期 2027-03-22 23:59） | **上线前须用户确认/执行** |
| 5 | 真实 OSS `response-content-type` 限制与需求偏差 | 真实 OSS 对 GET 带 `response-content-type` 返回 400 `InvalidRequest`（`x-oss-ec 0017-00000902`）；当前实现改为不带该参数，依赖上传 MIME + `response-content-disposition`，2026-12-24 真实 OSS 预览/下载正常；与需求 4.7/4.8 文字仍存在偏差 | 用户确认接受当前限制，或决定调整需求/实现（如不可预览类型上传时写入 `application/octet-stream`）；确认结果记入 §5.1 | **上线前须用户确认/执行** |
| 6 | Safari/Firefox 浏览器复验（本地 3000 源 CORS **已解决**） | Chrome/Edge、本地 5173 与默认 3000 同源直传/暂停续传/预览/下载已验证；Bucket CORS 已加入 `http://localhost:3000`、`http://127.0.0.1:3000`（现有来源 5 个）并预检通过，未配置的 5174 返回 403；**Safari/Firefox 未完成核心链路验收** | 用户确认浏览器覆盖范围并安排 Safari/Firefox 复验；如使用其他端口/主机（如 5174）按 OSS-PREPARATION 6.3 补充 CORS；否则记录浏览器范围决定 | **上线前须用户确认/执行**（详细步骤见 OSS-PREPARATION §6.1） |
| 7 | 真实短 TTL 长上传自动续期未单独手工复现 | 自动化测试覆盖 STS Session Policy/续期单飞/403 刷新；9.4 验证 STS 越权 403/零泄露；2026-12-24 真实 `/credentials` 续期返回 200 no-store 新凭证且 `uploadId`/`objectKey`/`bucket` 不变、取消 204；**连续 >10 分钟长上传自动续期尚未单独手工复现**（9.9 第 7 项部分） | 用户确认是否需要在 Go 前单独手工复现（建议纳入第 8 章验收或使用测试环境缩短 TTL 验证）；自动化与真实凭证续期证据作为参考 | **上线前须用户确认/执行** |
| 8 | 生产服务器部署、迁移与备份状态未核查 | 9.10 记录本机开发库仍只有旧 2 个迁移，本机未擅自迁移；生产 `/opt/arkiv` 部署、构建、备份与迁移状态以现场为准 | 用户授权后在服务器核对/执行 `npm run db:migrate`、构建、备份与权限检查（见 §3）；本清单未执行 | **上线前须用户确认/执行（授权后）** |
| 9 | Prisma CLI 传递依赖 audit 残余 | `npm audit` 有 4 个 high 来自 Prisma CLI 传递依赖（运行时未加载，修复需升级 Prisma 破坏性变更），9.2/9.10 已记录 | 记录为后续评估项；若团队安全策略要求零 high，须在 Go 前另行决策（不阻塞常规上线，但需在签署记录中注明） | 记录/后续评估 |
| 10 | CDN 加速扩展（需求 v0.7） | 2026-12-29 用户已开通 CDN，加速域名 `cdn.iwujiang.cc`；控制台配置与外部只读验证通过（DNS/CNAME、HTTPS 证书 `cert-3jzxf` 到期 2027-03-29、TLS1.2/1.3、HTTP 301、未签名 403、CORS 预检、`X-Cache: MISS`/`x-swift-cachetime: 0`）。应用侧已支持 `OSS_CDN_DOMAIN`（未配置/留空回退 `OSS_CUSTOM_DOMAIN`；上传仍直传 `oss.iwujiang.cc`）。**2026-12-30 已用本地 `.env` + `dev/` 对象完成真实签名 URL 经 CDN 验证**（预览 200/字节一致/Range 206/中文名/篡改 403/临时对象删除后 404/不缓存/CORS；临时对象已清理）；**浏览器端整链路、缓存规则状态变为配置成功、控制台证书/费用提醒、回退重启演练与生产 `.env` 增加 `OSS_CDN_DOMAIN` 尚未完成** | 按 `docs/CDN-ACCELERATION.md` 第 3/5 章与本文 §3.4（3.18）、§8.4（8.4.9）、§8.5（8.5.6）、§9.6 执行并记录；上线前须用户确认/执行 | **上线前须用户确认/执行（CDN 已开通，签名链路待验收）** |

> 以上为编写时已知事项，不代表完整清单；现场核对可能发现其他问题，均须按本清单记录并按 7.1 判定 Go/No-Go。**2026-12-24 验收更新**：9.5 已完成（真实 OSS 预览/下载/续期/取消/清理复验通过）；9.6/9.9 部分完成，仅剩 Safari/Firefox、真实短 TTL 长上传自动续期手工复现、生命周期等控制台确认与 `response-content-type` 偏差确认；总进度 73/75 完整、2 项部分（TODO 勾选与交接记录由主任务维护）。

### 0.3 TODO 10.1 / 10.2 要求覆盖索引

| TODO 10.1 / 阶段 10 要求 | 本清单章节 |
| --- | --- |
| 生产 `.env` OSS 配置（`arkiv/`、内网 Endpoint、自定义域名、TTL、占位符、密钥仅存服务器 `.env`、`root:arkiv 640` 与更新流程） | §1 |
| 运维前置：生命周期、AccessKey 轮换/CSV、预算与证书提醒（`oss.iwujiang.cc` + `cdn.iwujiang.cc`）、角色 `oss:GetObject`、CORS/本地端口、Bucket 私有/公共访问阻止/版本控制/防盗链/HTTPS、Nginx 不代理/不缓冲、CDN 已开通仅预览/下载（不缓存/私有回源关闭）、数据库迁移、备份恢复、服务启动权限 | §2、§3 |
| 上线后 `/api/health`（`storage.mode/ready`）与系统设置页状态、测试连接与切换 OSS/LOCAL 前置 | §4 |
| `response-content-type` 实际限制与 disposition 策略、真实 OSS 已知验证/阻塞（9.9 对照）、未完成/待用户控制台操作标注 | §0.2、§5、§7.3 |
| 需求 4.10.3 / 第 10/11 章确认事项覆盖 | §6 |
| Go/No-Go 判定与授权后执行顺序 | §7 |
| TODO 10.2 上线后验证（登录/初始化、设置测试与切换、上传续传、预览、下载、删除、健康检查、日志脱敏、清理统计） | §8 |
| TODO 10.2 回滚方式（设置切回 LOCAL、应用版本与 `.env` 恢复、迁移、`arkiv/` 对象与待清理项） | §9 |
| TODO 10.2 证书续期后续操作、生命周期规则复核、AccessKey/预算持续提醒 | §10 |
| TODO 10.2 覆盖索引、授权边界与签署 | §11 |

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

- 更改 OSS 配置（含轮换 AccessKey）后，须由超级管理员在「系统设置 → 存储设置」执行「测试 OSS 连接」，并按第 8 章做一次真实上传/预览/下载验证；若配置错误导致 OSS 模式不可用：应用仍会启动，`/api/health` 返回 503 且 `storage.ready=false`（不会调用远端 OSS），可修正 `.env` 后重启，或登录后在设置页切回「本地磁盘」。
- 回滚 `.env`：用备份恢复（保持 `root:arkiv 640`）→ 重启 → 核对 `/api/health` 与设置页测试连接；不要用旧备份覆盖后不检查权限。
- 安全：不要在 shell 历史、终端录屏、聊天或截图中暴露密钥；如怀疑泄露，按 `docs/OSS-PREPARATION.md` 8.5 立即轮换并记录。

| # | 核对项 | 核对方法 | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- |
| 1.12 | 初始权限与属主符合 `root:arkiv 640`；服务用户只读、root 可写 | 同 §1.2 第 1.1 项命令；记录 `stat` 输出 | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 1.13 | 已确认并演练更新流程：备份 600 → 编辑 → 权限保持 → 可读检查 → 重启 → 健康检查 → 设置页测试连接；备份路径与回滚步骤已记录 | 记录操作人/授权范围/命令执行结果；仅在用户授权后实际更新；未实际执行的项保留未勾选 | - [ ] 待核对 | （填写：备份文件名/授权记录） | （填写） | （填写） |
| 1.14 | 备份脚本产出的 `env.backup` 权限为 root `600`；备份目录与备份介质权限受控 | 见 §3.3；`stat -c '%a %U:%G' /var/backups/arkiv/<时间戳>/env.backup` | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 1.15 | 已阅读并接受：`OSS` 故障不自动降级本地；配置不完整时应用仍启动但健康检查 503；切回 LOCAL 始终允许且不影响已有文件/会话 | 阅读需求 4.1/4.10 与 `docs/DEPLOYMENT.md` 13.3/13.4；在 Go/No-Go 记录确认 | - [ ] 待核对 | （填写） | （填写） | （填写） |

## 2. 阿里云 OSS 控制台运维前置（上线前须用户确认/执行）

> 以下事项涉及阿里云 OSS/RAM/费用中心/日历提醒，**均须由用户确认或执行**；本清单编写时未执行任何控制台操作。`docs/OSS-PREPARATION.md` 中记录已于 2026-12-23/24 完成的配置（Bucket、自定义域名/HTTPS、CORS 含 3000 源、角色 `oss:GetObject`）已部分实测/确认，上线前仍须在控制台复核当前状态并记录证据；生命周期、AccessKey 轮换/CSV、证书/预算提醒等仍待用户确认。控制台路径与详细截图核对以 `docs/OSS-PREPARATION.md` 为准。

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
  - 本地开发/构建：`http://localhost:5173`、`http://127.0.0.1:5173`、`http://localhost:3000`、`http://127.0.0.1:3000`；
  - **2026-12-24 已确认**：默认 `3000` 源已加入现有 CORS 规则并实测通过（3000/5173/生产来源 OPTIONS 预检均 200，Chrome/Edge 3000 同源直传/暂停续传/预览/下载通过；未配置的 5174 返回 403）。若使用其他端口/主机（如 5174）或 `localhost`/`127.0.0.1` 不同写法，须按实际 Origin 补充；生产部署页面为 `https://arkiv.iwujiang.cc`。

| # | 核对项与上线要求 | 核对方法 | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- |
| 2.4 | CORS 来源精确列出生产 `https://arkiv.iwujiang.cc` 与本地来源 `http://localhost:5173`、`http://127.0.0.1:5173`、`http://localhost:3000`、`http://127.0.0.1:3000`；不使用 `*`、无结尾 `/` | OSS 控制台 → 数据安全/权限控制 → 跨域设置 → 核对现有规则来源列表；**2026-12-24 已确认 3000 源已加入并实测**；上线前复核来源列表并记录证据；执行下方预检命令；**上线前须用户确认/执行** | - [x] 通过（2026-12-24 已确认/实测，上线前复核） | （填写：上线前复核截图/日期） | （填写） | （填写） |
| 2.5 | 允许 Methods：`GET`、`POST`、`PUT`、`DELETE`、`HEAD`；允许 Headers：`*`；暴露 Headers 每行一个：`ETag`、`x-oss-request-id`、`Content-Range`、`Accept-Ranges`、`Content-Length`、`Content-Disposition`；缓存时间 `600` 秒；勾选 `Vary: Origin` | 控制台跨域设置逐项核对；预检响应应包含 `Access-Control-Allow-Origin`（与请求 Origin 一致）、`Access-Control-Allow-Methods`、`Access-Control-Expose-Headers` 六项、`Vary: Origin`；**上线前须用户确认/执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 2.6 | CORS 预检实测通过：生产来源返回 200/204 且响应头正确；本地 5173 与 3000 来源均返回对应来源；未配置的 5174 返回 403 属预期 | 执行下方 `curl -X OPTIONS` 预检；**2026-12-24 已实测**：生产、`http://localhost:5173`、`http://localhost:3000`、`http://127.0.0.1:3000` 均 200，未配置的 5174 返回 403；上线前复核并记录 HTTP 状态与关键响应头（不记录任何密钥） | - [x] 通过（2026-12-24 已实测，上线前复核） | （填写：上线前复核日期/摘要） | （填写） | （填写） |
| 2.7 | 本地浏览器/端口范围已确认：3000 源已加入并实测；用户确认 Safari/Firefox 是否列为上线条件 | 记录 Safari/Firefox 复验安排或接受范围、决定人/日期；如使用其他本地端口按 OSS-PREPARATION 6.3 补充 CORS | - [ ] 待核对 | （填写：Safari/Firefox 决定/日期） | （填写） | （填写） |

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

# 本地生产构建默认来源（2026-12-24 已加入 CORS 并实测 200）
curl -i -X OPTIONS 'https://oss.iwujiang.cc/' \
  -H 'Origin: http://localhost:3000' \
  -H 'Access-Control-Request-Method: PUT' \
  -H 'Access-Control-Request-Headers: content-type,x-oss-security-token'

curl -i -X OPTIONS 'https://oss.iwujiang.cc/' \
  -H 'Origin: http://127.0.0.1:3000' \
  -H 'Access-Control-Request-Method: PUT' \
  -H 'Access-Control-Request-Headers: content-type,x-oss-security-token'
```

> 预期生产与已配置来源返回 `Access-Control-Allow-Origin` 等于请求 Origin，暴露 Headers 含六项，`Vary: Origin`；**2026-12-24 实测**：生产、5173 与 3000 来源均返回 200，未配置的 `http://localhost:5174` 返回 403；上线前复核仍须记录证据。

### 2.3 生命周期规则（7 天清理未完成分片碎片）

| # | 核对项与上线要求 | 核对方法 | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- |
| 2.8 | 规则 `arkiv-incomplete-multipart-cleanup` 已保存：生效范围为**整个 Bucket**；对象标签/文件大小关闭；排除部分对象/允许前缀重叠关闭；**文件执行策略为「不启用」**；**碎片执行策略为指定天数 `7` 天**；规则列表显示已保存 | OSS 控制台 → Bucket → 数据管理 → 生命周期，查看规则列表并点开核对；按 `docs/OSS-PREPARATION.md` 7.1 逐项核对：只清理超过 7 天的未完成分片碎片、**不删除正常文件、不转储正常文件**；保存截图并记录确认日期；**上线前须用户确认/执行**（应用凭据无法核验保存状态，9.9 第 11 项待确认） | - [ ] 待核对 | （填写：控制台截图/日期） | （填写） | （填写） |
| 2.9 | 不存在会删除/转换正常文件的文件生命周期规则；生命周期仅作为应用清理任务（取消/过期 Abort、孤儿分片扫描）的兜底 | 检查生命周期规则文件执行策略为不启用；确认没有「文件过期删除」「存储类型转换」等规则；记录本季度复核计划；**上线前须用户确认/执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |

> 说明：生命周期规则创建后 24 小时内加载，加载完成后每天执行；它只清理未完成多段上传的碎片，不会删除已完成的正常对象。应用自身清理任务仍是主路径（`UPLOAD_SESSION_TTL_DAYS=7` 对齐）。不要在此配置正常文件过期删除或存储类型转换。上线前与每季度按 `docs/DEPLOYMENT.md` 13.7 复核保存状态。

### 2.4 RAM 用户、RAM 角色与最小权限（含 `oss:GetObject` 已补充）

| # | 核对项与上线要求 | 核对方法 | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- |
| 2.10 | RAM 用户 `arkiv-oss-app` 仅编程访问、非控制台登录；绑定 `arkiv-oss-app-policy`：对象 `PutObject`/`GetObject`/`DeleteObject`/`AbortMultipartUpload`/`ListParts`，Bucket 级 `ListMultipartUploads`，限定到 `arkiv-oss-upload-role` 的 `sts:AssumeRole`；无 `ListObjects`/`ListBuckets`/Bucket 管理权限；未使用主账号 AK | RAM 控制台 → 身份管理 → 用户 → `arkiv-oss-app` → 权限管理/凭证管理；核对策略 JSON（`docs/OSS-PREPARATION.md` 8.2）；确认 AccessKey 仅为新的 RAM 用户 AK；**上线前须用户确认/执行** | - [ ] 待核对 | （填写：策略名/核对人，不含密钥） | （填写） | （填写） |
| 2.11 | RAM 角色 `arkiv-oss-upload-role` 信任当前云账号、最大会话 1 小时、ARN 与 `.env` 的 `OSS_ROLE_ARN` 一致；仅绑定 `arkiv-oss-upload-policy`（不绑定 `arkiv-oss-app-policy`）；含上传/取消/对账与签名所需最小权限 `oss:PutObject`、`oss:GetObject`、`oss:AbortMultipartUpload`、`oss:ListParts`；不含 `DeleteObject`/`ListObjects`/`ListBuckets`/Bucket 管理权限 | RAM 控制台 → 角色 → 权限管理/信任策略；核对策略 JSON；确认 `OSS_ROLE_ARN` 一致；2026-12-24 已确认补充 `oss:GetObject`；上线前复核并记录证据；**上线前须用户确认/执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 2.12 | **角色具备最小权限 `oss:GetObject`**（用于 STS 签名 URL 预览/下载）；**本项目本地 `dev/` 与生产 `arkiv/` 共用 Bucket/角色，资源保持 `arkiv-files-prod-7k2m/*`**（如拆分独立生产角色/Bucket 才可收紧到 `arkiv/*`，否则本地直传会失败）；上传 Session Policy 仍仅对单对象 `oss:PutObject`，签名 Session Policy 仍仅对单对象 `oss:GetObject` | **2026-12-24 已补充并实测通过**：`arkiv-oss-upload-policy` Action 现含 `oss:PutObject`、`oss:GetObject`、`oss:AbortMultipartUpload`、`oss:ListParts`；真实 OSS 预览（PDF Range/翻页缩放、JPG/PNG、视频 seek、音频、SVG 服务端代理 `CSP sandbox` 无直链、Office/ZIP 信息卡、签名过期重试、对象缺失提示）与下载（302 自定义域名、中文重命名、Range 206、字节一致、不经 ECS、匿名 401）复验通过。上线前复核策略仍含 `oss:GetObject`（完整 JSON 见 `docs/OSS-PREPARATION.md` §8.3 验收记录；**不要修改/绑定 `arkiv-oss-app-policy`**）；后续调整策略须重新复验预览/下载 | - [x] 通过（2026-12-24 已补充并实测，上线前复核） | （填写：上线前复核证据/日期） | （填写） | （填写） |
| 2.13 | 已理解「测试 OSS 连接」不验证角色 `oss:GetObject`/角色实际 OSS 权限与浏览器直传，不能以连接测试成功代替真实预览/下载验收 | 阅读 §4.3/§5.4；在 7.3 记录真实预览/下载复验结果（角色 `oss:GetObject` 已于 2026-12-24 补充并单独复验）；**上线前须用户确认/执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |

角色 `arkiv-oss-upload-policy` 当前策略（2026-12-24 已补充 `oss:GetObject` 并验证；后续调整后请复验；不要把真实密钥写入策略）：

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
      "Resource": "acs:oss:*:*:arkiv-files-prod-7k2m/*"
    }
  ]
}
```

> 策略说明：本项目本地开发（`dev/`）与生产（`arkiv/`）共用 Bucket 与角色，资源保持 `acs:oss:*:*:arkiv-files-prod-7k2m/*`（与 2026-12-24 配置一致）；不要误收紧为仅 `arkiv/*`，否则本地直传/预览会失效；若以后拆分独立生产角色或 Bucket，才可将生产角色收紧到 `arkiv/*`。`oss:GetObject` 是签名 URL 预览/下载必需；Session Policy 只能收窄、不能放大角色自身权限，因此角色本身必须具备该权限（2026-12-24 已补充并完成真实预览/下载复验）。**不要修改 `arkiv-oss-app-policy`（RAM 用户策略，已正确包含 GetObject/Delete/ListMultipartUploads/sts:AssumeRole）**，也不要将其绑定给角色或给角色增加 `oss:DeleteObject`、`oss:ListObjects`、`oss:ListBuckets` 或 Bucket 管理权限。角色最大会话时间保持 1 小时与 `OSS_STS_DURATION_SECONDS=3600` 匹配。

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
| 2.17 | 阿里云费用中心已设置月度预算/余额提醒（阈值与通知方式按团队要求），用于监控 OSS 存储/请求/回源流量与 CDN 流量费用；确认当前无异常欠费/资源 | 阿里云费用中心 → 预算管理/余额预警；设置并保存；记录阈值/通知人/截图；定期查看 Bucket 用量与请求费用；**上线前须用户确认/执行** | - [ ] 待核对 | （填写：预算阈值/通知人/截图） | （填写） | （填写） |
| 2.18 | 已设置双证书续期提醒：① `oss.iwujiang.cc`：**2027-02-20 开始申请新证书**、**2027-03-15 前完成 OSS 证书托管**（到期 2027-03-22 23:59，按 `docs/OSS-PREPARATION.md` 5.5）；② `cdn.iwujiang.cc`：**2027-02-25 开始关注、2027-03-20 前完成 CDN 新证书部署**（`cert-3jzxf` 到期 2027-03-29 07:59:59，按 `docs/CDN-ACCELERATION.md` 2.3/5） | 在手机日历/提醒事项/团队提醒中创建两次提醒并截图；确认当前证书到期日（§2.1 `openssl`）；到期前重新申请免费证书并在 OSS 完成证书托管，续期后更新提醒与记录；**上线前须用户确认/执行** | - [ ] 待核对 | （填写：提醒截图/当前 notAfter） | （填写） | （填写） |
| 2.19 | 已了解证书到期影响与续期方式：免费证书 90 天、不支持续费/自动同步，到期需重新申请并覆盖 OSS 证书托管；过期会导致直传、预览、下载全部失败 | 阅读 `docs/OSS-PREPARATION.md` 5.4/5.5 与 `docs/DEPLOYMENT.md` 13.7；在 Go 记录确认 | - [ ] 待核对 | （填写） | （填写） | （填写） |

### 2.7 防盗链与公共读前缀

| # | 核对项与上线要求 | 核对方法 | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- |
| 2.20 | 防盗链默认保持**未启用/未配置**（当前内部文档采用私有 Bucket + 登录鉴权 + 短期签名 URL，不依赖 Referer 防护）；不新增公开读前缀/公共读链接。如后续确需启用防盗链，属于产品范围调整，须先经用户确认并按 `docs/OSS-PREPARATION.md` 14.4 配置（白名单、开启「允许空 Referer」等，否则直接打开链接会 403） | OSS 控制台 → 数据安全 → 防盗链，确认当前状态并记录；检查未配置公开读前缀/Bucket Policy 公共读；**上线前须用户确认/执行**（保持未配置或按确认方案配置） | - [ ] 待核对 | （填写：当前状态/确认日期） | （填写） | （填写） |
| 2.21 | 未在应用内或控制台提供公开链接/公共读能力；免登录分享链接不在本期需求范围，不因 OSS 上线而放宽 Bucket 私有策略 | 核对 Bucket 私有/阻止公共访问状态（§2.1）；确认需求第 10 章范围；**上线前须用户确认/执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |

> `oss.iwujiang.cc` 不绑定 CDN、独立加速域名 `cdn.iwujiang.cc` 仅用于预览/下载读取的核对在 §3.4；Nginx 无需为 OSS/CDN 文件流量增加代理/缓冲也见 §3.4。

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
| 3.9 | 重启持久化与开机自启：`systemctl is-enabled arkiv mysql nginx` 均为 enabled；`systemctl restart arkiv`（或在维护窗口重启 ECS）后登录态/文件列表/存储模式设置保持；未完成的本地/OSS 上传会话可续传（第 8 章验证） | `systemctl is-enabled ...`；`systemctl restart arkiv` 后复查 `/api/health` 与设置页；重启验证安排在用户授权窗口；**待用户授权后在服务器执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |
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
| 3.17 | **Nginx 无需为 OSS/CDN 文件流量增加代理/缓冲配置**：分片 PUT 直传直达 `https://oss.iwujiang.cc`（不经过 CDN）；预览/下载签名 URL 与 302 跳转经 `https://cdn.iwujiang.cc`（或未配置 CDN 时直连 `https://oss.iwujiang.cc`）回源 OSS，均不经过 ECS/Nginx；未新增 OSS 代理、缓冲、大 body 或额外 `location`；现有 `arkiv-proxy.conf` 由 `location /` 引入，反代整个应用（`/api` 与前端 SPA；含本地上传/下载、SVG 服务端代理、设置与签名接口），`proxy_buffering off`/长超时保持现状；OSS 大流量不经过 Nginx；SVG 预览为唯一小流量例外（走 `/content` 服务端流式代理并带 CSP sandbox/nosniff，支持 Range） | 只读查看 `/etc/nginx/sites-available/arkiv` 与 `/etc/nginx/snippets/arkiv-proxy.conf`（或以 `nginx -T` 摘要核对）；确认没有为 `oss.iwujiang.cc` 增加 upstream/location/proxy_buffer/大 `client_max_body_size`；`client_max_body_size` 只需覆盖本地分片上传（默认 16m 足够，OSS 直传不受限制）；**待用户授权后在服务器执行** | - [ ] 待核对 | （填写：配置核对摘要） | （填写） | （填写） |
| 3.18 | **CDN 已开通但仅用于预览/下载读取**：`cdn.iwujiang.cc` 已添加 CDN 且状态正常；`oss.iwujiang.cc` 未绑定 CDN，CNAME 仍指向 OSS；CDN 源站 HTTPS/443、回源 HOST/SNI 匹配、Range 回源开启、缓存 `/*` 0 秒、忽略参数=否且保留回源参数=是、重写回源参数关闭、私有 Bucket 回源关闭/未授权、CDN URL 鉴权/远程鉴权/防盗链关闭、压缩/页面优化关闭、CORS 透传 OSS Bucket CORS；`oss.iwujiang.cc` CNAME/证书/CORS 未改动；应用 `.env` 配置 `OSS_CDN_DOMAIN=https://cdn.iwujiang.cc`（生产部署后） | 按 `docs/CDN-ACCELERATION.md` 第 2/3/5 章逐项核对并记录（只记录参数值与脱敏结果）；核对 `dig +short oss.iwujiang.cc CNAME` 未变；2026-12-29 外部只读验证已通过（DNS/证书/TLS/HTTP 301/未签名 403/CORS/`X-Cache: MISS`）；带签名 URL 验收与缓存规则最终状态仍待完成；**上线前须用户确认/执行** | - [ ] 待核对 | （填写：核对摘要/日期） | （填写） | （填写） |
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

1. **健康检查不调用远端 OSS/STS**：`storage.ready=true` 只说明当前模式配置完整/合法，不证明 OSS 网络可达、RAM 角色权限正确（例如策略误删 `oss:GetObject` 时健康检查仍可能 200）或浏览器 CORS 正常；必须结合设置页「测试 OSS 连接」与第 8 章真实业务验收判断。
2. **OSS 模式配置不完整/非法**：应用仍可启动（输出醒目脱敏 error 日志，只列变量名/规则）；`/api/health` 返回 503、`status=error`、`storage.mode=OSS`、`storage.ready=false`；不静默降级本地；超级管理员仍可登录，修复 `.env` 后重启或切回 LOCAL；新的 OSS 上传初始化返回 503 `STORAGE_NOT_CONFIGURED`。
3. **LOCAL 模式缺少/非法 OSS 配置**：不阻止启动与本地模式上传；健康检查 200、`storage.mode=LOCAL`、`ready=true`；设置页会显示 OSS 配置缺失/问题，但仅影响切换到 OSS 的能力。
4. **数据库不可用**：`/api/health` 返回 503、`checks.database=error`；存储状态读取异常时返回默认模式且 `ready=false`；需先恢复 MySQL。
5. **环境变量修改后**：必须重启 `arkiv` 才加载新配置；重启后重新查看 `/api/health` 与设置页快照。

**上线前/上线后健康检查核对表：**

| # | 核对项 | 核对方法 | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- |
| 4.1 | 公开 HTTPS 与本机 `/api/health` 均可访问；响应不含密钥、Bucket 内部错误详情或签名 URL；`checks.database/storage` 均为 `ok`；`storage.mode` 与当前模式一致、`ready=true` | `curl -fsS http://127.0.0.1:3000/api/health` 与 `curl -fsS https://arkiv.iwujiang.cc/api/health`；记录 JSON 摘要；**待用户授权后在服务器/受信环境执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 4.2 | 切换到 OSS 后 `/api/health` 返回 200 且 `storage: { mode: "OSS", ready: true }`；`systemctl restart arkiv` 后仍保持 OSS/ready=true（模式持久化） | 切换 OSS 后执行健康检查；重启后复查；记录切换时间/重启时间；**待用户授权后执行（与第 8 章联动）** | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 4.3 | 已知异常分支已通过自动化/9.9 测试覆盖（OSS 配置缺失 → health 503/ready=false、应用仍启动、可登录切回 LOCAL；LOCAL 缺少 OSS 配置仍可上传）；生产不要求人为破坏 `.env` 演练，如需演练须用户同意并先备份 `.env`、在维护窗口执行并恢复 | 参考 `docs/archive/oss-v0.6/handoffs/9.9-full-regression.md`；如做生产演练，记录审批/备份/恢复时间与结果；**上线前须用户确认/执行** | - [ ] 待核对 | （填写：接受测试证据或演练记录） | （填写） | （填写） |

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
| 4.8 | 切回 LOCAL 路径可用且无需 OSS 校验：切换后新上传走本地，已有 OSS 文件仍可按原类型访问（依赖 OSS 与角色权限）；不自动迁移/删除 OSS 对象 | 按第 8 章在上线后验证；记录结果；**待用户授权后执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |

### 4.3 测试连接与切换 OSS/LOCAL 的前置和语义

| # | 前置项 | 要求 | 核对方法 | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 4.9 | 服务运行与配置加载 | `arkiv` 已运行；修改 `.env` 后已重启；配置校验 `complete=true`、`valid=true`，`missingVariables`/`issues` 为空；生产前缀 `arkiv/`、内网开关/Endpoint、自定义域名、TTL 合法 | `systemctl is-active arkiv`；设置页 OSS 配置就绪信息显示就绪；`/api/health` 符合预期；**待用户授权后执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 4.10 | 超管登录与权限 | 超级管理员账号存在且可登录（HTTPS + `COOKIE_SECURE=true`）；子管理员无权限；未登录 401 | 浏览器登录超管/无痕/子管理员账号核对；**待用户授权后执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 4.11 | RAM 用户凭据与权限 | `arkiv-oss-app` 的新 AccessKey 有效且不是主账号 AK；`arkiv-oss-app-policy` 含限定角色的 `sts:AssumeRole` 与 OSS 对象 `PutObject`/`GetObject`/`DeleteObject`/`AbortMultipartUpload`/`ListParts`、Bucket 级 `ListMultipartUploads`；无 `ListObjects`/`ListBuckets`/Bucket 管理权限；AccessKey 仅存服务器 `.env` | RAM 控制台核对策略 JSON/用户状态（§2.4、§2.5）；通过测试连接验证 STS 与探针读写删；**上线前须用户确认/执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 4.12 | RAM 角色与 ARN | 角色 `arkiv-oss-upload-role` 存在、信任当前账号、最大会话 1 小时、ARN 与 `OSS_ROLE_ARN` 一致；绑定 `arkiv-oss-upload-policy`（含上传/取消/对账与最小 `oss:GetObject`）；不要绑定 `arkiv-oss-app-policy` | RAM 控制台核对角色详情/策略；设置页 Role ARN 与 `.env` 一致；**角色 `oss:GetObject` 补充与真实预览/下载复验见 §2.4/§7.3**；**上线前须用户确认/执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 4.13 | 网络、Endpoint 与时钟 | 服务器可访问 STS 与 OSS API：生产 ECS 与 Bucket 同地域，`OSS_USE_INTERNAL_ENDPOINT=true` 时使用 `OSS_INTERNAL_ENDPOINT`（ECS 内网可达）；安全组出方向允许 HTTPS；服务器时间同步（NTP），避免签名时间偏移 | 通过设置页测试连接验证 STS/OSS 可达；`timedatectl status`；`docs/DEPLOYMENT.md` 2.1；**待用户授权后执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 4.14 | 测试连接覆盖范围认知 | 测试连接会校验配置、900 秒 STS AssumeRole、RAM 用户凭据在配置前缀下探针写入/读取/删除；**不验证角色实际 OSS 权限（包括 `oss:GetObject` 与浏览器直传相关权限）、Bucket CORS 与浏览器链路**；测试成功不等于真实业务链路就绪 | 记录已阅读/确认；测试成功后仍按第 8 章做真实上传/预览/下载/删除验收；**上线前须用户确认/执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |

> 语法提示：`PUT /api/settings/storage` 的请求体为 `{"mode":"LOCAL"}` 或 `{"mode":"OSS"}`（页面操作即可，不需要手动 curl）；切换 OSS 失败时可能返回 `STORAGE_NOT_CONFIGURED`、`OSS_STS_FAILED`、`OSS_UPLOAD_FAILED` 等脱敏错误，原模式保持不变；切 LOCAL 始终允许。

### 4.4 健康检查、设置页与真实 OSS 可用性对照

| 场景 | `/api/health` | 系统设置页 | 实际 OSS 业务可用性 / 运维动作 |
| --- | --- | --- | --- |
| LOCAL 模式，OSS 配置缺失/不完整 | 200，`status=ok`，`storage.mode=LOCAL`、`ready=true`（前提 DB/本地目录正常） | 当前模式本地磁盘；OSS 配置就绪信息显示未配置/不完整与缺失变量，但不阻塞本地；测试连接/切换 OSS 会被配置校验拒绝 | 本地上传/预览/下载/删除正常；OSS 未就绪；补全 `.env` 并重启后再测试/切换 |
| LOCAL 模式，OSS 配置完整且合法 | 200，`storage.mode=LOCAL`、`ready=true` | 配置就绪；可点击测试 OSS 连接；保存切换 OSS 前需二次确认 | 仍上传本地；测试连接成功后可切换 OSS；切换仅影响新会话 |
| OSS 模式，配置完整合法，角色已具备 `oss:GetObject`（2026-12-24 已补充并复验） | 200，`status=ok`，`storage.mode=OSS`、`ready=true`（健康检查不检查角色权限） | 配置状态就绪、无缺失变量/问题；测试连接可能成功（探针用 RAM 用户，不验证角色 GetObject） | 真实上传/续传/完成、图片/PDF/音视频预览与 OSS 下载已通过 `dev/` 复验（2026-12-24）；生产上线后仍按第 8 章验证。若后续策略误删 `oss:GetObject`，预览/下载会 403 `AccessDenied`，须先修复策略并复验 |
| OSS 模式，配置缺失/非法 | 503，`status=error`，`storage.mode=OSS`、`ready=false`；应用仍启动可登录 | 页面错误横幅列出缺失变量/配置问题；可切回「本地磁盘」；测试/切 OSS 失败 | 新 OSS 上传初始化返回 503 `STORAGE_NOT_CONFIGURED`，不静默降级本地；修复 `.env` 重启或由超管切回 LOCAL；已有 OSS 文件访问仍依赖 OSS/角色 |
| OSS 模式，配置合法但 OSS 网络/权限故障（非配置缺失） | 可能仍为 200、`mode=OSS`、`ready=true`（不调用远端 OSS） | 配置快照仍就绪；测试连接失败并显示脱敏原因（错误码/OSS 错误码/RequestId） | 上传/完成/预览/下载等调用报错；删除接口数据库记录立即失效并写待删除任务，清理任务重试；不自动降级；排查网络/权限，或切回 LOCAL 供新上传（已有 OSS 文件仍依赖 OSS） |
| 数据库不可用 | 503，`checks.database=error`；存储状态读取失败时返回默认模式且 `ready=false` | 无法读取/切换设置（依赖 DB）；登录不可用 | 先恢复 MySQL；检查备份/迁移；恢复后重新核对健康检查与设置 |

## 5. 真实 OSS 已知行为、验证边界与阻塞项

### 5.1 `response-content-type` 限制与 disposition 策略

- **真实 OSS 限制（9.5 发现并已修复代码）**：真实 OSS 对 GET 请求携带 `response-content-type` 返回 400 `InvalidRequest`（`x-oss-ec 0017-00000902`，“Can not override response header on content-type”）。当前业务签名 URL 已移除 `response-content-type`；0.5 签名器保留显式传入能力但不再默认注入。**该行为与需求 4.7/4.8 文字中「设置正确 `response-content-type` / 强制附件 + `application/octet-stream`」存在偏差，上线前须用户确认/执行（确认是否接受）**。2026-12-24 真实 OSS 复验确认当前策略（上传 MIME + disposition + SVG 代理）下预览/下载均正常，但偏差仍待用户确认。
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
| 5.2 | 签名 URL 不携带 `response-content-type`；下载带 attachment + RFC 5987 中文文件名；SVG 走服务端代理并带 `CSP sandbox`/`nosniff`、支持 Range；不可内联类型强制附件 | 参考 9.5 修复与自动化测试（`files-signed-url`、`files-stream-oss-redirect`、`oss-file-signed-url`、`files-oss-svg-proxy` 等）；**2026-12-24 真实 OSS 复验已通过**（PDF/图片/视频/音频/SVG/Office 信息卡/签名过期重试/对象缺失；下载 302/中文名/Range 206/字节一致/不经 ECS/匿名 401）；生产上线后按第 8 章复验；检查签名 URL 时只看参数名，不记录完整 URL | - [ ] 待核对 | （填写：上线后复验记录） | （填写） | （填写） |
| 5.3 | 已确认签名 URL 仅使用 STS 临时凭证、有效期不超过临时凭证剩余有效期、响应 `no-store`、不写日志；日志无签名参数/Token | 自动化测试/9.5 证据 + §5.4 日志扫描；2026-12-24 真实 `/credentials` 续期返回 200 no-store 新凭证且 `uploadId`/`objectKey`/`bucket` 不变、取消 204；生产日志抽查在第 8 章记录 | - [ ] 待核对 | （填写） | （填写） | （填写） |

### 5.2 9.9 全量回归与需求第 9 章 14 项对照

> 来源：`docs/archive/oss-v0.6/handoffs/9.9-full-regression.md` 与 2026-12-24 后续真实 OSS 复验记录（TODO 勾选与交接记录由主任务同步）。**2026-12-24 更新：角色 `oss:GetObject` 与 CORS 3000 已解决并实测；9.5 已完成；9.9 剩余部分仅限真实短 TTL 长上传自动续期手工复现、生命周期规则控制台确认、`response-content-type` 偏差确认与 Safari/Firefox 复验。** 以下为对照摘要；未关闭的待确认项不得表述为全部通过。

| 需求第 9 章验收项 | 当前结论 | 说明/待确认 | 本清单覆盖 |
| --- | --- | --- | --- |
| 1 迁移与回归 | 通过 | 空库/旧库迁移、重复部署、`db:status`、旧数据 `storage_type=LOCAL`；全量测试连续 2 轮；旧库本地真实回归 | §3.1 |
| 2 设置与权限 | 通过 | 设置接口/页面/权限/失败保持/重启保持；实时 smoke 配置缺失拒绝/切回 LOCAL | §4.2/§7.2 |
| 3 本地模式回归 | 通过 | 本地 0 字节/多分片/续传/合并/预览/下载 Range/中文名/删除/清理 | §4/§5 |
| 4 OSS 直传 | 通过 | 9.5/9.6 Chrome/Edge 真实直传自定义域名/STS/Content-MD5、API 流量 565B、耗时速度展示；3000/5173 同源直传通过 | §2.2/§4.3 |
| 5 OSS 分片与断点续传 | 通过 | 暂停/继续、刷新重选、断网、重启、NoSuchUpload 重建/外部 Abort | §5.3 |
| 6 完成与一致性 | 通过 | 9.4 四文件 CRC64 一致、篡改 422、缺片/坏片、0 字节、幂等、MERGING 恢复 | §5.3 |
| 7 凭证与长上传 | **部分** | 自动化覆盖 Policy/续期单飞/403 刷新；9.4 真实 STS 越权 403/零泄露；2026-12-24 真实 `/credentials` 续期返回新凭证（200 no-store、`uploadId`/`objectKey`/`bucket` 不变）与取消 204；**连续 >10 分钟长上传自动续期未单独手工复现** | §0.2 第 7 项 |
| 8 预览 | 通过（2026-12-24 复验） | 真实 PDF Range/翻页缩放、JPG/PNG、视频 seek、音频、SVG 服务端代理 `CSP sandbox` 无直链、Office/ZIP 信息卡、签名过期重试、对象缺失提示均通过；**`response-content-type` 偏差仍待用户确认** | §2.4/§5.1 |
| 9 下载 | 通过（2026-12-24 复验） | 真实 OSS 302 自定义域名、中文重命名、Range 206、字节一致、不经 ECS、匿名 401 通过 | §2.4/§5.1 |
| 10 混合文件库 | 通过（2026-12-24 复验补充） | 列表/搜索/存储类型筛选/游标/性能通过；真实 OSS 预览/下载复验通过 | §5 |
| 11 删除与清理 | **部分** | 删除即时 204/待办重试/Abort/孤儿分片/本地清理通过；**生命周期规则保存状态需控制台人工确认** | §2.3 |
| 12 配置与健康检查 | 通过 | 配置校验/health 集成/日志脱敏；实时健康 200/503、缺失变量列表、切回 LOCAL | §4/§5.4 |
| 13 兼容性与性能 | **部分** | Chrome/Edge、本地 5173/3000、9.3 性能实测通过；**Safari/Firefox 未验证** | §2.2/§5.3 |
| 14 文档 | 通过 | 9.7/9.8 文档完成；无真实密钥；无 `.env`/`data/`/`dist` 被跟踪 | §6 |

> **2026-12-24 剩余未满足/待确认**：① `response-content-type` 偏差待用户确认；② 真实短 TTL 长上传自动续期未单独手工复现（自动化已覆盖）；③ 生命周期规则保存状态待控制台确认；④ Safari/Firefox 未验证。**已解决**：角色 `oss:GetObject` 已补充并真实预览/下载复验通过；Bucket CORS 已加入 3000 源并预检、3000 同源直传/续传/预览/下载通过；`dev/` 测试对象/分片/临时库已清理。上线前仍不得将上述待确认项视为已通过。

### 5.3 9.4/9.5/9.6 已验证事实与未完成项

- **9.4 真实 OSS CRC64 一致性（已完成）**：使用真实 OSS 验证 0 字节、约 1.5MB、12MB、66MB 四文件，客户端 `fileCrc64` 与 OSS `x-oss-hash-crc64ecma` 全部一致；分片 ListParts ETag/Size 核对通过；错误 CRC 返回 422 `FILE_HASH_MISMATCH`、错误 Content-MD5 被 OSS 拒绝、STS 临时凭证上传其他对象键 403 `AccessDenied`；取消后 ListParts 返回 `NoSuchUpload`；修复了真实 OSS HEAD 404/403 响应体为空、从 `x-oss-err` 解析错误的缺陷。算法确认无需降级。详见 [9.4 交接](./archive/oss-v0.6/handoffs/9.4-real-oss-crc64.md)。
- **9.5 真实 OSS 端到端（2026-12-24 复验通过）**：真实上传 11.17MB 3 分片直达 `https://oss.iwujiang.cc/dev/files/...`，携带 STS/`x-oss-security-token`/`Content-MD5`，同批 API 请求体总计 565B、`/chunks` 0 次；暂停/继续、刷新重选、断网恢复、服务重启、外部 Abort 后重建会话均通过；缺片/坏片自动补传、同名去重、并发 complete 幂等通过；SVG 代理、Office/zip 信息卡通过；删除/待办重试/取消/过期/孤儿清理通过；本地回归通过。**2026-12-24 角色补充 `oss:GetObject` 后复验**：PDF Range/pdf.js 翻页缩放、JPG/PNG、视频 seek、音频、SVG 服务端代理 `CSP sandbox` 无直链、Office/ZIP 信息卡、签名过期重试、对象缺失友好提示；下载 302 自定义域名、中文重命名、Range 206、字节一致、不经 ECS、匿名 401；真实 `/credentials` 续期 200 no-store 返回新凭证且 `uploadId`/`objectKey`/`bucket` 不变，取消 204；`dev/` 测试对象/分片/临时库已清理。已发现并修复 `response-content-type` 400 缺陷（当前实现移除该参数、依赖上传 MIME + disposition；偏差仍待用户确认）。详见 [9.5 交接](./archive/oss-v0.6/handoffs/9.5-real-oss-e2e.md)（交接记录由主任务同步更新）。
- **9.6 浏览器兼容与本地直传（2026-12-24 复验更新，仅剩 Safari/Firefox）**：Chrome 159/Edge 159 完成分片直传、暂停续传、预览、下载（含本地 5173 与默认 3000 同源、本地视频/PDF Range、本地中文名下载）；本地 `127.0.0.1:5173`/`localhost:5173` 通过；`PORT=5173 npm run start` 与默认 `PORT=3000` 同源链路均通过（3000 源已加入 Bucket CORS，预检 200；未配置的 5174 返回 403）；证书 `CN=oss.iwujiang.cc` 有效至 2027-03-22；无 CORS/签名/证书/混合内容错误；**仅剩 Safari/Firefox 未验证**（Safari 远程自动化关闭、Firefox 未安装）。详见 [9.6 交接](./archive/oss-v0.6/handoffs/9.6-browser-compat.md)（交接记录由主任务同步更新）。
- **9.3 性能与 9.9 回归基线**：10k 混合列表（LOCAL/OSS 各 5000）各筛选/游标查询 P95 均远低于 500ms；200MB 上传/下载/合并内存稳定、不随文件线性增长；服务端 98 套件 901 用例、前端 31 文件 339 用例连续 2 轮通过；`lint`/`typecheck`/`format:check`/`build` 通过。详见 [9.3 交接](./archive/oss-v0.6/handoffs/9.3-performance-stability.md)、[9.9 交接](./archive/oss-v0.6/handoffs/9.9-full-regression.md)、[9.10 交接](./archive/oss-v0.6/handoffs/9.10-final-check.md)。
- **生产上线仍需完成**：上述证据不能替代生产环境实测；须按 §7.2/§7.3 完成剩余控制台确认与生产配置，并按第 8 章做上线后验证。

### 5.4 健康检查/连接测试不能替代的验证与日志脱敏抽查

- **不能仅凭健康检查或测试连接下结论**：
  - `/api/health` **不调用 OSS/STS**：`storage.ready=true` 只代表配置完整/合法，不验证 OSS 网络、角色权限（包括 `oss:GetObject`）、Bucket CORS、HTTPS 证书（浏览器侧）或真实文件操作。
  - 「测试 OSS 连接」验证配置、STS AssumeRole（上传 Session Policy 合法）与 RAM 用户凭据的探针写入/读取/删除；**不验证 RAM 角色的实际 OSS 权限（包括 `oss:GetObject` 与浏览器直传相关权限）、Bucket CORS、浏览器直传、真实签名 URL 预览 Range、下载中文文件名/Range/续传、清理任务与生命周期规则**。
  - 因此上线后必须按第 8 章完成真实上传（含多分片/0 字节/续传）、预览（PDF/图片/音频/视频/SVG 代理）、下载（中文名/Range）、删除/清理与切回 LOCAL 验证；预览/下载项在角色补充 `oss:GetObject` 后已通过 `dev/` 真实 OSS 复验（2026-12-24），生产上线后仍按第 8 章复验并记录。

**上线前/上线后日志与仓库脱敏抽查表（只读；须用户授权后在服务器/受信机器执行）：**

| # | 核对项 | 核对方法 | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- |
| 5.4 | 应用日志（`journalctl -u arkiv`）中无真实 AccessKey/Secret/SecurityToken/完整签名 URL/Cookie/数据库密码；不输出敏感原始日志行，只记录命中计数 | 执行下方计数命令，期望为 0；若大于 0，不要粘贴命中内容，按安全事件处理（脱敏/轮换/修复日志）并记录；**待用户授权后执行** | - [ ] 待核对 | （填写：时间范围/命中计数） | （填写） | （填写） |
| 5.5 | 仓库/构建产物无 `.env` 或真实密钥：`git ls-files` 不含 `.env`；仅 `.env.example` 为占位符；无真实密钥进入 docs/聊天/日志/构建产物 | `git -C /opt/arkiv ls-files -- '*.env' '.env'`；用测试脚本/密钥扫描器扫描仓库与 `server/dist`、`web/dist`（只记录计数，不输出命中值）；参考 9.10 结论；**待用户授权后执行** | - [ ] 待核对 | （填写：扫描计数/范围） | （填写） | （填写） |
| 5.6 | 日志中清理/上传/完成/删除包含 `storageType`/`sessionId`/`fileId`/`objectKey`/结果等排查字段，且无密钥/签名参数（上线后抽查） | 上线后按第 8 章抽查清理与上传关键日志；确认失败原因已截断脱敏；**上线后须用户授权执行** | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 5.7 | 签名 URL 抽查不含 `response-content-type`，且不在文档/日志记录完整 URL（只看参数名/脚本判断） | 上线切换 OSS 后由自动化/脚本检查 `/signed-url`、`/download` Location 的参数名；不把完整 URL 写入文件/聊天；第 8 章执行 | - [ ] 待核对 | （填写） | （填写） | （填写） |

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
| 4.10.3 CDN / v0.7 | CDN 已开通仅用于 OSS 预览/下载读取（`cdn.iwujiang.cc`，`OSS_CDN_DOMAIN` 可选，未配置回退 `OSS_CUSTOM_DOMAIN`）；上传仍直传 `oss.iwujiang.cc`；0 秒不缓存、私有 Bucket 回源关闭、CDN 鉴权关闭、`oss.iwujiang.cc` 不绑定 CDN | §3.4（3.18）、§8.4（8.4.9）、§8.5（8.5.6）、§9.6 | 2026-12-29 外部只读验证通过；应用侧已支持 `OSS_CDN_DOMAIN` 与设置页展示；带签名 URL 的真实验收、缓存规则最终状态与生产部署仍待用户确认/执行；**不得把未验收项勾选为通过** |
| 4.10.3 上线前运维前置 | 确认生命周期 7 天规则已保存；按 OSS-PREPARATION 8.5 轮换曾暴露 AccessKey 并删除含明文密钥 CSV；生产 `.env` 设置 `OSS_UPLOAD_PREFIX=arkiv/`、`OSS_USE_INTERNAL_ENDPOINT=true` | §1.2、§2.3、§2.5 | 角色 `oss:GetObject` 与 CORS 3000 已于 2026-12-24 补充并实测；生命周期规则、AccessKey 轮换/CSV、预算/证书提醒仍为待用户确认/执行项，截至 2026-12-24 未确认；**上线前须用户确认/执行** |
| 4.10.1 环境变量 | OSS 变量完整表、默认值/范围/条件校验；LOCAL 缺失不阻塞启动；OSS 缺失/非法仍可启动并可切回；错误不回显值 | §1、§4 | 实现/自动化与 9.9 已覆盖；生产需按 §1/§4 核对实际 `.env` 与健康/设置页行为 |
| 4.10.2 启动/健康/日志 | 启动自检输出缺失变量/规则；健康检查 `storage.mode/ready` 且不调用远端；日志脱敏、不打印密钥/请求头/分片体 | §4、§5.4 | 自动化/9.9 已覆盖；生产需按 §4 与日志抽查复核 |
| 第 10 章后续事项 | 实际代码实现已完成；上线前运维前置与生产 `.env` 更新/部署属本清单；v0.7 CDN 扩展仅限预览/下载读取（0 秒不缓存、无私有回源/CDN 鉴权/多 CDN）；迁移工具、分享链接、统计排行等可选优化不在本期 | §0、§1、§2、§3 | 不擅自执行可选优化；上线前仍以用户授权为准 |

### 6.2 第 11 章已确认事项（2026-12-24）

| # | 确认事项 | 确认结论 | 本清单覆盖 | 当前状态/说明 |
| --- | --- | --- | --- | --- |
| 1 | 存储切换粒度 | 系统级全局设置（上传区域只读展示当前目标） | §4.2/§4.3 | 实现/9.9 通过；生产按 §4 核对 |
| 2 | 切换权限 | 仅超级管理员；子管理员只读看到当前上传目标，接口越权 403 | §4.2（4.5） | 生产按 §4.5 核对（可用现有子管理员或授权后临时创建并删除） |
| 3 | 整文件完整性校验 | 分片 MD5（Content-MD5）+ ListParts ETag/Size + HeadObject 大小 + CRC64-ECMA；SHA-256 作为文件哈希记录；不采用服务端回读计算 SHA-256 | §5.2 第 6 项、§5.3 | 9.4 真实 OSS 四文件 CRC64 已验证一致，无需降级；生产按第 8 章复验 |
| 4 | 合并调用方 | 服务端调用 `CompleteMultipartUpload`（浏览器 STS 仅 `UploadPart`） | §5.2 第 6 项 | 实现/9.4/9.5 通过；生产业务验收复验 |
| 5 | 预览取址方式 | 新增 `/api/files/:id/signed-url`，前端使用生效签名域名（`OSS_CDN_DOMAIN ?? OSS_CUSTOM_DOMAIN`）直连；`/content`、`/download` 支持 302；SVG 走服务端代理 | §5.1、§5.2 第 8 项、§8.4.1/8.5.1 | 接口/302 规则与前端测试通过；**2026-12-24 真实图片/PDF/音视频预览与 OSS 下载已复验通过**（角色已补 `oss:GetObject`）；**2026-12-30 应用侧已支持 CDN 域名（`OSS_CDN_DOMAIN`），真实 CDN 签名链路待人工验收**；生产按第 8 章复验 |
| 6 | SVG 等主动内容安全 | OSS 模式下 SVG 由服务端代理流式返回并加 CSP sandbox（支持 Range），不暴露无沙箱直链 | §5.1、§5.2 第 8 项 | 9.5 与 2026-12-24 真实 SVG 代理通过（CSP sandbox、无直链）；生产按第 8 章复验 |
| 7 | 列表按存储类型筛选 | 支持 `storageType=LOCAL/OSS` 筛选，与关键字/类型/游标组合；列表与预览展示存储位置 | §5.2 第 10 项 | 自动化/9.3/9.9 通过；真实 OSS 预览/下载已于 2026-12-24 复验通过；生产按第 8 章复验 |
| 8 | 上传耗时/平均速度 | 任务完成后展示本次上传耗时与平均速度 | §5.2 第 4 项 | 9.5/9.6 实测通过；生产业务验收复验 |
| 9 | OSS 生产对象前缀 | **生产 `arkiv/`**；本地开发 `dev/`（与 `OSS_UPLOAD_PREFIX` 一致，环境隔离） | §1.1、§1.2（1.8） | 生产 `.env` 必须设置 `arkiv/`；本地保持 `dev/`；上线前核对 |
| 10 | 默认 TTL | STS `3600` 秒、签名 URL `3600` 秒、上传会话 7 天不变（可配置） | §1.1、§1.2（1.9） | 生产 `.env` 设置 3600/3600；上传会话保持 7 天；范围校验由服务端保证 |
| 11 | OSS 故障降级 | 不自动降级；明确报错，管理员可切回本地后重试/重新上传 | §4.1、§4.2、§4.4 | 行为已实现/9.9 通过；生产需确认超管可登录并切回 LOCAL（第 8/9 章） |
| 12 | OSS 分片参数超限 | 默认 5MB/10GB 无需调整；若 >10000 片或非末尾分片 <100KB，创建会话拒绝并返回 `OSS_PART_LIMIT_EXCEEDED`（不自动调整分片大小） | §5.2 第 6/12 项 | 默认配置保持不变；代码/测试已覆盖；生产不调整默认分片参数 |
| 13 | 服务端内网 Endpoint 开关 | 新增 `OSS_USE_INTERNAL_ENDPOINT`：默认 false；生产 true，本地 false；浏览器直传始终用 `https://oss.iwujiang.cc`，预览/下载签名用 `OSS_CDN_DOMAIN ?? OSS_CUSTOM_DOMAIN`（当前 `https://cdn.iwujiang.cc`） | §1.2（1.4）、§4.3（4.13）、§3.4（3.18） | 生产 `.env` 必须 `true` + 合法内网 Endpoint；测试连接验证可达；浏览器/签名不使用 Bucket 默认域名；CDN 仅预览/下载读取且 0 秒不缓存 |
| 14 | 数据模型 | 按第 5 章实现：`files.storage_type` 及索引、`upload_sessions.{storage_type,oss_upload_id,oss_object_key,oss_bucket,file_crc64}`、`upload_chunks.etag`、`system_settings`、`storage_deletion_tasks` | §3.1（3.4） | 第 3 个迁移 `20261224030000_add_oss_storage_support`；生产执行 `npm run db:migrate` 并核对 `db:status` 与旧数据 `LOCAL` |
| 15 | 上线前运维前置 | 生命周期 7 天规则已保存；按 OSS-PREPARATION 8.5 轮换曾暴露 AccessKey 并删除明文 CSV；生产 `.env` 设置 `arkiv/`、`OSS_USE_INTERNAL_ENDPOINT=true` | §2.3、§2.5、§1.2 | 角色 `oss:GetObject` 与 CORS 3000 已于 2026-12-24 补充并复验；生命周期、AccessKey 轮换/CSV、预算/证书提醒仍须上线前用户确认/执行（见 §0.2/§7.3） |

## 7. Go/No-Go 判定、执行顺序与签署记录

### 7.1 Go 条件与 No-Go 条件

**Go（须全部满足，或用户书面接受例外并记录在 7.4）：**

1. **用户控制台前置**：§2 中所有必填项已由用户确认/执行并记录证据——Bucket 私有/阻止公共访问/版本控制关闭/自定义域名 HTTPS 有效；CORS 来源与本地端口约定确认（含 3000 源，2026-12-24 已加入并预检）；生命周期规则「7 天清理碎片、不删除正常文件」已保存；曾暴露 AccessKey 已按 8.5 轮换且明文 CSV 已删除；预算/证书提醒已设置；**角色 `arkiv-oss-upload-role` 已补最小 `oss:GetObject` 且真实预览/下载复验通过（2026-12-24）**；`response-content-type` 限制处理已确认；Safari/Firefox 范围已确认；防盗链/公共读确认；CDN 已按 `docs/CDN-ACCELERATION.md` 配置且 `oss.iwujiang.cc` 未绑定 CDN（或已清空 `OSS_CDN_DOMAIN` 显式回退直连），CDN 真实签名链路验收见 7.3 第 12 项。
2. **生产 `.env`**：§1 全部核对通过——`root:arkiv 640`；生产 OSS 变量完整合法（`arkiv/`、`OSS_USE_INTERNAL_ENDPOINT=true`、合法内网 Endpoint、自定义域名、`OSS_CDN_DOMAIN=https://cdn.iwujiang.cc`（启用 CDN 时）、TTL 3600/3600、真实 AK/Role ARN 仅存服务器 `.env`）；启动日志无 OSS 配置错误；无密钥进入仓库/文档/日志。
3. **服务器部署**：§3 核对通过——代码/构建产物就绪；**迁移前备份完成**；`npm run db:migrate` 成功且 `db:status` 3 个迁移已应用、旧数据 `LOCAL`；运行用户/数据目录/`.env`/systemd 权限正确；服务 active；`/api/health` 200 且 `storage.mode/ready` 正确；Nginx/证书正常且**未为 OSS/CDN 增加代理/缓冲**；CDN 已按手册配置（仅预览/下载读取，0 秒不缓存、私有 Bucket 回源关闭、CDN 鉴权关闭）且 `oss.iwujiang.cc` 未绑定 CDN；3000/3306 公网不可达；NTP/UTC 正常；`/setup` 已关闭且超管已创建。
4. **设置与连接测试**：§4 核对通过——超管可访问 `/settings/storage`、快照无密钥且与 `.env` 一致；子管理员 403/无入口、未登录 401；「测试 OSS 连接」成功；切换 OSS 后 `/api/health` 为 `storage.mode=OSS, ready=true` 且重启保持；配置缺失/非法时 503/ready=false 的已知行为已由测试覆盖。
5. **上线后验证（第 8 章，TODO 10.2）**：真实 OSS 上传（0 字节/小文件/多分片/续传）、预览（PDF/图片/音视频/SVG 代理安全头/Range）、下载（中文名/内容一致/Range/302）、删除与清理、切回 LOCAL 回归均通过或例外已明确记录；预览/下载项已于 2026-12-24 在 `dev/` 复验通过，生产上线后仍按第 8 章复验并记录，不得跳过；日志脱敏抽查通过。
6. **记录与签署**：§7.3 待确认事项全部有结论/证据；§7.4 已由用户/责任人签署 Go 结论；无未关闭的阻塞项。

**No-Go（任一即不可上线，除非用户明确重新决策并记录）：**

- 任一必填 OSS `.env` 缺失/非法，或生产模式 OSS 时 `/api/health` 为 503/`ready=false`，或测试连接/切换 OSS 失败。
- 角色 `arkiv-oss-upload-role` 的 `oss:GetObject` 被误删/收回（应保持 2026-12-24 已补充状态）或未完成真实预览/下载复验；仍将生产预览/下载项视为就绪。
- 生命周期规则未在控制台确认保存；曾暴露 AccessKey 未轮换或明文 CSV 未删除；证书/预算提醒未设置；证书已过期或即将到期未安排续期。
- `response-content-type` 偏差未获用户确认；安全/存储策略仍为公共读、CDN 缓存/私有 Bucket 回源/鉴权被误配置、`oss.iwujiang.cc` 被改绑 CDN、防盗链/公共读范围未经确认。
- 未完成迁移前备份/恢复演练或 OSS 对象保护方案；`npm run db:migrate` 未成功/未核对；服务用户权限或 `.env` 权限错误；Nginx 被错误添加 OSS 代理/缓冲；公网暴露 3000/3306；`/setup` 未关闭。
- Safari/Firefox 覆盖被用户列为上线条件但未完成且未记录接受（本地 3000 源已加入并实测，不再阻塞）；真实短 TTL 长上传续期被列为上线条件但未验证且未记录接受。

> **有条件 Go（仅限非安全/非权限/非备份类例外）**：如仅存在已记录的用户接受项（例如暂缓 Safari/Firefox 或短 TTL 手工复现），可在 7.4 写明条件、责任人与完成期限；不得对密钥零泄露、角色最小权限、生产 `.env` 权限、备份恢复、数据库迁移、Bucket 私有/安全等基础项做例外放行。若用户决定先以 **LOCAL** 模式上线、暂缓 OSS，须明确记录，且所有 OSS 项标为「暂缓/不适用（未启用）」，不得标为通过；启用 OSS 前必须重新按本清单核对。

### 7.2 建议执行顺序（须用户授权）

1. **用户确认/执行控制台前置（§2）**：生命周期、AccessKey 轮换/CSV 清理、预算/证书提醒、`response-content-type` 确认、Safari/Firefox 范围、防盗链/公共读确认、CDN 控制台状态与真实签名验收、双证书有效期核对；**2026-12-24 已完成**：RAM 角色 `oss:GetObject` 及真实预览/下载复验、CORS 3000 源补充与预检（上线前复核记录）；如已轮换 AK，更新本地与服务器 `.env`。
2. **准备生产 `.env` 与权限（§1）**：填好生产 OSS 变量（真实值仅写服务器 `.env`），保持 `root:arkiv 640`；不打印/不提交；确认本地 `.env` 保持 `dev/`。
3. **服务器部署与备份（§3）**：获授权后先做迁移前备份（DB + `data/` + `.env`，并确认 OSS 对象保护方案）→ `git` 确认提交 → `npm ci` → `npm run db:generate` → `npm run db:migrate` → `npm run build` → 核对 dist 权限 → 重启/启动 systemd → 健康检查/日志 → 核对 Nginx/CDN 回源/网络/权限。
4. **设置页测试与切换（§4）**：超管登录 `/settings/storage` → 核对快照与缺失变量/问题为空 → 「测试 OSS 连接」成功 → 确认切换 OSS（二次确认）→ `/api/health` 验证 `OSS/ready=true` → 重启服务确认模式持久化 → 核对子管理员/未登录权限矩阵。
5. **上线后真实业务验证（第 8 章，TODO 10.2）**：按 `docs/DEPLOYMENT.md` 13.6 与本清单第 8 章验证上传、续传、完成、预览（含 SVG 代理与 Range）、下载（中文名/Range）、删除/清理、切回 LOCAL 回归、日志脱敏与清理统计；收集证据并处理例外。
6. **签署与放行（§7.4）**：确认 §7.3 全部有结论，无未关闭阻塞；填写 Go/No-Go 结论、条件与日期；通知相关人员与回滚责任人。

> 上述步骤**均未在本清单编写时执行**；每一步实际执行须用户明确授权，服务器操作按 `docs/DEPLOYMENT.md`，控制台操作按 `docs/OSS-PREPARATION.md` 与 `docs/CDN-ACCELERATION.md`，并遵守变更窗口与备份要求。

### 7.3 上线前须用户确认/执行事项汇总表

| # | 事项 | 上线要求 | 当前状态（截至 2026-12-24） | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | RAM 角色 `arkiv-oss-upload-role` 补最小权限 `oss:GetObject` | 角色策略包含 `oss:GetObject`（Resource 保持 `arkiv-files-prod-7k2m/*`）；完成真实预览（图片/PDF/音视频/Range）与 OSS 下载（中文名/Range/续传）复验 | **已完成并实测（2026-12-24）**：`arkiv-oss-upload-policy` 已含 `oss:GetObject`；真实 OSS 预览（PDF Range/翻页缩放、JPG/PNG、视频 seek、音频、SVG 代理、Office/ZIP 信息卡、签名过期重试、对象缺失提示）与下载（302 自定义域名、中文重命名、Range 206、字节一致、不经 ECS、匿名 401）通过；9.5 已完成；上线前复核策略 | - [x] 通过（2026-12-24，上线前复核） | （填写：上线前复核证据） | （填写） | （填写） |
| 2 | `response-content-type` 限制处理 | 用户确认接受当前「上传 MIME + disposition + SVG 代理」策略，或决定另行调整需求/实现并开任务 | **待用户确认**（2026-12-24 真实 OSS 复验确认当前实现预览/下载正常，但偏差仍待确认） | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 3 | 生命周期规则 `arkiv-incomplete-multipart-cleanup` | 控制台确认已保存：整个 Bucket、文件执行策略不启用、碎片 7 天、对象标签/文件大小/排除/前缀重叠关闭；只清未完成碎片不删正常文件 | **待用户确认**（保存状态未核验） | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 4 | 曾暴露 AccessKey 轮换 + 明文 CSV 清理 | 按 OSS-PREPARATION 8.5 禁用/删除旧 AK、生成新 AK、更新本地与服务器 `.env`（`root:arkiv 640`）、重启并验证新可用/旧失效；彻底删除明文 CSV | **待用户确认/执行**（完成状态未确认） | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 5 | 预算与证书到期提醒 | 阿里云费用中心设置预算/余额提醒（含 CDN 流量与 OSS 回源费用）；设置 `oss.iwujiang.cc`（2027-02-20 申请、2027-03-15 前托管，到期 2027-03-22）与 `cdn.iwujiang.cc`（2027-02-25 关注、2027-03-20 前部署，`cert-3jzxf` 到期 2027-03-29）提醒 | **待用户确认/执行**（提醒未确认） | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 6 | CORS 来源与本地端口约定 | 生产 `https://arkiv.iwujiang.cc` + `http://localhost:5173`/`http://127.0.0.1:5173` + `http://localhost:3000`/`http://127.0.0.1:3000`；不使用 `*` | **已完成并实测（2026-12-24）**：3000 源已加入现有规则并保存；3000/5173/生产来源预检 200，未配置的 5174 返回 403；Chrome/Edge 3000 同源直传/暂停续传/预览/下载通过；上线前复核并记录证据 | - [x] 通过（2026-12-24，上线前复核） | （填写：上线前复核证据） | （填写） | （填写） |
| 7 | Safari/Firefox 复验范围 | 用户确认是否将 Safari/Firefox 核心链路验收列为上线条件（如列则完成，否则记录接受范围） | **待用户确认**（Safari/Firefox 未验证；3000 本地预览已加入 CORS 并实测） | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 8 | 真实短 TTL 长上传自动续期 | 用户确认是否需要在 Go 前单独手工复现（自动化与真实 `/credentials` 续期/取消已覆盖），或纳入第 8 章/后续测试并记录接受；如需缩短 TTL 验证，在测试环境/授权窗口执行，不直接改生产 `.env` | **待用户确认**（自动化+真实凭证续期覆盖；连续 >10 分钟长上传自动续期未手工复现） | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 9 | 生产服务器部署/迁移/备份/启动权限 | 获授权后按 §3 核对/执行：代码构建、迁移前备份、`npm run db:migrate`/`db:status`、`root:arkiv 640`/data 权限、systemd 启动、`/api/health`、Nginx 无 OSS/CDN 代理、CDN 已按手册配置并验证、端口封闭、时间同步、`/setup` 关闭 | **待用户授权后执行**（本次未核查服务器） | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 10 | 防盗链、公共读与 CDN 状态 | 确认防盗链保持未启用（或按 OSS-PREPARATION 14.4 配置并获用户确认）；无公共读前缀/公共读 Policy；Bucket 私有/阻止公共访问/版本控制关闭；CDN 已配置仅预览/下载读取（0 秒不缓存、Range 回源、query 透传、私有 Bucket 回源关闭、CDN 鉴权关闭、CORS 透传），`oss.iwujiang.cc` 未绑定 CDN | **CDN 已开通（2026-12-29 外部只读验证通过）；待用户确认控制台最终状态（含缓存规则状态）与签名链路验收** | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 11 | 真实 OSS 业务验收与上线后复验（第 8 章，TODO 10.2） | 完成上传/续传/完成/预览/下载/删除/清理/切回 LOCAL 真实验收；日志脱敏抽查 | **角色/CORS 前置已就绪（2026-12-24）**；生产上线后仍须按第 8 章执行并记录（9.9 剩余短 TTL 长上传手工、生命周期控制台确认、Safari/Firefox、`response-content-type` 确认） | - [ ] 待核对 | （填写） | （填写） | （填写） |
| 12 | CDN 真实签名链路与回退验收（v0.7） | 登录后验证 `/api/files/:id/signed-url`、`/content`、`/download` 的 Host 为 `cdn.iwujiang.cc`（配置 `OSS_CDN_DOMAIN` 时）；预览 200/Range 206/视频拖动/中文文件名/字节一致；删除 query、篡改 Signature、过期签名、删除后访问 403/404；`X-Cache: MISS`、`x-swift-cachetime: 0`；CORS 预检与 Expose Headers 正常；上传 `UploadPart` 仍直达 `oss.iwujiang.cc`；SVG 仍服务端代理无 CDN 直链；清空 `OSS_CDN_DOMAIN` 重启后回退 `oss.iwujiang.cc` | **部分完成/待人工验收**：2026-12-29 外部只读通过；2026-12-30 本地 `.env` + `dev/` 对象真实签名 URL 层验证通过（200/Range 206/中文名/字节一致/篡改与未签名 403/删除后 404/不缓存/CORS，临时对象已清理）；浏览器整链路、生产部署与回退重启演练待执行 | - [ ] 待核对 | （填写：脱敏结果/日期） | （填写） | （填写） |

### 7.4 签署记录

| 角色 | 姓名/责任人 | 结论（Go / No-Go / 有条件 Go） | 条件、例外与完成期限 | 日期 |
| --- | --- | --- | --- | --- |
| 用户/业务负责人 | （填写） | （填写） | （填写：如暂缓 OSS/接受 `response-content-type` 限制/Safari 范围等） | （填写） |
| 运维执行人 | （填写） | （填写） | （填写） | （填写） |
| 开发/验收负责人 | （填写） | （填写） | （填写） | （填写） |

> 签署前确认：§7.3 所有事项已有结论（通过/阻塞/暂缓/不适用）与证据；§2/§3 中标注待用户确认/执行项已由用户确认或明确接受；真实 OSS 预览/下载验证在角色 `oss:GetObject` 补充后已通过 `dev/` 复验（2026-12-24），生产上线后仍须按第 8 章复验；本清单未执行任何实际环境操作，签署即代表用户授权与上线决策。

## 8. 上线后验证清单（TODO 10.2）

> 本章为上线后在生产环境进行的真实业务验证清单。**所有需要登录生产、上传/删除生产测试文件、执行服务器命令/重启、读取生产数据库、查看 OSS 控制台或修改任何配置的步骤，均须用户明确授权并在约定的验证窗口执行**；本文档编写时未执行任何一项。默认 `结果` 列为 `- [ ] 待验证`，只有实际执行并记录证据后才可改为 `- [x] 通过`；阻塞、未通过或不适用须写明原因。

### 8.0 使用说明、证据与测试数据约定

- **前置条件**：上线前核对（第 0–7 章）已完成，第 7.4 已签署 Go/有条件 Go；`arkiv` 服务运行正常；超级管理员可登录。若验证 OSS，角色 `oss:GetObject` 与 CORS（含 3000 源）已于 2026-12-24 补充并实测；仍须满足 §2.3 的生命周期确认与 §2.5 的 AccessKey 轮换/CSV 清理等上线前前置；未满足的前置不得在验证中跳过或伪造通过。
- **环境与数据**：
  - 生产验证仅使用生产前缀 `arkiv/`；**不得**在生产使用 `dev/` 前缀或本地开发 `.env`。
  - 验证文件使用可识别的小文件（如 `上线验证-单分片.pdf`、`上线验证-多分片.zip`、`上线验证-0字节.txt`、`上线验证-中文名.docx`）；验证完成后通过界面删除，并核对无测试对象、未完成分片或待办残留。**不要手工删除 Bucket 对象或数据库记录。**
  - 验证窗口避开业务高峰；多分片建议 12–16MB（默认 5MB 分片约 3–4 片），避免上传超大文件造成不必要带宽/费用。
  - 生产不人为破坏 `.env`、断网、缩短 TTL、修改 cron、删除 Bucket 对象或调整 RAM/生命周期；相关异常分支以自动化测试/9.9/9.5 证据为准，或经用户授权在测试环境/维护窗口演练（须先备份并可恢复）。
- **证据与脱敏**：每条记录验证时间、操作人、环境（`https://arkiv.iwujiang.cc` 或服务器本机）、截图/Network 摘要、日志或命令输出摘要。截图与记录必须遮挡 AccessKey、Secret、SecurityToken、Cookie、数据库密码、完整签名 URL（含 `OSSAccessKeyId`、`Signature`、`security-token` 等参数值）与 `.env` 内容；签名 URL 只检查 Host、路径、状态码与参数名，不复制完整地址。
- **结果填写**：`- [ ] 待验证` → `- [x] 通过`；失败 `- [ ] 未通过：<原因>`；阻塞 `- [ ] 阻塞：<原因>`；不适用 `- [x] 不适用：<原因>`。`预期结果（通过判定）` 即该项通过标准；未执行或证据不全不得勾选通过。

### 8.1 基础状态、登录与健康检查

| # | 验证项 | 验证方法 | 预期结果（通过判定） | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 8.1.1 | 初始化状态与登录 | `curl -fsS https://arkiv.iwujiang.cc/api/setup/status`；无痕访问 `/setup` 与 `/login`；超管登录并在开发者工具查看 Cookie 属性（不复制值）；子管理员登录查看菜单并调用 `GET /api/settings/storage`；无痕未登录调用 `GET /api/files` | 返回 `initialized: true`；`/setup` 不再显示初始化表单（未登录跳转 `/login`、已登录跳转 `/files`）；超管登录成功并进入文件管理；Cookie 带 `HttpOnly` 与 `Secure`；超管可见「系统设置」；子管理员无入口且设置接口 403；未登录业务接口 401 | - [ ] 待验证 | （填写：时间/结果摘要） | （填写） | （填写） |
| 8.1.2 | 服务与 `/api/health`（当前模式） | 服务器执行 `systemctl is-active arkiv mysql nginx`；`curl -fsS http://127.0.0.1:3000/api/health \| python3 -m json.tool`；`curl -fsS https://arkiv.iwujiang.cc/api/health \| python3 -m json.tool`；与设置页当前模式对照 | 三个服务均 `active`；健康检查 HTTP 200、`status=ok`、`checks.database=ok`、`checks.storage=ok`；`storage.mode` 与当前模式一致、`storage.ready=true`；响应不含密钥、Bucket 内部错误详情或签名 URL。注意 `checks.storage` 检查的是本地 `DATA_DIR` 可写（OSS 模式同样检查） | - [ ] 待验证 | （填写：JSON 摘要/时间） | （填写） | （填写） |
| 8.1.3 | 配置缺失/非法时健康检查 503（异常分支） | **生产不人为破坏 `.env`**。核对自动化测试与 [9.9 交接](./archive/oss-v0.6/handoffs/9.9-full-regression.md) 中「DB 为 OSS 且配置缺失时 health 503/ready=false、应用仍启动、可登录切回 LOCAL」证据；如需生产演练，须用户授权、维护窗口、先做 `.env` 600 备份，演练后立即恢复并重启 | 应用仍启动可登录；`/api/health` 返回 503、`status=error`、`storage.mode=OSS`、`storage.ready=false`；设置页列出缺失变量/格式问题；新 OSS 上传初始化返回 503 `STORAGE_NOT_CONFIGURED` 且不静默降级；超管仍可切回 LOCAL；恢复 `.env` 并重启后健康检查恢复 200/ready=true。未做生产演练时按「不适用：生产不破坏配置；以自动化/9.9 证据为准」记录并附证据链接 | - [ ] 待验证 | （填写：证据链接/是否演练） | （填写） | （填写） |

### 8.2 系统设置页：测试连接与切换 OSS/LOCAL

| # | 验证项 | 验证方法 | 预期结果（通过判定） | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 8.2.1 | 设置页快照与接口无密钥 | 超管登录打开 `/settings/storage`；对照服务器 `.env` 的非敏感项逐项核对；开发者工具 Network 查看 `GET /api/settings/storage` 响应头与字段（只看字段名/布尔值，不复制密钥）；刷新页面；子管理员直接访问 `/settings/storage` 并调用接口；无痕未登录访问接口 | 页面显示当前模式、Region、Bucket、服务端 Endpoint（内网标签与内网地址）、自定义域名 `https://oss.iwujiang.cc`、上传前缀 `arkiv/`、AccessKey 仅「已配置/未配置」、Role ARN；配置就绪时缺失变量/问题为空；响应 `Cache-Control: no-store`，无 AccessKey/Secret/临时凭证/签名 URL；子管理员无入口且 403；未登录 401 | - [ ] 待验证 | （填写：截图/字段摘要，已脱敏） | （填写） | （填写） |
| 8.2.2 | 测试 OSS 连接 | 超管在设置页点击「测试 OSS 连接」；记录结果与时间；核对当前模式/更新时间未变；经授权在 OSS 控制台确认 `arkiv/__arkiv_connection_test__/` 下无探针残留（或记录连接测试 `finally` 清理与自动化证据） | 显示「OSS 连接测试成功」；不改变当前模式与更新时间；无探针残留；不触碰用户文件/会话；若失败仅显示脱敏中文原因/错误码/OSS 错误码/RequestId。注意：该测试不验证角色 `oss:GetObject` 与浏览器直传，不能代替 8.3–8.5 真实业务验证 | - [ ] 待验证 | （填写：测试时间/结果摘要） | （填写） | （填写） |
| 8.2.3 | 切换到 OSS 与重启持久化 | 确认 §4.3 前置已满足；超管选择「阿里云 OSS」，确认二次确认文案（「切换只影响之后新建的上传；已有文件与进行中的上传不受影响」）后保存；核对页面/响应模式、更新人与时间；检查 `GET /api/storage/target` 与 `/api/health`；经用户授权执行 `systemctl restart arkiv` 后复查 | 二次确认文案完整；保存成功，模式变为 OSS、更新人/时间正确；`/api/storage/target` 返回 `OSS`；`/api/health` 200 且 `storage.mode=OSS, ready=true`；立即生效无需重启；重启后模式仍为 OSS/ready=true；已有文件仍可访问；响应无密钥。失败分支见 8.2.5 | - [ ] 待验证 | （填写：切换时间/重启时间/摘要） | （填写） | （填写） |
| 8.2.4 | 切换只影响之后新会话（进行中会话与已有文件） | ① 切换 OSS 前，先发起一个本地多分片上传，完成至少 1 片后暂停；切换 OSS 后确认新上传目标标签为 OSS；恢复之前暂停的本地任务，观察 Network 与完成结果。②（建议）在 OSS 模式发起多分片 OSS 上传并暂停，切回 LOCAL 后确认新任务走本地；恢复原 OSS 任务，观察是否仍直传 OSS。③ 查看混合列表与 `storageType=LOCAL/OSS` 筛选 | 进行中的本地任务仍走 `/api/uploads/:id/chunks/:index` 并完成为 LOCAL；进行中的 OSS 任务仍走 `/api/uploads/:id/parts/:index` + PUT `https://oss.iwujiang.cc` 并完成为 OSS；不因模式变化报错或改用错误存储；新会话按当前模式创建；已有文件不被迁移、重新上传或删除；混合列表与存储筛选正确显示两类文件 | - [ ] 待验证 | （填写：两方向/session/storageType 摘要） | （填写） | （填写） |
| 8.2.5 | 切换失败保持原设置（异常分支证据） | **生产不人为制造失败**。核对自动化/9.9 测试中「配置缺失/非法、STS 失败、Bucket 探针失败时切换 OSS 被拒绝且原模式与更新时间不变」证据；如需生产演练，须用户授权、维护窗口、`.env` 备份 600，演练后恢复并重启，记录恢复验证 | 切换 OSS 校验失败返回明确中文错误与错误码（如 `STORAGE_NOT_CONFIGURED`/`OSS_STS_FAILED`/`OSS_UPLOAD_FAILED`）；`storage.mode` 与更新时间保持原值，无部分写入；健康检查与现有业务不受影响；无静默降级；演练后 `.env` 已恢复、健康检查正常。未演练时以自动化/9.9 证据记录 | - [ ] 待验证 | （填写：证据链接/演练记录） | （填写） | （填写） |
| 8.2.6 | 切回 LOCAL（随时可回退、无需 OSS 校验） | 超管选择「本地磁盘」并确认保存；核对页面模式/更新人时间、`GET /api/storage/target`、`/api/health`；新建上传确认走本地 `/api/uploads/:id/chunks/...`；核对已有 OSS 文件仍可按 OSS 类型预览/下载（依赖 OSS 与角色权限）；若此前有进行中的 OSS 任务，确认恢复时仍按 OSS 续传；重启后模式保持 LOCAL（可并入 8.2.3 重启窗口） | 切 LOCAL 立即成功，不依赖 OSS 配置/连通性/STS（以实时切换成功 + 自动化/9.9「配置缺失/故障仍可切回 LOCAL」证据判定）；`/api/health` 200 且 `storage.mode=LOCAL, ready=true`；新上传走本地；已有 OSS 文件不迁移、不删除，仍可访问；进行中的 OSS 会话仍按原类型续传/取消；无需重启；重启后保持 LOCAL | - [ ] 待验证 | （填写：切换前后模式/健康摘要） | （填写） | （填写） |

### 8.3 真实文件上传、续传与完成

| # | 验证项 | 验证方法 | 预期结果（通过判定） | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 8.3.1 | OSS 单分片上传（中文名小文件） | 切换到 OSS；上传约 1–2MB 的 PDF 或文本，文件名含中文（如 `上线验证-单分片.pdf`）；Network 筛选 `oss.iwujiang.cc` 与 `/api/uploads`；查看上传任务、列表存储列与详情 | 分片 `PUT` 直达 `https://oss.iwujiang.cc/arkiv/files/...`，请求带 STS `Authorization`、`x-oss-security-token`、`Content-MD5`；同批 API 请求体不包含分片字节；任务显示「OSS」标签、耗时与平均速度；列表/详情显示原中文名、大小、类型、上传人/时间与 `storageType=OSS`；无 `*.aliyuncs.com` 默认域名直传 | - [ ] 待验证 | （填写：Network 摘要/列表截图，已遮挡 Token/Signature） | （填写） | （填写） |
| 8.3.2 | OSS 多分片上传 | 上传约 12–16MB 视频或压缩包（默认分片约 3–4 片）；观察并发分片 PUT（partNumber）、进度与完成；核对文件大小、原名、MIME/类型、存储类型与上传耗时/平均速度；可只读查询确认无残留分片记录 | 所有分片均直传自定义域名并带 STS 临时凭证/`x-oss-security-token`/`Content-MD5`；分片字节不经过 ECS `/api`；完成成功且无缺片/坏片错误；文件大小/原名/类型/`storageType=OSS` 正确；分片字节不被 ECS 转发；任务显示耗时与平均速度 | - [ ] 待验证 | （填写：分片数/耗时/摘要） | （填写） | （填写） |
| 8.3.3 | OSS 0 字节文件上传 | 上传 0 字节文件（如 `上线验证-0字节.txt`）；观察 Network 与上传结果；查看列表大小、下载结果与（可选）日志/对象大小 | 不发起分片 PUT（0 次 `UploadPart`）；服务端直接写入 0 字节对象并校验成功；任务正常完成、无错误；列表显示 0 B、存储 OSS；下载得到 0 字节文件 | - [ ] 待验证 | （填写：结果/日志摘要） | （填写） | （填写） |
| 8.3.4 | 暂停后继续续传 | OSS 多分片上传至少完成 1 片后点击暂停；等待数秒后点击继续；观察 Network 与页面提示 | 继续后仅补传缺失分片，已完成分片不重复 PUT；页面可提示已跳过已完成分片；最终完成成功、文件完整；不重新从头上传 | - [ ] 待验证 | （填写：分片 PUT 列表摘要） | （填写） | （填写） |
| 8.3.5 | 刷新/关闭重开后重新选择续传 | 多分片上传完成部分分片后暂停；刷新页面（或关闭重开浏览器）后重新选择同一未改动文件；观察续传提示与 PUT 分片 | 命中未过期 ACTIVE 会话；仅上传缺失分片，已完成分片不重复上传；界面展示续传/跳过已完成分片提示；完成后文件与大小正确；未新建重复会话。可选：弱网/断网恢复后同样只补缺失分片 | - [ ] 待验证 | （填写：session/分片摘要） | （填写） | （填写） |
| 8.3.6 | 服务重启后续传（需授权） | 多分片 OSS 上传完成部分分片后暂停；在用户授权的维护窗口执行 `systemctl restart arkiv`；恢复后重新登录（如会话未过期可继续）、重新选择同一文件并继续；核对服务端会话仍为原 `storageType=OSS` | 重启后会话与已传分片持久化在 MySQL/OSS；仅补传缺失分片并成功完成；不丢失已上传分片、不产生重复文件或残留上传任务；重启前后 `storageType=OSS` 与上传目标一致 | - [ ] 待验证 | （填写：重启授权/时间/结果） | （填写） | （填写） |
| 8.3.7 | 本地文件变化不误续传 | 准备文件 A（如约 10MB）开始 OSS 上传并暂停在已完成至少 1 片；制作同名、同字节大小但内容不同的文件（修改少量字节，保持文件名与大小不变）；重新选择该文件观察初始化结果、对象键/会话与 PUT 分片；取消旧未完成会话（本地模式同理：文件指纹变化应新建会话） | 新文件生成新会话与新对象键（不续用旧会话/旧对象键），完整上传所有分片；不把旧分片混入新文件；旧会话不被误续传；取消旧会话后其分片上传任务被中止、无残留 | - [ ] 待验证 | （填写：新旧 session 区别摘要） | （填写） | （填写） |
| 8.3.8 | 同名自动重命名与完成幂等回归 | 连续两次上传同名同内容文件（如 `上线验证-单分片.pdf`），观察列表文件名；缺片/坏片自动补传、并发 `complete` 幂等性与 CRC64 校验以自动化/9.5 真实证据核对（生产不篡改 DB 或重放异常请求） | 第二个文件自动重命名为 `上线验证-单分片(1).pdf`，两文件独立存在且内容正确；缺片/坏片自动补传与重复 complete 幂等以自动化/9.5 证据链接记录，不修改生产分片/数据库 | - [ ] 待验证 | （填写：文件名/证据链接） | （填写） | （填写） |

### 8.4 在线预览（OSS 为主）

| # | 验证项 | 验证方法 | 预期结果（通过判定） | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 8.4.1 | PDF 预览与 Range | 预览 OSS PDF；Network 查看 `/api/files/:id/signed-url?purpose=preview` 与后续 OSS 请求；翻页、页码跳转、缩放、适应宽度；核对预览信息区显示文件名、大小、上传人、上传时间、类型与存储位置 | `/signed-url` 200 且 `Cache-Control: no-store`；返回 URL Host 为 `https://cdn.iwujiang.cc`（配置 `OSS_CDN_DOMAIN` 时；未配置则回退 `https://oss.iwujiang.cc`），参数含 STS 临时凭证（`OSSAccessKeyId` 为 `STS.` 开头、带 `security-token`；只记录参数名，不记录值），不含 `response-content-type`；PDF 分段请求经 CDN 回源 OSS（或未配置 CDN 时直达 OSS）以 Range 返回 206，响应 `X-Cache: MISS`/`x-swift-cachetime: 0`；支持翻页/缩放/页码跳转；不经过 `/content` 文件流；元数据完整正确 | - [ ] 待验证 | （填写：Network 摘要，脱敏） | （填写） | （填写） |
| 8.4.2 | 栅格图片预览 | 预览 jpg/jpeg/png/gif/webp/bmp 图片；放大/缩小/重置/全屏；观察 Network 与页面兜底 | `/signed-url?purpose=preview` 获取地址后由浏览器经生效签名域名（CDN 或未配置时直连 OSS）加载图片，不经过 ECS 文件流；显示与缩放/全屏正常；失败时展示友好兜底与重试（仅 OSS），重试会重新请求签名地址 | - [ ] 待验证 | （填写：结果摘要） | （填写） | （填写） |
| 8.4.3 | 视频预览与拖动进度 | 预览 OSS 视频；播放/暂停；拖到中间与末尾；查看 Network | 视频由浏览器经生效签名域名（CDN 或未配置时直连 OSS）播放；拖动/跳转时产生 Range 请求并返回 206；声音/画面正常；不经过 ECS 文件流；失败时提示并支持重试重新获取签名地址 | - [ ] 待验证 | （填写：Range/结果摘要） | （填写） | （填写） |
| 8.4.4 | 音频预览与拖动 | 预览 OSS 音频；播放、暂停、拖动进度；查看 Network | 由浏览器经生效签名域名（CDN 或未配置时直连 OSS）播放；Range 206 正常；进度拖动生效；失败兜底与重试正常 | - [ ] 待验证 | （填写：结果摘要） | （填写） | （填写） |
| 8.4.5 | SVG 服务端代理与安全头 | 预览 OSS SVG；Network 观察是否仅请求同源 `/api/files/:id/content`、是否直连 OSS；在已登录页面用 fetch/DevTools 请求 `GET /api/files/:id/signed-url?purpose=preview` 并查看 `/content` 响应头与 Range | `/signed-url?purpose=preview` 返回 409 且 `details.reason=svg_preview_requires_proxy`；预览不直连 OSS、不暴露无沙箱直链；`/content` 由服务端从 OSS 流式代理并带 `Content-Security-Policy: sandbox; default-src 'none'; style-src 'unsafe-inline'`、`X-Content-Type-Options: nosniff`、`Cache-Control: private, no-store`、`Accept-Ranges: bytes`，Range 请求返回 206；SVG 可正常渲染 | - [ ] 待验证 | （填写：响应头摘要，脱敏） | （填写） | （填写） |
| 8.4.6 | Office/压缩包信息卡与下载入口 | 预览 .doc/.docx/.xls/.xlsx/.ppt/.pptx/.zip 等；查看信息卡字段与下载按钮 | 展示信息卡（文件名、大小、上传人、上传时间、类型、存储位置 OSS）与下载入口；不尝试内联渲染文件体；下载入口可用并符合 8.5；页面不报错 | - [ ] 待验证 | （填写：截图/摘要） | （填写） | （填写） |
| 8.4.7 | 签名 URL 过期失败与重试恢复 | 生产默认 TTL 3600 秒，不建议为验证修改生产 `.env`；可让预览页保持打开超过 TTL 后再操作，或使用测试环境缩短 `OSS_SIGNED_URL_TTL_SECONDS`/自动化与 9.5 证据；过期后观察兜底文案与「重试」按钮，点击重试并查看 Network 是否重新请求 `/signed-url` | 过期后 OSS 返回 403（如 `Request has expired`）或请求失败时，页面展示友好提示（图片/PDF/媒体加载失败，可能是签名地址已过期或文件不可用）并提供「重试」；点击重试重新请求 `/signed-url` 获取新地址并恢复预览；不出现白屏/未捕获异常；不要求改变生产 TTL | - [ ] 待验证 | （填写：证据链接/TTL 说明） | （填写） | （填写） |
| 8.4.8 | 对象缺失/403 异常提示（证据/授权测试） | **生产不手工删除 Bucket 对象**；核对自动化/9.5 证据（对象缺失友好提示、缺 `oss:GetObject` 时 403 的历史证据；角色 `oss:GetObject` 已于 2026-12-24 补充并复验）；如需生产演练，须用户授权并在测试对象/测试环境执行；失败时抽查应用日志（requestId/fileId/storageType，无签名 URL） | 对象缺失/不可达/签名失败时返回友好中文提示，不泄露内部凭证或敏感错误详情；服务端日志含 requestId/fileId/storageType 且无签名 URL；若后续策略误删 `oss:GetObject`，不得将预览项标记为通过，须先修复权限并复验 | - [ ] 待验证 | （填写：证据链接/日志摘要） | （填写） | （填写） |
| 8.4.9 | CDN 预览链路、缓存与安全验证（v0.7） | 配置 `OSS_CDN_DOMAIN=https://cdn.iwujiang.cc` 并重启后，预览 OSS 图片/PDF/视频，Network 核对资源 Host 为 `cdn.iwujiang.cc` 且携带签名参数（只记录参数名）；查看响应头 `X-Cache: MISS`/`x-swift-cachetime: 0`、`Accept-Ranges`/`Content-Range`；用本地只读命令验证未签名/删除 query/篡改 `Signature` 访问 `cdn.iwujiang.cc` 返回 403，直连 `oss.iwujiang.cc` 同签名正常；核对 CORS 响应头单一 ACAO、Expose Headers 6 项、`Vary: Origin` | 资源请求走 `cdn.iwujiang.cc` 并返回 200/206；不出现缓存命中或正数 cachetime；未签名/篡改/过期/删除后访问 403/404；CORS 预检通过且无重复 ACAO；SVG 仍走 `/content` 且有 `CSP sandbox`/`nosniff`、无 CDN 直链；设置页「预览 / 下载签名域名」显示「CDN 加速」 | - [ ] 待验证 | （填写：脱敏摘要/响应头） | （填写） | （填写） |

### 8.5 文件下载（OSS 为主）

| # | 验证项 | 验证方法 | 预期结果（通过判定） | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 8.5.1 | 302 下载、中文原名与内容一致 | 点击下载 OSS 中文名文件（含重命名后的 `(1)` 文件）；Network 查看 `/api/files/:id/download` 的 302 响应与 `Location`（只看 Host/参数名与 disposition，不复制完整 URL）；浏览器跟随下载；对比下载文件大小与 SHA-256 与原文件；核对保存的文件名 | `/download` 返回 302、响应体 0、`Cache-Control: no-store`；`Location` Host 为 `https://cdn.iwujiang.cc`（配置 `OSS_CDN_DOMAIN` 时；未配置回退 `https://oss.iwujiang.cc`），带 STS 临时凭证参数（`OSSAccessKeyId` 为 `STS.` 开头、带 `security-token`；只记录参数名，不出现永久 AccessKey），带 `response-content-disposition=attachment` 与 RFC 5987 编码的原中文文件名，不含 `response-content-type`；浏览器从 OSS 下载，保存文件名为原中文名；大小与 SHA-256 与原文件完全一致；未登录 401 | - [ ] 待验证 | （填写：状态码/文件名/SHA 摘要，已脱敏） | （填写） | （填写） |
| 8.5.2 | 下载不经过 ECS 文件流 | 下载一个较大 OSS 文件（如 20–50MB），Network 按域名筛选并观察 `/api` 与 `cdn.iwujiang.cc`（未配置 CDN 时为 `oss.iwujiang.cc`）的传输；可同时在服务器授权查看 `journalctl`/资源摘要（无需高负载压测） | `/api` 仅返回 302（响应体 0）；文件字节流量全部来自 `cdn.iwujiang.cc`（未配置 CDN 时来自 `oss.iwujiang.cc`）；ECS/Node 不承载该文件体流；无 `*.aliyuncs.com` 默认域名下载；下载过程服务健康、其他接口可用 | - [ ] 待验证 | （填写：请求摘要/观察结果） | （填写） | （填写） |
| 8.5.3 | Range 与浏览器续传 | 对较大 OSS 文件验证 Range/续传：可在浏览器下载管理器中暂停/继续，或使用测试脚本在内存中跟随 302 并发送 `Range: bytes=...`（只输出状态码/字节数，不打印签名 URL）；如需命令行只读查看 `/download` 状态码与非敏感头（将 `FILE_ID` 替换为实际文件 ID；不打印/不保存 `Location` 完整值）：`curl -sS -o /dev/null -D - https://arkiv.iwujiang.cc/api/files/FILE_ID/download \| grep -E '^(HTTP/\|Cache-Control:\|Content-Length:)'` | `/download` 对 GET/HEAD 返回 302；跟随到 OSS 的 Range 请求返回 206 且 `Content-Range` 正确；下载/续传后总字节与 SHA-256 与原文件一致；不在终端历史/文档中保存完整签名 URL | - [ ] 待验证 | （填写：206/字节摘要，脱敏） | （填写） | （填写） |
| 8.5.4 | 不可内联类型强制附件 | 对 HTML、Office、压缩包等 OSS 文件从预览信息卡或列表点击下载；如有条件检查 `/content` 的 302/下载 disposition | 下载响应为 `attachment`，浏览器不内联渲染/执行 HTML；文件名保留原中文名；内容正确；SVG 下载同样走 attachment 且不暴露无沙箱直链（SVG 预览仍走 `/content` 代理） | - [ ] 待验证 | （填写：文件名/行为摘要） | （填写） | （填写） |
| 8.5.5 | 签名过期后重新点击下载 | 若下载中断/过期，再次点击下载；观察是否重新请求 `/download` 并返回新的 302 签名地址（不对比/记录旧 URL 值）；或核对自动化/9.5 证据与 `download.spec` 每次点击重新请求 | 每次点击下载重新请求 `/download` 生成新签名 URL，不复用已过期链接；重新下载成功，内容/中文名正确；响应始终 `no-store` | - [ ] 待验证 | （填写：结果/证据链接） | （填写） | （填写） |
| 8.5.6 | CDN 下载链路与字节一致性（v0.7） | 配置 CDN 后下载 OSS 中文名文件，核对 `/download` 302 Location Host 为 `cdn.iwujiang.cc`；分别经 CDN 与直连 `oss.iwujiang.cc` 下载同一测试小文件并比较 SHA-256（`/tmp` 临时文件验证后删除，不记录完整签名 URL）；用 `Range: bytes=0-1023` 验证 206 与 `Content-Range`；确认 `Content-Disposition: attachment` 与 RFC 5987 中文文件名；删除文件后立即访问 CDN 签名地址应 403/404 | Location Host 为 `cdn.iwujiang.cc`；字节与直连一致、SHA-256 相同；Range 206、中文名正确；`X-Cache: MISS`/`x-swift-cachetime: 0`；删除后旧签名立即失效；未登录 401 | - [ ] 待验证 | （填写：SHA/状态码摘要，脱敏） | （填写） | （填写） |

### 8.6 删除与 OSS 清理操作

| # | 验证项 | 验证方法 | 预期结果（通过判定） | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 8.6.1 | 删除 OSS 测试文件、立即失效与对象删除 | 在界面删除一个 OSS 测试文件并确认；立即检查列表/搜索结果、直接请求详情/`/content`/`/download`/`/signed-url`；并访问此前经 CDN 的签名 URL（本地 shell 验证后不保留 URL）确认立即 403/404；查看应用日志中的删除记录；经授权在 OSS 控制台核对 `arkiv/files/...` 对象不存在；确认 `storage_deletion_tasks` 无该测试任务残留 | 删除返回成功（204）；列表与搜索立即消失；详情/预览/下载/签名接口立即 404；OSS 对象被删除（日志 `文件删除完成` 成功，或控制台确认对象不存在）；待删除任务被移除（计数 0）；其他文件/本地文件不受影响 | - [ ] 待验证 | （填写：时间/404 摘要/日志摘要） | （填写） | （填写） |
| 8.6.2 | 删除失败待办重试机制（异常分支证据） | **生产不模拟 OSS 故障**；核对自动化/9.5 证据：模拟 OSS 故障时删除接口仍 204、数据库记录立即删除、写入 `storage_deletion_tasks`，清理任务按退避重试并在恢复后删除对象/任务；生产只读核对待删除任务数量与日志 `failedDeletionTasks`/`completedDeletionTasks`；如需生产演练须用户授权测试环境/维护窗口 | 删除不因 OSS 临时不可用阻塞或回滚数据库删除；待办持久化、attempts 递增、`next_retry_at` 退避；恢复后 `DeleteObject` 成功并移除任务；只删精确对应对象键，不误删其他对象；失败日志已脱敏；证据记录完整 | - [ ] 待验证 | （填写：SQL 计数/证据链接） | （填写） | （填写） |
| 8.6.3 | 取消 OSS 上传的 AbortMultipartUpload | 发起多分片 OSS 上传并至少完成 1 片，暂停后点击取消；观察界面与 Network（DELETE 会话）；查看应用日志与只读 DB 会话/分片记录；经授权在 OSS 控制台查看该前缀下无对应未完成分片任务（或记录清理日志/自动化证据） | 取消接口立即返回 204（不等待慢 OSS）；会话变为 CANCELED、分片记录清理；`AbortMultipartUpload` 成功（NoSuchUpload 视为成功）后清空 `oss_upload_id`/`oss_object_key`；无残留分片任务；若首次中止失败则保留信息供后续重试且日志脱敏 | - [ ] 待验证 | （填写：取消结果/日志摘要） | （填写） | （填写） |
| 8.6.4 | 过期/外部中止会话重试（异常分支证据） | 生产通过清理任务统计与只读 DB 观察：`status in (CANCELED, EXPIRED, FAILED)` 且 `oss_upload_id` 非空的 OSS 会话应逐步减少；`cleanupOssUploadSessions` 日志与 `failedOssAborts`/`abortedOssSessions` 统计正常；外部 Abort/过期 NoSuchUpload 重建场景以自动化/9.5 证据为准，生产不缩短 TTL/不手动 Abort | 过期 OSS 会话被标记 EXPIRED 并重试 Abort；失败保留待清理信息并计数，不无限阻塞/不误删活动会话；NoSuchUpload 视为成功并清空信息；相关分片记录清理；无需人工删 Bucket 对象 | - [ ] 待验证 | （填写：SQL 趋势/日志摘要） | （填写） | （填写） |
| 8.6.5 | 孤儿未完成分片清理（证据与统计） | 正常生产由清理任务每小时扫描 `arkiv/` 前缀；查看日志 `孤儿 OSS 分片上传任务扫描完成` 与 `scannedOrphanOssUploads`/`orphanOssUploads`/`failedOrphanOssAborts` 统计；经授权在 OSS 控制台核对 `arkiv/` 下无长期未完成分片任务（空或仅活动会话）；孤儿清理仅以自动化/9.5（偏移模拟 8 天）证据验证，不在生产改时钟 | 仅中止超过 `UPLOAD_SESSION_TTL_DAYS=7`、非活动、位于配置前缀 `arkiv/` 的孤儿分片任务（单次上限 50，超出 deferred）；跳过 ACTIVE/MERGING、近期、前缀外与非法记录；NoSuchUpload 视为成功；单个失败隔离并计数；不调用 `ListObjects`/`ListBuckets`；不删除正常对象 | - [ ] 待验证 | （填写：日志统计/控制台核对日期） | （填写） | （填写） |

### 8.7 清理任务统计（过期 / 待删除 / 孤儿分片 / MERGING 恢复）

> 清理任务默认按 `CLEANUP_CRON="0 * * * *"`（UTC 每小时）执行；生产不擅自修改 cron 或服务器时钟。可在下一次整点后查看 `journalctl -u arkiv` 的「上传清理任务结束」统计，或引用测试环境缩短 cron 的证据。所有 SQL 均为只读，须用户授权后执行；密码交互输入，不写入命令行/文档；证据只记录计数与状态摘要，不粘贴对象键/错误详情。

| # | 验证项 | 验证方法 | 预期结果（通过判定） | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 8.7.1 | 清理任务定时与总览 | 确认 `.env` 的 `CLEANUP_CRON`（默认 `0 * * * *`）；等待下一次执行后查看 `journalctl -u arkiv --since "2 hours ago" --no-pager` 中「上传清理定时任务已启动」「上传清理任务结束」日志；核对 `steps` 内各步骤、`failedSteps`、`skippedSteps` | 定时任务按 UTC 计划执行（单飞，重入跳过）；日志含步骤名（`cleanupOssUploadSessions`、`cleanupStorageDeletionTasks`、`cleanupOrphanOssUploads`、`recoverStaleMerging` 及本地步骤）与计数；OSS 配置就绪时 `skippedSteps=0`、`failedSteps=0`；若当前为 LOCAL 且 OSS 配置缺失，OSS 步骤跳过（`reason=oss_not_configured`）属预期且不记为失败；无异常错误日志 | - [ ] 待验证 | （填写：执行时间/统计摘要） | （填写） | （填写） |
| 8.7.2 | 过期会话统计 | 查看日志统计字段 `expiredSessions`、`expiredOssSessions`、`abortedOssSessions`、`failedOssAborts`、`skippedOssAborts`、`deletedEndedSessions`；只读查询 `SELECT storage_type, status, COUNT(*) FROM upload_sessions GROUP BY storage_type, status;` | 到期 ACTIVE 会话转为 EXPIRED；OSS 过期会话 Abort 成功计数增加、失败保留重试；已结束会话按保留期清理；测试期间无长期 ACTIVE 残留；无 `failedOssAborts` 持续增长 | - [ ] 待验证 | （填写：SQL 摘要/日志统计） | （填写） | （填写） |
| 8.7.3 | 待删除任务统计 | 查看日志统计 `scannedDeletionTasks`、`completedDeletionTasks`、`failedDeletionTasks`、`skippedDeletionTasks`、`deferredDeletionTasks`；只读查询 `SELECT COUNT(*) AS pending FROM storage_deletion_tasks;`；删除测试文件后观察下一次清理统计 | 删除测试文件后待删除任务数最终为 0；`failedDeletionTasks=0`；若删除当场成功则待办已移除、`completedDeletionTasks` 为 0 属正常，若有待办进入清理则恢复后 `completedDeletionTasks` 增加对应计数；若存在失败，任务保留 `attempts`/`next_retry_at` 并按退避重试，不手工删除待办；日志「待删除 OSS 文件任务清理步骤完成」`outcome=success` | - [ ] 待验证 | （填写：SQL 计数/日志摘要） | （填写） | （填写） |
| 8.7.4 | 孤儿分片统计 | 查看日志「孤儿 OSS 分片上传任务扫描完成」字段 `scanned`、`skippedActive`、`skippedRecent`、`skippedOutsidePrefix`、`eligible`、`aborted`、`noSuchUpload`、`failed`、`deferred`、`truncated`；以及汇总中的 `scannedOrphanOssUploads`、`orphanOssUploads`、`failedOrphanOssAborts`；经授权在 OSS 控制台核对 `arkiv/` 无长期残留分片任务 | 扫描仅覆盖 `arkiv/` 前缀；活动/近期/前缀外记录被跳过；超过 7 天孤儿被中止且失败隔离；无长期未完成分片任务（`arkiv/` 列表 0 或仅活动会话）；`truncated`/`deferred` 不造成漏清理（后续轮次继续） | - [ ] 待验证 | （填写：统计/控制台日期） | （填写） | （填写） |
| 8.7.5 | MERGING 恢复统计 | 查看日志统计 `recoveredMerging` 与步骤 `recoverStaleMerging` 结果；只读查询 `SELECT COUNT(*) AS stale_merging FROM upload_sessions WHERE status='MERGING' AND updated_at < UTC_TIMESTAMP() - INTERVAL 30 MINUTE;`（阈值按 `MERGE_STALE_MINUTES` 调整）；服务启动日志可核对后台恢复记录 | 正常稳定状态下无长期 `MERGING` 残留；超过 `MERGE_STALE_MINUTES`（默认 30 分钟）的卡住会话由清理任务或启动后台恢复处理，不产生重复文件/半成品可见文件/永久孤儿对象；`recoveredMerging` 与恢复日志可追溯；故障时错误脱敏且不影响其他步骤 | - [ ] 待验证 | （填写：SQL/日志摘要） | （填写） | （填写） |

**只读清理统计 SQL（用户授权后在服务器执行；密码交互输入，不写命令行/文档）：**

```sql
SELECT storage_type, status, COUNT(*) AS cnt FROM upload_sessions GROUP BY storage_type, status;
SELECT COUNT(*) AS pending_deletion_tasks FROM storage_deletion_tasks;
SELECT COUNT(*) AS pending_oss_aborts FROM upload_sessions WHERE storage_type='OSS' AND status IN ('CANCELED','EXPIRED','FAILED') AND oss_upload_id IS NOT NULL;
SELECT COUNT(*) AS stale_merging FROM upload_sessions WHERE status='MERGING' AND updated_at < UTC_TIMESTAMP() - INTERVAL 30 MINUTE;
```

> 日志查看示例（只摘录统计/字段名，不粘贴含密钥或完整签名的内容）：`journalctl -u arkiv --since "2 hours ago" --no-pager | grep -E '上传清理任务结束|清理步骤(完成|失败|跳过)|孤儿 OSS 分片上传任务扫描完成' | tail -n 20`。清理日志的 `stats` 只含计数；对象级日志含随机 `objectKey`/`uploadId` 可用于排查，但证据记录请避免复制内部路径与原始错误。

### 8.8 日志脱敏与可观测性抽查

| # | 验证项 | 验证方法 | 预期结果（通过判定） | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 8.8.1 | 应用日志敏感字段扫描 | 在服务器执行只读计数命令（见下，只输出计数，不打印匹配行），时间范围覆盖登录、上传、预览、下载、删除与清理；若命中非 0，停止分享并核查脱敏/轮换凭证；真实 AccessKey/Secret 使用既有扫描脚本/脱敏测试在内存比对，不输出密钥 | `SecurityToken`、`OSSAccessKeyId`、`Signature=`、`x-oss-security-token`、`arkiv_session=`、`Cookie:` 等命中计数为 0；日志不含真实 AccessKey/Secret、密码、完整签名 URL、Authorization 请求头或分片请求体；无敏感信息粘贴到证据 | - [ ] 待验证 | （填写：时间范围/命中计数=0） | （填写） | （填写） |
| 8.8.2 | 关键排查日志字段与脱敏错误 | 抽查上传/完成/取消/删除/清理日志，确认包含 `storageType`、`sessionId`/`fileId`/`taskId`、`objectKey`、`outcome`、`durationMs`、错误码/OSS 错误码/RequestId 等字段（只摘录字段名与结果，不复制整行敏感上下文）；检查失败错误原因已截断/脱敏 | 关键日志字段齐全、可定位问题；错误原因截断脱敏、无密钥/Token/签名参数/完整请求头；清理与删除失败有计数、错误码/RequestId 与重试信息；无未处理 Promise rejection/崩溃日志 | - [ ] 待验证 | （填写：抽查时间/字段摘要） | （填写） | （填写） |
| 8.8.3 | 签名参数与错误信息边界抽查 | 对 `/signed-url`、`/download` Location 与 `/content` 做参数名检查（只检查参数名，不记录值）：确认无 `response-content-type`；抽查 401/403/404/OSS 失败返回体为统一中文错误体且不含密钥/临时凭证；日志中无签名 URL 查询参数 | 签名 URL 不含 `response-content-type`；错误响应仅含统一 `{ code, message, details? }` 且脱敏；未登录/越权返回 401/403/404 符合预期；日志与 Nginx 访问日志（可选检查 `grep -Eic 'OSSAccessKeyId\|Signature=\|security-token' /var/log/nginx/access.log*` 为 0）无签名参数泄露 | - [ ] 待验证 | （填写：计数/响应摘要） | （填写） | （填写） |

**应用日志敏感信息计数命令（只输出计数，不输出原始行）：**

```bash
# 将开始时间替换为实际验证时间范围起点
journalctl -u arkiv --since "2026-12-24 00:00:00" --no-pager \
  | grep -Eic 'SecurityToken|OSSAccessKeyId|Signature=|x-oss-security-token|arkiv_session=|Cookie:' || true
```

> 预期输出 `0`。不要用不带 `-c` 的 `grep` 打印匹配行；若命中非 0，按安全事件处理（保留最小现场、核查日志脱敏与凭证轮换），不要粘贴命中内容。

### 8.9 切回 LOCAL 回归与验证数据清理

| # | 验证项 | 验证方法 | 预期结果（通过判定） | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 8.9.1 | LOCAL 上传回归 | 切换 LOCAL 后上传 0 字节、小文件与多分片文件（含中文名）；观察 Network 与任务界面 | 分片上传走 `/api/uploads/:sessionId/chunks/:index`（经 ECS），无 `oss.iwujiang.cc` PUT；任务显示本地标签、耗时与平均速度；完成成功、中文名/大小/`storageType=LOCAL` 正确；0 字节与多分片行为正常 | - [ ] 待验证 | （填写：结果摘要） | （填写） | （填写） |
| 8.9.2 | LOCAL 预览、下载与删除回归 | 对本地测试文件验证 PDF Range/翻页、图片、音视频拖动、SVG `/content` 安全头、中文名下载 SHA-256/大小一致、Range 下载、删除后列表/搜索消失且详情 404；核对磁盘文件已清理（可经授权只读查看） | 本地预览/下载/删除与原有行为一致；Range 206；中文名正确、内容一致；SVG 代理带 CSP sandbox/nosniff；删除清盘且接口立即 404；无回归缺陷 | - [ ] 待验证 | （填写：结果摘要/SHA） | （填写） | （填写） |
| 8.9.3 | 混合文件库与切回 LOCAL 后既有 OSS 文件 | 在最终清理验证数据前保留或重新上传至少一个 OSS 文件用于混合展示；查看同时含 LOCAL/OSS 文件的列表，按上传时间倒序、游标分页、文件名搜索、类型与 `storageType` 筛选组合；切回 LOCAL 后打开此前上传的 OSS 文件的预览/下载 | 混合列表与各筛选组合正确，列表/预览显示存储位置；切回 LOCAL 后既有 OSS 文件仍按 OSS 类型可预览/下载/删除（依赖 OSS 与角色权限），不被迁移/删除/改类型；新上传走 LOCAL | - [ ] 待验证 | （填写：筛选/文件访问摘要） | （填写） | （填写） |
| 8.9.4 | 验证数据清理与最终状态 | 通过界面删除所有 OSS/LOCAL 验证文件；核对列表/搜索无测试文件；经授权在 OSS 控制台确认 `arkiv/` 无验证对象与未完成分片；只读 SQL 确认 `storage_deletion_tasks=0`、无遗留测试 ACTIVE/MERGING 会话；确认最终存储模式与上线决定一致；确认 `/api/health` 与设置页一致 | 所有验证文件已删除且对象/待办清理完毕，无测试残留；未手工删除 Bucket 对象或数据库记录；最终模式正确、健康检查正常；证据已脱敏归档；验证结论记录到 §11.3 | - [ ] 待验证 | （填写：清理核对/SQL 摘要） | （填写） | （填写） |

### 8.10 验证收尾与通过判定

- [ ] §8.1–§8.9 所有适用项均已执行并记录结果；阻塞/未通过项已列明原因、责任人与完成期限（生命周期确认、`response-content-type` 确认、Safari/Firefox、真实短 TTL 长上传自动续期手工复现等未解除项不得标记通过；角色 `oss:GetObject` 与 3000 CORS 已于 2026-12-24 解决并实测；**CDN 真实签名链路、缓存规则最终状态与回退演练为 v0.7 新增未关闭项，不得标记通过**）。
- [ ] 所有验证测试文件与 OSS 分片/待办已清理，`arkiv/` 下无验证残留；无手工删除 Bucket 对象/数据库记录；证据中无密钥、SecurityToken、Cookie、`.env` 内容或完整签名 URL。
- [ ] 最终存储模式符合上线决定（OSS 或 LOCAL），`/api/health` 与设置页一致；在下一个清理周期确认 `failedSteps=0`（如验证窗口覆盖清理任务）。
- [ ] 在 §11.3 填写验证结论、例外与签署记录；如存在阻塞，按第 9 章评估回滚或临时切回 LOCAL，并按用户决策记录。

---

## 9. 回滚方式与注意事项

> 本章覆盖业务级切换回本地、应用版本回滚、`.env` 恢复、数据库迁移前向性与 `arkiv/` 对象/待清理项处理。**任何回滚、服务器命令、重启、数据库恢复或 OSS 控制台操作均须用户明确授权，在约定维护窗口执行，并先确认备份可用**；本文档未执行任何回滚操作。详细部署命令与恢复流程以 [docs/DEPLOYMENT.md](./DEPLOYMENT.md) 第 7、9、13 章为准，本章与其保持一致。

**场景与推荐路径速查：**

| 场景 | 推荐动作 | 关键注意 |
| --- | --- | --- |
| 仅需暂停使用 OSS、OSS 临时故障/配置异常，暂不回滚代码与数据库 | §9.1 设置页切回 LOCAL | 随时可回退、无需 OSS 连通性；保留 OSS `.env` 与角色权限以便既有 OSS 文件仍可访问；进行中会话按原类型继续；不自动迁移/删除对象 |
| 新版本缺陷，目标版本仍支持 OSS | §9.2.1–§9.2.3 版本回滚并重新构建 | 先备份并记录 Git 版本；不盲目执行 `db:migrate`（仅向前）；切换代码后重新 `npm ci`、`db:generate`、`build` 并重启；保留 `arkiv/` 对象、待办与 OSS 配置 |
| 需回滚到不支持 OSS 的旧版本（如 MVP） | §9.2.4：先切 LOCAL → 取消/清理 OSS 会话并确认无 ACTIVE/MERGING 及待 Abort 会话（`CANCELED`/`EXPIRED`/`FAILED` 且 `oss_upload_id` 非空）→ 备份/冻结 → 再切旧版本 | 旧版本不执行 OSS 清理且无法访问 OSS 文件；其通用清理/MERGING 恢复不按 `storage_type` 过滤，残留 OSS 会话可能被改动/删除并丢失待 abort 信息，必须先清理干净；保留 `arkiv/` 对象与 `storage_deletion_tasks` 待办；重新升级后清理继续 |
| 迁移损坏/需旧 schema | §9.3 与 `docs/DEPLOYMENT.md` 7.4 恢复升级前备份 | 数据库、`data/`、`.env` 必须同一时间点；OSS 对象按 OSS 保护方案核对；恢复后检查 `db:status`、待办与对象一致性 |
| CDN 链路异常/需回退预览下载直连 | §9.6：删除或清空 `/opt/arkiv/.env` 的 `OSS_CDN_DOMAIN` → 保持 `root:arkiv 640` → 重启 → 验证签名 Host 回退 `https://oss.iwujiang.cc` | 无需改代码/数据；不要改 `oss.iwujiang.cc` 的 CNAME/证书/CORS；如控制台侧停用 CDN 域名，确认不影响直传与直连；真实 CDN 签名验收后再恢复配置 |

### 9.1 业务回滚：设置页切回 LOCAL（优先、随时可回退）

- **适用场景**：上线后希望暂停使用 OSS、OSS 临时故障或配置异常、需要先保证新上传可用，但暂不回滚代码/数据库。
- **语义**：`PUT /api/settings/storage` 切换到 `LOCAL` 始终允许，**不做任何 OSS/STS 配置校验或连通性调用**；立即写入 MySQL 并生效，无需重启；只影响之后新建上传会话。
- **对已有内容的影响**：
  - 已有文件保持原 `storageType`：OSS 文件不迁移、不重新上传、不删除，仍可按 OSS 类型列表/预览/下载/删除（**依赖 OSS 服务与角色权限仍可用**）；本地文件不受影响。
  - 进行中的本地/OSS 上传会话保持原 `storageType` 继续续传/完成/取消；不因切换改用另一存储；切换不阻塞保存。
  - **不要删除 OSS `.env` 配置或收回角色 `oss:GetObject`**：切回 LOCAL 后既有 OSS 文件仍需 OSS 配置与角色权限才能生成签名 URL/预览/下载；移除配置会导致这些文件暂不可访问（恢复配置后可恢复）。
- **操作步骤（用户授权后由超管在界面执行）**：
  1. 确认当前故障现象与备份（如刚升级/改配置，先确保升级前备份存在；如需改 `.env` 回滚见 9.2）。
  2. 超管登录 `https://arkiv.iwujiang.cc/settings/storage` → 选择「本地磁盘」→ 确认保存。
  3. 核对页面当前模式为「本地磁盘」、最后更新人与时间；`GET /api/storage/target` 返回 `LOCAL`；`/api/health` 返回 200 且 `storage: { mode: "LOCAL", ready: true }`。
  4. 新建上传确认走 `/api/uploads/:id/chunks/...`（本地）；已有 OSS 文件抽查预览/下载/删除仍可用（依赖 OSS）；如存在待删除/待 Abort 项，等待下一次清理任务统计正常。
  5. 记录切换原因、时间、操作人、切换前后模式与健康检查摘要；如 OSS 故障导致切换，保留故障现场日志与 RequestId，待 OSS 恢复后再决定是否切回 OSS。

### 9.2 应用版本回滚与 `.env` 恢复

#### 9.2.1 回滚前原则与备份

1. **先备份再变更**：升级/变更前必须保留同一时间点的 MySQL dump、`/opt/arkiv/data`、`/opt/arkiv/.env` 备份（`.env` 备份权限 600），以及 OSS 对象保护方案（见 `docs/DEPLOYMENT.md` 7.1）；回滚前再次确认备份可读、路径与时间戳、`.env` 备份归属。
2. **记录版本**：记录当前与目标代码提交/标签（`git -C /opt/arkiv log -1 --oneline`、`git -C /opt/arkiv status --short --branch`）、当前 `storage.mode`、`/api/health` 摘要与 `npm run db:status`。
3. **授权与窗口**：回滚涉及停/启服务与可能的数据库恢复，须用户明确授权并安排维护窗口；保留操作授权记录与回滚原因。
4. **不要做的事**：不要手工删 Bucket 对象、DB `files`/`upload_sessions`/`upload_chunks`/`storage_deletion_tasks` 记录或 `_prisma_migrations`；不要只回滚代码而忽略不兼容迁移；不要覆盖 `.env` 后不检查权限；不要用 `644`/root `600` 替代 `root:arkiv 640`。

#### 9.2.2 `.env` 恢复与更新注意

- **备份来源**：升级前手动备份 `install -m 600 /opt/arkiv/.env "/root/arkiv-env.backup.<UTC时间戳>"`，或备份脚本产出的 `/var/backups/arkiv/<STAMP>/env.backup`（`chmod 600`，root 600）。两者均为最高敏感级，不要打印内容、不要复制到聊天/文档/仓库、不要放进公开同步盘。
- **恢复步骤（用户授权后 root 执行）**：

```bash
# 1. 先保留当前 .env 的 600 备份，避免恢复过程丢失现场
install -m 600 /opt/arkiv/.env "/root/arkiv-env.before-rollback.$(date -u +%Y%m%dT%H%M%SZ)"
# 2. 恢复目标备份（示例路径，替换为实际备份文件）
cp -a /root/arkiv-env.backup.20261224T000000Z /opt/arkiv/.env  # 替换为实际备份文件名
# 或 cp -a /var/backups/arkiv/20261224T033000Z/env.backup /opt/arkiv/.env  # 替换为实际备份时间戳
# 3. 保持属主与权限（root 可写、arkiv 组只读、其他用户不可读）
chown root:arkiv /opt/arkiv/.env && chmod 640 /opt/arkiv/.env
# 4. 确认服务用户可读（不输出文件内容）
runuser -u arkiv -- test -r /opt/arkiv/.env && echo "arkiv can read .env"
```

- 恢复后 `systemctl restart arkiv`，检查 `/api/health`、设置页快照与测试 OSS 连接（如保留 OSS 配置）；如恢复的是旧 `.env`（旧 AccessKey/旧配置），须确认与当前代码/角色权限一致并做真实上传/预览/下载验证；仅改 `.env` 不需重新构建，但**版本回滚切换代码后必须重新构建**。
- 若只需回滚 `.env` 中错误项（如错误 OSS 配置），用备份恢复并保持 `root:arkiv 640`；若当前模式为 OSS 且配置非法，应用仍启动但健康检查 503，可登录切回 LOCAL（见 9.1）。仅回退 CDN 时无需恢复整份 `.env`，删除/清空 `OSS_CDN_DOMAIN` 并重启即可（见 9.6）。

#### 9.2.3 代码版本回滚（目标版本仍支持 OSS 时）

- **适用条件**：目标提交/标签仍包含本地/OSS 双存储实现与对应迁移（能识别 `storage_type`、`system_settings`、`storage_deletion_tasks` 等），且数据库 schema 与目标代码兼容。
- **步骤（用户授权后 root 在 `/opt/arkiv` 执行；停机窗口）**：

```bash
# 1. 确认当前状态与备份（备份见 9.2.1；此处只读检查）
git -C /opt/arkiv status --short --branch
git -C /opt/arkiv log -1 --oneline
# 2. 停机并切到已知良好提交/标签（示例：<GOOD_COMMIT_OR_TAG>）
systemctl stop arkiv
git -C /opt/arkiv fetch --prune origin
git -C /opt/arkiv checkout GOOD_COMMIT_OR_TAG  # 替换为已知良好的提交哈希或标签
# 3. 重新安装依赖、生成 Prisma Client、构建（不要自动回滚数据库）
cd /opt/arkiv
npm ci
npm run db:generate
npm run build
chmod -R a+rX /opt/arkiv/server/dist /opt/arkiv/web/dist
# 4. 若此前改过 .env 且需要回滚，先按 9.2.2 恢复并保持 root:arkiv 640
# 5. 启动并验收
systemctl start arkiv
systemctl status arkiv --no-pager
journalctl -u arkiv -n 50 --no-pager
curl -fsS http://127.0.0.1:3000/api/health | python3 -m json.tool
```

- **迁移注意**：`npm run db:migrate` 只应用待迁移且仅向前，不自动回滚；版本回滚时**不要盲目执行迁移**。若目标版本与当前 schema 兼容，直接启动并按 9.5 验证；若目标版本需要旧 schema 或数据库已不兼容，按 9.3 使用升级前备份恢复数据库与 `data/`，再启动对应代码。
- **OSS 兼容性**：目标版本仍支持 OSS 时，保留 `arkiv/` 对象、OSS `.env` 配置、RAM 角色权限与数据库待办；重启后清理任务继续处理待删除/待 Abort 项；验证 OSS 上传/预览/下载/删除，确认 `storage.mode` 与 `.env` 一致。
- 回滚完成后保留新版本提交号/构建记录以便必要时恢复；记录回滚版本、时间、原因与验证结果。

#### 9.2.4 回滚到不支持 OSS 的旧版本（如 MVP 旧版本）

> 旧版本不识别 `files.storage_type`、`system_settings`、`storage_deletion_tasks`、OSS 上传会话字段，也不执行 OSS 专用清理（待删除任务重试、待 Abort 重试、孤儿分片扫描、OSS MERGING 分支等）。**特别注意**：旧版本的通用过期清理与 MERGING 恢复**不按 `storage_type` 过滤**，如果仍存在 OSS 上传会话，超过 `UPLOAD_SESSION_TTL_DAYS`/`MERGE_STALE_MINUTES` 阈值后旧版本可能改动/删除 OSS 会话记录（如标记状态、删除分片/会话记录、改写时间），导致 `oss_upload_id`/`oss_object_key` 等待 abort 信息丢失、OSS 未完成分片无法再被应用中止（仅剩生命周期兜底）或干扰 MERGING。回滚前必须评估业务影响、由用户明确确认，并先处理干净 OSS 会话。

1. **先在新版本中切回 LOCAL**（§9.1），确保之后不再创建新的 OSS 上传会话。
2. **取消/清理并确认无 OSS 会话残留**：在当前版本完成或取消所有 OSS `ACTIVE`/`MERGING` 上传会话；对 `CANCELED`/`EXPIRED`/`FAILED` 且 `oss_upload_id IS NOT NULL` 的待 Abort 会话等待后台或清理任务完成 `AbortMultipartUpload` 并清空 `oss_upload_id`/`oss_object_key`；在用户授权下只读查询确认：无 `storage_type=OSS` 且 `status IN ('ACTIVE','MERGING')` 的会话，且无待 Abort 会话（`storage_type=OSS AND status IN ('CANCELED','EXPIRED','FAILED') AND oss_upload_id IS NOT NULL`，与 8.6.4/8.7 SQL 一致）。**注意**：`COMPLETED` 会话保留 `oss_upload_id`/`oss_object_key`、0 字节会话保留 `oss_object_key` 属正常完成状态，不作为待清理条件，不应据此阻塞回滚。如仍有 ACTIVE/MERGING 或待 Abort 残留，继续用当前版本完成/取消/等待清理后再复核，**不得在存在未清理 OSS 会话时回滚到旧版本**。`storage_deletion_tasks` 待删除任务由当前版本尽量处理或明确记录剩余项，旧版本不会处理它们。
3. **完整备份并冻结**：备份 MySQL、`/opt/arkiv/data`、`.env`（备份文件 `env.backup` 权限 600）以及 OSS `arkiv/` 对象/快照；记录当前提交号、`storage.mode`、待删除/待 Abort 任务计数、确认后的 OSS 会话计数与 `arkiv/` 对象范围；准备恢复窗口。
4. **停止 OSS 清理/OSS 相关写入**：旧版本不具备 OSS 感知，不会执行待删除任务重试、待 Abort 重试或孤儿分片扫描，`arkiv/` 对象与 `storage_deletion_tasks` 待办将保持原样；但通用过期清理与 MERGING 恢复仍会运行且不区分 `storage_type`，因此上一步清理确认是硬前置。回滚窗口内暂停 OSS 相关上传/删除操作；如需在回滚窗口内停止清理，经用户授权安排停机/维护窗口。**不得手工删除 Bucket 对象、待办记录或 OSS 文件记录**。回滚期间限制管理员操作旧版本界面中的 OSS 文件（旧版本会将其当作本地文件尝试访问/删除，可能导致 404 或删除数据库记录后遗留 OSS 对象）。
5. **切换代码/构建并验证**：按 9.2.3 切到旧版本提交并重新 `npm ci`、`npm run db:generate`、`npm run build`、重启；仅在确认旧版本 schema 兼容时才保留当前数据库，否则按 9.3 恢复升级前备份（恢复旧备份会让备份点之后的 OSS 文件记录/对象关系需人工核对，不建议在未授权/未评估时执行）。
6. **回滚后的状态**：旧版本无法预览/下载/删除 OSS 文件，也无法执行 OSS 清理；`arkiv/` 对象保留用于历史文件，`storage_deletion_tasks` 待办保留；确认已切 LOCAL、本地文件功能正常；如需继续使用 OSS 文件或恢复 OSS 清理，重新升级回支持 OSS 的版本并验证（待办与对象仍在时可继续处理）。
7. 在 9.5 验证清单与 §11.3 签署记录中记录回滚原因、旧版本限制、已确认无残留 OSS 会话、保留对象/待办范围、责任人与恢复 OSS 的计划；恢复前不得清理 OSS 前缀或数据库待办。

### 9.3 数据库迁移与恢复注意

- **迁移前向**：Prisma `migrate deploy` 只应用迁移、不支持自动 down；`npm run db:migrate` 不会把已应用的 OSS 迁移（如 `20261224030000_add_oss_storage_support`）回滚，也不会删除新表/字段；不要手工删除 `_prisma_migrations` 行或修改 schema 来“降级”。
- **升级/回滚前备份**：任何含数据库迁移的升级前必须确认备份成功（MySQL + `/opt/arkiv/data` + `.env` 同一时间点；使用 OSS 时同时确认 OSS 对象保护方案并与备份时间点对齐）；回滚到旧 schema 只能通过恢复升级前备份，并接受备份点之后的数据/对象需要核对或补录。
- **恢复流程**：按 `docs/DEPLOYMENT.md` 7.4 执行（停止应用 → 确认同时间戳备份 → 恢复数据库与 `data/` → 必要时恢复 `.env` 并保持 `root:arkiv 640` → 启动 → 健康检查；使用 OSS 时核对 `files.storage_type=OSS` 记录与 OSS 对象一致、`storage_deletion_tasks` 待办、`system_settings.storage.mode` 与 `.env` 一致）。恢复后运行 `npm run db:status`，确认迁移状态；不要只恢复数据库而不同步 `data/` 或 OSS 对象。
- **恢复后清理任务**：按当前/目标版本能力运行清理任务；待删除/待 Abort 项可能继续执行（如不希望恢复后删除对象，先评估并备份待办，必要时在授权下处理）；恢复旧备份不会恢复自备份后在 OSS 删除的对象。

### 9.4 `arkiv/` 对象与待删除/待 abort 清理项处理

- **不要手工删 Bucket 对象**：不得在 OSS 控制台批量删除 `arkiv/` 对象、清空 Bucket、修改生命周期去删除正常文件，或直接删除数据库 `files`/`upload_sessions`/`upload_chunks`/`storage_deletion_tasks` 记录；这会破坏数据库与对象的对应关系或导致不可恢复的数据丢失。
- **回滚/切换后保留用途**：`arkiv/` 下的对象是历史文件本体；即使设置页切回 LOCAL，既有 OSS 文件仍需对象与数据库记录才能预览/下载/删除。保留 `OSS_UPLOAD_PREFIX=arkiv/`、OSS `.env` 配置与角色最小权限，切勿改为 `dev/` 或其他前缀/Bucket。
- **待删除任务**：删除接口先在同一事务删除文件记录并写入 `storage_deletion_tasks`，提交后异步 `DeleteObject`；失败保留任务并按指数退避（1 分钟起、最大 1 小时）重试；清理任务每小时处理（单次最多 50、有限并发），成功后删除任务行，对象不存在视为成功。回滚后待办继续由支持 OSS 的版本处理；不要手工清空待办。
- **待 Abort 会话/孤儿分片**：取消/过期 OSS 会话先保留 `oss_upload_id`/`oss_object_key` 并由取消接口后台或清理任务重试 `AbortMultipartUpload`（NoSuchUpload 视为成功），成功后清空；清理任务按 `arkiv/` 前缀分页扫描并中止超过 7 天的孤儿分片（活动/近期/前缀外跳过）；生命周期「7 天碎片清理」仅作兜底。回滚后保留这些记录，升级回支持 OSS 的版本后清理任务会继续处理。
- **回滚到不支持 OSS 的旧版本**：回滚前须按 §9.2.4 先切 LOCAL、取消/清理 OSS 会话，并在只读查询中确认无 OSS `ACTIVE`/`MERGING` 会话，且无待 Abort 会话（`status IN ('CANCELED','EXPIRED','FAILED') AND oss_upload_id IS NOT NULL`）；`COMPLETED` 及 0 字节会话保留 `oss_upload_id`/`oss_object_key` 属正常完成状态，不视为待清理；旧版本通用过期清理与 MERGING 恢复**不按 `storage_type` 过滤**，若残留 OSS 会话超出阈值，可能被改动/删除记录并丢失待 Abort 信息（导致 OSS 残留分片仅能依赖生命周期兜底）。确认无残留后，`storage_deletion_tasks` 待办/`arkiv/` 对象原样保留（旧版本不处理 OSS 删除/Abort/孤儿清理，也无法访问 OSS 文件）；恢复支持 OSS 的版本后先检查待办/对象/清理统计，不要在此期间手工删除 Bucket 或 DB 记录。
- **手动干预边界**：仅在用户明确授权、已确认数据库记录与对象范围、已备份并记录操作的情况下，才可由授权人员在 OSS 控制台处理个别确认无对应记录/孤立对象；不得使用通配或整桶删除；操作后核对清理统计与业务访问。

### 9.5 回滚后验证清单

> 下表中涉及 `storage.mode/ready`、`/settings/storage` 页面与 OSS 行为的检查项**仅适用于支持双存储的版本**；回滚到不支持 OSS 的旧版本时，旧版本无 `storage_type`/`storage.mode` 字段与存储设置页/接口，相关项按「不适用」记录，仅核对旧版本实际存在的 `/api/health` 原有字段、登录与本地功能。

| # | 检查项 | 检查方法 | 预期结果（通过判定） | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 9.5.1 | 服务与健康检查（仅适用于支持双存储的版本；旧版本无 `storage.mode/ready` 字段，按旧版 `/api/health` 原有字段核对） | `systemctl is-active arkiv mysql nginx`；本机与 HTTPS `/api/health` | 支持双存储版本：服务 active；健康检查 200 且 `status=ok`、DB/本地目录检查 ok；`storage.mode/ready` 符合回滚目标（若为 LOCAL 且 OSS 配置缺失仍应 200/LOCAL/true；若保留 OSS 配置且模式 OSS 应 ready=true；若模式仍为 OSS 且配置缺失则应为 503/OSS/ready=false 并可切回 LOCAL）。旧版本：无 `storage.mode/ready` 字段，按旧版 `/api/health` 原有字段核对并记录不适用 | - [ ] 待验证 | （填写） | （填写） | （填写） |
| 9.5.2 | 登录与设置页（仅适用于支持双存储的版本；旧版本无 `/settings/storage` 页面与 `storage.mode`/`system_settings` 字段/接口，旧版本回滚此项不适用，仅核对登录与旧版管理员功能） | 超管登录 `/settings/storage`；核对当前模式、更新人与时间、非敏感快照；子管理员权限（旧版本仅核对登录与管理员功能） | 支持双存储版本：可正常登录；模式与回滚决定一致；重启/回滚后设置持久；无密钥泄露；权限矩阵正常。旧版本：无此页面/字段，仅核对登录与旧版管理员功能，存储设置项记录不适用 | - [ ] 待验证 | （填写） | （填写） | （填写） |
| 9.5.3 | 新上传路径 | 登录后上传小文件（必要时多分片/0 字节）；观察 Network 与任务标签 | 模式 LOCAL 时走 `/chunks`；模式 OSS 时直传自定义域名；上传/完成正常；无错误存储类型 | - [ ] 待验证 | （填写） | （填写） | （填写） |
| 9.5.4 | 历史文件访问 | 抽查本地文件与 OSS 历史文件（若保留 OSS 配置）的列表、预览、下载、中文名 | 本地文件始终正常；OSS 文件在 OSS 可用且角色权限完整时按原类型正常访问；如回滚到不支持 OSS 的旧版本，已记录其无法访问/清理 OSS 文件的限制 | - [ ] 待验证 | （填写） | （填写） | （填写） |
| 9.5.5 | 清理统计与待办保留 | 查看下一次清理任务日志统计；只读核对 `storage_deletion_tasks`、待 Abort OSS 会话与 `arkiv/` 前缀分片 | 支持 OSS 的版本下清理继续、待办按策略减少、`failedSteps=0`（窗口内）；不支持 OSS 的旧版本（须已按 §9.2.4 确认无 ACTIVE/MERGING 及待 Abort OSS 会话）下，`storage_deletion_tasks` 待办/`arkiv/` 对象原样保留且未手工删除（旧版本不执行 OSS 清理）；无新增泄漏/丢失 | - [ ] 待验证 | （填写：SQL/日志摘要） | （填写） | （填写） |
| 9.5.6 | 权限与备份文件 | `stat -c '%U:%G %a' /opt/arkiv/.env`；检查 `env.backup` 权限；确认 `.env` 备份存在且未泄露 | `.env` 为 `root:arkiv 640` 且 `arkiv` 用户可读；`env.backup` 为 root `600`；备份受控、无密钥粘贴到证据；如恢复过 `.env`，测试连接/真实上传验证通过 | - [ ] 待验证 | （填写） | （填写） | （填写） |
| 9.5.7 | 代码与迁移状态 | `git -C /opt/arkiv log -1 --oneline`；`git status --short`；`npm run db:status`；核对 `server/dist/main.js`、`web/dist/index.html` 新构建时间 | 代码处于目标回滚版本且工作区干净；产物已重新构建且 `arkiv` 可读；`db:status` 正常/无未处理迁移失败；记录版本与回滚时间 | - [ ] 待验证 | （填写） | （填写） | （填写） |
| 9.5.8 | 回滚记录与用户确认 | 检查是否记录回滚原因、范围（配置/代码/数据库/对象）、授权、备份路径、验证结果、保留的 `arkiv/` 对象与待办、恢复计划 | 记录完整；所有回滚动作经用户授权；未手工删除 Bucket 对象/DB 记录；后续恢复或重新升级计划明确 | - [ ] 待验证 | （填写） | （填写） | （填写） |

---

### 9.6 CDN 回退（仅预览/下载读取）

- **适用场景**：CDN 故障、费用异常、配置错误或需要临时直连 OSS 验证；不影响上传、本地存储、列表、删除与清理。
- **应用侧回退（推荐优先；需用户授权）**：
  1. 先备份 `/opt/arkiv/.env`（`install -m 600 /opt/arkiv/.env "/root/arkiv-env.backup.$(date -u +%Y%m%dT%H%M%SZ)"`）。
  2. 删除或清空 `/opt/arkiv/.env` 中 `OSS_CDN_DOMAIN`（保持 `OSS_CUSTOM_DOMAIN=https://oss.iwujiang.cc` 不变）。
  3. 保持 `chown root:arkiv /opt/arkiv/.env && chmod 640 /opt/arkiv/.env`，确认 `runuser -u arkiv -- test -r /opt/arkiv/.env`。
  4. `systemctl restart arkiv`，核对 `/api/health` 与设置页「预览 / 下载签名域名」显示「OSS 直连」且为 `https://oss.iwujiang.cc`；做一次预览/下载验证（浏览器 Network 直接请求 `oss.iwujiang.cc`）。
  5. 上传/续传不受影响（始终走 `https://oss.iwujiang.cc`）；无数据库/文件迁移；之后恢复 `OSS_CDN_DOMAIN=https://cdn.iwujiang.cc` 并重启即可重新走 CDN。
- **控制台侧回退（可选）**：停用/删除 CDN 加速域名 `cdn.iwujiang.cc`，在云解析删除 `cdn` 的 CNAME；**不要动 `oss` 的 CNAME、`oss.iwujiang.cc` 证书托管、Bucket CORS、Bucket 私有/阻止公共访问或 `arkiv/` 对象**；`cdn` 相关证书/费用提醒记录保留。
- **不要做**：不要把 `OSS_CUSTOM_DOMAIN` 改为 `https://cdn.iwujiang.cc`（会破坏浏览器分片直传与 CORS）；不要开启 CDN 缓存/私有 Bucket 回源/鉴权作为“修复”；不要修改 Bucket 权限或删除对象。

---

## 10. 证书续期后续操作与生命周期规则复核提醒

> 本章为上线后的持续运维提醒清单，与 [docs/OSS-PREPARATION.md](./OSS-PREPARATION.md) 5.4/5.5、7、8.5、17 及 [docs/DEPLOYMENT.md](./DEPLOYMENT.md) 8.2/8.3/13.7 保持一致。**证书申请/托管覆盖、生命周期规则查看/修改、RAM/AccessKey/费用提醒设置均须由用户授权或在阿里云控制台执行**；本文档未执行任何控制台操作。

### 10.1 `oss.iwujiang.cc` 证书续期后续操作

- **当前证书与到期**：`oss.iwujiang.cc` 免费个人测试证书（`cert-aia78`，90 天，不支持续费，不自动同步到 OSS）当前到期 **2027-03-22 23:59**。到期后 HTTPS 握手失败，将导致浏览器直传、预览签名 URL、下载 302 与 OSS 控制台 HTTPS 验证全部失败。
- **建议提醒**：**2027-02-20 开始申请新证书**；**2027-03-15 前完成新证书在 OSS 的证书托管覆盖**。上线前若尚未设置（§2.6/§7.3），须由用户在手机日历/提醒事项中设置并截图记录。
- **续期与后续操作（按 OSS-PREPARATION 5.5 执行；用户授权/操作）**：
  1. **确认当前到期时间**：OSS 控制台 → Bucket 配置 → 域名管理 → `oss.iwujiang.cc` 证书托管，或 `openssl` 命令（见下）核对 `notAfter`；记录旧证书到期日。
  2. **申请新免费证书**：数字证书管理服务控制台领取个人测试证书（免费版），证书绑定域名填 `oss.iwujiang.cc`（单域名，需完全一致）；完成 DNS 验证（优先自动 DNS 验证；手动 TXT 记录沿用控制台值，签发后可清理手动记录，自动 `_dnsauth.oss` 记录保留），等待状态变为「已签发」，记录新证书到期日（约 90 天后）。
  3. **OSS 证书托管覆盖**：Bucket 配置 → 域名管理 → `oss.iwujiang.cc` → 证书托管 → 选择**新签发**证书 → 上传/上传并覆盖/确定（以控制台文案为准）；等待数分钟生效；不需要重新绑定域名或修改 CNAME，不把 `oss.iwujiang.cc` 绑定到 CDN（独立 `cdn.iwujiang.cc` 的证书在 CDN 控制台按 `docs/CDN-ACCELERATION.md` 2.3 维护）。旧证书先保留至新证书确认生效后再删除（可选）。
  4. **验证 HTTPS 与业务链路**：
     - 执行下方 `openssl` 命令，确认 `subject` 为 `CN=oss.iwujiang.cc`、`notAfter` 为新到期日；
     - 无痕窗口访问 `https://oss.iwujiang.cc` 或新签发的签名 URL（不记录完整 URL），确认无证书告警/混合内容错误；
     - 在 arkiv 做一次真实上传（分片直传自定义域名）、预览（PDF/图片/音视频 Range 与 SVG 代理）、下载（302 中文名）验证；确认无 CORS/证书/预检错误；核对 OSS 控制台证书托管显示新到期日。
     - 验证 CORS 预检仍返回 200（证书/域名未变时通常无需改 CORS，但复验可排除误操作）。
  5. **收尾与下一轮提醒**：确认新证书生效后更新运维记录与证书到期日；用新到期日重新设置下一轮「到期前 30 天申请」「到期前 7 天完成托管」提醒；可选删除旧证书、清理手动 DNS 验证 TXT；如续期期间出现验证/生效问题，见 OSS-PREPARATION 5.5 常见问题，不要删除旧证书直到新证书确认可用。
- **与 `arkiv.iwujiang.cc` 区分**：`arkiv.iwujiang.cc` 证书由 Let's Encrypt/Certbot 自动续期（`certbot.timer`），保留每月 `certbot renew --dry-run`；两者独立管理，互不替代。OSS 免费证书不走 Certbot，也不会自动同步到 OSS。

**证书到期只读核对（在可访问公网的受信机器执行）：**

```bash
openssl s_client -connect oss.iwujiang.cc:443 -servername oss.iwujiang.cc </dev/null 2>/dev/null \
  | openssl x509 -noout -subject -issuer -dates
```

| # | 持续运维提醒项 | 检查/操作 | 通过判定 | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 10.1 | 双证书续期提醒已设置 | 在日历/提醒事项设置 `oss.iwujiang.cc`：2027-02-20 开始申请、2027-03-15 前完成托管；`cdn.iwujiang.cc`：2027-02-25 开始关注、2027-03-20 前完成 CDN 证书部署；核对当前 `notAfter` | 两次（两域共四次）提醒存在并可追溯；当前 `oss.iwujiang.cc` 到期 2027-03-22 23:59、`cdn.iwujiang.cc` 到期 2027-03-29 07:59:59 与记录一致 | - [ ] 待确认 | （填写：提醒截图/notAfter） | （填写） | （填写） |
| 10.2 | 新证书申请与托管完成（到期前） | 按 OSS-PREPARATION 5.5 申请 `oss.iwujiang.cc` 新证书并覆盖 OSS 证书托管；按 `docs/CDN-ACCELERATION.md` 2.3 为 `cdn.iwujiang.cc` 申请新证书并在 CDN HTTPS 配置部署；核对状态/到期日 | 两域名新证书均已签发并部署；控制台显示新到期日；旧证书在确认生效前保留；续期不影响 `oss.iwujiang.cc` 直传与 CDN 预览/下载 | - [ ] 待确认 | （填写：新到期日/操作日期） | （填写） | （填写） |
| 10.3 | 续期后验证与下一轮提醒 | `openssl` 核对线上证书；无痕访问 HTTPS；真实上传/预览/下载验证；更新提醒 | `notAfter` 为新日期；HTTPS 无告警；上传（直传自定义域名）/预览 Range/下载 302 正常；新提醒已按新到期日设置 | - [ ] 待确认 | （填写：验证摘要/提醒日期） | （填写） | （填写） |

### 10.2 Bucket 生命周期规则复核提醒

- **规则目标**：`arkiv-incomplete-multipart-cleanup` 仅清理**超过 7 天的未完成多段上传碎片**，**不删除正常文件、不转储正常文件**；生效范围整个 Bucket；对象标签、文件大小、排除部分对象、允许前缀重叠保持关闭；**文件执行策略必须为「不启用」**；碎片执行策略为指定天数 `7` 天。
- **执行特性**：规则保存后可能需最长 24 小时加载、加载后每天执行；应用清理任务仍是主路径（取消/过期 Abort、孤儿分片扫描、待删除重试），生命周期仅兜底。Bucket 版本控制关闭，误删不可恢复，因此**绝不能在文件执行策略中配置过期删除或存储类型转换**。
- **复核节奏**：上线前按 §2.3 确认保存；上线后**每季度**（建议同时结合 DEPLOYMENT 8.3 季度维护、年度/变更后）在 OSS 控制台复核规则当前内容与保存状态，并记录截图/日期；如曾有控制台变更、Bucket 策略/公共读/防盗链/CDN 讨论或续期/域名变更，另行复核。
- **复核方法**：OSS 控制台 → Bucket → 数据管理 → 生命周期 → 查看规则列表并点开 `arkiv-incomplete-multipart-cleanup`，逐项核对：生效范围整个 Bucket；文件执行策略「不启用」；碎片执行策略指定天数 7 天；对象标签/文件大小/排除部分对象/允许前缀重叠关闭；无其他会删除/转换正常文件的规则；同时可核对 `arkiv/` 下分片/应用清理日志统计无异常。**不点击修改/不保存规则，除非用户明确授权且已核对；不要用生产正常文件测试生命周期**。
- **异常处理**：若发现文件执行策略被改为「指定天数」或新增正常文件过期/转储规则，立即停止操作、通知用户并在授权下修复；评估是否已有正常文件被删除/转换（版本控制关闭时删除不可逆），记录控制台操作历史与影响范围，检查 OSS 对象/数据库文件记录一致性，必要时按备份/OSS 保护方案恢复；修复后按 10.2 表重新确认并保留证据。

| # | 生命周期复核项 | 检查方法 | 通过判定 | 结果 | 证据/记录 | 责任人 | 日期 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 10.4 | 规则存在且文件执行策略关闭 | OSS 控制台 → 数据管理 → 生命周期；查看规则列表并点开规则 | 存在 `arkiv-incomplete-multipart-cleanup`；文件执行策略为「不启用」；无文件过期删除/存储类型转换/转储规则 | - [ ] 待确认 | （填写：控制台截图/日期） | （填写） | （填写） |
| 10.5 | 碎片 7 天与范围正确 | 逐项核对规则参数 | 生效范围整个 Bucket；对象标签/文件大小/排除部分对象/允许前缀重叠关闭；碎片执行策略「指定天数 7 天」；规则显示已保存；只清未完成碎片、不删正常文件 | - [ ] 待确认 | （填写：参数摘要/日期） | （填写） | （填写） |
| 10.6 | 应用清理与生命周期协同、季度复核记录 | 查看清理日志统计（§8.7）与 OSS 控制台 `arkiv/` 残留；记录本季度复核时间与下一次复核计划 | 应用清理主路径正常（`failedSteps=0`、无长期孤儿分片）；生命周期作为兜底仅清碎片；季度复核已记录，下一次复核日期已设置；未为测试改动规则或删除正常文件 | - [ ] 待确认 | （填写：统计/下次复核日期） | （填写） | （填写） |

### 10.3 AccessKey 轮换、角色权限与预算/用量提醒

- **AccessKey 轮换（按 OSS-PREPARATION 8.5）**：
  - 上线前曾暴露的 AccessKey 必须已完成轮换且明文 CSV 已删除（§2.5/§7.3）；上线后按团队安全要求定期评估轮换（如每 90/180 天、人员变动、怀疑泄露或录屏/共享前），不要长期不轮换。
  - 轮换步骤：RAM 控制台禁用旧 AK（泄露时优先禁用）→ 生成新 AK 并保存到安全位置 → 更新本地 `.env` 与服务器 `/opt/arkiv/.env`（保持 `root:arkiv 640`，先备份 600）→ 重启 `arkiv` → 设置页 `测试 OSS 连接` + 真实上传/预览/下载验证 → 确认旧 AK 失效（`InvalidAccessKeyId`/签名错误类）→ 删除旧 AK 及回收站彻底删除（按需）→ 删除含明文密钥的 CSV/临时记录。禁用/删除旧 AK 后，已签发 STS 临时凭证在有效期内（≤1 小时）可能仍可用，到期失效。
  - 轮换或修改 `.env` 后需重新验证角色权限与真实业务（连接测试不验证角色 `oss:GetObject`），并按第 8 章抽查日志无密钥。
- **角色与权限复核**：每次 RAM 策略/角色/域名/Bucket 调整后，核对 `arkiv-oss-upload-role` 仍具备最小权限：`oss:PutObject`、`oss:GetObject`（签名预览/下载必需）、`oss:AbortMultipartUpload`、`oss:ListParts`；本地 `dev/` 与生产 `arkiv/` 共用 Bucket/角色，Resource 保持 `acs:oss:*:*:arkiv-files-prod-7k2m/*`（如拆分独立生产角色/Bucket 才收紧到 `arkiv/*`；不要误收紧导致本地直传/预览失效）；不授予 `oss:DeleteObject`、`oss:ListObjects`、`oss:ListBuckets` 或 Bucket 管理权限；信任当前账号、最大会话 1 小时；不绑定 `arkiv-oss-app-policy`；上传 Session Policy 仅单对象 `PutObject`、签名 Session Policy 仅单对象 `GetObject`，不得放宽。变更后复验上传/预览/下载与无 403。
- **预算与用量提醒**：在阿里云费用中心确认月度预算/余额提醒已设置并保存（阈值/通知人按团队要求）；每月查看 OSS 存储容量、请求次数（Put/Get/Delete/List 等）、流量与费用；关注碎片清理（生命周期 + 应用清理）与异常请求/费用；CDN 仅预览/下载读取（0 秒不缓存，产生 CDN 流量 + OSS 回源费用，如成本不可接受可清空 `OSS_CDN_DOMAIN` 回退见 §9.6）；Bucket 保持私有/阻止公共访问/版本控制关闭、防盗链保持 10.1 确认状态；如费用/请求异常，先查访问日志/OSS 与 CDN 用量/RAM 权限，不要随意放开公共读或开启 CDN 缓存。
- **提醒汇总**：

| 频率/时间 | 提醒事项 | 关联依据 |
| --- | --- | --- |
| 2027-02-20 | 开始申请 `oss.iwujiang.cc` 新免费证书 | OSS-PREPARATION 5.5、本章 10.1 |
| 2027-03-15 前 | 完成新证书 OSS 托管覆盖并验证 | OSS-PREPARATION 5.5、本章 10.1 |
| 2027-03-22 23:59 | `oss.iwujiang.cc` 当前证书到期（到期前须完成续期） | OSS-PREPARATION 5.4/5.5、DEPLOYMENT 13.7 |
| 2027-02-25 / 2027-03-20 | 开始关注 / 完成部署 `cdn.iwujiang.cc` 新证书（`cert-3jzxf` 到期 2027-03-29 07:59:59） | CDN-ACCELERATION 2.3、DEPLOYMENT 13.7 |
| 每月 | 检查 `/api/health`、`certbot renew --dry-run`、`oss.iwujiang.cc` 到期日、OSS 用量/费用与预算提醒、备份成功、日志敏感计数 | DEPLOYMENT 8.2/8.3、本章 10.3 |
| 每季度 | 复核生命周期规则（文件执行策略关闭、碎片 7 天）、Bucket 私有/阻止公共访问/版本控制/CORS/防盗链、CDN 回源/Range/0 秒缓存/忽略参数/私有 Bucket 回源关闭/CORS 透传/证书、RAM 用户/角色权限（含 `oss:GetObject`）、AccessKey 轮换评估、备份恢复演练 | DEPLOYMENT 8.3、OSS-PREPARATION 7/8、本章 10.2/10.3 |
| 每次变更后（`.env`/RAM/CORS/域名/Bucket/CDN/代码升级） | 设置页测试连接、真实上传/预览/下载/删除验证、CDN 签名 Host 与 `X-Cache: MISS` 核对、健康检查与日志脱敏抽查 | DEPLOYMENT 4.2/8.3/13、第 8 章 |

---

## 11. TODO 10.2 覆盖索引、授权边界与签署

### 11.1 TODO 10.2 要求覆盖索引

| TODO 10.2 实现清单 / 完成标准 | 本清单章节 |
| --- | --- |
| 上线后验证：初始化状态与登录、`/api/health`（`storage.mode/ready`、配置缺失 503） | §8.1 |
| 上线后验证：设置页测试连接、切换 OSS/LOCAL、只影响新会话、失败保持原设置 | §8.2 |
| 上线后验证：真实文件上传（单/多分片、0 字节、暂停/继续、刷新重选、重启续传、本地变化不误续传、同名重命名） | §8.3 |
| 上线后验证：预览（PDF Range、图片、视频拖动、音频、SVG 代理 CSP sandbox、Office/压缩包信息卡、签名 URL 过期重试） | §8.4 |
| 上线后验证：下载（302 自定义域名、中文原名、内容一致、Range/续传、不经 ECS 文件流、attachment/过期重试） | §8.5 |
| 上线后验证：删除（立即消失/404、对象删除、待删除任务重试）、取消/过期 Abort、孤儿分片清理 | §8.6 |
| 上线后验证：清理任务统计（过期/待删除/孤儿分片/MERGING 恢复） | §8.7 |
| 上线后验证：日志脱敏抽查、错误信息脱敏、关键字段 | §8.8 |
| 上线后验证：切回 LOCAL 回归、混合文件库、验证数据清理与收尾判定 | §8.9、§8.10 |
| 回滚方式：设置页切回 LOCAL（随时可回退、无需 OSS 连通性、只影响之后新会话、已有 OSS 文件/会话规则） | §9.1 |
| 回滚方式：应用版本回滚与 `.env` 恢复（备份 600、Git 版本、重新 build/start、`env.backup`） | §9.2 |
| 回滚方式：数据库迁移仅向前/需备份、恢复流程 | §9.3 |
| 回滚方式：保留 `arkiv/` 对象与待删除/待 abort 清理项处理、旧版本不支持 OSS 的切换/备份/停止清理 | §9.4 |
| 回滚后健康检查与验证清单 | §9.5 |
| 证书续期后续操作（2027-03-22 到期、2027-02-20/2027-03-15 提醒、覆盖托管与验证、下一轮提醒） | §10.1 |
| 生命周期规则复核（7 天清理未完成碎片、不删除正常文件、文件执行策略不启用、季度复核） | §10.2 |
| AccessKey 轮换/角色权限/预算与用量提醒 | §10.3 |
| 清单与 DEPLOYMENT/OSS-PREPARATION 一致、可操作、不要求未授权操作；向用户说明授权后执行 | §0、§7、§8–§11 |

### 11.2 授权与执行边界声明

- **不要求未授权操作**：本清单第 8–11 章的全部生产验证、服务器操作（含重启、只读 SQL、日志查看）、OSS 控制台操作（含证书托管、生命周期、RAM/AccessKey、费用提醒）、任何回滚/恢复/切换动作，均须用户明确授权或由用户本人执行；未获授权的项保持 `- [ ] 待验证`/`- [ ] 待确认`，不得预先勾选通过。
- **不执行破坏性验证**：生产不人为破坏 `.env`、制造 OSS 故障、缩短 TTL、修改系统时间/cron、删除 Bucket 对象、修改或删除生命周期规则、放宽 RAM 权限、公开 Bucket；相关异常分支使用自动化测试/9.9/9.5 证据或经授权的测试环境/维护窗口演练（先备份、可恢复、记录授权）。
- **数据清理与安全**：验证文件仅在生产 `arkiv/` 前缀下创建并通过界面删除；不手工删除 Bucket 对象/数据库记录；证据不包含真实 AccessKey/Secret、SecurityToken、Cookie、`.env` 内容、数据库密码或完整签名 URL；如误发现敏感信息残留，停止记录并按安全事件核查/轮换。
- **文档性质**：本清单是核对与证据记录模板，不构成已执行记录或对任何已验证/未验证状态的承诺；截至 2026-12-24 编写时未执行任何服务器、DNS、Nginx、systemd、生产数据库或阿里云控制台操作，未修改任何实际环境。

### 11.3 上线后验证与回滚签署记录

| 角色 | 姓名/责任人 | 结论（通过 / 部分通过 / 回滚 / 暂缓） | 例外、阻塞与期限 | 日期 |
| --- | --- | --- | --- | --- |
| 用户/业务负责人 | （填写） | （填写） | （填写：如 `response-content-type` 确认、Safari/Firefox、短 TTL 长上传自动续期手工复现、生命周期等控制台确认等） | （填写） |
| 运维执行人 | （填写） | （填写） | （填写） | （填写） |
| 开发/验收负责人 | （填写） | （填写） | （填写） | （填写） |

> 签署前确认：§8 适用项均已执行并记录证据，阻塞项已明确责任人与期限；§9 如发生回滚，已记录原因、版本、备份、`.env` 权限与待办/对象保留；§10 证书/生命周期/凭据/预算提醒已设置或明确责任人；所有生产操作均经用户授权，无未授权或破坏性验证。

---

## 12. 修订记录

| 版本 | 日期 | 说明 |
| --- | --- | --- |
| v1.2 | 2026-12-24 | 同步 2026-12-24 真实 OSS 复验状态：角色 `arkiv-oss-upload-policy` 已补充 `oss:GetObject`（真实预览/下载复验通过）；Bucket CORS 已加入 `http://localhost:3000`、`http://127.0.0.1:3000` 并预检通过；9.5 已完成，9.6/9.9 仅剩 Safari/Firefox、真实短 TTL 长上传自动续期手工复现、生命周期等控制台确认与 `response-content-type` 偏差确认（总进度 73/75 完整、2 项部分）；更新 §0.2、§2.2、§2.4、§5、§6.2、§7、§8.0/§8.4/§8.10 与 §11.3 相关状态；仅文档改动，未执行任何服务器/控制台操作。 |
| v1.1 | 2026-12-24 | 新增第 8–11 章（TODO 10.2）：上线后验证清单（登录/初始化、健康检查、设置测试与切换、上传续传、预览、下载、删除、清理统计、日志脱敏、切回 LOCAL 回归与收尾）、回滚方式（设置切回 LOCAL、版本回滚与 `.env` 恢复、迁移注意、`arkiv/` 对象与待办处理、回滚后验证）、证书续期后续操作与生命周期/凭据/预算提醒、覆盖索引/授权边界/签署；修正 3.17 关于 `arkiv-proxy.conf` 与 `location /` 的表述；仅文档改动，未执行任何服务器/控制台操作。 |
| v1.0 | 2026-12-24 | 初版：依据 TODO 10.1 创建，覆盖生产 `.env` 配置与权限/更新流程、OSS 控制台运维前置、服务器迁移/备份/启动权限、`/api/health` 与系统设置页状态、`response-content-type` 限制与 disposition 策略、9.9 阻塞项对照、需求 4.10.3/第 10/11 章覆盖与 Go/No-Go；仅文档，未执行任何服务器/控制台操作。 |
