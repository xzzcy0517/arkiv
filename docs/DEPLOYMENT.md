# arkiv 生产部署与运维文档

| 项目 | 内容 |
| --- | --- |
| 文档版本 | v1.1（2026-12-17：补充实际部署记录与当前状态） |
| 编写日期 | 2026-12-17 |
| 目标访问地址 | <https://arkiv.iwujiang.cc> |
| 目标服务器 | 阿里云 ECS（Ubuntu 22.04.5 LTS，2 vCPU / 1.7 GiB RAM / 40 GB 系统盘，公网 IP `120.76.43.51`） |
| 当前状态 | **已完成服务器部署并可通过 HTTPS 访问（2026-12-17）；MySQL 8.0 / Nginx / Certbot / systemd / 备份定时器均已就绪；等待用户在 `/setup` 首次初始化超级管理员** |
| 适用范围 | 单机生产部署、HTTPS、域名解析、日常运维、备份恢复、升级回滚与排障 |

> 重要约定：本项目明确要求**本机安装的 MySQL 8.0，不使用 Docker / Docker Compose / SQLite**；应用为 NestJS 单体（同源托管 Vue 3 前端构建产物），运行在 Node.js 上，由 systemd 托管，Nginx 负责 TLS 终止与反向代理，Certbot 负责 Let's Encrypt 证书签发与续期。

---

## 0. 部署架构与结论

### 0.1 目标架构

```text
浏览器（PC，HTTPS）
        │
        ▼
DNS：arkiv.iwujiang.cc  A → 120.76.43.51
        │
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
arkiv（systemd 服务，用户 arkiv）
  Node.js /usr/bin/node 运行 /opt/arkiv/server/dist/main.js
  NestJS 监听 0.0.0.0:3000（由防火墙阻止公网直连）
  同源提供 /api/* 接口与 web/dist 前端静态资源
        │
        ├── MySQL 8.0（127.0.0.1:3306，仅监听本机）
        │     数据库：arkiv（utf8mb4 / utf8mb4_0900_ai_ci / InnoDB，UTC）
        │
        └── 本地磁盘数据目录：/opt/arkiv/data
              files/  chunks/  tmp/
```

### 0.2 关键设计决策

1. **单端口同源**：前端构建产物由 NestJS `ServeStaticModule` 托管，接口统一前缀 `/api`，不需要单独部署前端静态服务器，Cookie 天然同源。
2. **Nginx 仅做 TLS 与反向代理**：不把 `web/dist` 交给 Nginx 直接托管，避免两套路由/缓存规则不一致；但上传/下载必须关闭代理缓冲并放宽超时（见第 5 章）。
3. **MySQL 仅监听 127.0.0.1**，应用使用最小权限账号连接 `arkiv` 库，不使用仓库中带弱密码和 `*.*` 授权的本地开发脚本 `scripts/init-mysql.sql`。
4. **systemd 托管应用**：不安装 PM2；使用 `Restart=on-failure`、`SIGTERM` 优雅退出、`journald` 收集结构化日志。
5. **HTTPS 与 Cookie**：生产环境必须设置 `COOKIE_SECURE=true`，只通过 `https://arkiv.iwujiang.cc` 访问；HTTP 统一 301 跳转 HTTPS。
6. **运行用户与部署权限分离**：代码由 `root` 持有并通过 root 已有的 GitHub SSH 密钥拉取/构建（`/opt/arkiv` 保持 root:root，默认权限 755/644）；systemd 服务以专用系统用户 `arkiv` 运行，仅 `/opt/arkiv/data` 归属 `arkiv` 可写；`.env` 归 `root:arkiv`、权限 `640`（root 可写，arkiv 只读），不提交到 Git。
7. **首次初始化窗口**：系统未初始化前 `/setup` 是公开入口，部署完成并确认可访问后应**立即**创建超级管理员，避免被他人抢先初始化。

### 0.3 部署完成后应达到的状态（验收目标）

> **2026-12-17 当前实际状态**：基础设施、应用、HTTPS、systemd、备份定时器均已部署并验证；`https://arkiv.iwujiang.cc` 可访问，`/api/health` 返回 ok，HTTP→HTTPS 301 正常，Let's Encrypt 证书有效期至 2027-03-16，证书续期模拟成功，本地冷备份与临时库恢复演练完成。**尚未完成**：首次超级管理员初始化（`/api/setup/status` 仍为 `initialized:false`，需要用户立即在浏览器完成）、完整业务验收、异机/云快照备份与监控告警。

- `https://arkiv.iwujiang.cc` 可打开登录/初始化页面，证书有效，HTTP 自动跳转 HTTPS。
- `https://arkiv.iwujiang.cc/api/health` 返回 200，且 `database`、`storage` 均为 ok。
- `systemctl is-active arkiv mysql nginx` 均为 `active`。
- 已创建超级管理员，`/setup` 入口永久关闭（`/api/setup/status` 返回 `initialized: true`）。
- 上传、列表、预览、下载、删除、断点续传在 HTTPS 下验证通过。
- 每日备份定时器已启用且成功执行过一次，并完成一次恢复演练。
- 证书自动续期验证通过（`certbot renew --dry-run`）。
- 公网无法直接访问 `3000` 与 `3306` 端口。

---

## 1. 当前服务器环境盘点

> 初版盘点时间：2026-12-17（服务器 UTC 时间 2026-12-16 17:27 左右）。下表已按部署执行后的实际状态更新；完整执行记录见 1.4。

### 1.1 已具备的环境

| 项目 | 检测结果 | 结论 |
| --- | --- | --- |
| 操作系统 | Ubuntu 22.04.5 LTS（Jammy），内核 `5.15.0-204-generic`，x86_64 | 可用 |
| 主机名 | `iZwz96gjcd399r7q6nkkbzZ`（阿里云 ECS 风格主机名） | — |
| 公网 IP | `120.76.43.51`（ECS 元数据 `eipv4`） | 需在云控制台确认是固定公网 IP / EIP |
| 内网 IP | `172.25.220.149` | — |
| CPU / 内存 | 2 vCPU / 1.7 GiB RAM + **2 GiB Swap（已创建）** | Swap 已启用（`/swapfile`，swappiness=10） |
| 磁盘 | 系统盘 `/dev/vda3` 40 GB，已用约 6.9 GB，可用约 31 GB | 需关注数据、MySQL binlog 与备份增长 |
| Node.js / npm | `/usr/bin/node` v24.24.0，`/usr/bin/npm` 11.21.3，corepack 0.37.0 | 满足 `Node.js ≥ 20 LTS` |
| Git | 已安装，`origin` = `git@github.com:xzzcy0517/arkiv.git`，SSH 密钥 `~/.ssh/arkiv_github_ed25519` 可用，`git ls-remote origin HEAD` 成功 | 可从 GitHub 拉取/推送 |
| 项目代码 | 工作目录 `/opt/arkiv`，分支 `main`，与 `origin/main` 同步；已完成 `npm ci`（884 个包）、`npm run db:generate`、`npm run db:migrate`（2 个迁移）、`npm run build` | `server/dist` 与 `web/dist` 已生成且对 `arkiv` 可读 |
| MySQL | 已安装 `mysql-server 8.0.46`，运行中，仅监听 `127.0.0.1:3306/33060`，UTC、utf8mb4、`arkiv` 库与最小权限账号已建 | 正常 |
| Nginx / Certbot | `nginx 1.18.0`、`certbot 1.21.0` 已安装并运行；站点与登录限流已配置；Let's Encrypt 证书已签发（有效期至 2027-03-16） | 正常 |
| systemd 服务 | `arkiv.service`（用户 `arkiv`）已启用并运行；`arkiv-backup.timer` 已启用；`certbot.timer` 已启用 | 正常 |
| 编译/运维工具 | `gcc`、`g++`、`make`、`python3`、`openssl` 3.0.2、`tar`、`gzip`、`rsync`、`curl`、`systemd` 249、`crontab`、`logrotate`、`ufw`、`sudo`、`runuser`、`dig`、`jq` 均已安装 | 基本够用 |
| 防火墙 | UFW 已启用：仅放行 22/80/443，默认拒绝入站；公网 3000/3306 已测试不可达 | 正常 |
| 网络/DNS | 访问 GitHub、npm registry 正常；`arkiv.iwujiang.cc` 已解析到 `120.76.43.51`；公网 HTTPS 已验证 | 正常 |

### 1.2 当前待完成事项与注意事项

部署前缺口（MySQL / Nginx / Certbot / Swap / UFW / DNS / HTTPS / 生产 `.env` / 构建 / systemd / 备份）均已处理；以下为当前仍需关注或待完成的事项：

| 事项 | 当前状态 | 后续动作 |
| --- | --- | --- |
| 超级管理员初始化 | `/api/setup/status` 返回 `{"initialized":false}`，系统尚未初始化 | **立即**用浏览器打开 <https://arkiv.iwujiang.cc/setup> 创建超级管理员；完成后确认 `/setup` 入口关闭 |
| 阿里云安全组实际规则 | 用户反馈暂未放行；但 Certbot HTTP-01 校验成功、公网 HTTP/HTTPS 可正常返回，说明当前 80 端口实际可达（可能安全组默认放行或 NAT 回环） | 登录阿里云控制台复核真实安全组规则；若需观察“不放行”效果可临时调整规则后再从外部测试；最终上线要求仅放行 22/80/443，禁止 3000/3306 |
| 3000 / 3306 暴露面 | UFW 已启用，默认拒绝入站；从服务器访问公网 IP 的 3000/3306 测试超时不可达；MySQL 仅监听 `127.0.0.1` | 保持禁止放行 3000/3306；应用监听 `0.0.0.0:3000`，依赖 UFW + 安全组防护 |
| 异机 / 离线备份 | 仅本机 `/var/backups/arkiv`；每日 `arkiv-backup.timer` 已启用并成功执行一次，已完成临时库恢复演练 | 配置 ECS 自动快照或异机/OSS 备份，并定期做恢复演练 |
| 监控告警 | 未配置 | 配置 `/api/health` 探测、磁盘/内存/证书到期告警 |
| 完整业务验收 | 仅完成基础设施与接口级检查；初始化未完成，业务验收待做 | 完成首次初始化后按 6.2 逐项验收 |
| 可选加固 | 已启用 Nginx 登录接口限流；未安装 fail2ban、未修改 SSH 配置 | 按需安装 fail2ban、限制安全组 SSH 来源、禁用 SSH 密码登录 |

> 说明：应用监听 `0.0.0.0:3000`（代码未提供 `HOST` 配置项），因此**必须**通过云安全组 + UFW 阻断公网对 3000 的访问，只允许 Nginx 经本机回环访问。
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

> 部署时实际情况（2026-12-17）：`arkiv.iwujiang.cc` 已解析到 `120.76.43.51`。用户反馈阿里云安全组暂未放行，但 Let's Encrypt HTTP-01 校验一次成功，且 `http://arkiv.iwujiang.cc` 返回 301、`https://arkiv.iwujiang.cc/api/health` 返回 200，说明当前 80/443 从公网实际可达。请在阿里云控制台核对实际安全组规则；如需观察“未放行”的效果，可临时调整规则后再从外部网络测试，最终确保仅放行 22/80/443。

### 1.4 实际部署记录（2026-12-17 CST / 服务器 UTC 2026-12-16 17:27–17:39）

- **系统准备**：已设置系统时区 UTC；创建 `/swapfile` 2 GiB 并写入 `/etc/fstab`（`vm.swappiness=10`）；安装 `mysql-server 8.0.46`、`nginx 1.18.0`、`certbot 1.21.0`、`python3-certbot-nginx`、`ufw`、`rsync`、`dnsutils`、`jq`。
- **MySQL**：写入 `/etc/mysql/mysql.conf.d/arkiv.cnf`（`bind-address=127.0.0.1`、`default-time-zone='+00:00'`、utf8mb4、`innodb_buffer_pool_size=256M`、`max_connections=50`、binlog 7 天过期）；重启生效；创建 `arkiv` 库与 `'arkiv'@'127.0.0.1'` 最小权限账号（仅 `arkiv.*` 的 DML/DDL 权限）；确认会话时区 `+00:00`。
- **应用与权限**：创建系统用户 `arkiv`（home `/var/lib/arkiv`，nologin）；`/opt/arkiv/data` 归属 `arkiv:arkiv`（750）；生产 `/opt/arkiv/.env` 创建为 `root:arkiv` `640`（`NODE_ENV=production`、`COOKIE_SECURE=true`、`DATA_DIR=/opt/arkiv/data`、hex 强密码数据库连接串，未提交 Git）；代码目录保持 `root:root` 便于 root 通过既有 GitHub SSH 密钥拉取/构建。
- **依赖、迁移与构建**：以 root 执行 `npm ci`（884 个包）、`npm run db:generate`、`npm run db:migrate`（应用 2 个迁移，`npm run db:status` 显示 up to date）、`npm run build`（生成 `server/dist/main.js` 与 `web/dist/index.html`，dist 已 `a+rX` 供 `arkiv` 读取）。
- **systemd**：创建 `/etc/systemd/system/arkiv.service` 并 `enable --now`；服务以 `arkiv` 用户运行，仅 `/opt/arkiv/data` 可写；`systemctl is-active arkiv` 为 active，本机 `http://127.0.0.1:3000/api/health` 返回 `{"status":"ok","checks":{"database":"ok","storage":"ok"}}`，前端 `/`、`/files` 返回 200，未登录 `/api/files` 返回 401，`/api/setup/status` 返回 `{"initialized":false}`。
- **Nginx 与 HTTPS**：创建 `/etc/nginx/snippets/arkiv-proxy.conf`（关闭请求/响应缓冲、300s 超时、`client_max_body_size 16m`）与 `/etc/nginx/sites-available/arkiv`；启用 `/etc/nginx/conf.d/arkiv-rate-limit.conf` 对 `/api/auth/login` 限流（10r/m，burst 5）；Certbot 通过 webroot 申请 `arkiv.iwujiang.cc` 证书成功，有效期至 2027-03-16；最终配置为 HTTP 301 跳转 HTTPS，HTTPS 反向代理到 `127.0.0.1:3000`；`certbot renew --dry-run --no-random-sleep-on-renew` 模拟续期成功；`certbot.timer` 已启用（每日两次）。
- **防火墙**：UFW 启用（默认拒绝入站、允许出站；仅放行 22/80/443）；公网测试 `http://120.76.43.51:3000/api/health` 与 `120.76.43.51:3306` 均超时不可达；MySQL 仅监听 127.0.0.1:3306/33060。
- **备份**：安装 `/usr/local/sbin/arkiv-backup` 与 `arkiv-backup.timer`（每日 UTC 03:30 执行，Persistent）；手动执行一次成功生成 `/var/backups/arkiv/20261216T173838Z/`（`arkiv.sql.gz`、`data/`、`env.backup`，约 28K）；使用该备份在临时库 `arkiv_restore_test` 导入验证（7 张表、2 条迁移记录）后删除临时库，演练通过。
- **待用户/后续完成**：首次超级管理员初始化；完整业务验收；配置异机备份/ECS 自动快照与监控告警；复核阿里云安全组实际规则。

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
```

注意：
- 应用读取根目录 `.env`（优先），不要额外创建 `server/.env`；
- 文件权限保持 `root:arkiv` `640`（root 可写、服务用户 arkiv 只读，其他用户不可读）；
- 修改 `.env` 后需要重启 `arkiv` 服务生效；
- `MAX_FILE_SIZE`、`CHUNK_SIZE` 等限制在前端通过 `/api/config/public` 获取，修改后重启即可生效；若修改 `CHUNK_SIZE`，需同步调大 Nginx `client_max_body_size`（见第 5 章）。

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
- `npm run db:migrate`：执行 `prisma migrate deploy`，在 `arkiv` 空库创建 5 张业务表 + `setup_state` + `_prisma_migrations`；幂等，可重复执行。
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
- `/api/health` 返回 `{"status":"ok", ...}`（`checks.database` / `checks.storage` 正常）；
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
# 手动模拟续期建议加 --no-random-sleep-on-renew，避免 1.21 版本默认随机延迟（可能数分钟）
certbot renew --dry-run --no-random-sleep-on-renew
```

说明：Certbot 包会安装并启用 `certbot.timer`（每日两次检查续期）；申请时使用的 `--deploy-hook "systemctl reload nginx"` 会保存到 `/etc/letsencrypt/renewal/arkiv.iwujiang.cc.conf`，续期成功后自动重载 Nginx。建议每月抽查证书到期时间：

```bash
openssl s_client -connect arkiv.iwujiang.cc:443 -servername arkiv.iwujiang.cc </dev/null 2>/dev/null \
  | openssl x509 -noout -subject -issuer -dates
```

---

## 6. 首次初始化与上线验收

### 6.1 首次初始化超级管理员（部署后立即执行）

> 当前状态（2026-12-17）：`/api/setup/status` 仍为 `{"initialized":false}`，**请立即完成本节初始化**，避免公网 `/setup` 入口被他人抢先使用。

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

---

## 7. 备份与恢复

### 7.1 备份原则

需要备份的两部分必须来自**同一时间点**：

1. **MySQL 数据库 `arkiv`**（账号、文件元数据、上传会话、分片记录、Prisma 迁移记录）；
2. **数据目录 `/opt/arkiv/data`**（`files/` 原始文件、`chunks/` 分片、`tmp/` 临时合并文件）；
3. **`/opt/arkiv/.env`**（含数据库密码，属于敏感信息，必须与备份一起加密/限制权限保存）。

仅备份数据库或仅备份磁盘文件都无法完整恢复。备份必须保留离线/异机副本（本机备份无法防止磁盘或 ECS 实例故障）；阿里云 ECS 可同时开启自动快照策略作为第二层保障。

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

# 4. 备份环境变量（敏感，仅 root 可读）
cp -a /opt/arkiv/.env "${DEST}/env.backup"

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
- 备份目录 `/var/backups/arkiv` 默认仅 root 可访问（`umask 077`，目录权限建议 `chmod 700 /var/backups/arkiv`）；
- 备份包含 `.env`（数据库密码），**不要**把该目录同步到公开网盘或放入代码仓库；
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
- 若恢复的是旧版本代码对应的备份，请先恢复对应代码版本再启动，避免 schema 不匹配。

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
- HTTP 探测 `https://arkiv.iwujiang.cc/api/health`，期望 200，周期 1–5 分钟；
- 系统盘使用率 > 80% 告警（数据文件 + 备份 + MySQL binlog 都在同一块 40 GB 盘上）；
- 内存使用率、Swap 使用率告警；
- 证书到期前 14 天提醒（或通过 `certbot.timer` + 到期检查脚本）；
- 应用服务进程存活检查（`systemctl is-active arkiv` / 进程端口 3000）。

磁盘容量规划提示：单文件上限默认 10 GB，系统盘仅 40 GB，且备份也会占用额外空间。实际使用中应监控 `DATA_DIR` 增长，必要时扩容数据盘或调整 `MAX_FILE_SIZE`；不要删除数据库文件或未确认的 `data/files` 文件来腾空间。

### 8.3 定期维护清单

| 频率 | 操作 |
| --- | --- |
| 每日 | 检查 `/api/health`、`systemctl is-active arkiv mysql nginx`、磁盘剩余空间、备份任务是否成功；查看错误日志 |
| 每周 | 查看 `journalctl -u arkiv -p err`；确认备份保留数量；抽查磁盘与数据库大小 |
| 每月 | `apt-get update && apt-get upgrade`（先看更新内容，避开业务高峰）；`certbot renew --dry-run`；检查 Nginx/系统日志；验证异机备份同步；查看 `npm audit` 报告 |
| 每季度 | 做一次备份恢复演练（恢复库与数据到临时位置并启动验证）；检查管理员账号与权限；复核安全组/UFW 规则 |
| 变更时 | 升级前先手动备份；涉及数据库迁移必须保留升级前备份；上线后执行验收清单 |

### 8.4 管理员与安全维护

- 超级管理员不可删除/停用；日常使用子管理员账号，仅在需要管理账号时使用超级管理员。
- 通过系统界面修改密码；若怀疑泄露，立即在界面重置密码/停用账号（服务端会话即时失效）。
- `.env` 与备份中的 `env.backup` 权限保持 `600`；不要把 `.env`、数据库密码、GitHub 私钥提交到仓库或发到聊天工具。
- 数据库密码轮换流程：
  ```bash
  NEW_PW="$(openssl rand -hex 24)"
  mysql -e "ALTER USER 'arkiv'@'127.0.0.1' IDENTIFIED BY '${NEW_PW}'; FLUSH PRIVILEGES;"
  # 更新 /opt/arkiv/.env 中 DATABASE_URL 的密码（hex 无需 URL 编码）
  systemctl restart arkiv
  curl -fsS http://127.0.0.1:3000/api/health
  ```
- SSH 加固（建议）：在确认密钥登录可用后，将 `/etc/ssh/sshd_config` 中 `PasswordAuthentication no`、`PermitRootLogin prohibit-password`（或按团队规范使用普通用户 + sudo），修改前保留一个已登录会话防止锁死，改完 `sshd -t && systemctl reload ssh`。
- 可选安装 `fail2ban` 防 SSH 爆破；Nginx 登录限流见 5.5。
- 公网端口审核：`ss -lntp` 应只看到 22、80、443（以及本机回环的 3306、3000）；云安全组只放行 22/80/443。
- 需求范围提示：系统未实现操作日志/审计日志、验证码、登录失败锁定、找回密码等；公网运维需通过强密码、HTTPS、Nginx 限流与日志监控弥补，不要擅自扩展功能超出需求范围。

### 8.5 日志与数据清理

应用内置 `@nestjs/schedule` 清理任务，默认每小时（UTC，`CLEANUP_CRON="0 * * * *"`）执行，无需手工维护：
- 过期未完成上传会话 → `EXPIRED`，清理分片记录与磁盘分片/临时合并文件；
- 卡住的 `MERGING` 会话恢复为 `ACTIVE`；
- 超过 `UPLOAD_SESSION_TTL_DAYS`（默认 7 天）的已结束会话记录清理；
- 磁盘孤儿分片目录、超过 `MERGE_STALE_MINUTES`（默认 30 分钟）的临时文件清理；
- 过期登录会话清理。

如怀疑清理异常，可查看一天内的 `arkiv` 日志中 cleanup 相关统计；不要手动删除 `data/chunks`、`data/tmp` 或数据库 `upload_sessions`/`upload_chunks` 中的活跃记录。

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

# 5. 启动并验收
systemctl start arkiv
systemctl status arkiv --no-pager
journalctl -u arkiv -n 50 --no-pager
curl -fsS http://127.0.0.1:3000/api/health | python3 -m json.tool
curl -fsS https://arkiv.iwujiang.cc/api/health | python3 -m json.tool
```

升级后按第 6.2 节做核心功能抽检（登录、列表、上传小文件、预览/下载、删除）。

### 9.2 回滚

- **代码回滚**：切回上一个已知良好的 commit/tag，重新 `npm ci && npm run db:generate && npm run build` 后重启；
- **数据库回滚**：Prisma 迁移是前向的，没有自动回滚。如果新版本执行了不兼容迁移，必须使用升级前的冷备份按 7.4 恢复整个数据库与 `data/`（二者同一时间点），再回滚代码并启动；
- 因此**任何含数据库迁移的升级前必须确认备份成功**；不要只回滚代码而保留新 schema，除非确认迁移向后兼容。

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
| `apt` 安装 MySQL 后 3306 公网可连 | 只监听了 127.0.0.1 但安全组/UFW 未生效或配置被覆盖 | 检查 `/etc/mysql/mysql.conf.d/arkiv.cnf` 的 `bind-address`；`ss -lntp | grep 3306`；检查云安全组与 `ufw status` |
| Certbot 申请/续期失败 | DNS 未生效、80/443 被安全组或 UFW 拦截、Nginx 未运行、网络到 Let's Encrypt 不稳定 | 检查 `dig`、`curl http://arkiv.iwujiang.cc/.well-known/acme-challenge/...`、Nginx 日志；确认安全组 80 放行；必要时改用 DNS-01 或阿里云证书 |
| `nginx -t` 报错 | 配置语法错误、证书文件不存在、站点软链冲突 | 根据输出修正；确认先申请证书再启用 443 配置；`/etc/nginx/sites-enabled/default` 已删除 |
| 清理任务报错 / 磁盘残留分片 | 权限问题、孤儿目录、任务异常 | 查看 `journalctl -u arkiv` 中 cleanup 统计/错误；确认 `arkiv` 对 `DATA_DIR` 可写；不要手工删除活跃上传会话文件 |

### 10.1 排障常用命令速查

```bash
# 服务
systemctl status arkiv mysql nginx --no-pager
systemctl restart arkiv
journalctl -u arkiv -n 100 --no-pager

# 端口与进程
ss -lntp | grep -E ':(22|80|443|3306|3000)\b'
ps -ef | grep -E 'node|mysql|nginx' | grep -v grep

# 健康检查
curl -fsS http://127.0.0.1:3000/api/health
curl -fsS https://arkiv.iwujiang.cc/api/health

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
4. 以 root 从 GitHub 克隆仓库到 `/opt/arkiv`（需配置 root 的 GitHub SSH 密钥），创建 `arkiv` 用户并将 `/opt/arkiv/data` 归属 `arkiv`，恢复备份中的 `.env`（`root:arkiv 640`，或按 4.2 重建），执行 `npm ci && npm run db:generate && npm run build && chmod -R a+rX server/dist web/dist`；
5. 恢复数据库与 `data/`（7.4 步骤），确认 `npm run db:status` 与迁移一致；
6. 配置 systemd、Nginx、DNS、重新签发证书（或恢复 `/etc/letsencrypt`）；
7. 按第 6 章上线验收；恢复备份定时器与监控。

恢复目标建议：RPO ≤ 24 小时（每日备份 + 可选云盘快照），RTO ≤ 1–2 小时（视数据量与 DNS 生效时间）。

---

## 12. 部署执行记录与验收 Checklist

> 2026-12-17 已执行部署并更新勾选状态；未完成项与注意事项见 1.2 / 1.4。

- [x] DNS：`arkiv.iwujiang.cc` A 记录 → `120.76.43.51` 已生效（用户在域名服务商配置）
- [ ] 阿里云安全组：用户反馈暂未放行；实际 Certbot HTTP-01 校验成功、公网 HTTP/HTTPS 可达（说明 80 实际可达），上线前请在云控制台复核实际规则，最终仅放行 22/80/443、禁止 3000/3306；如需观察“不放行”效果可临时调整后再从外部测试
- [x] 服务器：设置 UTC 时区；创建 2 GB Swap；安装 `mysql-server`、`nginx`、`certbot`、`python3-certbot-nginx`、`ufw`、`rsync`、`dnsutils`、`jq`
- [x] 防火墙：UFW 启用，仅放行 22/80/443，默认拒绝入站；公网 3000/3306 测试不可达
- [x] MySQL：写 `/etc/mysql/mysql.conf.d/arkiv.cnf`（127.0.0.1、UTC、utf8mb4、内存限制）；重启；创建 `arkiv` 库与 `'arkiv'@'127.0.0.1'` 最小权限账号
- [x] 应用：创建 `arkiv` 运行用户（仅运行服务）；创建 `/opt/arkiv/data` 并归属 `arkiv:arkiv`（750）；代码目录保持 root 持有且可读
- [x] 应用：创建 `/opt/arkiv/.env`（`NODE_ENV=production`、`DATABASE_URL`、`DATA_DIR=/opt/arkiv/data`、`COOKIE_SECURE=true`，`root:arkiv 640`）
- [x] 应用：以 root 执行 `npm ci` → `npm run db:generate` → `npm run db:migrate` → `npm run build`，并确认 `server/dist`、`web/dist` 对 `arkiv` 可读
- [x] systemd：创建并启用 `arkiv.service`；本机与 HTTPS `/api/health` 返回 200；前端返回 200；未登录业务接口返回 401
- [x] Nginx：创建代理片段与站点；申请 Certbot 证书；切换 HTTPS 最终配置并重载；HTTP 301 与 HTTPS 200 验证通过
- [x] 证书：`certbot renew --dry-run --no-random-sleep-on-renew` 通过；`certbot.timer` 已启用；证书有效期至 2027-03-16
- [x] 安全：已启用 `/api/auth/login` Nginx 限流；公网 3000/3306 不可达
- [ ] 初始化：**立即**访问 `https://arkiv.iwujiang.cc/setup` 创建超级管理员；确认 `/setup` 关闭
- [ ] 验收：完成初始化后按 6.2 完成登录、上传（含大文件/断点续传）、预览、下载、删除、账号管理、重启持久化验收
- [x] 备份：安装 `/usr/local/sbin/arkiv-backup` 与 `arkiv-backup.timer`；手动执行成功；使用临时库 `arkiv_restore_test` 完成恢复演练
- [ ] 备份加固：配置异机/对象存储备份或 ECS 自动快照；按 7.3 定期演练
- [ ] 监控与加固：配置健康检查/磁盘/内存/证书到期监控告警；可选安装 fail2ban、SSH 加固
- [x] 文档：更新 `README.md`、`AGENTS.md`、`docs/HANDOFF.md`、`TODO.md` 并提交推送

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
| 健康检查 | `https://arkiv.iwujiang.cc/api/health`（本机 `http://127.0.0.1:3000/api/health`） |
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

## 附录 C：本次环境盘点原始结论摘要

- 服务器：Ubuntu 22.04.5 LTS，2 核 1.7 GiB 内存，40 GB 磁盘（可用 ~34 GB），无 Swap；公网 IP `120.76.43.51`，内网 IP `172.25.220.149`。
- 已安装：Node.js v24.24.0、npm 11.21.3、Git（GitHub SSH 可用）、gcc/g++/make/python3/openssl/rsync/systemd/ufw/logrotate 等。
- 未安装：MySQL 8.0 服务端/客户端/备份工具（apt 可安装 8.0.46）、Nginx（apt 1.18.0）、Certbot（apt 1.21.0）、PM2（不需要，使用 systemd）、fail2ban（可选）。
- 未配置：`arkiv` 数据库与账号、生产 `.env`、`node_modules`/`dist`、systemd 服务、Nginx 站点、HTTPS 证书、UFW/云安全组规则、`arkiv.iwujiang.cc` DNS 解析、备份与监控。
- 当前项目状态：阶段 0–7 开发完成，代码与远端 `origin/main` 同步；`docs/DEPLOYMENT.md`（本文档）生成后尚未执行任何部署动作。
