# 阿里云 CDN 加速配置手册（arkiv · OSS 双存储）

| 项目 | 内容 |
| --- | --- |
| 文档版本 | v2.4（操作手册；2026-12-30 应用侧已支持 `OSS_CDN_DOMAIN` 并同步文档，真实签名链路与生产部署待验收） |
| 编写日期 | 2026-12-29 |
| 适用项目 | arkiv（文档资源管理系统，本地 / OSS 双存储） |
| 目标 Bucket | `arkiv-files-prod-7k2m`（华南 1 / 深圳，`oss-cn-shenzhen`） |
| 现有上传 / 回源域名 | `https://oss.iwujiang.cc`（**保持不变**） |
| 建议 CDN 加速域名 | `https://cdn.iwujiang.cc`（**新增**，仅用于预览 / 下载读取） |
| 当前状态 | CDN 服务已开通；**2026-12-30 应用侧已实现 `OSS_CDN_DOMAIN` 配置、签名 URL/302 使用 CDN 域名、上传域名保持不变、设置页展示与测试，文档已同步（需求 v0.7；v0.6 已归档）**；生产 `/opt/arkiv/.env` 尚未新增 `OSS_CDN_DOMAIN` 且未部署；`cdn.iwujiang.cc` 状态「正常运行」；HTTPS `cert-3jzxf` 已开启（TLSv1.2/1.3 可用、HTTPS 证书匹配）、HTTP/2 与 HTTP→HTTPS 301 已生效；回源配置 HTTPS/443 已配置成功、私有 Bucket 回源未授权关闭；Range 回源已选择开启（512 KB）；性能优化关闭压缩/优化、忽略参数正确；访问控制未设置；**缓存过期时间规则已添加：地址 `/*`、类型目录、0秒、各项缓存策略关闭、权重 99、规则条件不使用，当前状态「配置中」需等配置成功**，其余缓存 tab 保持空/未设置；**外部只读验证已通过：DNS/CNAME 正确、证书正确、HTTP 301、HTTPS 未签名 403、CORS 预检与响应头正确、`X-Cache: MISS` 且 cachetime 0**；**2026-12-30 已用本地 `.env` + 现有 `dev/` 对象（只读）与临时 `dev/__cdn_verify__/` 测试对象（已删除）完成真实签名 URL 经 CDN 验证**：预览 200、字节一致、Range 206、中文文件名 attachment、篡改/未签名 403、删除后 404、`X-Cache: MISS`/`x-swift-cachetime: 0`、CORS 响应头正常；生产 `/opt/arkiv/.env` 尚未新增 `OSS_CDN_DOMAIN` 且未部署，浏览器端整链路、缓存规则状态「配置成功」与控制台证书/预算提醒仍待用户验收 |
| 本次更新 | 2026-12-30：同步需求 v0.7 与 v0.6 归档；应用侧 `OSS_CDN_DOMAIN`/`ossSignedUrlDomain`/设置页/测试已完成（4.3、第 4 章状态、3.7/3.9 表）；使用本地 `.env` + `dev/` 对象完成真实签名 URL 经 CDN 的 200/Range 206/中文名/字节一致/篡改 403/删除失效/不缓存/CORS 验证（临时测试对象已清理）；保留浏览器整链路、缓存规则最终状态与生产 `.env` 部署为待办。2026-12-29：新增 3.8「外部只读验证结果（2026-12-29）」记录实测 DNS、证书、TLS1.2/1.3、HTTP 301、未签名 403、CORS 生产/本地/未配置来源、CDN 响应头与 X-Cache；更新 2.5.3 缓存规则截图核对（`/*` 目录 0秒 权重99 状态配置中，等待配置成功）；保留 2.4.2 Range 回源、2.5.2 忽略参数、2.3.4/2.4.1/2.7.1 核对 |
| 关联文档 | [需求文档.md](../需求文档.md)（v0.7）、[docs/OSS-PREPARATION.md](./OSS-PREPARATION.md)、[docs/DEPLOYMENT.md](./DEPLOYMENT.md)、[docs/GO-LIVE-CHECKLIST.md](./GO-LIVE-CHECKLIST.md) |

> **范围说明**：CDN 加速扩展已纳入需求文档 v0.7（2026-12-29 已确认），v0.6 需求/TODO/handoffs 已归档至 `docs/archive/oss-v0.6/`。应用侧 `OSS_CDN_DOMAIN` 代码、测试、设置页展示与文档同步已于 2026-12-30 完成；本手册保留控制台操作步骤与验收方法，真实签名 URL 链路验收、缓存规则最终状态与生产部署仍以实际执行结果为准，未验证项不得写成已完成。

---

## 0. 先看结论与红线

### 0.1 推荐链路（先看懂再操作）

```text
┌─────────────────────────────────────────────────────────────────────┐
│ 上传（不变）                                                         │
│ 浏览器 ──STS + UploadPart──▶ https://oss.iwujiang.cc ──▶ OSS Bucket │
│                              （自定义域名直连，CORS 仍由 Bucket 管理）│
└─────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────┐
│ 预览 / 下载（新增 CDN 加速）                                          │
│ 浏览器 ──▶ https://arkiv.iwujiang.cc/api/files/:id/signed-url         │
│                    │ 服务端签发 OSS 签名 URL（Host 改为 CDN 域名）      │
│                    ▼                                                 │
│ 浏览器 ──▶ https://cdn.iwujiang.cc/arkiv/...?OSSAccessKeyId=...      │
│                    │ CDN 回源（HTTPS，源站推荐 OSS域名 Bucket 域名，   │
│                    │ 备选源站域名 oss.iwujiang.cc）                    │
│                    ▼                                                 │
│      OSS Bucket 源站 /arkiv/...?（原样透传 query）                    │
│                    │ OSS 校验 STS 签名 / 对象是否存在 / Range          │
│                    ▼                                                 │
│                  OSS Bucket（私有，阻止公共访问保持开启）               │
└─────────────────────────────────────────────────────────────────────┘

SVG 预览：仍走服务端代理 GET /api/files/:id/content（不经过 CDN）
服务端 OSS API：仍走内网 Endpoint（不受 CDN 影响）
```

**域名职责必须分离：**

| 域名 | 用途 | 是否改动 |
| --- | --- | --- |
| `https://oss.iwujiang.cc` | 浏览器 STS 分片直传；OSS 现有自定义域名；CDN 回源的备选源站 | **不改**（CNAME、证书托管、Bucket 绑定、CORS 全部保持现状） |
| `https://cdn.iwujiang.cc` | CDN 加速域名，仅承接 OSS 文件的预览 / 下载 GET 请求 | **新增** |
| `https://arkiv.iwujiang.cc` | arkiv 应用页面与 `/api` 接口 | **不改** |

> 如果更希望使用其他未占用的子域名（如 `file.iwujiang.cc`），可以替换全文的 `cdn.iwujiang.cc`，但必须保证：DNS、CDN 控制台、HTTPS 证书、应用 `OSS_CDN_DOMAIN` 四处完全一致。操作前先用 `dig` 确认目标子域名没有 A/CNAME 记录（2026-12-29 查询 `cdn.iwujiang.cc`、`file.iwujiang.cc` 均无记录）。

### 0.2 必须遵守的红线

1. **不要把 `oss.iwujiang.cc` 直接配置成 CDN 加速域名**。该域名同时承担浏览器 STS 分片直传；一旦 CNAME 改为指向 CDN，上传请求会经过 CDN，可能破坏断点续传、CORS 预检、STS 请求头和上传稳定性，且证书需要迁到 CDN。本手册采用「新增 `cdn.iwujiang.cc`」方案。
2. **不要修改 OSS 控制台里 `oss.iwujiang.cc` 这一行**：不修改它的 CNAME、不解绑、不重新托管证书、不改 OSS Bucket CORS、不改 Bucket 私有/阻止公共访问状态。
3. **不要开启 CDN「私有 Bucket 回源」**。当前 arkiv 的访问控制完全依赖「服务端签发的短期 OSS 签名 URL」；开启私有 Bucket 回源会让 CDN 用自己的角色绕过 OSS 签名读取私有对象。源站优先选「OSS域名」的 Bucket 默认域名，或备选「源站域名」`oss.iwujiang.cc`；若控制台要求为私有 Bucket 授权，请改用「源站域名 `oss.iwujiang.cc`」方式，不要授权 CDN 访问 Bucket。
4. **CDN 缓存必须设为「不缓存（0 秒）」**。原因：
   - 删除文件后必须**立即**失效，缓存会让旧对象在 TTL 内继续可访问；
   - 签名过期后必须**立即**失效，缓存会让过期签名继续命中；
   - 若 CDN 缓存键忽略 query，任何知道对象键的人都可能命中缓存，造成越权访问。
5. **不要开启 CDN URL 鉴权（A/B/C 鉴权）**。当前应用使用 OSS 签名 URL（`OSSAccessKeyId`/`Expires`/`Signature`/`security-token`），不是 CDN 鉴权；两者不要叠加。
6. **不要修改应用现有 `OSS_CUSTOM_DOMAIN`**。在应用侧代码支持 `OSS_CDN_DOMAIN` 之前，`OSS_CUSTOM_DOMAIN` 必须保持 `https://oss.iwujiang.cc`；直接把 `OSS_CUSTOM_DOMAIN` 改成 CDN 域名会让浏览器分片直传打到 CDN，破坏上传。
7. **不要把签名 URL、AccessKey/Secret、SecurityToken 写入文档、聊天、录屏、日志或 Git**。本手册所有验证命令里的签名 URL 都请在本地 shell 变量中使用，验证完不要保留。
8. **不要关闭 Bucket 私有/阻止公共访问**，不要配置公开读前缀或永久公开链接。

### 0.3 关于费用（重要）

CDN 开通后按实际用量计费，且本方案为保证「删除/过期立即失效」采用**不缓存**：

- 每次预览/下载仍会从 CDN 回源到 OSS，因此会产生 **CDN 侧流量/请求费用 + OSS 侧回源流量费用**（具体计费项、免费额度、资源包以阿里云费用中心当前账单为准）。
- 不缓存时，CDN 的主要收益是接入加速（就近接入、TLS/HTTP2 优化、骨干网回源），而不是边缘缓存命中；**可能比直连 OSS 更贵**。
- 上传仍直传 `oss.iwujiang.cc`，不经过 CDN，不会增加 CDN 上传流量费用。
- 建议上线前在「费用中心」设置月度预算/余额提醒，先小流量观察账单；是否购买 CDN 资源包按实际用量决定，不必现在购买。

---

## 1. 操作前核对

操作前逐项确认，避免改错对象：

- [ ] 阿里云账号已开通 CDN 服务（截图显示 CDN 概览可进入；建议使用与 OSS 相同的主账号操作）。
- [ ] Bucket 信息正确：
  - Bucket：`arkiv-files-prod-7k2m`
  - 地域：华南 1（深圳），`oss-cn-shenzhen`
  - 读写权限：私有；阻止公共访问：已开启；版本控制：关闭
- [ ] 现有 OSS 自定义域名状态正确（2026-12-24 已验收）：
  - `oss.iwujiang.cc` 已绑定到 `arkiv-files-prod-7k2m`
  - `oss.iwujiang.cc` CNAME → `arkiv-files-prod-7k2m.cn-shenzhen.taihangrda.cn.`
  - `oss.iwujiang.cc` 的 HTTPS 证书托管有效（当前证书 `cert-aia78`，到期 **2027-03-22 23:59**）
- [ ] 现有 Bucket CORS 保持不变（5 个来源：`https://arkiv.iwujiang.cc`、`http://localhost:5173`、`http://127.0.0.1:5173`、`http://localhost:3000`、`http://127.0.0.1:3000`；Methods GET/POST/PUT/DELETE/HEAD；Allow Headers `*`；Expose Headers 6 项每行一个；缓存 600 秒；`Vary: Origin`）。
- [ ] 确认 `iwujiang.cc` 在阿里云已备案且可添加 `cdn` 子域名解析；如果 CDN 控制台提示「域名未备案」，先按控制台提示确认/处理 ICP 备案，或改用已完成备案的主域名下其他子域名；不要为了绕过而选海外区域后直接对外使用（本系统面向中国大陆访问，推荐「仅中国内地」）。
- [ ] **首次添加 CDN 域名需要验证域名归属权**：本手册采用 **DNS 解析验证（TXT 记录）**，无需文件验证（见 2.1.1）。操作前可顺手检查是否已有 `verification.iwujiang.cc` 的 TXT 记录；如有其他服务的 TXT 记录，**不要删除**，新增一条即可。
- [ ] 操作前在本地确认目标子域名无记录：

```bash
dig +short cdn.iwujiang.cc CNAME
dig +short cdn.iwujiang.cc A
# 预期均无输出（无记录）；如果已有记录，先确认用途，不要直接覆盖
```

- [ ] 确认 `oss.iwujiang.cc` 当前解析未被改动（留作事后对照）：

```bash
dig +short oss.iwujiang.cc CNAME
# 预期：arkiv-files-prod-7k2m.cn-shenzhen.taihangrda.cn.
```

> **注意**：现有 `oss.iwujiang.cc` 证书 `cert-aia78` 的 SAN 仅包含 `oss.iwujiang.cc,www.oss.iwujiang.cc`，**不能用于 `cdn.iwujiang.cc`**。新增 CDN 域名必须准备覆盖 `cdn.iwujiang.cc` 的新证书（下面 2.3 节）。

---

## 2. 阿里云 CDN 控制台操作步骤

> 控制台界面名称可能随版本略有差异，以下以 2026-12 经典 CDN 控制台为准；**核心是参数值，不是按钮位置**。截图中的「推荐使用下一代 CDN - 边缘安全加速 ESA」是另一个产品，本手册不涉及，请不要点「立即体验」切换产品。

### 2.1 添加加速域名

进入 **CDN 控制台**（<https://cdn.console.aliyun.com/>）→ 左侧 **内容分发服务 → 域名管理** → **添加域名**。

> **不要**从 OSS 控制台「域名管理」里直接点击 `oss.iwujiang.cc` 这一行的「阿里云 CDN 加速 → 配置」来把当前域名切成 CDN。若该入口只允许另填新的加速域名且不修改 `oss.iwujiang.cc`，也必须逐项核对下面参数；最稳妥是直接在 CDN 控制台手动添加。

**填写顺序（首次添加域名）：**

1. 加速区域选「仅中国内地」，加速域名填 `cdn.iwujiang.cc`；
2. 页面会展开「由于您是首次添加该域名，您需要在验证该域名的归属权后，才能添加该域名」面板 → **先完成 2.1.1 的 DNS TXT 验证**；
3. 验证通过后，继续选择业务类型（把默认的「图片小文件」改为「大文件下载」）、资源分组（默认即可）、源站信息等，按表填写并提交。

按下表填写表单其余字段：

| 字段 | 填写值 | 说明 |
| --- | --- | --- |
| 加速域名 | `cdn.iwujiang.cc` | 必须是未使用的子域名；**不要填 `oss.iwujiang.cc`**；不要填通配符 |
| 加速区域 | **仅中国内地**（推荐；如确有海外访问需求再评估「全球」） | OSS 在深圳；中国内地访问为主。选全球会涉及海外节点与合规/计费差异，首次配置建议仅中国内地 |
| 业务类型 | **大文件下载**（下拉默认可能是「图片小文件」，请改选「大文件下载」；若控制台没有该选项，选「视音频点播」或支持 Range 的静态文件类型） | 本系统包含大 PDF、视频、音频、压缩包等，不能只按图片小文件优化；不要选「全站加速/ESA」等动态产品。若主要场景是视频播放，可选「视音频点播」；关键仍是后面的 Range 回源与不缓存 |
| 资源分组 | 默认资源组 / 不选 | 非必需；不要为此改动已有 Bucket 资源组 |
| 源站信息 | 详见 2.1.2：**推荐选「OSS域名」**，域名选 `arkiv-files-prod-7k2m.oss-cn-shenzhen.aliyuncs.com` | 新版弹窗里「OSS域名」是原生 OSS 源站，控制台提示「OSS作为源站，可为您节省更多回源流量费用」；**不要开启/授权私有 Bucket 回源**。备选是「源站域名」填 `oss.iwujiang.cc` |
| 源站优先级 | 主 | 单源站默认选主 |
| 源站权重 | `10` | 默认即可 |
| 端口 | `443` | 回源 HTTPS；不要保留默认的 80；若后续回源配置有协议选择，确保为 HTTPS |
| 协议 / 回源协议 | `HTTPS` | 不要选 HTTP；OSS域名源站到 Bucket 域名 / 源站域名模式到 `oss.iwujiang.cc` 都必须走 HTTPS |
| 回源 HOST | OSS域名模式：保持控制台默认（Bucket OSS 域名）；源站域名模式：`oss.iwujiang.cc` | 源站需要校验 Host 时必须匹配；不要把回源 HOST 留成加速域名 `cdn.iwujiang.cc` |
| 私有 Bucket 回源 | **关闭 / 不授权**（如果出现该开关） | 开启会绕过 OSS 签名读取私有对象；本方案禁止开启 |
| 其他（IPv6、源站探测等） | 默认关闭即可 | 非必需；IPv6 可按需后续开启，首次不启用减少变量 |

#### 2.1.2 新版控制台「源站信息」怎么填（弹窗逐项）

当前控制台在「添加域名」页的「源站信息」需要点击 **新增源站信息** 打开弹窗。弹窗中的单选项为：**OSS域名 / IP / 源站域名 / 函数计算域名**；优先级为主/备，权重默认 10，端口默认 80。按下表填写：

**推荐方案（原生 OSS 源站，可节省回源流量费用）：**

| 弹窗字段 | 填写值 |
| --- | --- |
| 源站信息（单选） | 选择 **OSS域名** |
| 域名（下拉） | 选择 **`arkiv-files-prod-7k2m.oss-cn-shenzhen.aliyuncs.com`**（页面列出的当前账号 Bucket 默认域名）；**不要选「自定义OSS源站」**，也不要用函数计算域名 |
| 优先级 | **主** |
| 权重 | `10`（默认即可） |
| 端口 | 把默认 `80` 改为 **`443`**（HTTPS 回源） |
| 操作 | 点击 **确定**，回到「源站信息」列表确认已出现该条记录（优先级主、权重 10、端口 443） |

**备选方案（如果 OSS域名源站后续验证异常，或你更希望显式使用自定义域名）：**

| 弹窗字段 | 填写值 |
| --- | --- |
| 源站信息（单选） | 选择 **源站域名** |
| 域名 | `oss.iwujiang.cc` |
| 优先级 | 主 |
| 权重 | `10` |
| 端口 | `443` |
| 操作 | 点击 **确定**；后续在「回源配置」里确认回源协议 HTTPS、回源 HOST 与回源 SNI 均为 `oss.iwujiang.cc` |

注意事项：

- **不要选 IP**：不要填 ECS 公网 IP `120.76.43.51`，大文件流量不能经过 ECS 带宽；也不要填其他无关 IP。
- **不要选「自定义OSS源站」**：当前账号的 Bucket 已在下拉列表里；自定义 OSS 源站是给其他/跨账号 Bucket 使用的，容易填错导致回源失败或跨账号计费/权限问题。
- **不要开启/授权「私有 Bucket 回源」**：选择 OSS域名源站本身不等于要授权私有 Bucket 回源；后续在「回源配置」里保持关闭。签名 URL 的 OSS 签名参数由 CDN 原样透传到 OSS，由 OSS 自己校验；如果开启私有 Bucket 回源，CDN 可能绕过签名直接读取私有对象，造成未签名也能访问。
- 提交源站信息后，勾选页面底部 **「我理解并同意以上合规承诺 数据跨境合规承诺」**（按实际页面要求），再点 **下一步**。
- 如果选择 OSS域名源站并填写端口 443 时页面校验不通过，可先选源站域名方案（`oss.iwujiang.cc` + 443），并在域名创建后的「回源配置」中核对回源协议/端口为 HTTPS/443。

#### 2.1.1 首次添加域名：域名归属权验证（DNS TXT 方式，推荐）

当前截图页面显示「由于您是首次添加该域名，您需要在验证该域名的归属权后，才能添加该域名」，并默认展开 **方法1：DNS解析验证**。按下面步骤完成，**不要切到方法2：文件验证**（文件验证需要 `cdn.iwujiang.cc` 已经能访问某个 Web 根目录并放置验证文件；目前该域名还没有站点/回源，不适用）。

**第 1 步：查看并复制 CDN 页面给出的 TXT 信息**

页面会显示类似以下表格（**以下记录值仅为格式示例，实际操作时请从你当前的控制台页面复制，不要照抄示例，也不要把真实 token 写入文档/仓库**）：

| 记录类型 | 主机记录 | 记录值 |
| --- | --- | --- |
| `TXT` | `verification` | `verify_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx`（以控制台页面实际显示为准） |

注意：

- 主机记录是 **`verification`**，不是 `cdn`，也不是 `_dnsauth.cdn`（后者是申请 SSL 证书用的，不要混用）。
- 记录值必须是页面显示的完整字符串（通常以 `verify_` 开头），**区分大小写、不要加引号、不要带空格或换行**。
- 这个验证面板只在你当前添加域名的页面出现；复制好后不要关闭页面，等会儿还要回来点「点击验证」。

**第 2 步：到云解析 DNS 添加 TXT 记录**

进入 **云解析 DNS 控制台 → 公网权威解析 → iwujiang.cc → 解析设置 → 添加记录**，填写：

| 字段 | 填写值 |
| --- | --- |
| 记录类型 | `TXT` |
| 主机记录 | `verification` |
| 解析请求来源 / 线路 | 默认 |
| 记录值 | 粘贴 CDN 页面显示的完整 `verify_...` 记录值（不要改字符） |
| TTL | `600`（或 10 分钟） |

点击确认保存。说明：

- 这条 TXT 记录生成的是 `verification.iwujiang.cc`，与稍后要添加的 `cdn` CNAME 记录（`cdn.iwujiang.cc`）**互不冲突**，两条记录都要保留到各自用途完成。
- 如果 `verification` 主机记录下已有其他服务的 TXT 记录，**不要删除或覆盖它**；在云解析中新增一条 TXT 记录即可（同一主机名允许多条 TXT 并行存在）。
- 不要把 `verification` TXT 记录加在 `cdn` 主机记录上，也不要在 `oss` 主机记录上做任何改动。

**第 3 步：等待解析生效并本地验证**

```bash
# 等待 1–5 分钟（受 TTL 与 DNS 缓存影响）后检查
dig +short TXT verification.iwujiang.cc
# 预期：输出中包含与 CDN 页面完全一致的 "verify_..."（外侧双引号是 TXT 记录的正常显示格式）

# 如果本地递归 DNS 有缓存，指定阿里公共 DNS 再确认
dig +short TXT @223.5.5.5 verification.iwujiang.cc
```

> 如果本地 `dig +short TXT verification.iwujiang.cc` 没有输出，但 `@223.5.5.5` 能返回与页面一致的 `verify_...`，说明是本机/路由器/运营商递归 DNS 缓存了之前的空结果，**不是记录配置错误**；以公共/权威 DNS 为准，可直接回 CDN 页面点「点击验证」，或刷新本机 DNS 缓存/换网络后重试。

**第 4 步：回到 CDN 页面完成验证**

1. 回到刚才「添加域名」页面的归属权验证面板；
2. 选择 **方法1：DNS解析验证** 下的 **「已配置」** 单选（页面可能自动切换/刷新，以实际为准）；
3. 点击蓝色 **「点击验证」** 按钮；
4. 预期页面提示验证成功 / 状态变为已验证，验证面板收起或解锁后续表单；
5. 验证通过后继续填业务类型（改为「大文件下载」）、资源分组、源站信息等，按 2.1 表格完成后提交。

**如果验证失败（页面提示待验证/验证不通过）：**

1. 确认云解析添加的是 `iwujiang.cc` 下的 `verification` 主机记录，类型为 `TXT`，而不是 `cdn` 或 `oss` 主机；
2. 重新从 CDN 页面复制记录值，逐字符核对（大小写、下划线、是否多/少字符、是否误加引号或空格）；
3. 等待 5–10 分钟后重试（DNS 生效需要时间；必要时用 `dig +short TXT @223.5.5.5 verification.iwujiang.cc` 确认公网已能查到）；
4. 确认 `verification` 主机没有冲突的 CNAME 记录；如有其他无关 TXT 记录，保留它们，只确保 CDN 要求的 `verify_...` 值存在；
5. 多次等待后仍失败，可在云解析控制台确认记录已保存并处于启用状态，或刷新 CDN 页面重新发起添加域名流程（必要时联系阿里云支持）。

**验证成功后验证记录怎么处理：**

- 建议保留 `verification` TXT 记录（它不影响 `cdn`/`oss` 解析）；如后续确认不再需要，可等 CDN 域名状态变为「正常运行」后再删除，但**绝对不要删除或改动 `oss` 的 CNAME 记录、`cdn` 的 CNAME 记录和 OSS 证书**。

提交后：

1. 域名列表会出现 `cdn.iwujiang.cc`，初始状态通常为「配置中 / 待配置 CNAME」。
2. 在域名列表中复制控制台分配的 **CNAME 记录值**（形如 `cdn.iwujiang.cc.w.kunlunar.com` 或 `cdn.iwujiang.cc.w.cdngslb.com` 等，**以控制台实际显示为准，不要照抄示例**），然后按 2.2 节配置 `cdn` 的 CNAME 记录。
3. 域名归属权验证已在 2.1.1 完成；如果添加后控制台仍提示验证，先确认刚才的 TXT 记录仍存在，再回到域名列表按提示重新验证。

> 此时 OSS 控制台「域名管理」里 `oss.iwujiang.cc` 那一行的「阿里云 CDN 加速」仍然显示「未配置」，这是**正常且预期的**：因为加速域名是新的 `cdn.iwujiang.cc`，不是把 `oss.iwujiang.cc` 绑定到 CDN。不要为了让它变成「已配置」而去改 `oss.iwujiang.cc`。

### 2.2 配置 DNS CNAME

进入 **云解析 DNS 控制台 → 公网权威解析 → iwujiang.cc → 解析设置 → 添加记录**：

| 字段 | 填写值 |
| --- | --- |
| 主机记录 | `cdn` |
| 记录类型 | `CNAME` |
| 解析请求来源 / 线路 | 默认 |
| 记录值 | 粘贴 CDN 控制台为本域名分配的 CNAME（不是 `oss.iwujiang.cc` 的 CNAME） |
| TTL | `600`（首次调试可临时 120，稳定后改回 600） |

保存后验证：

```bash
dig +short cdn.iwujiang.cc CNAME
# 预期：与控制台显示的 CNAME 值一致（结尾带点）

dig +short cdn.iwujiang.cc A
# 预期：返回 CDN 节点 IP（具体 IP 会变化）
```

等待几分钟后回到 CDN 控制台「域名管理」刷新，域名状态应变为 **正常运行 / 已配置**。状态生效通常需要几分钟到 10–30 分钟；如果仍显示待配置，先确认 DNS 已生效且 CNAME 未被其他记录覆盖。

**再次确认没有动到 `oss` 记录：**

```bash
dig +short oss.iwujiang.cc CNAME
# 预期仍为：arkiv-files-prod-7k2m.cn-shenzhen.taihangrda.cn.
```

#### 2.2.1 域名状态显示「配置中」、操作列按钮点不了怎么办？

添加域名并配置好 CNAME 后，域名管理列表出现下面状态是**正常且预期的**：

| 列 | 显示 | 含义 |
| --- | --- | --- |
| CNAME 状态 | **已配置**（绿色） | DNS 已检测到 CNAME，说明解析记录基本正确（不代表 CDN 配置已部署完） |
| 状态 | **配置中**（橙色圆点） | CDN 正在部署/下发加速域名的配置；此期间平台会禁用「管理 / 快捷配置 / 复制配置 / 更多」等操作按钮，避免配置冲突 |
| HTTPS | **未开启** | 还没绑定证书；等域名状态正常后再在「管理 → HTTPS 配置」开启 |

**结论：是的，需要等一会儿；操作按钮灰/点不了不是 CNAME 填错，也不代表需要重新添加域名。**

处理方式：

1. **耐心等待并刷新列表**：首次添加域名通常几分钟到 10–30 分钟完成配置，偶尔可能更久（数小时）。可以每隔 5–10 分钟点右上角刷新按钮或刷新浏览器页面，等「状态」变为 **正常运行 / 已启用**（以控制台实际文案为准），此时「管理」等操作按钮会恢复可点。
2. **不要做的事**：
   - 不要删除域名后重新添加，也不要反复修改 `cdn.iwujiang.cc` 的 CNAME；
   - 不要修改/删除 `oss.iwujiang.cc` 的 CNAME、证书托管或 Bucket 配置；
   - 不要在「配置中」期间强行通过其他入口改回源/证书配置，等待状态完成后再按顺序做 2.3–2.7。
3. **可以并行做 HTTPS 证书申请**：域名「配置中」不影响去 SSL 证书服务申请 `cdn.iwujiang.cc` 的证书（见 2.3.1）。你可以先把证书申请/签发好，等域名状态「正常运行」且「管理」可点后，再点「管理 → HTTPS配置」选择证书并开启 HTTPS（见 2.3.2）。
4. **用本地命令确认 DNS 没问题**：

```bash
dig +short cdn.iwujiang.cc CNAME
# 预期：与控制台 CNAME 列一致（控制台显示可能被截断，复制完整值核对）

dig +short cdn.iwujiang.cc A
# 预期：能返回 CDN 节点 IP
```

5. **如果超过约 2 小时仍显示「配置中」**：
   - 退出重新登录/换浏览器无痕窗口刷新 CDN 域名管理页；
   - 确认 `cdn.iwujiang.cc` 的 CNAME 已保存且未被其他记录覆盖，且不存在同一主机名的 A/CNAME 冲突；
   - 确认加速区域「仅中国内地」对应的域名备案状态正常（备案信息同步可能有延迟，控制台提示最长约 8 小时）；
   - 查看 CDN 控制台右上角「服务诊断」/域名提示，或提交阿里云工单并提供域名 `cdn.iwujiang.cc` 与当前状态截图；**在状态恢复前不要继续改 CNAME 或删除重建**。

### 2.3 配置 HTTPS 证书与 TLS（当前下一步）

当前域名列表状态已为 **正常运行**，CNAME 状态 **已配置**，操作列「管理」已可点击；HTTPS 列显示 **未开启** 是正常的，因为还没有绑定证书。**现在就按本节完成 HTTPS 配置。**

> **不要复用 `oss.iwujiang.cc` 的证书**：现有 `cert-aia78` 的 SAN 只有 `oss.iwujiang.cc,www.oss.iwujiang.cc`，不包含 `cdn.iwujiang.cc`。必须为 `cdn.iwujiang.cc` 准备一张匹配的新证书（免费个人测试证书 90 天，或已有覆盖该域名的商业/通配符证书）。
>
> **建议顺序**：先按 2.3.1 准备好并签发证书 → 再按 2.3.2 在 CDN「管理 → HTTPS配置」绑定并开启 → 等 5–10 分钟按 2.3.3 验证 → 最后继续 2.4 回源配置 / 2.5 缓存配置 / 2.6 CORS。

#### 2.3.1 准备 `cdn.iwujiang.cc` 证书（三选一）

**方式 A（推荐，与之前 `oss.iwujiang.cc` 流程一致）：数字证书管理服务申请免费个人测试证书**

1. 使用同一个阿里云主账号，进入 **数字证书管理服务（SSL 证书）** 控制台（从阿里云控制台搜索「数字证书管理服务」或「SSL证书」进入）。
2. 进入 **证书管理 / 证书申请**，选择 **个人测试证书（免费版）**（界面名称以实际为准；如页面显示有免费额度/购买页应付 `¥0.00` 时再提交）。
3. 申请表单按下面填写：
   - 证书绑定域名：`cdn.iwujiang.cc`（只填这一个；不要填 `*.iwujiang.cc`，免费单域名证书不支持通配符）
   - 密钥算法：`RSA 2048`（默认）
   - CSR 生成方式：**系统生成**（必须，否则后续可能无法直接在 CDN/OSS 选择托管）
   - 联系人：选已有联系人（或按页面要求新建/验证）
   - 验证方式：**DNS 验证**（推荐；同账号下通常自动添加，也可按页面手动添加）
4. 提交后按页面提示完成 DNS 验证：
   - 若需要手动添加，到 **云解析 DNS → iwujiang.cc → 解析设置 → 添加记录**；
   - 记录类型：`TXT`
   - 主机记录：控制台显示的验证主机记录（通常为 `_dnsauth.cdn`，**以证书控制台实际显示为准**；不要填成 `verification` 或 `cdn`）
   - 记录值：复制证书控制台显示的验证值（逐字符一致，不要加引号/空格）
   - TTL：默认/600；保存后回到证书控制台点击验证（如有按钮），等待状态变为 **已签发**（通常几分钟到几十分钟）。
   - 说明：这条 `_dnsauth.cdn` TXT 与之前 CDN 归属权验证用的 `verification` TXT 是两条不同主机记录，**互不冲突**；不要删除 `verification`、`_dnsauth.oss` 或 `oss` 的任何记录。

**重要：证书验证 TXT 不是修改已有 `cdn` CNAME！**

云解析 `iwujiang.cc` 里需要同时保留下面这些**不同主机记录**，它们用途不同、互不冲突，不要互相覆盖：

| 主机记录 | 记录类型 | 记录值/指向 | 用途 | 是否可修改/删除 |
| --- | --- | --- | --- | --- |
| `cdn` | `CNAME` | CDN 控制台分配的 CNAME（当前如 `cdn.iwujiang.cc.w.kunlunea.com.`） | 把 CDN 加速域名指向 CDN 节点 | **绝对不要改**；改了就破坏 CDN 加速 |
| `verification` | `TXT` | CDN 页面给出的 `verify_...` | 首次添加 CDN 域名归属权验证 | 可保留；不要覆盖无关 TXT |
| `_dnsauth.cdn` | `TXT` | 证书控制台给出的验证值 | `cdn.iwujiang.cc` 证书 DNS 验证 | 证书签发并完成部署前**不要删除/修改** |
| `_dnsauth.oss` | `TXT` | 之前 oss 证书验证值 | `oss.iwujiang.cc` 证书验证 | 不要动 |
| `oss` | `CNAME` | `arkiv-files-prod-7k2m.cn-shenzhen.taihangrda.cn.` | OSS 自定义域名（上传/备选源站） | **绝对不要改** |

- 证书页面提示「去域名控制台添加 DNS 解析记录」，指的是添加 **`_dnsauth.cdn` 的 TXT 记录**，不是去编辑 `cdn` 的 CNAME。
- 如果你打开云解析时看到的是「编辑记录：cdn / CNAME」，请直接点 **取消**，不要改 `cdn` 的 CNAME；应点 **添加记录** 新建 `_dnsauth.cdn` 的 TXT（如果还没添加的话）。
- 如果证书页面已显示「DNS 校验成功」，且 `dig +short TXT _dnsauth.cdn.iwujiang.cc` 能查到值，说明验证记录已存在，**无需重复添加、也无需修改 CNAME**，直接等待 CA 签发即可。

5. **提交审核后看到「DNS 校验成功，请等待证书颁发机构（CA）完成 DNS 信息验证后签发证书」是正常等待状态，不是失败**：
   - 关闭弹窗后可刷新「SSL 证书管理」列表，证书可能显示为「待申请 → 审核中 → 已签发」（以实际列表为准）；
   - **不要重复提交申请、不要删除证书申请、不要删除或修改 `_dnsauth.cdn` TXT 记录**：页面明确提示「域名验证记录在证书签发后再删除，否则会因没有解析记录导致证书签发失败」；
   - DV 证书通常当天签发完成（可能数十分钟到数小时，以 CA 审核为准）；等待列表状态变为 **已签发**；
   - 等待期间可以先按 2.4 回源配置 / 2.5 缓存配置 / 2.6 CORS 去核对其他设置（不影响证书审核），但 **HTTPS 绑定必须等证书「已签发」后再做**。
6. 证书签发后，确认证书列表中能看到该证书，且**匹配域名包含 `cdn.iwujiang.cc`**；记录证书到期时间（免费个人测试证书通常 90 天），设置续期提醒；然后继续 2.3.2。

**方式 B：CDN 控制台「证书服务」申请 / 上传**

1. CDN 控制台 → 左侧 **边缘安全防护 → 证书服务**。
2. 按页面选择申请免费证书（若提供）或上传已有证书；证书域名必须是 `cdn.iwujiang.cc`（或 SAN 包含它）。
3. 若走申请流程，同样完成 DNS 验证并等待「已签发」；若走上传，需要提供完整证书链与私钥（**私钥不要发到聊天/文档/仓库**）。

**方式 C：使用已有证书**

如果你已有覆盖 `cdn.iwujiang.cc` 的商业证书或包含 `*.iwujiang.cc` 的通配符证书：在证书服务中上传证书链与私钥，确认 SAN 包含 `cdn.iwujiang.cc`，且证书在有效期内。

**证书准备阶段常见问题：**

- 免费证书申请页要求付费/无额度：不要误买不必要套餐；可先在证书列表确认是否有其他可用证书，或使用 CDN 证书服务/已有证书。
- 提交申请时弹出 RAM 服务角色快速授权（如 `AliyunCASDefaultRole`）：属于证书服务正常授权流程，按提示完成手机验证即可（免费，和项目 RAM 用户/AccessKey 无关），不要删项目用的 RAM 角色。
- 验证一直失败：先用 `dig +short TXT _dnsauth.cdn.iwujiang.cc` 检查（主机名以控制台为准）；对比控制台记录值；等待几分钟后重试；不要删除其他 TXT/CNAME 记录。

#### 2.3.2 在 CDN 绑定证书并开启 HTTPS

现在回到 CDN 控制台（`cdn.iwujiang.cc` 状态为「正常运行」）：

1. 进入 **CDN 控制台 → 内容分发服务 → 域名管理**，找到 `cdn.iwujiang.cc` 这一行，点击操作列的 **「管理」**（现在已可点击）。
2. 进入域名管理页后，在左侧菜单/顶部标签中找到 **「HTTPS配置」**（有的版本在「基本配置」下的 HTTPS 配置区域，以实际页面为准）。
3. 找到 **证书配置 / 证书信息** 区域，点击 **选择证书 / 修改配置 / 配置证书**。
4. 在证书下拉中选择刚签发的 **`cdn.iwujiang.cc` 证书**（若使用通配符证书则选对应证书；**必须等证书状态为「已签发」**，审核中/待申请不会出现在可用证书里）：
   - 下拉里找不到证书时：确认证书与 CDN 在同一阿里云账号、状态为「已签发」、SAN 匹配 `cdn.iwujiang.cc`；可使用面板里的「上传证书」或「申请证书」入口；上传时粘贴完整证书链（PEM）和私钥，保存。
   - 保存/确定证书配置。
5. 在该页面开启并核对以下开关：

| 配置项 | 建议值 | 说明 |
| --- | --- | --- |
| HTTPS 证书 | 选择 `cdn.iwujiang.cc` 证书 | 必须匹配域名；不要选 `cert-aia78` |
| 开启 HTTPS | **开启** | 关闭状态下浏览器仍走 HTTP，后续强制跳转也不会生效 |
| 强制 HTTPS 跳转 | **开启**（HTTP → HTTPS 301） | 防止 HTTP 明文访问；开启前确认证书已绑定成功 |
| TLS 版本 | **TLS 1.2 及以上**（建议同时开启 TLS 1.3，如可选） | 不启用过旧的 SSL/TLS 版本 |
| HTTP/2 | **开启** | 提升多资源预览加载体验；首次不必开启 HTTP/3 |
| OCSP 装订 | 默认/按需开启 | 非必需 |
| HSTS | 首次保持关闭/默认 | 如开启需确认所有子域名均支持 HTTPS，避免影响其他子域名 |

6. 点击 **确定 / 保存**，等待证书下发（通常 5–10 分钟，页面可能提示配置生效时间）。刷新域名管理列表，`cdn.iwujiang.cc` 的 **HTTPS** 列应从「未开启」变为「已开启」或显示证书已配置；如果仍显示未开启，等待几分钟刷新，或重新进入 HTTPS 配置确认保存成功。

> 如果保存后列表状态短暂回到「配置中」，按 2.2.1 等待即可；不要重复删除/重加域名。

#### 2.3.3 验证 HTTPS 是否生效

等待 5–10 分钟后在本地执行：

```bash
# 1) 检查线上证书是否匹配 cdn.iwujiang.cc 及有效期
openssl s_client -connect cdn.iwujiang.cc:443 \
  -servername cdn.iwujiang.cc </dev/null 2>/dev/null \
  | openssl x509 -noout -subject -issuer -dates

# 2) 检查 HTTP 是否 301 跳转到 HTTPS
curl -sS -I --max-time 20 http://cdn.iwujiang.cc/ | head -n 10
# 预期：HTTP/1.1 301（或 302）且 Location: https://cdn.iwujiang.cc/...

# 3) 未签名访问 HTTPS（私有 Bucket 预期返回 403，不是 200 文件内容）
curl -sS -D - -o /dev/null --max-time 20 https://cdn.iwujiang.cc/
# 预期：HTTP/... 403（OSS AccessDenied 或私有访问拒绝）；若返回 200 必须立刻排查
```

浏览器验证：直接打开 `https://cdn.iwujiang.cc/`，地址栏应显示有效 HTTPS 锁标识，同时页面显示 OSS 的 `AccessDenied` / 403（**这是正常现象**：Bucket 私有且没有签名）。如果浏览器提示证书不受信任/域名不匹配，回到 2.3.2 检查所选证书是否确实匹配 `cdn.iwujiang.cc` 并等证书下发。

> **下一步不要停在这里**：HTTPS 只是让 `https://cdn.iwujiang.cc` 可安全访问；还必须继续完成 **2.4 回源配置**（HTTPS、Range 回源、保留全部 query、私有 Bucket 回源保持关闭）、**2.5 缓存配置**（不缓存/0 秒）和 **2.6 CORS**，然后才能用签名 URL 做第 3 章验证。

> 记录两个证书的到期日：`oss.iwujiang.cc`（当前 2027-03-22；浏览器直传仍依赖它，源站域名备选模式回源也依赖它）与 `cdn.iwujiang.cc`（当前证书 `cert-3jzxf`，到期 **2027-03-29 07:59:59**；免费证书有效期较短，需提前续期）。两个证书任一过期都会导致对应链路失败，分别设置续期提醒（建议 2027-02-20 开始关注/申请新证书，先处理先到期的 `oss.iwujiang.cc`）。

#### 2.3.4 当前 HTTPS 配置核对结果（2026-12-29 截图）

按当前 CDN 控制台「cdn.iwujiang.cc → HTTPS配置」截图核对：

| 配置项 | 当前值 | 结论 | 需要操作 |
| --- | --- | --- | --- |
| 域名状态 | 正常运行 | ✅ 正常 | 无 |
| HTTPS 证书 | 已开启；证书 `cert-3jzxf`，DigiCert Inc，匹配域名 `cdn.iwujiang.cc,www.cdn.iwujiang.cc`，到期 2027-03-29 07:59:59 | ✅ 已正确绑定匹配 `cdn.iwujiang.cc` 的证书 | 无需改；记录到期日并设续期提醒（免费证书有效期短，页面提示免费证书续签政策可能有调整，到期前提前申请新证书并部署） |
| HTTP/2 | 已开启（绿色） | ✅ 正确 | 无 |
| 协议重定向 | HTTP -> HTTPS | ✅ 已开启强制跳转 | 无；用 `curl -I http://cdn.iwujiang.cc/` 复验 301 |
| TLS 加密套件与协议版本 | 全部默认；**TLSv1.0 未开启、TLSv1.1 未开启**、TLSv1.2 已开启、TLSv1.3 已开启 | ✅ 已按要求关闭旧协议并保留 TLSv1.2/1.3 | 无需再改；用 `openssl s_client -tls1_1` 复验失败即可 |
| OCSP Stapling | 关闭 | 可接受（可选优化） | 可保持关闭；想减少部分客户端证书校验延迟可后续开启，非必需 |
| HSTS | 关闭 | 可接受（首次建议默认关闭） | 可保持关闭；如后续确认整个 `cdn.iwujiang.cc` 长期仅 HTTPS，可按需开启 |
| 客户端证书认证 | 关闭 | ✅ 正确 | 不要开启；访问控制由 OSS 签名 URL 负责 |
| 证书 `www.cdn.iwujiang.cc` | 仅在证书 SAN 中（云盾证书赠送） | 正常，不影响 | 本项目只使用 `cdn.iwujiang.cc`，无需绑定 `www.cdn.iwujiang.cc` |

**TLSv1.0 / TLSv1.1 已关闭（2026-12-29 截图确认 ✅）。** 保留 TLSv1.2、TLSv1.3 即可；用下面命令复验：

```bash
# 预期 TLSv1.0/1.1 握手失败（不再协商成功）
openssl s_client -connect cdn.iwujiang.cc:443 -servername cdn.iwujiang.cc -tls1_1 </dev/null 2>&1 | tail -n 5
# 预期 TLSv1.2/1.3 正常并显示证书
openssl s_client -connect cdn.iwujiang.cc:443 -servername cdn.iwujiang.cc </dev/null 2>/dev/null | openssl x509 -noout -subject -issuer -dates
```

> HTTPS 配置已基本就绪；**下一步继续核对 2.4 回源配置（见 2.4.1 截图核对结果）、2.5 缓存配置（必须不缓存）、2.6 CORS、2.7 其他访问控制与性能优化**，不要只停在 HTTPS。

### 2.4 回源配置（最关键）

进入域名管理 → `cdn.iwujiang.cc` → **管理 → 回源配置**，逐项核对：

| 配置项 | 必须设置 | 原因 |
| --- | --- | --- |
| 回源协议 | HTTPS | 保证回源到 OSS 走 TLS；若选 HTTP 会被 OSS 拒绝或产生明文链路 |
| 回源 HOST | 源站为 OSS域名：保持控制台默认（Bucket OSS 域名）；源站为源站域名：填 `oss.iwujiang.cc` | OSS 根据 Host 识别 Bucket/自定义域名；不要把回源 HOST 留成 `cdn.iwujiang.cc`，否则 OSS 返回 404/403 |
| 回源 SNI | 与所选源站一致：OSS域名保持默认 Bucket 域名；源站域名填 `oss.iwujiang.cc`（若控制台单独提供 SNI 字段） | 与回源 Host 一致，确保 OSS 返回正确证书 |
| Range 回源 | **开启** | PDF 分段加载、视频拖动进度、大文件断点续传依赖 Range → OSS 返回 206 |
| 回源参数 / 过滤参数 | **保留全部 query 参数 / 不忽略任何参数**（不同版本名称可能为「回源参数」「过滤参数」「缓存键」） | OSS 签名参数都在查询串中：`OSSAccessKeyId`、`Expires`、`Signature`、`security-token`、`response-content-disposition`；任何一个丢失或被改写都会导致 403 或下载文件名失效 |
| 回源 HTTP 请求头 | 不要覆盖 `Host`、`Authorization`、`x-oss-*`；确保 `Range`、`Origin` 可透传（默认透传即可） | OSS 签名校验/跨域/Range 需要这些请求头 |
| 私有 Bucket 回源 | **关闭 / 不授权** | 保持 OSS 签名是唯一访问凭证；绝不让 CDN 角色绕过签名访问私有对象 |
| 回源跟随 301/302 | 关闭（默认） | OSS 源站不产生重定向；避免异常跳转 |
| 回源超时 | 保持默认或适当调大（如连接 10s / 读取 60s） | 大文件流式下载不要被过短超时中断 |
| 源站健康检查 / 负载均衡 | 单源站默认即可 | 无需配置多源 |

> **关于 query 透传**：本系统签名 URL 的 query 同时包含 STS 临时凭证与响应控制参数。CDN 必须原样转发整条查询串，不能做参数排序、删除、重写。验证时请用带中文文件名的下载与 Range 请求同时测试（见第 3 章），不能只看一个普通图片能否打开。

#### 2.4.1 当前回源配置核对结果（2026-12-29 截图）

按当前「cdn.iwujiang.cc → 回源配置」截图核对：

| 配置项 | 当前值 | 结论 | 需要操作 |
| --- | --- | --- | --- |
| 默认回源 HOST | 已开启；类型「源站域名」；地址 `arkiv-files-prod-7k2m.oss-cn-shenzhen.aliyuncs.com` | ✅ 正确（与 OSS域名源站匹配） | 无需改 |
| 指定源站回源 HOST | 没有数据 | ✅ 正确 | 无需添加 |
| 回源协议 | 开关开启；协议类型 `HTTPS`；HTTPS 端口 `443`；页面显示「配置中」 | ✅ 配置正确，等待生效 | 点击「刷新」等待变为配置成功/已生效；无需改协议 |
| 阿里云 OSS 私有 Bucket 回源 | 角色授权未授权（有「点击授权」按钮）；状态关闭 | ✅ **正确，必须保持关闭** | **不要点「点击授权」**，不要开启该功能；否则 CDN 可绕过 OSS 签名访问私有对象 |
| 指定回源 SNI | 一条规则：源站地址「全部」、SNI HOST「跟随回源 HOST」、长连接 SNI 关闭 | ✅ 正确（等价于使用 Bucket 域名作为 SNI） | 无需改 |
| 默认回源 SNI | 已关闭 | ✅ 可接受（指定回源 SNI 已跟随回源 HOST，生效的是指定规则） | 无需改；如回源 HTTPS 报证书/SNI 错再核查 |
| Common Name 白名单 | 关闭 | ✅ 正确 | 保持关闭，不要开启 |
| 回源 HTTP 请求超时时间 | 30 秒 | ✅ 可接受 | 可保持 30 秒；如大文件回源偶发超时再调大到 60 秒 |
| 高级回源 | 没有数据 | ✅ 正确 | 无需配置 |
| 回源 301/302 跟随 | 关闭 | ✅ 正确 | 保持关闭 |
| IPv6 回源 | 优先使用 IPv6 / 回源跟随 / 回源 IPv4/IPv6 轮询均未开启 | ✅ 正确 | 保持关闭（首次不启用减少变量） |
| 修改出站请求头 | 没有数据 | ✅ 正确 | 不要添加/覆盖 `Host`、`Authorization`、`x-oss-*` |
| 修改入站响应头 | 没有数据 | ✅ 正确 | 无需配置（CORS 单独按 2.6 处理） |
| 重写回源路径 | 没有数据 | ✅ 正确 | 不要重写路径（对象键必须原样透传） |
| 重写回源参数 | 功能开关关闭 | ✅ **正确且关键** | **保持关闭**；开启后可能忽略/删除 query 中的 `OSSAccessKeyId`/`Expires`/`Signature`/`security-token`/`response-content-disposition`，导致 403 或下载文件名丢失 |

**回源配置剩余需要做的：**

1. 回源协议状态已在最新截图中显示 **配置成功**（HTTPS/443）✅；如再看到「配置中」，点「刷新」等待即可。
2. **到左侧「视频相关」里开启 Range 回源**：当前为「不使用Range回源」，必须修改（见 2.4.2）。
3. 记住：不要点「私有 Bucket 回源」的「点击授权」，不要开启「重写回源参数」，不要添加出站 Host 头。

#### 2.4.2 视频相关里的 Range 回源怎么改（2026-12-29 截图核对）

当前「域名管理 → cdn.iwujiang.cc → 视频相关 → Range回源设置」弹窗截图显示：

| 配置项 | 当前选择 | 结论 | 操作 |
| --- | --- | --- | --- |
| Range 回源 | 已选中 **开启Range回源（大文件场景推荐配置）** | ✅ **正确**（不要选「不使用Range回源」或「跟随客户端Range请求」） | 保持选中；如果弹窗还没保存，点击 **确定** 保存 |
| 分片大小 | `512 KB`（可选项 512 KB / 1 MB / 2 MB / 4 MB） | ✅ 正确（默认值，适合 PDF 分段与视频拖动） | 保持 512 KB；无需改 |
| 规则条件 | `不使用` | ✅ 正确（表示**不额外设置规则条件**，对所有请求生效；不是关闭 Range 回源） | 保持「不使用」；不要以为它代表未开启；如需按条件生效才需去规则引擎 |
| 主页面显示 | 背景中已显示「开启Range回源（大文件场景推荐配置）」 | 需刷新确认已保存 | 点确定后刷新页面，确认 Range 回源不再显示「不使用Range回源」 |

其他视频相关开关（保持关闭）：

| 配置项 | 当前值 | 结论 |
| --- | --- | --- |
| 拖拽播放 | 关闭 | ✅ 保持关闭（本项目播放器直接用 HTTP Range，不依赖 URL `start` 参数） |
| 听视频 | 关闭 | ✅ 保持关闭 |
| 音视频试看 | 关闭 | ✅ 保持关闭 |
| M3U8 标准加密改写 | 关闭 | ✅ 保持关闭 |

> **Range 回源作用**：开启后，CDN 节点会按客户端 `Range` 请求向 OSS 请求指定分段并返回 206，PDF 翻页/分段加载、视频拖动进度、大文件断点续传才能正常。分片 512 KB 是控制台推荐值；规则条件「不使用」表示无额外条件、全局应用。保存后按第 3 章用 `curl -H 'Range: bytes=0-1023'` 验证 206 + `Content-Range`。

完成以上后，继续 2.5 缓存配置、2.6 CORS 和 2.7 访问控制/性能优化。

### 2.5 缓存配置（必须不缓存）

进入域名管理 → `cdn.iwujiang.cc` → **管理 → 缓存配置**：

#### 2.5.1 缓存过期时间怎么添加规则

在当前「缓存配置 → 缓存过期时间」页面（当前列表显示「没有数据」）点击蓝色 **添加**。弹窗字段以实际界面为准，按下面目标填写：

| 字段 | 填写值 |
| --- | --- |
| 地址 / 路径 / 内容 | `/*`（整个 CDN 域名只服务 OSS 私有文件；如界面只能选目录类型，选全路径/目录根 `/*`，确保匹配所有以 `/arkiv/`、`/dev/` 开头的对象键） |
| 类型 | 路径 / 全路径 / 目录（以弹窗支持的选项为准；目标是匹配所有请求） |
| 过期时间 / 缓存时间 | **不缓存**；若输入框只能填数字，填 **`0` 秒**（不要填正数；单位确认是秒） |
| 优先遵循源站缓存策略 | 默认关闭；若开启/选择「遵循源站」，要确保源站未返回可缓存 Cache-Control 且最终仍不缓存；优先直接设 0 秒 |
| 忽略源站不缓存标头 | **关闭 / 不勾选**（不要忽略源站的 no-cache/no-store） |
| 客户端跟随 CDN 缓存策略 | 保持默认/关闭 |
| 强制内容重新验证 | 保持默认/关闭 |
| 权重 | 如提供权重字段，填最大值（如 `100`）或使本条规则优先级最高；如有排序，放在最前 |
| 状态 | 启用 |
| 规则条件 | 不使用（表示无额外条件、对所有请求生效，与 Range 弹窗同理） |

保存后，「缓存过期时间」列表应出现一条覆盖 `/*`、过期时间 0 秒/不缓存、权重最高、状态启用的规则。若弹窗里根本找不到「0 秒/不缓存」选项或无法保存 0，请把弹窗截图发出来确认，不要用正数 TTL 代替。

> 为什么不能缓存：CDN 一旦缓存了某个签名 URL 的响应，签名过期或文件删除后，已缓存内容仍可能继续返回，违反 arkiv「删除立即失效、签名短期有效、私有 Bucket 不公开」的安全语义。若未来确实需要边缘缓存，必须另行设计 CDN 鉴权 + 删除时刷新/清理方案，不在本手册范围。

#### 2.5.2 过滤参数 / 缓存键 / 忽略参数（2026-12-29 截图已核对 ✅）

当前控制台「性能优化」页面底部 **「忽略参数」** 截图显示：

| 字段 | 当前值 | 结论 |
| --- | --- | --- |
| 模式 | 保留指定参数 | ✅ 可保持（列表为空且忽略参数=否时，页面提示该配置不生效） |
| 忽略参数 | **否** | ✅ **正确，必须保持「否」**（若改为「是」会忽略 query，导致 OSS 签名 403） |
| 保留指定参数 | 空 | ✅ 无需填写（忽略参数=否时不生效） |
| 保留回源参数 | **是** | ✅ **正确**（开启后回源保留所有参数，确保 OSS 收到完整签名 query） |
| 规则条件 | 不使用 | ✅ 正确（无额外条件，规则全局应用） |

**操作结论：当前「忽略参数」配置正确，不需要修改。** 如果打开了「忽略参数」弹窗，保持原值直接点 **取消**（或确认未改动后点确定）；**不要把「忽略参数」改为「是」**，也不要清空/改动「保留回源参数=是」。

- 如存在其他「过滤参数 / 缓存键」设置，同样确保完整 URL 路径 + 全部查询参数参与，不要勾选 `OSSAccessKeyId`、`Expires`、`Signature`、`security-token`、`response-content-disposition` 的忽略/删除规则。
- 缓存配置页面若另有过滤参数设置，以「不忽略参数」为准。

#### 2.5.3 缓存配置页面核对与操作（2026-12-29 截图）

当前「cdn.iwujiang.cc → 缓存配置」页面共有 8 个 tab，截图核对如下：

| Tab | 当前截图状态 | 建议配置/操作 |
| --- | --- | --- |
| **缓存过期时间** | 列表「没有数据」 | **唯一必须添加规则的地方**：点「添加」→ 按 2.5.1 填 `/*`、不缓存/0 秒、权重最高、状态启用 → 保存；保存后列表出现该条规则 |
| 状态码过期时间 | 列表「没有数据」 | ✅ 保持空；不要缓存 403/404 等状态码 |
| 修改出站响应头 | 未在截图展开；若为空 | ✅ 保持空；不要添加/改写 `Cache-Control`、`Content-Type`、`Content-Disposition`；CORS 按 2.6 先验证 OSS 透传 |
| 自定义页面 | 未展开 | ✅ 保持空；不配置错误页 |
| 重写访问 URL | 列表「没有数据」 | ✅ 保持空；不要重写路径，对象键必须原样透传到 OSS |
| 自定义 Cachekey | 「暂无规则」 | ✅ 保持暂无规则；页面提示配置后「忽略参数功能会失效」，不要配置 |
| 共享缓存 | 域名「未设置」 | ✅ 保持未设置；这是跨域名共享缓存，不需要 |
| 响应过期缓存 | 页面为 stale-if-error 功能 | ✅ 保持关闭/不配置；源站不可用时不能用过期缓存继续返回旧内容，否则删除/过期立即失效语义被破坏 |

**当前配置核对（2026-12-29 截图）：**

用户已添加规则，列表显示：

| 字段 | 当前值 | 结论 |
| --- | --- | --- |
| 地址 | `/*` | ✅ 覆盖所有路径 |
| 类型 | 目录 | ✅ 配合 `/*` 覆盖全部 |
| 过期时间 | `0秒` | ✅ 不缓存 |
| 优先遵循源站缓存策略 | 关闭 | ✅ 正确 |
| 忽略源站不缓存标头 | 关闭 | ✅ 正确 |
| 客户端跟随 CDN 缓存策略 | 关闭 | ✅ 正确 |
| 强制内容重新验证 | 关闭 | ✅ 正确（0 秒无需额外验证） |
| 权重 | `99` | ✅ 很高且当前无其他规则；如界面允许可改 100，但不改也满足优先级 |
| 状态 | **配置中** | ⏳ 等待变为「配置成功/已启用」；点刷新确认后再做缓存命中验证 |
| 规则条件 | 不使用 | ✅ 无额外条件、对所有请求生效 |

其他 7 个 tab 保持空/未设置。等规则状态变为配置成功后，按第 3 章验证连续请求 `X-Cache: MISS`、`x-swift-cachetime: 0`；如出现 HIT 或正数 cachetime，再检查规则优先级/刷新缓存。

#### 2.5.4 关闭会改写响应体的优化

在「性能优化」或类似菜单中：

- **关闭智能压缩 / Brotli / Gzip 自动压缩**（避免对文本类文件/Range 响应改写 `Content-Length`，影响 Range 与大文件校验）。
- **关闭页面优化**（不处理 HTML）。
- 不开启图片处理、视频转码、音视频拖拽以外的转码/压缩功能。

### 2.6 跨域资源共享（CORS）

CDN 加速域名上的预览资源仍是跨域请求（页面 Origin 是 `https://arkiv.iwujiang.cc` 或本地 `http://localhost:3000` / `5173` 等），必须满足 CORS。

**操作顺序建议（避免重复 CORS 头）：**

1. 先完成其他配置（Range 回源、缓存不缓存、忽略参数、性能优化）并等待生效；
2. **先不要配置 CDN CORS**：当前控制台的「访问控制」页面只有 Referer 黑/白名单、URL 鉴权、远程鉴权、IP 黑/白名单、UA 黑/白名单，**没有独立的「跨域资源共享」标签**；CDN 通常会透传客户端 `Origin` 请求头并把 OSS 返回的 CORS 响应头带回客户端，而 OSS Bucket 已配置好 5 个来源与 6 项 Expose Headers；
3. 用第 3 章的命令直接请求 CDN 签名 URL，带上 `Origin: https://arkiv.iwujiang.cc`，检查响应是否已经透传了 OSS 返回的 CORS 头；
4. 如果能拿到正确且**唯一**的 `Access-Control-Allow-Origin` 与 `Access-Control-Expose-Headers`，说明 CDN 已透传源站 CORS 头，**无需额外配置**（不要再叠加第二份 CORS 头，重复的 `Access-Control-Allow-Origin` 会导致浏览器 CORS 失败）；
5. 如果响应缺少 CORS 头或预检失败：
   - 先确认请求头确实带上了 `Origin`，且 OSS Bucket CORS 仍为原 5 个来源、Expose Headers 6 项（不要把 `cdn.iwujiang.cc` 填进来源）；
   - 再看控制台是否有「性能优化 / 规则引擎 / 安全配置」中的跨域/响应头能力，或使用「回源配置 → 修改入站响应头」增加响应头（当前截图该项为空 ✅）；
   - **不要写死 `Access-Control-Allow-Origin: *`**，也不要配置成同时返回两份 ACAO；如果必须由 CDN 处理动态 Origin，联系阿里云支持确认当前版本对应功能入口后再配置。

如果控制台提供了可用的「跨域资源共享（CORS）」配置入口，按以下值填写：

| 配置项 | 填写值 |
| --- | --- |
| 允许的跨域来源 | 每行一个，精确匹配：<br>`https://arkiv.iwujiang.cc`<br>`http://localhost:5173`<br>`http://127.0.0.1:5173`<br>`http://localhost:3000`<br>`http://127.0.0.1:3000` |
| 允许的方法 | `GET`、`HEAD`、`OPTIONS`（如控制台要求多选可加 `POST`、`PUT`，但 CDN 域名只读，不建议把上传方法引到 CDN） |
| 允许的请求头 | `*`（或至少 `Range`、`Content-Type`、`Authorization`、`x-oss-*`；用 `*` 兼容） |
| 暴露的响应头 | 每行一个：`ETag`、`x-oss-request-id`、`Content-Range`、`Accept-Ranges`、`Content-Length`、`Content-Disposition` |
| 缓存时间（Max-Age） | `600` |
| 返回 Vary: Origin | 勾选（多来源必须） |

注意：

- **CORS 的「来源」是页面所在 Origin（`arkiv.iwujiang.cc` / localhost）**，不是 `cdn.iwujiang.cc` 自身；不要把 `cdn.iwujiang.cc` 填成来源，也不要改成 `*`。
- 现有 **Bucket CORS 保持不动**：它是浏览器直传 `oss.iwujiang.cc` 必需的；不要因为配置了 CDN 就删除或精简 Bucket CORS。
- 如果 CDN 与 OSS 同时返回 CORS 头，最终响应只能保留一份；以 `curl -i` 检查响应头数量与值为准。

### 2.7 访问控制、性能优化与其他配置

#### 2.7.1 访问控制怎么配（2026-12-29 截图）

当前控制台「访问控制」页面的标签为：Referer 黑/白名单、URL 鉴权、远程鉴权、IP 黑/白名单、UA 黑/白名单。**全部保持关闭/未设置即可，不需要新增规则。**

| 标签/项目 | 当前截图值 | 建议 | 说明 |
| --- | --- | --- | --- |
| Referer 黑/白名单 | 未设置 | **保持未设置** | 内部系统；开启后可能因 Referer 为空（直接下载）或变化被拒；访问控制靠 OSS 签名 |
| URL 鉴权 | 未开启（进入确认保持关闭） | **保持关闭** | 我们使用 OSS 签名 URL（`OSSAccessKeyId`/`Expires`/`Signature`/`security-token`），不需要 CDN URL 鉴权；两者不要叠加 |
| 远程鉴权 | 未开启（保持关闭） | **保持关闭** | 无需额外鉴权服务 |
| IP 黑/白名单 | 未设置 | **保持未设置** | 避免误伤正常用户/本地调试；如需限制在应用层评估 |
| UA 黑/白名单 | 未设置 | **保持未设置** | 无需限制 |
| 私有 Bucket 回源 | 回源配置里未授权、关闭 | **保持关闭，不要点「点击授权」** | 保持 OSS 签名为唯一访问凭证 |
| CORS 跨域 | 访问控制页无独立标签 | **先验证 OSS 透传，缺失再处理** | 见 2.6；不要写死 `*` 或重复 ACAO |

#### 2.7.2 性能优化怎么配（2026-12-29 截图）

当前控制台「性能优化」页面截图：

| 配置项 | 当前值 | 建议 | 说明 |
| --- | --- | --- | --- |
| 页面优化 → HTML优化 | 关闭 | **保持关闭** ✅ | 本系统不通过 CDN 提供 HTML 页面优化；关闭避免改写内容 |
| 页面优化 → CSS优化 | 关闭 | **保持关闭** ✅ | 同上 |
| 页面优化 → JavaScript优化 | 关闭 | **保持关闭** ✅ | 同上 |
| Gzip压缩 | 关闭 | **保持关闭** ✅ | 开启会改写响应体/Content-Length，影响 Range 与大文件校验；文档截图明确提示源站 MD5 校验场景不要开 |
| Brotli压缩 | 关闭 | **保持关闭** ✅ | 同上 |
| 图像处理 | 关闭 | **保持关闭** ✅ | 不做图片转码/压缩；无需额外付费功能 |
| **忽略参数**（页面底部） | 模式=保留指定参数；**忽略参数=否**；保留指定参数=空；**保留回源参数=是**；规则条件=不使用 | ✅ **当前配置正确，保持即可** | 不要改为「忽略参数=是」；保留回源参数必须为「是」；打开弹窗后未改动可直接取消/确定；无需填写保留指定参数 |

#### 2.7.3 其他配置

| 项目 | 设置 |
| --- | --- |
| 私有 Bucket 回源 | 关闭（再次确认；不要点授权） |
| 缓存自动刷新 / 刷新预热 | 不依赖（缓存已关闭）；如后续误开缓存，删除文件时不会自动刷新 CDN 缓存 |
| 智能压缩 / Brotli / 页面优化 / 图像处理 | 关闭（见 2.7.2 截图已确认关闭 ✅） |
| 证书服务到期提醒 | 对 `cdn.iwujiang.cc` 新证书（2027-03-29 到期）设置提醒；`oss.iwujiang.cc` 原证书 2027-03-22 到期提醒继续保留 |
| 费用预算提醒 | 在费用中心设置月度预算/余额提醒；观察 CDN 流量与 OSS 回源流量 |

---

## 3. 控制台配置后的独立验证（先不改应用）

完成第 2 章后，先不修改应用代码/环境变量，直接在命令行验证 CDN 链路。**以下命令中的签名 URL 请只在本地 shell 会话中使用，不要粘贴到聊天/文档/截图；签名 URL 有效期最长受 `OSS_SIGNED_URL_TTL_SECONDS` 与 STS 临时凭证限制。**

### 3.1 DNS 与 HTTPS

```bash
dig +short cdn.iwujiang.cc CNAME
dig +short cdn.iwujiang.cc A

openssl s_client -connect cdn.iwujiang.cc:443 -servername cdn.iwujiang.cc </dev/null 2>/dev/null \
  | openssl x509 -noout -subject -issuer -dates

# 确认源站域名完全没变
dig +short oss.iwujiang.cc CNAME
# 预期仍为 arkiv-files-prod-7k2m.cn-shenzhen.taihangrda.cn.
```

### 3.2 未签名访问必须被拒绝（防绕过验证）

先确认 Bucket 里有一个已上传的 OSS 文件对象键（从数据库或应用列表可得到，不要在文档记录；对象键形如 `arkiv/xxxx` 或本地 `dev/xxxx`）。**注意：只读请求，不要修改对象。**

```bash
# 把 <对象键> 替换成真实对象键（路径需 URL 编码）；不带任何签名参数
curl -sS -D - -o /dev/null --max-time 20 "https://cdn.iwujiang.cc/<对象键>"
```

**预期结果：HTTP 403（`AccessDenied` 或 OSS 私有访问拒绝），绝不能返回 200 文件内容。**

如果返回 200：

1. 立即停止，不要继续上线；
2. 检查是否开启了 CDN「私有 Bucket 回源」或 CDN 缓存命中；
3. 检查 Bucket 读写权限是否为私有、阻止公共访问是否开启；
4. 检查是否误把 CDN 域名绑定到 OSS Bucket 或对 Bucket 开了公共读；
5. 确认 CDN 缓存已设为不缓存，并在控制台刷新/清空已有缓存后再测。

### 3.3 用现有应用签名 URL 验证 CDN 回源

因为 OSS V1 URL 签名的 CanonicalizedResource 只包含 Bucket/ObjectKey 和 query 子资源，**不包含 Host**，可以拿应用当前生成的 `https://oss.iwujiang.cc/...` 签名 URL，仅把主机名替换为 `cdn.iwujiang.cc` 做验证（应用代码切换前）。

1. 登录 arkiv，打开任意 OSS 文件的预览或调用 `GET /api/files/:id/signed-url?purpose=preview`（需要登录 Cookie）；
2. 从浏览器 DevTools Network 复制返回的 `url`（**仅本地使用，不要外发**）；
3. 在本地 shell 中：

```bash
# 示例：把当前应用返回的 oss.iwujiang.cc 签名 URL 存入变量（不要在命令行留历史可改用 read -s）
read -r SIGNED_URL
CDN_URL="$(printf '%s' "$SIGNED_URL" | sed 's#^https://oss\.iwujiang\.cc#https://cdn.iwujiang.cc#')"

# 1) GET 只取响应头并丢弃响应体（预期 200，且有 Content-Type、Accept-Ranges、Content-Length）
#    注意：OSS 签名按 GET 方法计算，不要用 curl -I（HEAD）验证签名 URL，可能得到签名不匹配；
#    下面统一使用 GET + -o /dev/null。
curl -sS -D - -o /dev/null --max-time 20 "$CDN_URL"

# 2) Range 请求（图片/PDF/视频文件；预期 206 + Content-Range）
curl -sS -D - -o /dev/null --max-time 20 -H 'Range: bytes=0-1023' "$CDN_URL"

# 3) 与直连 OSS 对比同一路径/签名（预期字节一致）
#    分别下载到 /tmp 做 sha256 对比（文件名换成实际下载文件名；不要下载超大文件）
curl -sS --max-time 60 "$SIGNED_URL" -o /tmp/arkiv-direct.bin
curl -sS --max-time 60 "$CDN_URL" -o /tmp/arkiv-cdn.bin
shasum -a 256 /tmp/arkiv-direct.bin /tmp/arkiv-cdn.bin
# 预期两个 sha256 完全一致；验证后删除 /tmp 文件
rm -f /tmp/arkiv-direct.bin /tmp/arkiv-cdn.bin
```

**预期结果：**

- `HEAD`：200（或 206 视请求头），响应含正确的 `Content-Type`、`Content-Length`、`Accept-Ranges: bytes`；
- Range：206，`Content-Range: bytes 0-1023/<总大小>`；
- 字节与直连 OSS 一致；
- 注意：不要直接对 CDN URL 做匿名预览测试时把 URL 发到外部工具。

### 3.4 下载与中文文件名验证

用 `purpose=download` 的签名 URL 重复上面的 CDN 测试（选择非 SVG 文件；SVG 的 `/signed-url` 按现有设计返回 409，预览仍走服务端代理）：

```bash
read -r DOWNLOAD_SIGNED_URL   # 粘贴应用 /signed-url?purpose=download 返回的 url（本地使用）
CDN_DOWNLOAD_URL="$(printf '%s' "$DOWNLOAD_SIGNED_URL" | sed 's#^https://oss\.iwujiang\.cc#https://cdn.iwujiang.cc#')"

# 只取 1 字节响应头，避免下载整个大文件（仍是 GET，不走 HEAD）
curl -sS -D - -o /dev/null --max-time 20 -r 0-0 "$CDN_DOWNLOAD_URL"
# 预期：206（或 200），Content-Disposition: attachment; filename*=UTF-8''...（中文原名编码）
```

**预期：** `Content-Disposition` 含 `attachment` 与 RFC 5987 编码的中文文件名，内容与源文件一致。若文件名丢失或变成 URL 路径名，优先排查 CDN 是否丢弃/改写了 `response-content-disposition` query。

### 3.5 篡改/过期签名必须失败

```bash
# 1) 删除 query 后请求：预期 403
curl -sS -D - -o /dev/null --max-time 20 "${CDN_URL%%\?*}"

# 2) 篡改 Signature 任意字符后请求：预期 403
BAD_URL="$(printf '%s' "$CDN_URL" | sed 's/Signature=[^&]*/Signature=AAAA/')"
curl -sS -D - -o /dev/null --max-time 20 "$BAD_URL"

# 3) 若手头有已过期签名 URL（或等待其过期），请求应 403（因不缓存，不会命中旧内容）
```

**关键：** 如果删除/篡改签名仍返回 200，说明存在 CDN 缓存或私有 Bucket 回源绕过，必须立刻排查并停止使用 CDN。

### 3.6 CORS 验证

```bash
# 预检（以文件路径或根路径均可，确认 CDN 返回 CORS 头）
curl -i --max-time 20 -X OPTIONS "https://cdn.iwujiang.cc/" \
  -H 'Origin: https://arkiv.iwujiang.cc' \
  -H 'Access-Control-Request-Method: GET' \
  -H 'Access-Control-Request-Headers: range'

# 实际 GET 响应头检查（用有效签名 URL；只取响应头不保存响应体）
curl -sS -D - -o /dev/null --max-time 20 -H 'Origin: https://arkiv.iwujiang.cc' "$CDN_URL"
```

**预期：**

- 预检返回 200/204，`Access-Control-Allow-Origin: https://arkiv.iwujiang.cc`（精确回显，不是 `*`）；
- 实际响应含 `Access-Control-Allow-Origin`、`Access-Control-Expose-Headers`（至少包含 `ETag`、`Content-Range`、`Accept-Ranges`、`Content-Length`、`Content-Disposition`、`x-oss-request-id`）与 `Vary: Origin`；
- 响应里**不要出现重复的两个** `Access-Control-Allow-Origin` 头；
- 用本地来源 `http://localhost:3000`、`http://localhost:5173` 再测一次应同样返回对应 Origin；未配置来源（如 `http://localhost:5174`）应不返回允许头/预检失败。

### 3.7 验证记录表（操作时填写）

| 验证项 | 命令/方法 | 预期 | 实际结果 | 日期/操作人 |
| --- | --- | --- | --- | --- |
| 域名归属权验证 TXT | `dig +short TXT verification.iwujiang.cc` + CDN 页「点击验证」 | 输出包含与页面一致的 `verify_...`；页面验证通过 | ✅ 公网 TXT 存在，页面验证通过 | 2026-12-29 |
| `cdn.iwujiang.cc` CNAME | `dig` | 指向 CDN 分配 CNAME | ✅ `cdn.iwujiang.cc.w.kunlunea.com.`（A 记录解析到 CDN 节点） | 2026-12-29 |
| `cdn.iwujiang.cc` HTTPS | `openssl s_client` | 证书匹配、有效 | ✅ CN=cdn.iwujiang.cc，DigiCert，到 2027-03-28 23:59:59 GMT（北京时间 2027-03-29 07:59:59） | 2026-12-29 |
| `oss.iwujiang.cc` 未改动 | `dig` | 仍指向 `arkiv-files-prod-7k2m.cn-shenzhen.taihangrda.cn.` | ✅ 未改动 | 2026-12-29 |
| HTTP→HTTPS 跳转 | `curl -I http://cdn.iwujiang.cc/` | 301 到 `https://cdn.iwujiang.cc/` | ✅ 301 Location 正确 | 2026-12-29 |
| 匿名无签名访问 | `curl -sS -D - -o /dev/null https://cdn.iwujiang.cc/` | 403，绝不 200 | ✅ 403，`x-cache: MISS`，`x-swift-cachetime: 0` | 2026-12-29 |
| 有效签名 URL（预览，经 CDN） | 第 3.3 节 | 200 / 正确头 | ✅ 2026-12-30 实测（本地 `.env` 配置 `OSS_CDN_DOMAIN` + 现有 `dev/` PNG 对象只读）：CDN 签名 URL 200，`Content-Type: image/png`、大小 1483534、`Accept-Ranges: bytes`、CORS 头正常 | 2026-12-30 |
| Range 请求 | 第 3.3 节 | 206 + Content-Range | ✅ 2026-12-30 实测：`Range: bytes=0-1023` 返回 206，`Content-Range: bytes 0-1023/1483534`，`X-Cache: MISS`、`x-swift-cachetime: 0` | 2026-12-30 |
| 下载中文文件名 | 第 3.4 节 | attachment + RFC 5987 原名 | ✅ 2026-12-30 实测：`response-content-disposition=attachment` + RFC 5987 原名（`Agent原理课_专题封面_方形.png`） | 2026-12-30 |
| 篡改/无签名 | 第 3.5 节 | 403 | ✅ 2026-12-30 实测：未签名与篡改 `Signature` 均 403（`X-Cache: MISS`、`cachetime 0`） | 2026-12-30 |
| 删除后立即失效 | 第 3.5 节 | 403/404 | ✅ 2026-12-30 实测：写入临时 `dev/__cdn_verify__/` 小对象→CDN 签名 URL 200→`DeleteObject`→同一 URL 404（不缓存）；临时对象已删除 | 2026-12-30 |
| CORS 预检 / 响应头 | 第 3.6 节 | 单一 ACAO + Expose 6 项 + Vary | ✅ 生产来源/localhost:3000 预检 200 且对应 ACAO；Expose 6 项齐全；5174 来源 403；GET 403 响应也带 CORS 头 | 2026-12-29 |
| 字节一致性 | sha256 对比 | 两文件一致 | ✅ 2026-12-30 实测：同一签名 URL 经 CDN 与直连 `oss.iwujiang.cc` 均 200，字节与 SHA-256 完全一致 | 2026-12-30 |
| 应用侧 `OSS_CDN_DOMAIN` | 配置、签名 URL/302 Host、上传 customDomain 不变、设置页展示、自动化测试 | 2026-12-30 完成 | ✅ 代码/测试/文档已完成（`需求文档.md` v0.7、TODO 阶段 1）；生产 `.env` 与部署待用户执行 | 2026-12-30 |

### 3.8 外部只读验证结果（2026-12-29 自动执行）

以下是从本机对 `cdn.iwujiang.cc` 发起的只读请求实测结果（不涉及登录 Cookie/签名 URL，未修改任何控制台配置）：

| 项目 | 实测结果 | 结论 |
| --- | --- | --- |
| DNS | `cdn.iwujiang.cc` CNAME → `cdn.iwujiang.cc.w.kunlunea.com.`，A 记录返回 CDN 节点 IP（如 27.152.185.47，IP 会变化） | ✅ |
| OSS 域名 | `oss.iwujiang.cc` CNAME 仍为 `arkiv-files-prod-7k2m.cn-shenzhen.taihangrda.cn.` | ✅ 未误改 |
| 证书 | `subject=CN=cdn.iwujiang.cc`；`issuer=DigiCert Inc / Encryption Everywhere DV TLS CA - G2`；`notBefore=Dec 29 00:00:00 2026 GMT`；`notAfter=Mar 28 23:59:59 2027 GMT`（北京时间 2027-03-29 07:59:59） | ✅ 匹配有效 |
| TLS 协议 | TLSv1.2 协商成功（ECDHE-RSA-AES128-GCM-SHA256）；TLSv1.3 协商成功（TLS_AES_128_GCM_SHA256）；控制台 TLSv1.0/1.1 已关闭（本机 OpenSSL 3 默认拒绝旧协议，未能直接发起 TLS1.0/1.1 握手，以控制台设置为准） | ✅ |
| HTTP 跳转 | `http://cdn.iwujiang.cc/` 返回 `HTTP/1.1 301`，`Location: https://cdn.iwujiang.cc/` | ✅ |
| 未签名 HTTPS 根路径 | 返回 `HTTP/2 403`，响应含 `x-oss-request-id`、`vary: Origin`、`x-cache: MISS`、`x-swift-cachetime: 0`、`x-oss-cdn-auth: success`；未返回 200 文件内容 | ✅ 私有 Bucket 签名校验生效，无绕过 |
| CORS 预检（生产来源） | `OPTIONS /` + `Origin: https://arkiv.iwujiang.cc` + `Access-Control-Request-Method: GET` + `Access-Control-Request-Headers: range` → `HTTP/2 200`；`access-control-allow-origin: https://arkiv.iwujiang.cc`（单一）；`access-control-allow-methods: GET, POST, PUT, DELETE, HEAD`；`access-control-allow-headers: range`；`access-control-expose-headers: ETag, x-oss-request-id, Content-Range, Accept-Ranges, Content-Length, Content-Disposition`；`access-control-max-age: 600`；`vary: Origin` | ✅ OSS CORS 已正确透传，无需再配 CDN CORS |
| CORS 预检（本地 3000） | `Origin: http://localhost:3000` 预检 200，`access-control-allow-origin: http://localhost:3000`，其余头正确 | ✅ |
| CORS 未配置来源 | `Origin: http://localhost:5174` 预检返回 403，未返回允许头 | ✅ |
| CORS GET 403 响应头 | 带 `Origin: https://arkiv.iwujiang.cc` 的未签名 GET 返回 403，仍带单一 ACAO、Expose 6 项、`vary: Origin`，无重复 ACAO | ✅ |
| 缓存状态 | 未签名请求响应头 `x-cache: MISS TCP_MISS`、`x-swift-cachetime: 0`；说明当前未命中缓存；缓存规则状态仍显示「配置中」，待变为配置成功后需用真实签名 URL 连续请求复核始终 MISS | ⏳ 待最终确认 |

**仍需验证的项目（截至 2026-12-30，3.9 已完成签名 URL 层验证后）：**

1. 浏览器端整链路：在本地或生产 `.env` 配置 `OSS_CDN_DOMAIN=https://cdn.iwujiang.cc` 并重启后，登录 arkiv 验证预览（PDF 翻页/缩放/视频拖动/图片/音频）、下载、设置页「预览 / 下载签名域名」显示「CDN 加速」、上传 `UploadPart` 仍直达 `https://oss.iwujiang.cc`（不经过 CDN）、SVG 仍服务端代理无直链；
2. 确认缓存规则状态已从「配置中」变为「配置成功」（控制台），并用真实签名 URL 复测连续请求不出现 HIT/正数 cachetime；
3. 回退演练：清空 `OSS_CDN_DOMAIN` 重启后签名 Host 回退 `https://oss.iwujiang.cc`，恢复配置后重新走 CDN；
4. 生产部署：按 4.3/4.4 在 `/opt/arkiv/.env` 新增 `OSS_CDN_DOMAIN`（保持 `root:arkiv 640`）并重启；确认 `https://arkiv.iwujiang.cc/api/health` 为 `status=ok`、`storage.mode=OSS`、`storage.ready=true`；本次未执行任何生产部署或控制台修改。

### 3.9 真实签名 URL 经 CDN 验证结果（2026-12-30）

使用本地 `.env` 真实 OSS/STS 配置（`OSS_UPLOAD_PREFIX=dev/`）与真实签名 URL 对 `cdn.iwujiang.cc` 做只读验证（未触碰生产 `arkiv/` 前缀对象；未在文档/终端输出保留完整签名 URL）：

| 验证项 | 实测结果 | 结论 |
| --- | --- | --- |
| 生效签名域名 | 配置 `OSS_CDN_DOMAIN=https://cdn.iwujiang.cc`：`ossSignedUrlDomain=https://cdn.iwujiang.cc`、`ossCustomDomain=https://oss.iwujiang.cc`；未配置时回退 `https://oss.iwujiang.cc` | ✅ |
| 预览 GET（现有 `dev/` PNG 对象） | CDN 签名 URL 返回 200；`Content-Type: image/png`；大小 1,483,534；`Accept-Ranges: bytes`；与直连 `oss.iwujiang.cc` 字节/SHA-256 完全一致；响应 `access-control-allow-origin: https://arkiv.iwujiang.cc`、Expose Headers 6 项、`Vary: Origin` | ✅ |
| Range | `Range: bytes=0-1023` 返回 206，`Content-Range: bytes 0-1023/1483534`，长度 1024 | ✅ |
| 下载 disposition | `purpose=download` 签名 URL 返回 `Content-Disposition: attachment; ... filename*=UTF-8''...`（RFC 5987 中文原名） | ✅ |
| 篡改 / 未签名 | 篡改 `Signature` 返回 403；去掉 query 未签名访问返回 403 | ✅ |
| 删除立即失效 | 临时对象 `dev/__cdn_verify__/<uuid>.txt`：PutObject → CDN 签名 URL 200（两次请求均 `X-Cache: MISS`、`x-swift-cachetime: 0`）→ DeleteObject → 同一 URL 404 `NoSuchKey`；临时对象已删除清理 | ✅ |
| 不缓存 | 上述请求响应均 `x-cache: MISS`、`x-swift-cachetime: 0`，删除后无旧内容命中 | ✅ |
| 上传域名不变 | 自动化集成测试断言配置 CDN 时 `uploads/init` 与 `/credentials` 的 `customDomain` 仍为 `OSS_CUSTOM_DOMAIN`；真实浏览器上传待部署后验收 | ✅ 自动化 / 待浏览器复验 |
| 生产 `.env` 与部署 | **尚未执行**：生产 `/opt/arkiv/.env` 未新增 `OSS_CDN_DOMAIN`，未部署/重启；浏览器端整链路（预览/下载/上传/设置页）、缓存规则状态变为配置成功、控制台证书/费用提醒、回退重启演练待用户授权/执行 | ⏳ 待用户验收 |

> 说明：验证脚本仅从本地读取 `.env` 并调用 STS/OSS 获取临时凭证签名，未写入仓库；测试对象位于 `dev/__cdn_verify__/` 并已删除；未修改任何控制台配置或服务器状态。

---

## 4. 应用侧配套改动（CDN 真正用于业务前必须完成）

> **状态（2026-12-30）：应用侧已按本节完成 `OSS_CDN_DOMAIN` 支持（配置校验、`ossSignedUrlDomain`、签名 URL/302 Host、上传域名不变、设置快照/页面展示、`.env.example`、前后端测试与文档同步）。** 生产 `/opt/arkiv/.env` 新增 `OSS_CDN_DOMAIN` 与部署重启仍待用户执行（见 4.4）；在部署前生产预览/下载仍使用 `https://oss.iwujiang.cc`。

### 4.1 为什么需要改应用

当前实现中，`OSS_CUSTOM_DOMAIN` 同时被用于两处：

1. **浏览器上传直传地址**：`server/src/uploads/uploads.service.ts` 的 `UploadInitOssInfo.customDomain` / 续期响应（必须继续指向 OSS，不能是 CDN）；
2. **OSS 签名 URL 的 Host**：`server/src/storage/oss/oss-signed-url.ts` 和 `server/src/files/oss-file-signed-url.service.ts`（需要切换为 CDN 域名以实现加速）。

因此必须把「上传域名」和「签名读取域名」拆成两个配置，**不能直接改 `OSS_CUSTOM_DOMAIN`**。

### 4.2 建议的环境变量

```dotenv
# 保持不变：浏览器直传；源站域名备选模式下也作为 CDN 回源源站
OSS_CUSTOM_DOMAIN=https://oss.iwujiang.cc

# 新增（可选）：预览/下载签名 URL 使用的 CDN 加速域名
# 留空或未配置时回退使用 OSS_CUSTOM_DOMAIN（即不启用 CDN，便于回滚）
# 必须是 HTTPS origin，不带结尾 /、路径、查询或认证信息
OSS_CDN_DOMAIN=https://cdn.iwujiang.cc
```

语义约定：

| 场景 | 使用域名 |
| --- | --- |
| 浏览器分片直传（STS `UploadPart`、续期接口返回 `customDomain`） | `OSS_CUSTOM_DOMAIN`（`https://oss.iwujiang.cc`） |
| `GET /api/files/:id/signed-url` 返回的 `url` | `OSS_CDN_DOMAIN ?? OSS_CUSTOM_DOMAIN` |
| `GET /api/files/:id/content` 对 OSS 非 SVG 的 302 Location | `OSS_CDN_DOMAIN ?? OSS_CUSTOM_DOMAIN` |
| `GET /api/files/:id/download` 对 OSS 的 302 Location | `OSS_CDN_DOMAIN ?? OSS_CUSTOM_DOMAIN` |
| OSS SVG 预览 `/content` 服务端代理 | 服务端 OSS 客户端（内网 Endpoint），不受 CDN 影响 |
| 服务端 `InitiateMultipartUpload`/`CompleteMultipartUpload`/删除/清理 | 服务端 OSS Endpoint，不受 CDN 影响 |

### 4.3 需要修改的代码点（供实施时参考）

1. `server/src/config/oss-config.ts`
   - `OssVariableName` 增加 `'OSS_CDN_DOMAIN'`；
   - `OssConfig` 增加 `cdnDomain: string | undefined`；
   - 解析可选变量：未配置为 `undefined`；配置则必须为 HTTPS origin（不带结尾 `/`、路径、查询、认证信息），非法时像其他变量一样记录 `issues`（只输出变量名与规则，不回显配置值）；不加入 `OSS_REQUIRED_VARIABLES`（保持本地/未启用 CDN 兼容）。
2. `server/src/config/env.validation.ts`
   - `ValidatedEnv` 增加 `OSS_CDN_DOMAIN: string | undefined`；
   - 在返回对象中映射 `OSS_CDN_DOMAIN: ossConfig.cdnDomain`（同步检查 `OSS_CONFIG_VALIDATION` 对可选变量非法的处理：应使 OSS 模式 `valid/complete` 为 false，行为与其他已配置非法变量一致）。
3. `server/src/config/app-config.service.ts`
   - 增加 `get ossCdnDomain(): string | undefined`；
   - 增加 `get ossSignedUrlDomain(): string | undefined`，返回 `this.ossCdnDomain ?? this.ossCustomDomain`（供签名 URL 使用）；
   - 注释明确 `ossCustomDomain` 仍用于上传与回源，`ossSignedUrlDomain` 仅用于预览/下载签名地址。
4. `server/src/storage/oss/oss-signed-url.ts`
   - `OssSignedUrlServiceOptions` 增加/改为 `signedUrlDomain`（或保留 `customDomain` 但由工厂传入 `ossSignedUrlDomain`，并在注释中明确这是签名 Host）；
   - `createOssSignedUrlSignerFromConfig` 接收 `config.ossSignedUrlDomain`（或 `ossCdnDomain ?? ossCustomDomain`）；校验规则不变：HTTPS origin、无路径/查询/认证信息；
   - 生成的 `url` Host 使用该域名；错误消息仍不得包含 URL/凭证。
5. `server/src/storage/oss/oss.module.ts`
   - 签名器工厂注入 `AppConfigService` 后使用 `ossSignedUrlDomain`（保持 `OSS_CLIENT` 的服务端 Endpoint 逻辑不变）。
6. `server/src/files/oss-file-signed-url.service.ts`
   - 第 179 行附近 `assertUrlMatchesCustomDomain` 的期望 origin 改为当前配置的签名域名（`config.ossSignedUrlDomain`），否则接入 CDN 后会误报 `OSS_SIGN_FAILED`；
   - 日志/异常仍不记录签名 URL。
7. `server/src/uploads/uploads.service.ts`
   - **保持不变**：`UploadInitOssInfo.customDomain` 与 `/credentials` 响应继续使用 `config.ossCustomDomain`，确保浏览器直传永远打到 `oss.iwujiang.cc`。
8. `server/src/settings/oss-config-status.service.ts`（已实施）
   - 非敏感快照 `OssConfigSnapshot` 增加 `cdnDomain: string | null` 与 `signedUrlDomain: string | null`（不返回任何密钥），设置页展示上传域名与「预览 / 下载签名域名」及「CDN 加速」/「OSS 直连」标签；已同步修改 `web/src/types.ts`、`web/src/views/StorageSettingsView.vue` 及相关测试。
9. 测试更新
   - `server/src/config/oss-config.spec.ts`、`env.validation.spec.ts`：`OSS_CDN_DOMAIN` 合法/非法/留空回退；
   - `server/src/storage/oss/oss-signed-url.spec.ts`、`server/src/files/oss-file-signed-url.service.spec.ts`、`files-signed-url.spec.ts`、`files-stream-oss-redirect.spec.ts`：未配置时签名 Host 仍为 `OSS_CUSTOM_DOMAIN`；配置后为 CDN 域名；上传响应 `customDomain` 始终为 `OSS_CUSTOM_DOMAIN`；
   - `server/src/settings` 相关快照/接口测试（如修改快照字段）；
   - 前端预览/下载相关测试一般无需改逻辑（仍消费服务端返回的 URL）；若设置页展示 `cdnDomain`，同步更新 `web/src/views/StorageSettingsView.spec.ts`。
10. 文档同步（2026-12-30 已完成）
    - `.env.example` 已增加 `OSS_CDN_DOMAIN` 占位与注释；
    - `README.md`、`docs/DEPLOYMENT.md`（4.2/5.7/13 章及环境变量表）、`docs/OSS-PREPARATION.md`（5.6 与状态说明）、`docs/GO-LIVE-CHECKLIST.md` 已更新「CDN 已配置」的实际情况；
    - `AGENTS.md` / `需求文档.md`：已调整为新需求 v0.7（OSS CDN 加速扩展），v0.6 已归档至 `docs/archive/oss-v0.6/`；
    - `TODO.md` / `docs/handoffs/`：已补充 v0.7 任务拆解、交付记录与交接文档；真实 CDN 签名验收与生产部署仍待执行。

### 4.4 实施与部署顺序

1. **先完成第 2–3 章**：控制台配置全部生效，手动替换 Host 的签名 URL 验证通过（确保 CDN 侧链路正确）。
2. **开发环境**：
   - 按 4.3 修改代码并补测试；
   - 本地 `.env` 增加 `OSS_CDN_DOMAIN=https://cdn.iwujiang.cc`（保持 `OSS_CUSTOM_DOMAIN=https://oss.iwujiang.cc`、`OSS_UPLOAD_PREFIX=dev/`）；
   - 运行 `npm run typecheck`、`npm run test -w server`、`npm run test -w web`（如有前端改动）、`npm run build`、`git diff --check`；
   - 重启后端，调用 `/api/files/:id/signed-url` 确认返回 URL 的 Host 已是 `cdn.iwujiang.cc`；上传一个测试文件确认请求仍发往 `oss.iwujiang.cc`。
3. **生产环境**（按 `docs/DEPLOYMENT.md` 9.1 升级流程，先备份）：
   - 备份 `/opt/arkiv/.env`（root 600）；
   - 编辑 `/opt/arkiv/.env`：保持 `OSS_CUSTOM_DOMAIN=https://oss.iwujiang.cc`、`OSS_USE_INTERNAL_ENDPOINT=true`、`OSS_UPLOAD_PREFIX=arkiv/`；**新增** `OSS_CDN_DOMAIN=https://cdn.iwujiang.cc`；
   - 保持 `root:arkiv 640`，`runuser -u arkiv -- test -r /opt/arkiv/.env`；
   - 部署/重启 `systemctl restart arkiv`，检查 `https://arkiv.iwujiang.cc/api/health`（`status=ok`、`storage.mode=OSS`、`storage.ready=true`）；
   - 超管登录 `/settings/storage` 确认配置页/测试连接正常（连接测试仍走 RAM 用户 OSS 内网 API，不验证 CDN）；
   - 真实业务验收：预览、下载、Range、SVG 代理、上传、删除立即失效（见第 5 章）。
4. **回滚**：
   - 应用回滚（推荐优先）：把 `/opt/arkiv/.env` 中 `OSS_CDN_DOMAIN` 删除或留空 → 重启 → 签名 URL 自动回退到 `https://oss.iwujiang.cc`，无需改代码/数据；
   - 控制台回滚：停用/删除 CDN 加速域名 `cdn.iwujiang.cc`，在云解析删除 `cdn` 的 CNAME；**不要动 `oss` 的 CNAME、证书托管、Bucket CORS、Bucket 权限或数据**；
   - 没有任何文件迁移/数据库变更；如回滚代码，按 DEPLOYMENT 9.2 处理。

---

## 5. 最终验收清单（控制台 + 应用全链路）

> 建议在完成第 4 章部署后逐项勾选；任何一项未通过都不要视为完成。

### 5.1 控制台 / 网络

- [ ] `cdn.iwujiang.cc` 首次添加时的域名归属权验证已通过（`verification.iwujiang.cc` 的 TXT 记录值与控制台一致，页面提示验证成功）；该 TXT 与后续 `cdn` CNAME 不冲突。
- [ ] `cdn.iwujiang.cc` 已添加到 CDN，CNAME 状态「已配置」，域名状态已从「配置中」变为「正常运行/已启用」且「管理」按钮可点；CNAME 指向 CDN 分配的 CNAME（不是 OSS 的 CNAME）。
- [ ] `cdn.iwujiang.cc` HTTPS 证书匹配域名、在有效期内（不可复用 `cert-aia78`）；CDN 域名管理列表 HTTPS 显示「已开启」；HTTP 自动跳转 HTTPS（301）；**TLSv1.0/TLSv1.1 已关闭，仅保留 TLSv1.2/TLSv1.3**；HTTP/2 已开启；`openssl s_client` 验证通过。
- [ ] 源站与回源配置：源站为 OSS域名 `arkiv-files-prod-7k2m.oss-cn-shenzhen.aliyuncs.com`（推荐）或源站域名 `oss.iwujiang.cc`（备选）；端口 443、回源协议 HTTPS；OSS域名模式回源 Host/SNI 保持默认 Bucket 域名，源站域名模式回源 Host/SNI 为 `oss.iwujiang.cc`；Range 回源开启、query 参数全部保留。
- [ ] 缓存配置：缓存过期时间已添加 `/*` 规则为不缓存 / 0 秒且权重最高；状态码过期/修改出站响应头/自定义页面/重写访问 URL/自定义 Cachekey/共享缓存/响应过期缓存均保持空或关闭；过滤参数关闭/不忽略参数（忽略参数=否、保留回源参数=是）；智能压缩/页面优化关闭；连续请求 `X-Cache: MISS`。
- [ ] **私有 Bucket 回源未开启**；CDN URL 鉴权未开启；防盗链未开启。
- [ ] 现有 `oss.iwujiang.cc` 完全未动：CNAME 仍为 `arkiv-files-prod-7k2m.cn-shenzhen.taihangrda.cn.`；OSS 控制台该域名绑定/证书托管正常；Bucket CORS 仍为原 5 来源与 6 项 Expose Headers。
- [ ] Bucket 保持私有、阻止公共访问开启、版本控制关闭；未开启公共读前缀。
- [ ] `cdn.iwujiang.cc` 未绑定为 OSS Bucket 的自定义域名（避免与 CDN CNAME 冲突）。

### 5.2 安全与访问控制

- [ ] 无签名访问 `https://cdn.iwujiang.cc/<对象键>` 返回 403，绝不返回 200。
- [ ] 删除 query 或篡改 `Signature` 返回 403。
- [ ] 过期签名 URL 返回 403（不缓存，不命中旧内容）。
- [ ] 已删除文件的签名 URL 立即失效（403/404）；OSS 控制台对象已删除；列表/详情/下载接口立即 404。
- [ ] 日志中无签名 URL、AccessKey/Secret、SecurityToken、CDN 鉴权密钥；文档/截图/聊天无敏感值。

### 5.3 功能与性能

- [ ] 登录后预览 OSS 图片、PDF（翻页/缩放/分段 Range）、视频（拖动进度/跳转）、音频正常；页面 Network 中资源请求 Host 为 `cdn.iwujiang.cc`，且 query 含签名参数。
- [ ] SVG 预览仍走同源 `/api/files/:id/content` 服务端代理，响应带 `Content-Security-Policy: sandbox`、`X-Content-Type-Options: nosniff`，支持 Range；不出现 CDN 直链。
- [ ] 下载：`/api/files/:id/download` 仍 302 到签名地址（Host `cdn.iwujiang.cc`），浏览器保存文件名正确（含中文原名），内容与大小一致；大文件 Range/断点续传正常。
- [ ] 上传：OSS 模式下新建上传/续传/完成仍正常；浏览器 Network 中 `UploadPart` 的 `PUT` 仍发往 `https://oss.iwujiang.cc`，带 STS 凭证与 `x-oss-security-token`、`Content-MD5`，**不经过 `cdn.iwujiang.cc`**。
- [ ] CORS：生产与本地开发来源的预检均通过；`Access-Control-Allow-Origin` 精确匹配且无重复；Expose Headers 含 6 项；`Vary: Origin` 正常。
- [ ] 删除/取消/清理任务回归正常；本地存储模式上传/预览/下载/删除不受影响。
- [ ] CDN 监控/用量中能看到预览/下载流量；费用中心预算/余额提醒已设置；两个证书（`oss.iwujiang.cc` 2027-03-22 与 `cdn.iwujiang.cc` 新证书）到期提醒已设置。

### 5.4 失败回滚验证（可选但建议）

- [ ] 临时清空 `OSS_CDN_DOMAIN` 并重启，签名 URL 回退 `https://oss.iwujiang.cc`，预览/下载恢复直连；再恢复配置后恢复 CDN。
- [ ] 确认控制台停用 CDN 域名不影响的 `oss.iwujiang.cc` 直传与直连签名访问（可在维护窗口验证）。

---

## 6. 常见问题排查

| 现象 | 可能原因 | 排查与处理 |
| --- | --- | --- |
| 首次添加域名时「归属权验证」一直失败/待验证 | ① TXT 记录加到了错误主机（如 `cdn` 或 `oss`）或错误域名；② 记录值复制不完整/大小写不符/带了引号或空格；③ DNS 尚未生效；④ `verification` 主机存在冲突 CNAME；⑤ 选错了「文件验证」；⑥ 本机/本地递归 DNS 缓存了空结果 | 按 2.1.1 核对：`verification.iwujiang.cc` 的 TXT 与页面 `verify_...` 完全一致；用 `dig +short TXT @223.5.5.5 verification.iwujiang.cc` 确认公网可见；如果 `@223.5.5.5` 有值而本地 `dig` 无输出，是本地缓存问题，直接回页面点验证或刷新本机 DNS 缓存；等待 5–10 分钟后再试；改用 DNS 解析验证（不要用文件验证）；保留其他无关 TXT 记录，只新增所需值 |
| 域名 CNAME 状态「已配置」但状态一直「配置中」、操作列按钮灰/点不了 | CDN 正在部署域名配置；平台在「配置中」期间禁用管理/快捷配置/复制配置等按钮；不是 CNAME 错误，也不是需要重新添加 | 等待几分钟到 30 分钟并刷新列表，等状态变为「正常运行/已启用」后按钮恢复；期间可并行申请 HTTPS 证书（2.3.1），不要改 CNAME/删除重加；超过约 2 小时仍配置中按 2.2.1 排查或提工单 |
| 想配置 HTTPS 但「管理」按钮点不了 / 找不到 HTTPS 配置入口 | 域名仍处于「配置中」，操作被锁定；或域名证书尚未申请；HTTPS 列显示「未开启」是因为还没绑定证书 | 先等域名状态变为「正常运行/已启用」、确认「管理」可点，再进入 管理 → HTTPS配置；证书需匹配 `cdn.iwujiang.cc`（不能复用 `oss.iwujiang.cc` 的 `cert-aia78`） |
| 访问 CDN 签名 URL 返回 403 `AccessDenied` | ① CDN 丢弃/改写了 query（过滤参数开启）；② 回源 Host 不是 `oss.iwujiang.cc`；③ 签名已过期；④ 签名被 CDN 重编码导致不一致；⑤ 签名 URL 被复制时截断 | 先用**同一个签名 URL 直连 `oss.iwujiang.cc`** 验证签名本身有效；再检查 CDN 回源参数是否保留全部 query、回源 Host、缓存/过滤参数；对比响应 `x-oss-request-id`/CDN 日志 |
| 访问 CDN 返回 200 但内容错误/旧内容 | ① CDN 缓存未设为 0；② 缓存键忽略 query；③ 对象被同名覆盖 | 检查缓存规则是否 `/*` 不缓存、过滤参数是否关闭；控制台刷新缓存后重试；仍异常则停用 CDN 域名 |
| 未签名访问也返回 200 | ① 开启了私有 Bucket 回源；② CDN 缓存了之前有效签名响应；③ Bucket 被改公共读/绑定了 CDN 域名；④ 命中了其他源站 | **立即停止使用并回滚 CDN 配置**；关闭私有 Bucket 回源、清空缓存、确认 Bucket 私有与阻止公共访问开启；用无签名 curl 复测 403 |
| 返回 404 / NoSuchBucket / InvalidBucketName | 回源 Host 仍为 `cdn.iwujiang.cc` 或填错源站；源站协议/端口不对；对象键路径错误/编码错误 | 核对所选源站（OSS域名 Bucket 默认域名，或源站域名 `oss.iwujiang.cc`）、端口 443、协议 HTTPS、回源 Host 与源站模式匹配；用直连 OSS 同一路径对照 |
| 返回 502 / 504 | CDN 回源 HTTPS 握手失败（SNI 不对/OSS 证书过期）；回源超时过短；源站域名解析异常 | 源站域名模式检查回源 SNI `oss.iwujiang.cc`、`openssl s_client -connect oss.iwujiang.cc:443` 证书有效；OSS域名模式确认所选 Bucket 域名正确、端口 443 且回源协议为 HTTPS；适当调大回源超时 |
| OSS域名源站（Bucket 默认域名）下签名 URL 访问 403/异常 | CDN 未透传 OSS 签名 query；开启了私有 Bucket 回源或缓存；源站端口/协议不是 HTTPS；偶发兼容问题 | 先按第 3 章用未签名请求确认 403、再检查回源参数/过滤参数、缓存规则、回源协议和端口；若仍异常，改用源站域名 `oss.iwujiang.cc` + 端口 443 + 回源 Host/SNI `oss.iwujiang.cc` 测试对照，并保留两种方式各自的验证结果 |
| 浏览器报 CORS 错误 | ① 响应缺 `Access-Control-Allow-Origin` / Expose Headers；② CDN 与 OSS 同时返回导致重复 ACAO；③ 来源未精确匹配 | 用 `curl -i -H 'Origin: ...'` 检查响应头数量与值；只保留一处 CORS 配置；来源不要带结尾 `/`、不要用 `*`；确认 `Vary: Origin`；本地来源用 `http://` + 正确端口 |
| 视频无法拖动 / PDF 分段加载 / Range 请求不是 206 | CDN 未开启 Range 回源；开启了压缩/改写；未暴露 `Content-Range`/`Accept-Ranges`；缓存或回源参数异常 | 开启 Range 回源；关闭智能压缩/页面优化；检查 CORS Expose Headers；用 `curl -H 'Range: bytes=0-1023'` 验证 206 与 `Content-Range` |
| 下载文件名变成乱码或被忽略 | `response-content-disposition` 未透传到 OSS，或 query 被过滤/重写 | 检查回源/过滤参数保留全部 query；用 GET `curl -sS -D - -o /dev/null`（可加 `-r 0-0`）对比直连 OSS 与 CDN 的 `Content-Disposition`；确认中文文件名按 RFC 5987 编码 |
| 接入 CDN 后上传报 CORS / 失败 | 误把 `oss.iwujiang.cc` 改绑 CDN、误改 `OSS_CUSTOM_DOMAIN` 为 CDN 域名、误改 Bucket CORS/证书、或 CDN 域名被绑定到 Bucket | 立即核对 `dig oss.iwujiang.cc CNAME` 仍为 OSS 专用 CNAME；`OSS_CUSTOM_DOMAIN` 仍为 `https://oss.iwujiang.cc`；恢复 OSS CNAME/证书/CORS（若改过）并按 9.5 复验上传 |
| 浏览器仍访问 `oss.iwujiang.cc`（没走 CDN） | 应用未部署 `OSS_CDN_DOMAIN` 支持，或 `.env` 未加/未重启，或前端缓存旧签名 URL | 检查 `/api/files/:id/signed-url` 返回的 `url` Host；确认 `.env` 配置并重启；后端代码已部署到包含 `ossSignedUrlDomain` 的版本；清理浏览器缓存/重新打开预览 |
| 删除文件后 CDN 仍能打开 | CDN 启用了缓存、或开启了私有 Bucket 回源、或对象未真正删除 | 检查缓存规则是否不缓存；检查 CDN 刷新缓存；确认 OSS 对象已删除且 Bucket 私有；必须停止使用直至无签名/删除后访问均失败 |
| 证书报错 / NET::ERR_CERT | CDN 域名未配置证书或选错证书；证书不匹配 `cdn.iwujiang.cc`；证书过期；证书链不完整 | 在 CDN 控制台 HTTPS 配置选择正确证书并等待下发；用 `openssl s_client -connect cdn.iwujiang.cc:443 -servername cdn.iwujiang.cc` 检查 subject/dates；不要将 OSS 证书托管当作 CDN 证书使用；上传证书时确保带完整中间证书链 |
| 提交证书申请后一直显示「等待 CA 审核签发」/列表仍是待申请、审核中 | ① 还在等待 CA 验证与签发（DV 证书通常当天完成，非即时）；② 提前删除了 `_dnsauth.cdn` TXT 验证记录导致失败；③ 页面未刷新/列表缓存 | 关闭弹窗后刷新 SSL 证书列表；确认 `dig +short TXT _dnsauth.cdn.iwujiang.cc` 仍能查到验证值；**在证书签发并部署完成前不要删除该 TXT 记录**；不要重复提交申请；等待状态变为「已签发」；长时间未签发可联系证书服务支持 |
| 看到证书页要求添加 DNS 解析记录，误以为要修改 `cdn` 的 CNAME | 混淆了「CDN 加速 CNAME」与「证书 DNS 验证 TXT」：`cdn` 是 CNAME 指向 CDN；证书验证是在 `_dnsauth.cdn` 主机添加 TXT | **取消对 `cdn` CNAME 的编辑，不要修改它**；检查 `_dnsauth.cdn` TXT 是否已存在（`dig +short TXT _dnsauth.cdn.iwujiang.cc`）；若不存在则用「添加记录」新建 TXT（主机记录 `_dnsauth.cdn`，值复制证书控制台）；若已存在且 DNS 校验成功则等待 CA 签发即可 |
| HTTPS 配置页证书下拉为空 / 找不到刚签发的证书 | 证书与 CDN 不在同一阿里云账号；证书状态不是「已签发」；证书域名/SAN 不匹配 `cdn.iwujiang.cc`；签发的证书仍在审核/待验证 | 确认证书控制台账号与 CDN 账号一致；完成 DNS 验证等待「已签发」（不要提前删 `_dnsauth.cdn` TXT）；核对证书匹配域名含 `cdn.iwujiang.cc`；在 HTTPS 配置页使用「上传证书」或刷新页面；仍不行时在证书服务确认证书已同步 |
| 保存 HTTPS 配置后域名列表仍显示「HTTPS 未开启」 | 配置下发需要 5–10 分钟；未点保存/未选证书；或证书配置未生效 | 等待 5–10 分钟刷新列表；重新进入 管理 → HTTPS配置 确认证书已选择、开关已打开并保存成功；刷新浏览器/稍后再看；仍异常时重新选择证书保存或提工单 |
| 开启 HTTPS 后 HTTP 访问未跳转 | 未开启「强制 HTTPS 跳转」，或证书未配置成功；浏览器缓存了之前的 301/访问 | 在 HTTPS配置确认已开启强制 HTTPS 跳转并保存；等待生效；用 `curl -I http://cdn.iwujiang.cc/` 验证 301；浏览器无痕窗口重试 |
| 费用明显增加 | 不缓存导致每次请求都回源，产生 CDN 流量 + OSS 回源流量双重计费；或误将上传流量引入 CDN | 查看 CDN 与 OSS 账单/用量；确认上传仍直传 OSS；设置预算提醒；如无法接受成本，清空 `OSS_CDN_DOMAIN` 并停用 CDN 域名回滚直连 |
| CDN 控制台提示域名未备案 | `iwujiang.cc` 未在该账号完成 ICP 备案接入 | 按阿里云备案流程确认/办理备案，或暂停 CDN 使用；不要用未备案域名强行上线 |
| HTTPS 配置里 TLSv1.0/TLSv1.1 显示已开启 | CDN 默认加密套件/协议版本包含旧协议 | 在 HTTPS配置 → TLS加密套件与协议版本配置 → 修改配置，关闭 TLSv1.0/1.1，仅保留 TLSv1.2/1.3 并保存；用 `openssl s_client -tls1_1` 验证不再协商成功（2026-12-29 已关闭） |
| 回源配置里「阿里云OSS私有Bucket回源」有「点击授权」按钮 | 该账户尚未授权 CDN 访问 OSS；这是正常的未授权状态 | **不要点击授权**；保持状态关闭即可，访问控制由 OSS 签名 URL 负责；若误授权，请检查并关闭该功能，并做未签名访问 403 验证 |
| 回源配置里「重写回源参数」开关 | 关闭后默认原样透传全部查询参数 | **保持关闭**；开启后可能忽略/删除签名 query 导致 403 或下载文件名失效；如误开请关闭并复测签名 URL |
| 回源配置显示「回源协议 配置中」 | 刚保存 HTTPS/443 配置正在下发 | 等几分钟点「刷新」；若长时间不生效，重新保存回源协议或提工单；期间不要改其他无关配置 |

---

## 7. 操作完成后的文档同步记录

**2026-12-30 已同步以下文档**（原「CDN 不配置」表述已更新为「CDN 已开通，仅用于预览/下载读取」；真实 CDN 签名验收、缓存规则最终状态与生产部署仍未完成，文档中保持待办）：

- `需求文档.md`：已更新为 v0.7（OSS CDN 加速扩展）；v0.6 需求/TODO/handoffs 已归档至 `docs/archive/oss-v0.6/`；
- `AGENTS.md`：仓库状态、双域名约束、环境变量、归档入口与核对清单已同步；
- `.env.example`：已新增 `OSS_CDN_DOMAIN` 占位与注释；
- `README.md`：OSS/CDN 配置说明、文档索引、常见问题与需求边界已同步；
- `docs/DEPLOYMENT.md`：4.2 `.env`、5.7 OSS 流量/Nginx/CDN、第 13 章上线检查与运维（两个证书、CDN 回源/缓存/费用提醒）及附录变量表已同步；
- `docs/OSS-PREPARATION.md`：5.6 CDN 说明与状态已更新，`oss.iwujiang.cc` 仍不绑定 CDN；
- `docs/GO-LIVE-CHECKLIST.md`：已增补 CDN 控制台/预览/下载/回退/双证书/费用检查项，v0.6 交接链接改指归档目录；
- `TODO.md` / `docs/handoffs/`：已补充 v0.7 任务拆解、交付记录与交接文档（未验证项保持未勾选）。

---

## 8. 官方入口（避免进错控制台）

- 阿里云 CDN 控制台：<https://cdn.console.aliyun.com/>
- 阿里云 OSS 控制台：<https://oss.console.aliyun.com/>
- 云解析 DNS 控制台：<https://dns.console.aliyun.com/>
- 数字证书管理服务（SSL 证书）：从阿里云控制台搜索「数字证书管理服务」进入
- 费用中心：从阿里云控制台右上角「费用」进入，设置预算/余额提醒

> 控制台界面与功能名称会随阿里云版本调整；如果某菜单名称与本文不同，以对应控制台的「域名管理 → 管理」中实际选项卡为准，但**参数值、域名职责分离、不缓存、禁止私有 Bucket 回源、保留 query、不动 `oss.iwujiang.cc`** 这些约束不变。
