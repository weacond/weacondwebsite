# 上线总账 / 上手清单（Launch Runbook）

> 本文件是「你（人工/外部账号）要做什么」的**唯一完整清单**。代码侧已全部就绪（构建/测试/SQL/管线均验证过），
> 剩下的**只有你的账号与配置**。按优先级从上往下做：P0 不做不能线上购买；P1 强烈建议；P2 可选增强。
> 冲突时以 `PLAN.md` / `docs/plans/DEPLOY.md` 为准。最后更新：2026-11-20。

**当前自检结论**：`npm run check:deploy` → 🔴 **3 项阻断**（Stripe / Supabase / R2），其余非阻断。

---

## P0 — 阻断项（不做就不能线上购买）

### 1. Cloudflare R2（电子书存储 + 分发）
- [ ] <https://dash.cloudflare.com> → **R2 存储** → 建桶 `weacond-public` + `weacond-private`
- [ ] **Create API Token**（权限 *Object Read and Write*，scope 两桶）→ 复制 token
- [ ] 账户页复制 **Account ID**
- [ ] 上传私有内容：`npx wrangler r2 object put weacond-private/...`（`private/ebooks/files/*` + `content/*`）
- [ ] 填 `.env.local`：`R2_PUBLIC_URL` / `R2_ACCOUNT_ID` / `R2_API_TOKEN` / `R2_PRIVATE_BUCKET=weacond-private`

### 2. Supabase（用户 + 购买 + 订阅 + 策略表）
- [ ] <https://supabase.com> → **New Project**
- [ ] **SQL Editor** 依次 Run：`supabase/schema.sql` → `supabase/marketplace.sql`（均幂等，可重复跑）
- [ ] **Settings → API** 复制 `Project URL` / `anon public` / `service_role`
- [ ] 填 `.env.local`：`NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY`

### 3. Stripe（收款 + 订阅 + webhook）
- [ ] <https://dashboard.stripe.com> 复制 `Secret key`（先 `sk_test_`）+ `Publishable key`（`pk_test_`）
- [ ] **Developers → Webhooks → Add endpoint**：`https://weacond.com/api/checkout/webhook`，事件 `checkout.session.completed` + `invoice.payment_failed` → 复制 `Signing secret`（`whsec_`）
- [ ] 填 `.env.local`：`STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` / `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`
- [ ] 测试卡 `4242 4242 4242 4242` 走通一次 → 确认 `purchases` 表写入

### 4. GitHub Secrets（CI 部署用，与上面同源）
> 在仓库 **Settings → Secrets and variables → Actions** 配（`deploy.yml` 引用）：
- [ ] `R2_ACCOUNT_ID` / `R2_API_TOKEN` / `R2_PUBLIC_URL`
- [ ] `CF_ACCOUNT_ID` / `CLOUDFLARE_API_TOKEN`（`wrangler deploy` 用；token 需 *Cloudflare Workers* 写权限）
- [ ] `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY`
- [ ] `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` / `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`

---

## P1 — 强烈建议（合规 / 法律可信度；非阻断但面向真实用户务必做）

- [ ] **域名邮箱**：`NEXT_PUBLIC_CONTACT_EMAIL` 设为 `privacy@weacond.com` 之类（**非 gmail/hotmail**；`checkDeploy` 会告警免费邮箱）
- [ ] **法律主体**：设 `NEXT_PUBLIC_GOVERNING_LAW`（如 `Singapore`）+ `NEXT_PUBLIC_JURISDICTION`（如 `SIAC`），否则 `/terms` 显示中性占位
- [ ] **Cookie 同意横幅**：`NEXT_PUBLIC_COOKIE_BANNER_ENABLED=true`（面向欧盟/加州用户）
- [ ] **审核员白名单**：`ADMIN_EMAILS`（逗号分隔；**fail-closed**，留空则无人能审核/结算）
- [ ] **人工/非代码**：注册法律主体（SaaS+数据+教育，Route A，不代客理财/下单/托管）；行情/财报**数据使用授权**；争议管辖/仲裁地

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

## 上线流程（按序）
1. 本地 `npm run check:deploy` → 应 **🟢 0 阻断**
2. `git push origin main` → 触发 `deploy.yml`（build → 同步 R2 → 发 Cloudflare Worker）
3. 跑 `docs/plans/DEPLOY.md` §6 **冒烟测试**（中/英购买、本地 AI、信号、webhook 落库）

## 测试 → 生产 切换（验证通过后）
- [ ] `STRIPE_SECRET_KEY`：`sk_test_` → `sk_live_`；`STRIPE_WEBHOOK_SECRET` 换 live 的 `whsec_`
- [ ] `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`：`pk_test_` → `pk_live_`
- [ ] 部署环境切到 live，重跑冒烟（用真实小额卡）

## 我（AI）可帮你做的（你填完真值后说一声）
1. 重跑 `check:deploy` 确认 0 阻断；2. 本地 build + 全量测试；3. 用你的 `whsec_` 验证 webhook 验签（不泄露密钥）；4. 复核 `.env.local` 填法。
