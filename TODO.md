# arkiv 开发 TODO（需求文档 v0.7：OSS CDN 加速扩展）

> 拆解日期：2026-12-30
> 需求来源：`需求文档.md` v0.7（已确认版，2026-12-29 用户确认 CDN 域名 `cdn.iwujiang.cc` 与双域名职责分离）
> 基线：v0.6「本地 / OSS 双存储扩展」已完成交付并归档至 `docs/archive/oss-v0.6/`；更早 MVP v0.4 归档至 `docs/archive/mvp-v0.4/`
> 使用方式：
> - 按阶段顺序推进；每个任务是一个可独立开发、独立交付、独立测试的功能单元。
> - 自动化测试一律使用 Fake/Stub 的 OSS/STS 客户端，不依赖真实 CDN/OSS/密钥/网络；真实 CDN 链路验收只在人工环境执行，使用 `docs/CDN-ACCELERATION.md` 与生产/本地 `dev/` 流程，不把真实签名 URL 写入文档或提交。
> - 未验证项、需用户执行的生产部署/控制台项不得勾选为完成，必须在交付记录或待复验项中显式标注。
> - 本阶段不执行实际服务器部署，不修改服务器、DNS、Nginx、systemd、生产数据库或阿里云控制台；相关操作由用户按文档执行。

## 阶段总览

| 阶段 | 模块 | 目标交付 | 依赖 | 独立验收重点 |
| --- | --- | --- | --- | --- |
| 0 | 需求与历史归档 | v0.7 需求文档、v0.6 需求/TODO/handoffs 归档、新 TODO 框架 | 无 | 归档完整、当前文档入口正确、旧文档不再作为事实来源 |
| 1 | 应用侧 CDN 配置与签名域名拆分 | `OSS_CDN_DOMAIN` 配置校验、`ossSignedUrlDomain`、签名 URL/302 使用签名域名、上传域名不变、设置快照/页面展示、测试与 `.env.example` | 阶段 0 | 配置单测、签名 Host 单测/集成测试、上传 customDomain 不变、无敏感泄露 |
| 2 | 文档同步与运维配置 | AGENTS/README/DEPLOYMENT/OSS-PREPARATION/GO-LIVE-CHECKLIST/CDN 手册同步 | 阶段 1 | 文档与实现/配置一致、无“CDN 不配置”残留、无真实密钥/签名 URL |
| 3 | 全量回归与验收 | 全量 lint/typecheck/format/test/build、真实 CDN 人工验收清单、生产部署与回滚说明 | 阶段 1、2 | 自动化全绿；真实 CDN 条目需人工验证后才可勾选 |

---

## 阶段 0：需求与历史归档

### 0.1 需求文档 v0.7 与 v0.6 文档归档
- **依赖**：无
- **功能目标**：新增 v0.7 CDN 加速扩展需求文档作为当前唯一需求事实来源；归档 v0.6 需求文档、TODO 与全部交接文档，保持历史可查。
- **实现清单**：
  - [x] 新增根目录 `需求文档.md` v0.7（背景、双域名职责、`OSS_CDN_DOMAIN` 语义、接口/设置/安全/验收/已确认事项/修订记录）。
  - [x] 归档 v0.6 文档至 `docs/archive/oss-v0.6/`：`需求文档.md`、`TODO.md`、`handoffs/`（0.1–10.2 共 75 个交接文件）。
  - [x] 新增 `docs/archive/oss-v0.6/README.md` 归档说明与当前文档入口。
  - [x] 根目录 `TODO.md` 切换为 v0.7 任务拆解。
- **独立交付测试 / 完成标准**：v0.6 归档文件齐全；根 `需求文档.md` 为 v0.7 且指向归档；`docs/handoffs/` 仅保留当前阶段交接；归档 README 链接有效。
- **交付记录（2026-12-30）**：完成上述需求文档整理与归档；v0.6 历史待复验项保留在归档文档并在本 TODO 附录列出，不视为已完成。交接见 `docs/handoffs/0.1-v0.7-requirements-archive.md`。
- [x] 已完成

---

## 阶段 1：应用侧 CDN 配置与签名域名拆分

### 1.1 `OSS_CDN_DOMAIN` 配置解析、校验与 getter
- **依赖**：0.1
- **功能目标**：支持可选 `OSS_CDN_DOMAIN`（HTTPS origin，不带结尾 `/`/路径/查询/认证信息），未配置/留空回退 `OSS_CUSTOM_DOMAIN`；非法时记录 issue 且 OSS 配置不就绪；暴露 `ossCdnDomain`、`ossSignedUrlDomain`。
- **实现清单**：
  - [x] `server/src/config/oss-config.ts`：`OssVariableName`/`OssConfig` 新增 `OSS_CDN_DOMAIN`/`cdnDomain`；可选解析与 issue；错误不包含配置值。
  - [x] `server/src/config/env.validation.ts`：`ValidatedEnv.OSS_CDN_DOMAIN` 映射。
  - [x] `server/src/config/app-config.service.ts`：新增 `ossCdnDomain`、`ossSignedUrlDomain = ossCdnDomain ?? ossCustomDomain`，更新上传域名注释。
- **独立交付测试 / 完成标准**：`oss-config.spec.ts`、`env.validation.spec.ts` 新增合法/留空/非法/回退/不回显值用例并通过；类型检查通过。
- **交付记录（2026-12-30）**：已实现并通过单元测试；非法 `OSS_CDN_DOMAIN` 不阻止应用启动但使 OSS 模式 `valid/complete=false`，与既有 OSS 变量一致。交接见 `docs/handoffs/1.1-oss-cdn-config.md`。
- [x] 已完成

### 1.2 签名 URL 与 302 跳转使用生效签名域名
- **依赖**：1.1
- **功能目标**：`OssSignedUrlService`、`OssFileSignedUrlService`、`OssModule` 工厂使用 `ossSignedUrlDomain`；`/api/files/:id/signed-url`、`/content`（OSS 非 SVG 302）、`/download`（OSS 302）使用 CDN 域名；上传 `init`/`credentials` 的 `customDomain` 保持 `OSS_CUSTOM_DOMAIN`。
- **实现清单**：
  - [x] `server/src/storage/oss/oss-signed-url.ts`：签名器选项改为 `signedUrlDomain`，工厂读取 `ossSignedUrlDomain`。
  - [x] `server/src/storage/oss/oss.module.ts`：注入工厂改用 `ossSignedUrlDomain`。
  - [x] `server/src/files/oss-file-signed-url.service.ts`：签名域名 origin 校验改为 `ossSignedUrlDomain`；Host 不一致返回脱敏 `OSS_SIGN_FAILED`。
  - [x] `server/src/uploads/uploads.service.ts`：保持 `customDomain` 使用 `ossCustomDomain`（未改动，仅验证测试覆盖）。
- **独立交付测试 / 完成标准**：配置 CDN 时签名器/文件签名服务/signed-url 集成测试/302 集成测试 Host 为 CDN；未配置回退 OSS 域名；SVG 代理不变；上传 `init`/续期 `customDomain` 仍为 OSS 自定义域名。
- **交付记录（2026-12-30）**：已实现；`oss-signed-url.spec.ts`、`oss-file-signed-url.service.spec.ts`、`oss.module.spec.ts`、`files-signed-url.spec.ts`、`files-stream-oss-redirect.spec.ts`、`files-oss-svg-proxy.spec.ts`、`uploads-oss-sts-init.spec.ts`、`uploads-oss-credentials-renewal.spec.ts` 通过；真实 CDN 人工验收见 3.2。交接见 `docs/handoffs/1.2-signed-url-cdn-domain.md`。
- [x] 已完成

### 1.3 存储设置快照与前端展示
- **依赖**：1.1
- **功能目标**：OSS 配置快照新增非敏感 `cdnDomain`/`signedUrlDomain`；设置页展示上传域名与生效签名域名（CDN 加速 / OSS 直连）及回退说明。
- **实现清单**：
  - [x] `server/src/settings/oss-config-status.service.ts`：快照字段与构造更新。
  - [x] `web/src/types.ts`：`OssVariableName`、`OssConfigSnapshot` 类型更新。
  - [x] `web/src/views/StorageSettingsView.vue`：新增「预览 / 下载签名域名」展示与提示，更新自定义访问域名说明。
  - [x] 相关快照/API/Store/组件/页面测试更新。
- **独立交付测试 / 完成标准**：服务端设置/快照接口测试、前端 StorageSettingsView 测试与类型检查通过；页面 DOM 不出现密钥；未配置时显示「OSS 直连」，配置后显示「CDN 加速」与 CDN 域名。
- **交付记录（2026-12-30）**：已完成并通过 `oss-config-status.service.spec.ts`、`settings-storage-settings.spec.ts`、`StorageSettingsView.spec.ts` 等测试。交接见 `docs/handoffs/1.3-settings-cdn-display.md`。
- [x] 已完成

### 1.4 `.env.example` 与自动化测试补齐
- **依赖**：1.1–1.3
- **功能目标**：`.env.example` 增加 `OSS_CDN_DOMAIN` 占位与注释；单元测试与集成测试覆盖配置/签名/设置/上传域名不变/日志脱敏。
- **实现清单**：
  - [x] `.env.example` 更新（`OSS_CDN_DOMAIN=` 留空默认 + 注释示例 `https://cdn.iwujiang.cc`，说明上传不受影响与回退语义）。
  - [x] 后端/前端测试更新与新增（配置、签名器、文件签名服务、OssModule、设置快照、API/Store/页面、上传 STS/续期集成测试）。
  - [x] 运行受影响测试通过（详见 3.1 全量回归）。
- **独立交付测试 / 完成标准**：`npm run typecheck`、受影响测试通过；`.env.example` 无真实密钥、无真实签名 URL。
- **交付记录（2026-12-30）**：已完成；受影响前后端测试通过，全量回归见 3.1。交接见 `docs/handoffs/1.4-cdn-tests-env-example.md`。
- [x] 已完成

---

## 阶段 2：文档同步与运维配置

### 2.1 同步 AGENTS / README / DEPLOYMENT / OSS-PREPARATION / GO-LIVE-CHECKLIST / CDN 手册
- **依赖**：1.1–1.4
- **功能目标**：所有活跃文档从「CDN 不配置」更新为「CDN 已开通并用于预览/下载读取」；补充 `OSS_CDN_DOMAIN` 配置、生产部署/回滚、证书/费用提醒与验收清单；明确未执行的部署/控制台项。
- **实现清单**：
  - [x] `AGENTS.md`：v0.7 状态、双域名约束、环境变量、目录/归档入口、核对清单。
  - [x] `README.md`：OSS/CDN 配置说明、文档索引、需求边界、常见问题。
  - [x] `.env.example`：已随 1.4 更新。
  - [x] `docs/DEPLOYMENT.md`：`OSS_CDN_DOMAIN` 环境变量/生产 `.env` 步骤、CDN 链路与回滚、证书/费用提醒。
  - [x] `docs/OSS-PREPARATION.md`：CDN 状态说明与手册链接（不再写“不配置 CDN”）。
  - [x] `docs/GO-LIVE-CHECKLIST.md`：CDN 控制台项与上线后验证项、交接链接归档路径更新。
  - [x] `docs/CDN-ACCELERATION.md`：记录应用侧已实现与文档同步状态，保留真实签名链路待验收项。
  - [x] 新增本阶段 `docs/handoffs/` 交接文档。
- **独立交付测试 / 完成标准**：活跃文档中无过时的“CDN 保持不配置”表述；命令/变量/路径一致；无真实 AccessKey/Secret、SecurityToken、完整签名 URL；链接与相对路径正确。
- **交付记录（2026-12-30）**：已完成上述文档同步；未执行任何服务器/阿里云控制台操作。真实签名链路、生产部署等未验证项在文档中保持待办。交接见 `docs/handoffs/2.1-docs-sync.md`。
- [x] 已完成

---

## 阶段 3：全量回归与验收

### 3.1 全量自动化回归（类型检查 / lint / format / test / build）
- **依赖**：1.1–2.1
- **功能目标**：确认 CDN 改动不影响既有本地/OSS 双存储、上传、预览、下载、删除、清理与设置能力。
- **实现清单**：
  - [x] `npm run typecheck`（server + web 通过）
  - [x] `npm run lint`（server + web 通过）
  - [x] `npm run format:check`（server + web 通过；修正 4 个测试/实现文件的 Prettier 格式）
  - [x] `npm run test -w server`（98 套件 / 907 用例全部通过，MySQL `arkiv_test`，3 个迁移已应用）
  - [x] `npm run test -w web`（31 文件 / 340 用例全部通过）
  - [x] `npm run build`（Nest 构建 + vue-tsc + Vite 构建通过；仅有既有 chunk 体积提示）
- **独立交付测试 / 完成标准**：以上命令全部通过；记录实际用例数与结果。
- **交付记录（2026-12-30）**：全量检查通过：`typecheck`/`lint`/`format:check` 通过；后端 Jest 98 套件 907 用例通过；前端 Vitest 31 文件 340 用例通过；`build` 通过（Vite 既有大 chunk 提示非本次引入）。交接见 `docs/handoffs/3.1-full-regression.md`。
- [x] 已完成

### 3.2 真实 CDN 链路人工验收
- **依赖**：1.2、1.4、生产/本地 `.env` 配置 `OSS_CDN_DOMAIN=https://cdn.iwujiang.cc`（需用户授权操作）
- **功能目标**：按 `需求文档.md` 9.2 与 `docs/CDN-ACCELERATION.md` 第 3/5 章验证真实签名 URL 经 CDN 的预览/下载/Range/CORS/中文名/篡改/删除/Location 与上传不变。
- **实现清单**：
  - [x] 真实签名 URL 经 CDN（本地 `.env` 配置 `OSS_CDN_DOMAIN=https://cdn.iwujiang.cc` + 现有 `dev/` PNG 只读）：预览 200、字节/SHA-256 与直连 `oss.iwujiang.cc` 一致、Range 206 + `Content-Range`、下载 `attachment` + RFC 5987 中文原名（2026-12-30，见 `docs/CDN-ACCELERATION.md` 3.9）。
  - [x] 篡改 `Signature` / 未签名访问 403；临时 `dev/__cdn_verify__/` 对象写入→CDN 200（连续请求均 `X-Cache: MISS`、`x-swift-cachetime: 0`）→`DeleteObject`→同一 URL 404；测试对象已删除（2026-12-30）。
  - [x] CORS：生产来源预检 200、ACAO 单一精确、Expose Headers 6 项、`Vary: Origin`；未配置来源 5174 返回 403（2026-12-29 外部只读，2026-12-30 签名响应复核）。
  - [x] 自动化覆盖：配置 CDN 时 `/signed-url`、`/content`、`/download` 签名 Host、上传 `init`/续期 `customDomain` 仍为 `OSS_CUSTOM_DOMAIN`、SVG 服务端代理带 `CSP sandbox`/`nosniff` 无 CDN 直链。
  - [ ] 控制台最终核对：缓存规则 `/*` 状态变为「配置成功」、证书/预算提醒、Range 回源/忽略参数/私有 Bucket 回源关闭/证书到期提醒等控制台项确认。
  - [ ] 浏览器端整链路（配置 `OSS_CDN_DOMAIN` 后）：页面预览（PDF/视频/图片/音频）、下载、设置页显示「CDN 加速」、真实上传/续传仍直达 `oss.iwujiang.cc`、SVG 代理无直链；及 `/api/files/:id/signed-url`、`/content`、`/download` 响应 Host 实测（需本地/生产部署后登录验收）。
  - [ ] 回滚演练：实际重启应用验证清空 `OSS_CDN_DOMAIN` 后回退 `oss.iwujiang.cc` 并恢复（配置 getter 回退与签名 Host 回退已由自动化覆盖）。
- **独立交付测试 / 完成标准**：9.2 全部条目有实际结果与日期（脱敏记录，不保留签名 URL）；未执行项显式标注待办。
- **交付记录**：2026-12-29 完成 DNS/CNAME、HTTPS 证书/TLS、HTTP→HTTPS、未签名 403、CORS 预检、`X-Cache: MISS` 外部只读验证（`docs/CDN-ACCELERATION.md` 3.8）；2026-12-30 完成本地 `dev/` 对象真实签名 URL 经 CDN 验证（预览 200/字节一致/Range 206/中文名/篡改与未签名 403/临时对象删除后 404/不缓存/CORS；临时对象已清理，3.9）。**浏览器整链路、生产 `.env` 与部署、缓存规则状态变为配置成功、控制台提醒与回退重启演练尚未完成，未勾选完成。**
- [ ] 部分完成（真实签名 URL 已验；浏览器/生产/控制台最终状态/回退重启待办）

### 3.3 生产部署与上线后验证（用户执行，不代操作）
- **依赖**：3.1、3.2、用户授权
- **功能目标**：按 `docs/DEPLOYMENT.md` 与 `docs/CDN-ACCELERATION.md` 4.4 更新生产 `/opt/arkiv/.env`（保持 `root:arkiv 640`）、部署代码/重启、验证 `/api/health` 与设置页、真实业务验收与回滚预案。
- **实现清单**：
  - [ ] 备份生产 `.env`；新增 `OSS_CDN_DOMAIN=https://cdn.iwujiang.cc`；确认 `OSS_CUSTOM_DOMAIN=https://oss.iwujiang.cc`、`OSS_UPLOAD_PREFIX=arkiv/`、`OSS_USE_INTERNAL_ENDPOINT=true` 不变。
  - [ ] 部署/重启后 `/api/health` 为 `status=ok`、`storage.mode=OSS`、`storage.ready=true`；设置页显示「CDN 加速」与 `cookie` 等既有项正常。
  - [ ] 执行 9.2 生产验收并记录；确认不触碰 Bucket CORS/证书/oss.iwujiang.cc。
- **独立交付测试 / 完成标准**：生产上线验证记录脱敏归档；回滚路径可用。
- **交付记录**：（待用户执行；本次未执行任何生产部署或控制台修改）
- [ ] 待用户执行

---

## 附录：继承自 v0.6 的未关闭项（保持原记录，不在本阶段重复实现）

以下事项来自 `docs/archive/oss-v0.6/` 与 `docs/GO-LIVE-CHECKLIST.md`，仍**未关闭**，不得表述为已完成：

- Safari / Firefox 浏览器核心链路复验（v0.6 9.6 部分完成）；
- 连续 >10 分钟长上传的自动续期仅自动化覆盖，未单独手工复现（v0.6 9.9 部分）；
- 生命周期规则保存状态、证书到期提醒、费用预算提醒、曾暴露 AccessKey 的轮换与含明文 CSV 清理需在阿里云控制台确认（角色 `oss:GetObject` 与 CORS 3000 已于 2026-12-24 确认）；
- 真实 OSS 对 GET 拒绝 `response-content-type` 覆盖的偏差待用户最终确认（当前实现沿用：不携带该参数，依赖上传 MIME + `response-content-disposition`；SVG 服务端代理）；
- CDN 浏览器整链路验收、生产 `.env` 增加 `OSS_CDN_DOMAIN` 并部署、缓存规则状态变为配置成功、控制台证书/预算提醒与回退重启演练（真实签名 URL 层已于 2026-12-30 验证，见 `docs/CDN-ACCELERATION.md` 3.9）；
- 服务器 `/opt/arkiv` 当前部署、数据库迁移与线上状态以用户最新说明和现场核查为准（本次未核查、未修改）；
- CDN 新证书 `cdn.iwujiang.cc`（`cert-3jzxf`，到期 2027-03-29）与 `oss.iwujiang.cc` 证书（到期 2027-03-22）续期提醒、CDN 费用预算提醒需用户确认。
