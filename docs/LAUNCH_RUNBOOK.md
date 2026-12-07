# 上线总账 / 上手清单（Launch Runbook）

> 本文件是「你（人工/外部账号）要做什么」的**唯一完整清单**。代码侧已全部就绪（构建/测试/SQL/管线均验证过），
> 剩下的**只有你的账号与配置**。按优先级从上往下做：P0 不做不能线上购买；P1 强烈建议；P2 可选增强。
> 冲突时以 `PLAN.md` / `docs/plans/DEPLOY.md` 为准。最后更新：2026-11-20。

**当前自检结论**：`npm run check:deploy` → 🔴 **3 项阻断**（Stripe / Supabase / R2），其余非阻断。

## ⏱ 时间总览（先读这个，别被下面吓到）
**一句话**：代码 100% 完成，你**不写一行代码**；剩下 = 建 3 个免费账号 + 粘贴 ~17 个代码。**真正慢的是两件「你控制不了」的事**——Stripe 商户验证（1–3 个工作日）+ 法律主体（找律师，数小时到 1 周）。**其余全部 ~1.5 小时**。

| 路径 | 你的动手时间 | 日历时间（含你控制不了的） | 说明 |
|---|---|---|---|
| **A. 本地 demo**（不卖真钱） | **< 30 分钟** | 即时 | `npm install && npm run dev`，**0 账号**就能看（无 WebGPU/无行情时优雅降级）；只是书下不了、云端 AI 兜底不可用 |
| **B. 真卖（生产）** | **~1.5–2 小时** | **~3–7 天** | 日历时间被 Stripe 商户验证 + 法律主体主导；这两件**你无法加速** |

**B 路径逐步（生产）**：① Cloudflare 账号 + 2 个 R2 桶 + token（~15′，**R2 不需手动传书，CI 自动同步**）② Supabase 项目 + 跑 2 个 SQL + 3 个 key（~15′）③ Stripe 账号 + 2 个 key + webhook（~15′，**需先有域名**）④ GitHub Secrets 放 17 个（~20′）⑤ 填 `.env.local` 供本地测试（~5′）⑥ **我**跑 check:deploy + build + 全量测试 + webhook 验签（~5′）⑦ `git push` → CI 部署到 Cloudflare Pages（~10′）⑧ **看 CI 日志 + 用测试卡 `4242 4242 4242 4242` 真下单一次**（~15′，**最大坑：CI 绿≠功能通**）→ ⑨ Stripe 商户验证 **1–3 工作日（你控制不了）** ⑩ 法律主体/数据授权 **数小时–1 周（需律师，你控制不了）** ⑪ 切 `sk_test_`→`sk_live_` + 重冒烟（~10′）。

**你 vs 我 vs 控制不了**：
- **你做**：建账号、复制粘贴代码、`git push`、用测试卡下单（机械，~1.5h）。
- **我做**（你填完真值说一声）：`check:deploy` 验 0 阻断 / 本地 build + 全量测试 / 用你 `whsec_` 验 webhook 验签（不泄密）/ 复核 `.env.local`。
- **你控制不了**：Stripe 商户验证（1–3 天）、法律主体/合同（数小时–1 周，需真律师）。

> **你现在的唯一动作**：选 **A（先看 demo，< 30′）** 还是 **B（直奔卖钱，~1.5h + 等验证）**。A 不需要任何账号。

## ⚠️ 纠错说明（2026-11-20 已按真实管线核实纠正，之前给过 3 处错）
1. **R2 不需手动上传**：电子书走 **REST API + `R2_PUBLIC_URL`**，不依赖 wrangler 绑定（绑定是「冗余保险」，不取消不影响卖书）；内容同步由 **CI 自动**，不要手动 `wrangler r2 object put`。
2. **部署目标是 Cloudflare Pages（`wrangler pages deploy`），不是独立 Worker** → **Durable Object 在此不可用**；全局限流走 Cloudflare 托管限流（WAF）或第三方。
3. **「部署绿 ≠ 功能正常」**：CI 运行时步骤全 `continue-on-error`，CI 绿不代表 Stripe/Supabase/R2 已生效——务必看日志 + 真跑一次购买。

---

## P0 — 阻断项（不做就不能线上购买）

### 1. Cloudflare R2（建桶即可，**无需手动上传**）
- [ ] 建桶（幂等、自动开公共访问）：`npm run enable:r2`（`scripts/enableR2.mjs` 已存在；或控制台建 `weacond-public` 开 public、`weacond-private` 关 public）
- [ ] 创建 R2 API Token（权限 *Object Read and Write*）+ 复制 **Account ID**
- [ ] **内容不要手动传**——`git push` 后 CI 自动同步：`public/ebooks/preview/*`+`index.json`→公开桶、`private/ebooks/content/*`→私有桶（带「防全文泄漏」保险丝）
- [ ] `wrangler.toml` 的 `[[r2_buckets]]` **保持注释**（可选「冗余保险」绑定；要启用须先建好桶 + `npm run check:r2` 通过再取消，否则 `wrangler pages deploy` 会因指向不存在的桶而失败）
- [ ] 本地开发：`.env.local` 填 `R2_PUBLIC_URL`（默认 `https://weacond-public.r2.cloudflarestorage.com`）/ `R2_ACCOUNT_ID` / `R2_API_TOKEN` / `R2_PRIVATE_BUCKET=weacond-private`

### 2. Supabase（用户 + 购买 + 订阅 + 策略表）
- [ ] <https://supabase.com> → **New Project**
- [ ] **SQL Editor** 依次 Run：`supabase/schema.sql` → `supabase/marketplace.sql` → `supabase/privacy.sql`（均幂等，可重复跑；privacy.sql 建 `dsr_requests` 数据主体请求台账，供 `/admin/privacy` 处理 GDPR/CCPA DSR）
- [ ] **Settings → API** 复制 `Project URL` / `anon public` / `service_role`
- [ ] 填 `.env.local`：`NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY`

### 3. Stripe（收款 + 订阅 + webhook）
- [ ] <https://dashboard.stripe.com> 复制 `Secret key`（先 `sk_test_`）+ `Publishable key`（`pk_test_`）
- [ ] **Developers → Webhooks → Add endpoint**：`https://weacond.com/api/checkout/webhook`，事件 `checkout.session.completed` + `invoice.payment_failed` → 复制 `Signing secret`（`whsec_`）
- [ ] 填 `.env.local`：`STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` / `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`
- [ ] 测试卡 `4242 4242 4242 4242` 走通一次 → 确认 `purchases` 表写入

### 4. GitHub Secrets（**全部 17 个放这里；CI 自动把 10 个运行时密钥写入 CF**）
> 在仓库 **Settings → Secrets and variables → Actions** 配（`deploy.yml` 引用的全部 17 个）：
- [ ] `CF_ACCOUNT_ID` + `CLOUDFLARE_API_TOKEN`（需 *Cloudflare Workers Scripts:Write* + *Pages:Read/Write* + R2 权限）
- [ ] `R2_ACCOUNT_ID` / `R2_API_TOKEN` / `R2_PUBLIC_URL`
- [ ] `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- [ ] `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` / `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`
- [ ] `SUPABASE_SERVICE_ROLE_KEY`
- [ ] **价格告警 / Web Push（6 个，P2 增强；缺则告警静默降级，不影响卖书）**：
      `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT`（生成：`node scripts/generate-vapid-keys.mjs`，私钥 JWK 或 PEM 皆可）/
      `NEXT_PUBLIC_VAPID_PUBLIC_KEY` / `NEXT_PUBLIC_USE_WEB_PUSH=true` /
      `ALPHA_VANTAGE_API_KEY`（免费 5 次/分）/ `ALERTS_CRON_SECRET`（如 `openssl rand -hex 32`）

**env 放哪（关键，别放错）**：
- **GitHub Secrets**：上面 17 个（CI 源）。其中 `STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET / SUPABASE_SERVICE_ROLE_KEY / R2_ACCOUNT_ID / R2_API_TOKEN / R2_PUBLIC_URL / VAPID_PRIVATE_KEY / VAPID_SUBJECT / ALPHA_VANTAGE_API_KEY / ALERTS_CRON_SECRET` 这 **10 个运行时密钥，CI 第 2 步 `wrangler-action secrets:` 会自动写入 Cloudflare Pages**——你**不用**手动进 CF Dashboard。
- **`.env.local`**：仅本地 `npm run dev`，填上面全套。
- **Cloudflare Dashboard**：你**不用手动设**——CI 已代为写入运行时密钥。

---

## P1 — 强烈建议（合规 / 法律可信度；非阻断但面向真实用户务必做）

- [ ] **域名邮箱**：`NEXT_PUBLIC_CONTACT_EMAIL` 设为 `privacy@weacond.com` 之类（**非 gmail/hotmail**；`checkDeploy` 会告警免费邮箱）
- [ ] **法律主体**：设 `NEXT_PUBLIC_GOVERNING_LAW`（如 `Singapore`）+ `NEXT_PUBLIC_JURISDICTION`（如 `SIAC`），否则 `/terms` 显示中性占位
- [ ] **Cookie 同意横幅**：`NEXT_PUBLIC_COOKIE_BANNER_ENABLED=true`（面向欧盟/加州用户）
- [ ] **审核员白名单**：`ADMIN_EMAILS`（逗号分隔；**fail-closed**，留空则无人能审核/结算）
- [ ] **人工/非代码**：注册法律主体（SaaS+数据+教育，Route A，不代客理财/下单/托管）；行情/财报**数据使用授权**；争议管辖/仲裁地
- [ ] **人工/非代码**：注册法律主体（SaaS+数据+教育，Route A，不代客理财/下单/托管）；行情/财报**数据使用授权**；争议管辖/仲裁地

### 安全响应头（✅ 已随仓默认开启，无需动作）
`next.config.js` 的 `headers()` 已为全站注入 6 个安全响应头，由 `tests/nextConfig.test.mjs` 锁死防回归：
`X-Content-Type-Options` / `X-Frame-Options: SAMEORIGIN` / `Referrer-Policy` / `Permissions-Policy`（禁摄像头/麦克风/定位）
+ **`Strict-Transport-Security`（HSTS，1 年 + includeSubDomains）** + **`Content-Security-Policy-Report-Only`**（零破坏基线）。

- **CSP 现为「只报告模式」且报告端点已落地（§0{ffff}）**：仅记录违规、绝不拦截，故不阻断任何功能。
  `/api/csp-report` 已接收 `report-uri` 接线（兼容传统 csp-report 与 reports+json 双格式、按 IP 限流
  30/min、单请求封顶 20 条）→ Cloudflare Logs `evt=csp_violation`（可选 `CSP_REPORT_SINK_URL` 转发）。
  观察期确认无误报后，去掉 `-Report-Only` 升级为强执行（届时按报告收紧 `script-src`/`style-src` 的
  `'unsafe-inline'`，并同步 `tests/nextConfig.test.mjs` 断言）。
- **HSTS/CSP 亦可改在 Cloudflare 边缘设置**（Transform/Security Rules）；二者取并集不冲突。
- 若要更激进（`Cross-Origin-Opener/Embedder-Policy` 换取 SharedArrayBuffer/WebGPU 隔离），需在边缘逐站验证第三方加载不破坏后再开，**默认不在 app 层设**。


---

## P2 — 可选增强（不配则优雅降级，功能仍在但用演示数据/不发送）

| 能力 | 变量 | 不配的后果 |
|---|---|---|
| 真实行情/信号/回测/模拟盘 | `ALPHA_VANTAGE_API_KEY` | `/signals` `/backtest` `/watchlist` `/paper` 用演示数据 |
| 宏观指标 | `FREDSERIESKEY` | `/macro` 利率/通胀/就业用演示值 |
| 云端 AI 兜底（无 WebGPU 时） | `OPENAI_API_KEY`（+`OPENAI_BASE_URL`/`OPENAI_MODEL`） | 无 WebGPU 浏览器无 AI 兜底 |
| 第三方登录 | `NEXT_PUBLIC_OAUTH_PROVIDERS` | 仅邮箱登录；见 `docs/plans/OAUTH_GOOGLE.md` |
| 邮件（7 日 onboarding/欢迎/留存） | `EMAIL_SEND_URL` / `EMAIL_SEND_TOKEN` | `/api/send-digest` 只返回预览、不发送 |
| 反馈/错误转发 | `NPS_SINK_URL` / `PRIVACY_REQUEST_SINK_URL` / `ERROR_SINK_URL` | 仅记 Cloudflare Logs，需人工审阅 |

> 各限流阈值（`*_RATE_LIMIT_PER_MIN`、`ADMIN_*`、`DSR_*`、`MCP_*`）均有**安全默认值**，可不配；按需调。

---

## P2.5 — 价格告警 + Web Push 管线（可选；但「CF 上 cron 不触发」的根因就藏在这里）

> 详细步骤见 `docs/price-alerts-deploy.md`。要点（缺则告警静默降级，**不影响卖书**）：
- [ ] 配齐 6 个告警密钥（见 §4）：`VAPID_PRIVATE_KEY` / `VAPID_SUBJECT`（生成 `node scripts/generate-vapid-keys.mjs`，私钥 JWK 或 PEM 皆可）/
      `NEXT_PUBLIC_VAPID_PUBLIC_KEY` / `NEXT_PUBLIC_USE_WEB_PUSH=true` / `ALPHA_VANTAGE_API_KEY`（免费 5 次/分）/
      `ALERTS_CRON_SECRET`（如 `openssl rand -hex 32`）。
- [ ] **本地一致性预检**：`npm run preflight:alerts`（只读本地 `.env.local`，无网络、不泄密）——抓「看似配齐但功能实际不通」的静默失败，如 `NEXT_PUBLIC_USE_WEB_PUSH=true` 却缺 VAPID 私钥/公钥、`VAPID_SUBJECT` 非 `mailto:`、公私钥不成对。🔴 阻断项必补；⚠️ warn 项（cron 密钥 / Alpha Vantage / cooldown 未设）按需处理。
- [ ] 跑 Supabase 迁移 `supabase/price_alerts.sql`（建 `push_subscriptions` + `price_alerts`）。
- [ ] **配 Cron 触发器（⚠️ CF Pages 没有「定时发外部 GET」，三选一，详见 `docs/price-alerts-deploy.md` §4）**：
  - **选项 A（推荐，零新基建）**：启用已随仓提供的 `.github/workflows/cron-alerts.yml`（取消其中 `schedule:` 注释 + 改 `TARGET_URL` + 配 `ALERTS_CRON_SECRET`）；
  - **选项 B（CF 原生）**：QStash（dash.qstash.io）订阅 URL `GET https://<域名>/api/cron/alerts?token=<ALERTS_CRON_SECRET>`，Schedule `0 */5 * * * *`；
  - **选项 C（自包含）**：部署已随仓提供的 `workers/cron-alerts/`（`npx wrangler deploy` + `wrangler secret put CRON_SECRET`）。
  - ⚠️ **token 必须用 `?token=` query，不能用 header `x-cron-secret`**——CF/托管 cron 设不了自定义 header，
    用 header 会每次 401、静默不推（这是「CF 上 cron 永不触发」的根因，已由 `lib/cronGuard.js` 修好、文档已同步）。
- [ ] **设节流防轰炸**：`ALERTS_COOLDOWN_MS` 建议 `1800000`（30 分钟）——否则同一条仍触发的告警每个 cron 周期重复推送。缺省 `0`=不节流；`/health` 的 `checks.cooldown` 与 `verify:alerts` 探针会显示是否开启。
- [ ] 验证：`npm run verify:alerts -- --url https://<域名> --token $ALERTS_CRON_SECRET`（线上探针；端点带同款 cron 守卫，配了 secret 须带 `--token`）应报 ✅/🟢；或 `GET https://<域名>/api/cron/alerts/health?token=<secret>` 应 `ok:true`；放量前用真实订阅验通通知到达。

---

## 上线流程（按序）+ 重大坑
1. 本地 `npm run check:deploy` → 应 **🟢 0 阻断**
2. **确认 17 个密钥都在 GitHub Secrets**（坑：CI 绿 ≠ 密钥已写入；详见 §4 清单，含 6 个告警密钥）
3. `git push origin main` → 触发 `deploy.yml`（build → **Pages 部署** → 写运行时密钥 → 同步 R2 → 冒烟）
4. **看 CI 日志**：确认「Set Cloudflare runtime secrets」步成功 + `smoke` 步各路由 200；再跑 DEPLOY.md §6 冒烟
   - **冒烟单一事实源**：`scripts/smoke.mjs`（清单 `SMOKE_ROUTES`，19 条公开路由 + 1 条匿名护栏）是冒烟路由清单的唯一来源，
     由 `tests/smoke.test.mjs` 锁死防「新增关键路由忘进冒烟」漂移。CI 的 `smoke` job 仍用 bash 硬编码子集（历史），
     可后续替换为 `npm run smoke -- --url $BASE`（退出码 0/1/2 = 全过/有路由失败/base 探不到，与 verify:alerts 同款）；
     本地随时 `npm run smoke -- --url https://<部署URL>` 自探，`--dry` 不联网打印将探清单。
5. 真验证：用测试卡下单 + 真取一本电子书（确认支付/取书链路通）

> ⚠️ **最大坑**：CI 的写密钥/同步 R2/冒烟都是 `continue-on-error`，**CI 显示绿不代表 Stripe/Supabase/R2 已生效**。务必看日志 + 真跑一次购买。

## 测试 → 生产 切换（验证通过后）
- [ ] `STRIPE_SECRET_KEY`：`sk_test_` → `sk_live_`；`STRIPE_WEBHOOK_SECRET` 换 live `whsec_`；`NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`：`pk_test_` → `pk_live_`
- [ ] 重 push 重冒烟（真实小额卡）

## 我（AI）可帮你做的（你填完真值后说一声）
1. 重跑 `check:deploy` 确认 0 阻断；2. 本地 build + 全量测试；3. 用你的 `whsec_` 验证 webhook 验签（不泄露密钥）；4. 复核 `.env.local` 填法。
