# Weacond — 开发者交接 / 续作手册（DEV_HANDOVER）

> 目的：把「除本次预上线硬化外的、系统其余部分的状态 + 怎么继续开发」交清楚，给接手者。
> 配套：`PLAN.md`（主计划/单一事实来源）· `docs/FINAL_LAUNCH_CHECKLIST.md`（上线勾选项）·
> `docs/LAUNCH_RUNBOOK.md`（部署总账）· `docs/plans/EXECUTION_PLAN.md`（执行映射）· `docs/INDEX.md`（文档索引）。
> 快照：2026-12-07 · 933 提交 · 3025/3025 测试(Node 24 实测绿，CI 钉 24 复核) · E2E 133/133(98 工具页全量冒烟 + 9 计算器分类抽检§0{cccc}) · 辞典语义复核 105/105 完毕：11 修复+语义守卫 11 例(§0{dddd}+§0{eeee}) · CSP 报告收集端点 `/api/csp-report` + report-uri 接线(§0{ffff}，守卫 11 例 + 泄漏守卫自动枚举 +1) · 行情取数诚信契约：诚实 `live` 标注 + 失败不缓存 + Strict 取数器(§0{gggg}，+19 例) · `/signals` 真实行情接线：DEMO_SIGNALS 退役 + 三态徽章 + 历史 NaN bug 修复 + digest 简报邮件 dataMode 诚实标注(§0{hhhh}，+22 例) · build EXIT 0 · 工作树干净 · CI Deploy 31 连红终结首转全绿(§0{bbbb}) · Lighthouse 5 页 desktop+mobile 双配置全 100 · /backtest 可用性打磨(§ux)：首屏自动跑演示回测(?symbol= 走 REAL、失败静默回落) + 核心 8 项指标常显/其余 25 项折叠 + 切换策略保留市场并即时重跑 + 错误就近显示 + 移动端滚动到结果 · i18n EN 模式泄漏清扫：9 处硬编码中文修复（mcp protocolValue + 面包屑 JSON-LD + ENV `defEn`、ebooks×2、ebooks/[slug]、ErrorBoundary console→英文；keywords 补英文词）+ `scripts/auditHardcodedCjk.mjs` 永久审计工具（盲区豁免规则 + 8 条带理由 ALLOW，终态 CLEAN/EXIT 0，§i18n）· 预上线硬化第二波：边缘 CSP/HSTS 与 next.config 对齐（`public/_headers` 为边缘事实源，tests/_headers.test.mjs 锁死）· deploy 脚本对齐 Pages 路径（wrangler pages deploy，契约守卫同步收紧）· Inter 改 next/font 自托管（死引用清零）· compare e2e 锁自动执行契约（b33d945 后静默红终结）· ESLint 零警告门禁（73→0：54 死导入/变量 + 14 hooks-deps 逐点审 + 3 anon-export + 1 entity + 1 `<a>`→`<Link>`）· Stripe 死依赖移除（契约⑤反锁：REST 直连 + 禁死包回归）· sw 通知 badge 404 修复 + checkPwa 图标引用门禁 · wrangler.toml 头注对齐 Pages · checkPwa/平台契约/lint 契约守卫同步 · 依赖审计分诊第三波：postcss overrides 修生产面唯一可修漏洞（next 内嵌 8.4.31→8.5.34）· `docs/SECURITY_AUDIT.md` 固化 44 条分诊（生产面/next critical 适用性分析/OpenNext 迁移路径/dev 面 42 条归组）· DEV_HANDOVER §6 链接 · 功能守卫第四波：内部链接死链审计（`tests/internalLinks.test.mjs`：147 路由表 × href 字面量全量比对 + 扫描面自检，终态 0 死链）· backtest 首屏自动执行契约 e2e（2 例：无点击即有核心指标 + ?symbol= 带入披露）· 取证排除：strategies/pricing「coming soon」为未配 Stripe 的诚实降级非断功能；dashboard 无 auth 门（空态设计）；/manifest.json 与 /icons/* 均在 public/。· 功能优化第五波：watchlist 推送失败静默 bug 修复（`lib/push.js` 新增纯函数 `describePushError` 映射 permission:denied/未授权/VAPID 缺失/不支持四类原因，zh/en；`enablePush`/`disablePush` catch 不再静默回落，琥珀色披露 `data-testid="push-error"`）+ sw 离线无缓存裸 "Offline" 串改双语带样式提示页（仍 503 诚实语义）+ 守卫：`tests/pushError.test.mjs` 6 例（含未知错误不泄露内部细节）+ `e2e/pages.spec.mjs` 双向诚实锁（失败披露/成功显示已开启，无静默支；headless Chromium 自动 granted 走成功支实测）· First Load JS 离群审计：max /mcp 190kB vs shared 98.8kB，无离群 · push 漏斗取证：watchlist UI 状态机 + env 文档 + launchReadiness + 密钥生成脚本全在场（此前「死代码」疑点为误判，已排除）。· 功能优化第六波（a11y + 短板清零）：全站可访问性审计 `e2e/a11y.spec.mjs`（143 路由全量扫描·禁止抽查；六类高信号：html[lang]/img[alt]/button 与 a 可达名/表单标签/iframe[title]；审计函数先对含违规 data: fixture 自证六类全命中·防假绿；路由数防缩水守卫 ≥125；aria-hidden/hidden/display:none 控件跳过——蜜罐字段零假阳性）· 首扫实锤 8 页违规并全修：npv 预设空按钮真 bug（presetLabels 字典键 frontLoaded/backLoaded 与 NPV_PRESETS id front/back 漂移——kelly 历史同类 bug 复发）+ backtest/performance×3/strategies 无标签 select + copilot/nps/risk/performance×2 无标签 textarea + performance 标签 htmlFor 接线；digest 蜜罐为审计假阳性（checker 修，页面零改动）· kelly 同类 bug 体检：id 与字典一致（干净）· 守卫：`tests/presetLabelsCoverage.test.mjs` 4 例（npv+kelly 字典×id 跨文件覆盖·防静默空扫）· 短板清零三件：跨文件错误约定契约 `tests/pushErrorContract.test.mjs` 4 例（lib/push.js 全 throw 点必命中 describePushError 特定分支·fail-closed）+ 推送 denied 确定性 stub e2e（与 VAPID env 无关）+ checkPwa OFFLINE_HTML 四件守卫（常量/doctype+charset/双向文案/503 接线）· 终态：3049/3049 测试 · E2E 282/282 · lint 0 · build EXIT 0 · PWA ✓ · CJK CLEAN 178 files。

---

## 0. 一句话现状
代码侧**上线就绪**；余下为「你门禁」（真实密钥 / 线上 SQL / 真机 WebGPU），非代码缺口。
仓库**高度自文档化**：无 `TODO/FIXME` 残留标记；约定、降级、数据层、接口面均有文件兜底。

## 1. 架构速览（详见 `README.md`）
- **Next.js 14（Pages Router，非 App Router）+ React 18 + Tailwind + PWA**
- 托管 **Cloudflare Pages**（经 `@cloudflare/next-on-pages` → `wrangler pages deploy`，非独立 Worker）
- 存储 **Cloudflare R2**（替代 Notion，零出口费）；DB/Auth **Supabase**（Postgres + Auth）；收款 **Stripe**
- 本地 AI **WebGPU + Qwen 7B/14B**（数据不出端，零推理费）；通知 **Web Push + Email**
- CI/CD：GitHub Actions → Cloudflare Pages（`.github/workflows/deploy.yml` + `ci-preflight.yml`）

## 2. 五条核心约定（续作必读，违反即破防）
1. **fail-closed 鉴权**（`lib/adminAuth.js`，20 行）：`ADMIN_EMAILS` 空/缺失 → **无人是审核员**，绝不「默认开放」。
   4 个 `/admin/*` 后台（audit/review/settle/privacy）全部复用此白名单 + `isReviewer` + 按 IP 限流。
2. **限流是「诚实降级」非缺陷**（`lib/rateLimit.js`，70 行）：~20 个写路由用 **per-isolate 内存桶**
   （Edge/无状态运行时务实降级，冷启动/扩缩容会重置）。**全局限流**须二选一：A. Cloudflare WAF 边缘限流
   （推荐，零代码，需 CF 付费档）/ B. Upstash/Redis（加依赖+月费）。未开通前任何「全局」实现都是死代码，故不加。
3. **单一事实来源**：`lib/launchReadiness.js` 的 `READINESS_CHECKS`（env→状态，=`/api/launch-check` 同源）·
   `scripts/smoke.mjs` 的 `SMOKE_ROUTES`（冒烟路由）· `scripts/checkDeploy.mjs` 的 `FILES`（SQL 迁移）——
   改这三处要同步它们的回归测试，否则被自动抓回。
4. **纯函数 + 零依赖 + 可单测**是主风格（如 `adminAuth`/`privacyConsole` 状态机/`legalContent` 选择器）。
   新代码沿用此风格；I/O 隔离到可注入的 seam（如 `__test.resolveUserEmail`）。
5. **优雅降级**哲学：无密钥时功能**诚实降级**（演示数据 / 仅日志 / 不崩），而非静默假成功。
   续作新特性请继承此模式，勿引入「假装成功」。

## 3. 数据层（6 个 SQL 迁移，**按序**在真实 Supabase 执行）
| 序 | 文件 | 表 |
|---|---|---|
| 1 | `supabase/schema.sql` | `purchases` + `subscriptions` + RLS + `update_updated_at` |
| 2 | `supabase/marketplace.sql` | `strategy_submissions`/`strategy_revenue_ledger`/`strategy_sales`/`nps_responses` + 4 函数 |
| 3 | `supabase/price_alerts.sql` | `push_subscriptions` + `price_alerts` + `set_updated_at` |
| 4 | `supabase/news_alerts.sql` | `news_alerts` + `set_updated_at` |
| 5 | `supabase/privacy.sql` | `dsr_requests` + RLS（`/admin/privacy` 依赖） |
| 6 | `supabase/support_tickets.sql` | `support_tickets` + RLS（`/support` + `/admin/tickets` 依赖，波八加） |
> `npm run check:deploy` 现列全 6 个（§0z 修过 privacy.sql 盲区）；漏跑任一 = 对应功能静默不可用。

## 4. 接口面（~40 个 `/api/*`，`pages/api/`）
- **后台（fail-closed）**：`admin/{audit,review,settle,privacy,tickets}`
- **收款/订阅**：`checkout`、`checkout/webhook`、`manage-subscription`、`subscription-status`、`purchases`
- **告警/cron**：`alerts`、`cron/alerts`、`cron/alerts/health`、`cron/news-alerts`、`cron/macro-briefing`（波九·宏观简报每日推送）、`push`、`news-alerts`、`news-headlines`
- **内容/电子书**：`download`、`ebook-content`、`signals`、`marketdata`
- **市场/分润**：`marketplace`、`strategies`、`strategies/[id]`、`strategies/[id]/purchase`、`strategies/owned`
- **用户/反馈**：`auth`、`nps`、`digest`、`send-digest`、`privacy-request`、`support`
- **可观测/就绪**：`health`、`launch-check`、`errors`、`events`、`web-vitals`、`csp-report`、`sitemap`
- **AI/MCP**：`ai`、`backtest`、`mcp`
> 公共邮件中继类（`send-digest`）已加**蜜罐 + 每收件人冷却**反滥用（`lib/emailRelayGuard.js`）；
> cron 类有 `lib/cronGuard.js` 守卫 + 按 IP 限流。续作新写路由请复用这三原语。

## 5. 已知的「有意为之」状态（非 bug，勿「修」）
- **限流 per-isolate**：诚实降级，全局需 CF WAF/Upstash（见 §2.2）。
- **R2 wrangler 绑定注释掉**（`wrangler.toml`）：活体下载/读取走 **Cloudflare REST API + 环境变量**
  （`lib/r2.js`/`lib/ebookStore.js`/`pages/api/ebook-content.js`），**不依赖 wrangler binding**；桶建好后再决定是否恢复。
- **CSP 用 Report-Only**：零破坏；报告端点 `/api/csp-report` 已落地（§0{ffff}：`report-uri` 接线、
  双格式解析 `lib/cspReport.js`、落日志 `evt=csp_violation`）；升级路径 = 观察一段线上报告 → 翻
  `Content-Security-Policy`（同步 `tests/nextConfig.test.mjs`）。
- **HSTS 1 年 + includeSubDomains**（不加 preload）：`next.config.js`（dev/start 事实源）与
  `public/_headers`（边缘事实源）一致；preload 属 Google HSTS 预加载清单，由运营方按需提交；
  若 Cloudflare 边缘已设 HSTS，二者取并集不冲突。
- **法域默认 Singapore / SIAC**（`lib/legalContent.js`，env 可覆盖）：注册主体若在其他法域，设
  `NEXT_PUBLIC_GOVERNING_LAW`/`NEXT_PUBLIC_JURISDICTION`/`NEXT_PUBLIC_CONTACT_EMAIL` 覆盖。

## 6. 构建 / 测试 / 部署 / 验证命令
```bash
npm install && cp .env.example .env.local   # 本地起步
npm run dev                                  # 开发
npm run test                                 # node --test（tests/*.test.mjs + tests/deploy/*.test.mjs）
npm run lint                                 # ESLint 零警告棘轮（next lint --max-warnings 0；CI deploy.yml test job 同步门禁）
# 依赖安全分诊见 docs/SECURITY_AUDIT.md：生产面 postcss 已 overrides 修；next critical 为聚合公告
# （适用性分析 + OpenNext 迁移路径在文档）；dev 面 42 条全 dev-time/上游 NO-FIX，CI audit job 非阻断。
npm run build                                # prebuild 会先 checkLeak（防密钥泄漏）+ generateSitemap
npm run check:deploy                         # 密钥/集成/SQL/文件 自检（🔴=阻断）
npm run check:r2 / enable:r2                 # R2 双桶就绪校验 / 创建
npm run verify:alerts                        # 告警管线线上探针（配 CRON_SECRET 须带 --token）
npm run smoke -- --url https://<域名>        # 上线冒烟（0=全过/1=有路由失败/2=探不到）
npm run deploy                               # @cloudflare/next-on-pages → wrangler pages deploy
```

## 7. 续作者必知的「坑」（踩过的，已在代码/文档标注）
1. **CI 绿 ≠ 密钥已写入 Cloudflare**：`deploy.yml` 的 secrets 写入是「尽力而为」，须人工在
   Cloudflare 控制台确认（`FINAL_LAUNCH_CHECKLIST.md` §E）。
2. **`nodejs_compat_v2` + `compatibility_date=2025-01-01` 必须**：缺失则所有 `/api/*` 503
   「no nodejs_compat compatibility flag」（`wrangler.toml` 有注释）。
3. **macOS 大小写不敏感**：勿建仅大小写不同的文件名（本次 `LAUNCH_CHECKLIST` 与 `launch-checklist`
   碰撞，已改名 `FINAL_LAUNCH_CHECKLIST.md`）。
4. **`wrangler.toml` 是 Pages 项目**：用 `pages_build_output_dir`，**不要**同时设 Worker 的 `main`（互斥，构建失败）。
5. **改 `READINESS_CHECKS` / `SMOKE_ROUTES` / `checkDeploy.FILES` 三处要同步其回归测试**，否则被自动抓回。

## 8. 各域「去哪看」
| 域 | 入口 |
|---|---|
| 主计划/事实来源 | `PLAN.md` |
| 文档索引 | `docs/INDEX.md` |
| 部署总账 | `docs/LAUNCH_RUNBOOK.md` |
| 上线勾选项 | `docs/FINAL_LAUNCH_CHECKLIST.md` |
| 执行映射 | `docs/plans/EXECUTION_PLAN.md` |
| 配置新手 | `docs/plans/SETUP_GUIDE.md` |
| 成本模型 | `docs/cost.md` |
| MCP 集成 | `docs/mcp.md` + `pages/api/mcp.js` |
| 数据迁移 | `supabase/*.sql` |
| 安全原语 | `lib/{adminAuth,rateLimit,cronGuard,emailRelayGuard}.js` |
| 就绪/冒烟 | `lib/launchReadiness.js` · `scripts/{smoke,checkDeploy}.js` |

## 9. 建议的续作下一步（按价值/风险排序）
1. **（你门禁，非代码）** 填真实密钥 + 跑 5 个 SQL + 真机 WebGPU 冒烟（`FINAL_LAUNCH_CHECKLIST.md` §A→§G）。
2. **全局限流**：上线后接 Cloudflare WAF 边缘限流（§2.2 推荐路径），替换 per-isolate 内存桶。
3. **CSP 转正**：端点已落地（§0{ffff}，`/api/csp-report` + `report-uri` 接线）；余下 = 观察线上
   `evt=csp_violation` 报告一段 → 翻 enforcement（§5）。
4. **R2 绑定决策**：是否从 REST+env 切回 wrangler binding（视桶就绪）。
5. 新特性一律继承 §2 五约定 + §5 降级哲学。

## 10. 关键风险与不变量（续作者红线，2026-12-03 审计）
**总体结论：系统其余部分守得比典型预上线项目更牢**——安全不变量有测试守护、无真实密钥泄漏、
cron 有健康探针。下列 3 条是「续作者千万别破坏」的红线，已核实代码现状。

| # | 红线 / 不变量 | 现状（已核实） | 守护 | 续作者须知 |
|---|---|---|---|---|
| A | **Stripe webhook 用手写 HMAC 验签**（非 `stripe` SDK 的 `constructWebhookEvent`） | 调用 `verifyStripeWebhook` + 常数时间比对；缺 `STRIPE_WEBHOOK_SECRET`→503、验签失败→400，fail-closed | `tests/webhook.test.mjs` | **勿随手改这段 crypto**；改了必须同步测试。**密钥必须与 Stripe 后台完全一致**，否则付了也静默不记账（fail-closed，但=丢单） |
| B | **RLS 默认拒绝（deny-all-by-design）**：`purchases`/`subscriptions` 只 `enable RLS` + `drop` 旧全开策略，**不建任何 select 策略** | anon 拿不到任何购买/订阅记录；读走 `check_purchase()` 的 `SECURITY DEFINER`（精确判定「该 email 是否拥有该 book」而不暴露表） | SQL 注释明确警告 | **绝不要加 `for select using (true)`**——那会让持公开 anon key 的人枚举全部购买记录（PII 泄漏）。需要读自身订阅时，加 authenticated-only 策略或新 SECURITY DEFINER 函数 |
| C | **MCP 端点默认公开**（鉴权 opt-in） | `pages/api/mcp.js`：设了 `MCP_API_KEY` 才要 Bearer/x-api-key；未设则公开但**仍限流**（`makeLimiter`） | 限流常驻 | **对外公开前决定**：要不要设 `MCP_API_KEY` 收口（暴露 60 个工具给公网的取舍） |

**已守护的正面项（放心，别重复造）**：
- **密钥泄漏有双重闸门**：`tests/checkSecrets.test.mjs` + `prebuild` 跑 `scripts/checkLeak.mjs`（构建期拦截）；
  `git grep` 确认**无任何真实密钥入库**（仅 `.env.example` 占位 + 文档示例 `sk_test_...`/`whsec_...`）。
- **cron 可观测**：`pages/api/cron/alerts/health.js` 恒 200 健康探针（不含 PII/密钥，异常降级为诚实 health），
  与主触发端点同款 `lib/cronGuard.js` 守卫；未配 `ALERTS_CRON_SECRET` 仅 warn（dev 放行），不报错。
- **后台 fail-closed**：`lib/adminAuth.js` 名单空→无人是审核员（见 §2.1）；4 个 `/admin/*` 全复用。

