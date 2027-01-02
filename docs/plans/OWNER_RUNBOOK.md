# Weacond 业主执行 Runbook

> 三线并行：U = 业主（控制台/门户操作）、B = bot（自主闭环）、C = 联合（密钥回传后）。
> 原则：U 线按依赖序推进，但任一条完成不等整批；B 线无门禁随时开工。
> 冲突时以 `PLAN.md` 与代码真源为准；本文件是操作粒度版，不承载裁决。

## U 线（业主，按依赖序）

### U1 · SSM 独资注册【无依赖】
1. ssm.com.my → EzBiz Online / SSM4U portal（MySSM App 关闭至 2027-06，一律网页端）。
2. 注册 SSM4U → 激活：MyKad + selfie。
3. 新企业注册 → 独资（Enterprise）。**拍板**：Trade Name（推荐品牌名 Weacond，RM60/年，配 Stripe 店面）vs Personal Name（RM30/年）。
4. MSIC 业务活动码：填表界面截图给 bot 共决（不凭空指认码号）。
5. 付款 FPX 或信用卡；审批 client charter ~1 个工作日；证书批准后 90 天内下载。

### U2 · Stripe MY 开户【依赖 U1】
1. stripe.com/my → 注册：SSM 注册证明 + IC（NRIC）+ 本地银行账户。
2. Dashboard → Developers → API keys：复制 secret key + publishable key。
3. Webhook endpoint：`https://weacond.com/api/checkout/webhook`，事件 `checkout.session.completed` + `invoice.payment_failed` → 复制 `whsec_`。
4. 回传（或自贴 GitHub Secrets）：`STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` / `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`。代码零改码。

### U3 · Google OAuth【无依赖】
1. console.cloud.google.com → OAuth consent screen（External，应用名 Weacond）。
2. Credentials → Create OAuth client ID → Web application。
3. Authorized redirect URIs 填 `https://weacond.com/auth/callback`（必须逐字一致）。
4. Supabase Dashboard → Authentication → Providers → Google：粘贴 Client ID/Secret 并**启用**；Redirect URLs 加同一 URI。
5. 回传 Client ID + Secret（或自贴 Supabase）；B 线负责 `NEXT_PUBLIC_OAUTH_PROVIDERS=google` 接线。

### U4 · Supabase 自定义 SMTP【无依赖】
1. Supabase Dashboard → Authentication → SMTP Settings → 启用自定义 SMTP（推荐 Resend / Mailgun 免费档）。
2. 发件人 `alerts@weacond.com`。
3. 不配则确认信永久 429 限速（2027-01-02 已两轮实测）。

### U5 · FRED key【无依赖】
fred.stlouisfed.org → 申请 API key → `FREDSERIESKEY`（宏观页现诚实回退演示值）。

### U6 · 域名邮箱【无依赖】
Cloudflare dashboard → weacond.com → Email → Email Routing → 启用 + 建 rules：`alerts@` / `privacy@` → 转发个人邮箱（免费）。

### U7 · ToS / 隐私政策律师过目【首笔收入前】
把 `/terms` `/privacy` 渲染页交律师（数据共享 / 争议解决 / 管辖地）。

### U8 · signals 免费化一句话决策【无依赖】
回复「批准」→ B 线执行定价页 + 全站文案重构（signals 转免费教育漏斗，付费只留工具/数据/电子书）。
依据：SC CMSA 2007 收费买卖点建议 = 持牌业务（罚则最高 10 年 / RM1000 万），免责声明不豁免；波二十四可行性计算独立支持该方案。

### U9 · GitHub Secrets 核对【或给 bot gh auth】
deploy.yml 17 项白名单；重点核 `R2_ACCOUNT_ID` / `R2_API_TOKEN` / `R2_PUBLIC_URL`（生产签名 URL 依赖）+ VAPID 三件套。

## B 线（bot 自主）

| 项 | 状态 |
|---|---|
| B1 模型许可合规修复（Llama→Qwen2.5-7B + 白名单过滤 + 守卫） | ✅ commit d6b8b84 |
| B2 e-Invoice 豁免线官方核实（v4.8：RM3M，2026-09-01 生效） | ✅ |
| B3 `NEXT_PUBLIC_OAUTH_PROVIDERS=google` 接线 | 依赖 U3 |
| B4 signals 免费化文案 diff | 依赖 U8 |
| B5 生产签名 URL + webhook 入库真验 | 依赖 U2/U9 |
| B6 批 5：backtest 单体拆分 / 点状修复 | 依赖业主 QA |

## C 线（联合）

| 项 | 依赖 |
|---|---|
| C1 注册后真 UI 全链路（购买→解锁→下载 + 会话门不弹真用户） | U4 窗口 |
| C2 Google 按钮真测 | B3 |