# 新手配置指南（照点就能拿到每个密钥）

> 目标：把 `.env.local` 里的**占位符**换成真实值，让登录 / 支付 / 电子书下载真正生效。
> 全程**免费**（Stripe 仅在你成交时收 ~2.9% + 0.30）。
> 本文件是「照着点」的傻瓜版；工程师细节见 [`GUIDE.md`](GUIDE.md)、[`OAUTH_GOOGLE.md`](OAUTH_GOOGLE.md)、[`DEPLOY.md`](DEPLOY.md)。
> 最后更新：2026-11-19。

## 你要填的占位符（`.env.local` 现状）

| 占位符 | 现状 | 填哪个服务 | 解锁什么 |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | ❌ 占位符 | ① Supabase | 真实登录/注册 |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | ❌ 占位符 | ① Supabase | 同上 |
| `SUPABASE_SERVICE_ROLE_KEY` | ❌ 占位符 | ① Supabase | 购买/订阅校验 |
| `STRIPE_SECRET_KEY` | ❌ 占位符 | ③ Stripe | 支付/订阅创建 |
| `STRIPE_WEBHOOK_SECRET` | ❌ 占位符 | ③ Stripe | 支付回调验签 |
| `R2_ACCOUNT_ID` | ❌ 占位符 | ④ R2 | 付费书安全下载 |
| `R2_API_TOKEN` | ❌ 占位符 | ④ R2 | 同上 |
| `NEXT_PUBLIC_SITE_URL` | ⚠️ `http://localhost:3000` | ⑤ | 生产/Google 回跳 |
| `NEXT_PUBLIC_OAUTH_PROVIDERS` | 未设 | ② Google | 「用 Google 登录」按钮 |

> 已填好的（别动）：`R2_PUBLIC_BUCKET=weacond-public`、`R2_PRIVATE_BUCKET=weacond-private`、`R2_PUBLIC_URL=https://...`、`NEXT_PUBLIC_USE_WEB_PUSH=false`。

---

## ① Supabase（拿 3 个值 · 登录底座 · 免费）

**网址**：https://supabase.com/dashboard （用 GitHub 账号一键登录，免费）

1. 点 **New Project** → 名字随便写（如 `weacond`）→ **Database Password** 自己设一个记下来 →
   **Region** 选离用户近的（如 `Singapore` 或 `US East`）→ **Create project**，等 1~2 分钟建好。
2. 左侧菜单最底部点 **Project Settings**（齿轮图标）→ 顶部 **API** 标签，一次拿 3 个值：
   - **Project URL**（形如 `https://abc123.supabase.co`）
     → 填 `NEXT_PUBLIC_SUPABASE_URL`
   - **anon public** 那把 key（形如 `eyJ...` 一长串）
     → 填 `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - **service_role** 那把 key（先点 **Reveal** 才显示，形如 `eyJ...`）
     → 填 `SUPABASE_SERVICE_ROLE_KEY`
3. 建表（**SQL 已现成，直接执行，无需 AI 生成**）：左侧 **SQL Editor** → 依次粘贴运行两个文件：
   - `supabase/schema.sql`：`purchases` + `subscriptions` 表 + RLS + `check_purchase()`/`check_subscription()` 函数 + 触发器（与代码字段、唯一索引、冲突键完全对齐）。
   - `supabase/marketplace.sql`（需要创作者市场 / NPS 时）：`strategy_submissions` / `strategy_revenue_ledger` / `strategy_sales` / `nps_responses` + 读取函数。
   两文件均用 `create ... if not exists` / `add column if not exists`，**可重复执行、幂等**。

> ⚠️ `service_role` 是最高权限，**别贴到任何公开处 / 别 commit 进 git**。
> 本地 `.env.local` 默认已被 `.gitignore` 忽略，可放心填；CI/线上则在 **GitHub Secrets** / 平台环境变量里填同名变量。

---

## ② Google 登录（在①之上 · 免费）

**网址**：https://console.cloud.google.com/

1. 顶部项目名点 **New Project** → 命名（如 `weacond`）→ **Create**。
2. 左侧 **APIs & Services** → **Credentials** → **Create Credentials** → 选 **OAuth client ID** → **Web application**。
3. 在 **Authorized redirect URIs** 加**一行**（必须与 `NEXT_PUBLIC_SITE_URL` 一致）：
   ```
   https://weacond.com/auth/callback
   ```
   点 **Create**。
4. 复制 **Client ID**（形如 `xxxx.apps.googleusercontent.com`）与 **Client Secret**（形如 `GOCSPX-...`）。
5. 回到 **Supabase**（①）→ 左侧 **Authentication** → **Providers** → 找 **Google** →
   粘 Client ID / Client Secret → 在 **Redirect URLs** 加 `https://weacond.com/auth/callback` → **Save** → **启用**。
6. 在 `.env.local` 加一行：
   ```
   NEXT_PUBLIC_OAUTH_PROVIDERS=google
   ```
   （多 provider 用逗号：`google,github,apple`；只接受受支持集，其余自动过滤。）

> 详细原理与排错见 [`OAUTH_GOOGLE.md`](OAUTH_GOOGLE.md)。

---

## ③ Stripe（支付/订阅 · 免费注册，成交才收费）

**网址**：https://dashboard.stripe.com/ （注册，选「我要卖产品」）

1. 左侧 **Developers** → **API keys**：
   - 复制 **Secret key**（形如 `sk_test_...`）→ 填 `STRIPE_SECRET_KEY`
2. 左侧 **Developers** → **Webhooks** → **Add endpoint**：
   - URL 填 `https://weacond.com/api/checkout/webhook`
   - **Send events** 勾选：`checkout.session.completed`、`invoice.payment_failed`
   - 创建后，点该 endpoint → 复制 **Signing secret**（形如 `whsec_...`）→ 填 `STRIPE_WEBHOOK_SECRET`

> 动态定价：价格写在 `lib/stripe.js`，**无需在 Stripe 后台逐个建产品**。
> 本地测试卡号 `4242 4242 4242 4242`（任意未来日期 + 任意 CVC）。

---

## ④ Cloudflare R2（付费电子书安全下载 · 免费存储）

**网址**：https://dash.cloudflare.com/ （免费注册）

1. 左侧 **Storage & CDN** → **R2** → **Create bucket**，建两个桶（Region 如 `APAC`）：
   - `weacond-public`（公开：封面 / 预览 / 目录）
   - `weacond-private`（私有：完整书内容）
2. **Account ID**：左侧 **Account**（账户）→ 最底部 **Account ID**（形如 20 位数字）
   → 填 `R2_ACCOUNT_ID`
3. **API Token**：左侧 **R2** → 顶部 **API Tokens**（或 **Manage R2 API tokens**）→ **Create API token**：
   - 权限选 **Object Read & Write**，绑定两个桶 → Create → 复制 token（形如 `xxxx_`）
   → 填 `R2_API_TOKEN`
4. 上传文件用现有脚本 `r2-up.sh`（公开文件 + 私有内容），详见 `GUIDE.md` 第 1 步。

> `R2_PUBLIC_BUCKET` / `R2_PRIVATE_BUCKET` / `R2_PUBLIC_URL` 已填好，无需改。

---

## ⑤ 改站点地址（生产 / Google 回跳必须 https）

`.env.local` 把这一行：
```
NEXT_PUBLIC_SITE_URL=http://localhost:3000
```
改成：
```
NEXT_PUBLIC_SITE_URL=https://weacond.com
```
> 此值决定 OAuth 回跳 URI（`lib/oauth.js` 的 `oauthRedirectUri`）；必须与②、③在后台填的地址**完全一致**，否则回跳被拒。

---

## 填完对照表（`.env.local`）

| 占位符 | 改成 | 来源 |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `https://xxx.supabase.co` | ① 第 2 步 |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `eyJ...` | ① 第 2 步 |
| `SUPABASE_SERVICE_ROLE_KEY` | `eyJ...` | ① 第 2 步 |
| `STRIPE_SECRET_KEY` | `sk_test_...` | ③ 第 1 步 |
| `STRIPE_WEBHOOK_SECRET` | `whsec_...` | ③ 第 2 步 |
| `R2_ACCOUNT_ID` | 20 位数字 | ④ 第 2 步 |
| `R2_API_TOKEN` | `xxxx_` | ④ 第 3 步 |
| `NEXT_PUBLIC_SITE_URL` | `https://weacond.com` | ⑤ |
| 新增 `NEXT_PUBLIC_OAUTH_PROVIDERS` | `google` | ② 第 6 步 |

---

## 填完后验证

```bash
npm run build          # 应 exit=0
npm test               # 应全绿
```

**冒烟**：
- 登录页：配好①②后出现「使用 Google 登录」按钮，点它能进 `/dashboard`。
- 支付：配好③后用测试卡 `4242 4242 4242 4242` 走一笔 `/api/checkout`。
- 下载：配好④后付费书下载走私有桶签名 URL（不再是公开 URL）。

## 排错速查

| 现象 | 原因 |
|---|---|
| 登录页无第三方按钮 | `NEXT_PUBLIC_OAUTH_PROVIDERS` 未设，或只填了不受支持的 provider |
| 点 Google 按钮回跳报错/卡住 | `NEXT_PUBLIC_SITE_URL` 与 Supabase/Google 后台的 Redirect URI 不一致 |
| 回跳 404 | `NEXT_PUBLIC_SITE_URL` 写错，或 `pages/auth/callback.js` 未部署 |
| 支付 503 "Stripe not configured" | `STRIPE_SECRET_KEY` 仍是占位符 |
| 购买校验失效 | `SUPABASE_SERVICE_ROLE_KEY` 仍是占位符，或 `purchases`/`subscriptions` 表未建 |

## 相关文档

- [`OAUTH_GOOGLE.md`](OAUTH_GOOGLE.md) — 第三方登录原理/排错
- [`GUIDE.md`](GUIDE.md) — R2/Supabase/Stripe 工程师级操作
- [`DEPLOY.md`](DEPLOY.md) — 上线清单（`npm run check:deploy` 引用）
- `lib/oauth.js` — OAuth 单一事实来源；`lib/stripe.js` — 动态定价