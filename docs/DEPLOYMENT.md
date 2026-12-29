# arkiv 生产部署与运维文档

| 项目 | 内容 |
| --- | --- |
| 文档版本 | v1.2 |
| 编写日期 | 2026-12-17 |
| 最近更新 | 2026-12-30（新增需求 v0.7 OSS CDN 加速扩展：`OSS_CDN_DOMAIN=https://cdn.iwujiang.cc` 仅用于预览/下载签名 URL 与 302 跳转，上传仍直传 `https://oss.iwujiang.cc`；新增 CDN 回源/缓存/CORS 安全红线、回滚方式、双证书与费用提醒；同步 4.2/5.7/13 章与附录环境变量表。**2026-12-29 已外部只读验证**：`cdn.iwujiang.cc` CNAME/HTTPS 证书 `cert-3jzxf`（到期 2027-03-29）/TLS1.2–1.3/HTTP 301/未签名 403/CORS/`X-Cache: MISS`；带签名 URL 的真实 CDN 链路与生产部署尚未执行，需用户登录与授权后验收） |
| 目标访问地址 | <https://arkiv.iwujiang.cc> |
| 目标服务器 | 阿里云 ECS（Ubuntu 22.04.5 LTS，2 vCPU / 1.7 GiB RAM / 40 GB 系统盘，公网 IP `120.76.43.51`） |
| 当前状态 | 部署方案基线（v1.0 环境盘点与步骤）+ v1.1 OSS 双存储生产配置与运维前置。**服务器 `/opt/arkiv` 当前部署与线上状态以现场核查为准**；本次文档更新未核查或修改服务器、DNS、Nginx、systemd、生产数据库或阿里云控制台。OSS 控制台侧准备见 `docs/OSS-PREPARATION.md`；**2026-12-24 已确认/实测**：RAM 角色 `arkiv-oss-upload-role` 策略 `arkiv-oss-upload-policy` 已含 `oss:GetObject`（真实 OSS 预览/下载复验通过）；Bucket CORS 已含 `http://localhost:3000`、`http://127.0.0.1:3000` 并预检通过。**2026-12-29 已开启 CDN**：加速域名 `cdn.iwujiang.cc` 用于 OSS 预览/下载读取（控制台配置与验证见 `docs/CDN-ACCELERATION.md`），应用侧 `OSS_CDN_DOMAIN` 已支持；**仍待用户确认/执行**：生产 `.env` 增加 `OSS_CDN_DOMAIN` 并部署、真实签名 URL 经 CDN 验收、缓存规则最终状态与证书/费用提醒、生命周期规则保存状态、曾暴露 AccessKey 轮换与 CSV 清理、`response-content-type` 偏差最终确认、Safari/Firefox 复验。 |
| 适用范围 | 单机生产部署、HTTPS、域名解析、日常运维、备份恢复、升级回滚、本地 / OSS 双存储上线配置与排障 |
| 上线前核对清单 | [docs/GO-LIVE-CHECKLIST.md](./GO-LIVE-CHECKLIST.md) 第 0–7 章（TODO 10.1：生产 `.env`、OSS 控制台运维前置、服务器迁移/备份/权限、健康检查/设置页、真实 OSS 已知限制与 Go/No-Go 逐项核对表；含勾选项与证据/责任人/日期填写位） |
| 上线后验证与回滚 | [docs/GO-LIVE-CHECKLIST.md](./GO-LIVE-CHECKLIST.md) 第 8–11 章（TODO 10.2：上线后验证步骤、回滚方式、证书续期/生命周期/凭据持续提醒与授权边界） |

> 重要约定：本项目明确要求**本机安装的 MySQL 8.0，不使用 Docker / Docker Compose / SQLite**；应用为 NestJS 单体（同源托管 Vue 3 前端构建产物），运行在 Node.js 上，由 systemd 托管，Nginx 负责 TLS 终止与反向代理，Certbot 负责 Let's Encrypt 证书签发与续期。

---

## 0. 部署架构与结论

### 0.1 目标架构

```text
浏览器（PC，HTTPS）
        │
        ├──────────────────────────────────────────────┐
        ▼                                              ▼
DNS：arkiv.iwujiang.cc  A → 120.76.43.51        OSS 模式文件流量（不经 ECS / Nginx）
        │                                       分片 UploadPart 直传：浏览器 → https://oss.iwujiang.cc
        │                                       预览签名 URL / 下载 302：浏览器 → https://oss.iwujiang.cc
        │                                       （SVG 预览例外：经 arkiv 服务端流式代理并加安全头）
        ▼
阿里云安全组 + 服务器 UFW
  仅放行：22（建议限制来源 IP）、80、443
  禁止公网访问：3000、3306
        │
        ▼
Nginx（0.0.0.0:80 / 0.0.0.0:443，TLS 终止）
  HTTP 80：ACME 校验 + 301 跳转 HTTPS
  HTTPS 443：反向代理到 127.0.0.1:3000
        │
        ▼
arkiv（systemd 服务，用户 arkiv，组 arkiv）
  Node.js /usr/bin/node 运行 /opt/arkiv/server/dist/main.js
  NestJS 监听 0.0.0.0:3000（由防火墙阻止公网直连）
  同源提供 /api/* 接口与 web/dist 前端静态资源
        │
        ├── MySQL 8.0（127.0.0.1:3306，仅监听本机）
        │     数据库：arkiv（utf8mb4 / utf8mb4_0900_ai_ci / InnoDB，UTC）
        │     元数据唯一事实来源（新增 files.storage_type、system_settings、storage_deletion_tasks 等）
        │
        ├── 本地磁盘数据目录：/opt/arkiv/data
        │     files/  chunks/  tmp/（本地存储文件、分片、临时合并）
        │
        └── OSS 模式服务端侧（仅元数据 / 控制面）
              服务端 OSS API：生产 OSS_USE_INTERNAL_ENDPOINT=true → 同地域内网 Endpoint
              STS AssumeRole：RAM 用户 arkiv-oss-app → 角色 arkiv-oss-upload-role
              对象字节：Bucket arkiv-files-prod-7k2m（私有，生产前缀 arkiv/，自定义域名 https://oss.iwujiang.cc）
```

### 0.2 关键设计决策

1. **单端口同源**：前端构建产物由 NestJS `ServeStaticModule` 托管，接口统一前缀 `/api`，不需要单独部署前端静态服务器，Cookie 天然同源。
2. **Nginx 仅做 TLS 与反向代理**：不把 `web/dist` 交给 Nginx 直接托管，避免两套路由/缓存规则不一致；但上传/下载必须关闭代理缓冲并放宽超时（见第 5 章）。
3. **MySQL 仅监听 127.0.0.1**，应用使用最小权限账号连接 `arkiv` 库，不使用仓库中带弱密码和 `*.*` 授权的本地开发脚本 `scripts/init-mysql.sql`。
4. **systemd 托管应用**：不安装 PM2；使用 `Restart=on-failure`、`SIGTERM` 优雅退出、`journald` 收集结构化日志。
5. **HTTPS 与 Cookie**：生产环境必须设置 `COOKIE_SECURE=true`，只通过 `https://arkiv.iwujiang.cc` 访问；HTTP 统一 301 跳转 HTTPS。
6. **运行用户与部署权限分离**：代码由 `root` 持有并通过 root 已有的 GitHub SSH 密钥拉取/构建（`/opt/arkiv` 保持 root:root，默认权限 755/644）；systemd 服务以专用系统用户 `arkiv` 运行，仅 `/opt/arkiv/data` 归属 `arkiv` 可写；`.env` 归 `root:arkiv`、权限 `640`（root 可写，arkiv 只读），不提交到 Git。
7. **首次初始化窗口**：系统未初始化前 `/setup` 是公开入口，部署完成并确认可访问后应**立即**创建超级管理员，避免被他人抢先初始化。
8. **本地 / OSS 双存储**：上传目标由系统设置（MySQL `system_settings.storage.mode`）控制，默认 `LOCAL`；仅超级管理员可在「系统设置 → 存储设置」测试连接与切换，切换只影响之后新建的上传会话，已有文件与会话的 `storageType` 不变，不做自动迁移或静默降级。
9. **OSS 浏览器直传**：浏览器使用服务端签发的 STS 临时凭证，将分片直接上传到自定义域名 `https://oss.iwujiang.cc`；服务端只负责会话、凭证、`ListParts` 对账、服务端 `CompleteMultipartUpload`、完整性校验、签名 URL、SVG 代理、删除待办与清理。OSS 文件体流量不经过 ECS / Nginx；Nginx 无需为 OSS 增加代理或缓冲配置。预览/下载签名 URL 与 302 跳转使用 CDN `https://cdn.iwujiang.cc`（`OSS_CDN_DOMAIN`，未配置时回退 `https://oss.iwujiang.cc`）回源 OSS；CDN 必须 0 秒不缓存、完整保留 query、开启 Range 回源、关闭私有 Bucket 回源与 CDN URL 鉴权；上传仍直传 `https://oss.iwujiang.cc`。
10. **OSS 最小权限**：永久 AccessKey 只在服务端 `/opt/arkiv/.env`（`root:arkiv 640`），不下发前端、不写日志/响应/数据库/文档；浏览器上传 Session Policy 仅允许当前对象键 `oss:PutObject`，预览/下载签名 URL 的 Session Policy 仅允许单对象 `oss:GetObject`，实际访问还受 RAM 角色 `arkiv-oss-upload-role` 自身权限约束，因此**角色必须具备最小权限 `oss:GetObject`**（2026-12-24 已在阿里云 RAM 控制台为 `arkiv-oss-upload-policy` 补充并完成真实预览/下载复验；本地 `dev/` 与生产 `arkiv/` 共用 Bucket/角色时资源保持 `acs:oss:*:*:arkiv-files-prod-7k2m/*`，如拆分独立角色/Bucket 再收紧）。Bucket 保持私有、阻止公共访问、不配置公共读前缀。
11. **真实 OSS 行为限制**：真实 OSS 对 GET 拒绝 `response-content-type` 覆盖参数（返回 400 `InvalidRequest`），因此签名 URL 不携带该参数，响应类型由上传时服务端设置的 MIME 决定；下载通过 `response-content-disposition=attachment` + RFC 5987 原始中文文件名强制附件，预览使用 `inline`，不可内联类型强制附件；SVG 预览始终经服务端代理并附加 `CSP sandbox` / `nosniff`。

### 0.3 部署完成后应达到的状态

- `https://arkiv.iwujiang.cc` 可打开登录/初始化页面，证书有效，HTTP 自动跳转 HTTPS。
- `https://arkiv.iwujiang.cc/api/health` 返回 200，`status` 为 `ok`、`checks.database` 与 `checks.storage` 为 `ok`，且顶层 `storage.mode` 与 `storage.ready` 正确（默认 `LOCAL` / `true`；OSS 模式配置完整时为 `OSS` / `true`；OSS 模式配置不完整/非法时返回 503 且 `ready: false`，但应用仍可启动、可登录切回本地）。
- `systemctl is-active arkiv mysql nginx` 均为 `active`。
- 已创建超级管理员，`/setup` 入口永久关闭（`/api/setup/status` 返回 `initialized: true`）。
- 本地上传、列表、预览、下载、删除、断点续传在 HTTPS 下验证通过。
- 如启用 OSS：Bucket 私有、`oss.iwujiang.cc` 证书有效、CORS 生效（含生产与本地 5173/3000 来源）；生命周期规则已保存；`/settings/storage` 测试 OSS 连接成功；切换 OSS 后浏览器分片直传自定义域名、断点续传、完成、预览（含 SVG 代理）、下载、删除与清理验证通过；RAM 角色具备最小 `oss:GetObject`（2026-12-24 已补充并复验）。
- 每日备份定时器已启用且成功执行过一次，并完成一次恢复演练（含确认 OSS 对象数据与数据库一致的保护方案）。
- 证书自动续期验证通过（`certbot renew --dry-run`）；`oss.iwujiang.cc` 证书在 2027-03-22 到期前按 `docs/OSS-PREPARATION.md` 5.5 续期，提醒已设置。
- 公网无法直接访问 `3000` 与 `3306` 端口。

---

## 1. 当前服务器环境盘点

> 盘点时间：2026-12-17（服务器本地时间 CST，应用/数据库统一使用 UTC）。以下为实际检测结果，供部署前核对。

### 1.1 已具备的环境

| 项目 | 检测结果 | 结论 |
| --- | --- | --- |
| 操作系统 | Ubuntu 22.04.5 LTS（Jammy），内核 `5.15.0-204-generic`，x86_64 | 可用 |
| 主机名 | `iZwz96gjcd399r7q6nkkbzZ`（阿里云 ECS 风格主机名） | — |
| 公网 IP | `120.76.43.51`（ECS 元数据 `eipv4`） | 需在云控制台确认是固定公网 IP / EIP |
| 内网 IP | `172.25.220.149` | — |
| CPU / 内存 | 2 vCPU / 1.7 GiB RAM，**当前无 Swap** | 内存偏紧，部署前必须加 Swap |
| 磁盘 | 系统盘 `/dev/vda3` 40 GB，已用 3.5 GB，可用约 34 GB | 需关注数据与备份增长 |
| Node.js / npm | `/usr/bin/node` v24.24.0，`/usr/bin/npm` 11.21.3，corepack 0.37.0 | 满足 `Node.js ≥ 20 LTS` |
| Git | 已安装，`origin` = `git@github.com:xzzcy0517/arkiv.git`，SSH 密钥 `~/.ssh/arkiv_github_ed25519` 可用，`git ls-remote origin HEAD` 成功 | 可从 GitHub 拉取/推送 |
| 项目代码 | 工作目录 `/opt/arkiv`，分支 `main`，与 `origin/main` 同步；**尚未 `npm ci`，无 `node_modules`，无 `server/dist`、`web/dist`** | 首次部署需安装依赖并构建 |
| 编译/运维工具 | `gcc`、`g++`、`make`、`python3`、`openssl` 3.0.2、`tar`、`gzip`、`rsync`、`curl`、`systemd` 249、`crontab`、`logrotate`、`ufw`、`sudo`、`runuser` 均已安装 | 基本够用 |
| 已运行服务 | 仅 `sshd`（22）与系统基础服务；80 / 443 / 3306 / 3000 端口均空闲 | 端口无冲突 |
| 包源 | 阿里云镜像源 `mirrors.cloud.aliyuncs.com`；apt 候选：`mysql-server 8.0.46`、`nginx 1.18.0`、`certbot 1.21.0` | 可安装 |
| 网络 | 访问 GitHub、npm registry 正常；服务器当前无法解析 `arkiv.iwujiang.cc` 与 `iwujiang.cc` | 需配置 DNS 解析 |

### 1.2 缺失 / 待配置项

| 缺失或待配置项 | 现状 | 影响 / 处理 |
| --- | --- | --- |
| MySQL 8.0 服务端与客户端 | 未安装（仅有 `libmysqlclient21`、`mysql-common`；无 `mysql`、`mysqld`、`mysqldump`） | 必须安装并启动 `mysql-server 8.0`；创建 `arkiv` 库与应用账号 |
| Nginx | 未安装 | 必须安装，用于 80/443 与 HTTPS 反向代理 |
| Certbot | 未安装 | 必须安装 `certbot` + `python3-certbot-nginx`（或仅用 webroot 模式，不需要 nginx 插件，但建议一并安装） |
| Swap | 0 B | 1.7 GiB 内存执行 `npm ci` / `npm run build`（vue-tsc + Nest 构建）可能 OOM；部署前创建 2 GB Swap |
| 防火墙 / 安全组 | UFW 为 `inactive`，iptables 默认 ACCEPT；云安全组规则未检查 | 必须配置 UFW + 阿里云安全组：仅放行 22/80/443；禁止 3000/3306 公网访问 |
| DNS 解析 | `arkiv.iwujiang.cc` 当前无 A 记录 | 在域名服务商添加 A 记录指向 `120.76.43.51`，等待生效 |
| HTTPS 证书 | 未签发 | DNS 生效后通过 Certbot 签发，并验证自动续期 |
| 生产 `.env` | 不存在（仓库仅有 `.env.example`） | 创建 `/opt/arkiv/.env`，权限 `root:arkiv 640`（见 4.2），使用强密码与 `COOKIE_SECURE=true`；启用 OSS 时补全 OSS 变量，真实密钥只存服务器 `.env` |
| 运行用户与权限 | 当前仓库属主为 root（root 已有 GitHub SSH 密钥），无专用运行用户 | 创建系统用户 `arkiv` 仅用于运行服务；`/opt/arkiv/data` 归属 `arkiv`，代码目录保持 root 持有可读；`.env` 设为 `root:arkiv 640` |
| 应用构建产物与依赖 | 无 `node_modules` / `dist` | 执行 `npm ci`、`npm run db:generate`、`npm run db:migrate`、`npm run build` |
| OSS 控制台与凭据 | 见 `docs/OSS-PREPARATION.md`（Bucket、自定义域名/HTTPS、CORS、RAM 用户/角色、生命周期等；以控制台实际状态为准） | 2026-12-24 已确认：角色最小 `oss:GetObject` 已补充并真实预览/下载复验、CORS 已含本地 3000 源；上线前仍需核对：生命周期规则已保存、曾暴露 AccessKey 已轮换且 CSV 已清理、证书到期提醒与预算提醒已设置；详见 13.1 |
| systemd 服务单元 | 无 `arkiv.service` | 按第 4 章创建并启用 |
| 备份与监控 | 无 | 按第 7/8 章创建备份脚本、systemd timer、监控与演练；OSS 对象数据需额外保护 |
| 可选加固 | 无 fail2ban、无 Nginx 登录限流 | 可选安装；公网环境建议启用 Nginx 登录接口限流 |

> 说明：以上为 2026-12-17 的服务器盘点记录，2026-12-24 的 TODO 9.8 文档更新未重新核查服务器。仓库截至 2026-12-24 已包含阶段 0–8 的 OSS 双存储实现与迁移 `20261224030000_add_oss_storage_support`；`docs/OSS-PREPARATION.md` 记录了 OSS 控制台前期准备；服务器实际部署目录、代码提交、数据库迁移与线上状态请以现场 `git -C /opt/arkiv log -1`、`npm run db:status`、`/api/health` 为准。
>
> 应用监听 `0.0.0.0:3000`（代码未提供 `HOST` 配置项），因此**必须**通过云安全组 + UFW 阻断公网对 3000 的访问，只允许 Nginx 经本机回环访问。部署后要主动从外部验证 `http://120.76.43.51:3000` 不可达。
> 另外，Git 拉取、`npm ci`、数据库迁移与构建均以 `root` 身份在 `/opt/arkiv` 下执行（复用 root 的 GitHub SSH 配置，不需要给 `arkiv` 用户配置 SSH Key）；systemd 运行时才切换到 `arkiv` 用户。不要 `chown -R arkiv:arkiv /opt/arkiv`，否则 root 后续 `git pull` 可能遇到仓库属主不一致（`dubious ownership`）。

### 1.3 部署前需在云控制台 / 域名服务商完成的事项

1. **确认公网 IP**：在阿里云 ECS 控制台确认实例固定公网 IP / EIP 为 `120.76.43.51`；若为按量实例且使用动态公网 IP，建议绑定 EIP，避免重启后 IP 变化导致 DNS 失效。
2. **安全组入方向规则**：
   - `22/tcp`：仅允许你的管理 IP（或公司出口 IP），不要长期 `0.0.0.0/0`；
   - `80/tcp`：允许 `0.0.0.0/0`（Certbot HTTP-01 校验与 HTTP→HTTPS 跳转）；
   - `443/tcp`：允许 `0.0.0.0/0`（HTTPS）；
   - **不要放行** `3000/tcp`、`3306/tcp`、`33060/tcp`。
   - 出方向默认全部允许即可（需要访问 npm registry、GitHub、Let's Encrypt）。
3. **DNS 解析**：在主域名 `iwujiang.cc` 的 DNS 服务商处新增记录：
   - 类型：`A`
   - 主机记录：`arkiv`
   - 记录值：`120.76.43.51`
   - TTL：`600`（首次验证可临时 60–120 秒，稳定后 600）
   - 如未启用 IPv6，不要添加 `AAAA` 记录。
   - 主域名已备案的情况下，同一主域名下的子域名通常可继承备案；上线前请在阿里云/接入商处确认 `arkiv.iwujiang.cc` 的备案接入状态与内容合规要求。
4. **邮箱**：准备一个可接收证书通知的邮箱，用于 `certbot` 注册账号（不强依赖收信，但建议填写真实邮箱）。
5. **OSS 控制台与网络（启用 OSS 时）**：按 `docs/OSS-PREPARATION.md` 完成并核对 Bucket（私有、阻止公共访问开启、版本控制关闭）、自定义域名 `oss.iwujiang.cc` 与 HTTPS 证书托管（当前证书 `cert-aia78` 到期 **2027-03-22 23:59**，续期见 13.1）、Bucket CORS（来源含 `https://arkiv.iwujiang.cc`、`http://localhost:5173`、`http://127.0.0.1:5173`、`http://localhost:3000`、`http://127.0.0.1:3000`；2026-12-24 已补充 3000 源并预检通过）、生命周期规则（7 天清理未完成分片碎片、不删除正常文件）、RAM 用户 `arkiv-oss-app` 与角色 `arkiv-oss-upload-role` 权限（角色已含最小 `oss:GetObject` 并完成真实预览/下载复验，见 13.1）。服务器出方向需能访问 STS 与 OSS API：生产同地域 ECS 使用内网 Endpoint（`OSS_USE_INTERNAL_ENDPOINT=true`），安全组出方向默认放行或至少放行对应 HTTPS 出站；浏览器直连 `oss.iwujiang.cc` 不依赖 ECS 带宽。

---

## 2. 部署前系统准备

> 以下命令均以 `root` 执行（登录服务器后 `whoami` 为 `root`）。请不要直接使用仓库的 `scripts/init-mysql.sql` 初始化生产库（它包含本地开发用弱密码、`arkiv_test` 库和 `*.*` 权限）。

### 2.1 设置时区与确认时间同步

应用与数据库统一使用 UTC，日志中时间为 UTC 属于预期；前端按浏览器本地时区展示。

```bash
timedatectl set-timezone UTC
timedatectl status
# 确认时间同步服务正常（当前服务器已有 chronyd）
chronyc tracking 2>/dev/null || true
```

### 2.2 创建 Swap（1.7 GiB 内存必须）

```bash
swapon --show
fallocate -l 2G /swapfile
chmod 600 /swapfile
mkswap /swapfile
swapon /swapfile
grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
cat >/etc/sysctl.d/99-arkiv-swap.conf <<'EOF'
vm.swappiness=10
EOF
sysctl --system
free -h
```

预期：`Swap: 2.0Gi` 左右。

### 2.3 安装系统软件（MySQL、Nginx、Certbot、UFW 等）

```bash
apt-get update
DEBIAN_FRONTEND=noninteractive apt-get install -y \
  mysql-server nginx certbot python3-certbot-nginx ufw rsync \
  ca-certificates curl gnupg lsb-release
mysql --version     # 预期 8.0.x
nginx -v            # 预期 1.18.x
certbot --version   # 预期 1.21.x
```

可选（推荐用于诊断）：

```bash
apt-get install -y dnsutils jq
```

> 不要安装 Docker / Docker Compose / SQLite；不要用 snap 替换系统 Node.js（当前 `/usr/bin/node` v24.24.0 已满足要求）。

### 2.4 配置防火墙 UFW（先放行 SSH，避免锁死）

```bash
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw default deny incoming
ufw default allow outgoing
ufw enable
ufw status verbose
```

说明：
- 执行 `ufw enable` 前确认 22 端口已放行；
- 云安全组与 UFW 是两层防护，二者都要配置；
- 不要放行 3000 / 3306；
- 如需限制 SSH 来源 IP，优先在云安全组限制，UFW 规则也要同步。

---

## 3. MySQL 8.0 配置与初始化

### 3.1 启动 MySQL 并确认监听地址

```bash
systemctl enable --now mysql
systemctl status mysql --no-pager
ss -lntp | grep -E ':(3306|33060)\b'
```

Ubuntu 22.04 默认 root 用户通过 `auth_socket` 本地免密登录：`mysql` 直接执行即可（不要给 root 设置弱密码；如需密码登录另行加固）。

### 3.2 生产配置（监听本机、UTC、字符集、内存限制）

创建 `/etc/mysql/mysql.conf.d/arkiv.cnf`：

```ini
[mysqld]
# 仅监听本机，禁止公网访问
bind-address = 127.0.0.1
mysqlx-bind-address = 127.0.0.1

# 字符集与排序规则（与 Prisma 迁移保持一致）
character-set-server = utf8mb4
collation-server = utf8mb4_0900_ai_ci

# 统一 UTC，避免 CURRENT_TIMESTAMP / 连接时区受系统时区影响
default-time-zone = '+00:00'

# 小内存服务器保守配置（1.7 GiB RAM）
innodb_buffer_pool_size = 256M
max_connections = 50

# 保留 7 天 binlog 并限制单文件大小，防止磁盘被日志占满；
# 若不需要按时间点恢复，可改为 skip-log-bin（需重启 MySQL）
max_binlog_size = 100M
binlog_expire_logs_seconds = 604800
```

> 说明：`binlog_expire_logs_seconds` 需要 MySQL 8.0；Ubuntu 22.04 仓库为 8.0.46，满足要求。

重启并验证：

```bash
systemctl restart mysql
systemctl status mysql --no-pager
mysql -e "SELECT @@version, @@bind_address, @@time_zone, @@character_set_server, @@collation_server;"
```

### 3.3 创建生产数据库与最小权限账号

先为应用账号生成高强度密码（**只用 hex 字符，避免 `DATABASE_URL` 中 `@ : / #` 等需要 URL 编码的字符**），并保存在当前 shell 变量与密码管理器中：

```bash
ARKIV_DB_PASSWORD="$(openssl rand -hex 24)"
echo "arkiv 数据库密码（请立即保存）：${ARKIV_DB_PASSWORD}"
```

创建数据库与最小权限账号（下面 heredoc 使用未加引号的 `SQL` 以展开 `${ARKIV_DB_PASSWORD}`；SQL 内没有反引号等 shell 特殊字符，密码为 hex 无需转义）：

```bash
mysql <<SQL
SET PERSIST time_zone = '+00:00';

CREATE DATABASE IF NOT EXISTS arkiv
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_0900_ai_ci;

CREATE USER IF NOT EXISTS 'arkiv'@'127.0.0.1' IDENTIFIED BY '${ARKIV_DB_PASSWORD}';

-- 仅授予 arkiv 库所需的 DML + DDL 权限（Prisma migrate deploy 需要建表/改表/索引）；
-- 不授予 *.*、GRANT OPTION，也不创建测试库。
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, DROP, INDEX, REFERENCES
  ON arkiv.* TO 'arkiv'@'127.0.0.1';

FLUSH PRIVILEGES;
SQL
```

> 如果当前 shell 已经切换/断开，`ARKIV_DB_PASSWORD` 变量会丢失，请直接使用你保存的密码替换后续命令中的 `${ARKIV_DB_PASSWORD}` / `<ARKIV_DB_PASSWORD>`。

验证应用账号可连接：

```bash
MYSQL_PWD="${ARKIV_DB_PASSWORD}" mysql -h 127.0.0.1 -P 3306 -u arkiv arkiv \
  -e "SELECT 1 AS ok, DATABASE() AS db, @@session.time_zone AS tz, @@collation_database AS coll;"
```

预期：`ok=1`、`db=arkiv`、`tz=+00:00`、`coll=utf8mb4_0900_ai_ci`。

> 生产环境不创建 `arkiv_test`；不需要给 `arkiv` 账号 `*.*` 权限或 `CREATE/DROP` 全库权限。后续若执行 `prisma migrate dev` 需要 shadow database，请只在开发机或临时授权下操作，生产只执行 `npm run db:migrate`（`prisma migrate deploy`）。

---

## 4. 应用部署

### 4.1 创建运行用户并准备数据目录权限

```bash
# 创建系统用户（仅用于 systemd 运行服务，不可登录 shell）
# home 设为 /var/lib/arkiv，避免缓存污染代码目录
id -u arkiv >/dev/null 2>&1 || useradd --system --create-home --home-dir /var/lib/arkiv --shell /usr/sbin/nologin arkiv

# 代码目录保持 root:root（755/644 默认权限），arkiv 用户需可读可执行；仅数据目录归 arkiv 可写
mkdir -p /opt/arkiv/data
chown -R arkiv:arkiv /opt/arkiv/data
chmod 750 /opt/arkiv/data
```

> 说明：`root` 拥有 `/opt/arkiv` 仓库与 root 的 GitHub SSH 密钥，负责 Git 拉取、安装依赖、迁移与构建；`arkiv` 只用于 systemd 运行进程，并对 `/opt/arkiv/data` 有写权限。请确认应用构建产物与 `.env` 对 `arkiv` 可读（默认 `umask 022` 下即满足：目录 755、文件 644；`.env` 按下节设为 `root:arkiv 640`）。

### 4.2 创建生产环境变量文件 `/opt/arkiv/.env`

```bash
cd /opt/arkiv
cp .env.example .env
chown root:arkiv .env
chmod 640 .env
```

编辑 `/opt/arkiv/.env`（**不要提交到 Git**），生产建议内容如下：

```ini
NODE_ENV=production
PORT=3000
LOG_LEVEL=info

# 使用 127.0.0.1 强制走 TCP；密码与第 3.3 步一致
DATABASE_URL="mysql://arkiv:<ARKIV_DB_PASSWORD>@127.0.0.1:3306/arkiv"
DB_POOL_SIZE=10

# 使用绝对路径，避免相对路径歧义
DATA_DIR=/opt/arkiv/data

MAX_FILE_SIZE=10737418240
CHUNK_SIZE=5242880
UPLOAD_MAX_FILES=3
UPLOAD_CHUNK_CONCURRENCY=3
UPLOAD_CHUNK_RETRY=3

AUTH_SESSION_TTL_DAYS=7
# 生产 HTTPS 必须为 true；若通过 HTTP 访问会无法登录
COOKIE_SECURE=true

UPLOAD_SESSION_TTL_DAYS=7
CLEANUP_CRON="0 * * * *"
MERGE_STALE_MINUTES=30
PAGE_SIZE=20

# ===== 阿里云 OSS（本地 / OSS 双存储；不启用 OSS 时可暂留空，默认存储模式 LOCAL）=====
# 真实 AccessKey/Secret/Role ARN 只写服务器 .env，下方为占位符，不要提交仓库、写入文档或发到聊天工具
OSS_REGION=oss-cn-shenzhen
OSS_BUCKET=arkiv-files-prod-7k2m
OSS_ENDPOINT=https://oss-cn-shenzhen.aliyuncs.com
# 生产 ECS 与 Bucket 同地域：服务端 API 使用内网 Endpoint
OSS_INTERNAL_ENDPOINT=https://oss-cn-shenzhen-internal.aliyuncs.com
OSS_USE_INTERNAL_ENDPOINT=true
# 浏览器直传与签名回退使用的自定义域名（HTTPS，不带结尾 /；不得改为 CDN 域名）
OSS_CUSTOM_DOMAIN=https://oss.iwujiang.cc
# 预览/下载签名 URL 与 302 跳转使用的 CDN 加速域名（可选；HTTPS origin，不带结尾 /、路径、查询或认证信息）
# 留空或未配置时回退 OSS_CUSTOM_DOMAIN；仅影响预览/下载读取，不影响浏览器直传
OSS_CDN_DOMAIN=https://cdn.iwujiang.cc
# 以下三项为真实敏感值占位，仅在服务器 .env 填写真实值：
# - RAM 用户 arkiv-oss-app 的 AccessKey（服务端 OSS 操作与 STS AssumeRole）
# - OSS_ROLE_ARN 为角色 arkiv-oss-upload-role 的 ARN，如 acs:ram::<账号ID>:role/arkiv-oss-upload-role
OSS_ACCESS_KEY_ID=<RAM 用户 arkiv-oss-app 的 AccessKey ID>
OSS_ACCESS_KEY_SECRET=<RAM 用户 arkiv-oss-app 的 AccessKey Secret>
OSS_ROLE_ARN=acs:ram::<账号ID>:role/arkiv-oss-upload-role
# 生产必须使用 arkiv/（NODE_ENV=production 时校验强制）；本地开发使用 dev/，两者必须隔离
OSS_UPLOAD_PREFIX=arkiv/
# STS 临时凭证有效期（秒，900–3600，不超过角色最大会话 1 小时）
OSS_STS_DURATION_SECONDS=3600
# 预览/下载签名 URL 有效期（秒，60–86400；实际不超过临时凭证到期时间）
OSS_SIGNED_URL_TTL_SECONDS=3600
```

注意：
- 应用优先读取根目录 `.env`，不要额外创建 `server/.env`；文件内不要加多余空格/引号（`DATABASE_URL` 可保留引号）。
- **权限统一为 `root:arkiv` `640`**：systemd 服务以 `User=arkiv`、`Group=arkiv` 运行，由 group `arkiv` 读取 `.env`；root 负责编辑与 Git/构建，其他用户不可读。不要设为 `644`；不要设为 root 所有的 `600`（`arkiv` 服务用户将无法读取并导致启动失败）。仅在单用户本地开发环境中，`.env` 归属当前用户时可使用 `600`。备份脚本复制 `env.backup` 后显式 `chmod 600`，为 root 600（见 7.2），同样属于最高敏感级。
- **修改 `.env` 的流程（以 root 操作）**：
  ```bash
  # 1. 先留一份仅 root 可读的备份
  install -m 600 /opt/arkiv/.env "/root/arkiv-env.backup.$(date -u +%Y%m%dT%H%M%SZ)"
  # 2. 编辑 /opt/arkiv/.env（不要在命令行/日志中回显密钥）
  # 3. 保持属主、属组与权限
  chown root:arkiv /opt/arkiv/.env && chmod 640 /opt/arkiv/.env
  # 4. 确认服务用户可读
  runuser -u arkiv -- test -r /opt/arkiv/.env && echo "arkiv can read .env"
  # 5. 重启并检查健康状态
  systemctl restart arkiv
  curl -fsS http://127.0.0.1:3000/api/health | python3 -m json.tool
  ```
  修改 `.env` 后需要重启 `arkiv` 生效，不需要重新构建（若只改 OSS 变量）；涉及 OSS 配置变更后，建议由超级管理员在「系统设置 → 存储设置」点击「测试 OSS 连接」，并做一次真实上传/预览/下载验证。若配置改错导致 OSS 模式不可用：应用仍会启动，`/api/health` 返回 503 且 `storage.ready=false`（不会调用远端 OSS）；可修正 `.env` 后重启，或登录后在设置页切回「本地磁盘」。回滚时用备份恢复 `.env`（保持 `root:arkiv 640`）并重启。
- **OSS 变量校验**：`NODE_ENV=production` 时 `OSS_UPLOAD_PREFIX` 必须为 `arkiv/`；`OSS_USE_INTERNAL_ENDPOINT=true` 时 `OSS_INTERNAL_ENDPOINT` 必填且合法；`OSS_ENDPOINT` 仍需配置合法（即使使用内网 Endpoint）；`OSS_CUSTOM_DOMAIN` 必须为 HTTPS 且不带结尾 `/`；`OSS_CDN_DOMAIN` 可选，配置时必须为 HTTPS origin 且不带结尾 `/`、路径、查询或认证信息，留空/未配置回退 `OSS_CUSTOM_DOMAIN`，非法时作为 OSS 配置 issue 使 OSS 模式不就绪（应用仍启动）。校验错误只输出变量名与规则，不回显配置值/密钥。本地开发 `.env` 使用 `OSS_UPLOAD_PREFIX=dev/` 与 `OSS_USE_INTERNAL_ENDPOINT=false`（真实密钥只写本地 `.env`，勿提交）。
- **OSS 角色权限是独立前置**：`.env` 中的 `OSS_ROLE_ARN` 与 RAM 角色权限需在阿里云控制台配置；即使连接测试成功，真实预览/下载仍需角色具备最小 `oss:GetObject`（2026-12-24 已在 `arkiv-oss-upload-policy` 补充并完成真实预览/下载复验，见 13.1、13.5）。
- `MAX_FILE_SIZE`、`CHUNK_SIZE` 等限制在前端通过 `/api/config/public` 获取，修改后重启即可生效；若修改 `CHUNK_SIZE`，需同步调大 Nginx `client_max_body_size`（见第 5 章）。OSS 模式浏览器直传不经过 Nginx，其分片限制由服务端按 OSS 规则校验（1–10000 片、单 Part 100KB–5GB、非末尾分片 ≥100KB，超限返回 `OSS_PART_LIMIT_EXCEEDED`）。

### 4.3 安装依赖、生成 Prisma Client、迁移数据库、构建

```bash
# 确认 Swap 已生效，避免构建 OOM
free -h

cd /opt/arkiv
npm ci
npm run db:generate
npm run db:migrate
npm run build
```

逐项确认：

- `npm ci`：按 `package-lock.json` 精确安装依赖（包括 server/web workspaces）；不要使用 `npm install` 以免改动锁文件。
- `npm run db:generate`：生成 Prisma Client（构建 TypeScript 前需要）。
- `npm run db:migrate`：执行 `prisma migrate deploy`，在 `arkiv` 空库创建 `users`、`auth_sessions`、`files`、`upload_sessions`、`upload_chunks`、`system_settings`、`storage_deletion_tasks`、`setup_state` 等表（另含 `_prisma_migrations`）；包含双存储迁移 `20261224030000_add_oss_storage_support`，已有本地文件/会话自动归属 `storage_type=LOCAL`，不重写已有数据；幂等，可重复执行。
- `npm run build`：生成 `server/dist` 与 `web/dist`。首次在 1.7 GiB 内存机器上构建耗时可能较长；如出现 OOM，先确认 Swap 生效，关闭无关进程，或加 `NODE_OPTIONS=--max-old-space-size=1024` 后重试。

验证迁移状态与构建产物：

```bash
chmod -R a+rX /opt/arkiv/server/dist /opt/arkiv/web/dist
cd /opt/arkiv && npm run db:status
ls -la /opt/arkiv/server/dist/main.js /opt/arkiv/web/dist/index.html
```

> 首次部署不要执行测试（`npm run test` 会连接 `arkiv_test` 测试库，生产环境没有该库，且会消耗内存/时间）。代码质量检查在开发机或 CI 完成即可。

### 4.4 创建 systemd 服务

创建 `/etc/systemd/system/arkiv.service`：

```ini
[Unit]
Description=arkiv document resource management system
After=network-online.target mysql.service
Wants=network-online.target
Requires=mysql.service

[Service]
Type=simple
User=arkiv
Group=arkiv
WorkingDirectory=/opt/arkiv
Environment=NODE_ENV=production
ExecStart=/usr/bin/node /opt/arkiv/server/dist/main.js
Restart=on-failure
RestartSec=5
TimeoutStopSec=30
KillSignal=SIGTERM
LimitNOFILE=65536
StandardOutput=journal
StandardError=journal
SyslogIdentifier=arkiv

# 基础安全加固：代码目录只读，仅数据目录可写
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/opt/arkiv/data

[Install]
WantedBy=multi-user.target
```

> 说明：应用自身通过根 `.env` 加载配置，因此不在 systemd 里重复写 `EnvironmentFile`（避免带引号的值解析差异）；`Environment=NODE_ENV=production` 仅作为兜底。
> `ProtectSystem=strict` 会把 `/opt/arkiv` 设为只读，`ReadWritePaths=/opt/arkiv/data` 是应用唯一需要写入的目录；日志走 stdout/stderr 由 journald 接管，临时合并文件也位于 `DATA_DIR/tmp`。

启动并设置开机自启：

```bash
systemctl daemon-reload
systemctl enable --now arkiv
systemctl status arkiv --no-pager
journalctl -u arkiv -n 100 --no-pager
```

验证本机健康检查与端口监听：

```bash
curl -fsS http://127.0.0.1:3000/api/health | python3 -m json.tool
curl -fsS http://127.0.0.1:3000/api/config/public | python3 -m json.tool
ss -lntp | grep -E ':(80|443|3306|3000)\b'
```

预期：
- `arkiv` 为 `active (running)`；
- `/api/health` 返回 200，`status: "ok"`、`checks.database: "ok"`、`checks.storage: "ok"`，并带顶层非敏感存储状态 `storage: { mode: "LOCAL" | "OSS", ready: true }`；示例（LOCAL 就绪）：
  ```json
  {"status":"ok","checks":{"database":"ok","storage":"ok"},"storage":{"mode":"LOCAL","ready":true},"timestamp":"2026-12-24T00:00:00.000Z"}
  ```
  `checks.storage` 检查本地 `DATA_DIR` 可写（即使当前模式为 OSS，本地目录仍用于本地文件与临时文件）；`storage.mode/ready` 读取 MySQL 当前模式与内存配置校验结果，**不调用远端 OSS/STS**。若当前模式为 OSS 且 OSS 配置不完整/非法，启动日志会输出醒目的脱敏 error（只列变量名/规则），应用仍启动，`/api/health` 返回 503 且 `storage.ready=false`；此时可修正 `.env` 或登录后切回 LOCAL。
- Node 监听 `0.0.0.0:3000`，MySQL 仅监听 `127.0.0.1:3306`；
- 此时尚未配置 Nginx，浏览器暂时还不能通过域名访问。

---

## 5. 域名解析、Nginx 与 HTTPS

### 5.1 配置 DNS 并验证

在域名服务商处添加 `arkiv.iwujiang.cc` 的 A 记录指向 `120.76.43.51` 后，在服务器上验证：

```bash
# 安装 dnsutils 后可用 dig；否则用 getent
dig +short arkiv.iwujiang.cc A
# 或者
getent ahosts arkiv.iwujiang.cc
```

预期解析出 `120.76.43.51`。若未生效，等待 TTL 后重试，并检查是否误加了 AAAA 或代理记录。

> 先确认 DNS 生效、云安全组与 UFW 已放行 80/443，再执行 Certbot，否则 HTTP-01 校验会失败。

### 5.2 准备 Nginx 代理公共片段

创建 `/etc/nginx/snippets/arkiv-proxy.conf`：

```nginx
proxy_pass http://127.0.0.1:3000;
proxy_http_version 1.1;

proxy_set_header Host $host;
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
proxy_set_header X-Forwarded-Proto $scheme;
proxy_set_header X-Forwarded-Host $host;
proxy_set_header Connection "";

# 分片上传单请求默认 5MB（JSON 接口上限 2MB）；
# 若调整 CHUNK_SIZE，client_max_body_size 至少设为 CHUNK_SIZE + 1MB
client_max_body_size 16m;
client_body_timeout 300s;

# 关键：上传/下载流式转发，避免 Nginx 落盘缓冲与超时
proxy_request_buffering off;
proxy_buffering off;

proxy_connect_timeout 10s;
proxy_read_timeout 300s;
proxy_send_timeout 300s;
send_timeout 300s;
```

说明：
- 不要在这里重复添加 `X-Frame-Options`、`X-Content-Type-Options`、`Content-Security-Policy` 等响应头，应用层已统一设置；
- `proxy_request_buffering off` 保证分片上传流式转发，不把整个分片/大文件缓冲到 Nginx 临时目录；
- `proxy_buffering off` 保证下载/视频 Range 边下边传；
- 应用侧上传分片接口无总超时（前端 `timeout: 0`），Nginx 300 秒是两次读/写之间的空闲超时，默认 5MB 分片足够；慢速网络如需可调大。

### 5.3 先配置 HTTP 站点并申请证书

创建 `/etc/nginx/sites-available/arkiv`（第一阶段 HTTP 配置，含 ACME 校验和反向代理）：

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name arkiv.iwujiang.cc;

    # Certbot HTTP-01 校验目录
    location ^~ /.well-known/acme-challenge/ {
        root /var/www/certbot;
        default_type text/plain;
    }

    location / {
        include /etc/nginx/snippets/arkiv-proxy.conf;
    }
}
```

启用站点并准备 ACME 目录：

```bash
mkdir -p /var/www/certbot
chown -R www-data:www-data /var/www/certbot
rm -f /etc/nginx/sites-enabled/default
ln -sf /etc/nginx/sites-available/arkiv /etc/nginx/sites-enabled/arkiv
nginx -t
systemctl reload nginx
```

确认 HTTP 可访问（此时还是 HTTP，可用于验证 Nginx 代理和后端）：

```bash
curl -fsS http://arkiv.iwujiang.cc/api/health
```

申请 Let's Encrypt 证书（将 `<ADMIN_EMAIL>` 替换为你的邮箱）：

```bash
certbot certonly --webroot -w /var/www/certbot \
  -d arkiv.iwujiang.cc \
  --email <ADMIN_EMAIL> \
  --agree-tos --no-eff-email \
  --deploy-hook "systemctl reload nginx"
```

成功后证书位于 `/etc/letsencrypt/live/arkiv.iwujiang.cc/`。

> 如果 HTTP-01 校验失败：
> - 检查 DNS 是否已解析到 `120.76.43.51`；
> - 检查云安全组与 UFW 是否放行 80；
> - 检查 Nginx 是否运行、`/var/www/certbot` 是否可被访问；
> - 部分网络环境对 Let's Encrypt 校验不稳定时，可改用支持 DNS-01 的客户端（如 `acme.sh` 配合阿里云 DNS API）或使用阿里云 SSL 证书，并在 Nginx 中配置对应证书路径。

### 5.4 切换为最终 HTTPS 配置

用以下最终配置替换 `/etc/nginx/sites-available/arkiv`（保留 ACME 校验位置用于续期）：

```nginx
# HTTP：仅保留 ACME 校验，其余 301 跳转 HTTPS
server {
    listen 80;
    listen [::]:80;
    server_name arkiv.iwujiang.cc;

    location ^~ /.well-known/acme-challenge/ {
        root /var/www/certbot;
        default_type text/plain;
    }

    location / {
        return 301 https://$host$request_uri;
    }
}

# HTTPS：TLS 终止 + 反向代理
server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name arkiv.iwujiang.cc;

    ssl_certificate     /etc/letsencrypt/live/arkiv.iwujiang.cc/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/arkiv.iwujiang.cc/privkey.pem;

    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_prefer_server_ciphers off;
    ssl_session_cache shared:SSL:10m;
    ssl_session_timeout 1d;

    server_tokens off;

    # 确认 HTTPS 稳定后再启用 HSTS（启用后浏览器会记住只走 HTTPS）
    # add_header Strict-Transport-Security "max-age=31536000" always;

    location / {
        include /etc/nginx/snippets/arkiv-proxy.conf;
    }
}
```

重新加载并验证：

```bash
nginx -t
systemctl reload nginx
curl -I http://arkiv.iwujiang.cc
curl -fsS https://arkiv.iwujiang.cc/api/health | python3 -m json.tool
curl -I https://arkiv.iwujiang.cc
```

预期：
- `http://arkiv.iwujiang.cc` 返回 `301`，`Location: https://arkiv.iwujiang.cc/...`；
- `https://arkiv.iwujiang.cc/api/health` 返回 200；
- 证书链有效，无浏览器安全警告。

### 5.5 可选但推荐的登录接口限流

应用本身按需求未实现登录失败锁定/验证码/限流，公网部署建议用 Nginx 对登录接口做基础限流（只限制 `/api/auth/login`，不影响上传/下载）：

创建 `/etc/nginx/conf.d/arkiv-rate-limit.conf`：

```nginx
limit_req_zone $binary_remote_addr zone=arkiv_login:10m rate=10r/m;
limit_req_status 429;
```

在 HTTPS `server` 块内、`location /` 之前增加：

```nginx
    location = /api/auth/login {
        limit_req zone=arkiv_login burst=5 nodelay;
        include /etc/nginx/snippets/arkiv-proxy.conf;
    }
```

执行 `nginx -t && systemctl reload nginx`。参数说明：`10r/m` 表示每 IP 每分钟 10 次、`burst=5` 允许短时突发 5 次；若多人共用同一出口 IP 导致误伤，可调整为 `30r/m` 或关闭此可选项。

### 5.6 验证证书自动续期

```bash
systemctl status certbot.timer --no-pager
systemctl list-timers | grep certbot
certbot renew --dry-run
```

说明：Certbot 包会安装并启用 `certbot.timer`（每日两次检查续期）；申请时使用的 `--deploy-hook "systemctl reload nginx"` 会保存到 `/etc/letsencrypt/renewal/arkiv.iwujiang.cc.conf`，续期成功后自动重载 Nginx。建议每月抽查证书到期时间：

```bash
openssl s_client -connect arkiv.iwujiang.cc:443 -servername arkiv.iwujiang.cc </dev/null 2>/dev/null \
  | openssl x509 -noout -subject -issuer -dates
```

### 5.7 OSS 文件流量、Nginx 与 CDN

- **OSS 文件体流量不经过 ECS / Nginx**：OSS 模式下浏览器分片 `PUT UploadPart` 直达 `https://oss.iwujiang.cc`（`OSS_CUSTOM_DOMAIN`，不经过 CDN）；预览使用服务端签发的短期签名 URL（Host 为 `OSS_CDN_DOMAIN ?? OSS_CUSTOM_DOMAIN`，当前 `https://cdn.iwujiang.cc`）经 CDN 回源 OSS；下载由 `/api/files/:id/download` 返回 `302` 到生效签名域名签名 URL；这些大流量请求均不经过 `arkiv.iwujiang.cc` / Nginx / Node。
- **唯一小流量例外**：SVG 在线预览由服务端 `GET /api/files/:id/content` 从 OSS 流式代理返回，并附加与本地一致的 `CSP sandbox`、`X-Content-Type-Options: nosniff` 等安全头、支持 Range；该路径继续走现有 Nginx 反向代理配置（`proxy_buffering off`、300s 超时已适用），不需要额外规则。
- 因此**不要为 OSS 文件流量增加 Nginx 代理、缓冲、大 body 或额外 `location` 配置**；现有 `arkiv-proxy.conf` 由 `location /` 引入反代整个应用（`/api` 与前端 SPA，含本地上传/下载、SVG 代理、设置与签名接口）保持现状即可。`client_max_body_size` 只需覆盖本地分片上传大小（默认 16m 已足够），OSS 直传不受其限制。
- 浏览器与 OSS 之间的 HTTPS 证书、CORS 由 OSS 控制台侧管理（`oss.iwujiang.cc` 的证书托管与 Bucket CORS），CDN 域名证书在 CDN 控制台管理（`cdn.iwujiang.cc` 当前 `cert-3jzxf`，到期 2027-03-29），与 Nginx 的 `arkiv.iwujiang.cc` Certbot 证书相互独立；三者都要在到期前续期/检查（见 8.2 与 13.1/13.7）。
- **CDN 已开启并仅用于预览/下载读取**：加速域名 `cdn.iwujiang.cc`，源站为 OSS 源站 HTTPS/443，Range 回源开启，缓存规则 `/*` 0 秒不缓存，忽略参数=否且保留回源参数=是，私有 Bucket 回源关闭/未授权，CDN URL 鉴权关闭，压缩/页面优化关闭；CORS 透传 OSS Bucket CORS（不重复添加、不写死 `*`）。**不要修改 `oss.iwujiang.cc` 的 CNAME/证书托管/Bucket CORS**；不开启公共读前缀、不修改 Bucket 为公共读。控制台操作与验收见 `docs/CDN-ACCELERATION.md`。签名 URL 有效期由 `OSS_SIGNED_URL_TTL_SECONDS` 与 STS 临时凭证有效期共同限制。

---

## 6. 首次初始化与上线验收

### 6.1 首次初始化超级管理员（部署后立即执行）

1. 浏览器打开 <https://arkiv.iwujiang.cc/>，首次访问会自动跳转到 `/setup`。
2. 创建超级管理员：使用强密码（长度至少 6 位，建议 16 位以上随机密码），保存到团队密码管理器；不要使用 `arkiv_dev_password` 等示例密码。
3. 提交后自动登录进入文件管理页。此时 `/api/setup/status` 应返回 `{"initialized":true}`，重复调用初始化接口会返回 409，入口永久关闭。
4. 若部署后发现 `/setup` 已被初始化但不是你操作的，应立即检查访问日志并重置管理员账号/恢复备份（见排障章节）。

> 安全提示：**不要在未初始化的状态下把域名公开很久**；完成 DNS/HTTPS 后应第一时间完成初始化。也可以在初始化完成前临时只允许自己 IP 访问 80/443，初始化后再放开。

### 6.2 功能验收清单

在 HTTPS 域名下逐项验证（建议用无痕窗口防止旧 Cookie 干扰）：

- [ ] `https://arkiv.iwujiang.cc` 打开正常，浏览器地址栏为有效 HTTPS 锁标识；访问 `http://` 自动跳转 `https://`。
- [ ] `/api/health` 返回 200，`database`、`storage` 均正常。
- [ ] 未登录访问 `/api/files` 与任意文件 `/api/files/:id/content`、`/download` 返回 401。
- [ ] 登录成功后，浏览器开发者工具确认 Cookie `arkiv_session` 带有 `HttpOnly`、`Secure`、`SameSite=Lax`。
- [ ] 上传小文件成功并出现在列表；刷新后仍存在。
- [ ] 上传一个大于 5MB 的文件（触发多分片），观察进度、取消后重传、断点续传（刷新页面重新选择同一文件只补缺失分片）正常。
- [ ] PDF/图片/音视频可在线预览；视频可拖动进度（Range）；其他类型展示下载入口。
- [ ] 下载得到的文件内容、大小与中文文件名与原文件一致。
- [ ] 删除文件有二次确认；删除后列表/搜索消失，原链接 404，磁盘文件被清理。
- [ ] 创建子管理员、停用/启用、重置密码、删除子管理员流程正常；删除后其上传文件仍保留。
- [ ] `systemctl restart arkiv` 后登录状态（未过期）或重新登录、文件列表、已上传文件仍保留；未完成上传会话可继续。
- [ ] 从服务器外部验证 `http://120.76.43.51:3000/api/health` 与 `http://120.76.43.51:3306` 不可访问（超时/拒绝）。
- [ ] `/setup` 已关闭：匿名访问 `/setup` 跳转登录；`/api/setup/status` 显示已初始化。
- [ ] **OSS 设置与权限**：超级管理员打开「系统设置 → 存储设置」（`/settings/storage`），OSS 快照仅显示非敏感字段与 AccessKey 是否已配置；子管理员无入口且调用设置接口返回 403；「测试 OSS 连接」成功（失败时展示脱敏原因）；切换 OSS 有二次确认，切回「本地磁盘」始终允许且无需 OSS 校验；重启后模式保持。
- [ ] **OSS 直传与闭环**（启用 OSS 时）：切换 OSS 后上传单/多分片文件，浏览器 Network 中 `PUT` 分片直达 `https://oss.iwujiang.cc` 并带 STS 临时凭证与 `x-oss-security-token`，分片字节不经过 `/api`；暂停/继续、刷新重选、服务重启续传仅补缺失分片；0 字节上传、同名自动重命名、重复 complete 幂等正常。
- [ ] **OSS 预览与下载**：图片 / PDF（翻页/缩放/Range）/ 视频（拖动进度）/ 音频可预览，Office/压缩包显示信息卡与下载入口；SVG 走服务端 `/content` 代理并带 `CSP sandbox`/`nosniff`、支持 Range；下载得到原内容与大小并保留中文文件名；`/download` 为 302 到签名 URL（不经 ECS 文件流）；未登录访问返回 401。角色 `arkiv-oss-upload-role` 已于 2026-12-24 补充最小 `oss:GetObject` 并完成复验；若 `/signed-url` 200 但 OSS 返回 403 `AccessDenied`，先检查策略是否误删 `oss:GetObject`、签名 URL 是否过期（`Request has expired`）或对象是否存在。
- [ ] **OSS 删除与清理**：删除后列表/搜索立即消失、详情/预览/下载立即 404、OSS 控制台对象被删除；临时 OSS 故障时删除接口仍 204 且待办任务可重试；取消/过期会话 `AbortMultipartUpload` 生效；日志中清理统计正常且无密钥/签名 URL。
- [ ] **OSS 健康状态与容错**：OSS 模式配置完整时 `/api/health` 为 200 且 `storage.mode=OSS, ready=true`；人为缺失/非法 OSS 变量重启后应用仍启动、健康检查 503 且 `ready=false`、新 OSS 上传初始化返回 503 `STORAGE_NOT_CONFIGURED`（不降级本地），管理员可切回 LOCAL 并恢复上传。

---

## 7. 备份与恢复

### 7.1 备份原则

需要备份的几部分必须来自**同一时间点**：

1. **MySQL 数据库 `arkiv`**（账号、文件元数据含 `storage_type`、上传会话、分片记录、系统设置 `storage.mode`、OSS 删除待办、Prisma 迁移记录）；
2. **数据目录 `/opt/arkiv/data`**（本地模式的 `files/` 原始文件、`chunks/` 分片、`tmp/` 临时合并文件；OSS 模式下仍保存本地文件与运行临时数据）；
3. **`/opt/arkiv/.env`**（含数据库密码与 OSS `OSS_ACCESS_KEY_ID`/`OSS_ACCESS_KEY_SECRET`/`OSS_ROLE_ARN`，最高敏感级，必须与备份一起加密/限制权限保存）；
4. **OSS Bucket 中的对象数据**（生产前缀 `arkiv/` 下的已上传文件体）：应用备份脚本**不会**复制 OSS 对象，必须按 OSS 侧方案单独保护/备份（例如 Bucket 跨区域复制、定期同步到备份 Bucket/异地、或经确认的 OSS 快照/版本策略），并尽量与数据库备份时间点对齐；否则仅恢复数据库会出现「文件记录存在但 OSS 对象缺失」或反之；
5. **OSS 控制台配置**（Bucket 名称/地域、自定义域名与证书、CORS、生命周期、RAM 用户/角色策略）：按 `docs/OSS-PREPARATION.md` 与第 13 章记录；真实密钥只保存在安全位置，不写入文档/仓库。

仅备份数据库或仅备份磁盘文件都无法完整恢复；使用 OSS 时还必须保证 MySQL 元数据与 OSS 对象数据一致。备份必须保留离线/异机副本（本机备份无法防止磁盘或 ECS 实例故障）；阿里云 ECS 可同时开启自动快照策略作为第二层保障。

### 7.2 备份脚本（冷备份，保证数据库与文件一致）

> 该方案在备份期间短暂停止应用，保证数据库 dump 与 `data/` 文件严格一致；内网内部系统通常每天凌晨执行一次即可。若停机窗口不可接受，可改用云盘快照（应用一致性需评估），或安排业务低峰执行。

创建 `/usr/local/sbin/arkiv-backup`：

```bash
cat >/usr/local/sbin/arkiv-backup <<'EOF'
#!/usr/bin/env bash
# arkiv 冷备份：停止应用 -> 导出 MySQL + 复制 DATA_DIR + 备份 .env -> 重启应用
set -euo pipefail
umask 077

BACKUP_ROOT="/var/backups/arkiv"
KEEP_DAYS=7
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DEST="${BACKUP_ROOT}/${STAMP}"
SERVICE_STOPPED=0

mkdir -p "${BACKUP_ROOT}"

restart_service() {
  if [ "${SERVICE_STOPPED}" = "1" ]; then
    systemctl start arkiv || true
  fi
}
trap restart_service EXIT

echo "[$(date -u +%FT%TZ)] arkiv backup start -> ${DEST}"
mkdir -p "${DEST}"

# 1. 停止应用，保证数据库与文件快照一致
systemctl stop arkiv
SERVICE_STOPPED=1

# 2. 导出数据库（root 通过 auth_socket 本地连接）
mysqldump --single-transaction --quick --routines --triggers \
  --default-character-set=utf8mb4 arkiv | gzip -c > "${DEST}/arkiv.sql.gz"

# 3. 复制数据目录（保留权限与大小；目录中可能包含正在使用的文件，但此时应用已停止）
rsync -a --numeric-ids /opt/arkiv/data/ "${DEST}/data/"

# 4. 备份环境变量（敏感，仅 root 可读；cp -a 会保留源文件 640，需显式收紧为 600）
cp -a /opt/arkiv/.env "${DEST}/env.backup"
chmod 600 "${DEST}/env.backup"

# 5. 基本完整性校验
gzip -t "${DEST}/arkiv.sql.gz"
test -f "${DEST}/env.backup"
test -d "${DEST}/data/files"

echo "[$(date -u +%FT%TZ)] arkiv backup done: $(du -sh "${DEST}" | awk '{print $1}')"

# 6. 仅保留最近 KEEP_DAYS 份（按时间倒序删除旧的）
ls -1dt "${BACKUP_ROOT}"/*/ 2>/dev/null | tail -n +$((KEEP_DAYS + 1)) | xargs -r rm -rf --
EOF
chmod 700 /usr/local/sbin/arkiv-backup
chown root:root /usr/local/sbin/arkiv-backup
```

创建 systemd 服务与定时器：

```bash
cat >/etc/systemd/system/arkiv-backup.service <<'EOF'
[Unit]
Description=arkiv cold backup (MySQL + data dir + env)
After=mysql.service
Requires=mysql.service

[Service]
Type=oneshot
ExecStart=/usr/local/sbin/arkiv-backup
Nice=10
IOSchedulingClass=best-effort
IOSchedulingPriority=7
EOF

cat >/etc/systemd/system/arkiv-backup.timer <<'EOF'
[Unit]
Description=Run arkiv backup daily

[Timer]
# 服务器已设置为 UTC 时区，此处表示每天 UTC 03:30（北京时间 11:30）
# 如需按北京时间凌晨执行，可保持系统 UTC 并改为 OnCalendar=*-*-* 19:30:00
OnCalendar=*-*-* 03:30:00
Persistent=true
RandomizedDelaySec=300

[Install]
WantedBy=timers.target
EOF

systemctl daemon-reload
systemctl enable --now arkiv-backup.timer
systemctl list-timers | grep arkiv-backup
```

手动执行一次并确认成功：

```bash
systemctl start arkiv-backup.service
journalctl -u arkiv-backup -n 50 --no-pager
ls -lah /var/backups/arkiv/
systemctl is-active arkiv
curl -fsS http://127.0.0.1:3000/api/health
```

说明：
- 备份目录 `/var/backups/arkiv` 默认仅 root 可访问（`umask 077`，目录权限建议 `chmod 700 /var/backups/arkiv`）；备份脚本在 `cp -a` 后显式执行 `chmod 600 "${DEST}/env.backup"`，因此 `env.backup` 为 root 600（`cp -a` 本身会保留 `.env` 的 `640`，不能仅依赖 `umask 077`）；
- 备份包含 `.env`（数据库密码与 OSS AccessKey/Secret），**不要**把该目录同步到公开网盘或放入代码仓库；恢复 `.env` 时保持 `root:arkiv 640`（见 4.2）；
- **OSS 对象不在本地备份脚本内**：使用 OSS 时请另行配置 OSS 对象数据保护（见 7.1 第 4 项），并定期演练数据库 + 本地 `data/` + OSS 对象三者一致性恢复；恢复旧数据库备份不会恢复自备份时间点之后已在 OSS 删除的对象；
- 备份完成后应用自动重启；如备份脚本异常退出，`trap` 也会尝试启动应用，但仍需通过 `systemctl is-active arkiv` 检查；
- 脚本中 `ls -1dt` 仅匹配时间戳目录，建议配合日志确认保留数量符合预期。

### 7.3 异机 / 离线备份

本机备份与源数据在同一块磁盘上，磁盘损坏或 ECS 故障会同时丢失。至少采取以下一种措施：

1. **阿里云 ECS 自动快照**：在云控制台为系统盘配置自动快照策略（例如每天一次、保留 7 份），用于整机快速恢复；
2. **异机/对象存储备份**：将 `/var/backups/arkiv/<STAMP>/` 同步到另一台服务器或阿里云 OSS（建议开启服务端加密、生命周期与访问控制），例如：
   ```bash
   rsync -a --delete /var/backups/arkiv/ backup@<other-host>:/data/backups/arkiv/
   ```
   或在备份脚本末尾调用 `ossutil cp -r`（需先在服务器配置 OSS 凭证并限制权限）；
3. **恢复演练**：至少每季度用最近一次备份在临时环境/临时库恢复验证一次，确认数据库 dump 可导入、文件可下载。

### 7.4 恢复流程

**恢复前先再次备份当前状态**（即使当前已故障，也尽量保留现场数据），然后执行：

```bash
# 1. 停止应用，避免恢复过程中有写入
systemctl stop arkiv

# 2. 恢复数据库（先确认要恢复的备份时间戳）
STAMP=20261217T033000Z   # 替换为 /var/backups/arkiv/ 下的实际目录名
mysql -e "DROP DATABASE IF EXISTS arkiv; CREATE DATABASE arkiv CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;"
gunzip -c "/var/backups/arkiv/${STAMP}/arkiv.sql.gz" | mysql arkiv

# 3. 恢复数据目录（使用同一时间戳的备份，保持一致）
rsync -a --delete --numeric-ids "/var/backups/arkiv/${STAMP}/data/" /opt/arkiv/data/
chown -R arkiv:arkiv /opt/arkiv/data
chmod 750 /opt/arkiv/data

# 4. 如需要，恢复环境变量（或确认当前 .env 正确）
# cp -a "/var/backups/arkiv/${STAMP}/env.backup" /opt/arkiv/.env
# chown root:arkiv /opt/arkiv/.env && chmod 640 /opt/arkiv/.env

# 5. 启动并验证
systemctl start arkiv
systemctl status arkiv --no-pager
curl -fsS http://127.0.0.1:3000/api/health | python3 -m json.tool
```

恢复后核对：
- 数据库表与 `_prisma_migrations` 存在；
- `cd /opt/arkiv && npm run db:status` 显示 up to date；
- 登录、文件列表、下载、上传会话与备份时间点一致；
- 若恢复的是旧版本代码对应的备份，请先恢复对应代码版本再启动，避免 schema 不匹配；
- **使用 OSS 时**：数据库恢复后核对 `files`（`storage_type=OSS`）记录与 OSS 对象一致性（抽查预览/下载或日志）；检查 `storage_deletion_tasks` 是否有待重试删除任务（启动后清理任务会继续处理，若不想恢复后删除对象，先备份并评估这些待办）；确认 `system_settings.storage.mode` 与恢复后的 `.env` OSS 配置一致；OSS 对象数据需从对应的 OSS 侧备份/副本恢复，本地 `data/` 与数据库无法恢复已删除的 OSS 对象；
- 恢复 `.env` 时保持 `root:arkiv 640`，并在恢复后由超级管理员在设置页点击「测试 OSS 连接」并验证真实上传/预览/下载。

---

## 8. 日常运维

### 8.1 服务与日志

```bash
# 服务状态与开机自启
systemctl status arkiv mysql nginx --no-pager
systemctl is-enabled arkiv mysql nginx

# 应用日志（JSON 结构化日志，包含 requestId/耗时/状态码；不含密码/Cookie/令牌）
journalctl -u arkiv -f
journalctl -u arkiv --since "1 hour ago" --no-pager
journalctl -u arkiv -p err --since today --no-pager

# 系统日志、Nginx 日志、备份日志
journalctl -u nginx --since today --no-pager
tail -f /var/log/nginx/access.log
tail -f /var/log/nginx/error.log
journalctl -u arkiv-backup -n 50 --no-pager
```

- 应用日志输出到 stdout/stderr，由 `journald` 收集；建议限制 journald 占用（如 `/etc/systemd/journald.conf` 设置 `SystemMaxUse=500M` 后 `systemctl restart systemd-journald`），避免长期占满系统盘。
- Nginx 日志由系统 `logrotate` 管理，无需额外配置。
- 日志中不会打印密码、Cookie、令牌、分片请求体；如发现异常日志包含敏感信息，请按安全事件处理并及时轮换相关凭证。

### 8.2 健康检查与监控建议

```bash
# 本机与公网健康检查
curl -fsS http://127.0.0.1:3000/api/health | python3 -m json.tool
curl -fsS https://arkiv.iwujiang.cc/api/health | python3 -m json.tool

# 资源与磁盘
free -h
df -h / /opt/arkiv /var/backups
du -sh /opt/arkiv/data /var/backups/arkiv /var/lib/mysql
```

建议配置监控/告警（阿里云云监控或 Uptime Kuma 等）：
- HTTP 探测 `https://arkiv.iwujiang.cc/api/health`，期望 200，周期 1–5 分钟；注意返回 503 也可能是当前模式为 OSS 但配置不完整/非法（响应体 `storage.mode/ready` 可见），需结合日志与设置页处理；健康检查**不调用远端 OSS/STS**，因此 OSS 网络故障不会直接使其变为 503（但上传/预览/下载会失败，需另查 OSS 侧监控与错误日志）；
- 系统盘使用率 > 80% 告警（本地文件 + 备份 + MySQL binlog 都在同一块 40 GB 盘上；OSS 模式文件体不占系统盘，但本地文件、备份与日志仍占用）；
- 内存使用率、Swap 使用率告警；
- 证书到期提醒（两类证书分别管理）：
  - `arkiv.iwujiang.cc`：Let's Encrypt，`certbot.timer` 自动续期，到期前 14 天提醒并每月检查 `certbot renew --dry-run`；
  - `oss.iwujiang.cc`：OSS 免费证书（90 天，当前 `cert-aia78` 到期 **2027-03-22 23:59**），到期前按 `docs/OSS-PREPARATION.md` 5.5 重新申请并在 OSS 控制台完成证书托管；建议设置 **2027-02-20 开始申请新证书**、**2027-03-15 前完成新证书托管** 两次提醒，并用 `openssl s_client -connect oss.iwujiang.cc:443 -servername oss.iwujiang.cc </dev/null 2>/dev/null | openssl x509 -noout -subject -issuer -dates` 抽查；
- OSS 侧：阿里云费用/预算提醒、Bucket 用量与请求费用、清理任务失败日志（`journalctl -u arkiv | grep -i cleanup`）、生命周期规则执行状态（7 天未完成碎片清理）；按 `docs/OSS-PREPARATION.md` 8.5 的节奏评估 AccessKey 轮换；
- 应用服务进程存活检查（`systemctl is-active arkiv` / 进程端口 3000）。

磁盘容量规划提示：本地模式单文件上限默认 10 GB，系统盘仅 40 GB，且备份也会占用额外空间；OSS 模式下文件体保存在 Bucket，不占用 `DATA_DIR`，但本地文件、临时文件、数据库、备份与日志仍需磁盘空间。实际使用中应监控 `DATA_DIR` 与 Bucket 用量，必要时扩容数据盘或调整 `MAX_FILE_SIZE`；不要删除数据库文件或未确认的 `data/files` 文件来腾空间。

### 8.3 定期维护清单

| 频率 | 操作 |
| --- | --- |
| 每日 | 检查 `/api/health`（含 `storage.mode/ready`）、`systemctl is-active arkiv mysql nginx`、磁盘剩余空间、备份任务是否成功；查看错误日志与清理任务异常 |
| 每周 | 查看 `journalctl -u arkiv -p err`；确认备份保留数量；抽查磁盘与数据库大小；启用 OSS 时抽查清理任务统计与删除待办是否持续减少 |
| 每月 | `apt-get update && apt-get upgrade`（先看更新内容，避开业务高峰）；`certbot renew --dry-run`；检查 `oss.iwujiang.cc` 证书到期日与 OSS 证书托管状态（到期前按 OSS-PREPARATION 5.5 续期）；核对 OSS 用量/费用与预算提醒；检查 Nginx/系统日志；验证异机备份同步；查看 `npm audit` 报告 |
| 每季度 | 做一次备份恢复演练（恢复库、本地数据与 OSS 对象一致性验证到临时位置）；检查管理员账号与权限；复核安全组/UFW 规则；复核 Bucket 私有/阻止公共访问/版本控制关闭、CORS 来源、生命周期规则与 RAM 用户/角色权限（含 `oss:GetObject` 最小范围）；按需轮换 AccessKey（OSS-PREPARATION 8.5） |
| 变更时 | 升级前先手动备份（含 `.env` 与数据库）；涉及数据库迁移必须保留升级前备份；改动 `.env` 保持 `root:arkiv 640` 并重启；涉及 OSS 配置/权限时在设置页测试连接并做真实上传/预览/下载验证；上线后执行验收清单 |

### 8.4 管理员与安全维护

- 超级管理员不可删除/停用；日常使用子管理员账号，仅在需要管理账号时使用超级管理员。
- 通过系统界面修改密码；若怀疑泄露，立即在界面重置密码/停用账号（服务端会话即时失效）。
- `/opt/arkiv/.env` 权限统一保持 `root:arkiv 640`（root 可写、服务用户组 `arkiv` 只读、其他用户不可读；不要设为 root 600 或 644）；备份中的 `env.backup` 为 root 600。不要把 `.env`、数据库密码、OSS AccessKey/Secret、GitHub 私钥提交到仓库或发到聊天工具/截图。
- 数据库密码轮换流程：
  ```bash
  NEW_PW="$(openssl rand -hex 24)"
  mysql -e "ALTER USER 'arkiv'@'127.0.0.1' IDENTIFIED BY '${NEW_PW}'; FLUSH PRIVILEGES;"
  # 更新 /opt/arkiv/.env 中 DATABASE_URL 的密码（hex 无需 URL 编码），保持 root:arkiv 640
  systemctl restart arkiv
  curl -fsS http://127.0.0.1:3000/api/health
  ```
- **OSS AccessKey 轮换/泄露处置**（按 `docs/OSS-PREPARATION.md` 8.5，仅在阿里云 RAM 控制台与服务器 `.env` 操作，需用户授权执行）：
  1. 在 RAM 控制台为 `arkiv-oss-app` 禁用旧 AccessKey（若已泄露优先禁用），创建新 AccessKey，记录新密钥到安全位置/密码管理器；
  2. 先更新本地开发 `.env`，再更新服务器 `/opt/arkiv/.env` 的 `OSS_ACCESS_KEY_ID` / `OSS_ACCESS_KEY_SECRET`（保持 `root:arkiv 640`），重启 `arkiv`；
  3. 在设置页测试 OSS 连接并做一次真实上传/预览/下载验证新 AK 生效、旧 AK 返回无效；
  4. 彻底删除旧 AccessKey（含回收站彻底删除），并删除含明文密钥的创建结果 CSV（不要提交 Git 或放入共享目录）；不要打印或记录新密钥。
- **OSS 权限与最小权限**：RAM 用户 `arkiv-oss-app` 仅保留服务端所需对象操作（`PutObject`/`GetObject`/`DeleteObject`/`AbortMultipartUpload`/`ListParts`）、Bucket 级 `ListMultipartUploads` 与限定到 `arkiv-oss-upload-role` 的 `sts:AssumeRole`；不授予 `ListObjects`/`ListBuckets`/Bucket 管理权限。RAM 角色 `arkiv-oss-upload-role` 需 `PutObject`/`GetObject`/`AbortMultipartUpload`/`ListParts`（2026-12-24 已为 `arkiv-oss-upload-policy` 补充 `oss:GetObject` 并完成真实预览/下载复验）；本地 `dev/` 与生产 `arkiv/` 共用 Bucket/角色时资源保持 `acs:oss:*:*:arkiv-files-prod-7k2m/*`（如拆分独立生产角色/Bucket 才收紧到 `arkiv/*`）；不授予 `DeleteObject`/`ListObjects`/`ListBuckets`/Bucket 管理权限。上传 Session Policy 仍仅 `oss:PutObject`，签名 URL Session Policy 仅单对象 `oss:GetObject`；两处限制不可放宽。
- **OSS 传输安全默认值**：Bucket 保持私有、阻止公共访问开启、版本控制关闭；CORS 来源精确列出生产与所需本地开发 Origin（当前含 `https://arkiv.iwujiang.cc`、`http://localhost:5173`、`http://127.0.0.1:5173`、`http://localhost:3000`、`http://127.0.0.1:3000`；不要用 `*`）；不开启公共读前缀；`OSS_UPLOAD_PREFIX=arkiv/` 与本地 `dev/` 隔离；服务端生产使用内网 Endpoint；浏览器直传始终使用 `https://oss.iwujiang.cc`（`OSS_CUSTOM_DOMAIN`），预览/下载签名使用 `OSS_CDN_DOMAIN ?? OSS_CUSTOM_DOMAIN`（当前 `https://cdn.iwujiang.cc`），均不使用 Bucket 默认 `*.aliyuncs.com` 域名；CDN 必须 0 秒不缓存、完整保留 query、Range 回源、私有 Bucket 回源关闭、CDN URL 鉴权关闭。
- **连接测试的边界**：设置页「测试 OSS 连接」校验配置完整性、调用 900 秒 STS `AssumeRole`（验证角色可扮演与 Session Policy 合法），并使用服务端 RAM 用户凭据在配置前缀 `__arkiv_connection_test__/<uuid>` 下执行写入/读取/删除探针（成功或失败均在 `finally` 尽力删除）。探针不验证角色的 `oss:GetObject` 与浏览器直传；角色 `oss:GetObject` 与真实预览/下载已于 2026-12-24 单独复验通过，切换 OSS 后仍须做真实上传/预览/下载验证，测试连接不能替代真实业务验收。
- SSH 加固（建议）：在确认密钥登录可用后，将 `/etc/ssh/sshd_config` 中 `PasswordAuthentication no`、`PermitRootLogin prohibit-password`（或按团队规范使用普通用户 + sudo），修改前保留一个已登录会话防止锁死，改完 `sshd -t && systemctl reload ssh`。
- 可选安装 `fail2ban` 防 SSH 爆破；Nginx 登录限流见 5.5。
- 公网端口审核：`ss -lntp` 应只看到 22、80、443（以及本机回环的 3306、3000）；云安全组只放行 22/80/443。
- 需求范围提示：系统未实现操作日志/审计日志、验证码、登录失败锁定、找回密码等；公网运维需通过强密码、HTTPS、Nginx 限流与日志监控弥补，不要擅自扩展功能超出需求范围。

### 8.5 日志与数据清理

应用内置 `@nestjs/schedule` 清理任务，默认每小时（UTC，`CLEANUP_CRON="0 * * * *"`）执行，无需手工维护；单飞执行、步骤失败隔离、批量/分页限制并输出脱敏统计：
- 本地链路（保持原行为，不扫描 OSS）：过期未完成本地会话 → `EXPIRED`，清理分片记录与磁盘分片/临时合并文件；卡住的本地 `MERGING` 会话恢复；超过 `UPLOAD_SESSION_TTL_DAYS`（默认 7 天）的已结束本地会话记录清理；磁盘孤儿分片目录、超过 `MERGE_STALE_MINUTES`（默认 30 分钟）的临时文件清理；过期登录会话清理。
- OSS 链路：
  - 过期 `ACTIVE` OSS 会话 → `EXPIRED`、清理分片记录并调用 `AbortMultipartUpload`；失败保留 `uploadId`/对象键由后续清理重试；已结束但仍需 abort 的会话记录延后删除直到成功或无需 abort；
  - 待删除 OSS 文件任务（`storage_deletion_tasks`）：重试 `DeleteObject`，成功移除待办、失败按退避更新重试时间与脱敏 `last_error`；文件删除时数据库记录已立即删除；
  - 孤儿未完成分片上传任务：按配置前缀分页调用 `ListMultipartUploads`，对早于 `UPLOAD_SESSION_TTL_DAYS` 且无对应 `ACTIVE`/`MERGING` 会话 `uploadId` 的任务执行 `AbortMultipartUpload`（单次限量，不调用 `ListObjects`/`ListBuckets`，不触碰前缀外对象）；
  - 卡住的 OSS `MERGING` 会话恢复（超过 `MERGE_STALE_MINUTES`，启动时与清理任务均可触发，幂等且与正常完成互斥）：对象存在且无文件记录 → 复用校验/落库（不重复合并）；对象存在且已有文件 → 补全会话 `COMPLETED`；对象不存在且 `uploadId` 仍有效 → 回退 `ACTIVE`；对象不存在且 `uploadId` 无效 → 标记 `EXPIRED`/`FAILED` 并清理分片记录。
- Bucket 生命周期规则「7 天清理未完成分片碎片、不删除正常文件」是兜底，**不替代**应用清理；上线前需在 OSS 控制台确认该规则已保存且文件执行策略为不启用（见 13.1）。
- 如怀疑清理异常，可查看一天内的 `arkiv` 日志中 cleanup 相关统计（含每步成功/失败计数与耗时）；不要手动删除 `data/chunks`、`data/tmp`、数据库 `upload_sessions`/`upload_chunks` 中的活跃记录，也不要手动删除 OSS `arkiv/` 下对象或清理 `storage_deletion_tasks` 待办。

---

## 9. 版本升级与回滚

### 9.1 标准升级流程（建议业务低峰，短暂停机）

```bash
# 1. 先做一次冷备份（也会停/启服务）；或至少确保最近一次备份成功
systemctl start arkiv-backup.service
journalctl -u arkiv-backup -n 20 --no-pager

# 2. 记录当前版本/提交，检查工作区干净（使用 root 的 GitHub SSH 配置）
git -C /opt/arkiv status --short --branch
git -C /opt/arkiv log -1 --oneline

# 3. 拉取代码（仅快进，避免产生合并提交；root 执行）
git -C /opt/arkiv fetch --prune origin
git -C /opt/arkiv pull --ff-only origin main

# 4. 停机后安装依赖、生成 Client、迁移、构建（避免构建期间静态资源不一致）
systemctl stop arkiv
cd /opt/arkiv
npm ci
npm run db:generate
npm run db:migrate
npm run build
chmod -R a+rX /opt/arkiv/server/dist /opt/arkiv/web/dist

# 5. 如本次升级涉及 OSS 变量变更：按 4.2 编辑 /opt/arkiv/.env（保持 root:arkiv 640），再启动
# 6. 启动并验收
systemctl start arkiv
systemctl status arkiv --no-pager
journalctl -u arkiv -n 50 --no-pager
curl -fsS http://127.0.0.1:3000/api/health | python3 -m json.tool
curl -fsS https://arkiv.iwujiang.cc/api/health | python3 -m json.tool
```

升级后按第 6.2 节做核心功能抽检（登录、列表、上传小文件、预览/下载、删除）；如启用 OSS，另核对 `/api/health` 的 `storage.mode/ready`，由超级管理员在 `/settings/storage` 点击「测试 OSS 连接」，并做一次 OSS 小文件直传、预览/下载与删除。数据库迁移（含 `20261224030000_add_oss_storage_support`）是前向的，升级前必须先备份。

### 9.2 回滚

- **代码回滚**：切回上一个已知良好的 commit/tag，重新 `npm ci && npm run db:generate && npm run build` 后重启；`/opt/arkiv/.env` 如需回退用 root 备份恢复并保持 `root:arkiv 640`；
- **数据库回滚**：Prisma 迁移是前向的，没有自动回滚。如果新版本执行了不兼容迁移，必须使用升级前的冷备份按 7.4 恢复整个数据库与 `data/`（二者同一时间点），再回滚代码并启动；
- **OSS 相关注意**：
  - 回滚代码到不支持 OSS 的旧版本（如 MVP 版本）时，数据库中 `storage_type=OSS` 的文件记录、`system_settings.storage.mode`、`storage_deletion_tasks` 等新表/字段不会被旧版本处理；旧版本无法预览/下载/删除 OSS 文件，且不会执行 OSS 清理任务。回滚前应确认业务可接受，或保持新版本/通过设置页先切回 LOCAL（已有 OSS 文件仍需新版本访问）；
  - 不要在回滚/停用 OSS 期间手动删除 Bucket 中 `arkiv/` 下对象或数据库待办；对象与待删除/待 abort 任务在升级回新版本后由清理任务继续处理；
  - 回滚代码与数据库后仍保留 OSS 配置时，需确认 `storage.mode` 与 `.env` 一致并在恢复后验证 OSS 上传/预览/下载。
- 因此**任何含数据库迁移的升级前必须确认备份成功**（使用 OSS 时同时确认 OSS 对象保护方案）；不要只回滚代码而保留新 schema，除非确认迁移向后兼容。

---

## 10. 常见故障排查

| 现象 | 可能原因 | 排查与处理 |
| --- | --- | --- |
| 浏览器无法打开域名 / DNS 解析失败 | A 记录未生效、记录值错误、域名状态异常 | `dig +short arkiv.iwujiang.cc` / `getent ahosts`；检查云 DNS 控制台；确认主域名备案接入 |
| 502 Bad Gateway | `arkiv` 服务未运行、启动自检失败、端口不是 3000 | `systemctl status arkiv`；`journalctl -u arkiv -n 100`；`curl http://127.0.0.1:3000/api/health`；检查 `.env` 的 `PORT` |
| 启动日志提示「数据库连接失败」 | MySQL 未启动、`.env` 连接串/密码错误、账号主机不对 | `systemctl status mysql`；用 3.3 的 `MYSQL_PWD=... mysql -h 127.0.0.1 -u arkiv arkiv` 验证；确认账号为 `'arkiv'@'127.0.0.1'` |
| 启动日志提示「数据库尚未初始化或迁移不完整」 | 未执行迁移或迁移失败 | `cd /opt/arkiv && npm run db:migrate`，查看迁移错误（常见为权限不足，检查 GRANT） |
| 启动日志提示 DATA_DIR 不可写 | `/opt/arkiv/data` 权限/属主不对，或 systemd `ReadWritePaths` 配置缺失 | `chown -R arkiv:arkiv /opt/arkiv/data`；检查 `arkiv.service` 的 `ReadWritePaths=/opt/arkiv/data` |
| 上传返回 413 Request Entity Too Large | Nginx `client_max_body_size` 小于分片大小 | 调整 `/etc/nginx/snippets/arkiv-proxy.conf` 中 `client_max_body_size`（至少 `CHUNK_SIZE + 1MB`），`nginx -t && systemctl reload nginx` |
| 上传卡住/大文件失败/超时 | Nginx 缓冲或超时、云安全组/网络问题 | 确认 `proxy_request_buffering off; proxy_buffering off;` 与 300s 超时；查看 Nginx error.log；检查浏览器网络与磁盘空间 |
| 登录成功后立刻跳回登录页 / 一直 401 | 通过 HTTP 访问但 `COOKIE_SECURE=true`；系统时间错误；Cookie 被代理改写 | 必须使用 `https://arkiv.iwujiang.cc`；`timedatectl` 确认时间同步；检查浏览器 Cookie 是否带 `Secure; HttpOnly; SameSite=Lax`；Nginx 保留 `Host` 头 |
| 上传成功但预览/下载 404 或文件缺失 | `DATA_DIR` 被误删/改路径、恢复备份不一致、磁盘故障 | 检查 `/opt/arkiv/.env` 的 `DATA_DIR` 与 `/opt/arkiv/data/files/`；查看应用日志「文件记录存在但磁盘文件缺失」；从同一时间点备份恢复 |
| 磁盘占满 | 上传文件增长、备份未清理、MySQL binlog/日志增长、journald 增长 | `df -h`、`du -sh /opt/arkiv/data/* /var/backups/arkiv /var/lib/mysql /var/log/journal`；确认备份保留策略；清理旧备份；必要时扩容云盘 |
| 构建被杀 / OOM | 1.7 GiB 内存无 Swap，Node 构建峰值内存不足 | 确认 `free -h` 有 2G Swap；关闭其他进程；重试 `npm run build`；仍不足可临时加 Swap 或使用 CI 构建产物 |
| `apt` 安装 MySQL 后 3306 公网可连 | 只监听了 127.0.0.1 但安全组/UFW 未生效或配置被覆盖 | 检查 `/etc/mysql/mysql.conf.d/arkiv.cnf` 的 `bind-address`；`ss -lntp \| grep 3306`；检查云安全组与 `ufw status` |
| Certbot 申请/续期失败 | DNS 未生效、80/443 被安全组或 UFW 拦截、Nginx 未运行、网络到 Let's Encrypt 不稳定 | 检查 `dig`、`curl http://arkiv.iwujiang.cc/.well-known/acme-challenge/...`、Nginx 日志；确认安全组 80 放行；必要时改用 DNS-01 或阿里云证书 |
| `nginx -t` 报错 | 配置语法错误、证书文件不存在、站点软链冲突 | 根据输出修正；确认先申请证书再启用 443 配置；`/etc/nginx/sites-enabled/default` 已删除 |
| 清理任务报错 / 磁盘残留分片 | 权限问题、孤儿目录、任务异常 | 查看 `journalctl -u arkiv` 中 cleanup 统计/错误；确认 `arkiv` 对 `DATA_DIR` 可写；不要手工删除活跃上传会话文件 |
| `/api/health` 返回 503 且 `storage.mode=OSS, ready=false` | 当前存储模式为 OSS 但 `.env` 中 OSS 必填项缺失或格式/范围/条件非法（如启用内网却缺 `OSS_INTERNAL_ENDPOINT`、生产前缀不是 `arkiv/`、自定义域名非 HTTPS） | 查看启动日志/`journalctl -u arkiv` 中只含变量名与规则的错误，或登录超管在 `/settings/storage` 查看缺失变量与规则；修正 `.env`（保持 `root:arkiv 640`）后 `systemctl restart arkiv`，或由超管切回 LOCAL；应用仍可启动与登录是预期行为；健康检查不调用远端 OSS |
| OSS 模式新上传初始化返回 503 `STORAGE_NOT_CONFIGURED` | 当前模式为 OSS 但 OSS 配置不完整/非法；不会自动降级本地 | 同上一行修复配置或切回 LOCAL；已存在的进行中会话仍按原 `storageType` 续传（若 OSS 配置不可用续传会明确报错） |
| 浏览器 OSS 直传失败 / 报 CORS 或预检 403 | 页面实际 Origin 未加入 Bucket CORS；使用了 Bucket 默认域名；CORS 规则未生效/缓存 | 确认页面 Origin（协议+主机+端口）在 CORS 来源中（当前含生产 `https://arkiv.iwujiang.cc`、`http://localhost:5173`、`http://127.0.0.1:5173`、`http://localhost:3000`、`http://127.0.0.1:3000`；2026-12-24 已补充 3000 源并预检通过，未配置的其他 Origin 如 5174 返回 403）；等待最长约 15 分钟或清缓存/无痕重试；确认前端请求自定义域名 `https://oss.iwujiang.cc` |
| OSS 预览/下载 403 `AccessDenied`（`/signed-url` 已返回 200） | 签名 URL 已过期（`Request has expired`）；或对象不存在；或角色策略缺少/误删 `oss:GetObject`（2026-12-24 已补充并复验，正常配置下不应出现） | 先确认文件存在与 URL 未过期（过期后刷新/重新点击下载即可重签）；若仍 403，在阿里云 RAM 控制台核对角色 `arkiv-oss-upload-role` 绑定的 `arkiv-oss-upload-policy` 仍含 `oss:GetObject`（Resource `acs:oss:*:*:arkiv-files-prod-7k2m/*`），保持上传 Session Policy 仅 `PutObject`、签名 Session Policy 仅 `GetObject`，修正后重新获取签名 URL 验证；详见 13.1/13.5 |
| OSS 签名 URL 返回 400 `InvalidRequest`（content-type 覆盖） | 旧版本可能携带 `response-content-type`；真实 OSS 对 GET 拒绝该参数（`x-oss-ec 0017-00000902`） | 确认部署的是最新代码（签名 URL 不再携带 `response-content-type`）；对象 MIME 由上传时服务端按扩展名设置，下载依赖 `response-content-disposition=attachment` + RFC 5987 文件名，不可内联类型强制附件；不要手工恢复该参数 |
| OSS 连接测试失败（STS 或探针读写删） | `.env` 配置不完整/错误、RAM 用户缺 `sts:AssumeRole`/对象权限、角色信任策略不允许该 RAM 用户扮演、Endpoint/内网连通性、时钟偏差 | 根据设置页返回的中文提示、缺失变量名、错误码/OSS 错误码/RequestId 排查：检查 `.env` 与重启、RAM 用户 `arkiv-oss-app-policy`、角色 `arkiv-oss-upload-role` 信任策略与权限、生产内网 Endpoint 是否与 ECS 同地域、安全组出站；测试失败不会修改当前模式；注意探针读写删实际使用 RAM 用户凭据，角色 `oss:GetObject` 需另行用真实预览/下载验证 |
| OSS 删除后对象仍在 / 清理任务失败 | OSS 临时故障、RAM 用户缺 `DeleteObject`/`AbortMultipartUpload`/`ListMultipartUploads`、生命周期未保存 | 删除接口应立即 204 且列表不可见；查看 `journalctl -u arkiv` 清理统计与 `storage_deletion_tasks` 重试记录/脱敏 `last_error`；核对 `arkiv-oss-app-policy` 权限与 OSS 可达性；确认 Bucket 生命周期规则「7 天清理未完成碎片、文件执行策略不启用」已保存（见 13.1）；不要手工删除待办或对象 |
| `https://oss.iwujiang.cc` 证书过期/不受信任 | 免费 90 天证书过期，或 OSS 证书托管未生效/选错证书 | 按 `docs/OSS-PREPARATION.md` 5.5 重新申请并完成 OSS 证书托管；用 `openssl s_client` 检查 notAfter；确认 DNS/CNAME 未变；证书过期会导致直传、预览、下载全部失败 |

### 10.1 排障常用命令速查

```bash
# 服务
systemctl status arkiv mysql nginx --no-pager
systemctl restart arkiv
journalctl -u arkiv -n 100 --no-pager

# 端口与进程
ss -lntp | grep -E ':(22|80|443|3306|3000)\b'
ps -ef | grep -E 'node|mysql|nginx' | grep -v grep

# 健康检查（含 storage.mode / storage.ready）
curl -fsS http://127.0.0.1:3000/api/health
curl -fsS https://arkiv.iwujiang.cc/api/health

# OSS 自定义域名证书有效期（应覆盖 oss.iwujiang.cc）
openssl s_client -connect oss.iwujiang.cc:443 -servername oss.iwujiang.cc </dev/null 2>/dev/null \
  | openssl x509 -noout -subject -issuer -dates

# Nginx
nginx -t
systemctl reload nginx
tail -n 100 /var/log/nginx/error.log

# 数据库
mysql -e "SHOW DATABASES; SELECT USER, HOST FROM mysql.user WHERE USER='arkiv';"
MYSQL_PWD='<DB_PASSWORD>' mysql -h 127.0.0.1 -u arkiv arkiv -e "SELECT COUNT(*) FROM files;"

# 防火墙
ufw status verbose
```

---

## 11. 灾难恢复（服务器丢失/重装）

若 ECS 实例无法恢复，按以下顺序在新实例重建：

1. 准备新的 Ubuntu 22.04 ECS，确认公网 IP（如变更需更新 DNS A 记录，建议提前使用 EIP 便于迁移）；
2. 按第 2 章安装系统软件、Swap、MySQL、Nginx、Certbot、UFW；
3. 按第 3 章创建数据库与账号（密码可沿用备份中的 `.env`，或重置后同步修改）；
4. 以 root 从 GitHub 克隆仓库到 `/opt/arkiv`（需配置 root 的 GitHub SSH 密钥），创建 `arkiv` 用户并将 `/opt/arkiv/data` 归属 `arkiv`，恢复备份中的 `.env`（`root:arkiv 640`，包含数据库密码与 OSS 配置；如按 4.2 重建，OSS 真实密钥只写入服务器 `.env`），执行 `npm ci && npm run db:generate && npm run build && chmod -R a+rX server/dist web/dist`；
5. 恢复数据库与 `data/`（7.4 步骤），确认 `npm run db:status` 与迁移一致；如使用 OSS，恢复 OSS 对象数据（来自 OSS 侧保护方案）并核对数据库 `files` 记录与 Bucket 对象一致；
6. 配置 systemd、Nginx、DNS、重新签发 `arkiv.iwujiang.cc` 证书（或恢复 `/etc/letsencrypt`）；
7. **OSS 侧**（云资源不随 ECS 重建丢失）：确认 Bucket `arkiv-files-prod-7k2m`、自定义域名 `oss.iwujiang.cc`（CNAME + HTTPS 证书）、CORS、生命周期规则与 RAM 用户/角色策略仍存在且有效；若新 ECS 不在原地域，内网 Endpoint 不可用，需改为同地域或调整 `OSS_INTERNAL_ENDPOINT`/`OSS_USE_INTERNAL_ENDPOINT`（并同步 `.env`、重启）；如 ECS 公网 IP 变化只需更新 `arkiv.iwujiang.cc` 的 A 记录，`oss.iwujiang.cc` 的 CNAME 不变；
8. 按第 6 章上线验收；恢复备份定时器与监控；启用 OSS 时在设置页测试连接并验证真实上传/预览/下载。若 `oss.iwujiang.cc` 证书在故障期间过期，先按 `docs/OSS-PREPARATION.md` 5.5 续期。

恢复目标建议：RPO ≤ 24 小时（每日备份 + 可选云盘快照 + OSS 对象保护），RTO ≤ 1–2 小时（视数据量、OSS 数据量与 DNS 生效时间）。

---

## 12. 部署执行顺序速查（Checklist）

> 以下为初始部署与 OSS 上线的核对清单；截至 2026-12-24，本文档更新（TODO 9.8）**未执行**任何服务器或 OSS 控制台操作，实际完成状态请以现场核查结果勾选。OSS 细节见第 13 章。上线前逐项核对、证据与责任人/日期记录见 [docs/GO-LIVE-CHECKLIST.md](./GO-LIVE-CHECKLIST.md) 第 0–7 章；上线后验证、回滚与证书/生命周期/凭据持续提醒见同文档第 8–11 章（TODO 10.2）。

- [ ] 云控制台：确认固定公网 IP `120.76.43.51`；安全组仅放行 22/80/443；添加 DNS A 记录 `arkiv.iwujiang.cc → 120.76.43.51`
- [ ] 服务器：设置 UTC 时区；创建 2 GB Swap；`apt-get install mysql-server nginx certbot python3-certbot-nginx ufw rsync`
- [ ] 服务器：配置 UFW（22/80/443，默认拒绝入站）
- [ ] MySQL：写 `/etc/mysql/mysql.conf.d/arkiv.cnf`（127.0.0.1、UTC、utf8mb4、内存限制）；重启；创建 `arkiv` 库与 `'arkiv'@'127.0.0.1'` 最小权限账号
- [ ] 应用：创建 `arkiv` 用户（仅运行服务）；创建 `/opt/arkiv/data` 并归属 `arkiv:arkiv`（750）；代码目录保持 root 持有且可读
- [ ] 应用：创建 `/opt/arkiv/.env`（`NODE_ENV=production`、`DATABASE_URL`、`DATA_DIR=/opt/arkiv/data`、`COOKIE_SECURE=true`，`root:arkiv 640`）；启用 OSS 时补全 4.2 的 OSS 变量（`OSS_UPLOAD_PREFIX=arkiv/`、`OSS_USE_INTERNAL_ENDPOINT=true`、内网 Endpoint、自定义域名、启用 CDN 时 `OSS_CDN_DOMAIN=https://cdn.iwujiang.cc`、TTL、真实密钥仅存 `.env`）
- [ ] 应用：以 root 执行 `npm ci` → `npm run db:generate` → `npm run db:migrate` → `npm run build`，并确认 `server/dist`、`web/dist` 对 `arkiv` 可读
- [ ] systemd：创建并启用 `arkiv.service`；`/api/health` 本机 200 且含 `storage.mode/ready`（OSS 模式配置就绪时为 `OSS/true`）
- [ ] Nginx：创建代理片段与 HTTP 站点；`nginx -t`；申请 Certbot 证书；切换 HTTPS 最终配置并重载；验证 301 与 200；**不为 OSS 文件流量增加代理/缓冲配置**
- [ ] 证书：`certbot renew --dry-run` 通过；确认 `certbot.timer` 已启用
- [ ] OSS 控制台（启用 OSS 时）：确认 Bucket 私有/阻止公共访问/版本控制关闭；`oss.iwujiang.cc` CNAME 与 HTTPS 有效；CORS 含生产与本地来源（含 `http://localhost:3000`、`http://127.0.0.1:3000`，2026-12-24 已加入并预检通过）；生命周期规则「7 天清理未完成碎片、文件执行策略不启用」已保存；RAM 用户 `arkiv-oss-app` 与角色 `arkiv-oss-upload-role` 策略正确，**角色已补最小 `oss:GetObject` 并完成真实预览/下载复验（2026-12-24）**；曾暴露 AccessKey 已按 OSS-PREPARATION 8.5 轮换且含明文密钥 CSV 已删除；CDN 控制台已按 `docs/CDN-ACCELERATION.md` 配置（`cdn.iwujiang.cc`，0 秒不缓存、私有 Bucket 回源关闭、CDN 鉴权关闭、不动 `oss.iwujiang.cc`/Bucket CORS）；设置证书提醒（`oss.iwujiang.cc` 到期 2027-03-22 前按 5.5 续期、`cdn.iwujiang.cc` 到期 2027-03-29 前续期）与费用预算提醒
- [ ] 安全：安装并启用登录接口 Nginx 限流（可选推荐）；从公网确认 3000/3306 不可达
- [ ] 初始化：立即访问 `https://arkiv.iwujiang.cc/setup` 创建超级管理员；确认 `/setup` 关闭
- [ ] 验收：按 6.2 完成登录、本地上传（含大文件/断点续传）、预览、下载、删除、账号管理、重启持久化验收；启用 OSS 时另完成设置页测试连接、切换 OSS、真实直传/续传/完成/预览/下载/删除验收与切回 LOCAL 验证
- [ ] 备份：安装 `/usr/local/sbin/arkiv-backup` 与 `arkiv-backup.timer`；手动执行成功；配置异机/云快照；启用 OSS 时配置 OSS 对象数据保护；完成一次恢复演练（数据库 + 本地 data + OSS 一致性）
- [ ] 文档：更新 `README.md`、`AGENTS.md`、`TODO.md` 与 `docs/handoffs/` 交接记录（不提交 `.env`、真实密钥、`data/`、构建产物）

---

## 13. 本地 / OSS 双存储上线配置与运维清单（阶段 10，仅文档核对）

> 本章是上线前控制台/配置核对与上线后验证、回滚、证书提醒的部署侧清单；截至 2026-12-24 的文档更新**未执行**任何服务器、DNS、Nginx、systemd、生产数据库或阿里云控制台操作，实际执行须由用户授权。上线前逐项核对清单（含勾选项、核对方法、证据/责任人/日期填写位、9.9 阻塞项与 Go/No-Go）见 [docs/GO-LIVE-CHECKLIST.md](./GO-LIVE-CHECKLIST.md) 第 0–7 章；上线后验证步骤、回滚方式与证书/生命周期/凭据持续提醒的逐项核对/签署表见同文档第 8–11 章（TODO 10.2）；OSS 控制台逐步操作以 `docs/OSS-PREPARATION.md` 为准，本章与其保持一致。

### 13.1 上线前控制台与凭据前置（用户在阿里云控制台确认/操作）

| 项目 | 上线前核对/处理 | 当前注意事项 |
| --- | --- | --- |
| Bucket 基本属性 | `arkiv-files-prod-7k2m`（华南 1 深圳）、标准存储、私有、阻止公共访问开启、版本控制关闭 | 不改为公共读、不开启公共读前缀；CDN 仅用于预览/下载读取，私有 Bucket、阻止公共访问必须保持 |
| 自定义域名与 HTTPS | `oss.iwujiang.cc` 已绑定并 CNAME 生效；证书托管有效 | 当前证书 `cert-aia78`（DigiCert）到期 **2027-03-22 23:59**；到期前按 `docs/OSS-PREPARATION.md` 5.5 重新申请并覆盖托管；见 13.7 |
| CORS | 来源精确列出 `https://arkiv.iwujiang.cc`、`http://localhost:5173`、`http://127.0.0.1:5173`、`http://localhost:3000`、`http://127.0.0.1:3000`；Methods 含 GET/POST/PUT/DELETE/HEAD；Allow Headers `*`；暴露 `ETag`、`Content-Range`、`Accept-Ranges`、`Content-Length`、`Content-Disposition`、`x-oss-request-id`；`Vary: Origin` | 不使用 `*`；规则生效最长约 15 分钟，浏览器可能缓存预检；**2026-12-24 已确认 3000 源已加入并实测**：3000/5173/生产来源 OPTIONS 预检均 200，Chrome/Edge 3000 同源直传/暂停续传/预览/下载通过；未配置的 5174 返回 403；如需其他 Origin 按 OSS-PREPARATION 6.3 补充 |
| RAM 用户 `arkiv-oss-app` | 绑定 `arkiv-oss-app-policy`：对象 `PutObject`/`GetObject`/`DeleteObject`/`AbortMultipartUpload`/`ListParts`、Bucket 级 `ListMultipartUploads`、限定到 `arkiv-oss-upload-role` 的 `sts:AssumeRole` | **2026-12-24 已确认正确，无需修改**；不授予 `ListObjects`/`ListBuckets`/Bucket 管理权限；AccessKey 仅存服务器 `.env`；不得使用主账号 AK |
| RAM 角色 `arkiv-oss-upload-role` | 绑定 `arkiv-oss-upload-policy`：`oss:PutObject`、`oss:GetObject`、`oss:AbortMultipartUpload`、`oss:ListParts`；因本地 `dev/` 与生产 `arkiv/` 共用 Bucket/角色，资源保持 `acs:oss:*:*:arkiv-files-prod-7k2m/*`（如拆分独立生产角色/Bucket 才收紧到 `arkiv/*`）；信任当前云账号；最大会话 1 小时 | **2026-12-24 已补充 `oss:GetObject` 并实测通过**：真实 OSS 预览（PDF Range/翻页缩放、JPG/PNG、视频 seek、音频、SVG 服务端代理 CSP sandbox 无直链、Office/ZIP 信息卡、签名过期重试、对象缺失提示）与下载（302 自定义域名、中文重命名、Range 206、字节一致、不经 ECS、匿名 401）通过；上传 Session Policy 仍仅 `oss:PutObject`（精确到会话 objectKey），签名 URL Session Policy 仅 `oss:GetObject`（精确到单 objectKey）；不要给角色 `DeleteObject`/`ListObjects`/`ListBuckets`；不要修改或绑定 `arkiv-oss-app-policy`；后续调整策略须重新复验预览/下载 |
| 历史 AccessKey 轮换与 CSV | 若创建/录屏时曾暴露 RAM 用户 AccessKey，按 `docs/OSS-PREPARATION.md` 8.5 禁用/删除旧 AK、创建新 AK、更新本地与服务器 `.env` 并验证旧 AK 失效；删除含明文密钥的创建结果 CSV | 截至 2026-12-24 完成状态未确认，仍待用户上线前完成；不要将 CSV、`.env` 或新密钥写入仓库/聊天/截图 |
| 生命周期规则 | 确认规则 `arkiv-incomplete-multipart-cleanup` 已保存：整个 Bucket、文件执行策略「不启用」、碎片执行策略 7 天、对象标签/文件大小/排除部分对象/允许前缀重叠关闭 | 截止 2026-12-24 该规则保存状态未能由应用凭据核验，仍待用户在 OSS 控制台确认；只清 7 天以上未完成分片碎片，不删除正常文件；是应用清理的兜底 |
| CDN / 公共读 / 防盗链 | CDN 加速域名 `cdn.iwujiang.cc` 已开通，仅承接 OSS 预览/下载读取：HTTPS 证书 `cert-3jzxf`（到期 2027-03-29）、源站 HTTPS/443、Range 回源开启、缓存 `/*` 0 秒、忽略参数=否且保留回源参数=是、私有 Bucket 回源关闭/未授权、CDN URL 鉴权/防盗链/压缩/页面优化关闭；CORS 透传 OSS Bucket CORS；`oss.iwujiang.cc` 的 CNAME/证书/CORS 不动。Bucket 私有、阻止公共访问开启；不新增公开读前缀 | 2026-12-29 外部只读验证通过（DNS/证书/TLS/HTTP 301/未签名 403/CORS 预检/X-Cache MISS）；**待人工验收**：带签名 URL 的 200/Range 206/中文名/字节一致/篡改 403/删除立即失效/回退、缓存规则状态变为配置成功；详见 `docs/CDN-ACCELERATION.md` 与 `docs/GO-LIVE-CHECKLIST.md`；公开链接/防盗链属产品范围变更，先与用户确认 |

> 角色策略补充说明：当前实现生成预览/下载签名 URL 时，服务端通过 STS `AssumeRole` 获取仅限单对象 `oss:GetObject` 的临时凭证并用其签名（不接触永久 AK）。Session Policy 只能收窄、不能放大角色自身权限，因此角色 `arkiv-oss-upload-role` 必须本身具备 `oss:GetObject`；上传临时凭证的 Session Policy 仍只授予单对象 `oss:PutObject`，即使上传凭证泄露也无法读取/删除对象。**2026-12-24 已补充并验证**：`arkiv-oss-upload-policy` 已加入 `oss:GetObject`，Resource 保持 `arkiv-files-prod-7k2m/*`（完整 JSON/验收记录见 `docs/OSS-PREPARATION.md` 8.3 与 `docs/GO-LIVE-CHECKLIST.md` §2.4）；RAM 用户策略 `arkiv-oss-app-policy` 已正确、不要改动或绑定给角色。后续如再调整角色策略，必须重新获取签名 URL 并复验真实预览/下载。

### 13.2 生产 `.env` 与权限、更新流程

- 生产 `/opt/arkiv/.env` 的完整示例与 `root:arkiv 640` 权限说明见 **4.2**；核心 OSS 变量：
  - 必填：`OSS_REGION=oss-cn-shenzhen`、`OSS_BUCKET=arkiv-files-prod-7k2m`、`OSS_ENDPOINT=https://oss-cn-shenzhen.aliyuncs.com`、`OSS_CUSTOM_DOMAIN=https://oss.iwujiang.cc`、`OSS_ACCESS_KEY_ID`、`OSS_ACCESS_KEY_SECRET`、`OSS_ROLE_ARN`（真实值只写服务器 `.env`）。
  - 生产建议：`OSS_INTERNAL_ENDPOINT=https://oss-cn-shenzhen-internal.aliyuncs.com`、`OSS_USE_INTERNAL_ENDPOINT=true`、`OSS_UPLOAD_PREFIX=arkiv/`、`OSS_STS_DURATION_SECONDS=3600`、`OSS_SIGNED_URL_TTL_SECONDS=3600`；启用 CDN 时新增 `OSS_CDN_DOMAIN=https://cdn.iwujiang.cc`（可选，留空/未配置回退 `OSS_CUSTOM_DOMAIN`）。
- `NODE_ENV=production` 时 `OSS_UPLOAD_PREFIX` 强制为 `arkiv/`；`OSS_USE_INTERNAL_ENDPOINT=true` 时必须有合法 `OSS_INTERNAL_ENDPOINT`；`OSS_ENDPOINT` 仍需配置（校验必填）；`OSS_CDN_DOMAIN` 若配置必须为 HTTPS origin（不带结尾 `/`、路径、查询或认证信息），非法作为 OSS 配置 issue 并使 OSS 模式不就绪（应用仍启动）；浏览器直传始终使用 `OSS_CUSTOM_DOMAIN`，预览/下载签名 URL 与 302 使用 `OSS_CDN_DOMAIN ?? OSS_CUSTOM_DOMAIN`，不使用内网 Endpoint 或 Bucket 默认域名。
- **权限统一**：生产 `.env` 固定 `root:arkiv` `640`（systemd `User=arkiv Group=arkiv` 只读；root 编辑；其他用户不可读）；不要 root 600（服务读不到）或 644；本地单用户开发 `.env` 归当前用户时可用 600。`env.backup`（备份脚本复制后显式 `chmod 600`）为 root 600。**不要把 `.env`、AccessKey/Secret、SecurityToken、签名 URL 写入文档、日志、响应、数据库或 Git。**
- **更新流程**（详见 4.2）：root 先做 `600` 备份 → 编辑 → `chown root:arkiv && chmod 640` → `runuser -u arkiv -- test -r /opt/arkiv/.env` → `systemctl restart arkiv` → 检查 `/api/health` → 超管在 `/settings/storage` 测试连接并做真实上传/预览/下载验证；失败用备份恢复并重启。
- 仅修改 `.env` 不需要重新构建；变更 AccessKey 时按 OSS-PREPARATION 8.5 同步轮换本地/服务器 `.env` 并验证旧 AK 失效。

### 13.3 流量路径、Nginx、健康检查与设置页

- **Nginx / CDN**：OSS 文件体流量不经过 ECS / Nginx：浏览器分片直传直达 `https://oss.iwujiang.cc`；预览/下载签名 URL 与 302 跳转使用 `OSS_CDN_DOMAIN ?? OSS_CUSTOM_DOMAIN`（当前 `https://cdn.iwujiang.cc`）经 CDN 回源 OSS；现有 `arkiv-proxy.conf` 无需为 OSS/CDN 增加代理、缓冲或大 body 配置，由 `location /` 引入反代整个应用（`/api` 与前端 SPA，含本地上传/下载、设置与签名接口）以及 SVG 服务端代理（小流量例外，支持 Range 且带安全头，不经 CDN）。CDN 控制台约束见 5.7 与 `docs/CDN-ACCELERATION.md`。
- **健康检查 `GET /api/health`**（公开）：
  - 返回体：`status`（`ok`/`error`）、`checks.database`、`checks.storage`、顶层 `storage: { mode: 'LOCAL'|'OSS', ready: boolean }`、`timestamp`（ISO 8601 UTC）。
  - `checks.database` 检查 DB；`checks.storage` 检查本地 `DATA_DIR` 可写（OSS 模式下也需要）；`storage.mode` 读取 MySQL 当前模式，`storage.ready` 仅表示当前模式配置是否就绪（LOCAL 恒 true；OSS 要求必填齐全且格式合法）。**健康检查不调用远端 OSS/STS**，不返回密钥/内部错误详情。
  - 当模式为 OSS 且配置不完整/非法：HTTP 503、`status=error`、`storage.ready=false`；应用仍正常启动以便管理员登录后修复配置或切回 LOCAL。OSS 配置合法但 OSS 网络/权限故障时健康检查仍可能返回 200（不代表 OSS 连通），需结合设置页测试与业务日志判断。
- **系统设置路径与接口**：超级管理员登录后顶部导航「系统设置」→ `/settings/storage`；子管理员菜单不可见、路由被拦截、接口返回 403，未登录返回 401。
  - `GET /api/settings/storage`：当前模式、就绪检查（`complete`/`valid`/`missingVariables`/`issues` 仅变量名与规则）、非敏感快照（Region、Bucket、服务端 Endpoint 类型 `INTERNAL`/`EXTERNAL` 与实际 Endpoint、内网开关、内网 Endpoint 是否已配置布尔值、自定义域名、`cdnDomain`、生效签名域名 `signedUrlDomain`、上传前缀、AccessKey 是否已配置布尔值、Role ARN）、最后更新人与时间；`Cache-Control: no-store`，绝不返回密钥。
  - `POST /api/settings/storage/test`：校验配置 → 900 秒 STS `AssumeRole` → 使用服务端 RAM 用户凭据在 `<prefix>__arkiv_connection_test__/<uuid>` 写入/读取/删除探针（`finally` 尽力删除，不触碰用户文件/会话）；成功返回 `{ success: true, message }`，失败返回脱敏中文错误/错误码/缺失变量/OSS 错误码/RequestId。**注意**：探针读写删实际使用 RAM 用户凭据，角色 `oss:GetObject` 与浏览器直传不会被该测试覆盖，仍需真实 OSS 业务验证。
  - `PUT /api/settings/storage`：`{ mode: 'LOCAL'|'OSS' }`；切 OSS 前执行配置校验 + STS AssumeRole + 探针读写删，失败不改原设置；切 LOCAL 始终允许且不做 OSS 校验；成功持久化并立即对之后新建上传会话生效，无需重启。
  - `GET /api/storage/target`：任意已登录管理员只读返回 `{ mode }`，供上传区域展示当前目标，不泄露 OSS 配置细节。
- 设置页还展示切换语义说明与二次确认（「切换只影响之后新建的上传；已有文件与进行中的上传不受影响」），测试连接不改变模式。

### 13.4 切换、回滚与故障处理

- **切换语义**：`storage.mode` 仅影响之后新建的上传会话；已有文件、已有 ACTIVE/MERGING 会话的 `storageType` 固定不变；不自动迁移、不重新上传。进行中的本地/OSS 上传继续原会话类型；如需改用另一存储类型，先取消原未完成会话再重新上传。续传优先匹配用户+指纹的未过期 ACTIVE 会话（不限定存储类型），按原类型续传。
- **OSS 故障不静默降级**：当前模式为 OSS 且配置不完整/非法时，新 OSS 上传初始化返回 503 `STORAGE_NOT_CONFIGURED`，绝不自动改存本地；应用仍可启动；超管可随时切回 LOCAL（立即对新会话生效，本地文件上传恢复），已有 OSS 文件仍依赖 OSS 与角色权限。修复 `.env` 后需重启。
- **回滚方式**（逐项操作、注意事项与回滚后验证清单见 [docs/GO-LIVE-CHECKLIST.md](./GO-LIVE-CHECKLIST.md) 第 9 章）：
  - 业务级回退：设置页切回「本地磁盘」，无需重启；切 LOCAL 始终允许且不依赖 OSS 校验/连通性；已有 OSS 文件不会迁移，仍可列表并按其存储类型访问（依赖 OSS 与角色权限可用；不要删除 OSS `.env` 配置或收回角色 `oss:GetObject`）；进行中的 OSS 上传会话仍按原类型续传/取消。
  - 应用版本回滚/数据库恢复：按 9.2、7.4；Prisma 迁移前向，必须使用升级前备份；切换代码后需重新 `npm ci`、`npm run db:generate`、`npm run build` 并重启；使用 OSS 时不要删除 `arkiv/` 下对象与 `storage_deletion_tasks` 待办（新版本清理任务会继续处理）；旧版本不支持 OSS 时无法访问/清理 OSS 文件，回滚前先切 LOCAL、备份并评估，回滚后保留对象/待办等待重新升级。
  - `.env` 回滚：用 root 备份（600）恢复并保持 `root:arkiv 640`，重启后检查健康与测试连接；不要打印 `.env` 内容。
- **故障时保留现场**：不要手工删 Bucket 对象、数据库 `files`/`upload_sessions`/`storage_deletion_tasks` 记录或 `data/` 文件；先看 `journalctl -u arkiv`、`/api/health`、设置页缺失变量、OSS 错误码/RequestId；待 OSS 恢复后清理任务会重试待删除/待 abort 项。

### 13.5 真实 OSS 已知行为与限制（运维必读）

1. **`response-content-type` 不可覆盖**：真实 OSS 对 GET 请求携带 `response-content-type` 返回 400 `InvalidRequest`（`x-oss-ec 0017-00000902`）。当前实现签名 URL 不携带该参数；对象 `Content-Type` 由上传/完成时服务端按扩展名设置的 MIME 决定；下载使用 `response-content-disposition=attachment` + RFC 5987 原始中文文件名强制附件；可预览类型使用 `inline`，HTML/Office/压缩包等不可内联类型强制 `attachment` 防内联执行；SVG 预览始终走服务端 `/content` 代理并加 `CSP sandbox` / `nosniff`（支持 Range），不暴露无沙箱直链。该行为与需求 4.7 文字中 `response-content-type` 的描述存在偏差，已在 TODO 9.5 交接记录中标注，待用户确认是否接受此实际约束。
2. **签名 URL、CDN 与角色权限**：签名 URL 使用 STS 临时凭证（`OSSAccessKeyId` 为 `STS.` 开头、带 `security-token`），Host 为生效签名域名（`OSS_CDN_DOMAIN ?? OSS_CUSTOM_DOMAIN`；启用 CDN 时为 `https://cdn.iwujiang.cc`，未配置回退 `https://oss.iwujiang.cc`），TTL 受 `OSS_SIGNED_URL_TTL_SECONDS` 与临时凭证到期时间共同限制，响应 `no-store` 且不写日志；CDN 仅透传 query 与 Range 回源，不缓存（0 秒）、不开私有 Bucket 回源与 CDN 鉴权，OSS 签名仍是唯一访问凭证；角色需具备 `oss:GetObject`（2026-12-24 已补充并复验）。若 `/signed-url` 200 但 OSS 403 `AccessDenied`，先检查角色策略是否误删 `oss:GetObject`；403 `Request has expired` 是签名过期，重新点击/刷新即可。
3. **SVG 代理**：SVG 预览不返回 OSS 直链（`/signed-url` 对 SVG 返回 409 `svg_preview_requires_proxy`），由 `/content` 服务端流式代理并设置与本地一致的安全头；代理流量较小但经过 ECS，需保持 Node 流式与现有 Nginx `proxy_buffering off`。
4. **清理边界**：应用只通过 MySQL 记录与 `ListMultipartUploads`（前缀过滤）清理 OSS，不调用 `ListObjects`/`ListBuckets`，不扫描/删除前缀外对象；删除文件时 DB 立即删除并写 `storage_deletion_tasks`，`DeleteObject` 失败由清理任务重试；取消/过期会话 `AbortMultipartUpload` 失败也会重试；Bucket 生命周期 7 天碎片规则仅兜底。不要手工删除 OSS 对象或待办。
5. **连接测试范围**：探针读写删使用 RAM 用户凭据，STS AssumeRole 使用 900 秒短有效期仅验证可扮演与 Session Policy 合法；测试成功不等于浏览器直传、角色 `oss:GetObject` 或真实签名 URL 已验证，切换后必须做真实业务验收（角色 `oss:GetObject` 与真实预览/下载已于 2026-12-24 单独复验）。
6. **剩余待确认/复验项（截至 2026-12-24）**：**已解决并实测**：角色策略 `arkiv-oss-upload-policy` 已补充 `oss:GetObject`（Action 含 `PutObject`/`GetObject`/`AbortMultipartUpload`/`ListParts`，Resource 保持 `acs:oss:*:*:arkiv-files-prod-7k2m/*`），真实 OSS 预览（PDF Range/翻页缩放、JPG/PNG、视频 seek、音频、SVG 服务端代理 CSP sandbox 无直链、Office/ZIP 信息卡、签名过期重试、对象缺失提示）与下载（302 自定义域名、中文重命名、Range 206、字节一致、不经 ECS、匿名 401）复验通过；Bucket CORS 已加入 `http://localhost:3000`、`http://127.0.0.1:3000`，3000/5173/生产来源预检均 200（未配置的 5174 返回 403），Chrome/Edge 3000 同源直传/暂停续传/预览/下载通过、本地 dev 5173 通过；真实 `/credentials` 续期返回 200 no-store 新凭证且 `uploadId`/`objectKey`/`bucket` 不变，取消返回 204；`dev/` 测试对象/分片/临时库已清理。**仍待用户确认/复验**：Safari/Firefox 核心链路复验；连续 >10 分钟长上传自动续期仅自动化覆盖、未单独手工复现；生命周期规则保存状态、证书到期提醒（`oss.iwujiang.cc` 2027-03-22 与 `cdn.iwujiang.cc` 2027-03-29）、费用预算提醒、曾暴露 AccessKey 轮换与含明文 CSV 清理需上线前在阿里云控制台确认（角色 `oss:GetObject` 与 CORS 3000 已确认，其余控制台项未确认）；`response-content-type` 偏差待用户确认（当前实现已移除该参数，依赖上传 MIME + disposition）；**CDN 侧仍待人工验收**：带签名 URL 的 200/Range 206/中文名/字节一致/篡改 403/删除立即失效/回退、缓存规则状态变为配置成功，以及生产 `.env` 增加 `OSS_CDN_DOMAIN` 并部署验证（详见 `docs/CDN-ACCELERATION.md` 3.7/5 与 TODO 3.2/3.3）。

### 13.6 上线后验证步骤

> 逐项验证方法、预期结果、证据/责任人/日期填写位与收尾判定见 [docs/GO-LIVE-CHECKLIST.md](./GO-LIVE-CHECKLIST.md) 第 8 章（TODO 10.2）；以下为摘要。所有生产验证操作须用户授权；生产不人为破坏 `.env` 或制造 OSS 故障，异常分支以自动化/9.9 证据或经授权的测试环境/维护窗口演练为准。

- [ ] `/api/health` 返回 200，`status=ok`，`checks.database/storage=ok`，`storage.mode` 与设置页当前模式一致且 `ready=true`；OSS 缺失配置场景 503 且 `ready=false`、应用仍启动、可切回 LOCAL（以自动化/9.9 证据或授权演练核对，不在生产擅自破坏配置）。
- [ ] 超管登录 `/settings/storage`：快照无密钥（AccessKey 仅已配置/未配置）；「测试 OSS 连接」成功；切换 OSS 二次确认并生效、重启保持；子管理员无入口且接口 403。
- [ ] 切换 OSS 后真实上传（小文件、多分片、0 字节）：Network 中分片 `PUT` 直达 `https://oss.iwujiang.cc`，带 STS 临时凭证、`x-oss-security-token`、`Content-MD5`；同批 `/api` 请求体不包含分片字节；任务显示耗时与平均速度。
- [ ] 断点续传：暂停/继续、刷新重选、断网恢复、服务重启仅补缺失分片；本地文件改动不误续传；外部 Abort/过期后明确提示或自动重建新会话；缺片/坏片自动补传成功；同名自动重命名与重复 complete 幂等。
- [ ] 设置页「预览 / 下载签名域名」显示「CDN 加速」与 `https://cdn.iwujiang.cc`（配置 `OSS_CDN_DOMAIN` 后），未配置/清空时显示「OSS 直连」与 `https://oss.iwujiang.cc`；`/api/files/:id/signed-url` 返回 URL Host 与页面实际请求 Host 为 `cdn.iwujiang.cc`。
- [ ] 预览：图片、PDF 翻页/缩放/Range、视频拖动进度、音频播放正常（经 CDN 回源，响应含 `X-Cache: MISS`、`x-swift-cachetime: 0`）；Office/压缩包信息卡+下载入口；SVG 走 `/content` 代理且带 `CSP sandbox`/`nosniff`、Range 正常且无 CDN 直链；签名 URL 过期后重试可恢复；对象缺失有友好提示。
- [ ] 下载：内容与大小一致、中文文件名正确、大文件 Range/206/续传可用；`/download` 为 302 到 `cdn.iwujiang.cc` 签名地址且不经过 ECS 文件流；未登录 401。
- [ ] CDN 安全验证：未签名/删除 query/篡改 `Signature`/过期签名/删除后访问 `cdn.iwujiang.cc` 返回 403/404；CORS 生产/本地来源预检通过且 ACAO 单一；`oss.iwujiang.cc` 直传与 Bucket CORS/证书未变；清空 `OSS_CDN_DOMAIN` 重启后回退 `oss.iwujiang.cc`（回滚演练）。
- [ ] 删除与清理：删除后列表/搜索立即消失、详情/预览/下载/签名地址立即 404；OSS 控制台对象被删除；删除待办重试、取消/过期 `AbortMultipartUpload`、孤儿分片清理与清理日志统计以自动化/9.5 故障演练证据或经授权演练核对；验证后无测试残留（生产验证仅使用 `arkiv/` 前缀，本地/联调使用 `dev/`，不混用）。
- [ ] 切回 LOCAL 验证本地上传/续传/预览/下载/删除回归正常；日志抽查无 AccessKey/Secret/SecurityToken/签名 URL；`oss.iwujiang.cc` 证书仍在有效期内。

### 13.7 证书、生命周期与凭据持续提醒

> 续期后续操作、生命周期规则复核表、AccessKey/角色/预算提醒与季度/月度提醒汇总见 [docs/GO-LIVE-CHECKLIST.md](./GO-LIVE-CHECKLIST.md) 第 10 章（TODO 10.2）。

- **`oss.iwujiang.cc` 免费证书**：当前到期 **2027-03-22 23:59**（`cert-aia78`，DigiCert，90 天个人测试证书，不支持续费）。到期前按 `docs/OSS-PREPARATION.md` 5.5 重新申请新证书并在 OSS 控制台完成证书托管；建议设置 **2027-02-20 开始申请新证书**、**2027-03-15 前完成新证书托管** 两次提醒；续期后更新本提醒与相关记录，并用 `openssl s_client` 核对 notAfter。证书过期会导致直传、预览、下载全部失败。
- **`cdn.iwujiang.cc` 免费证书**：当前到期 **2027-03-29 07:59:59**（`cert-3jzxf`，DigiCert，匹配 `cdn.iwujiang.cc`）。到期前在 CDN 控制台「HTTPS 配置」或数字证书管理服务重新申请/部署证书，建议设置 **2027-02-25 开始关注、2027-03-20 前完成新证书部署** 提醒；续期后用 `openssl s_client -connect cdn.iwujiang.cc:443 -servername cdn.iwujiang.cc` 核对。证书过期会导致 CDN 预览/下载失败（CDN 域名与管理页面证书相互独立）。
- **`arkiv.iwujiang.cc` 证书**：Let's Encrypt + Certbot 自动续期（`certbot.timer`），保留 `certbot renew --dry-run` 月度检查。
- **Bucket 生命周期规则**：上线前与每季度在 OSS 控制台复核 `arkiv-incomplete-multipart-cleanup`（整个 Bucket、文件执行策略不启用、碎片 7 天）；规则保存状态不由应用核验。
- **AccessKey 与角色权限**：按 `docs/OSS-PREPARATION.md` 8.5 评估/执行轮换；曾暴露的旧 AK 必须在上线前禁用/删除、重新生成并更新 `.env`（`root:arkiv 640`）、重启与验证，删除含明文密钥 CSV；每次 RAM 权限调整后复核角色 `arkiv-oss-upload-role` 仍具备最小 `oss:GetObject`、未授予不必要的 `DeleteObject`/`ListObjects`/Bucket 管理权限。
- **预算与用量**：在阿里云费用中心设置预算/余额提醒，定期查看 Bucket 存储与请求费用、CDN 流量费用与 OSS 回源流量费用（CDN 当前 0 秒不缓存，每次请求均回源，费用需重点关注）；如成本不可接受，可清空 `OSS_CDN_DOMAIN` 并重启回退直连，或按 `docs/CDN-ACCELERATION.md` 4.4 回滚 CDN 控制台。

---

## 附录 A：关键路径与配置速查

| 项目 | 路径 / 值 |
| --- | --- |
| 项目根目录 | `/opt/arkiv` |
| 生产环境变量 | `/opt/arkiv/.env`（`root:arkiv`，权限 `640`） |
| 数据目录 | `/opt/arkiv/data`（归属 `arkiv:arkiv`，`files/`、`chunks/`、`tmp/`） |
| 后端入口 | `/opt/arkiv/server/dist/main.js` |
| 前端构建产物 | `/opt/arkiv/web/dist`（由 NestJS 同源托管） |
| systemd 服务 | `/etc/systemd/system/arkiv.service` |
| Nginx 站点配置 | `/etc/nginx/sites-available/arkiv` → `/etc/nginx/sites-enabled/arkiv` |
| Nginx 代理片段 | `/etc/nginx/snippets/arkiv-proxy.conf` |
| Nginx 限流配置（可选） | `/etc/nginx/conf.d/arkiv-rate-limit.conf` |
| ACME 校验目录 | `/var/www/certbot` |
| TLS 证书目录 | `/etc/letsencrypt/live/arkiv.iwujiang.cc/` |
| MySQL 配置 | `/etc/mysql/mysql.conf.d/arkiv.cnf` |
| MySQL 数据库 / 账号 | `arkiv` / `'arkiv'@'127.0.0.1'` |
| 备份脚本 / 定时器 | `/usr/local/sbin/arkiv-backup` / `arkiv-backup.timer` |
| 备份目录 | `/var/backups/arkiv/<UTC时间戳>/`（`arkiv.sql.gz`、`data/`、`env.backup`） |
| 应用日志 | `journalctl -u arkiv` |
| Nginx 日志 | `/var/log/nginx/access.log`、`/var/log/nginx/error.log` |
| 健康检查 | `https://arkiv.iwujiang.cc/api/health`（本机 `http://127.0.0.1:3000/api/health`）；含 `checks.database/storage` 与顶层 `storage.mode/ready` |
| 系统存储设置页 | `https://arkiv.iwujiang.cc/settings/storage`（仅超级管理员；对应 `GET/PUT /api/settings/storage`、`POST /api/settings/storage/test`、`GET /api/storage/target`） |
| OSS Bucket / 地域 | `arkiv-files-prod-7k2m` / `oss-cn-shenzhen`（私有、阻止公共访问、版本控制关闭） |
| OSS 自定义域名 / 证书 | `https://oss.iwujiang.cc`；当前证书 `cert-aia78` 到期 **2027-03-22 23:59**，续期见 `docs/OSS-PREPARATION.md` 5.5 |
| OSS 控制台操作依据 | `docs/OSS-PREPARATION.md`（CORS 6.3、生命周期第 7 章、RAM/STS 第 8 章、AccessKey 轮换 8.5） |
| 上线后验证与回滚清单 | `docs/GO-LIVE-CHECKLIST.md` 第 8–11 章（TODO 10.2：上线后验证、回滚、证书/生命周期/凭据持续提醒与授权边界） |
| 访问地址 | `https://arkiv.iwujiang.cc` |
| Git 远端 | `git@github.com:xzzcy0517/arkiv.git`（分支 `main`） |

## 附录 B：生产环境变量核对表

| 变量 | 生产建议值 | 说明 |
| --- | --- | --- |
| `NODE_ENV` | `production` | 生产模式 |
| `PORT` | `3000` | 应用监听端口，仅由 Nginx 回环代理访问（防火墙阻断公网 3000） |
| `LOG_LEVEL` | `info` | 结构化请求日志由 journald 收集；排障可临时调为 `debug` |
| `DATABASE_URL` | `mysql://arkiv:<强密码>@127.0.0.1:3306/arkiv` | 密码使用 hex 避免 URL 编码问题 |
| `DB_POOL_SIZE` | `10` | 小内存服务器保持默认即可 |
| `DATA_DIR` | `/opt/arkiv/data` | 绝对路径，必须归属 `arkiv` 且可写 |
| `MAX_FILE_SIZE` | `10737418240` | 10GB；注意磁盘容量与备份空间 |
| `CHUNK_SIZE` | `5242880` | 5MB；与 Nginx `client_max_body_size` 联动 |
| `UPLOAD_MAX_FILES` | `3` | 前端同时上传文件数 |
| `UPLOAD_CHUNK_CONCURRENCY` | `3` | 单文件分片并发数 |
| `UPLOAD_CHUNK_RETRY` | `3` | 单分片失败重试次数 |
| `AUTH_SESSION_TTL_DAYS` | `7` | 登录会话有效期 |
| `COOKIE_SECURE` | `true` | HTTPS 生产必须为 `true` |
| `UPLOAD_SESSION_TTL_DAYS` | `7` | 上传会话/已结束会话保留期 |
| `CLEANUP_CRON` | `"0 * * * *"` | 清理任务（UTC，每小时） |
| `MERGE_STALE_MINUTES` | `30` | 卡住合并恢复与临时文件清理阈值 |
| `PAGE_SIZE` | `20` | 文件列表默认每页条数 |
| `OSS_REGION` | `oss-cn-shenzhen` | OSS 模式必填；OSS 区域 |
| `OSS_BUCKET` | `arkiv-files-prod-7k2m` | OSS 模式必填；目标 Bucket（私有） |
| `OSS_ENDPOINT` | `https://oss-cn-shenzhen.aliyuncs.com` | OSS 模式必填；服务端公网 Endpoint（使用内网时仍需配置） |
| `OSS_INTERNAL_ENDPOINT` | `https://oss-cn-shenzhen-internal.aliyuncs.com` | `OSS_USE_INTERNAL_ENDPOINT=true` 时必填；同地域 ECS 内网 Endpoint，仅服务端使用 |
| `OSS_USE_INTERNAL_ENDPOINT` | `true` | 生产 `true`；本地开发 `false`；服务端 API 选择内网/外网 Endpoint；浏览器/签名始终用自定义域名 |
| `OSS_CUSTOM_DOMAIN` | `https://oss.iwujiang.cc` | OSS 模式必填；浏览器分片直传与未配置 CDN 时的签名回退域名（HTTPS、不带结尾 `/`；不得改为 CDN 域名） |
| `OSS_CDN_DOMAIN` | `https://cdn.iwujiang.cc`（可选） | 预览/下载签名 URL 与 302 跳转使用的 CDN 加速域名（HTTPS origin，不带结尾 `/`、路径、查询或认证信息）；留空/未配置回退 `OSS_CUSTOM_DOMAIN`；配置非法视为 OSS 配置 issue；仅影响预览/下载读取，不影响上传 |
| `OSS_ACCESS_KEY_ID` | 真实值仅在 `/opt/arkiv/.env` | OSS 模式必填；RAM 用户 `arkiv-oss-app` AccessKey ID；最高敏感级 |
| `OSS_ACCESS_KEY_SECRET` | 真实值仅在 `/opt/arkiv/.env` | OSS 模式必填；对应 Secret；仅服务端使用，不打印/不入库/不下发 |
| `OSS_ROLE_ARN` | `acs:ram::<账号ID>:role/arkiv-oss-upload-role` | OSS 模式必填；浏览器直传与签名 URL 使用的 RAM 角色 ARN |
| `OSS_UPLOAD_PREFIX` | `arkiv/` | 生产强制 `arkiv/`；本地开发 `dev/`；规范化并拒绝 `..`/控制字符/空字符/`* ? \ #` |
| `OSS_STS_DURATION_SECONDS` | `3600` | STS 临时凭证有效期（秒，900–3600，不超过角色最大会话 1 小时） |
| `OSS_SIGNED_URL_TTL_SECONDS` | `3600` | 预览/下载签名 URL 有效期（秒，60–86400；实际不超过临时凭证到期时间） |

> 启用 OSS 前请确认 `.env` 权限为 `root:arkiv 640`；真实密钥仅存服务器 `.env`，仓库只保留 `.env.example` 占位符。

## 附录 C：本次环境盘点原始结论摘要

- 服务器：Ubuntu 22.04.5 LTS，2 核 1.7 GiB 内存，40 GB 磁盘（可用 ~34 GB），无 Swap；公网 IP `120.76.43.51`，内网 IP `172.25.220.149`。
- 已安装：Node.js v24.24.0、npm 11.21.3、Git（GitHub SSH 可用）、gcc/g++/make/python3/openssl/rsync/systemd/ufw/logrotate 等。
- 未安装：MySQL 8.0 服务端/客户端/备份工具（apt 可安装 8.0.46）、Nginx（apt 1.18.0）、Certbot（apt 1.21.0）、PM2（不需要，使用 systemd）、fail2ban（可选）。
- 未配置：`arkiv` 数据库与账号、生产 `.env`、`node_modules`/`dist`、systemd 服务、Nginx 站点、HTTPS 证书、UFW/云安全组规则、`arkiv.iwujiang.cc` DNS 解析、备份与监控（以上为 2026-12-17 盘点时状态；2026-12-24 的文档更新未重新核查服务器）。
- 当前项目状态（2026-12-24）：仓库已实现 MVP v0.4 与「本地 / OSS 双存储扩展」阶段 0–8；阶段 9 基本完成（9.1–9.5、9.7、9.8、9.10 已完成；9.6、9.9 部分完成，仅剩 Safari/Firefox 复验、真实短 TTL 长上传自动续期手工复现、生命周期等控制台确认与 `response-content-type` 偏差确认；角色 `oss:GetObject` 与 CORS 3000 已解决并实测；总进度 73/75 完整、2 项部分，TODO 勾选与交接文档由主任务维护）；阶段 10 上线准备清单与文档（10.1/10.2）已完成，未执行实际部署。OSS 控制台前期准备与 2026-12-24 验收记录见 `docs/OSS-PREPARATION.md`；上线前控制台核对见 `docs/GO-LIVE-CHECKLIST.md`；服务器 `/opt/arkiv` 的实际部署、迁移与线上状态以现场核查为准；本文档更新未执行任何服务器/控制台修改。
