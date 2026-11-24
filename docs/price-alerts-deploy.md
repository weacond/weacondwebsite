# 价格告警 + Web Push 端到端部署手册

> 把「用户设价 → 落库 → cron 评估 → VAPID 推送」管线真正跑起来。
> 设计：任一要件缺失，管线**优雅降级**为 inert/preview（绝不报错、绝不 500、绝不发半成品）。
> 字段单一事实源 = `lib/alerts.js`：`price` / `direction∈{above,below}` / `user_id` 为字符串 email。

## 0. 一键自检（无需任何配置就能跑）

```bash
npm test              # 全量测试全绿（含 schema 契约守卫 + 告警管线全模块：cronGuard/alerts/alertDispatch/pushSender/priceResolver/health/alertsClient/preflight）
npm run build         # 构建通过
npm run preflight:alerts   # 本地一致性预检（无需网络/密钥）：抓「看似配齐但功能不通」的静默失败；无配置时仅 ⚠️ warn（cron 密钥/Alpha Vantage/cooldown 未设），退出码 0
```

未配 Supabase / 价格源 / VAPID 时，`/api/cron/alerts` 仍返回 `200 { ok:true, live:false, summary:{…preview:true} }`——
安全停在「预览」，不会误推。

## 1. 跑 Supabase 迁移（建表）

- **去哪**：https://supabase.com → 你的项目 → **SQL Editor**
- **做什么**：粘贴 `supabase/price_alerts.sql` 全文执行。
- **建了什么**：`push_subscriptions`（端点 + 加密密钥）+ `price_alerts`（标的 + 方向 + 阈值价 + 启用开关）。
- **契约（务必与代码一致）**：列名 `price`（非 threshold）、`user_id text`（非 uuid）、唯一键 `(user_id, ticker, direction)`、`direction ∈ {above,below}`。
- **找什么**：执行后在 **Table Editor** 能看到这两张表。`tests/priceAlertsSchema.test.mjs` 守卫这些不变量，改 schema 时若破坏即红。

## 2. 生成 + 填 VAPID 密钥

- **命令**：`node scripts/generate-vapid-keys.mjs`（输出 P-256 密钥对：JWK 私钥 + 公钥）。
- **去哪填**：
  - `NEXT_PUBLIC_VAPID_PUBLIC_KEY`（**前端**）← 生成出的公钥；并设 `NEXT_PUBLIC_USE_WEB_PUSH=true`。
  - `VAPID_PRIVATE_KEY`（**服务端**，勿提交 git）← 生成出的私钥（JWK 串或 PEM 皆可，`lib/pushSender.js` 两者都认）。
  - `VAPID_SUBJECT` ← 必须是 `mailto:` 或 `https://` URL（默认 `mailto:push@weacond.com`）。
- **找什么**：浏览器 `Notification` 权限授予后，`/api/push` 把订阅落进 `push_subscriptions`。

## 3. 配价格源

- **去哪**：https://www.alphavantage.co/support/#api-key 申请免费 key。
- **填**：`ALPHA_VANTAGE_API_KEY`（仅服务端）。缺则 `resolvePrices` 走 mock（`live:false`），不触发推送。

## 4. 配 Cron 触发器（定时调 /api/cron/alerts）——⚠️ 关键纠偏：CF Pages 没有「定时发外部 GET」

> **纠偏（重要）**：Cloudflare **Pages 本身没有**「按 Cron 定时发一个外部 GET」的能力。Cron Trigger 是
> **Cloudflare Workers** 的特性（Worker 上的 `scheduled()` 入口，见 Cloudflare 文档 `workers/configuration/cron-triggers`）；
> Pages 只有 **Deploy Hook**（POST→触发一次*重新构建*），不是「定时打你的 URL」。所以**别去 Pages 面板找
> 「Cron Triggers」（那里没有）**——下面三选一。
>
> 鉴权不变：端点 `lib/cronGuard.js` 同时认 header（`x-cron-secret` / `Authorization: Bearer`，外部 cron/cURL 用）
> 与 query（`?token=` / `?x-cron-secret=`）。**CF 系/托管 cron 设不了自定义 header，只能走 `?token=`**——
> 用 header 会每次 401、静默不推（这正是「CF 上 cron 永不触发」的根因，已由 `lib/cronGuard.js` 修好）。

### 选项 A（推荐，零新基建，复用已有 CI）：GitHub Actions `schedule`
- 已随本仓提供 `.github/workflows/cron-alerts.yml`（**独立**轻量 workflow；默认休眠，仅 `workflow_dispatch` 手动触发）。
- 启用：① 把该文件里 `schedule:` 那 2 行注释取消 → ② 改 `TARGET_URL` 为你的域名 → ③ 配 GitHub Secret `ALERTS_CRON_SECRET`（= 主站 `?token=` 的值）。
- ⚠️ **不要把 `schedule` 加到 `deploy.yml`**——那会让**整站**每 5 分钟重建一次。

### 选项 B（CF 原生、最省心）：QStash
- https://dash.qstash.io → 新建 Subscription → URL 填 `https://<你的域名>/api/cron/alerts?token=<ALERTS_CRON_SECRET>`
  → Trigger 选 **Schedule** `0 */5 * * * *` → Create。到点 QStash 替你 GET 端点，免费额度够用，无需维护 Worker。

### 选项 C（完全自包含、无第三方）：独立 scheduled Cloudflare Worker
- 已随本仓提供 `workers/cron-alerts/index.js` + `wrangler.toml`（`[triggers] crons = ["*/5 * * * *"]`）。
- 部署：`cd workers/cron-alerts && npx wrangler deploy && npx wrangler secret put CRON_SECRET`（值 = 主站 `ALERTS_CRON_SECRET`）。
- Worker 的 `scheduled()` 到点 `fetch` 主站 `?token=` 端点（query + header 双发）。

### 安全（三个选项都要，先做这步）
先把 `ALERTS_CRON_SECRET` 填进服务端 env（放 GitHub Secret；`deploy.yml` 的 `wrangler-action secrets:` 后**紧接一次 `pages deploy`**
会自动写入并挂载到 CF 运行时——所以**改 secret 后你只需 push 到 main**，CI 会自动重部署挂载，无需手动进 CF Dashboard）；
再把**同一个值**作为 `?token=` 用进所选触发器。二者必须一致。留空 = 端点开放（仅本地/灰度，会打 warn；**生产务必配**）。

### 验证
建好后 `GET https://<你的域名>/api/cron/alerts/health?token=<ALERTS_CRON_SECRET>` 应 `ok:true`（配齐 supabase + vapid + priceSource 后）；
或等下次触发，看 `/api/cron/alerts` 的 `summary`：`fired>0` 且 `dispatched>0`、`preview:false`。

## 5. 端到端验证（放量前必做）

0. **先探线上 health**：`npm run verify:alerts -- --url https://<你的 pages.dev 域名> --token $ALERTS_CRON_SECRET`（端点带同款 cron 守卫，配了 secret 须带 `--token`；`--json` 机读 / `--dry` 只打印 URL / `--require-live` 供 CI 门禁）——
   应报 ✅ live（或 🟢 inert-preview：管线通但暂无订阅/告警）；报 🔴 则按脚本提示补 env / 跑迁移 / 建 Cron Trigger。
1. staging 域名上，浏览器开一个会触发的价（如某标的 above 一个略低于现价的阈值）。
2. 浏览器授权通知 + 已订阅（`/api/push` 落库）。
3. 手动跑一次 cron（或等下次触发），看 `/api/cron/alerts` 响应 `summary`：`fired>0` 且 `dispatched>0`、`preview:false`。
4. 确认通知真到达浏览器。
5. **crypto 路径诚实标注**：`lib/pushSender.js` 的 HKDF/ECDH-ES/A256GCM 为规范实现 + 自门控，结构已单测，
   但「浏览器能否解密收到」CI 无法覆盖——**务必在第 5 步用真实订阅验通后再放量**；若解密失败，
   建议换成熟库（如 `@noble/hkdf`）替换 HKDF 后再上线。

## 环境变量速查

| 变量 | 端 | 必填 | 作用 |
|---|---|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` + `NEXT_PUBLIC_SUPABASE_URL` | 服务端 | 是 | 落库/读库（缺则 inert） |
| `ALPHA_VANTAGE_API_KEY` | 服务端 | 是 | 取价（缺则 mock，live:false） |
| `VAPID_PRIVATE_KEY` + `VAPID_SUBJECT` | 服务端 | 是 | VAPID 推送（缺则 preview） |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` + `NEXT_PUBLIC_USE_WEB_PUSH` | 前端 | 是 | 浏览器订阅（缺则无法订阅） |
| `ALERTS_CRON_SECRET` | 服务端 | 生产必 | cron 安全守卫；**CF Cron 须经 `?token=` 携带**（header 用不了），缺则端点开放 |
| `ALERTS_TABLE` / `PUSH_SUBS_TABLE` | 服务端 | 可选 | 表名覆盖（默认 `price_alerts` / `push_subscriptions`） |
| `ALERTS_COOLDOWN_MS` | 服务端 | 可选 | 同一告警两次推送最小间隔 ms；`0`=不节流（默认，行为不变），建议 `1800000`(30 分钟) 防轰炸。触发后 cron best-effort 回写 `last_fired` |

## 优雅降级矩阵

| 缺失 | 行为 |
|---|---|
| 无 Supabase | 订阅/告警不落库，cron 读到空集 → `preview`（仍 200） |
| 无价格源 | `resolvePrices` 走 mock，`live:false`，无触发 |
| 无 VAPID | `makeSender()` 返回 null，`runAlertEvaluation` 退化为 preview |
| cron 取价/评估/发送任一异常 | 捕获 → 200 + `preview`，绝不 500 |

## 相关代码

- `lib/alerts.js`（单一事实源：normalizeAlert/evaluateAlert/useAlerts）
- `lib/alertsClient.js`（best-effort 同步到 `/api/alerts`）
- `pages/api/alerts.js`（CRUD + 按 user 隔离）
- `pages/api/push.js`（订阅落库）
- `pages/api/cron/alerts.js`（调度入口：取订阅+告警 → 取价 → 评估 → 分发；守卫见 `lib/cronGuard.js`）
- `pages/api/cron/alerts/health.js`（运维探针：管线是否配好/在册，恒 200、隐私安全）
- `lib/cronGuard.js`（触发守卫单一事实源：header `x-cron-secret`/`Bearer` + query `?token=`/`?x-cron-secret=`；CF Cron 只能走 query）
- `lib/priceResolver.js`（ticker→现价，逐标的失败不阻断）
- `lib/alertDispatch.js`（评估+分发主线，纯逻辑+注入适配器）
- `lib/pushSender.js`（VAPID + ECDH-ES + A256GCM 自门控发送器）
- `tests/priceAlertsSchema.test.mjs`（schema↔代码契约守卫）
- `supabase/price_alerts.sql`（建表）

## 运维 / 预检脚本

- `scripts/preflightAlerts.mjs`（`npm run preflight:alerts`：本地**交叉一致性**预检，无网络/不泄密；抓「看似配齐但功能不通」的静默失败，如 `USE_WEB_PUSH=true` 却缺 VAPID 三件套）
- `scripts/verifyAlertsPipeline.mjs`（`npm run verify:alerts`：线上探针打 `/api/cron/alerts/health`，`--require-live` 供 CI 门禁）
- `scripts/checkSecrets.mjs`（CI 是否把 6 个告警密钥配进 Actions）
- `scripts/generate-vapid-keys.mjs`（生成 P-256 VAPID 密钥对）
- `scripts/verifyAlertsPipeline.mjs`（线上探针：打 `/api/cron/alerts/health` 报就绪结论；`npm run verify:alerts`）
- `tests/verifyAlertsPipeline.test.mjs`（探针纯判定单测）

## 附：平台迁移备忘（暂不动）

- `next-on-pages` 目前是 early/beta 适配器，未来 Cloudflare 可能转向官方支持的 **OpenNext**（`@opennextjs/cloudflare`）作为 Next 适配层。
- 若真要迁移，改动点集中在：`.github/workflows/deploy.yml` 的部署命令 + `wrangler.toml`，并**复核本手册所有 `/api` 路由在 OpenNext 适配器下的等价实现**（本手册 §3/§4 的 cron 触发逻辑、§4 的守卫契约需重新验证）。
- **当前无需任何动作**：现链路（next-on-pages）运行正常，迁移属未来维护项，非上线前置条件。参考 Cloudflare 官方 next-on-pages / OpenNext 文档。