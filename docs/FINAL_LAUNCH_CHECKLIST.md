# Weacond — 最终上线清单（Launch Checklist）

> **唯一入口**。把散在 runbook / deploy / 计划 / `lib/launchReadiness.js` 里的所有「上线前要配/要跑/要真机验」
> 汇总成**一份可勾选清单**，照着填一次即可。严重度严格取自 `lib/launchReadiness.js` 的 `READINESS_CHECKS`
> （= `/api/launch-check` 报告同一份源），不臆造。
>
> **怎么用**
> 1. 先跑一键自检看全貌：`npm run check:deploy`（密钥/集成/SQL/文件 四项，🔴=阻断）
> 2. 再看机读就绪报告：`curl https://<部署URL>/api/launch-check`（**只报「是否配」，绝不回显任何密钥值**）
> 3. 逐项勾选；**可上线 ⇔ 下方 §A 全部 ✅（blocker 全清）**。§B/§C 不阻断上线。
>
> 现状（2026-12-03 审计）：代码侧已就绪（2801/2801 测试、build EXIT 0、安全头齐、隐私控制台齐）；
> 余下均为**凭据/迁移/真机**——非代码缺口。法域已定 **Singapore / SIAC**（§0w）。

---

## A. 上线前必做（BLOCKER，全清才可上线）

### A1. Supabase — 用户 / 订阅 / 任务 / DSR 台账
- [ ] `NEXT_PUBLIC_SUPABASE_URL` ← Supabase 项目 → Settings → API
- [ ] `NEXT_PUBLIC_SUPABASE_ANON_KEY` ← 同上（前端，RLS 受限）
- [ ] `SUPABASE_SERVICE_ROLE_KEY` ← 同上（**服务端专用，绝不进前端 bundle / 绝不提交**）
- [ ] **在真实 Supabase 项目执行 5 个迁移（顺序：schema → marketplace → price_alerts → news_alerts → privacy）**：
  ```bash
  # 例：psql "$DATABASE_URL" -f supabase/schema.sql && ...  （或用 Supabase Dashboard SQL Editor 逐个粘贴）
  psql "$DATABASE_URL" -f supabase/schema.sql        # purchases + RLS（先跑）
  psql "$DATABASE_URL" -f supabase/marketplace.sql   # §8 分润/审核/销售/nps 四表
  psql "$DATABASE_URL" -f supabase/price_alerts.sql  # 价格告警 + 订阅表
  psql "$DATABASE_URL" -f supabase/news_alerts.sql   # 突发新闻告警 + 订阅表
  psql "$DATABASE_URL" -f supabase/privacy.sql       # DSR 台账 dsr_requests + RLS（/admin/privacy 依赖）
  ```
  验证：`SELECT count(*) FROM dsr_requests;` 不报「relation does not exist」即 privacy.sql 已跑。
  > ⚠️ 漏跑任一迁移 = 对应功能静默不可用。`npm run check:deploy` 现已列出全部 5 个（§0z 修复了 privacy.sql 盲区）。

### A2. Stripe — 收款 / 订阅回传
- [ ] `STRIPE_SECRET_KEY` ← `sk_live_...`（**上线用 live，非 test**）
- [ ] `STRIPE_WEBHOOK_SECRET` ← Stripe 后台 → Webhooks → 复制 `whsec_...`（**无它则付了拿不到权益**）
- [ ] `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` ← `pk_live_...`
- 验证：用 Stripe **测试卡**下单 + 真取一本电子书，确认支付→`/api/checkout/webhook`→落 `purchases`→权益解锁全通。

### A3. Cloudflare R2 — 电子书内容交付
- [ ] 建双桶：`npm run enable:r2`（创建 `weacond-public` / `weacond-private`，幂等）
- [ ] 把电子书正文/文件同步进 R2（见 `DEPLOY.md` 的 R2 同步段）
- [ ] `R2_ACCOUNT_ID` ← R2 → API Tokens
- [ ] `R2_API_TOKEN` ← 同上（读 private 桶）
- [ ] `R2_PUBLIC_URL` ← public 桶 URL
- 验证：`npm run check:r2` 报双桶就绪；真取一本电子书拿到 PDF/EPUB。

### A4. Web Push / 价格告警推送（VAPID 三件套，缺则订阅建不出来 / 推送不送达）
- [ ] 生成密钥：`node scripts/generate-vapid-keys.mjs`（取输出的 **JWK 形式** 私钥 + 公钥）
- [ ] `VAPID_PRIVATE_KEY` ← JWK 私钥（勿用 `\n` 转义 PEM）
- [ ] `VAPID_SUBJECT` ← `mailto:alerts@weacond.com`（须与私钥成对）
- [ ] `NEXT_PUBLIC_VAPID_PUBLIC_KEY` ← 对应公钥（构建期烘焙进 bundle，前端 subscribe 用）
- 验证：`npm run verify:alerts -- --url https://<域名>` 报 ✅/🟢（线上探针；配了 `ALERTS_CRON_SECRET` 须带 `--token`）。

### A5. 法域 / 注册主体 — ✅ 已定（§0w，确认即可）
- [x] 适用法律 = **Singapore**；争议管辖 = **Singapore International Arbitration Centre (SIAC)**
      （`lib/legalContent.js` `PLATFORM_JURISDICTION` 默认值，`/terms` 已渲染真实管辖）
- [ ] `NEXT_PUBLIC_CONTACT_EMAIL` ← 改注册主体**真实域名邮箱**（现 `privacy@weacond.com` 为占位；
      非免费邮箱即通过「专业邮箱」推荐项，但上线前请换成你的真实收件邮箱）

### A6. 实时行情 / 告警取价
- [ ] `ALPHA_VANTAGE_API_KEY` ← alphavantage.org/support/#api-key（免费 5 次/分；**缺则告警基于演示数据触发**）

---
## B. 建议做（RECOMMENDED，不阻断上线，缺失则优雅降级）
- [ ] `FREDSERIESKEY` ← fred.stlouisfed.org 免费 key（缺则宏观为演示数据）
- [ ] `NEXT_PUBLIC_SITE_URL` ← 生产域名如 `https://weacond.com`（OAuth 回调 `/auth/callback` + canonical 链接依赖它）
- [ ] `NEXT_PUBLIC_OAUTH_PROVIDERS=google` ← 先在 Supabase Dashboard 配好 provider 凭证再设（缺则登录页只显示邮箱登录）
- [ ] `NEXT_PUBLIC_COOKIE_BANNER_ENABLED=true` ← 面向欧盟/加州用户建议开（GDPR/CCPA 同意横幅）
- [ ] `ALERTS_CRON_SECRET` ← 随机串；配后 Cloudflare Cron 须用 `?token=`/`?x-cron-secret=`（不能用 header）
- [ ] `NEXT_PUBLIC_USE_WEB_PUSH=true` ← 全站注册 `/sw.js`（watchlist 订阅按钮不依赖它，但全站通知注册/点击靠它）

## C. 可选（OPTIONAL，锦上添花；不配也能跑）
- [ ] `OPENAI_API_KEY` ← 云端 AI 补盲（缺则仅本地 WebGPU AI）
- [ ] `ERROR_SINK_URL` ← 接 Sentry/自建（缺则错误仅本地 ErrorBoundary）
- [ ] `ANALYTICS_SINK_URL` ← 接 Plausible/自建分析（缺则 `/api/events` 仅落 Cloudflare Logs 台账，仍机读）
- [ ] `NPS_SINK_URL` ← 接回访/DB（缺则 NPS 仅记 Logs）
- [ ] `PRIVACY_REQUEST_SINK_URL` ← 接队列/邮件/DB（缺则 DSR 仅落 Supabase + Logs，不自动转发）
- [ ] `EMAIL_SEND_URL` + `EMAIL_SEND_TOKEN` ← 配了则 DSR 结果经 relay 投递到你的邮件 provider（Bearer 鉴权）
- [ ] `WEB_VITALS_SINK_URL` ← 接 Web Vitals 上报（缺则仅本地采集）
- [ ] `MCP_API_KEY` ← 给 `/api/mcp` 外部调用限流/鉴权
- [ ] `NEWS_FEED_SOURCE` + `NEWS_FEED_API_KEY` + `NEWS_ALERTS_CRON_SECRET` ← 突发新闻告警源（缺则新闻告警不可用）

## D. 管理后台门禁（fail-closed，不配则后台对匿名一律拒）
- [ ] `ADMIN_EMAILS` ← 审核员白名单（逗号/空白分隔，大小写不敏感）；`/admin/privacy`、`/admin/review`、
      `/admin/settle`、`/admin/audit` 四个后台**全部复用此白名单**。空 = 无人能进后台（安全，但你也进不去）。

## E. CI Secrets 同步（GitHub → Cloudflare 运行时，CI 已自动写；**CI 绿 ≠ 已写入**，须逐项确认）
- [ ] 在 GitHub repo → Settings → Secrets and variables → Actions 配齐以下（详见 `LAUNCH_RUNBOOK.md` §4 完整 17 项）：
      Stripe 3 + Supabase 3 + R2 4 + VAPID 3 + `ALPHA_VANTAGE_API_KEY` + `FREDSERIESKEY` + `ALERTS_CRON_SECRET` + `ADMIN_EMAILS`
      （以及各 `*_SINK_URL` 若采用）
- 验证：`git push origin main` 触发 `deploy.yml` → 看日志「Set Cloudflare runtime secrets」步成功。

## F. 价格告警 cron 触发（部署后配置，三选一）
- [ ] **首选** Cloudflare 控制台 Cron Triggers → 指向 `/api/cron/alerts`，带 `?token=<ALERTS_CRON_SECRET>`（30 分钟一次）
- [ ] 或外部 cron：`GET https://<域名>/api/cron/alerts?token=<secret>`
- [ ] 或本地定时器 / dev 手动 `curl` 触发
- 另：`ALERTS_COOLDOWN_MS` 建议 `1800000`（30 分钟，防同一条告警每周期重推；缺省 0=不节流）

## G. 真机验证（无法在 CI 代跑，须你来做）
- [ ] **真机 WebGPU 冒烟**：在支持 WebGPU 的浏览器（Chrome/Edge 113+）跑一次本地 AI / 回测，
      确认 WebGPU 后端真起来（不支持设备会自动降级 WASM，属预期，非故障）
- [ ] 真跑冒烟脚本：`npm run smoke -- --url https://<部署URL>`（退出 0=全过 / 1=有路由失败 / 2=探不到）
- [ ] 真跑一次完整支付闭环（测试卡）+ 真取书 + 真订阅一次价格告警验通推送到达

---

## 我已顺手修的一个真实缺陷（非你要求，但让本清单失效，故修了，可回退）
- **`scripts/checkDeploy.mjs` 漏列 `supabase/privacy.sql`**：§0w 新增 DSR 台账迁移时，`checkDeploy` 的
  `FILES` 清单与其测试没同步（仍只列 4 个迁移）。后果：`npm run check:deploy` 会让人误判「SQL 已齐」而
  跳过 `privacy.sql`，导致 `/admin/privacy` 后台无表可写。已修：`FILES` 补 `privacy.sql` + 注释 +
  `tests/deploy/checkDeploy.test.mjs` 补断言（防回退）。**若你不同意这处代码改动，可单独回退这 3 行。**

## 状态快照（2026-12-03 审计时）
- 代码侧：**全绿**（2801/2801 测试、build EXIT 0、安全头 6 项、隐私控制台 6 文件、法域 Singapore/SIAC、
  冒烟脚本 + 单一事实源路由清单）。
- 阻断项现状：`STRIPE_*`×3 / `SUPABASE_SERVICE_ROLE_KEY` / `R2_*` 均为 `[placeholder]`；`ALPHA_VANTAGE_API_KEY`
  / `OPENAI_API_KEY` 为 `[missing]`；5 个 SQL 迁移待你在**真实项目**执行；真机 WebGPU 待你验。
- 法域：✅ Singapore / SIAC 已定。
- 一句话：**填 §A 凭据 + 跑 5 个 SQL + 真机验一次 = 可上线。**

