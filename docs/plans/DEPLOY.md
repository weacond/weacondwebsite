# Weacond 上线清单（Deploy Checklist）

> 目标：把本地已完成的平台（电子书 25 本 + 本地 AI + 信号/回测 + 合规）部署到 Cloudflare，
> 并接通 Supabase / Stripe / R2 / Alpha Vantage / FRED。逐项打勾即可上线。

## 0. 本地已验证（无需你操作）
- [x] `npm run build` 通过（13 页面，全部渲染 200）
- [x] `scripts/checkLeak.mjs` 内容泄漏守卫通过（public/ 无全文/二进制）
- [x] 无硬编码密钥；所有密钥走服务端 `process.env`
- [x] Webhook 验签用 Web Crypto（Edge 兼容）
- [x] 电子书目录已对齐 25 本双语（`index.json` = `BOOK_CATALOG`）
- [x] 本地 AI（`@mlc-ai/web-llm`）已接入，无 WebGPU 自动降级
- [x] 数据页接真实数据：`/signals` 信号 + `/backtest` 曲线 + `/macro` FRED 指标 + `/watchlist` 行情（无 key 优雅降级 + 诚实标注）
- [x] 模拟盘 `/paper`：入场/出场、实时盯市、绩效分析（胜率/利润因子）+ 累计盈亏曲线

## 1. 在 GitHub 仓库 Settings → Secrets 设置以下变量
| 变量 | 来源 | 说明 |
|---|---|---|
| `R2_PUBLIC_URL` | Cloudflare R2 | 公开桶 URL |
| `R2_ACCOUNT_ID` | Cloudflare | 账号 ID |
| `R2_API_TOKEN` | Cloudflare R2 | R2 scope, read+write |
| `R2_PRIVATE_BUCKET` | — | 默认 `weacond-private` |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase | 项目 URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase | 前端匿名 key |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase | 服务端 key（**仅服务端**，勿进前端） |
| `STRIPE_SECRET_KEY` | Stripe | `sk_live_...`（生产用 live） |
| `STRIPE_WEBHOOK_SECRET` | Stripe | `whsec_...` |
| `ALPHA_VANTAGE_API_KEY` | Alpha Vantage | 免费 key（`/signals` 信号、`/backtest` 曲线、`/watchlist` 行情、`/paper` 盯市；`/signals` 技术面真实重算 §0{hhhh} 三态诚实标注——不配则降级演示数据，绝不冒充实时） |
| `FREDSERIESKEY` | FRED (St. Louis Fed) | 免费 key（`/macro` 宏观指标；不配则降级演示数据） |
| `NEXT_PUBLIC_SITE_URL` | — | 例如 `https://weacond.com` |
| `NEXT_PUBLIC_GOVERNING_LAW` | 法律主体 | 适用法律，如 `Singapore`；不配则 `/terms` 显示中性占位 |
| `NEXT_PUBLIC_JURISDICTION` | 法律主体 | 争议管辖/仲裁地，如 `SIAC` |
| `NEXT_PUBLIC_CONTACT_EMAIL` | — | 联系/用户权利入口，**建议域名邮箱**（如 `privacy@weacond.com`，非 gmail 等免费邮箱） |
| `NEXT_PUBLIC_COOKIE_BANNER_ENABLED` | — | `true` 则全站展示 GDPR/CCPA 同意横幅（面向欧盟/加州强烈建议启用） |
| `PRIVACY_REQUEST_SINK_URL` | 可选 | DSR 请求转发端点（队列/邮件/DB）；不配则仅记 Cloudflare Logs |
| `CHECKOUT_RATE_LIMIT_PER_MIN` / `SUBSCRIBE_RATE_LIMIT_PER_MIN` | — | 支付创建端点按 IP 限流（默认 10/min，防刷单/欺诈） |
| `DSR_RATE_LIMIT_PER_MIN` | — | `/api/privacy-request` 按 IP 限流（默认 5/min） |
| `MCP_RATE_LIMIT_PER_MIN` | — | `/api/mcp` 限流（默认 120/min） |
| `ERROR_SINK_URL` | 可选 | 客户端错误转发到外部监控（Sentry/Logfire 等）；不配则仅 Cloudflare Logs |
| `CSP_REPORT_SINK_URL` | 可选 | CSP 违规报告转发到外部分析/监控（§0{ffff}）；不配则仅 Cloudflare Logs（`evt=csp_violation`） |
| `EMAIL_SEND_URL` / `EMAIL_SEND_TOKEN` | 可选 | 通用邮件 relay（provider 无关：Resend/Brevo/SES 皆可）；驱动 **7 日 onboarding 序列 + 欢迎 + 留存/NPS 邮件**。不配则 `/api/send-digest` 返回渲染好的预览（`sent:false`），前端照常运行 |
| `NPS_SINK_URL` | 可选 | NPS 反馈转发端点（队列/DB/邮件回访）；不配则 `/api/nps` 仅记 Cloudflare Logs |
| `NPS_RATE_LIMIT_PER_MIN` | — | `/api/nps` 按 IP 限流（默认 10/min，挡刷分） |
| `MARKETPLACE_RATE_LIMIT_PER_MIN` | — | `/api/marketplace` 按 IP 限流（默认 5/min，投稿比 NPS 重，挡刷提交/DoS）；落库需 `SUPABASE_SERVICE_ROLE_KEY` + 已执行 `supabase/marketplace.sql`，未配则仍 202 受理但不落库（`dev:true`） |
| `ADMIN_EMAILS` | — | 审核后台 `/api/admin/review` 的**审核员白名单**（逗号/空白分隔，大小写不敏感，配在 `.env.local`/Secrets）。**fail-closed**：留空/缺失 → 无人是审核员（绝不默认开放）。`/admin/review` 页据此做状态流转（通过/驳回/下架） |
| `ADMIN_REVIEW_RATE_LIMIT_PER_MIN` | — | `/api/admin/review` 按 IP 限流（默认 20/min；审核动作低频但权重高，防 service role/token 泄露后刷写） |
| `ADMIN_SETTLE_RATE_LIMIT_PER_MIN` | — | `/api/admin/settle` 按 IP 限流（默认 20/min；结算动作权重极高，防误写/刷写）。鉴权复用 `ADMIN_EMAILS`（同一批审核员，fail-closed） |

> 注：`weacond_email_consent`（localStorage 标志）控制「任务完成→发 onboarding 邮件」是否触发——须用户在前端同意后才发（尊重同意）；未设则静默不发。这是客户端标志，非 env。

> 完整模板见 `.env.example`。生产密钥请勿提交到 git（`.gitignore` 已忽略 `.env.local`）。

## 2. Cloudflare R2（双桶）
- [ ] 创建公开桶 `weacond-public`（预览/封面/index.json，开 Public access 或绑域名）
- [ ] 创建私有桶 `weacond-private`（完整正文/PDF，关 Public access）
- [ ] **内容无需手动上传**：`git push` 到 main 后，CI（`sync-public-r2` / `sync-private-r2`）用 REST API（`curl PUT`）自动把 `public/ebooks/preview/*`+`index.json` → 公开桶、`private/ebooks/content/*`+`files/*` → 私有桶（带「防全文泄漏」保险丝）
- [ ] 建桶推荐 `npm run enable:r2`（幂等 + 开公共访问）；`wrangler.toml` 的 `[[r2_buckets]]` 绑定保持注释即可（电子书走 REST，不影响卖书）

## 3. Supabase
- [ ] 新建项目，在 SQL Editor 执行 `supabase/schema.sql`
- [ ] （§8 创作者生态 / §7-§10 留存）再执行 `supabase/marketplace.sql`：建 `strategy_submissions`（投稿审核）/`strategy_revenue_ledger`（分润结算台账）/`strategy_sales`（策略销售事件 = feed 收入源）/`nps_responses`（NPS 落库）+ 4 个 `SECURITY DEFINER` 读取函数；分润与 `lib/marketplace.js` 守恒
- [ ] （隐私合规 GDPR/CCPA）再执行 `supabase/privacy.sql`：建 `dsr_requests`（数据主体请求台账：访问/更正/删除/导出/撤回）+ RLS（不建 anon select，防 PII 枚举）；供 `/api/privacy-request` 落库 + `/admin/privacy` 后台处理；未配 `SUPABASE_SERVICE_ROLE_KEY` 时 DSR 仅写 Cloudflare Logs、后台 GET 回空（`dev:true`）
- [ ] （§8 审核后台）配 `ADMIN_EMAILS`（审核员邮箱白名单，fail-closed）后即可用 `/admin/review` 页流转投稿状态（通过/驳回/下架）；写走 `service_role` + `strategy_submissions` 的 `status`/`review_note`/`reviewer_email`/`reviewed_at`；未配 `SUPABASE_SERVICE_ROLE_KEY` 时页可开但流转不落库（`dev:true`）
- [ ] （§8 结算后台）同一批 `ADMIN_EMAILS` 即可用 `/admin/settle` 页按月结算分润（预览→确认）；写走 `service_role` + `strategy_revenue_ledger`（幂等 upsert，唯一索引 `uq_ledger_strategy_cycle`）；**dry-run 默认不写库，opt-in commit 才落库**；守恒由 `lib/marketplace.js` 的 `buildSettlementRows` 保证（平台+创作者+推广者 = 毛收入）；未配 `SUPABASE_SERVICE_ROLE_KEY` 时预览仍 200 返回计算结果（`dev:true`、`applied:false`）
- [ ] （§8 销售 feed）`/api/admin/settle` 的「本期毛收入」可由请求 `items` 显式提供（manual），或**不传 `items` 时自动从 `strategy_sales` 按周期聚合**（feed，`lib/marketplace.js` 的 `buildSalesFeed`：周期内求和毛收入 + 笔数=salesTier，退款冲销，净≤0 剔除）；响应带 `source: feed|manual`。生产还需接一个把销售事件写进 `strategy_sales` 的 webhook（Stripe 支付成功 → 落一行，`stripe_payment_id` 幂等）；未配 `SUPABASE_SERVICE_ROLE_KEY` 时 feed 不可用 → 回空 items（`dev:true`、`applied:false`），不崩不阻塞
- [ ] 确认 `purchases` 表有 `RLS`，且 service role key 可读写
- [ ] 把 anon key / service role key 填进 Secrets

## 4. Stripe
- [ ] 复制 `sk_live_...` 与 `whsec_...`
- [ ] 创建 Webhook：`https://<your-domain>/api/checkout/webhook`
- [ ] 事件：`checkout.session.completed`、`invoice.payment_failed`
- [ ] 动态定价无需在后台建产品（价格在 `lib/stripe.js`）

## 5. 部署
```bash
git push origin main            # 触发 .github/workflows/deploy.yml
# CI 自动：build → 同步公开 R2 → 同步私有 R2（需 R2 密钥）→ 发布 Cloudflare Pages
```

> ⚠️ **CI 绿 ≠ 功能正常**：写密钥 / 同步 R2 / 冒烟这些运行时步骤都是 `continue-on-error`，CI 显示绿**不代表** Stripe/Supabase/R2 已生效。务必看日志确认「Set Cloudflare runtime secrets」成功 + §6 冒烟各路由 200，并真用测试卡下单一次。

> ⚠️ **权威部署路径仍是 CI（`git push` → `deploy.yml` → Cloudflare Pages）。**
> 本地 `npm run deploy` 现已与 CI 同源对齐：**Pages 路径**（`@cloudflare/next-on-pages` 构建 +
> `wrangler pages deploy .vercel/output/static --project-name weacondwebsite --branch main`，
> 与 deploy.yml 的部署命令一致；守卫见 `tests/deploy/platformContract.test.mjs` 契约②）。
> 本地执行需 `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` 环境变量。历史 Worker 路径
> （`wrangler deploy .next-on-pages/cloudflare-workers`）已废弃——与 `wrangler.toml` 的
> `pages_build_output_dir` 互斥，会把站部署成 Worker（Pages / Durable Object 语义都不对）。
> 本地要预览只用 `npm run build`，部署交给 CI。

## 6. 上线后冒烟测试
- [ ] `/` `/ebooks` 渲染 25 本 + 套装
- [ ] `/ebooks/the-nature-of-money` 预览 + 购买 + 下载 PDF（中/英）
- [ ] `/ai` 选模型 → WebGPU 本地推理（无 WebGPU 走云端降级）
- [ ] `/signals` 卡片 → 回测 / AI 解读跳转
- [ ] 支付：测试卡 4242 4242 4242 4242 走通 webhook → purchases 写入
- [ ] `/api/marketdata?symbol=SPY` 返回真实行情（配 key）或演示数据（未配）
- [ ] `/signals` 显示真实信号；`/backtest` 显示真实曲线
- [ ] `/macro` 显示 FRED 真实指标（配 `FREDSERIESKEY`）或演示数据
- [ ] `/paper` 自动盯市 + 绩效分析 + 累计盈亏曲线

## 7. 合规 / 隐私 / 可观测性（生产前必做）

**非代码项（你来做）：**
- [ ] 注册法律主体（SaaS + 数据 + 教育，"Route A"，不碰代客理财/代下单/托管）
- [ ] 数据源授权（行情/财报数据使用授权）
- [ ] 设 `NEXT_PUBLIC_CONTACT_EMAIL` 为**域名邮箱**（如 `privacy@weacond.com`；`checkDeploy` 会告警 gmail 等非专业邮箱）
- [ ] 设 `NEXT_PUBLIC_GOVERNING_LAW` + `NEXT_PUBLIC_JURISDICTION`（否则 `/terms` 显示中性占位）
- [ ] 面向欧盟/加州用户：设 `NEXT_PUBLIC_COOKIE_BANNER_ENABLED=true`（不配则优雅降级为不展示横幅）
- [ ] （可选）设 `PRIVACY_REQUEST_SINK_URL` 接收 DSR 台账；默认仅记 Cloudflare Logs，需人工审阅处理
- [ ] （可选）设 `ERROR_SINK_URL` 接外部监控；默认客户端错误仅记 Cloudflare Logs

**代码已就绪（无需改，冒烟验证即可）：**
- [x] Cookie 同意横幅（`lib/cookieConsent.js` + `components/CookieConsent.js`）：隐私优先（默认 analytics 关；DNT 强制 opt-out）
- [x] DSR 自助表单（`/privacy` → `/api/privacy-request`）：访问/更正/删除/导出/撤回；结构化日志台账、按 IP 限流、响应绝不回传 PII
- [x] 法律主体可配（`lib/legalContent.js` 读 env，缺省回退中性占位）
- [x] 支付端点按 IP 限流（`lib/rateLimit.js`）；统一错误信封 + PII-free 结构化日志（`lib/errorEnvelope.js`）
- [x] `scripts/checkDeploy.mjs` 已把上述合规项以「非阻断」方式上报（见其「Compliance」段，不影响部署闸门）
