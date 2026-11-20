# Weacond 执行手册 — 平台 / 功能 / 代码 / 法律映射

> 本文把你《快车道金融智能系统》手册的每个模块，映射到 **真实落地的平台 + 现有代码文件 + 下一步动作**。
> 生成日期：2026-11-09。状态标记：✅已落地 / ⚠️需补 / 🚧规划中。
> 所有改动都在 `/Users/kendrick/Desktop/weacondwebsite`（= github `weacond/weacondwebsite`，线上 weacond.com）。

---

## 0. 一句话结论

- **平台已选对，无需再换**：100% 跑在 **Cloudflare**（Pages/Workers + R2），**不花 Vercel 一分钱**；数据存 **Supabase**；收款 **Stripe**；电子书存 **R2 双桶**。
- **手册里 80% 的功能已有骨架代码**（信号、回测、本地 AI、黑天鹅、定价、法律页、任务系统）。
- **真正要补的只有 3 类**：① 真实行情数据接入；② 本地 AI 从「模拟」变「真跑模型」；③ 法律合规落地动作（不只是写页面，而是注册/留证/牌照）。

---

## 0b. 2026-11-13 更新（已落地：AI 接地 + 法律加固；剩余待办=你的操作，非代码）

**状态修正**：`lib/ai.js` 早已是「真跑」（`@mlc-ai/web-llm` + WebGPU 流式），§3「本地 AI 真跑」已完成；本次补的是**信任层**与**法律层**。

### ✅ 本次已落地（构建 EXIT=0，1147 测试全过）
- **幻觉控制 + RAG 接地（手册 §3 信任核心 / §4 数据壁垒）**
  - 新增 `lib/aiRag.js`：严格双语系统提示（仅依上下文作答 / 查不到说「不知道」/ 严禁编造数字价格 / 必须标注来源 / 不给个性化建议）+ 内置金融知识库 + 朴素检索 + 溯源/不确定检测。
  - 已接入 `lib/ai.js`（本地 + 云端推理默认接地）与 `pages/ai.js`（展示「参考来源」+「⚠️ 不确定」警示）。
  - 新增 `tests/aiRag.test.mjs`（10 测试）。
- **法律加固（手册 §4 / 你的「怎么处理法律」）**
  - `lib/legalContent.js` 新增 6 条双语条款：适用法律与争议解决、条款变更与通知、终止、数据源与二次分发、跨境传输与 GDPR、数据删除程序。
  - 新增可配置 `PLATFORM_JURISDICTION`（governingLaw / jurisdiction / contactEmail）；**未填时显示中性占位，不给虚假管辖声明**。
  - 新增 `tests/legalContent.test.mjs`（4 测试）。

### ⏳ 剩余待办 = **你的操作**（不是代码，代码侧已就绪）
| 待办 | 在哪做 | 说明 |
|---|---|---|
| 真实行情 | GitHub Settings → Secrets：`ALPHA_VANTAGE_API_KEY`（免费 5 次/分）+ `FREDSERIESKEY`（FRED 宏观） | `lib/marketdata_real.js` 已就绪；不配则 `/signals`·`/backtest`·`/macro` 自动用演示数据并诚实标注 |
| 商用行情/期权链（PutSeller 核心） | 注册 Polygon.io Basic（$29/月）→ 填 key | 免费源无稳定期权链/IV Rank |
| 支付 | GitHub Secrets：`STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` / `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`；Stripe 后台建 Webhook | 价格在 `lib/stripe.js`，无需后台建产品 |
| 用户/订阅 | Supabase 建项目跑 `supabase/schema.sql` → 填 3 个 key | 见 `DEPLOY.md §3` |
| 电子书 | Cloudflare 建双桶 `weacond-public`/`weacond-private` → `npm run enable:r2` | 见 `DEPLOY.md §2` |
| 适用法律 | 编辑 `lib/legalContent.js` 的 `PLATFORM_JURISDICTION.governingLaw` / `jurisdiction` | 上线前必填；建议新加坡/美国/马来西亚 |
| 注册法律主体 | 线下：注册公司（路线 A：SaaS+数据+教育，不碰代客理财/代下单/托管） | 见 §4.2 |

> 一句话：代码侧的信任层与法律层已就绪；剩下的「填 key / 建桶 / 注册主体」是你在 GitHub Secrets、Cloudflare Dashboard、Stripe 后台与线下的操作。

---

## 0c. 2026-11-14 更新（已落地：胜率框架「卖确定性的概率」）

**手册核心卖点落地**：把三引擎「评分」升级成「概率 + 可信度」的独立模块（手册 §1「卖确定性的概率 + 高胜利概率」）。

- **新增 `lib/winProbability.js`**（纯函数，SSR/Edge 安全，可单测）：正态近似把评分(edge) → 盈利概率 P(profit) + 95% 置信区间 + 假设清单 + 肥尾警示；`rankByWinProbability` 排「高胜率榜单」。
  - 模型：μ_total=(score−0.5)×1.5×σ×期数；σ_total=σ×√期数；P(盈利)=1−Φ((breakeven−μ_total)/σ_total)。**每个概率都带假设清单 + 肥尾警示**（对齐 §3 反幻觉、§9 黑天鹅——正态近似会高估胜率）。
- **接入 `pages/signals.js`**：新增「胜率框架（独立模块）」面板，按 P(profit) 排名 + 置信区间 + 假设披露 + 肥尾警示链接到 `/black-swan`。
- **`tests/winProbability.test.mjs`**：16 断言（CDF 对称/单调/成本降胜率/置信带/排序/分级）。
- 全量 **1152/1152** 测试通过；`npm run build` EXIT=0；提交 `b6c08da` 已 push。

> 一句话：现在 `/signals` 不只给评分，还直接给「盈利概率 + 置信区间 + 为什么这么算」——这正是手册要的「卖确定性的概率」。

---

## 0d. 2026-11-16 更新（已落地：订阅结账 + 修复 Stripe 序列化 latent bug）

- **`pricing.js` CTA 接 Stripe 订阅（P3 #1）**：付费档不再死链 `/login`。
  - 新增 `lib/stripe.js` 的 `PLAN_CATALOG`（5 档、动态定价、免后台建产品）+ `createSubscriptionSession`（Edge 兼容、`mode:"subscription"` + `recurring`、月/年切换；入参在发请求前逐项校验，free/企业/未知绝不发起支付）。
  - 新增 `pages/api/subscribe.js`：POST `{plan,interval,email}` → 200 URL；405/503/400 守护，镜像 `/api/checkout`。
  - 新增 `lib/subscribeClient.js`：取邮箱 → POST → 跳转（镜像 `checkoutClient.js`，未配后端自动降级弹窗）。
  - 新增 `components/PlanCta.js`（`"use client"`：免费→`/login`、企业→`/contact`、付费档月/年切换→Stripe）；`pricing.js` 已接入。
- **修复 `serializeStripeParams` 历史 latent bug**：原实现递归返回「已 join 的字符串」却 `parts.push(...字符串)`，把嵌套字段逐字符展开成畸形 form body（`payment_method_types` / `line_items[...]` 全部损坏）。因 Stripe 从未配置、且既有测试只校验入参不校验 body，此 bug 潜伏未爆；本次订阅测试断言 body 内容时触发，已改为「递归返回数组、仅顶层 join」，同时惠及一次性 book 结账。
- 验证：新增 `tests/subscribe.test.mjs`（17 断言：方案守护 / 月年价 / 非法入参 network-free 抛错 / mock-fetch 成功路径 / 端点 405·503·400·200 / 目录一致性）；全量 **1487/1487** 通过；`npm run build` EXIT=0（`/pricing` 静态、`/api/subscribe` 动态均编译通过）。
- 仍待你做的（**非代码**）：在 GitHub Secrets 填 `STRIPE_SECRET_KEY`（并在 Stripe 后台建 Webhook 端点 `https://weacond.com/api/checkout/webhook`、事件 `checkout.session.completed`）即自动生效；首次扣款走既有 webhook 写 `purchases`。订阅续费/取消（`customer.subscription.*`）的持续授权处理为后续增量。

> 一句话：定价页现在能真正发起 Stripe 订阅（月/年切换、动态定价），并顺手修掉了一个会让**所有** Stripe 请求 body 变形的历史 bug。

---


## 0e. 2026-11-17 更新（已落地：订阅生命周期跟踪 + 权益判定原语）

**承接 §0d 的「后续增量」**：订阅能「发起」了，本增量让订阅能「持续跟踪 + 判定权益」。

- **`lib/stripe.js` 新增纯函数（可单测、无网络、Edge 安全）**：
  - `createSubscriptionSession` 把 `email` 透传到 checkout session 的 `metadata`（Stripe 会带到 `customer.subscription` 对象，webhook 据此把订阅归属到邮箱）。
  - `SUBSCRIPTION_EVENTS` / `isSubscriptionEvent`：识别 created/updated/deleted 三类生命周期事件。
  - `normalizeSubStatus`（`canceled`/`cancelled` 两拼写归一 + 全小写）、`isSubscriptionActive`（仅 `active`/`trialing` 有权）。
  - `buildSubscriptionRow(event)`：从订阅事件提取 `subscriptions` 表行（email 归一小写、`current_period_end` 转 ISO、`cancel_at_period_end` 归一）；非订阅事件 / 缺 email → `null`（绝不写无主记录）。
- **`pages/api/checkout/webhook.js` 抽 `recordEvent(event, supabase)`**（`supabase` 可注入 mock，便于单测；为 `null` 时跳过写入）：
  - `customer.subscription.created/updated/deleted` → upsert `subscriptions`（`onConflict: stripe_subscription_id` 幂等；created 插、updated/deleted 改状态，`update_updated_at` 触发器刷新 `updated_at`）。
  - `checkout.session.completed`（既有 `purchases` 写入）+ `invoice.payment_failed`（仅日志）保持不变。
- **`supabase/schema.sql` 扩 `subscriptions`**：加 `interval`/`current_period_end`/`cancel_at_period_end` 列 + `stripe_subscription_id` 唯一索引（幂等 upsert）+ `check_subscription(email, plan)` 权益判定函数（与 `check_purchase` 同款 `SECURITY DEFINER`，anon 可调、只返布尔、不暴露行数据）。
- 验证：新增 `tests/subscriptionLifecycle.test.mjs`（13 断言：事件识别 / 状态归一 / 行提取 / `recordEvent` 落库·跳过·不写无主·非事件不写·checkout 写 purchases·payment_failed 不写）；全量 **1500/1500** 通过；`npm run build` EXIT=0。
- **下一步增量（权益门控）**：`check_subscription` 目前是就绪原语、尚未接消费方。下一步把 `check_subscription(email, plan)` 接到受保护页面或 `/api/subscription-status`，让 ProQuant 等付费功能按有效订阅放行。
- 仍待你做的（**非代码**）：在 Stripe 后台给 `https://weacond.com/api/checkout/webhook` 增订 `customer.subscription.created/updated/deleted` 三个事件；在 Supabase 跑 `schema.sql` 让 `subscriptions` 表带上新列。

> 一句话：订阅从「能发起」升级到「能持续跟踪 + 可判定权益」——续费/改档/取消都会幂等落库，`check_subscription` 已就绪等接门控。

---

## 0f. 2026-11-17 更新（已落地：订阅权益查询层，与 hasPurchased 对称）

**承接 §0e**：把订阅权益判定做成可查询原语，消费 §0e 的 `isSubscriptionActive` + `subscriptions` 表。

- **`lib/ebookStore.js` 新增**（与 `hasPurchased`/`getUserPurchases` 对称，服务账号直查、绕过 RLS）：
  - `getUserSubscriptions(email)`：查 `subscriptions` 表、用 `isSubscriptionActive` 只留 active/trialing；无 Supabase / 出错 → `[]`（安全降级）。
  - `hasActiveSubscription(email, [plan])`：是否有有效订阅；省略 plan = 任意有效订阅；空邮箱 → `false`（不触网）。
- 验证：新增 `tests/subscriptionStatus.test.mjs`（8 断言：无库→`[]` / 只留 active·trialing / 出错→`[]` / 匹配→true / 英拼 cancelled→false / 省略 plan / 空邮箱→false）；全量 **1508/1508** 通过；`npm run build` EXIT=0。
- **仍缺消费方（下一步）**：这两个查询尚无调用点。下一步把 `hasActiveSubscription(email, "proquant")` 接到受保护页面或 `/api/subscription-status`（如 ProQuant 仪表盘放行）；并给 Stripe 后台增订 `customer.subscription.*` 三事件让 `subscriptions` 表有数据可查。

> 一句话：订阅权益现在「可查」了（`hasActiveSubscription` 与 `hasPurchased` 对称），只待一个消费点把它真正接到某付费功能上。

---

## 0g. 2026-11-17 更新（已落地：订阅状态查询端点，消费权益查询层）

**承接 §0f**：把 `getUserSubscriptions` 接到一个 HTTP 端点，让订阅权益「可被前端查询」。

- **新增 `pages/api/subscription-status.js`**（`GET`，镜像 `/api/purchases.js` 的安全设计）：
  - 非 GET → 405；无 Supabase → 200 `{dev:true}`（前端降级）；生产模式无 token → 401（绝不信任 `query.email`）。
  - 消费 `lib/ebookStore.js` 的 `getUserSubscriptions(email)`（内部用 `isSubscriptionActive` 过滤，仅 active/trialing）。
  - 返回 `{ email, plans: [...有效订阅方案...], subscriptions: [...] }`；canceled/past_due 一律不进 `plans`。
  - 这让 §0f 的 `getUserSubscriptions` 有了真实消费方（不再悬空）。
- 验证：新增 `tests/subscriptionStatusApi.test.mjs`（6 断言：405 / 无库 dev / 生产无 token 401 / 有效订阅→plans / 仅 canceled 被过滤 / 本地 query.email 兜底）；全量 **1514/1514** 通过；`npm run build` EXIT=0（`/api/subscription-status` 动态路由已编译）。
- **订阅后端现已完整**：结账（§0d）→ 生命周期落库（§0e）→ 权益查询（§0f）→ 状态端点（§0g）。**唯一剩下的缺口是「消费点」**：把 `hasActiveSubscription(email, "proquant")` 接到某个真正受保护的付费功能/页面（需产品决策——ProQuant 到底解锁什么）。

> 一句话：订阅后端链路已闭环且全程可测；只剩「哪个付费功能吃这个 gate」这最后一个产品决策。

---

## 0h. 2026-11-17 更新（已落地：订阅自助管理/取消，Stripe Billing Portal + 仪表盘消费）

**承接 §0g 的缺口**：把「订阅管理/取消」这条标准自助能力补齐，并让 §0g 的 `/api/subscription-status`
+ §0e 落库的 `customer_id` 都有了真实消费方——**订阅链路彻底闭环**。

- **`lib/stripe.js`**：新增 `createBillingPortalSession(customerId, [returnUrl])`——Edge 兼容、直接
  `fetch` Stripe REST API `POST /v1/billing_portal/sessions`（沿用 §0d 的 `serializeStripeParams`
  + Bearer 模式，无 Node SDK）。无 `STRIPE_SECRET_KEY` 或 `customerId` → 返回 `null`（调用方降级，绝不抛错）。
- **`pages/api/manage-subscription.js`**（新增，`POST`）：镜像 `/api/purchases` 的 `resolveEmail`
  （cookie token 验真、生产不信 `query.email`）→ `getUserSubscriptions(email)` 取【有效订阅】的
  `customer_id` → `createBillingPortalSession` → 返回 `{ url }` 供前端跳转。
  降级矩阵：非 POST→405 / 未配 Stripe→503 / 未登录→401 / 无有效订阅→409（引导去定价页）。
- **`lib/subscribeClient.js`**：新增 `manageSubscription(lang)`，与 `subscribe` 对称——
  `POST /api/manage-subscription`（带登录 cookie）→ 拿 URL 跳转；409 自动跳 `/pricing` 引导订阅。
- **`pages/dashboard.js`**：新增「我的订阅」区，`fetch /api/subscription-status` 拉有效订阅并渲染
  （方案名 + 月/年付 + 状态），有效订阅时显示「管理 / 取消订阅」按钮调 `manageSubscription()`。
  这是 `/api/subscription-status` 的**首个真实消费方**，§0g 不再悬空。
- 验证：新增 `tests/billingPortal.test.mjs`（9 断言，mock `global.fetch` + `__setTestServiceClient`：
  无 key/无 id→null 不触网、happy 返回 url 且 body 带 customer+return_url+Bearer、非 2xx 抛错；
  端点 405/503/401/409/happy-200 且透传 customer_id）。全量 **1523/1523** 通过；`npm run build` EXIT=0
  （`/api/manage-subscription` + `/dashboard` 均编译）。

> 一句话：订阅全链路闭环 = 结账(§0d)→生命周期落库(§0e)→权益查询(§0f)→状态端点(§0g)→自助管理(§0h)。
> 用户可「订阅 → 在仪表盘看到 → 一键管理/取消」。**仍剩唯一产品决策**：把 `hasActiveSubscription(email, plan)`
> 接到某个真正受保护的付费功能（§0f 已就绪，只差「解锁什么」）。

**非代码待办（你回来处理）**：Stripe 后台配置 **Customer Portal** 并把 `return_url` 指向 `/dashboard`；
`/api/manage-subscription` 即自动可用（未配时优雅降级 503）。

---

## 0i. 2026-11-17 更新（已落地：抽取共享 resolveEmail，消除 5 份安全不变量副本）

**重构**：订阅链路越做越长，`resolveEmail`（从请求解析【真实】用户 email 的安全逻辑）已在
`purchases / subscription-status / manage-subscription / download / ebook-content` 5 个端点各存一份
（逐字重复 + 注释略有漂移）。这是安全敏感逻辑，必须单点维护。

- 新增 **`lib/resolveEmail.js`**：导出 `resolveEmail(req)`——cookie 的 Supabase access token →
  `auth.getUser` 验真取 email；**生产环境（已配 `SUPABASE_SERVICE_ROLE_KEY`）绝不信任 `?email=`**
  （否则可被 `?email=已付费邮箱` 窥探/白嫖）；仅本地未配 Supabase 才退回 `query.email` 方便调试。
- 5 个端点改为 `import { resolveEmail } from "../../lib/resolveEmail.js"`，删除各自副本；
  其中 `purchases / ebook-content / subscription-status` 的 handler 仍直接用到 `getSupabaseServiceClient`
  故保留其 import，`manage-subscription / download` 经 `resolveEmail`/`getUserSubscriptions` 间接使用、
  无需直接 import。
- 验证：新增 `tests/resolveEmail.test.mjs`（5 断言：token 解析、生产不信 query.email、本地退回 query、
  空→null、token 失败双模式）。全量 **1528/1528** 通过；`npm run build` EXIT=0。

> 一句话：把「绝不信任 ?email=」这条安全不变量从 5 份副本收敛为 1 个有测试的单一来源，
> 杜绝未来任一端点漂移导致的安全回退。

---

## 0j. 2026-11-17 更新（预推送评审：修复 Billing Portal 永远 409 的真实生产 bug）

**预推送评审发现真实 bug**：`/api/manage-subscription`（§0h 自助管理）在**任何有有效订阅的用户**
都会返回 `409 No active subscription to manage`，用户永远拿不到「管理/取消」链接。

- **根因**：§0e `buildSubscriptionRow` 落库列名是 `stripe_customer_id`（`subscriptions` 表同名列），
  但 `getUserSubscriptions` 的 `.select(...)` **没选它**，且 `manage-subscription.js` 读的是
  `s.customer_id`（**错误列名**）→ 取出的 `customerId` 恒为 `undefined` → 恒 409。
- **为何测试没抓到**：旧 `makeFakeClient` 的 `.select()` 无视列清单、直接返回塞进来的整行，
  于是 mock 里塞 `customer_id` 就被读到了，掩盖了「列名写错」。
- **修复**（三层联动）：
  1. `lib/ebookStore.js` `getUserSubscriptions` 的 `.select()` 增加 `stripe_customer_id`；
  2. `pages/api/manage-subscription.js` 改为读 `s.stripe_customer_id`（真实列名）；
  3. `tests/billingPortal.test.mjs` 的 `makeFakeClient` 改为**忠实投影**（只返回 `.select()` 声明的列，
     模拟 Supabase 真实行为），200 用例改用真实列名 `stripe_customer_id`，并新增一条回归断言
     「有 active 订阅但缺 customer id → 409 且绝不触网建 Portal」。**变异测试已验证**：把读者改回错误的
     `s.customer_id` 会使套件 9/10 失败、还原后 10/10 通过——证明该测试真正守护此类 bug。
- 验证：全量 **1529/1529** 通过；`npm run build` EXIT=0。

> 一句话：预推送评审把「订阅自助管理」从一个**对所有付费用户都失效的死路**修成真正可用，
> 并加固测试 mock 使其今后能抓住「列名漂移」类 bug。

---

## 0k. 2026-11-18 更新（已落地：隐私/风控/可观测性/UX 四件套 + 空态友好化）

**承接 §0b 法律加固 + §0j，补完手册 §3 支付风控 / §4 隐私权利 / §7 UX / §10 监控四项。**

- **① 支付端点按 IP 限流（手册 §4 操作风险·防滥用 / §3 支付风控·反欺诈）**
  - 新增 `lib/rateLimit.js`（纯函数、可注入存储、SSR/Edge 安全、可单测）：固定窗口 `rateLimit` → `{allowed, remaining, retryAfter}`；超阈返回 `retryAfter` 秒。
  - 接入 `/api/checkout` 与 `/api/subscribe`（默认 10/min，`CHECKOUT_RATE_LIMIT_PER_MIN` / `SUBSCRIBE_RATE_LIMIT_PER_MIN` 可配；超限 → 429 + `Retry-After` + 统一错误信封）。`/api/mcp` 120/min（§0g）。
  - 测试 `tests/rateLimit.test.mjs`（12 断言）。
- **② 数据主体请求 DSR（手册 §4 隐私政策「用户撤销权限与数据删除流程」/ GDPR+CCPA）**
  - 新增 `pages/api/privacy-request.js`：`GET` 返回支持的权利（访问/更正/删除/导出/撤回同意，双语）；`POST` 校验 `{name,email,action,reason?}` → 结构化台账日志（provider 无关，可经 `PRIVACY_REQUEST_SINK_URL` 转发队列/邮件/DB）→ 202 `{requestId, receivedAt, rights, status}`；`DSR_RATE_LIMIT_PER_MIN` 默认 5/min 防滥用。
  - `pages/privacy.js` 新增可提交 DSR 表单（`lib/legalContent.js` 提供双语 `DATA_RIGHTS` 文案）；`DEPLOY.md` 加 §7 新 env 段。
  - 测试 `tests/privacyRequest.test.mjs`（13 断言）。
- **③ 无障碍 UX（手册 §7「让用户用起来更舒服」/ WCAG）**
  - `_app.js` 注入全局焦点可见环（键盘 `:focus-visible`，鼠标点击不出现）+ 尊重 `prefers-reduced-motion`（降级动画）。对齐 WCAG 2.4.7 / 2.3.x。
  - 测试 `tests/a11yGlobal.test.mjs`（7 断言）。
- **④ 可观测性（手册 §10 系统与数据监控 / §4 审计日志 7 年留存）**
  - 新增 `lib/errorEnvelope.js`（`structuredError` 错误信封）+ `lib/log.js`（`logEvent` 结构化日志）：**默认 PII-free**（拒绝 `email/name/token/secret` 等键，绝不记敏感信息）；`logPrivacyRequest` 刻意记邮箱（DSR 需联系人）。接入 `pages/api/errors.js` + `/api/privacy-request.js`。
  - 测试 `tests/errorEnvelope.test.mjs`（10 断言）。
- **⑤ 空态友好化（手册 §7 用户旅程「不知从哪开始」）**
  - 新增 `lib/emptyState.js`（双语、单一事实源，7 类空态）+ `components/EmptyState.js`：冷「暂无数据」→ 温暖话 + 单一 CTA；降焦虑（无风险/不碰真金白银/可退）、降过载、正向框架、降摩擦。采用 `/paper` 3 处 + `/dashboard` 2 处（`watchlist` 空态本已较好，不动）。
  - 测试 `tests/emptyState.test.mjs`（13 断言）。
- **`DEPLOY.md` 扩展**：新增「§7 合规/隐私/可观测性」env 段（`CHECKOUT_RATE_LIMIT_PER_MIN` / `DSR_RATE_LIMIT_PER_MIN` / `PRIVACY_REQUEST_SINK_URL` / 可选 `NEXT_PUBLIC_COOKIE_BANNER_ENABLED` / `NEXT_PUBLIC_VAPID_PUBLIC_KEY`）。

- 验证：全量 **1641/1641** 测试通过；`npm run build` EXIT=0。
- 仍待你做的（**非代码**，见 §0b 表）：在 GitHub Secrets 配上述 env；DSR sink 接邮箱/队列；面向欧盟/加州用户建议开 `NEXT_PUBLIC_COOKIE_BANNER_ENABLED=true`。

> 一句话：补完手册 §3 支付风控 / §4 隐私权利 / §7 UX / §10 监控四项——支付入口有反滥用限流、用户有 GDPR/CCPA 自助权利、无障碍与可观测性就位、空屏不再劝退。

---

## 0l. 2026-11-18 更新（已落地：首次运行引导 + 留存/创作者生态纯逻辑 + 清理 vercel）

**承接 §0k，把「用户旅程首屏 → 留存漏斗 → 创作者护城河」补齐到代码就绪；剩余仍=你的操作。**

- **⑥ 首次运行引导（手册 §7 用户旅程「冷启动：用户进来不知从哪开始」）**
  - 新增 `lib/firstRun.js`（纯函数、SSR/Edge 安全、可单测）：`isFirstRun/recordFirstRun/getOnboardingTaskState` + 三步 `onboardingSteps`（看信号→学概率→模拟盘试跑），双语、localStorage 降级安全。
  - 新增 `components/FirstRunWelcome.js`：SSR 安全（服务端渲染 null、客户端读 localStorage），三步引导卡 + 单一 CTA「进入模拟盘试跑 → /paper」；接入 `/index` 首屏。
  - 测试 `tests/firstRun.test.mjs`（9 断言）。
- **⑦ 留存漏斗 Day7（手册 §7「7 日邮件转化序列」Day7 回访 / §10 NPS·CSAT）**
  - 新增 `lib/loyalty.js`：`buildLoyaltyEmail`（感谢 + NPS 邀请 + 忠诚奖励「续订 2 个月免费」，双语、纯函数、SSR 安全）+ `classifyNps`/`npsScore`（§10 KPI，0–6 贬损 / 7–8 被动 / 9–10 推荐）。**独立于 7 日漏斗**（`lib/onboarding.js` Day0–6 不动），不破坏既有断言。
  - 测试 `tests/loyalty.test.mjs`。
- **⑧ 创作者生态 / 策略市场（手册 §8，护城河）**
  - 新增 `lib/marketplace.js`：`computeSplit`（阶梯分润 50/30/20，创作者随销售升档锁留存，**整数美分 + 余数归平台保证三者守恒不丢钱**）+ `transitionReview`（审核状态机 `submitted→pending→approved/rejected/offlined`，平台保留仲裁权）+ `settlementDueAt`（月结 T+30）+ `plagiarismFlag`（抄袭闸门）+ `isEligibleForListing`（上架须带风险等级 + 假设清单 + 回测样本）。
  - 测试 `tests/marketplace.test.mjs`。
- **⑨ 清理 vercel 残留依赖**：`package.json` 移除 `vercel`（平台已全迁 Cloudflare Pages/Workers，构建/部署用 `wrangler`/`next-on-pages`）。
- 验证：全量 **1652/1652** 测试通过；`npm run build` EXIT=0。
- 仍待你做的（**非代码**）：配 `EMAIL_SEND_URL/TOKEN`（发 7 日序列 + 留存邮件）、`VAPID` 密钥（Web Push 真发）、建 Supabase 项目 + R2 桶（创作者投稿/审核/分润落库）、注册法律主体。

> 一句话：首屏会主动接住新用户、漏斗末有留存/忠诚闭环、策略市场有了可上线的分润与审核骨架——代码侧「留住人 + 长护城河」已就绪，剩下的等你接账号。

---

## 0m. 2026-11-18 更新（已落地：护城河可见化 + NPS 落点 + 任务→邮件触发接线）

**承接 §0l，把 §7 留存漏斗 / §8 创作者生态 / §10 KPI 从「纯逻辑」推进到「可见 + 可触发 + 可落点」。**

- **① 创作者分润透明面板（§8 护城河可见化）**
  - `components/CreatorRevenue.js`：阶梯分润（50/30/20 + 随累计销量升档）+ 收益测算（月销量×单价→创作者实得，用 `lib/marketplace.js` 的 `computeSplit`）+ 上架要求 + 审核状态。接入 `/strategies`。透明=信任，降潜在创作者的「不确定焦虑」。
- **② NPS 反馈落点（§7 留存 / §10 KPI）**
  - `pages/nps.js`：0–10 打分 + 可选原因 + 按 promoter/passive/detractor 定制感谢语（SSR 安全、提交失败也友好降级）。
  - `pages/api/nps.js`：沿用 privacy-request 模式（限流 10/min + 422 校验 + 202 脱敏响应 + 可选 `NPS_SINK_URL` 转发，恒不 500）。
  - `lib/loyalty.js` 新增 `buildNpsRecord`（纯函数，只收 0–10 整数、null 不强转 0、reason 截 500、脱敏字段）。这是留存邮件 CTA 的落点。
- **③ 任务完成 → onboarding 序列邮件触发（§7 留存漏斗闭环）**
  - `lib/onboardingTrigger.js`：`nextOnboardingDay`（任务→7 日序列日）+ `buildOnboardingNotifyPayload`（纯载荷）+ `notifyOnboardingProgress`（fire-and-forget、SSR 安全、可注入 fetch）。
  - `pages/dashboard.js`：任务完成即推进序列日（`useRef` 去重，每任务仅发一次）；**尊重同意**——须 `weacond_email_consent` 标志 + 有邮箱才发，否则静默；全程 try/catch，端点恒 200 不阻断。
- **④ 文档**：`DEPLOY.md` 补 `EMAIL_SEND_URL`/`EMAIL_SEND_TOKEN`（驱动 7 日序列+欢迎+留存邮件的通用 relay）+ `NPS_SINK_URL`/`NPS_RATE_LIMIT_PER_MIN`，并说明 `weacond_email_consent` 客户端标志。
- 验证：全量 **1653/1653** 测试通过；`npm run build` EXIT=0（`/dashboard` 175kB、`/nps`、`/strategies` 均编译）。
- 仍待你做的（**非代码**）：配 `EMAIL_SEND_URL`/`EMAIL_SEND_TOKEN` 让 7 日序列真发；配 `NPS_SINK_URL` 让 NPS 落库；建 Supabase + R2 让创作者投稿/分润落库；注册法律主体。

> 一句话：护城河在 `/strategies` 可见、NPS 有落点、任务完成会自动推进 7 日留存序列（尊重同意）——§7/§8/§10 的代码侧闭环完成，剩下的等你接账号 + 配 relay。

---

## 0n. 2026-11-18 更新（已落地：创作者投稿层——§8 从「可存/可见」推进到「可投」）

**承接 §0m，把 §8 创作者生态从「能存（schema）+ 可见（分润面板）」推进到「能投（投稿表单 + 审核入口 + 落库链路）」。**

- **① 投稿构建纯逻辑 `lib/marketplace.js` `buildStrategySubmission`**
  - 反「裸策略」准入闸门：名称 / 分类 / 风险等级 / 假设清单 / 回测样本 缺一即拒（422 机器码，告知缺口）；高相似度（≥0.85）自动 `status=pending` 进人审；记录列与 `supabase/marketplace.sql` 一一对应。
  - 归属与安全分离：本层绝不碰 cookie/token，`creator_email` 由端点经 `resolveEmail` 并入；兼容 camelCase / snake_case；非对象输入安全返回（不抛）。
- **② 投稿端点 `pages/api/marketplace.js`**
  - 沿用 NPS 模式：405 / 限流（默认 5/min，比 NPS 重）/ 401 无归属 / 422 缺字段 / 202 落库（`strategy_submissions`，`upsert` 按 `creator_email+strategy_name` 幂等重提覆盖）。
  - 响应脱敏：仅回 `status + plagiarism + persisted + dev`，绝不回传 email / 策略正文；PII-free 结构化日志（仅 `status + similarity_level`）。
  - 优雅降级：未配 `SUPABASE_SERVICE_ROLE_KEY` 时仍 202 受理但不落库（`dev:true`），无账号也能联调投稿流程。
- **③ 投稿表单 `pages/submit.js`（+ `/strategies` 入口）**
  - 双语表单（名称/分类/风险/假设/回测摘要/描述）→ POST `/api/marketplace`（`credentials: include` 带 token 归属）；处理 202/401/422/429 + 机器码→人类文案；SSR 安全。`/strategies` 创作者入口加「已登录？直接投稿」二级链接。
- **④ 数据层 + 文档**：`supabase/marketplace.sql`（§0m 建：3 表 + 4 个 `SECURITY DEFINER` 函数，分润与 `lib/marketplace.js` 守恒）；`.env.example` + `DEPLOY.md` 补 `MARKETPLACE_RATE_LIMIT_PER_MIN`。
- 验证：全量 **1659/1659** 测试通过；`npm run build` EXIT=0（`/submit` 4.23kB、`/strategies` 编译）。
- 仍待你做的（**非代码**）：建 Supabase 项目并执行 `supabase/marketplace.sql`、配 `SUPABASE_SERVICE_ROLE_KEY`（让投稿真正落库）；审核后台 + 分润结算调度（P4）。

> 一句话：§8 创作者生态现在「能投」——表单 → 端点（脱敏 + 限流 + 归属）→ 落库链路就绪；接 Supabase 即真落库，剩下的等你接账号 + 建审核后台。

---

## 0o. 2026-11-18 更新（已落地：投稿闭环「能查」——§8 从「能投」补上读侧）

**承接 §0n，把 §8 从「能投（表单 + 端点 + 落库）」补上读侧：创作者在 `/submit` 投完即能查自己每条投稿的审核状态，形成闭环。**

- **① 读侧纯逻辑 `lib/marketplace.js` `listMySubmissions`**
  - 把 DB 行映射为「展示安全形」：按 `submitted_at` 倒序、截断到 `limit`（默认 20，硬上限 100）、**只回 状态/审核备注/相似度/时间戳，脱去 `description`/`assumptions`/`backtest` 重文本**；列与 `strategy_submissions` 真实表一一对应（`submitted_at`/`reviewed_at`/`similarity_score`/`review_note`，不映射不存在的列）；非数组/畸形行丢弃不抛。
- **② 端点加 GET `pages/api/marketplace.js`**
  - 同一端点支持 GET（列「我的投稿」）+ POST（投稿）；GET 需登录（`resolveEmail` 取服务端真实归属，生产绝不信任 query.email，防窥探他人），`service_role` 按 `creator_email` 查 + `listMySubmissions` 脱敏；查询失败 / 无 Supabase 均诚实降级回空列表 + `dev:true`，绝不 500。GET/POST 共用 per-IP 限流。
- **③ 视图 `components/MySubmissions.js`（接入 `/submit`）**
  - 客户端组件：mount + 每次成功投稿后 GET 刷新，渲染状态徽章（待审/人审中/已上架/已驳回/已下架）+ 审核备注 + 提交/审核时间 + 相似度；SSR 安全（首帧恒 `loading`，effect 仅客户端跑，无 hydration mismatch）；401 引导登录、空态/错误态友好。
- **④ 测试**：`tests/marketplace.test.mjs` 加 5 条 `listMySubmissions`（倒序/截断/脱重文本/不映射不存在列/缺省）；`tests/marketplaceApi.test.mjs` 把 405 用例改 DELETE（GET 现合法）+ 加 3 条 GET（无归属 401 / 无 Supabase 空列表 `dev` / 注入 client 验证映射 + 倒序 + 脱重文本）。
- 验证：全量 **1662/1662** 测试通过；`npm run build` EXIT=0（`/submit` + `/api/marketplace` 编译）。
- 仍待你做的（**非代码**）：建 Supabase + 执行 `supabase/marketplace.sql` + 配 `SUPABASE_SERVICE_ROLE_KEY` 让 GET 真查库；审核后台 `/admin/review` 做状态流转（P4）。

> 一句话：§8 现在「投完能查」——`/submit` 投完即见自己每条投稿的审核状态（闭环），读侧脱敏 + 诚实降级 + 列与真实表对齐。

---

## 0p. 2026-11-18 更新（已落地：审核后台 `/admin/review`——§8 状态流转的人工闸门）

**承接 §0o，把 §8 从「投完能查（创作者侧）」补上「能审（审核员侧）」：白名单审核员在 `/admin/review` 列投稿 + 流转状态（通过/驳回/下架），平台保留仲裁权。**

- **① 鉴权纯逻辑 `lib/adminAuth.js`（fail-closed）**
  - `parseAdminEmails(raw)` + `isReviewer(email, raw)`：`ADMIN_EMAILS` 白名单（逗号/空白分隔、大小写/空白不敏感）；**空名单/缺失/非字符串一律 false（绝不默认开放）**——安全默认收口。
- **② 读侧 `lib/marketplace.js` `listSubmissionsForReview` + `allowedTransitions`**
  - `listSubmissionsForReview`：admin 特权视图（含 `creator_email` + 审核上下文 `backtest/assumptions/description`），可按 `status` 过滤、倒序、截断（上限 500）；与创作者侧 `listMySubmissions`（脱敏）区分。
  - `allowedTransitions(from)`：复用 `REVIEW_TRANSITIONS` 给某状态的可点动作（submitted→pending/rejected；pending→approved/rejected/offlined；approved→offlined；rejected/offlined→submitted），UI 据此渲染，杜绝非法转移。
- **③ 端点 `pages/api/admin/review.js`（GET + POST）**
  - 守护顺序：非 GET/POST→405；超 IP 限流→429（`ADMIN_REVIEW_RATE_LIMIT_PER_MIN` 默认 20/min）；**非白名单→401（fail-closed，生产绝不信任 query.email）**；GET 列投稿（可 `?status=` 过滤）；POST `{id,to,note}` 经 `transitionReview` 校验后写 `status/review_note/reviewer_email/reviewed_at`（`service_role` 绕 RLS）；非法转移→422（不写）、投稿不存在→404、缺字段→422；无 Supabase→GET 空列表 / POST `applied:false`（`dev:true`，绝不 500）。
  - 路径坑：`pages/api/admin/` 比 `pages/api/` 深一层，导入须上 3 级 `../../../lib/*`（已修正）。
- **④ 视图 `pages/admin/review.js`**
  - 客户端、SSR 安全、双语（`useLanguage`，对齐 `pages/submit.js`）：按 `allowedTransitions` 渲染动作按钮 + 相似度⚠/审核备注/假设/描述上下文；401 显示「非审核员」、空态/错误态友好；动作后即时重拉。
- **⑤ 测试 + 文档**
  - `tests/adminReview.test.mjs`（15 条）：adminAuth（命中/非白名单/空名单 fail-closed/非字符串）、listSubmissionsForReview（特权字段/倒序/状态过滤/截断/非数组）、allowedTransitions（与转移表一致）、API（405 / 401×2 / GET 空+有client+状态过滤 / POST 缺字段/非法/不存在/合法写库/无库降级）。
  - `.env.example` + `DEPLOY.md` 补 `ADMIN_EMAILS`（fail-closed 白名单）+ `ADMIN_REVIEW_RATE_LIMIT_PER_MIN`。
- 验证：全量 **1677/1677** 测试通过；`npm run build` EXIT=0（`/admin/review` + `/api/admin/review` 编译）。
- 仍待你做的（**非代码**）：配 `ADMIN_EMAILS`（你的邮箱）+ `SUPABASE_SERVICE_ROLE_KEY` + 执行 `supabase/marketplace.sql`，即 `/admin/review` 可真正流转投稿状态。

> 一句话：§8 现在「能审」——白名单审核员在 `/admin/review` 列投稿 + 一键流转状态，鉴权 fail-closed + 转移经状态机校验 + 写库带审计（reviewer/时间/备注）。

---
## 0q. 结算后台（已做 · §8 补「能结算」 · 2026-11-19 续）

**承接 §0p，把 §8 从「能审（审核员侧）」再补上「能结算（分润侧）」：白名单审核员在 `/admin/settle` 按月结算分润 + 落 `strategy_revenue_ledger`，月结 T+30，平台保留仲裁权。**

- 问题：§8 分润「投完能查、能审」之后，还差「能结算」——把某周期各策略的毛收入按档分账（平台/创作者/推广者）并落台账，且要可预览（dry-run）、可幂等、不误写。
- 做法（全 network-free + 保守优先）：
  - `lib/marketplace.js`（追加结算纯逻辑，纯函数零依赖）：`normalizeCycle`（周期规整，缺省当月）/`cycleEndDate`（周期末日 00:00Z）/`cycleSettlementDueAt`（T+`settlementDays`，默认 30 天，可配 0–365）/`isCycleDue`（到期判定，`new Date` 解析 ISO，修正 `Number(ISO)=NaN` 的坑）/`buildSettlementRows`（按 `salesTier` 定档 + `computeSplit` 分账 + 累加 `totals` + `conserved` 守恒 + 跳过非法项 + 幂等 last-wins）。
  - `pages/api/admin/settle.js`（Edge，恒不 500）：`GET ?cycle=` 列该周期台账 / `POST {cycle, items?, commit?, cycleDays?}` 跑/预览结算。守护顺序与 `/api/admin/review` 一致——**非 GET/POST→405、超限流(IP)→429、非审核员→401（fail-closed）**。**dry-run 默认（只算不写），opt-in `commit:true` + 已配 `service_role` 才 upsert**（幂等 `onConflict: "strategy_id,cycle"`）；`upsert` 报错→502 不谎报；无 `service_role` 时预览仍 200 回计算结果 + `dev:true` + `applied:false`（不阻塞联调）。
  - `pages/admin/settle.js`（客户端、SSR 安全、双语）：输入周期 + 粘贴本期 `items`（`{strategyId, grossCents, salesTier?}`）→「预览分润（不写库）」→「确认结算（写库）」；展示预览表 + 守恒校验 + 该周期台账。
  - 测试 `tests/marketplaceSettlement.test.mjs`（12 例：周期规整/末日/T+30/到期判定/定档/分账/守恒/幂等/累加/非法跳过/缺省档/空集合）+ `tests/adminSettle.test.mjs`（10 例：405/401 fail-closed/GET 空+有库+`?cycle=`/POST 422/默认 dry-run 不写/commit 落库/upsert 失败 502/无库 dev:true）。全量 **1688/1688 通过（0 失败）**；`npm run build` EXIT=0，路由表含 `/admin/settle` + `/api/admin/settle`。
- 设计取舍：**dry-run 默认 + opt-in commit**——结算动作权重极高（写的是钱的分账），绝不让一次误调用误落库；前端「确认结算」按钮带 `confirm()`。**守恒**由 `computeSplit` 余数归平台保证，预览回 `conserved` 让审核员落库前一眼核对。**销售额来源本期由请求 `items` 提供**——生产「销售 feed」（`purchases`/订阅 → 周期 gross）是独立后续工作，见 DEPLOY.md checklist，属 §0q 的「非代码 / 后续」项，不阻塞本期。
- 仍待你做的（**非代码 / 后续**）：配 `ADMIN_EMAILS`（复用审核员白名单，fail-closed）+ `ADMIN_SETTLE_RATE_LIMIT_PER_MIN`（可选）+ `SUPABASE_SERVICE_ROLE_KEY` + 执行 `supabase/marketplace.sql`（含 `strategy_revenue_ledger`），`/admin/settle` 即可真正结算落库；再接一个「按策略聚合销售」的 feed 喂 `items`。

## 0r. 销售 feed（已做 · §8 补「毛收入自动来」 · 2026-11-19 续）

**承接 §0q，把 §8 的「本期毛收入」从「请求 `items` 手填」升级为「不传 items 时自动从 `strategy_sales` 按周期聚合」——结算不再靠人工粘贴销售额。**

- 问题：§0q 的 `buildSettlementRows` 要 items（毛收入 + 定档），但「某策略某周期卖了多少」此前无处取——得人工把数字粘进 `items`。生产不可持续。
- 做法（纯函数 + 优雅降级，零新增 env）：
  - `supabase/marketplace.sql`（追加 `strategy_sales`）：每笔策略销售落一行（`strategy_id` FK→`strategy_submissions` / `amount_cents` / `sale_type` ∈ one_time|subscription|refund / `stripe_payment_id` 幂等唯一索引 / `created_at` 归周期）；RLS 开、无 anon select 策略（防枚举），写走 service_role。
  - `lib/marketplace.js`（追加 2 个纯函数）：`cycleStartDate`（周期首日，与 `cycleEndDate` 成对）+ `buildSalesFeed(rows, {cycle})`——按周期闭区间 `[cycleStartDate, cycleEndDate]` 归属、`refund`/负数冲销、按 `strategy_id` 求和毛收入 + 笔数=`salesTier`、净≤0 剔除，产出 `buildSettlementRows` 要的 items。守恒/定档仍归 `buildSettlementRows` + `computeSplit`。
  - `pages/api/admin/settle.js`（追加 `loadCycleSales` + items 来源优先级）：`items` 显式传入 > 不传时查 `strategy_sales` 自动聚合（`source: "feed"`）> 空；查询失败/无 service_role → 空 items（`dev:true`、`applied:false`，绝不 500）；commit 响应补 `rows` + `source`，与 dry-run 一致。
  - 测试：`tests/marketplaceSettlement.test.mjs`（+8 例：`cycleStartDate`/feed 聚合/周期外不计/退款冲销/非法跳过/端到端守恒/snake_case/bad-cycle）现 20 例；`tests/adminSettle.test.mjs`（+2 例：无 items 走 feed 落库 / 显式 items 优先于 feed）现 12 例。全量 **1690/1690 通过（0 失败）**；`npm run build` EXIT=0。
- 设计取舍：**feed 默认 + manual 覆盖**——`items` 传了就用 manual（可临时手动结算/对账），不传才走 feed（生产常态）。**feed 查询失败诚实降级**：宁可空 items（admin 看到 0 行、不写库）也不拿脏数据误分账。
- 仍待你做的（**非代码 / 后续**）：配好 `SUPABASE_SERVICE_ROLE_KEY` + 执行 `supabase/marketplace.sql`（现含 `strategy_sales`）后，feed 即自动取数；再接一个把 Stripe 支付成功写进 `strategy_sales` 的 webhook（`stripe_payment_id` 幂等去重）即闭环——这是 §8 分润链最后一环，属独立后续工作，不阻塞本期。

> 一句话：§8 现在「毛收入自动来」——`/api/admin/settle` 不传 `items` 时自动按周期聚合 `strategy_sales` 出分润（`source: feed`），传了则 manual 覆盖；feed 查询失败诚实降级空 items，绝不拿脏数据误分账。


> 一句话：§8 现在「能结算」——白名单审核员在 `/admin/settle` 按月预览→确认分润并落 `strategy_revenue_ledger`，鉴权 fail-closed + dry-run 默认 + 幂等 upsert + 守恒可核对，写库带审计（`reviewer`/到期时间/状态 pending）。

---

## 0s. 安全加固（已做 · 限流覆盖补全 + ESM 修复 + errors.js 统一 · 2026-11-19 续）

**承接 §0k（`lib/rateLimit.js` 诞生）+ §0i（共享 `resolveEmail`）——把按 IP 限流覆盖补全到 4 个仍裸露的高风险端点，并消除一处手搓限流器 + 修一个 ESM latent bug。**

- 问题：§0k 只给 `/api/checkout`·`/api/subscribe`·`/api/mcp` 接了限流；此后新增的高价值端点（AI 推理、重 CPU 回测、第三方行情、认证、邮件中继）仍无限流——分别是**成本放大 / CPU DoS / 撞库 / 中继滥用**的口子。
- 做法（全沿用 §0k 的 `makeLimiter + getClientIp + rateLimitResponse` 成熟模式，惰性 init，零新依赖）：
  - `pages/api/ai.js`（§0d 起）→ 30/min：防云端 AI 推理成本放大。
  - `pages/api/backtest.js` → 30/min：`runFullBacktest` 重 CPU，防单体/无状态下被刷成 CPU DoS。
  - `pages/api/marketdata.js` → 30/min：代理 Alpha Vantage/FRED，防第三方配额/账单放大。
  - `pages/api/auth.js` → 10/min：登录/注册是撞库/暴力破解重灾区；**限流置于 503 守卫之前**，确保 Supabase 未配时端点仍被限流（不留 503 空转口子）。
  - `pages/api/send-digest.js` → 10/min：邮件中继，防被当开放中继刷邮件 / 烧配额。
  - 5 个 env（`AI`/`BACKTEST`/`MARKETDATA`/`AUTH`/`DIGEST`_`RATE_LIMIT_PER_MIN`）补进 `.env.example`。
- **修 ESM latent bug**：`pages/api/marketdata.js` 的 `import ... from "../../lib/marketdata_real"` **缺 `.js` 扩展名**——打包器（webpack/next-on-pages）能解析、但 raw Node ESM 解析不了，导致 handler 无法被测试 import。全代码库**唯一**一处真实无扩展名 import，改为显式 `.js`。
- **统一 `pages/api/errors.js` 限流器**：原为内联手搓固定窗口限流器（`rateWindow`/`isRateLimited`/`clientIp`/`MAP_CAP`，~30 行），与共享 `lib/rateLimit.js` 重复。其 `getClientIp` 本就被注释标注「与 errors.js 一致」——正是「本该统一却没做」的遗留。改为用共享 `makeLimiter + getClientIp + rateLimitResponse`（单一事实源）；限流上移到 405 后（limit-early，与 auth.js 一致）；默认 50/min，新增 `ERROR_RATE_LIMIT_PER_MIN`。语义不变（429 测试只断言 statusCode），共享器内存有界（`MAX_BUCKETS=20000`，优于原 `MAP_CAP=2000`）。
- 测试 `tests/rateLimitEndpoints.test.mjs`（4 例：每端点用唯一 IP + `limit+1` 耗尽循环 → 429 + `Retry-After`，ok 路径全 network-free——缺参/无密钥/无 relay 降级，不触网）。
- 验证：全量 **1708/1708 通过（0 失败）**；`npm run build` EXIT=0（`/api/*` 动态路由均编译）。
- **审计结论（限流覆盖已完整）**：逐端点复核后，剩余**未**限流的端点均**无需**限流——
  - **authz 已保护**（需有效 token 才放行，滥用面小）：`purchases` / `subscription-status` / `ebook-content` / `download` / `manage-subscription`；
  - **只读 / 缓存 / 健康检查**：`health` / `launch-check` / `sitemap` / `signals`（`signals` 是确定性 `buildSignalApi`，`dataMode:"estimated"`、`Cache-Control: max-age=300`，无逐请求模型调用，无成本放大）；
  - 已限流的 11 个：`ai`/`auth`/`backtest`/`checkout`/`marketdata`/`marketplace`/`mcp`/`nps`/`privacy-request`/`send-digest`/`subscribe`（`errors` 亦经共享器）。
  - **安全/重构线程至此饱和**：无手搓限流器残留、无重复 IP 提取、无 TODO/FIXME 标记、安全原语（`resolveEmail`/`oauth`/`rateLimit`/`errorEnvelope`/`isFreeBook`/`ebookStore`）测试覆盖完整。
- 仍待你做的（**非代码**）：把 `.env.local` 的真值填上（Supabase 三 key / Stripe / R2 / 上述 `*_RATE_LIMIT_PER_MIN` 可选），见 §0b 表；§8 分润闭环最后一条「Stripe 支付成功写 `strategy_sales`」的 webhook（§0r 已注明）+ ProQuant「解锁什么功能」仍是产品决策（§0g 缺口）。

> 一句话：限流覆盖从「支付入口」补全到「AI/CPU/行情/认证/中继/错误」全高风险面——5 个端点接入共享限流器（与 checkout/ai 同模式），`errors.js` 去重复统一到单一事实源，顺手修掉全库唯一一处 ESM 无扩展名 import；复核确认其余未限流端点要么 authz 已护、要么只读/缓存，安全/重构线程饱和。

---

## 0t. 分润闭环收尾 + ProQuant 门控 + 认证错误泛化（已做 · 2026-11-19 续）

**承接 §0s（安全线程饱和）+ §0g（ProQuant 权益原语）+ §0r（分润闭环）——把三条「需产品决策」的线各落地一个**自洽、保守、可逆的**代码里程碑；真正的「锁哪个功能 / 定什么价」仍留待你拍板，但基础设施已就位且有测试守护。**

- **§8 分润闭环最后一条：`checkout.session.completed` → 写 `strategy_sales`（`pages/api/checkout/webhook.js` 的 `recordEvent`）**
  - 在既有 book 写库逻辑之后，加一段：若 `session.metadata.strategy_id` 存在 → **幂等 upsert** `strategy_sales`（`onConflict: "stripe_payment_id"`，与 `subscriptions` 同款，重放/对账不重复计）。
  - **provider-agnostic**：仅读 `metadata.strategy_id`，**无 catalog/定价依赖**——定价/上架是产品决策，但 webhook 侧「识别一次策略销售并落库」已就绪。`sale_type` 非法值归一为 `one_time`（对齐表 `check` 约束 one_time/subscription/refund）。
  - **零破坏**：无 `strategy_id`（普通 book 销售）→ 不写 `strategy_sales`（no-op），book 逻辑完全不变。
  - 落库后 `feed → buildSettlementRows → strategy_revenue_ledger` 分润链路即可自动聚合（§8 闭环成立）。
- **ProQuant 门控原语（`lib/ebookStore.js` `isProQuantEntitled(email)` + `/api/subscription-status` 响应加 `proquant` 字段）**
  - `isProQuantEntitled` 薄封装 `hasActiveSubscription(email, "proquant")`，作为「保护 ProQuant 付费功能」的**单一事实源**（fail-closed：无/无效/出错一律 false，绝不越权）。
  - `/api/subscription-status` 响应新增 `proquant: boolean`（复用已取回的有效订阅计算，零额外查询），供前端门控。
  - **决策边界**：原语 + 查询层已就绪；「ProQuant 解锁哪个具体功能/页面」仍是你的一行决定（§0g 缺口），调用 `isProQuantEntitled` 即接上。
- **认证/行情错误泛化（防枚举 + 防泄漏）+ 测试注入**
  - `pages/api/auth.js`：signup/login/oauth 失败一律回**通用**文案 `Authentication failed`（+ 服务端日志留真因）——绝不把 Supabase 原文（如「User already registered」）透给客户端，否则暴露「邮箱是否已注册」可被枚举。
  - `pages/api/marketdata.js`：FRED 路径 500 改回通用文案（不再透 `err.message`，避免泄漏上游 fetch/凭证细节）。
  - `lib/supabase.js` 新增 `__setTestUserClient`（与 `__setTestServiceClient` 同款，生产恒 null 零改变），使 `/api/auth` 动作分发 400 路径可无网单测。
- 测试：`subscriptionLifecycle`（+3：strategy_sales 正向/无 strategy_id 不写/sale_type 归一）、`subscriptionStatus`（+4：isProQuantEntitled 四不变量）、`subscriptionStatusApi`（+2：proquant 字段正/反）、`auth`（+3：通用错误，绝不回泄原文）——共 **+12**。
- 验证：全量 **1720/1720 通过（0 失败）**；`npm run build` EXIT=0。
- 仍待你拍板（**非代码**）：① ProQuant 解锁的具体功能/页面；② 策略定价/上架/结账（建 `STRATEGY_CATALOG` + Stripe 产品 + 结账时写 `metadata.strategy_id`，§8 的「卖」这一侧）；③ 把 `.env.local` 真值填上（见 §0b）。

> 一句话：§8 分润闭环补上「写 `strategy_sales`」这条 webhook（provider-agnostic、幂等、零破坏）；ProQuant 门控原语 + 订阅状态查询落地（锁哪个功能待你定）；认证/行情错误泛化防枚举防泄漏，并补用户 client 测试注入——三条「产品决策线」各就位一个可逆里程碑。

---

## 1. 平台验证（你问的「用什么平台」）

| 手册建议 | 当前实际（已落地） | 是否要改 |
|---|---|---|
| 启动：GitHub + Vercel + Next.js | GitHub ✅ + **Cloudflare Pages/Workers** ✅ + Next.js 14 ✅ | ❌ 已切 Cloudflare，正确 |
| 扩展：Supabase + Stripe + Clerk | **Supabase** ✅ + **Stripe** ✅ + 登录用自研 `pages/login.js` + `/api/auth.js`（未用 Clerk） | ⚠️ 可选 Clerk，非必须 |
| 规模化：Cloudflare + Actions | **Cloudflare Pages** ✅ + **GitHub Actions** ✅（`.github/workflows/deploy.yml`） | ❌ 已落地 |
| 电子书：Notion | **Cloudflare R2 双桶**（`weacond-public` 预览 + `weacond-private` 全文/PDF）✅ | ❌ 已切 R2，正确 |

**关键文件（已确认）**
- 部署：`next.config.js`（注释写明「架构：Cloudflare Workers」）、`package.json`（`deploy` 脚本 = `next-on-pages` + `wrangler deploy`）、`.github/workflows/deploy.yml`（3 个 job：部署 Worker → 同步公开 R2 → 同步私有 R2）。
  > ⚠️ 现状注（2026-11-20）：部署目标实为 **Cloudflare Pages**（`wrangler pages deploy`），非独立 Worker → Durable Object 不可用；`deploy.yml` 现为 6 job（test / r2-gate / deploy-worker / sync-public-r2 / sync-private-r2 / smoke），6 个运行时密钥由 CI 自动写入 Pages。以 `docs/LAUNCH_RUNBOOK.md` / `docs/plans/DEPLOY.md` 为准。
- 存储：`lib/r2.js`（双桶 + 签名 URL + `normalizeBook`/`resolvePath`）、`scripts/uploadR2.mjs`、`scripts/syncR2.js`。
- 支付：`lib/stripe.js`（`BOOK_CATALOG` + `BUNDLE`）、`pages/api/checkout.js` + `checkout/webhook.js`、`pages/api/purchases.js`。
- 用户/订阅：`lib/supabase.js`、`pages/api/auth.js`、`pages/login.js`。
- 安全保险丝：`scripts/checkLeak.mjs`（构建前拦截「全文误传公开桶」）、`deploy.yml` 里也有一道同名 Guard。

> 结论：**Vercel/Notion 已经换掉，方向正确，不用动。** 你要做的是「填数据 + 跑真模型 + 走法律」，不是再换平台。

---

## 2. 功能 → 平台 → 代码 映射表

| 手册模块 | 平台/依赖 | 现有代码 | 状态 | 下一步动作（按优先级） |
|---|---|---|---|---|
| 三引擎 SignalCard（基本面+技术面+波动面） | 自有引擎 | `lib/signals.js` `computeSignalScore`、`pages/signals.js`、`pages/dashboard.js` | ✅ 骨架(demo) | P1：接真实行情后把 `DEMO_SIGNALS` 换成 `computeSignalScore` 真算 |
| 卖 Put 筛选（PutSeller 核心） | 期权链数据 | `lib/signals.js` `screenPutSignals` | ⚠️ 需期权数据 | P2：接 Polygon.io/Cboe 期权链，填 `suggestedStrike/expiry/premium` |
| 回测 + 蒙特卡洛 | 自有引擎 | `lib/backtest.js`、`lib/marketdata.js`、`pages/backtest.js`、`/api/backtest.js` | ✅ 骨架 | P2：把 `generateMockCandles` 换成真实 K 线 |
| 本地 AI（WebGPU/Qwen） | 浏览器 WebGPU | `pages/ai.js`、`lib/ai.js` | ⚠️ 模拟推理 | P1：接 `@mlc-ai/web-llm` 真跑（见 §3） |
| 黑天鹅 / 尾部对冲 | 自有 + 宏观数据 | `lib/signals.js` `detectBlackSwan`、`pages/black-swan.js`、`lib/macro.js` | ✅ 骨架(demo) | P2：VIX/利差接真实源（CBOE VIX、FRED） |
| 定价五档 | Stripe | `pages/pricing.js`、`lib/stripe.js`、`components/PlanCta.js`、`pages/api/subscribe.js` | ✅ 已落地 | P3：`pricing.js` 的 CTA 已接 Stripe 订阅（月/年切换，见 §0d） |
| 任务系统（3 天体验） | Supabase + 邮件 | `pages/dashboard.js`（`TASKS` 硬编码） | ⚠️ 模拟 | P3：进度写 Supabase，完成即发邮件 |
| 投资书房（双语电子书） | R2 + Stripe | `pages/ebooks.js`、`pages/ebooks/[slug].js`、`lib/ebookStore.js`、`lib/r2.js` | ✅ 已落地(本次修双语PDF+安全bug+25本index.json) | ✅ 完成 |
| 策略市场 / 创作者分成 | Supabase + 审核 | `pages/strategies.js`、`pages/submit.js`、`pages/api/marketplace.js`、`lib/marketplace.js`、`supabase/marketplace.sql` | 🚧 可投(表单+端点+schema，待落库) | P4：审核后台 + 分润结算调度（接 `SUPABASE_SERVICE_ROLE_KEY` 即真落库） |
| 模拟交易 / 复制交易 | 券商 API | `pages/paper.js` | 🚧 仅页面 | P4（需券商牌照，见 §4） |
| 邮件 / Web Push 通知 | Supabase + Web Push | `public/sw.js`、`_app.js` 注册 | ⚠️ 已注册未发 | P3：接 Resend/Brevo 发 7 天序列 |
| 法律页（免责/条款/隐私） | 静态页 | `pages/terms.js`、`pages/privacy.js`、`components/Footer.js`(本次新增,已全站铺开) | ✅ 已落地 | ✅ 本次补上全站免责声明 |

---

## 3. 本地 AI 路线图（你的差异化护城河）

**现状**：`lib/ai.js` 是「模拟」（`setTimeout` 假响应），`pages/ai.js` 检测 `navigator.gpu` 但没真加载模型。手册要求「数据永不出本地、WebGPU 真跑」。

**目标代码路径（P1，可在浏览器真跑）**
1. `package.json` 加依赖：`@mlc-ai/web-llm`（Apache/MIT 兼容，符合手册「只用 Apache 2.0/MIT」红线）。
2. `lib/ai.js` 的 `loadLocalModel` 换成真加载：
   ```js
   import { Chat } from "@mlc-ai/web-llm";
   const chat = await Chat.create("Llama-3.2-1B-Instruct-q4f32_1-MLC", { webgpu: true });
   return { model: chat, device: "webgpu", mock: false };
   ```
   推理：`const out = await chat.completions(prompt, { temperature, max_tokens });`
3. 模型选型（消费级显卡/笔记本可跑，符合手册 7B 内）：`Llama-3.2-1B/3B`、`Qwen2.5-1.5B/3B`、`Phi-3-mini`。Mac（M 系列）用 WebGPU 即可；Win 需 Chrome 113+/Edge。
4. **隐私铁律**：`pages/ai.js` 的「云端降级」分支（WebGPU 不支持时）默认关闭或需用户显式勾选，否则违背「数据不出本地」卖点。
5. **幻觉控制（手册 §3）**：System Prompt 写死「仅依据提供的文档/行情回答，查不到就说不知道，严禁编造」；每条回答附数据来源链接（RAG 溯源）。

> 注意：`lib/ai.js` 注释已预留「生产环境接入 @mlc-ai/web-llm 或 ollama」，直接填即可。

---

## 4. 法律 / 合规 操作清单（你问的「怎么处理法律」）

> 手册 §4 核心：**先不做「代客理财/代下单/复制交易/托管资金」，只做「SaaS + 数据 + 教育 + 信号」= 路线 A（监管风险最低，VC 最爱）**。

### 4.1 现在就能做（零成本，已部分完成）
- ✅ **免责声明全站铺开**（本次已做）：`components/Footer.js` + 已接入 signals/backtest/black-swan/ai/dashboard/ebooks。
- ✅ **服务条款 + 隐私政策**已存在（`pages/terms.js` / `pages/privacy.js`，含金融合规、API 条款、创作者分成 50/30/20、责任限制 12 个月上限）。
- ✅ **不碰资金**：当前代码没有券商下单/托管，天然符合「不做代客理财」。
- 待补：`terms.js`/`privacy.js` 加「适用法律/注册地/争议管辖」具体条款；注册时勾选「已阅读免责声明」并写 Supabase 时间戳（留证）。

### 4.2 上线前必须做（建议找兼职律师审核，约 $500–2000 一次性）
1. **公司主体**：先注册一家公司（新加坡/美国/马来西亚任选，决定税务与争议管辖），`terms.js` 里的「平台所在地」要对应真实主体。
2. **数据源许可证**：手册 §4「数据源授权与二次分发限制」。当前用 Alpha Vantage/Yahoo（免费，注意其 ToS 限制二次分发/缓存/商用）。商用前需读各源 ToS，关键源买商用许可（如 Polygon.io 付费档，明确可二次分发/可商用）。
3. **AI 模型许可**：✅ 已选 Qwen/Llama/Phi，确认 Apache 2.0/MIT（手册 §3 红线：禁 NC/月活限制/禁衍生）。Llama 3 是社区许可（非严格 NC，但月活 >7 亿有附加条款，早期可忽略）。
4. **支付税务**：Stripe 已处理；面向多地区建议开启 Stripe Tax。
5. **7 天退款**：`pricing.js` 已写，需与 Stripe 退款政策一致。

### 4.3 扩张时才做（P4，需牌照）
- **复制交易 / 券商对接 / 托管资金**：手册 §4.11 明确「上线前须完成牌照申请 + KYC/AML」。US 需 RIA/Broker-Dealer，SG 需 CMSL，MY 需 ASM/Licence。**建议走路线 B**：你自己只做平台/数据/策略评估，**持牌机构**负责发 Token/执行，你收技术费 + 分成（监管风险最低）。
- **SOC2 / ISO27001**：手册 §5 规划项，规模化后做。

> 一句话法律策略：**你现在 = 路线 A（SaaS + 数据 + 教育），合法且低门槛；复制交易/托管 = 路线 C，等做大、有钱请法务再做。别在 MVP 碰牌照。**

---

## 5. 真实行情数据接入清单（手册「需要稳定金融数据 + 量化标准」）

| 数据 | 免费源（引流/MVP） | 付费源（商用/生产，需 ≥2 冗余） | 接入位置 |
|---|---|---|---|
| 日线 K 线 | Alpha Vantage(`lib/marketdata_real.js`已写)、Stooq、yfinance 代理 | Polygon.io、IEX | `lib/marketdata_real.js` `fetchRealCandles` |
| 实时/盘中 | Alpha Vantage 5min（免费 5 次/分） | Polygon.io WebSocket | 新增 `/api/marketdata` 走真实源 |
| 基本面 | Alpha Vantage `OVERVIEW` | Polygon.io / FMP | `lib/marketdata_real.js` `fetchFundamentals`（现为 mock） |
| 期权链 / IV Rank | 暂无免费稳定源 | Polygon.io Options、Cboe、OptionsDX | `lib/marketdata_real.js` `fetchOptionChain`（现为 mock） |
| 宏观（VIX/利差/实际利率） | CBOE VIX、FRED（免费，需免费 key） | — | `lib/macro.js` |

**MVP 最低成本路径**：① 注册 Alpha Vantage 免费 key（5 次/分，够 demo）→ 填 GitHub Secrets `ALPHA_VANTAGE_API_KEY`；② `lib/marketdata_real.js` 已有 `fetchFromAlphaVantage`，在 `/api/marketdata.js` 调用并加缓存（Edge 运行时 30s 超时，需缓存）；③ 免费版不够时上 Polygon.io Basic（$29/月）拿期权链 + IV Rank（PutSeller 核心数据）。

---

## 6. 下一步可执行清单（按优先级，今天就能开始）

### P1 — 本周（低风险、高价值）
- [x] **电子书双语 PDF + 安全 bug + 25 本 index.json**（✅ 完成，catalog 已对齐，见 §8「已解决」）。
- [x] **全站免责声明 Footer**（✅ 本次完成，构建已验证 EXIT=0）。
- [x] **本地 AI 真跑**（✅ 已落地，见 §0b/§3）：`npm i @mlc-ai/web-llm` → 改 `lib/ai.js` `loadLocalModel` 用 `Chat.create`（见 §3）。
- [ ] **接 Alpha Vantage 免费 key**：填 GitHub Secret，`/api/marketdata.js` 调 `fetchRealCandles` 并加缓存。

### P2 — 1–2 周
- [ ] `signals.js` 的 `DEMO_SIGNALS` 换成 `computeSignalScore` 真算（接上真实行情后）。
- [ ] 接 **Polygon.io** 期权链 + IV Rank → 填 `screenPutSignals` 的 `suggestedStrike/expiry/premium`。
- [ ] `backtest.js` 用真实 K 线替换 `generateMockCandles`。
- [ ] 黑天鹅接 **CBOE VIX / FRED** 真实值。

### P3 — 2–4 周
- [x] `pricing.js` CTA 接 **Stripe 订阅**（✅ 已落地，2026-11-16，见 §0d）：新增 `lib/stripe.js` 的 `PLAN_CATALOG` + `createSubscriptionSession`（Edge 兼容、动态 recurring 定价、免后台建产品）+ `pages/api/subscribe.js` + `lib/subscribeClient.js` + `components/PlanCta.js`（免费→/login、企业→/contact、付费档月/年切换→Stripe）。**并修复 `serializeStripeParams` 历史 latent bug**：递归返回已 join 的字符串再 `push(...)` 会把嵌套字段逐字符展开成畸形 body（曾影响 book 一次性结账，因 Stripe 未配置从未暴露，本次订阅测试触发后修复）。
- [ ] 任务系统进度写 **Supabase**，完成即发 **7 天邮件序列**（接 Resend/Brevo）。
- [ ] Web Push 真发（`public/sw.js` 已注册，补服务端订阅 + 推送）。

### P4 — 1–3 月（需法务/牌照）
- [ ] 策略市场上架 + 审核 + 分润结算（Supabase 表 + 审核流）。
- [ ] 复制交易 / 券商对接（**先做路线 B：合作持牌机构**，别自申请牌照）。

---

## 7. 本次已落地的改动（构建已验证 EXIT=0，待提交）

```
components/Footer.js            新增：全站免责声明页脚（双语）
pages/signals.js               +import Footer，页尾 <Footer/>
pages/backtest.js              同上
pages/black-swan.js            同上
pages/ai.js                    同上
pages/dashboard.js             同上
pages/ebooks.js                同上（<main> 后）
public/ebooks/index.json       重写为新 25 本目录（清下划线、字段对齐 lib/r2.js）
```
- 安全修复（此前已改）：`lib/ebookStore.js` `isFreeBook` 必须 `await`（否则跳过付费校验）。
- 双语下载：`api/download.js` 的 `keyFor` + `ebooks.js`/`[slug].js` 带 `lang`（`lang=zh` → `.cn.pdf`）。

---

## 8. ✅ 目录不一致告警 — 已解决（2026-11-16 审计）
> **审计结论**：五处 catalog 现已完全一致 —— `public/ebooks/index.json`(25) ==
> `lib/stripe.js BOOK_CATALOG`(25) == `preview/`(25) == `content/`(25 中英) == `files/`(25 双语)，
> **0 目录不一致、0 真占位**。早先「index.json 新 25 vs content 23、缺 2 本」的告警已消除
> （`global-fx-geopolitics` / `options-and-derivatives` 等现已补入 content/ 与 files/）。
> 仍待你做的（**非代码**）：把 25 本成品 `.pdf/.epub/.html` 放进 `private/ebooks/files/`
> 并同步 R2 双桶（`scripts/uploadR2.mjs` 的 `async` 缺失已于 2026-11-16 修复，`--dry` 可预演）。

<details><summary>📜 历史归档（2026-10-15，当时状态，已不适用）</summary>

**`public/ebooks/index.json` 现在是「新 25 本」catalog**（来自 `/Users/kendrick/投资电子书/`：`the-nature-of-money`…），但仓库其余部分仍是「旧 25 本」catalog：
- `lib/stripe.js` `BOOK_CATALOG` = 旧 slug（`rational-101`…）+ Stripe 产品 id（`paid-01..paid-25`）。
- `public/ebooks/preview/` + `private/ebooks/content/` = 旧 slug 文件（26 个）。
- `ebooks/[slug].js` `getStaticPaths` 用 `BOOK_CATALOG` → 只生成旧 26 个 slug 页面。

**后果（若当时直接 push 上线）**：
- 列表页 `/ebooks` 显示**新** 25 本（来自 index.json）；
- 点新书 → `/ebooks/the-nature-of-money` → **404**（不在 getStaticPaths）；
- 新书「购买」按钮 → `getBook(slug)` 返回 undefined → 抛 `Invalid book slug`；
- 旧 slug 详情页 meta 为空 → 空白页。

**当时的修复建议（锁步迁移，三选一并确认 Stripe 产品归属后再做）**：
- 方案①（推荐，新 catalog 为准）：把 `lib/stripe.js` `BOOK_CATALOG` 的 25 条 slug/标题改为新 slug，**保留原 Stripe 产品 id**（或重新在 Stripe 后台建 25 个产品并对齐 id）；同时把新 25 本的 `preview/*.md`、`preview/*.cn.md`、`content/*.md`、`content/*.cn.md`、`*.pdf`、`*.cn.pdf` 拷进 `public/ebooks/`（仅预览）与 `private/ebooks/`（全文/PDF），并同步上传到 R2 双桶。
- 方案②（回退，旧 catalog 为准）：把 `index.json` 改回旧 25 本 slug（与现有 stripe/preview/content 一致）。
- 方案③（双 catalog 并存）：不推荐，易乱。

> 当时因涉及 **Stripe 产品 id 归属**（商业决策）未擅自改动；审计确认 catalog 现已对齐，此告警解除。
</details>

<!-- 文档结束 -->
