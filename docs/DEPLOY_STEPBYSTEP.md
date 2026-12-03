# Weacond 上线操作手册（逐步：去哪 / 找什么 / 做什么 / 放哪）

> 把下面 3 个**免费**服务（Cloudflare R2 / Supabase / Stripe）的 key + 1 个**法律**动作完成，
> 全部填进**一个文件**：`/Users/kendrick/Desktop/weacondwebsite/.env.local`（键名已在，只需把 `=` 后的「粘贴xxx」换成真值）。
> 全程不触网、不花钱、~30 分钟。做完跑 `npm run check:deploy` 应见 ✅ 绿灯。
>
> ⚠️ **别动**：`.env.example`（模板，进 git）；`.env.local` 里 `=` 号 / 引号 / 注释。
> ⚠️ **真值不能含**子串 `your` / `xxxx` / `placeholder` / `粘贴` / `你的` / `[` `]` / `<` `>`——否则 `check:deploy` 仍判占位、不放行。

---

## 总览（按顺序做）

| 步骤 | 服务 | 拿到什么 | 填到 `.env.local` 的键 | 是否阻断卖书 |
|---|---|---|---|---|
| ① | Cloudflare R2 | 账号 ID + API Token | `R2_ACCOUNT_ID` `R2_API_TOKEN` | ✅ 阻断 |
| ② | Supabase | 项目 URL + 2 个 key | `NEXT_PUBLIC_SUPABASE_URL` `NEXT_PUBLIC_SUPABASE_ANON_KEY` `SUPABASE_SERVICE_ROLE_KEY` | ✅ 阻断 |
| ③ | Stripe | Secret key + Webhook secret | `STRIPE_SECRET_KEY` `STRIPE_WEBHOOK_SECRET` | ✅ 阻断 |
| ④ | 法律主体 | 适用法律 / 管辖 / 联系邮箱 | `NEXT_PUBLIC_GOVERNING_LAW` `NEXT_PUBLIC_JURISDICTION` `NEXT_PUBLIC_CONTACT_EMAIL` | ⚠️ 建议（非阻断） |

`.env.local` 里 `R2_PUBLIC_BUCKET` / `R2_PRIVATE_BUCKET` / `R2_PUBLIC_URL` 已给默认值，**桶名照此建即可，不用改**。

---

## ① Cloudflare R2（存 25 本书 + 签名下载，免费）

**去哪**：浏览器开 `https://dash.cloudflare.com` → 登录/注册 → 右上角选你的 **Account**。

**做什么**：
1. 左侧 **R2 Object Storage** → **Buckets** → **Create bucket**，建**两个**桶（名字必须与 `.env.local` 默认一致）：
   - `weacond-public`（预览 / 封面 / `index.json`，公开）
   - `weacond-private`（完整正文 / PDF / EPUB，私有）
2. 进 `weacond-public` → **Settings** → 打开 **Public access**（或后续绑自定义域名）。`weacond-private` 保持 **Public access 关闭**。
3. 拿 **账号 ID**：右上角头像 → **Account settings**，复制 **Account ID**（32 位十六进制）。
4. 拿 **Token**：左侧 **R2** → **Manage R2 API Tokens** → **Create API token** → 权限选 **Object Read & Write**（或 R2 Full Access）→ 复制生成的 token。

**放哪**（`.env.local` 第 9–10 行，把整行 `=` 后内容替换）：
```
R2_ACCOUNT_ID=<刚复制的32位账号ID>
R2_API_TOKEN=<刚复制的token>
```
> `R2_ACCOUNT_ID` / `R2_API_TOKEN` 是 `check:deploy` 的**阻断项**。

---

## ② Supabase（登录 + 记录「谁买了什么」，免费 Pro 试用）

**去哪**：`https://supabase.com` → **New project**（选离你最近的区域、起项目名、设数据库密码，等 1–2 分钟建好）。

**做什么**：
1. 进项目 → 左侧 **SQL Editor** → **New query**，**按顺序**把下面 4 个文件内容粘贴进去并 **Run**（都在项目 `supabase/` 目录）：
   - `supabase/schema.sql`（**先跑**：purchases + RLS）
   - `supabase/marketplace.sql`（**必跑**：§8 策略市场/分润 4 张表 `strategy_submissions` / `strategy_revenue_ledger` / `strategy_sales` / `nps_responses`）
   - `supabase/privacy.sql`（**必跑**：GDPR/CCPA 数据主体请求台账 `dsr_requests` + RLS，供 `/api/privacy-request` 落库 + `/admin/privacy` 后台处理）
   - `supabase/price_alerts.sql`（价格告警，可选）
   - `supabase/news_alerts.sql`（突发新闻告警，可选）
2. 左侧 **Project Settings**（齿轮）→ **API** 页，复制 3 个值：
   - **Project URL** → `NEXT_PUBLIC_SUPABASE_URL`
   - **Project API keys** → `anon, public` → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - **Project API keys** → `service_role, secret` → `SUPABASE_SERVICE_ROLE_KEY`

**放哪**（`.env.local` 第 17–19 行）：
```
NEXT_PUBLIC_SUPABASE_URL=https://<你的项目>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon public 密钥>
SUPABASE_SERVICE_ROLE_KEY=<service_role secret 密钥>
```
> `NEXT_PUBLIC_SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` 是**阻断项**；`NEXT_PUBLIC_SUPABASE_ANON_KEY` 虽不被 `check:deploy` 阻断，但**登录/购买必须填**（前端用它）。

---

## ③ Stripe（收款 + 发购买记录，免费额度够）

**去哪**：`https://dashboard.stripe.com` → 登录/注册。

**做什么**：
1. **Developers** → **API keys** → 复制 **Secret key**（`sk_test_…` 测试；上线换 `sk_live_…`）→ `STRIPE_SECRET_KEY`。
2. **Developers** → **Webhooks** → **Add endpoint**：
   - **Endpoint URL**：填你**部署后的真实域名** `https://<你的域名>/api/checkout/webhook`（本地测试可先用 `https://your-localhost:3000/api/checkout/webhook` 配合 Stripe CLI 转发）。
   - **Send these events**：勾选 `checkout.session.completed`、`invoice.payment_failed`。
   - **Add endpoint** → 页脚生成 **Signing secret**（`whsec_…`）→ `STRIPE_WEBHOOK_SECRET`。

**放哪**（`.env.local` 第 23–24 行）：
```
STRIPE_SECRET_KEY=sk_test_...（或 sk_live_...）
STRIPE_WEBHOOK_SECRET=whsec_...
```
> 两个都是**阻断项**。⚠️ Webhook URL 必须用**真实域名**——故 Stripe 这步需先部署一次拿到域名（或本地用 Stripe CLI 转发）。

---

## ④ 法律主体（非阻断，但强烈建议；唯一需「人」拍板）

在 `.env.local` 加 3 行（或留空 → `/terms` 显示中性占位）：
```
NEXT_PUBLIC_GOVERNING_LAW=Singapore            # 或 "State of Delaware, USA"
NEXT_PUBLIC_JURISDICTION=Singapore International Arbitration Centre (SIAC)
NEXT_PUBLIC_CONTACT_EMAIL=privacy@weacond.com  # 用域名邮箱，别用 gmail/hotmail
```
**真正的合规动作**：请律师审 `pages/privacy.js` + `pages/terms.js` 全文，尤其「教育与参考，不构成投资建议」声明 + 数据隐私条款。这是唯一我无法代劳、且必须你来定的一步。

---

## 验证（填完 6 个阻断键后跑）

```bash
cd /Users/kendrick/Desktop/weacondwebsite
npm run check:deploy      # 期望：3 个 🔴 转 ✅ →「✅ 可购买就绪」；退出码 0
npm run build             # 期望：EXIT 0 / Compiled successfully
```
- `check:deploy` 仍显示某 🔴 → 该键值仍含占位子串（见顶部 ⚠️），重抄真值。
- 上线前把 `.env.local` 的 `NEXT_PUBLIC_SITE_URL` 从 `http://localhost:3000` 改成真实域名。

---

## 我（Cline）能在你填完后做什么
你回一句「填好了」，我立即：`check:deploy` 全绿 → `build` EXIT 0 → 若 Stripe webhook 已注册则跑一次 webhook 冒烟测试 → 给**上线绿灯**。