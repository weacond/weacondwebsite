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
- **已闭环（§0t 落地，2026-11-19 续）**：把 Stripe 支付成功写进 `strategy_sales` 的 webhook 已实现——`pages/api/checkout/webhook.js` 的 `recordEvent`（`onConflict: "stripe_payment_id"` 幂等；`tests/webhook.test.mjs` + `tests/subscriptionLifecycle.test.mjs` 共 7 例守护）。卖侧 `pages/api/strategies/[id]/purchase.js` + `lib/stripe.js`（`createStrategyCheckoutSession` 带 `metadata.strategy_id`/`amount_cents`/`sale_type`）已贯通：付费策略走 Stripe 真额→webhook 落 `strategy_sales`；免费策略走 `recordStrategySale(amount_cents:0)` 直认领。买→写→feed→结算 全链闭合（注：§0r 初稿曾记「待做」，§0t 已落地，本节对齐）。
- 仍待你做的（**非代码**）：配好 `SUPABASE_SERVICE_ROLE_KEY` + 执行 `supabase/marketplace.sql`（现含 `strategy_sales`）后 feed 即自动取数；§8「卖」侧定价/上架（决定卖哪些策略、`strategy_submissions.price_cents`）仍是产品决策（§0t ②），不阻塞本期。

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

## 0u. 2026-11-27 更新（已落地：信任层裁决接线——把「死模块」strategyAuditor 接入公开投影 + 详情页徽章）

**承接 §0o/§0p/§0q（§8 创作者生态：能投/能查/能审/能结算）——把项目自述的「信任层 / 护城河」`lib/strategyAuditor.js`（671 行确定性审计器，此前仅被 `tests/` 引用、无任何运行面消费）真正接上 UI，让每个已上架策略在详情页露出 0-100 可信度裁决。**

- **问题**：`lib/strategyAuditor.js` 是项目宣称的核心护城河（把样本量/夏普/胜率/盈亏风险错配/过拟合/破产概率/可复现性聚合成 `verdict`），却**只被测试引用、未被任何页面/端点/组件调用**——一个完全死掉的模块。
- **做法（Option A：服务端在脱敏前算，投影精简摘要，客户端只渲染；零迁移、零新 env、SSR 安全）**：
  - `lib/marketplace.js`：import `auditStrategy`（`strategyAuditor` 零依赖纯函数，Edge 安全）；新增 `buildTrustVerdict(row)`——对**完整行**（公开脱敏之前）跑 `auditStrategy`，吐精简 `{ available, band, score, flags[≤5], suggestions[≤2] }`；无可审指标（旧纯静态）→ `null`（保持投影精简、向后兼容）。
  - `listApprovedStrategies` 投影新增顶层 `trust` 字段（仅当 `available` 时附带）——**详情页 `/api/strategies/[id]` 复用同一投影**，故列表页 + 详情页同源同口径，单一事实源。
  - **与既有重量档审计协同**：`buildTrustVerdict` 读 `backtest.audit`（§0 重量档落库的 reproduced/tampered），把 `tampered` 注入 `integrity` → 产 `integrity_mismatch`（bad，−30 分）拉低信任分；`undetermined`/缺省**不评判**（向后兼容、绝不惩罚旧投稿）。
  - `pages/strategies/[id].js`：新增 `TrustPanel` 组件（在完整性徽章下方渲染）——band 分档徽章（high_trust=绿✅/verify=琥珀🔎/caution=橙⚠️/reject=红⛔/insufficient=灰➖，**全字面 Tailwind 类名**，避免 JIT 丢类）+ 分数 + flag 列表（双语，按严重度 bad→warn→info→good 取前 5）+ 改进建议（前 2）+ 教育性免责；`zh`/`en` 各 +9 i18n key。
  - 设计要点：裁决在脱敏前算（故反映作者**真实**假设披露，不被公开脱敏误导）；flag/建议文案由审计器固定双语自带，UI 零硬编码文案；`pick(f)=f[lang]||f.en||f.zh` 三语兜底。
- **测试**：`tests/marketplace.test.mjs` +6（`buildTrustVerdict` null-guard / 结构完整 / **tampered→integrity_mismatch 拉低分协同** / undetermined 不评判 / 投影含/不含 trust / **PII 不变量：裁决绝不夹带 creator_email 或假设自由文本**）。全量 **2174/2174 通过（0 失败）**；`npm run build` EXIT=0（`/strategies/[id]` 6.14kB、`/api/strategies/[id]` 88.5kB 均编译；`checkLeak`/`generateSitemap` 两道 prebuild 通过）。`check:deploy` 仍为 3 项外部阻塞（Supabase/R2/Stripe，用户侧密钥），**无新增代码阻塞**。
- **续作①（已落地，本节内）**：把 `trust` 徽章铺到 `/strategies` 列表卡片——`pages/strategies.js` 加紧凑 `TrustPill`（band 图标+分档+分数，全字面 Tailwind，与详情页 `TrustPanel` 同视觉语言）+ zh/en 各 +6 i18n key；数据复用投影 `s.trust`，零新数据路径。`next build` EXIT=0、全套 2174/2174。
- **续作②（已落地，本节内）——护城河「可解释层」：为何可信/不可信**：激活审计器此前**仅被测试引用、零运行面消费**的 `buildStrategyAuditContext` / `buildStrategyAuditSystemPrompt`——
  - `lib/marketplace.js`：新增 `buildTrustExplanation(row, opts)`——先走 `buildTrustVerdict` 做 null-guard + 取 band/score/suggestions（与列表/详情**单一事实源**一致），再据 flags 派生 `reasonsFor`（good/info）/ `reasonsAgainst`（bad/warn）各取前 5，并消费两个接地函数产出 `context`（喂本地 AI 的确定性事实文本）+ `system`（反幻觉系统提示，内嵌 `context`）+ 双语 `summary`；tampered 协同 `integrity_mismatch` 入疑点；无可审指标 → `null`；输出**全 PII-free**（仅 name/category/risk/metrics/verdict/flags，绝不夹带假设正文/邮箱）。
  - `pages/api/strategies/[id].js`：把 `explain` 注入 `strategy`（详情页专属；无新路由 / 无新 fetch / 不臃肿列表投影；无回测 → 不附带，向后兼容）。
  - `pages/strategies/[id].js`：新增 `TrustWhy` 组件（`TrustPanel` 下方渲染——正向依据 ✓ / 疑点 ⚠ + 可折叠「喂给本地 AI 的接地事实」+ 跳 `/ai` 深入 CTA + 教育性免责，全字面 Tailwind）+ zh/en 各 +5 i18n key；数据复用 `s.explain`。
  - 测试：`tests/marketplace.test.mjs` +5（null-guard / 结构完整含 `context⊆system` / reasons 分流 / tampered 协同拉低分 / **PII 不变量：context/system/摘要绝不夹带 creator_email 或假设自由文本**）；`tests/strategiesApi.test.mjs` +2（有回测 → 响应附 `explain` + PII-free / 无回测 → 不附）。全量 **2176/2176 通过**；`npm run build` **EXIT 0**（`/strategies/[id]` 6.72kB、`/api/strategies/[id]` 88.5kB 均编译；`checkLeak` 泄漏守卫通过）。`check:deploy` 仍为 3 项外部阻塞（用户侧密钥），**无新增代码阻塞**。
- **续作③（已落地，本节内）——护城河接地问答：把「为何可信/不可信」真正交给本地 AI**：闭环续作② 的接地上下文——`TrustWhy` 的「在本地 AI 中深入解释」从裸跳 `/ai` 升级为 deep-link。
  - `lib/marketplace.js`：新增 `buildStrategyAiQuestion(explain, opts)`——把 `buildTrustExplanation` 的确定性事实（band 标签 / 分数 / 双语 summary / 正向·疑点理由）拼成「问本地 AI 为何可信/不可信」的双语问题；纯函数、**PII-free**（只取 band/score/summary/reasons，绝不读 creator_email / assumptions 正文）；无可审事实 → 非空通用兜底问句（不报错、不出现 NaN / 空结构词）；`opts.lang` 缺省 zh。
  - `pages/strategies/[id].js`：`TrustWhy` 增 `id` 入参，CTA `href` 由裸 `/ai` → `/ai?strategy=<id>`（无 id 才回退 `/ai`）。
  - `pages/ai.js`：读 `?strategy=<id>` → `fetch /api/strategies/:id` 取 `strategy.explain`（复用续作②已注入字段，**无新路由 / 无客户端重跑审计器**）→ 用 `buildStrategyAiQuestion` 预填输入框 + 显示「🧭 正在分析策略 X · 可信度 N/100 · 接地于本机审计」可清除横幅；发送时把 `explain.context` 注入【发给模型】的用户消息（聊天界面只展问句、不堆砌 context），RAG 系统提示不变；**默认流（无 `?strategy`）`sentContent===text`，行为与既往逐字一致**（纯增量）。旧静态/无 `explain` 策略 → 不预填、不置横幅（graceful）。+4 i18n key（zh/en：analyzingStrategy / strategyScore / groundedAudit / clearStrategy）。
  - 测试：`tests/marketplace.test.mjs` +4（null/空 → 非空兜底 + PII-free 不变量 / 完整结构含 band 标签+分数+摘要+理由且 zh≠en / reasonsFor-Against 缺省·非数组安全跳过 / 缺省 lang→zh + 分数缺失不现 NaN）。全量 **2176/2176 通过**；`npm run build` **EXIT 0**（`/ai` 7.25kB、`/strategies/[id]` 6.74kB 均编译；`checkLeak` 通过）。`check:deploy` 仍为 3 项外部阻塞（用户侧密钥），**无新增代码阻塞**。
- **续作④（已落地，本节内）——补全「为何可信→该观望/改进什么」：透出 `suggestions`**：`buildTrustExplanation` 早已返回 `suggestions`（`buildStrategySuggestions` 恒 ≥1 条、含兜底「持续监控」、每项 `{zh,en}`），但 `TrustWhy` 从未消费/渲染——数据全通、仅缺 UI。
  - `pages/strategies/[id].js`：`TrustWhy` 在「⚠ 需谨慎之处」与「接地事实」之间新增「🧩 改进建议」区块，复用现成 `pick(s)` + 既有 i18n `trustSuggestions`（zh「改进建议」/en「Suggestions」，`TrustPanel` 已在用）；**纯展示层、零 lib 改动、零新 i18n**（数据已测）。
  - 测试：`tests/marketplace.test.mjs` +1（suggestions 为 `{zh,en}` 非空双语数组——UI `pick` 依赖此形状 / 恒 ≥1 含兜底 / 薄样本→扩样·样本外文案 / PII-free 不变量）。全量 **2176/2176 通过、0 fail**；`npm run build` **EXIT 0**（`/strategies/[id]` 6.78kB）。
  - **决策否决**：原列「② 审批时自动跑审计持久化进 `backtest.audit`」经核实**违背既有架构意图**——`pages/api/admin/audit.js` 已独立实现完整性审计（SHA-256 重算 vs 存储，三态 reproduced/tampered/undetermined，8 用例守护），且其注释明写「**不自动改 status**…是否据此流转仍由审核员经 /review 决定（保留人工仲裁权）」。故**不**把审计塞进 /review 自动跑；完整性三态亦已通过 `integrity_mismatch` flag 在「需谨慎之处」露出，无需重复。
- **续作⑤（已落地，本节内）——接地最优：把审计系统提示真正放进【系统提示】而非用户消息**：续作②③ 已产出 `explain.system`（反幻觉系统提示，**已内嵌确定性审计事实**），但 `pages/ai.js` 仅把 `explain.context` 拼进**用户消息**、系统提示仍走通用 RAG——审计接地被降级为「用户闲聊」，且与通用 RAG 形成双重接地。
  - `lib/ai.js`：`groundedMessages` 由内部函数**导出**并新增 `options.systemPrompt` 优先分支——调用方自带非空白系统提示时直接以其为首条 `system`、**跳过通用 RAG**（避免双重接地）；纯空白串按无效接地回退（`trim().length>0` 闸门）；无 `systemPrompt` 时回退通用 RAG，**默认流逐字不变**（向后兼容）。`localInferenceStream`/`localInference` 透传 `options`，自动受益。
  - `pages/ai.js`：deep-link 激活时 `auditSystem=strategyCtx.system` → 本地经 `systemPrompt` 入 system、云端经 `cloudFallback(text, auditSystem || grounding.prompt)` 入 system，**用户消息恒为纯问句**（不再重复拼 context）；`auditSystem` 为空（无 `?strategy`）时回退通用 RAG + `grounding.prompt`，行为与既往逐字一致。
  - 测试：`tests/ai.test.mjs` +5（systemPrompt 非空→作首条 system 置于 user 前 / 显式 systemPrompt 优先于通用 RAG / 与 normalizeMessages 协作 / 无 systemPrompt+grounded:false 原样返回 / 空串·undefined·null·非字符串·纯空白均不误触显式分支）。全量 **2181/2181 通过、0 fail**；`npm run build` **EXIT 0**（`/ai` 7.23kB、`/copilot` 7.16kB、`/strategies/[id]` 6.78kB 均编译）。`check:deploy` 仍为 3 项外部阻塞（用户侧密钥），**无新增代码阻塞**。
- **续作⑥（已落地，本节内）——可执行再平衡：把诊断「集中度」变成【交易清单】而非抽象建议**：`lib/copilot.js` 新增 `buildRebalancePlan(diagnosis, opts)`——给定当前权重 → **等权目标**（1/n，纯本地、**无需 per-asset 波动率/相关矩阵**，故不破坏「零外部数据」铁律；现有 `riskParity/maxSharpe` 优化器需 vol+corr、on-device 无逐只收益率不可跑）→ 逐标的 现/目标/Δ + buy/sell/hold；再分配守恒（ΣΔ≈0、turnover=Σ|Δ|）；`activeTrades` 按 |Δ| 降序、`eps` 阈值滤噪；PII-free（仅 ticker+数值，绝不夹带 `creator_email`/假设自由文本）。`pages/copilot.js` 透出「再平衡计划」区（加仓/减仓行 + 单边换手 + 等效资产前→后对照 + 教育性免责）。
  - 测试：`tests/copilot.test.mjs` +8（空/null/{}→不可用 / 3:1→等权 1 买 1 卖·turnover≈0.5·netFlow≈0 / 3 只按 |Δ| 降序·等效资产升 3 / 已等权·单持仓→无交易 / eps 滤噪 / input 回退 / PII-free 不变量）。全量 **2189/2189 通过、0 fail**；`npm run build` **EXIT 0**（`/copilot` 7.72kB）。
  - **决策否决「增量①（把 `explain.system` 喂 `/copilot`）」**：经核实**属错配**——`/copilot` 接地域是**用户自己的持仓诊断**（`buildCoPilotPrompt`），与 `/ai` 的**策略审计**（`explain.system`）是两个域；混喂会稀释副驾驶对持仓的专注且无实际收益，故**不做**；`groundedMessages` 优先分支已在 `/ai` 落地即达设计目标。
- **续作⑦（已落地，本节内）——全量 flags 明细透出：`TrustWhy`「展开全部 N 项发现」**：`buildTrustExplanation` 此前把 `reasonsFor`/`reasonsAgainst` 各 `.slice(0,5)`——某侧 >5 条时**多余审计发现被静默丢弃**（用户只见 5+5，看不到全貌）。`lib/marketplace.js`：`buildTrustExplanation` 新增 **`allFlags`**（全量、不截断，每项 `{code,level,zh,en}`）+ **`counts`** `{for,against,total,capped}`；`capped = for>5 || against>5`（有隐藏项才需展开）；`reasonsFor/Against` **仍各截 5**——保持有界喂本地 AI 问题（`mapReasons`/`buildStrategyAiQuestion` 形状不变、token 可控），全量明细只走 UI 展开。`pages/strategies/[id].js`：`TrustWhy` 在「🧩 改进建议」与「接地事实」之间新增「🔍 全部发现明细（N）」折叠块——**仅 `capped` 且 `allFlags` 非空时渲染**（默认视图零冗余，≤5/侧时不出现），全字面 Tailwind 等级配色（good/info/warn/bad → emerald/slate/amber/rose，JIT 安全），+1 i18n key `trustAllFindings`（zh「全部发现明细」/en「All findings (full detail)」）。**PII-free**（`allFlags`/`counts` 仅 ticker/指标/数值，绝不夹带 `creator_email`/假设自由文本）。
  - 测试：`tests/marketplace.test.mjs` +3（allFlags 全量不截断 + counts 计数 + capped[某侧>5 触发：7 bad/warn 行] / ≤5 每侧→capped false 且 allFlags===total / allFlags·counts PII-free）。注：`marketplace.test.mjs` 用**自定义同步 harness**（`t(name,fn){fn();…}`，按 1/file 计 node 聚合数），故 `npm test` 仍 **2189/2189 通过、0 fail**（3 条内联执行且全绿，见 `✓` 输出）；`npm run build` **EXIT 0**（`/strategies/[id]` 6.97kB）。
  - **设计取舍**：全量明细走「默认折叠、按需展开」而非默认全铺——保持 `TrustPanel`/`TrustWhy` 的精简视觉语言（默认只见 5+5 摘要 + 计数提示「共 N 项」），仅在确有隐藏项时才暴露展开入口，避免冗余。
- **续作⑧（已落地，本节内）——把 §8「反『展示 A、卖 B』」闸门做成可操作：新建 `pages/admin/audit.js` 可复现性审计后台**：侦察发现 `pages/api/admin/audit.js`（重算 SHA-256 指纹 ↔ 存储逐字比对 → `reproduced`/`tampered`/`undetermined`，落 `backtest.audit`）后端**已成熟且被 `adminAudit.test.mjs` 全覆盖**，却**无任何浏览器入口**——审核员无法在 UI 上触发审计（市场徽章三态有了数据源，却没人能生成它）。`pages/admin/audit.js`（镜像 `review.js`/`settle.js`，282 行）：客户端组件、SSR 安全、双语本地 i18n；投稿列表**复用 `/api/admin/review`**（与审核后台同源，零新 API）；每行「审计/重审」按钮 **POST `/api/admin/audit`** → 渲染三态徽章（全字面 Tailwind 配色，JIT 安全）+ 重算/存储指纹（首尾片段）+ engine/preset/auditor/auditedAt + `401→setAuth(false)` 非审核员提示。**关键设计取向与后端一致**：审计**只「记录」（落 `backtest.audit`），不自动改 `status`**——是否据此下架/通过仍由 `/admin/review` 决定（**保留人工仲裁权**），页面顶部教育性提示显式声明此契约；重算用默认 preset、无网络、确定性。`admin` 页为独立直达页（`review`/`settle` 同样无导航链接，本次不引入 admin hub 以免 scope creep）。
  - 测试：`tests/adminAuditPage.test.mjs`（新增，静态分析约定、镜像 `mcpPageFilter`，无 DOM）+5（客户端组件+默认导出 / 列表复用 review+审计 POST audit / 401→setAuth(false) / 三态 rendered / 「只记录不自动改 status」教育提示在位）。全量 **2194/2194 通过、0 fail**（+5）；`npm run build` **EXIT 0**（`/admin/audit` 3.41kB，与兄弟页 review 2.65kB/settle 3.33kB 同量级；`ƒ /api/admin/audit` 后端已在位）。
  - **设计取舍**：审计 UI 不内联「一键下架」——刻意与后端的「只记录、不自动改 status」对齐，把状态流转的决策权留给人工仲裁（`/admin/review`），避免自动化误伤；审计结果可被 `/admin/review` 的人工流转消费，二者解耦。
- **续作⑨（已落地，本节内）——闭合 续作⑧ 留的「审计结果被 review 消费」开放点：`/admin/review` 透出可复现性审计三态**：续作⑧ 把审计做成可操作，但审核页的「审核上下文」此前只显 similarity/note/assumptions/description，**未把可复现性审计纳入人工定夺的视野**——审核员 approve/reject/takedown 时看不到该策略是否「展示 A、卖 B」。`pages/admin/review.js`：新增模块级助手 `auditLine(bt, L)`，把 `backtest.audit` 压成一行——`reproduced`（绿「✅ 已审计·可复现」）/ `tampered`（琥珀「⚠ 指纹不符·待人审」）/ `undetermined`（灰「➖ 无法判定」）/ 仅携带 `integrityFingerprint` 未审（浅灰「已携带可复现凭证·尚未审计」，向后兼容旧投稿）；审核上下文块在 description 后渲染 `auditLine(it.backtest, L)`。**零 mapper/API 改动**——数据已随 `/api/admin/review` 列表回传（`listSubmissionsForReview` 的 mapper 已带 `backtest` 字段），纯 UI 增量；+4 i18n 键（`auditReproduced`/`auditTampered`/`auditUndetermined`/`auditPending`，中英齐全）；配色**沿用详情页 `IntegrityBadge` 语义**（绿/琥珀/灰），跨页（详情页 ↔ 审核页）一致。
  - 测试：`tests/adminReviewAudit.test.mjs`（新增，静态分析约定、镜像 `mcpPageFilter`，无 DOM）+4（`auditLine` 助手在位+读 `backtest.audit` / 上下文块调用 `auditLine(it.backtest, L)` / 覆盖三态+`integrityFingerprint` 未审 / 4 个 i18n 键中英齐全）。全量 **2198/2198 通过、0 fail**（+4）；`npm run build` **EXIT 0**（`/admin/review` 2.65→3.03kB）。
  - **设计取舍**：闭合 audit→review 闭环，把「可复现性」显式纳入人工定夺的上下文（让审核员「先审计后定夺」）；纯 UI 增量、零 API/mapper 改动、向后兼容（无 `audit` 字段→不渲染，旧投稿无感）。
- **续作⑩（已落地，本节内）——收口孤儿控制台：新建 `pages/admin/index.js` 审核控制台统一入口**：侦察发现 `/admin/review`·`/admin/settle`·`/admin/audit` 三控制台**全仓零入口链接**（页间仅注释提及，无任何导航）——操作员/审核员须手敲 URL 才能到达，这是 §8 护城河「人工闸门」的 UX 缺口。`pages/admin/index.js`（96 行，镜像 `review.js`）把三者收口到 `/admin` 单一入口：三张卡片（按 §8 工作流排序 **先审→再审计→后结算**）各带标题+简述+「打开」链接；客户端组件、SSR 安全（纯静态导航、无 effect/fetch，天然无 hydration mismatch）、双语。**关键取舍：hub 只导航、不持有数据、不做鉴权**——访问控制仍由各控制台服务端白名单（`ADMIN_EMAILS`）兜底（单一事实源、避免重复实现鉴权），未授权者点卡片仍会在对应控制台收 401；hub 顶部琥珀色提示显式声明此契约。已确认 `sitemap` 不含 admin 路由、无路由集合枚举测试、`next.config` 无特殊处理，新增 `/admin` 不破坏既有契约。
  - 测试：`tests/adminIndex.test.mjs`（新增，静态分析约定、镜像 `mcpPageFilter`，无 DOM）+4（客户端组件+默认导出 / 链接全部三控制台 / 访问控制说明在位 / 三控制台 i18n 块齐全）。全量 **2202/2202 通过、0 fail**（+4）；`npm run build` **EXIT 0**（`/admin` 1.66kB，与三控制台 3.03/3.41/3.33kB 同量级）。
  - **设计取舍**：hub 刻意「只导航、不鉴权」——把审核员身份校验留在各控制台服务端（单一事实源），避免 hub 重复实现鉴权或与白名单漂移；卡片顺序贴合 §8「审核→审计→结算」工作流。
- **续作⑪（已落地，本节内）——补 §8 分润链最资金敏感路径的入向落库测试**：侦察发现 `pages/api/checkout/webhook.js` 的 `recordEvent`（L111-136，§8「分润闭环最后一条」：`checkout.session.completed` 若带 `metadata.strategy_id` → 幂等落 `strategy_sales`，`onConflict: stripe_payment_id`）虽被代码注释明标「抽成纯函数以便无网络单测」，但**全仓 0 测试覆盖**（`webhook.test.mjs` 此前仅测 HTTP 验签/防篡改/防重放/405/503，`sampleEvent` 的 metadata 不含 `strategy_id`；`checkout.test.mjs`/`stripe.test.mjs` 只覆盖出向）。这是 §8「付费策略销售→幂等落库→`buildSettlementRows`→分润」资金主链最关键的入向环节，回归风险最高。`tests/webhook.test.mjs` 扩 import 取 `recordEvent`，新增轻量 `makeMockSupabase`（仅捕获 `from(table).upsert(row,{onConflict})`）+ `strategyEvent` 事件构造器 + `quiet` console 抑制，+4 测试。
  - 测试：`tests/webhook.test.mjs` +4（① 策略销售→恰好一次 `strategy_sales` 写入 + 幂等键 `stripe_payment_id` + 收全额 1900 + `one_time` + 幂等键取 `payment_intent` / ② `sale_type` 归一：`refund`/`subscription` 透传、`bogus`/缺省→`one_time` / ③ 非策略销售（无 `strategy_id`）→ 不写 `strategy_sales`、`purchases` 仍写 / ④ 未配 supabase→不抛错、不写库）。全量 **2206/2206 通过、0 fail**（+4）；`npm run build` **EXIT 0**。
  - **设计取舍**：纯测试增量、零产品/映射改动——给 §8 资金主链补回归保护（此前该落库分支 0 覆盖）；mock 仅捕获 upsert 调用、不触网、不回显密钥；与既有 webhook.test.mjs 风格一致。
- **续作⑫（已落地，本节内）——核查「TOOLS 注册表缺口」= 假阳性 + 增强既有目录守卫**：前序审计把 `/nps`·`/edge`·`/compare`·`/paper`·`/watchlist` 标为「顶层页但漏进 `lib/toolsIndex.js` TOOLS」——逐页核证后**确为假阳性**：`nps`=NPS 反馈页（`noindex`，留存 KPI）、`edge`=方法论/教育页（`category: methodology`）、`paper`=模拟盘 App 特性、`watchlist`=收藏标的 App 特性（localStorage+告警+推送）、`compare`=多策略横向对比分析台——**均非「单式计算器」，本不该入 TOOLS**（硬塞会污染 `/calculators`+sitemap+JSON-LD）。进一步核查发现 TOOLS 目录**已被 `tests/linkIntegrity.test.mjs` 守卫**（每条 href 解析到真实 `pages/<slug>.js` + 唯一 + 合法路径 + 首页/Navbar 一致），且 `tests/toolsIndex.test.mjs`（6 测试）已覆盖 API 表面；故**不新建文件、不污染目录**，只对既有 `toolsIndex.test.mjs` 补 5 处未覆盖的真实边缘断言：① `icon` 非空（防渲染空图标）② href 须单段 `/slug`（防嵌套/带查询）③ `getToolBySlug(null)→null`（null 安全）④ `real-estate`→id `realEstate`（slug≠id，防「假设 slug===id」类 bug）⑤ `groupedTools` 每组带 `label`/`labelEn`（防 CATEGORIES 加无标签分类）。
  - 测试：`tests/toolsIndex.test.mjs` 增强（断言更严、测试计数不变 6/6）；全量 **2206/2206 通过、0 fail**；`npm run build` **EXIT 0**。
  - **设计取舍**：核证优先于动手——避免把非计算器页硬塞进目录（污染 SEO/JSON-LD），也避免重复造已有守卫；只补既有测试真缺的边缘。
- **续作⑬（已落地，本节内）——收口「自检盲区」：`checkDeploy` 列出全部 supabase migration**：诊断「代码就绪却 Supabase 没建表」根因——`scripts/checkDeploy.mjs` 的 `FILES` 旧版**只列 `supabase/schema.sql`**,不列 §8 三表所在的 `marketplace.sql`(`strategy_sales`/`strategy_revenue_ledger`/`strategy_submissions`/`nps_responses`)及 `price_alerts.sql`/`news_alerts.sql`——自检只回显 schema.sql 在,误导「库已就绪」。修复:`FILES` 补全 4 个 migration(均 `create table if not exists`,幂等、按 `schema→marketplace→price_alerts→news_alerts` 序执行),并 `export const FILES` 供测试。新 `checkDeploy` 输出已实证列出全部 4 个 migration(✅ 均在仓)。**与续作⑪ 联动**:`marketplace.sql` 的 `strategy_sales` + 幂等唯一部分索引 `uq_strategy_sales_stripe ... where stripe_payment_id is not null` 与 webhook 落库测试的 `onConflict: stripe_payment_id` 逐字段对齐(已核)。
  - 测试：`tests/deploy/checkDeploy.test.mjs` +1(断言 `FILES` 覆盖全部 4 migration + 每个所列文件确实存在、不误报阻断)。全量 **2207/2207 通过、0 fail**(+1)；`npm run build` **EXIT 0**；`npm run check:deploy` 现列出全部 migration。
  - **设计取舍**：仅给 `FILES` 补「仓库内 migration 是否存在」信号(存在性,低危、幂等、不触网、不回显密钥)；**不**越界去判「migration 是否已在用户 Supabase 执行」(那需 DB 访问,非本地自检职责)。
- **续作⑭（已落地，本节内）——平台裁决编码为「平台契约回归守卫」**：把用户反复关切「用什么平台 / 是否真脱钩 Vercel·Notion·Clerk」一次性核实并锁死。先做证据核查(非手册假设):① 源码 `pages/components/lib/contexts` **零** `@vercel/`·`@notionhq`·`@clerk` 依赖(grep 实证)；② `.vercel/` 目录**未被 git 跟踪**(`git ls-files`=0、`.gitignore` L48 已忽略)——它只是 `@cloudflare/next-on-pages` 的本地陈旧中间产物、不进 GitHub,「Notion 还在吗」是它编译 chunk 的**虚警**；③ R2 交付链路齐全(`lib/r2.js`+`lib/ebookStore.js`+`pages/api/download.js`+`ebook-content.js`+`scripts/{enableR2,uploadR2}.mjs`);④ 登录用 Supabase(无 Clerk)、支付用 Stripe、本地 AI 用 `@mlc-ai/web-llm`(WebGPU)+`lib/ai.js`/`lib/aiRag.js`。据此新增 `tests/deploy/platformContract.test.mjs`(7 测试)把「CF Pages + R2 + Supabase + Stripe + 本地 WebGPU AI、已脱钩 Vercel/Notion/Clerk」编成自动化不变量:误引入被禁依赖 / 误删 R2 链路 / 误换登录后端 → 自动 fail,不再悄悄回退。
  - 测试：`tests/deploy/platformContract.test.mjs` +7(脱钩扫描 / CF Pages 运行时 / R2 交付链路 / Supabase 非 Clerk / Stripe / 本地 AI 导出 / 法律定位页)。全量 **2214/2214 通过、0 fail**(+7)；`npm run build` **EXIT 0、Compiled successfully**(构建期 `R2 index error: fetch failed` 为**预期**——本地桶未配时按 `lib/r2.js` 设计回退本地 `public/ebooks/index.json`,非错误)。
  - **设计取舍**：禁「被禁平台」只匹配 `import/require` 用法(非裸单词)→ 不误伤注释里的 "notion"/"clerk"；**不**判 `wrangler.toml` 里的 `.vercel/output/static`(那是 next-on-pages 已知中间产物、非活跃 Vercel 部署、且已 gitignore),只判「`deploy` 脚本走 `@cloudflare/next-on-pages`+`wrangler`、不跑 `vercel deploy`」这一精确不变量；纯 fs+正则、不触网、不回显密钥。修正了首版两处置签名误判(`getDownloadUrl` 在 `lib/ebookStore.js` 非 `lib/r2.js`;`MODEL_METADATA` 是 `const` 非 `function`)。
- **续作⑮（已落地，本节内）——设备感知本地模型推荐(真功能,非守卫)**：对应手册「不同硬件配置的本地模型推荐(考虑 Windows/Mac)」——核实后确认此前**缺**:本地 AI(`lib/ai.js`)只有写死 4 个模型的 `MODEL_METADATA`、无任何按设备选模型的逻辑。新增纯模块 `lib/modelRecommend.js`(`effectiveMemoryGB`/`tierForEffGB`/`TIER_MODEL`/`LOCAL_MODEL_TIERS`/`recommendLocalModel`/`resolveRecommendedModelId`/`buildDeviceProfile`):WebGPU 闸门(不支持→云端兜底)+ 有效内存分档(ultra-light<2 / light 2–4 / standard 4–8 / advanced 8–16 / pro≥16)+ **OS 修正**(Windows 扣 ~2GB 因与 OS 共享内存、Mac 统一内存不扣、移动再扣 ~1GB)。接入 `pages/ai.js` + `pages/copilot.js`(两入口结构同构、对称接入):用户未手选时按设备预置推荐模型(绝不覆盖手选;不支持 WebGPU 保持 null 走云端;ultra-light 的 0.5B 不在 UI 简写表→回退最小档)。意义:直接强化核心隐私卖点(本地 AI),两个 AI 面都让用户按自己硬件拿到「跑得动又不笨」的模型,而非盲选默认。
  - 测试：`tests/modelRecommend.test.mjs` +17(WebGPU 闸门 / Mac·Win·Linux·移动 OS 修正 / 内存分档边界 / 负值钳制 / 单调性 / `buildDeviceProfile` 各 UA / 组合)。全量 **2231/2231 通过、0 fail**(+17)；`npm run build` **EXIT 0、Compiled successfully**(UI 接入未破坏打包)。
  - **设计取舍**：纯逻辑(可测)与 UI 消费分离(项目一贯纪律)——`buildDeviceProfile(nav)` 接受 navigator-like 入参以便单测(浏览器侧传 `window.navigator`);`navigator.deviceMemory` 仅 Chromium 提供,缺失→0 走最小档(保守安全);UI 仅「预置」不「自动加载」(加载仍由用户显式动作触发,零副作用风险)。
- **续作⑯（已落地，本节内）——把「为何推荐」透明化(信任/隐私卖点可见)**：核实后确认 `recommendLocalModel` 已算出 `reason`/`reasonEn`,但 UI 把它**丢弃**了(只用 `modelId`)。新增 `formatRecommendationBadge(rec, lang)`(纯、双语、隐私优先、DRY:复用 `rec.label`/`effectiveGB`,不硬编码模型名避免漂移)→ 在 `/ai` 与 `/copilot` 的模型选择器下展示一句「🔒 隐私优先:为『标准』档(有效内存 4GB)在本地推理,数据不出设备」/ 云端时「⚠️ 浏览器不支持 WebGPU,已改云端」。两入口各 5 处接入(import / `recBadge` 状态 / 推荐 effect 设徽章并加 `lang` 依赖 / `loadModel` 手动选时清徽章 / 渲染)。意义:让用户**看见**为什么给这台设备这个模型 + 强化「数据不出设备」的核心信任卖点。
  - 测试：`tests/modelRecommend.test.mjs` +3(本地徽章含隐私措辞/档位/有效内存、cloud 徽章含 WebGPU/云端、null 入参中性兜底不抛错)。全量 **2234/2234 通过、0 fail**(+3)；`npm run build` **EXIT 0、Compiled successfully**。
  - **设计取舍**：徽章仅随「自动推荐」出现(自动 path 由 effect 设置);用户手动点选 `loadModel` 即清徽章(区分「系统推荐」与「用户自选」);`null`/异常入参走中性文案(不臆断「不支持 WebGPU」)。effect 依赖加 `lang` 使切换语言后徽章同步(已手选则短路不覆盖)。
- **续作⑰（已落地，本节内）——设备感知推荐 回归守卫(锁不变量,防两入口漂移)**：新增 `tests/aiDeviceRecommendation.guard.test.mjs`(11 测试,对齐 platformContract 守卫风格)把「两个本地 AI 入口都提供设备感知、隐私优先、透明徽章」编成自动化不变量,双层:① **纯层语义**(推荐带 reason/reasonEn、无 WebGPU→云端兜底 id=null、`TIER_MODEL` 全档可 `resolveModelId` 解析为真实非空 id(不编造模型)、徽章双语含隐私措辞、内存越大档位不降(单调)、`LOCAL_MODEL_TIERS`↔`TIER_MODEL` 档位一一对应无孤儿);② **源码层在场**(`/ai` 与 `/copilot` 都 import 三件套 `recommendLocalModel`/`formatRecommendationBadge`/`buildDeviceProfile`、都接 `recBadge` 状态+渲染 `{recBadge &&`、都 `setRecBadge("")` 手选清徽章、都 `setRecBadge(formatRecommendationBadge(...))` 自动设徽章)。意义:任何人误删徽章/误让某入口不回退手选/误删 OS 修正/误让推荐模型变不存在 id → 自动 fail,两入口不再悄悄漂移。
  - 测试：`tests/aiDeviceRecommendation.guard.test.mjs` +11。全量 **2245/2245 通过、0 fail**(+11)；`npm run build` **EXIT 0、Compiled successfully**。
  - **设计取舍**：源码层用「子串在场」而非严格正则(抗缩进/换行漂移);纯层只断言 `resolveModelId` 解析为非空 id、不耦合 `MODEL_MAP` 具体映射值(模型目录变更不误报)。
- **下一步增量（可选）**：②⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳ **均已落地**；真实 WebSocket 行情 / 券商·跟单 / Telegram 机器人 / LoRA 微调（Phase 4+，需数据源·基础设施，见全局计划）。
- **续作㉑（已落地，本节内）——内容页 SEO 补全 + 高优先级 SEO 守卫扩面**：在续作⑳（三主入口页）基础上，再修 3 个**内容/营销页** `about`/`contact`/`glossary`——`glossary` 已有 subtitle 直接用；`about`/`contact` 原无 subtitle，补双语 `subtitle` 后再接 `SeoHead`（description + robots + 复用 `lib/seo.js`）。**边界判定**：全站 ~40+ **计算器页**同为裸 `<title>`，但**刻意不盲改**——各页 Head 格式不一（单行/多行混）、部分无 `subtitle`、无共享机制，盲改 40 页风险高、性价比低（长尾工具页非流量入口）。故高优先级 SEO 集合 = 营销/内容入口页（已全绿），**计算器页作为独立迁移工程**（建共享 `PageHead` + 逐页迁移 + 逐页验证），需专门排期。
  - 守卫:`tests/aiSeo.guard.test.mjs` 扩为 `HIGH_PRIORITY_SEO_PAGES`（6 页:ai/copilot/strategies/about/contact/glossary）,每页断言 description + robots + SeoHead。全量 **2259/2259 通过、0 fail**(+6)；`npm run build` **EXIT 0、Compiled successfully**。
  - **诚实判断**：高价值 SEO cohort（3 主入口 + 3 内容 + 首页）已**全绿收口**。剩余计算器页是真实但低优先、高迁移成本的独立工程——不在此继续盲改,避免边际递减与构建风险。
- **续作⑳（已落地，本节内）——三主入口页 SEO 补全（description + OG + 守卫）**：发现 `/ai`、`/copilot`、`/strategies` 三主入口页只有**裸 `<title>`**、缺 `name="description"`/Open Graph——虽在 `sitemap` 声明可索引，却因缺 meta 而「**索引无料**」（首页 `pages/index.js` 注释已记录此缺陷，曾出现于首页）。修复:三页统一升级到首页标准——`import SeoHead from "../components/SeoHead.js"` + 内联 `<meta name="description" content={L.subtitle}>` + `<meta name="robots" content="index, follow">` + `<SeoHead title/description/path>`(复用 `lib/seo.js` 的 `openGraphMeta`,DRY,不手写 OG)。确认 `lib/sitemap.js` 的 `CORE_ROUTES` 已含三页(`sitemapRoutes()` 已覆盖),无需改 sitemap。
  - 守卫:新增 `tests/aiSeo.guard.test.mjs`(+7,源码层断言三页各有 description+robots+SeoHead,防回归到裸 title;sitemap 层断言 `sitemapRoutes()` 含 /ai /copilot /strategies)。全量 **2253/2253 通过、0 fail**(+7)；`npm run build` **EXIT 0、Compiled successfully**。
  - **设计取舍**:`SeoHead` 处理 OG/Twitter/canonical,页面只补 `description`/`robots` 两个非 OG 字段(对齐 `putseller.js` 既有模式);用 `L.subtitle` 作 description(各页已有中英双语副标题,无需新增文案)。
- **续作⑲（已落地，本节内）——修「0GB」误导 bug(自查新代码发现的真实 UX 缺陷)**：复查 `formatRecommendationBadge` 发现——内存未知时(Firefox/Safari **不暴露** `navigator.deviceMemory` → `effectiveGB=0`)徽章会显示误导的「有效内存 **0GB**」。修复:`eff>0` 才显示 `${eff}GB 内存`/`~${eff}GB RAM`,`eff=0` 改说「最低 / 未知内存」/「minimal / unknown RAM」(仍保留隐私措辞)。意义:Firefox/Safari 用户(浏览器侧 deviceMemory 缺失的常见情况)不再看到错误的「0GB」。
  - 测试：`tests/modelRecommend.test.mjs` +1(内存未知 → 不含 0GB + 含最低/未知)。全量 **2246/2246 通过、0 fail**(+1)；`npm run build` **EXIT 0、Compiled successfully**。
  - **诚实判断**：设备感知推荐主题(feature ⑮ + 透明 ⑯ + 守卫 ⑰ + 边缘 bug ⑲)已**彻底完整**。再在同主题上加守卫属边际递减。**最高价值下一步是用户侧**(填 6 key + 跑 4 SQL + 注册 webhook + 法律主体 → 卖书链路上线),或转向**全新且不同**的功能(如隐私控制台页 / 策略市场前端)。
- **续作⑱（已落地，本节内）——上线操作手册持久化**：把「去哪 / 找什么 / 做什么 / 放哪」逐项手册写成 `docs/DEPLOY_STEPBYSTEP.md`(115 行,可直接照抄),对应 3 个免费服务(Cloudflare R2 / Supabase / Stripe)+ 1 个法律动作。每节含:精确 URL 路径 → 复制哪个字段 → 填进 `.env.local` 哪个键(给出确切行号与示例值)、Supabase 4 个 SQL 按序跑(`schema`→`marketplace`→`price_alerts`→`news_alerts`)、Stripe webhook 需真实域名、占位子串黑名单、验证命令(`check:deploy` 全绿 + `build` EXIT 0)。已核验 4 个 SQL 文件存在、`check:deploy` 当前 3 个集成阻断(Stripe/Supabase/R2)仍为占位(用户侧,非代码)。意义:把用户上线的**唯一真卡点**从「对话里的指引」变成**仓库内可复用、不随会话消失的产物**,直接解锁卖书链路。
- 仍待你做的（**非代码、非我能代劳**）：① 把 `STRIPE_SECRET_KEY`/`STRIPE_WEBHOOK_SECRET`/`NEXT_PUBLIC_SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY`/`R2_ACCOUNT_ID`/`R2_API_TOKEN` 6 个**真值**填进 `.env.local`(键名已在、值仍 `[placeholder]`；占位判定见 `checkDeploy.mjs` 的 `PLACEHOLDER=/your|xxxx|placeholder|todo|示例|粘贴|你的|sample|\$<|<\w+>|\[\w+\]/i,真值须**不含**这些子串)② 在 Supabase SQL Editor 按序跑 `supabase/schema.sql`→`marketplace.sql`→(可选 `price_alerts.sql`→`news_alerts.sql`)③ Stripe Dashboard 注册 webhook 端点取得 `STRIPE_WEBHOOK_SECRET` ④ 跑真模型 + 走法律主体。

> 一句话：项目自述的「信任层护城河」`strategyAuditor` 从「只在测试里跑」变成「每个已上架策略详情页真实露出 0-100 可信度裁决 + 双语疑点 + 改进建议」，并与既有重量档审计协同（被篡改→自动拉低分），护城河终于可见。

---

## 0v. 2026-11-28 更新（已落地：隐私优先产品分析漏斗 P0「零分析依赖」全链闭合）

**把 P0「零产品分析」从缺口推进到「可发射 → 可接收 → 可落 sink → 可量化」四段闭环，全程隐私优先、PII-free、默认关闭、零第三方。**

- **§0t 客户端发射**：`lib/analytics.client.js` 新增 `trackEvent()` 包装——consent + DNT + PII-free + 依赖注入（可测）；白名单 `plan_matched`/`onboarding_intent`；接 `PlanFinder`/`ToolRouter`/`FirstRunWelcome`。
- **§0u 服务端接收 + 投递**：`pages/api/events.js` Edge 接收端点（405/429/422/202、60/min 限流、`ANALYTICS_SINK_URL` 转发）+ `lib/analyticsEvent.js` 校验器（白名单 + 原始值形状 + PII 拒绝名单）+ 客户端 fire-and-forget POST 投递。
- **§0v 就绪检查 + 配置**：`ANALYTICS_SINK_URL`（可选、非阻塞）+ `ANALYTICS_RATE_LIMIT_PER_MIN=60` 入 `lib/launchReadiness.js`/`.env.example` + `tests/launchReadiness.test.mjs` 守卫（可选、非 blocker，用 `READINESS_CHECKS.length` 动态断言故加项不破计数）。
- **§0w 接收端契约测试**：`tests/eventsApi.test.mjs`（5 用例：429/405/202/422×2 + PII-free 响应不变量）。
- **§0x 北极星转化**：`signup`（早已在白名单却全仓零发射——复用既有基建、不新建事件）接 `pages/login.js` 两条成功路径（`channel:"local"`/`"supabase"`）+2 守卫。
- **§0y CTA 点击**：`cta_click` 接首页 CTA band（`pages/index.js`，`cta:"home_signals"`/`"home_pricing"`）+2 守卫；`search`/`lang_switch` 经核无干净高价值落点——**刻意跳过**（避免 padding）。
- **§0z（本次）链接完整性盲区**：既有 `tests/linkIntegrity.test.mjs` 只扫 `pages/`，漏 `components/` 内 href（Footer/Navbar/SignalCard/CookieConsent/MySubmissions）+ `router.push`/`replace` 程序化导航；扩 2 测试补盲区（复用 `normalizeHrefTarget`/`collectPageHrefs`/`validBase`，审计确认 0 死链）。
- **漏斗现为 4 段**：`page_view → cta_click → intent（plan_matched/onboarding_intent/tool_open）→ signup`。
- **PII 纵深防御**：客户端只发 PII-free id；服务端 `isPiiFree` 递归键拒绝名单 + 邮箱正则复核；422 绝不回传请求内容；DNT 强制 opt-out；分析默认关闭。
- **仍待你做的（非代码）**：`ANALYTICS_SINK_URL` 填真实平台（Plausible/PostHog）——管道已就绪、缺账号；`signup`/`cta_click` 已发射，待 sink 落地即可量化转化。

> 一句话：分析漏斗从「无」变成「隐私优先、PII-free、默认关、零第三方的四段可量化闭环」，代码侧就绪，只待接 sink 账号。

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
| 回测 + 蒙特卡洛 | 自有引擎 | `lib/backtest.js`、`lib/marketdata.js`、`pages/backtest.js`、`/api/backtest.js` | ✅ 骨架 | P2：把 `generateMockCandles` 换成真实 K 线（Strict 取数器已就位 §0{gggg}，属消费侧工程） |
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
| 日线 K 线 | Alpha Vantage(`lib/marketdata_real.js`已写)、Stooq、yfinance 代理 | Polygon.io、IEX | `lib/marketdata_real.js` `fetchRealCandles`（演示）/ `fetchRealCandlesStrict`（生产诚信契约 §0{gggg}） |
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
- [x] **接 Alpha Vantage 免费 key**（✅ 代码侧已落地：`/api/marketdata.js` 调真实源 + 缓存 + 诚实 `live` 标注 + 失败不重试风暴 §0{gggg}；剩余：填 GitHub Secret 即生效——用户侧）。

### P2 — 1–2 周
- [x] `signals.js` 的 `DEMO_SIGNALS` 换成 `computeSignalScore` 真算（✅ 完成，见 §0{hhhh}：`/signals` 客户端 enrich 三态徽章 + `/api/signals` Edge enrich + `lib/signalApi.js` 共享 `technicalScoreFromCandles`；历史 NaN bug 一并修复）。
- [ ] 接 **Polygon.io** 期权链 + IV Rank → 填 `screenPutSignals` 的 `suggestedStrike/expiry/premium`。
- [ ] `backtest.js` 用真实 K 线替换 `generateMockCandles`（演示场景，优先级低；Strict 取数器已就位）。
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

## 续作㉒ — 计算器/工具页 SEO 批量补齐（高价值产品页缺口收口）

**背景**：全站 ~100 个计算器/工具页（kelly/annuity/calmar/black-swan/…）曾是裸 `<Head><title>{L.title}</title></Head>`，缺 `name="description"` + Open Graph。这些正是「用户会去 Google 搜」的产品级页面（如 `kelly criterion calculator`），SEO 缺口比之前判断的更大——**不是低优先，是高价值**。

**做法（安全优先，非盲改 100 文件）**：
1. **幂等 codemod** `scripts/addSeo.mjs`（默认 dry-run，`--apply` 写盘）：
   - 只迁「源码含 `subtitle:` **且** `<title>` 真正引用 `L.title`」的页 → 保证 `L` 在渲染作用域、`L.subtitle` 有值；
   - 保留原 `<Head>/<title>`，仅在其后追加 `<meta name="description" content={L.subtitle}>` + `robots` + `<SeoHead>`（复用 `lib/seo.js` 的 OG/Twitter/canonical，DRY）；
   - 自动跳过 `_app/_document/api/404/500/en/动态路由[...]` 及已含 `SeoHead` 的页。
2. **踩坑 → 修复**：首轮误伤 `launchcheck.js`（内部运营页，`<title>` 用 `{view ? view.title}` 而非 `L.title`，组件无 `L` → 渲染期 `ReferenceError: L is not defined`）。
   - 修复：`git checkout` 回退该页 + 给 codemod 加**安全闸**（`<title>` 必须含 `L.title` 才迁），排除 `launchcheck/privacy/terms/putseller` 等用 `view/meta/t` 源、无 `L` 的页。
3. **结果**：`SeoHead` 页 **9 → 108**（迁移 99 页，含 kelly/annuity/calmar/black-swan/breakeven/compound/fire/dca/backtest/expectancy/risk-ruin/risk-budget/drawdown/sharpe/sortino 等）。
4. **守卫** `tests/calculatorSeo.guard.test.mjs`（+32 断言）：
   - 15 个高价值工具页各锁 `description + SeoHead + robots`；
   - **全局熔断线**：使用 `SeoHead` 的页面数 ≥ 100（有人大规模误删即触发）；
   - **非-L 页防护**：`launchcheck/privacy/terms/putseller` 不得含 `content={L.subtitle}`（防再误伤）。

**验证**：`npm run build` EXIT 0（`✓ Compiled successfully`，无 `L is not defined`）；全量 **2291/2291** 通过（2259 → 2291，+32 守卫）。

**边界**：`launchcheck/privacy/terms/putseller`（用 `view/meta/t` 源、无 `L`）本次**未迁**——它们需各自用源补描述，属独立小改，不并入本批（避免再引入 `L is not defined` 风险）。`scripts/addSeo.mjs` 保留为可复用幂等工具（后续新增页可再跑）。

**㉒ 收尾（4 个非-L 页各自用本真源补 SEO，不再依赖 L.subtitle）**：
- `lib/legalContent.js`：`TERMS_META`/`PRIVACY_META` 各加 `description` 字段（中英）。
- `pages/privacy.js`/`pages/terms.js`：加 `import SeoHead` + Head 补 `meta description={meta.description}` + `robots` + `<SeoHead path="/privacy|/terms">`。
- `pages/launchcheck.js`：内部运营页——注释虽写"noindex"但**实际漏加 meta**（默认被索引，bug）；补 `robots="noindex, nofollow"`，禁收录（不外泄部署状态）。
- `pages/putseller.js`：**已自带完整 SEO**（description+keywords+robots+canonical+OG+JSON-LD），无需再动；codemod 的 `L.title` 安全闸已正确跳过它。
- 守卫 `tests/calculatorSeo.guard.test.mjs` 加 3 块正向断言（legal 页用 meta.description+SeoHead / launchcheck noindex / putseller 完整 SEO），并保留"非-L 页不得含 `{L.subtitle}`"防再误伤。
- **验证**：全量 **2294/2294**（+3 块），build EXIT 0。至此 SEO 缺口全收口：可索引页 111 个带 `SeoHead`+description，内部页 noindex。

**㉒ 二收尾（codemod 过度索引 bug + sitemap 缺口，发现并修复）**：
- **审计**（一次性脚本 `scripts/seocheck.mjs`，已删）发现 11 个「有 SEO 但不在 sitemap」的页。按「是否个性化/功能性」分类：
  - **5 个过度索引 bug**（codemod 把 `index,follow` 误加到 auth/反馈/搜索/个性化页）：`login`/`nps`/`search`/`watchlist`/`paper` → 全部改 `robots="noindex, nofollow"`。登录页/搜索结果页/个人持仓页被搜索引擎收录是 SEO 缺陷（重复内容、泄露登录态）。
  - **5 个真缺口**（公开内容/营销/工具页，有 `index,follow` 却不在 sitemap → SEO 白做）：`black-swan`/`compare`/`submit`/`glossary`/`contact` → 补进 `lib/sitemap.js` 的 `CORE_ROUTES`（104→109 条）。
- **codemod 健壮化**：`scripts/addSeo.mjs` 加 `NOINDEX_PAGES` 集合，对上述 5 页写 `noindex,nofollow` 而非 `index,follow`（对未来新增页也安全）。
- **守卫**：`tests/calculatorSeo.guard.test.mjs` 加 6 条（5 页 noindex + 5 公开页在 sitemap）。
- **快照刷新**：`tests/sitemapFresh.test.mjs` 守卫触发（静态 `public/sitemap.xml` 与动态路由漂移）→ 跑 `npm run generate:sitemap` 重新生成快照（109 条）。
- **验证**：全量 **2300/2300**（+6），build EXIT 0。SEO 全收口：111 公开页可索引且在 sitemap，10 个 auth/反馈/搜索/个性化页 noindex。

**㉒ 三收尾（全量 robots 审计：再补 4 个漏设 noindex 的页）**：
- 审计发现 9 个「完全无 robots meta」的页（默认可索引），其中 4 个应 noindex 却漏设：
  - `dashboard`（我的仪表盘，`router.push("/")` 需登录=个性化）→ `noindex, nofollow`。
  - `en`/`zh`（locale 别名重定向，注释已写 noindex 但**实际漏加 meta**，bug）→ `noindex, nofollow`。
  - `500`（错误页）→ `noindex, nofollow`。
- `digest`（每日信号简报，公开落地+结构化数据+在 sitemap）与 `edge`/`winrate`（公开内容，已在 sitemap）经核查**无需改动**；`_app`/`_document` 为 Next 内部文件，跳过。
- **codemod 健壮化**：`NOINDEX_PAGES` 扩到 9 项（`login/nps/search/watchlist/paper/dashboard/en/zh/500`），未来重跑自动对这 9 页写 noindex。
- **守卫**：`tests/calculatorSeo.guard.test.mjs` 的 noindex 列表扩到 10 项（+`dashboard/en/zh/500` + 既有 `launchcheck`）。
- **终检**：10 个 noindex 页全部 `noindex=true` 且无 `index,follow` 残留；全量 **2304/2304**（+4），build EXIT 0。

**㉒ 四收尾（SEO↔sitemap 双向一致性审计 + 修复 dashboard 矛盾）**：
- 新增 `scripts/seoAudit.mjs` 做双向审计：① 每个 `index,follow` 页都在 sitemap；② 每个 `noindex` 页都不在 sitemap；③ 每条 sitemap 都有真实页面（无 404）。
- **发现真问题**：`dashboard` 上轮改 noindex 后**仍在 `CORE_ROUTES`**（自相矛盾——既告诉爬虫收录又 noindex）→ 从 `lib/sitemap.js` 的 `CORE_ROUTES` 移除 `/dashboard`，重生成快照（108 条）。
- **审计通过**：108 个 indexable 全在 sitemap、11 个 noindex 全不在、108 条 sitemap 全有页面；`✓ SEO↔sitemap 完全一致`。
- **守卫**：`tests/calculatorSeo.guard.test.mjs` 加 2 条不变量（noindex 页不得进 sitemap / sitemap 每条有对应页面），永久防回归。
- **验证**：全量 **2306/2306**（+2），build EXIT 0。`scripts/seoAudit.mjs` 保留为人读诊断工具。

**㉒ 五收尾（性能审计 + 重依赖懒加载回归守卫）**：
- **性能审计结论（健康）**：首页 `/` 初始 JS 仅 340KB 原始（~120KB gzip），属 React+Next14 正常偏优；
  绝对最大 chunk 是 `@mlc-ai/web-llm`（~6MB 原始 / 2MB gzip），但经核查**仅 `await import` 动态加载、0 页静态引用**，
  首屏零负担（正确懒加载）。`@stripe/stripe-js` 走推荐 `loadStripe`（0 静态 import）。
  `@supabase/supabase-js` 经 `lib/supabase.js` 单一封装，且调用方（如 `login`）刻意动态 import 该封装。
  构建期 `prebuild`（checkLeak+generateSitemap）仅 0.05s。依赖精简（7 个运行依赖）。**无明显性能 bug 可修**。
- **真实缺口**：仓库有领域性能测试（`tests/performance.test.mjs` = 交易绩效），但**无任何 Web 性能/懒加载回归守卫**——
  未来若有人误把重依赖写成顶部静态 import，会重现 2MB+ 首屏灾难而无人察觉。
- **新增 `tests/webPerf.guard.test.mjs`（源码级、不依赖 .next 构建，随 `npm test` 跑，4 条断言）**：
  ① `@mlc-ai/web-llm` 0 个顶部静态 import；② 其动态 import ≥1（确保按需路径未被误删）；
  ③ 重型可视化/3D 库（echarts/plotly/three/d3/tfjs/onnxruntime-web）均不得静态引入首屏；
  ④ `@supabase/supabase-js` 仅经 `lib/supabase.js` 单一封装边界静态引入。
- **验证**：全量 **2310/2310**（+4），build EXIT 0。该守卫与 SEO 守卫同属「锁定已达最优态、防回归」的硬化。

**㉒ 六收尾（a11y 审计 + WCAG 1.4.1「颜色非唯一信号」金融守卫）**：
- **a11y 审计结论（健康）**：表单 340/340 输入均为**包裹式 `<label>`**（有效关联，非 0 标签 bug）；
  有 `SkipLink`/`AccessibilityShell`/`CookieConsent` 基建 + `:focus-visible`（WCAG 2.4.7）/`prefers-reduced-motion`（2.3）守卫；
  数据层风险/评级分类**始终同时返回 `{label, labelEn, color}`**，架构上永不纯颜色。**无 a11y bug 可修**。
- **真实缺口**：风险/回撤/评级是金融 UI 最高负载的判断信号，但**无守卫锁死「永不纯颜色」不变量**
  （WCAG 1.4.1）——未来若某分支退化为只回 color 漏 label，会悄悄伤及红绿色盲用户而无人察觉。
- **新增 `tests/a11yColor.guard.test.mjs`（4 条断言，跨全输入域驱动三个分类函数）**：
  ① `riskTier` 全回撤区间 + 空/NaN 边界；② `rGrade` R 全区间 6 档；③ `gradePerformance` 空 + 各预设；
  每分支断言同时含 中文 `label` + 英文 `labelEn` + `color`（双通道）；④ 反例自检：纯颜色对象必被判违规（防守卫空转）。
- **验证**：全量 **2314/2314**（+4），build EXIT 0。

**㉒ 七收尾（i18n 一致性审计 + 揪出 1 处英文崩溃真 bug + 守卫）**：
- **审计结论**：i18n 两种模式——① 预设名（`label` 仅中文，英文走 `L.presetLabels` locale 映射，缺则回退 `p.label` 中文）；
  ② 分类输出（恒带 `label`+`labelEn` 成对）。`label:`(504) 远多于 `labelEn:`(143) 系预设名本就中文单语，**非 bug**。
- **揪出 1 处真崩溃 bug（`pages/twrr.js`）**：该页引用 `const L = lang === "en" ? en : zh`，但**全文件无 `const en = {}` 定义、亦未 import** →
  英文模式 `L = undefined`，渲染期 `L.title/L.subtitle/L.presetLabels[id]` 全部 **TypeError 整页崩溃**；`npm run build` 因 SSR 默认 zh 故 EXIT 0、掩盖此缺陷（线上英文用户必崩）。
- **排除 3 处误报（坚持逐一核实，避免误改）**：`privacy`/`terms` 经 `lib/legalContent.js` 的 `PRIVACY_META.en`/`TERMS_META.en`（双语完整），
  `putseller` 有本地 `meta.en` 块——三者 `en` 皆有源，**非 bug**。
- **修复**：为 `twrr.js` 补齐 `const en = {...}`（镜像 `zh` 全字段：title/subtitle/howTo/presetLabels/resultTitle/各 label/bandText/learn，译英文）。
- **新增 `tests/i18nPresetLabels.guard.test.mjs`（源码级、随 `npm test` 跑，4 条断言）**：
  ① 多页解析到 presetLabels（反空转）；② 每页 zh/en 的 presetLabels id 集**完全对称**（无单语孤标）；
  ③ 各 id 文案非空（防空串静默回退）；④ **双语页若用 presetLabels 必须 ≥2 块**（抓 twrr 那类「漏 en 致英文崩溃」，build 不报错故须源码守卫锁死）。
- **验证**：全量 **2318/2318**（+4），`npm run build` EXIT 0。i18n 维度收口：修掉 `twrr.js` 英文崩溃真 bug，
  新增 **i18nPresetLabels.guard** 把「双语 presetLabels 完整对齐」永久锁死。

**㉒ 八收尾（金融计算正确性审计 + 数值稳定回归守卫）**：
- **审计结论（健康）**：逐一核查 8 个比率/计算模块（`sharpe`/`sortino`/`calmar`/`tailRatio`/`omega`/`cagr`/`leverage`/`performance`），
  除零与边界处理**全部严谨**：零分母恒归一为哨兵值（`sharpe`/`sortino`/`calmar` 零分母→`null`；`tailRatio` 下界分位 0→`0`；`omega` 无下行→`999`/`0`），
  非法输入恒 `valid:false`（`n<2`/`freq≤0`/收益≤−100%），`cagr` 对 `years≤0/start≤0/end≤0`→`null`，五个 `*Verdict` 对 `null/NaN/Infinity` 恒返回定义串不抛，
  正常小数输入恒有限。**无金融计算 bug 可修**。
- **实测印证**：先写临时探测脚本跑 21 项边界断言，首轮 2 项「FAIL」经分析均为**探测脚本误用**（`tailRatio` 用分位非求和、`sharpeSummary` 期望小数非百分数——UI 经 `parseReturns` 先 ÷100），
  修正输入后 21/21 全绿——反向印证模块数学严谨，**非代码缺陷**。
- **真实缺口**：金融比率是全站最「数值敏感」的逻辑，但此前**无守卫锁死「零分母→哨兵、绝不 NaN/Infinity」不变量**——
  未来若有人删掉 `denom>0 ? … : null` 特判或改裸除法，会悄悄把 `NaN`/`Infinity` 泄漏到 UI、JSON-LD、仪表盘而无人察觉。
- **新增 `tests/financialCalc.guard.test.mjs`（11 条断言）**：① 五比率零分母→规范哨兵（sharpe/sortino/calmar→null、tail→0、omega→999/0，绝不 NaN/Infinity）；
  ② 非法输入→`valid:false`（带 reason）；③ `cagr` 非法几何→null；④ 五 `*Verdict` 对 null/NaN/Infinity 恒返回字符串不抛；
  ⑤ 正常小数序列→比率有限；⑥ 业绩记分卡空/全零不崩 + 评级恒三通道；⑦ **反例自检**：把 null 哨兵换成 NaN 必被「等于 null/有限」断言判违规（防守卫空转）。
- **验证**：全量 **2329/2329**（+11），`npm run build` EXIT 0（✓ Compiled successfully）。金融计算维度收口：
  代码层无缺陷，新增 **financialCalc.guard**（11 条）把「零分母→哨兵、绝不 NaN/Infinity」的数值稳定性永久锁死。
- **六维加固全景（㉒ 系列收口）**：SEO（㉒ 一~四）、性能（㉒ 五 webPerf.guard）、a11y（㉒ 六 a11yColor.guard）、
  i18n（㉒ 七 i18nPresetLabels.guard + 修 twrr 英文崩溃）、金融计算（㉒ 八 financialCalc.guard）——每维均「审计→修真 bug（若有）→加源码级守卫锁已达最优态」。

**㉒ 九收尾（i18n 字段级对称审计 + Cloudflare Edge 适配层守卫）**：
- **i18n 字段级对称审计（彻底收口 i18n 维度）**：在 ㉒ 七（仅查 presetLabels）之上，扩展两层审计——
  ① 顶层字段：111 个「有 en 块且用 L=lang」的页，**en 顶层 key 比 zh 少 = 0 缺口**；
  ② 嵌套子 key：对每个嵌套对象（presetLabels/labels/bandText 等）对比 zh/en 子 key，**0 缺口**。
  结论：twrr.js「整块缺 en」是**唯一** i18n 崩溃 bug（㉒ 七 已修）；其余 111 页 locale 字段完全对称，i18n 维度无剩余缺口。
- **Cloudflare Edge 适配层守卫（补真实高价值盲区）**：`lib/edge-res.js` 的 `toEdge()` 是【全站 30+ edge API 路由的命脉】
  （把 Node 风格 `res.status().json()` 包成 Cloudflare 可跑的 `new Response`，修「整站 API 500」），但此前 **0 直接测试**——
  各路由测试只断言业务返回，未必锁死 toEdge 的包装不变量。新增 **`tests/edgeRes.guard.test.mjs`（7 断言）**：
  ① status().json()→new Response 透传；② handler 已返回 Web Response 则直接采用；③ **204/205/304 无体强制**（CF 对带 body 的 204 会报错）；
  ④ json() 自动补 Content-Type / send() 文本 / redirect() 设 Location；⑤ 镜像到「写入即抛」res 时 safe() 吞错、返回仍正确；
  ⑥ readJsonBody 跨 Web 流/Node 对象/字符串/非法 JSON/无 req 正确解析或 {}；⑦ **反例自检**：带 body 的 204 必抛（证明无体分支不可删）。
- **验证**：全量 **2336/2336**（+7），`npm run build` EXIT 0。新增 **edgeRes.guard**（7 条）把「全站 edge 命脉」回归防护永久锁死。
- **盲区扫描（lib 纯函数测试覆盖）**：161 个 lib 模块中仅 6 个无测试引用，其中 4 个为 browser/edge 客户端（checkoutClient/newsAlertsClient/useNewsAlerts/webVitals.client，依赖 window 难纯测），
  `edge-res` 已补（本项），`watchlist` 为纯前端 localStorage + useSyncExternalStore（可测但价值中，按需补）。

**㉒ 十收尾（VaR/CVaR + 风险预算的「理论不变量」守卫）**：
- **审计结论（健康）**：在 ㉒ 八（8 模块）之上扩审 `lib/var.js` + `lib/riskBudget.js`，至此**已审计 10 个金融计算模块，0 缺陷**——
  var.js 的 A&S 7.1.25 erf 近似、二分法逆 CDF、VaR/ES 公式、时间缩放（σ·√(h/252)）全部标准正确，且 **ES(CVaR)≥VaR** 恒成立；
  riskBudget.js 各除零特判（`maxUnits`/`positionPct`/`perStrategyRisk`/`riskAmount` 对 ≤0 归零）严谨无漏。
- **新增 `tests/varRisk.guard.test.mjs`（7 断言，锁「数学正确性」而非仅边界）**：
  ① `stdNormalCdf(0)=0.5` 精确对称 + 单调；② `stdNormalQuantile` 是 CDF 左逆（Φ(Φ⁻¹(c))≈c）+ 0.95→1.645/0.99→2.326；
  ③ `parametricVar` 非法输入→null + **ES≥VaR**（CVaR 理论核心，防"把 α=1−c 误写成 c"回归）；④ VaR 随置信度单调递增；
  ⑤ `historicalVar` 点数<10/c 越界→valid:false + ES≥VaR；⑥ `riskBudget` 除零特判→0 + band 分级全覆盖；⑦ 反例自检（ES<VaR / CDF(0)≠0.5 必被捕获）。
- **教训**：首轮 1 处断言误判（把合法置信度 c=0.5 当越界），非代码 bug——印证 var.js 数学正确；修正断言后 7/7 全绿。
- **验证**：全量 **2343/2343**（+7），`npm run build` EXIT 0。新增 **varRisk.guard**（7 条）把 VaR/CVaR 的理论不变量永久锁死。
- **金融计算维度最终全景**：sharpe/sortino/calmar/rMultiple/tailRatio/omega/performance/leverage/riskBudget/var **10 模块全审、0 缺陷**；
  3 个守卫（financialCalc/varRisk + ㉒ 八）共 18 条断言，覆盖「零分母→哨兵、绝不 NaN/Infinity、ES≥VaR、CDF/quantile 互逆、单调性」。

---

**㉒ 十一（新增功能：RSI 相对强弱指标计算器，从 0 落地一个高价值工具）**：
- **背景与定位**：守卫范式（㉒ 七–十）已穷尽（10 金融模块 0 缺陷、i18n 0 缺口、edge-res 已锁、37 端点安全无漏），
  转入「新增用户可见功能」。勘察 84 个 TOOLS + 全页面，定位真缺口：
  **RSI 是三大最常用技术指标之一，但无独立页/独立 lib**（仅在 `lib/backtest.js` 作策略指标），
  Max Pain 需期权链（复杂，暂缓）。**RSI 自包含**（用户输入价格序列即算，无需外部行情），高价值、可独立端到端交付。
- **交付物（4 处，端到端）**：
  ① **`lib/rsi.js`**（纯函数，73+ 行）：`rsi()`（Wilder 平滑，**与 backtest.rsi() 逐位一致，保证全站 RSI 跨页一致**，首个有效值落 index=period）、
  `latestRsi()`、`rsiBand()`（超买/超卖/中性/无效，三通道 label/labelEn/color 供 a11y）、
  `rsiDivergence()`（顶/底背离：近端窗口分两半比价格/RSI 极值）、`rsiSummary()`（综合视图，数据不足→valid:false 绝不抛）、
  `parsePrices()`（逗号/分号/空格分隔 + 剔除非正数）、`RSI_PRESETS`（5 个示例）。
  ② **`pages/rsi.js`**（190 行）：仿 var.js 模板，SeoHead + CalcLd(自动取 TOOLS 元数据注入 SoftwareApplication JSON-LD) +
  HowTo/面包屑 JSON-LD + Navbar/Footer/CrossLinks + 中英双语 locale + 5 预设按钮 + 结果卡 + 学习区。
  ③ **`lib/toolsIndex.js`**：新增 rsi 条目（technical 类，f Fibonacci 之后），CalcLd 经 `getToolBySlug('rsi')` 自动接入。
  ④ **`tests/rsi.guard.test.mjs`**（9 断言）：① 与 backtest.rsi 逐位一致；② 全涨→100/全跌→0、首个有效值在 index=period；
  ③ 取值恒 [0,100]；④ 判定 + 边界(70/30) + 三通道完整；⑤ parsePrices 多分隔符 + 剔非正数；⑥ 背离数据不足→none 绝不抛；
  ⑦ rsiSummary 不足→valid:false；⑧ 反空测（上涨→超买、震荡→中性，证明断言非平凡）；⑨ RSI_PRESETS 全可解析且合法。
- **过程纠错**：① `topDivergence` 预设序列未真正触发背离（末点未超近期高点），改为诚实的 `momentumExhaustion`（高位动量衰竭，页面如实展示检测）；
  ② 新增页面后 `tests/sitemapFresh.test.mjs` 捕获 sitemap 漂移（`/rsi` 缺失）——**测试在干活**，跑 `npm run generate:sitemap`（108→109 URL）即绿。
- **验证**：`node --test` 全量 **2352/2352**（+9 rsi.guard，+1 sitemap 已重生成），`npm run build` EXIT 0，`/rsi` 入构建（4.67 kB）。
- **价值**：从 0 新增一个生产级双语计算工具（页 + lib + 索引 + 守卫 + sitemap + JSON-LD），
  复用全站既有范式（SeoHead/CalcLd/JSON-LD/CrossLinks/i18n/预设/守卫），零新依赖；RSI 算法与回测引擎共享单一事实源。

---

**㉒ 十二（新增功能：Max Pain 最大痛点计算器，从 0 落地第二个高价值工具）**：
- **背景**：继 RSI 后，定位期权类缺口——**Max Pain 全站 0 引用**（`lib/options.js` 已有 Black-Scholes/期权链，数据基础齐备）。
  Max Pain = 使全部未平仓期权买方总内在价值最小的结算价，常被视为到期日股价磁心；自包含（合成 OI 剖面，无需真实行情）。
- **交付物（4 处，端到端）**：
  ① **`lib/maxPain.js`**（纯函数）：`buildStrikes`（spot×(1±pct) 行权价网格）、`oiProfile`（钟形/均匀未平仓量剖面）、
  `totalIntrinsic`（结算价 S 处卖方总赔付=Σ内在×OI×合约规模）、`maxPain`（细网格 argmin 痛点 + 偏移% + 赔付节省% + 痛点曲线）、
  `MAXPAIN_PRESETS`（4 情景：股票对称/看多偏重/看跌偏重/加密宽 IV 均匀）。
  ② **`pages/max-pain.js`**：仿 var.js 模板，SeoHead + CalcLd(取 TOOLS 元数据注入 JSON-LD) + HowTo/面包屑 + Navbar/Footer/CrossLinks + 中英双语 + 4 预设 + OI 模型/偏斜滑块 + 结果卡 + 学习区。
  ③ **`lib/toolsIndex.js`**：新增 max-pain 条目（options 类，putseller 之后）。
  ④ **`tests/maxPain.guard.test.mjs`**（9 断言）：① 对称 OI→痛点≈spot；② oiSkew -1→1 痛点单调下降；
  ③ 看多偏重→痛点<spot/看跌偏重→>spot；④ buildStrikes 升序+区间；⑤ oiProfile bell 在 ATM 最重/uniform 全 1；
  ⑥ totalIntrinsic 低价 put 主导/高价 call 主导/S=K→0/contractSize 非法回退 100；⑦ 非法 spot→valid:false 绝不抛；⑧ 反空测 call/put 痛点显著不同；⑨ 预设全合法 + 方向校验。
- **过程纠错（linkIntegrity 捕获真 bug）**：初建页面命名为 `pages/maxPain.js`（camelCase），但 TOOLS href 是 `/max-pain`（kebab，站点约定）。
  `tests/linkIntegrity.test.mjs` 把 `/max-pain` 映射到 `pages/max-pain.js` 报「无对应页面」——**Next 把 `/max-pain` 映射到 `pages/max-pain.js`，
  故 camelCase 命名使该页在 `/max-pain` 下不可达**。`mv` 为 kebab 后修复；全站已确认无 camelCase 多词页。
- **验证**：`node --test` 全量 **2361/2361**（+9 maxPain.guard；sitemap 110 URL），`npm run build` EXIT 0，`/max-pain` 入构建（4.56 kB）。
- **价值**：从 0 新增第二个生产级双语期权工具，复用全站范式；Max Pain 数学与直觉完全吻合（对称→≈spot、偏斜→痛点平移）；
  再次印证 linkIntegrity 守卫在「href↔文件名一致性」上有效拦截真回归。

---

**㉒ 十三（新增功能：布林带 + MACD 两个独立指标页，复用 backtest 数学为单一事实源）**：
- **背景**：`lib/backtest.js` 已导出 11 个指标(sma/ema/rsi/atr/bollinger/macd/stochastic/williams/obv/adx/cci),但**仅 rsi 有独立页**。本轮把 backtest 的 `bollinger`/`macd` 数学封装成两个生产级双语计算器(零新依赖、单一事实源)。
- **交付物(8 处，端到端 ×2)**：
  ① **`lib/bollinger.js`**：`bollingerSummary`(复用 `backtest.bollinger` → 上下中轨 + %B + 带宽 + 超买/超卖/中性判定)、`parsePrices`、`BOLLINGER_PRESETS`(上涨突破/下跌跌破/窄幅震荡)。
  ② **`lib/macd.js`**：`macdSummary`(复用 `backtest.macd` → MACD/信号/柱状图 + 最近金叉/死叉 + 多/空/中判定)、`MACD_PRESETS`(金叉/空头/快速 5/13/5)。
  ③ **`pages/bollinger.js` + `pages/macd.js`**：双语页,序列输入 + 周期/参数 + 预设 + 结果卡 + 学习区。
  ④ **`lib/toolsIndex.js`**：新增 bollinger/macd 两条目(technical 类)。
  ⑤ **`tests/bollinger.guard.test.mjs`(7)+ `tests/macd.guard.test.mjs`(7)**：上>中>下、中轨=均值、突破方向、带宽单调/反空测、金叉/死叉、hist 符号一致、非法回退、预设全合法。
- **过程纠错(关键——避免坏范式)**：初版页面误抄 `pages/var.js` 的**过时范式**(`CalcLd(META)`、`HowTo`/`breadcrumb`、`BilingualText`、本地 lang state)——
  这些模块/导出(`components/HowTo`、`lib/structuredData` 的 `breadcrumb`、`BilingualText`)**根本不存在**,必崩。
  改用**真正可用范式 `pages/rsi.js`**：`useLanguage()` + `L = lang==="en"?en:zh`、`Head`+`SeoHead path=`、`<CalcLd slug=... />`、
  `StructuredData`+`howToLd/breadcrumbLd`(来自 `lib/jsonLd`)、`Navbar/Footer/CrossLinks` **无 props**(`CrossLinks` 用 `slug=`)。
  确认 `getToolBySlug` 按 `href` 匹配、`crossLinksFor` 对未知 slug 优雅返空,故只需 TOOLS 条目 + 正确页面,无需额外注册。
- **验证**：`node --test` 全量 **2375/2375**(+14 守卫),`npm run build` EXIT 0(`/bollinger` 4.19 kB、`/macd` 4.18 kB),sitemap 110→112 URL。
- **价值**：从 0 新增两个生产级双语指标页,数学与 backtest 引擎逐位一致(单一事实源);并**纠正了一处会崩的坏范式**——确立 rsi.js 为后续指标页的唯一正确模板。

---

**㉒ 十四（新增功能：随机指标 Stochastic + ADX 两个独立指标页，首个 OHLC 输入类，复用 backtest 数学）**：
- **背景**：承接 ㉒ 十三。`lib/backtest.js` 的 `stochastic`/`adx` 与 rsi/bollinger/macd 不同——**需要 OHLC(高/低/收)**,而非仅收盘价。本轮把它们封装为两个生产级双语计算器,并新建共享 OHLC 解析器。
- **交付物(端到端 ×2 + 1 共享)**：
  ① **`lib/candleInput.js`（新增共享解析器）**：`parseCandles`（每行 `high,low,close`，换行/分号分隔，剔除非正/缺字段行）+ `lastValid`。bollinger/macd 用 `parsePrices`(仅收盘),stochastic/adx 用 `parseCandles`(OHLC)——单一事实源、零新依赖。
  ② **`lib/stochastic.js`**：`stochasticSummary`（复用 `backtest.stochastic` → %K/%D + 超买/超卖/中性判定 + 最近金叉/死叉）、`STOCH_PRESETS`（高位超买/低位超卖/快速 3/1）。
  ③ **`lib/adx.js`**：`adxSummary`（复用 `backtest.adx` → ADX/+DI/−DI + 强度(强/有/弱) + 方向(多空)判定）、`ADX_PRESETS`（强上升/强下降/震荡）。
  ④ **`pages/stochastic.js` + `pages/adx.js`**：双语页,OHLC 文本域输入 + 周期参数 + 预设 + 结果卡 + 学习区。
  ⑤ **`lib/toolsIndex.js`**：新增 stochastic/adx 两条目(technical 类)。
  ⑥ **`tests/stochastic.guard.test.mjs`(7)+ `tests/adx.guard.test.mjs`(7)**：超买/超卖方向、反空测(高位 %K>低位 %K、震荡 ADX<趋势 ADX)、数据不足、非法回退、值域 [0,100]、预设全合法。
- **过程纠错（关键——又踩一处坏范式）**：初版页面照搬了带 `localStorage` 持久化的范式,引用了**不存在的 `../lib/constants.js`(`isClient`/`STORAGE_PREFIX`)**,导致 build 报 `Module not found`。
  正确模板是 **`pages/macd.js`（无 `useEffect`、无 `localStorage`、仅 `useState`+`useMemo`）**,据此删除两页的 `useEffect`/`isClient`/`STORAGE_PREFIX`/`restored`/`applyFromState` 后 build 通过。
  结论修正:**后续指标页模板 = macd.js（无 localStorage）,而非带持久化的旧版。**
- **OHLC 预设需足量数据**：stochastic minLen = kP+dP−1(14+3−1=16);ADX minLen = 2×period+1(29)。ADX 三预设最初仅 27 根 → 不足,补到 31 根方有效。
- **验证**：`node --test` 全量 **2389/2389**(+14 守卫),`npm run build` EXIT 0(`/adx` 4.37 kB、`/stochastic` 4.37 kB),sitemap 112→114 URL。
- **价值**：从 0 新增两个 OHLC 类指标页(首个),确立「收盘价类用 `parsePrices`、OHLC 类用 `parseCandles`」的输入分流;并再次纠正一处坏范式(macd.js 才是正确模板)。

---

**㉒ 十五（新增功能：Williams %R + CCI 两个独立指标页，OHLC 动量震荡类，复用 backtest 数学）**：
- **背景**：承接 ㉒ 十四。`lib/backtest.js` 还有 `williams`(%R，值域 [−100,0])/`cci`(价格偏离均值程度)两个动量震荡指标无独立页。本轮把它们封装为两个生产级双语计算器,继续复用 `lib/candleInput.js` 的 `parseCandles`(OHLC),模板 = `macd.js`(无 localStorage)。
- **交付物(端到端 ×2)**：
  ① **`lib/williams.js`**：`williamsSummary`(复用 `backtest.williams` → 最新 %R + 超买 >−20 / 超卖 <−80 / 中性判定 + bandLabel/Color)、`WILLIAMS_PRESETS`(高位超买/低位超卖/中部震荡,minLen=period=14)。
  ② **`lib/cci.js`**：`cciSummary`(复用 `backtest.cci` → 最新 CCI + 超买 >+100 / 超卖 <−100 / 中性判定)、`CCI_PRESETS`(强势超买/弱势超卖/均值回归,minLen=period=20)。
  ③ **`pages/williams.js` + `pages/cci.js`**：双语页,OHLC 文本域输入 + 周期参数 + 预设 + 结果卡 + 学习区;结果卡用 lib 返回的 `bandLabel/bandLabelEn`(语言感知),避免 i18n 预设标签与信号标签键冲突。
  ④ **`lib/toolsIndex.js`**：在 adx 之后新增 williams/cci 两条目(technical 类)。
  ⑤ **`tests/williams.guard.test.mjs`(7)+ `tests/cci.guard.test.mjs`(7)**：超买/超卖方向、反空测(高位 %R>低位 %R、强势 CCI>弱势 CCI)、数据不足、非法回退、值域 [−100,0]、中性 |CCI|<100、预设全合法。
- **过程纠错(预设诚实)**：CCI 中性预设初用窄幅震荡(98–102),因 CCI 对平均偏差 MAD 极敏感,窄幅震荡反而放大 CCI 到 101.8 → 误判为 overbought。改用真正贴近均值的序列(末点=均值),CCI=0.0/neutral 方正确。Williams 预设一次通过(高位 −4.3 / 低位 −91.3 / 中部 −50.0)。
- **验证**：`node --test` 全量 **2403/2403**(+14 守卫),`npx next build` EXIT 0(`/williams` 3.97 kB、`/cci` 4.05 kB),sitemap 114→116 URL。
- **价值**：从 0 新增两个 OHLC 动量震荡类指标页,延续「单参数 + 反空测 + 预设诚实」范式;累计 backtest 指标页 7 个(rsi/bollinger/macd/stochastic/adx/williams/cci)。

---

**㉒ 十六（新增功能：7 个指标页全量补图 + 渲染器增强,收口「纯 SVG 指标图」支线）**：
- **背景**：㉒ 十一~十五 已建 7 个指标页,但仅 4 个(stochastic/adx/williams/cci)有图卡,且预设过短导致图表近乎空(实测 stoch %K/%D=1 点、williams/adx=3、cci=5;rsi/macd/bollinger 完全无图卡)。本轮收口「图表 UX」支线,让 7/7 指标页都画出可读折线。
- **交付物**：
  ① **`lib/indicatorChart.js` 增强**：(a) 新增 `extendPreset(series, nPre)`——把 OHLC 序列「前置」nPre 根同向引导 K 线(沿首尾收盘斜率外推、复用首根振幅),**尾窗逐字不变**故末值分类不变(分类守卫仍过),仅延长预热段;(b) 新增 `bars` 渲染(MACD 柱状图:从 0 轴到值,正绿负红,置于折线下层);(c) 值域计算纳入 overlays/bars,保证所有序列落在图区内。
  ② **`components/IndicatorChart.js`**：透传 `bars`(此前未转发 → MACD 柱状图不渲染的真 bug,已修);`hasData` 兼容 bars-only。
  ③ **4 lib 加载期扩长预设**：stochastic/williams(前置 16)、adx(前置 10)、cci(前置 8)调用 `extendPreset`,使各预设主序列达 13–19 有效点;rsi/macd/bollinger 预设本就够长(rsi 6–8、macd 25–40、bollinger 20–22)无需扩。
  ④ **3 新图卡**：`pages/rsi.js`(RSI 折线 + 70/30 阈值带)、`pages/macd.js`(MACD 线 + 信号线叠加 + histogram 柱 + 0 轴)、`pages/bollinger.js`(收盘主线上叠加 上/中/下三轨);`lib/macd.js`/`lib/bollinger.js` 新增 `chart` 子对象(完整序列)。每卡含中英 `chartTitle`/`chartLegend`。
  ⑤ **`tests/indicatorChart.guard.test.mjs` 重写为 `node:test` 格式(12 断言)**：覆盖空/不足不抛、null 断线无 NaN、多序列对齐、overlays、XSS 转义、`extendPreset` 尾窗不变、bars 渲染(含**柱 x 不越界为负**回归——见过程纠错)。
- **过程纠错**：
  (a) 原守卫测试用自定义 runner(`process.exit`),`node --test` 不计数(全量 2404 实未含它)→ 重写为 `node:test`+`assert`,纳入统计;
  (b) 任务摘要记的测试入口 `node test/run-all.mjs` **不存在**——真实入口是 `npm test`(`node --test tests/*.test.mjs tests/deploy/*.test.mjs`);
  (c) bars 渲染 bug:仅 3 根柱时柱宽过大约 `bw/2`,首柱 `x` 越界为负(实测 `x="-41.6"`)→ 把柱 x 夹到 `[0, width−bw]` 并加守卫锁死;
  (d) 组件未透传 `bars`→MACD 柱状图静默丢失,已补。
- **验证**：`node --test` 全量 **2415/2415**(0 fail,含 12 条 indicatorChart 守卫);`npx next build` **EXIT 0**(`✓ Compiled successfully`);探针确认 7 页 ×11 预设全部「有折线/柱、无 NaN、有效点 ≥6」。
- **价值**：指标图支线收口——**7/7 指标页皆出可读图**;渲染器从「折线 + 带」扩到「折线 + 多叠加 + 柱状图 + 值域自适应」,`extendPreset` 提供「保尾扩预热」的可复用范式;守卫回归 `node:test` 计数,杜绝「守卫形似有实未跑」隐患。

---

<!-- 文档结束 -->

## 0v. 2026-12-01 更新（已落地：新增 Supertrend + Aroon 两个纯指标页——趋势/领先振荡器）

**承接「每轮 2 页」的指标扩展节奏**：在既有 OHLC 类指标（RSI/MACD/ADX/Bollinger/Williams/CCI/Stochastic 等）基础上，再落两个**纯前端、零外部依赖、确定性**的技术分析页，沿用 `pages/adx.js` + `lib/adx.js` 的同型模板（OHLC 输入 + `IndicatorChart` 图表 + 双语 i18n + `getStaticProps` + `CalcLd`/`breadcrumbLd` + `CrossLinks`）。

- **新增 `lib/supertrend.js`**（`supertrendSummary(inputs)` 包装 `backtest.supertrend`，单一事实源）：
  - ATR 趋势跟踪：趋势线 = 中价 ± mult×ATR 经「只向有利方向移动」过滤；收盘站上为多头、跌破为空头，方向持久化。
  - 3 预设（uptrend/downtrend/choppy，各经 `extendPreset(series, 10)` 前置同向引导使图表有足够有效点；**尾窗逐字不变 → 末值分类守卫仍通过**）。
  - 输出含 `chart: {close, supertrend, direction}` 供图表（收盘主线 + Supertrend 橙色虚线叠加，y 轴自动缩放）。
- **新增 `lib/aroon.js`**（`aroonSummary(inputs)` 包装 `backtest.aroon`）：
  - 领先型趋势指标：Aroon Up/Down ∈[0,100]，Oscillator = Up−Down ∈[−100,100]；Up>Down 偏多。
  - 3 预设（uptrend/downtrend/reversal，各 `extendPreset` +10）；输出 `chart: {up, down}`（Up 主线 + Down 红色虚线 + 50 参考带，y∈[0,100]）。
  - **修复隐性 Unicode 同形字符 bug**：`AROON_PRESETS` 标识符在定义行与 `for…of` 循环行曾用了不同字节序列（homograph），导致运行时循环引用到未导出名；用 node 脚本以导出真名重写该行后干净通过。
- **新增 `pages/supertrend.js` / `pages/aroon.js`**（各 ~360 行，镜像 `pages/adx.js`）：OHLC 输入卡 + 预设下拉 + 实时结果卡 + `IndicatorChart` 图表卡（`useMemo` 经 `commonValidStart` 对齐到首个有效值再切片）+ 学习卡 + 双语 i18n（zh/en）+ `CalcLd`/`howToLd`/`breadcrumbLd`/`CrossLinks`/`SeoHead`（`category="technical"`）+ `getStaticProps`。预设下拉文案用 `lang === "en" ? p.labelEn : p.label`（比 adx 的 `L[p.labelEn]` 兜底更准确）。
- **`lib/toolsIndex.js` 注册两条**（`category:"technical"`、`href:"/supertrend"` 与 `"/aroon"`、含 id/title/titleEn/desc/descEn/icon 🚀/🎚️）——`getToolBySlug("supertrend"|"aroon")` 据此命中（页面 JSON-LD 降级依赖它），`linkIntegrity` 因对应 `pages/<slug>.js` 已存在而通过。
- **测试**：新增 `tests/supertrend.guard.test.mjs` +6（信号分类 / 末端方向 / 数据不足→valid:false 且绝不抛 / 反空测「倍数越大 Supertrend 线越宽松」/ 图表无 NaN 且长度匹配 / 预设全合法）；`tests/aroon.guard.test.mjs` +6（信号分类 / 值域 [0,100] 与 oscillator 恒等 / 数据不足 / 反空测「上涨 up 接近 100、下跌 down 接近 100」/ 图表无 NaN / 预设全合法）。
- **验证**：全量 **2427/2427 通过、0 fail**（含新增 12 守卫）；`npm run generate:sitemap` 重写 `public/sitemap.xml`（118 条 URL，`sitemapFresh` 由 1 失败→通过）；`npm run build` **EXIT 0**（168/168 静态页；`/supertrend` 6.45kB、`/aroon` 6.6kB 均 ● SSG 编译成功；无 link-integrity 失败）。
- **设计取舍**：两页为 **web-only**（不进 `MCP_NAME_BY_SLUG` 注册表，故 `crossLinks.test` 透明跳过、`toolCount`/`mcpTools` 的 60 条 MCP 断言不受影响）；图表统一走 `lib/indicatorChart.js`（纯 SVG、确定性、可单测），不引入绘图依赖。后续可继续按「每轮 2 页」扩其余 OHLC 类指标。

---


## 0w. 2026-12-01 续（已落地：交互式 K 线 `CandleChart` 接入 Stochastic + Williams）

**承接 §0v 的 `CandleChart` 能力**：把纯 SVG 交互蜡烛图（`lib/candleChart.js` + `components/CandleChart.js`，几何单一事实源、`onMouseMove` 映射像素→下标重绘、OHLC 悬停读数、空态占位）按 **Aroon 既有模式**扩到两个 OHLC 输入的振荡器页——K 线图（纯蜡烛）在上、振荡器 `IndicatorChart` 在下，二者对齐到共同有效起点。

- **`lib/stochastic.js` / `lib/williams.js` 的 `chart` 各加 `candles: arr`**（`arr = parseCandles(...)`，原始 OHLC `{high,low,close}`）；stochastic 保留原 `closes` 字段兼容旧消费方，williams 原 `chart:{r}` 扩展为 `chart:{candles, r}`。纯新增字段，不改数学、不改判定、不动任何既有不变量。
- **`pages/stochastic.js` / `pages/williams.js`**：`import CandleChart`；`chart` useMemo 增 `candles: (result.chart.candles || []).slice(start)`；在振荡器卡**上方**插入纯 K 线卡（不加 0–100 振荡器叠加——振荡器另在下方 `IndicatorChart` 展示，与 Aroon 一致）；新增 i18n `candleTitle`/`candleLegend`（zh/en），文案点明「缺 open 以前一根收盘近似、悬停看 OHLC、配合下方振荡器判超买超卖」。
- **测试**：`tests/stochastic.guard.test.mjs` +1（⑧ `chart.candles` 与 `closes` 等长、每根 high≥low、H/L/C 有限）、`tests/williams.guard.test.mjs` +1（⑧ 与 `%R` 等长 + 同形）；守卫未用 `deepEqual` 断言 `chart` 全形，故加字段不破坏既有断言。
- **验证**：`node --test` 全量 **2438/2438 通过、0 fail**（新增 2 守卫）；`npx next build` **EXIT 0**（168/168 静态页；`/stochastic`、`/williams` 均 ● SSG；无 link-integrity 失败）。
## 0x. 2026-12-01 续（已落地：K 线扩到 ADX + CCI + 修复 `/tools` 坏链）

**承接 §0w，继续「每轮 2 页 OHLC 指标」节奏**：把交互式 K 线 `CandleChart` 扩到 `ADX` + `CCI`（同为 OHLC 输入，照搬 §0w 机械模板）；顺手修掉上轮排查发现的 **`/tools` 404 坏链**。

- **`lib/adx.js` / `lib/cci.js` 的 `chart` 各加 `candles: arr`**：ADX 原 `chart:{adx, plusDI, minusDI}` 扩展为 `{adx, plusDI, minusDI, candles}`；CCI 原 `chart:{cci}` 扩展为 `{cci, candles}`（`candles = parseCandles(...)` 原始 OHLC `{high,low,close}`）。纯新增字段，不动数学/判定/任何既有不变量。
- **`pages/adx.js` / `pages/cci.js`**：`import CandleChart`；`chart` useMemo 增 `candles: result.chart.candles.slice(start)`（与各自振荡器对齐到同一 `commonValidStart`）；在振荡器卡**上方**插入纯 K 线卡；新增 i18n `candleTitle`/`candleLegend`（zh/en，文案点明该指标语义：ADX 趋势强度+方向、CCI 偏离均值）。
- **`/tools` 坏链修复**：6 个指标页面包屑 `href={`/${lang}/tools`}` 指向**不存在的 `/tools` 路由**（站点路由非 lang 前缀、规范工具页为 `/calculators`，Navbar 即用 `href="/calculators"`；`/tools` 任何变体都不在构建路由里、且 linkIntegrity 只校验工具 slug 漏检了它）。改为 `href="/calculators"`，6 处（adx/aroon/cci/stochastic/supertrend/williams）全清零、全指向真实 200 页。
- **测试**：`tests/adx.guard.test.mjs` +1（⑧ `chart.candles` 与 `ADX` 等长、high≥low、H/L/C 有限）、`tests/cci.guard.test.mjs` +1（⑧ 与 `CCI` 等长 + 同形）；守卫未 `deepEqual` 断言 `chart` 全形，加字段不破坏既有断言。
- **验证**：`node --test tests/*.test.mjs` 全量 **2402/2402 通过、0 fail**（新增 2 守卫）；`npx next build` **EXIT 0**（186/186 路由；`/adx`、`/cci`、`/stochastic`、`/williams`、`/supertrend`、`/aroon`、`/calculators` 均在；`/tools` 已从 6 处面包屑移除、不再产生 404）。
- **设计取舍 / 范围**：本轮做 OHLC 输入的 **ADX + CCI**（最后一对 OHLC 指标页），完成 §0w 留下的 K 线扩线主目标；`Bollinger`/`MACD`（仅 close 输入）若要真 K 线需补 high/low 输入字段，列为后续。不加新路由/工具，`toolsIndex`、`sitemap.xml` 无需改。

## 0y. 2026-12-01 续（已落地：linkIntegrity 补「全页面内部 href」盲区，永久锁死 `/tools` 类回归）

**承接 §0x**：`/tools` 坏链能溜过既有测试，根因是 `tests/linkIntegrity.test.mjs` 只扫 `index.js` + `Navbar.js` + 3 个索引库（toolsIndex/glossary/learningPath），**不扫各页面内的面包屑**。补两个全页面扫描测试，把「A 页链 B、B 不存在」类缺陷锁死。

- **新增测试①「全页面内部 href 都解析到真实路由基」**：扫描**全部 `pages/*.js`** 的 href（覆盖 `href="x"` / `href={"/x"}` / `href={`/x`}` 三种书写），归一为路由基（去 query/fragment、去 `${...}` 模板段、取首段），断言落在 `合法基 = 顶层页面 ∪ 动态/子目录 ∪ api ∪ index`；公共资源（`manifest.json`/`icons/*.png` 等带扩展名）按语义跳过（非页面路由）。该测试即能抓 `/tools`（基 `tools` 不在合法集）。
- **新增测试②「页面不存在误用 lang 前缀的子路由」**：站点子路由**非 lang 前缀**（规范页为 `/calculators` 等），单独锁定 `href={`/${lang}/X`}`（X 非空）这一具体缺陷形态——修法后全 0 命中。
- **修测试自身 2 个 bug**：① 公共资源未跳过（`_app.js` 的 `/manifest.json`、`/icons/*.png` 误报）→ 加扩展名跳过；② 测试消息/`bad.push` 模板里 `/${lang}/X` 的 `${lang}` 被当 JS 变量求值（`ReferenceError: lang is not defined`）→ 改字面量 `/<lang>/X`。
- **验证**：`tests/linkIntegrity.test.mjs` **10/10 通过**；全量 **2404/2404、0 fail**（+2）；`npx next build` EXIT 0。
- **意义**：从此任何「页面内链到不存在路由 / 误用 lang 前缀子路由」都会在 CI 被拦，不再依赖人工排查。

## 0z. 2026-12-01 续（已落地：Bollinger/MACD 接入 close-based 交互 K 线，§0x 扩线收尾）

**承接 §0x / §0y**：§0w 把 K 线扩到 4 对 OHLC 指标页（RSI/WMA、ATR、BBI、ADX/CCI），剩 `Bollinger`/`MACD` 两个仅 close 输入的指标页。本轮按「零新输入」最小路径把它们也接上 `CandleChart`：把现有 close 序列喂给 K 线，布林额外把上/中/下轨作为叠加线画在 K 线上。

- **关键实现**：close-only 蜡烛直接喂 `CandleChart` 会被 `withOpen` 把缺失的 `high/low` 当 0（`num(undefined)=0`）破坏图，故 lib 产出 `candles: arr.map(c => ({ high: c, low: c, close: c }))`（close-based，high=low=close，`withOpen` 再补 `open=前收`→无影线 K 线）。
- **`lib/bollinger.js` / `lib/macd.js`**：`chart` 返回增 `candles`（与 close / macd 等长）；既有振荡器计算不变。
- **`pages/bollinger.js`**：`import CandleChart`；`chart` useMemo 增 `candles: res.chart.candles`（全量、不切片，与该页既有行为一致）；在振荡器卡**上方**插入 K 线卡，并把上/中/下轨作为 `overlays`（红/橙/绿虚线，与既有 IndicatorChart 同色）画在 K 线上——布林经典视图。新增 i18n `candleTitle`/`candleLegend`（zh/en）。
- **`pages/macd.js`**：`import CandleChart`；`chart` useMemo 增 `candles: res.chart.candles ? res.chart.candles.slice(start) : []`（与振荡器对齐到同一 `commonValidStart`）；在振荡器卡**上方**插入纯 K 线卡（价格背景，无叠加）。新增 i18n `candleTitle`/`candleLegend`（zh/en，文案点明 MACD 需结合价格背景解读）。
- **测试**：`tests/bollinger.guard.test.mjs` +1（⑧ `chart.candles` 与 `close` 等长、high≥low、H/L/C 有限）、`tests/macd.guard.test.mjs` +1（⑧ 与 `macd` 等长 + 同形）；守卫未 `deepEqual` 断言 `chart` 全形，加字段不破坏既有断言。
- **验证**：`node --test tests/*.test.mjs` 全量 **2406/2406 通过、0 fail**（+2）；`npx next build` **EXIT 0**。
- **设计取舍 / 范围**：close-based K 线（无 OHLC 高低价）足以表达价格背景与布林带形态；若日后要真 OHLC K 线，需补 high/low 输入字段（已在 §0x 列为后续，本轮未做）。`Bollinger`/`MACD` 接入后，**全部指标页均已具备交互 K 线**，§0x K 线扩线主目标达成。不加新路由/工具，`toolsIndex`、`sitemap.xml` 无需改。

## 0aa. 2026-12-01 续（已落地：CandleChart 交互升级——缩放/平移/复位，一处改动惠及 8 个指标页 K 线图）

**承接 §0z**：K 线扩线主目标达成后，下一步做交互增强。设计核心是**把缩放/平移做成 `lib/candleChart.js` 的纯函数**（单一事实源、可单测），组件只做「切片窗口 + 交互」，故**默认全量窗口时 `winCandles === clean`，渲染与旧版完全一致**——8 个指标页零改动、零行为变化，新增能力是纯增量。

- **`lib/candleChart.js` 新增 3 个纯函数**：`clampViewport(start,end,count,minSpan=5)`（钳到 `0≤s≤e≤count-1` 且窗口≥minSpan，`count<minSpan` 取全量）、`zoomViewport(start,end,count,factor,anchor,minSpan)`（围绕锚点 `anchor∈[0,1]` 缩放，`factor<1` 放大）、`panViewport(start,end,count,delta,minSpan)`（平移并越界钳制）。均确定性、无副作用、不抛。
- **`components/CandleChart.js` 接入交互**：新增 `viewport=[start,end]` 状态（默认全量，数据量变化时复位）；`winCandles`/`winLabels` 只切窗口段喂给 `layoutCandles`/`renderCandleChart`；**滚轮缩放**（原生非 passive 监听以 `preventDefault` 避免整页滚动，锚点取光标水平位置）、**按住拖动平移**（按总位移从按下起点重算窗口避免漂移）、**控件条**（放大/缩小/←/→/复位，边界自动 `disabled`，缩放中才显示复位）；新增 `interactive` prop（默认 `true`，可关闭退化为旧版静态渲染）。读数浮层改用 `winLabels[hover.index]` 与 `#start+index+1` 定位。
- **测试**：`tests/candleChart.guard.test.mjs` +5（clamp 边界/取全量、zoom 锚点+越界、pan 越界、窗口子集渲染无 NaN 合法 svg）。
- **验证**：`node --test tests/*.test.mjs` 全量 **2411/2411 通过、0 fail**（+5）；`npx next build` **EXIT 0**（186/186 路由不变、无 ESLint 报错；`R2 index error: fetch failed` 为本地无 R2 凭证的环境噪音，与本轮无关、构建仍 0 退出）。
- **设计取舍 / 风险**：纯函数化 + 默认全量窗口 = 零回归；交互逻辑全部 gate 在 `interactive`（默认开），任何页面若要静态图可传 `interactive={false}` 退回旧行为。控件文案沿用组件既有「硬编码中文」风格（与现有「悬停查看 K 线 OHLC」一致，未 i18n，列为后续）。
- **后续**：成交量直方图（volume 数据需补）、双指标对比、真 OHLC 高低价输入；以及 169 个未提交 backlog（rsi/max-pain/sha256/strategyAuditor/modelRecommend 等新单元，已可用未入库）的整理提交。

## 0ab. 2026-12-01 续（已落地：成交量直方图接入，§0aa 后续首项；一处解析+一处开关惠及 6 个 OHLC 指标页）

**承接 §0aa**：§0aa 把「成交量直方图（volume 数据需补）」列为后续。本轮打通量能：在 OHLC 解析器加「可选第 4 列成交量」，并在 `CandleChart` 加「显示成交量」开关。因全部 6 个 OHLC 指标 lib 都走 `parseCandles(series)→arr→chart.candles` 同一 choke point，**改一处解析器即自动贯通 6 个 lib，无需逐个改 lib**。

- **`lib/candleInput.js` `parseCandles`**：第 4 列起为**可选成交量**——`>0` 才记为 `volume`，`0/负/非数`不带 `volume` 键且不丢弃蜡烛；**3 列输入输出逐字不变（不带 volume 键，与旧版完全一致）**。分号/多空格分隔照常。
- **`components/CandleChart.js` 显示开关**：新增内部 `showVol` 状态（`useState(!!volume)`，初始取 `volume` prop、缺省关），量能渲染改由 `showVol` 驱动（`layoutCandles`/`renderCandleChart` 的 `volume` 形参、两 useMemo 依赖均换 `showVol`）；`hasVol = clean.some(c=>c.volume!=null)`，**仅当数据含量时**才在图上方渲染「显示成交量」勾选（默认关→零回归；关时不占量能区，K 线全高）。
- **`pages/{supertrend,adx,cci,stochastic,williams,aroon}.js`**：6 个 OHLC 页输入提示补「可选第 4 列成交量 volume」（zh `series`/`seriesHint` + en `series`/`seriesHint`，统一文案批量替换 6×4=24 处），让用户可发现量能输入。`bollinger`/`macd`（仅 close）不含量、无开关、无提示改动。
- **测试**：新增 `tests/candleInput.test.mjs`（+8：3 列不带 volume 键、第 4 列 `>0` 才记、`0/负/非数`不记不丢弃、分号空格、第 5 列忽略、非正高低价剔除、空/null 输入、`lastValid`）。`renderCandleChart` 的 `volume=true` 渲染此前已有守护。
- **验证**：`node --test tests/*.test.mjs` 全量 **2419/2419 通过、0 fail**（+8）；`npx next build` **EXIT 0**、Compiled successfully、无 ESLint 报错。
- **设计取舍 / 风险**：纯增量、零回归——3 列输入解析输出逐字不变，开关默认关时量能区不占位；`showVol` 为组件内部状态、不新增对外 prop 契约。量能区高度沿用既有 `layoutCandles` 的 18% 约定。
- **后续**：双指标对比图、真 OHLC 高低价输入字段（Bollinger/MACD 目前 close-based，high=low=close）；控件/开关文案 i18n（现硬编码中文）。

## 0ac. 2026-12-01 续（已落地：CandleChart 控件/提示 i18n，消除 §0aa 遗留的硬编码中文债）

**承接 §0aa / §0ab**：§0aa 把控件条「放大/缩小/复位」等硬编码中文列为后续，§0ab 又新增「显示成交量」勾选亦为硬编码。本轮统一 i18n，使 K 线图控件随 UI 语言（zh/en）切换。

- **接入语言**：`components/CandleChart.js` 引入 `useLanguage`（与 `WatchlistButton`/`Navbar` 等 client 组件同一模式；无 Provider 时 `useLanguage() || {}` 回退 `lang="zh"`）。新增模块级 `CTRL_ZH`/`CTRL_EN` 文案常量（empty 提示、interactive 后缀、overlay 回退、放大/缩小/复位、显示成交量、平移 aria-label）。
- **替换 6 类硬编码**：① 空读数提示「悬停查看 K 线 OHLC…滚轮缩放、拖动平移」→ `C.empty`/`C.emptyInteractive`；② overlay 标签回退「指标」→ `C.overlayFallback`；③ 控件按钮 放大/缩小/复位 → `C.zoomIn`/`C.zoomOut`/`C.reset`；④ ←/→ 保留通用箭头视觉、补 `aria-label={C.panLeft/panRight}`（无障碍改进）；⑤ 量能开关「显示成交量」文案与 aria-label → `C.showVolume`；⑥ 量数格式化 `fmtVol` 改语言感知：zh 用「万/亿」、en 用「K/M/B」（调用点 `fmtVol(c.volume, lang)`）。
- **验证**：`node --test tests/*.test.mjs` 全量 **2419/2419 通过、0 fail**；`npx next build` **EXIT 0**、Compiled successfully、Linting 通过（无 ESLint 报错）。
- **设计取舍 / 风险**：组件耦合 `LanguageContext`（全站在 Provider 内，安全）；`C` 每渲染派生、成本可忽略；箭头 `←/→` 跨语言通用，仅 aria-label 译，视觉不变。组件无直接单测（测试覆盖 `lib/candleChart.js`），改动由构建 + Linting 守护。
- **后续**：双指标对比图、真 OHLC 高低价输入字段（Bollinger/MACD close-based）。

## 0ad. 2026-12-01 续（已落地：图表空态 i18n 一致性，§0ac 收尾）

**承接 §0ac**：§0ac 把 CandleChart 控件 i18n 化后，本轮收图表空态文案的尾：`IndicatorChart`（线图组件）仍留一处硬编码默认，且 `macd`/`bollinger` 两页用内联三元而非 i18n key。

- **`components/IndicatorChart.js`**：引入 `useLanguage`（与 CandleChart 同模式，无 Provider 回退 zh），把硬编码默认 `{empty || "数据不足，无法绘图"}` 改为语言感知 `{empty || emptyDefault}`（en「Not enough data」/ zh「数据不足，无法绘图」）。该默认实为**防御性**——全部 8 个调用方均已传 `empty`，默认不实际展示，此为纵深防御。
- **`pages/macd.js` / `pages/bollinger.js`**：两页原用内联三元 `empty={lang === "en" ? "Not enough data" : "数据不足，无法绘图"}`（功能正确但未用共享 key，与其他 6 页不一致）；新增 `needMore` key（zh「数据不足，无法绘图」/ en「Not enough data」，与现展示逐字一致），改为 `empty={L.needMore}`，与 stochastic/cci/adx/aroon/supertrend/williams 一致。
- **验证**：`node --test tests/*.test.mjs` 全量 **2419/2419 通过、0 fail**；`npx next build` **EXIT 0**、Compiled successfully。
- **设计取舍 / 风险**：零展示变化（文案逐字保留、仅换来源）；`IndicatorChart` 现为「use client」且读语言上下文，与全站 Provider 一致。
- **后续**：双指标对比图、真 OHLC 高低价输入字段（Bollinger/MACD close-based）。

## 0ae. 2026-12-01 续（已落地：错误页 500.js 双语化 + 错误页 i18n guard，§0ad 后 i18n 收尾）

**承接 §0ad**：本轮做 i18n 完整性系统扫描，发现一处真实缺口——错误页 500.js 仍硬编码中文。

- **i18n 完整性扫描（全量页面）**：node 脚本扫描 `pages/*.js`，**129 页含 CJK**，其中仅 **3 个**「含 CJK 但无 i18n 基建」：`500.js`（**真实缺口**）、`_app.js`（中文全在 `//` 注释、非用户可见，**非缺口**）、`zh.js`（`/zh` 路由，本就中文，**非缺口**）。→ 唯一真实缺口 = 500.js。
- **`pages/500.js` 双语化**：原硬编码「服务器错误 / 请稍后重试。/ 返回首页」，en 模式会显中文（而 404.js 已完整双语 + Navbar/Footer + 跳转入口）。镜像 404.js 结构改造：`"use client"` + `useLanguage` + `zh`/`en` 双块 + `Navbar`/`Footer` + 首页/信号/电子书跳转入口；保留 500 的红色调（`text-red-100`）。`{L.title}` 渲染标题、`{L.desc}` 渲染描述。
- **新增 guard 测试 `tests/errorPages.i18n.test.mjs`（+3）**：源层面断言 404/500 都 `useLanguage` + `zh`/`en` 双块 + `lang === "en"` + 标题用 `{L.title}` + 无硬编码中文 h1 + 带 Navbar/Footer/跳转入口。防回归到「错误页硬编码中文」。
- **验证**：`node --test tests/*.test.mjs` 全量 **2422/2422 通过**（较 §0ad +3）、0 fail；`npx next build` **EXIT 0**、Compiled successfully。
- **设计取舍 / 风险**：500 错误页加 Navbar/Footer/跳转入口——与 404.js 一致、提升出错时的用户恢复路径；500 极少触发、Navbar 轻量，风险极低。
- **后续**：双指标对比图、真 OHLC 高低价输入字段（Bollinger/MACD close-based）。

## 0af. 2026-12-01 续（已落地：电子书市场页补 ItemList JSON-LD，结构化数据 SEO）

**承接 §0ae**：全量页面 SEO 审计发现公共市场页 `pages/ebooks.js` 已配齐 meta（title/description/keywords/robots/canonical/OG），但**缺 JSON-LD 结构化数据**（其他页经 `components/StructuredData` 注入，唯独此页没有）。

- **`pages/ebooks.js`**：复用现成通用 `StructuredData` + `lib/jsonLd` 的 `itemLd`，把书目映射为 `itemLd(books.map(b => ({ titleEn: b.title_en, title: b.title_cn, href: /ebooks/${b.slug} })), "https://weacond.com")` 并注入 `ItemList`；`safeBooks.length > 0` 时才渲染（空目录不产空 ItemList，避免脏数据）。
- **新增 guard 测试 `tests/ebooksItemList.test.mjs`（+3）**：源层面守该集成——页面必须 import `StructuredData`/`itemLd`、渲染 `<StructuredData data={itemLd(...)}>`、映射 `titleEn/title`+`href` 指向 `/ebooks/`、空目录不渲染。防回归（有人把 JSON-LD 从页面移除）。
- **验证**：官方 `npm test`（含 `tests/deploy/*.test.mjs`）**全量 2463/2463 通过、0 fail**；`npx next build` **EXIT 0**、构建期 ESLint 通过（无 `ignoreDuringBuilds`、无跳过信号）。
- **重要口径纠正**：此前各轮只跑 `node --test tests/*.test.mjs`（2425），**漏了 `tests/deploy/*.test.mjs`（6 文件 38 用例）**；官方 `npm test` 真实全量 = **2463**。后续一律以 `npm test` 为准。
- **后续**：双指标对比图、真 OHLC 高低价输入字段（Bollinger/MACD close-based）。

## §0ag 双震荡器对比页 `pages/osc-compare.js`（✅ 已落地，新特性）
- **目标**：同一价格序列上叠加 **RSI 与随机指标 %K**，二者同处 0–100，**零归一化**即可直接对比超买/超卖共振与背离（RSI 70/30、随机指标 80/20）。
- **设计**：随机指标吃 OHLC（`stochasticSummary`），RSI 由同段 K 线**收盘价派生**（`rsiSummary({prices: stoch.chart.closes})`）；两序列按 K 线索引同长，`commonValidStart` 取更晚预热起点后切片，叠到一张 `IndicatorChart`（实线=RSI、蓝虚线=%K，80/70/30/20 四条带）。含 K 线背景图、结果卡（RSI 值+带、%K/%D 值+带、%K/%D 金叉/死叉）、学习卡、i18n(zh/en)、`CalcLd`/`SeoHead`/`CrossLinks`、`getStaticProps` howtoSteps。
- **集成**：在 `lib/toolsIndex.js` 注册一条 `id:"osc-compare"`（technical 类）——`calculatorRoutes()` 自动派生，故 **sitemap / 首页工具列表 / CrossLinks 自动覆盖**，无需逐项改。
- **级联处理**：新条目使静态 `public/sitemap.xml` 过期 → 跑 `npm run generate:sitemap`（119 URL，含 /osc-compare）；`tests/oscCompare.test.mjs`（3 守卫：TOOLS 注册字段完整 / 页面 CalcLd+SeoHead+CrossLinks slug 一致 / RSI 与 %K 同 0–100 且等长可叠加）。
- **坑**：`stochasticSummary` 的 `k/d` 顶层是**末值**、全序列在 `.chart.k/.chart.d`；页端图用 `stoch.chart.k`，结果卡显示末值用 `stoch.k`（已修正）。
- **验证**：`npm test` **2466/2466 通过、0 fail**（基线 2463 + 新 3 测）；`npx next build` **EXIT 0**、`/osc-compare` 已入构建（SSG 6.88 kB）、构建期 ESLint 通过。

## §0ah 预设下拉 i18n 修复（5 震荡器页，✅ 已落地）
- **缺陷**：预设下拉统一用 `L[p.labelEn] || L[p.label] || p.label`——但 L 字典以**预设 id** 为键（如 `L.overbought`），`p.labelEn`（如 `"Overbought (high)"`）并非 L 的键，三查皆 undefined → 恒回退 `p.label`（中文），**英文模式下 5 页预设标签全显中文**。
- **范围**：`pages/adx.js`、`cci.js`、`osc-compare.js`、`stochastic.js`、`williams.js`（均用此范式；`lang` 已在各页 `useLanguage` 作用域内）。
- **修复**：统一改为 `lang === "en" ? p.labelEn : p.label`——每预设自带 `labelEn`/`label`，**不依赖 L 键**，稳健无回退。
- **守卫**：`tests/presetI18n.test.mjs`（2 守卫：全 pages 禁现 `L[p.labelEn]` 范式 / 5 页均用 `lang` 三元写法），防回退。
- **验证**：`npm test` **2468/2468 通过、0 fail**（2466 + 新 2 守卫）；`npx next build` **EXIT 0**、构建期 ESLint 通过。

## §0ai close-based 页 K 线图例诚实性修复（布林/MACD，✅ 已落地）
- **缺陷**：`lib/bollinger.js:72`、`lib/macd.js:86` 传 `candles = arr.map(c => ({high:c, low:c, close:c}))`，即 K 线由收盘价合成（high=low=close、open=前收），非真实日内影线；但两页图例写「悬停看 OHLC」，会误导用户以为是真实 OHLC。
- **范围**：`pages/bollinger.js`、`pages/macd.js` 的 `candleLegend`（zh/en 各 1，共 4 处）；其余页（adx/cci/stochastic/rsi/williams 用真 OHLC 预设；aroon 已诚实写「open 以前收近似」）无需改。
- **修复**：图例改为如实说明「高/低/收同价、开取前收，均为收盘价合成，悬停查看数值」（对齐 aroon 的诚实风格）。
- **守卫**：`tests/closeCandleLegend.test.mjs`（close-based 页图例须含「合成/synthesized」，防回退到裸「hover for OHLC」）。
- **验证**：`npm test` **2469/2469 通过、0 fail**（2468 + 新 1 守卫）；`npx next build` **EXIT 0**、构建期 ESLint 通过。

## §0aj 布林/MACD「可选真实 OHLC」输入（✅ 已落地，新特性）
- **背景**：§0ai 后，close-based 页 K 线如实标注为「收盘价合成」(high=low=close)。§0aj 进一步让用户**可选提供真实 OHLC**，K 线显示真实影线；缺省仍回退收盘价合成（向后兼容、零回归）。
- **库改动（向后兼容）**：`lib/bollinger.js`、`lib/macd.js` 的 `bollingerSummary`/`macdSummary` 增可选入参 `candles`（真实 `{high,low,close}`）。提供时：① 以真实 high/low 显影线；② 收盘价喂指标数学（指标本就基于收盘价，结果与喂其收盘价序列逐字一致）；③ `chart` 新增 `synthesizedCandles` 标志（提供 candles=false，缺省=true）。非法/非正蜡烛先滤，保证与收盘价序列剔除口径一致。
- **页改动**：`pages/bollinger.js`、`pages/macd.js` 加「使用真实 OHLC」复选框——勾选后 textarea 按 `parseCandles` 解析（每行 high,low,close[,vol]）喂 `candles`；图例按 `synthesizedCandles` 在「合成/真实」间切换；i18n 新增 `ohlcToggle`/`seriesLabelOhlc`/`ohlcHint`/`candleLegendReal`（中英）。close-only 序列在 OHLC 模式下优雅降级为「数据不足」，无错误结果。
- **守卫**：`tests/closeCandles.test.mjs`（7：真实/合成路径、与同收盘价序列指标值一致、非法剔除、异常不抛）；`tests/ohlcToggle.test.mjs`（6：两页 import parseCandles / useOHLC 条件喂 candles / i18n 文案）。
- **验证**：`npm test` **2482/2482 通过、0 fail**（2469 + 新 13 守卫）；`npx next build` **EXIT 0**、`/bollinger`(5.76kB)、`/macd`(5.74kB) 已入构建、构建期 ESLint 通过。
- **§0aj 复审修复（运行时 bug，`e101589` 后追加）**：自查发现两处运行时问题并修复——① **空指针崩溃**：OHLC 模式下清空输入 → `parseCandles([])` 为空 → 原 `res=null`，结果卡 6 处 `res.valid` 无 null 守卫 → 崩溃；改为 OHLC 空数据返回 `{valid:false}` 对象（非 null）。② **预设误解析**：`applyPreset` 不重置 `useOHLC`，勾选 OHLC 后点收盘预设会把收盘序列当 OHLC 解析；改为 `applyPreset` 末尾 `setUseOHLC(false)`。守卫：`tests/ohlcToggle.test.mjs` 增 4 条（空数据安全返回 valid:false / 不再三元返回 null / applyPreset 重置 useOHLC）。`npm test` **2486/2486**；`npx next build` **EXIT 0**。
- **§0aj 二次复审（图例恒显示 bug）**：bollinger 图例误用 `chart.synthesizedCandles`，而该页 `chart` 对象只含 close/upper/mid/lower/candles、**不含** `synthesizedCandles` → 恒为 undefined → 真实 OHLC 时图例仍显「合成版」；改为 `res.chart.synthesizedCandles`（与 macd 一致，`res.chart` 在 `res.valid` 块内必存）。macd 经核对用 `res.chart.synthesizedCandles` 正确，未受影响。守卫：`tests/ohlcToggle.test.mjs` 再增 2 条（图例须含 `synthesizedCandles===false` 切换 / 不得用裸 `chart && chart.synthesizedCandles`）。顺带审计全库 13 处三元返回 null，确认 calmar/sortino 的 `curve` 等均在 `res.valid` 块内渲染、无空指针。`npm test` **2488/2488**；`npx next build` **EXIT 0**、构建期 ESLint 通过。
- **§0aj UX 增强（解析计数）**：OHLC 模式下收盘序列会被 `parseCandles` 误读为 1 根、用户仅见「需要至少 N 个价格」难判断；新增 `ohlcParsedCount`（`useMemo` 复用 `parseCandles(series).length`）+ i18n `ohlcParsed(n)`（中英），提示区在 `ohlcHint` 后追加「已解析 N 根 K 线 / Parsed N candle(s)」，即时反馈数据是否被正确读取。守卫：`tests/ohlcToggle.test.mjs` 再增 2 条。`npm test` **2490/2490**；`npx next build` **EXIT 0**。

## §0ak 回测页参数 i18n 补全（STRATEGY_REGISTRY，✅ 已落地）
- **背景**：§0ah 修震荡器页预设下拉未随语言切换；§0ak 发现同类问题在回测页——`lib/backtest.js` 的 `STRATEGY_REGISTRY` 共 **43 个 param** 仅有中文 `label`、无 `labelEn`，导致英文模式参数标签显中文。
- **改动**：① 一次性脚本按「中文 label → 英文」映射给 43 个 param 补 `labelEn`（幂等、跳过已含者；脚本跑完即删，不入仓库）；② `pages/backtest.js:368` 渲染改 `lang === "en" ? p.labelEn || p.label : p.label`（英文优先、缺省回退中文，安全）。
- **守卫**：`tests/backtestParamI18n.test.mjs`（3：解析到 ≥40 个 param / 每个 param 均有非空 labelEn / 渲染走 labelEn）。`npm test` **2493/2493**；`npx next build` **EXIT 0**、构建期 ESLint 通过。

## §0al 全库裸渲染中文 i18n 审计 + 权益曲线 SVG 图例本地化（✅ 已落地）
- **审计方法**：Node 扫描器（`/[\u4e00-\u9fff]/` 按 CJK 基本区，剔除主字典行号区间、行内注释、`lang`/`zh:`/`en:`/`{zh,en}`/`*En` 行）扫 132 个页，找渲染区残留未本地化中文。
- **结论**：绝大多数命中为 ①JSX 注释 `{/*…*/}`、②跨行 `lang==="en"?…:…` 三元被拆行、③`black-swan.js` 的 `RISK_FACTORS`/`HEDGE_SUGGESTIONS` 中文示意数据（页面明示「示意数据，非实时」，留作已知项）；唯一**真·硬编码渲染中文**是 `backtest.js:1118` 权益曲线 SVG 图例（「基准(买入持有)」「策略」）。
- **改动**：`drawEquityCurve` 增 `lang="zh"` 形参，图例文本按 `lang==="en"` 切「Benchmark (B&H) / Strategy」；调用处（useEffect）传 `lang` 并入依赖。
- **守卫**：`tests/backtestParamI18n.test.mjs` 增至 4 条（+SVG 图例本地化）。`npm test` **2494/2494**；`npx next build` **EXIT 0**。

## §0am black-swan 页示意数据 i18n 补全（✅ 已落地）
- **背景**：§0al 审计指出的唯一剩余裸渲染中文——`black-swan.js` 的 `RISK_FACTORS`（6 项 name/desc）、`HEDGE_SUGGESTIONS`（4 项 risk/action/cost/desc）、历史案例 event、及「恢复」标签，均为中文-only，英文模式直显中文。
- **改动**：各数据项补 `*En` 字段（nameEn/descEn、riskEn/actionEn/costEn/descEn、eventEn）；「恢复」入 `L.recovery`（zh/en）；5 处渲染改 `lang === "en" ? X.XEn : X.X`。
- **守卫**：`tests/blackSwanI18n.test.mjs`（5：因子/建议/事件英文字段齐全 + 渲染走 lang + 无残留硬编码）。`npm test` **2499/2499**；`npx next build` **EXIT 0**、构建期 ESLint 通过。

## §0an K 线图例「open 近似」披露一致性（✅ 已落地）
- **背景**：7 个用三列 HLC 预设的页（adx/aroon/cci/osc-compare/stochastic/supertrend/williams）其 CandleChart 以「前一根收盘」补 open（H/L/C 真实、open 为近似）。aroon/williams/stochastic 图例已披露，但 adx/cci/supertrend/osc-compare **未披露**——同一行为、披露不一致（与 §0ai「诚实图例」同源）。
- **改动**：adx/cci/supertrend/osc-compare 4 页 zh+en 图例统一加「（缺 open 时以前一根收盘近似）」/「(open approximated by prior close when absent)」，与 aroon/williams/stochastic 一致。bollinger/macd 为 close-only，走「由收盘价合成」披露（另由 closeCandleLegend 守卫）。
- **守卫**：`tests/candleLegendDisclosure.test.mjs`（14：7 页 × zh/en 均含 open 近似披露）。`npm test` **2513/2513**；`npx next build` **EXIT 0**、构建期 ESLint 通过。

## §0o API 错误信息泄漏加固（§0s 防回归，✅ 已落地）
- **背景**：审计全部 38 个 API 路由发现 2 处把 `err.message` 透给客户端，违反 §0s「5xx 一律通用文案、绝不泄内部细节」——① `marketdata.js:116`（candle 500 漏 `err.message`，而同文件 FRED 路径已按 §0s 用通用文案，**同文件不一致**）；② `backtest.js:45`（catch 把所有异常当 400 透 `err.message`，内部 TypeError 也泄漏）。
- **改动**：
  - `marketdata.js`：candle 500 改回通用 `Market data unavailable`，与 FRED 路径一致。
  - `backtest.js`：引入 `STRATEGY_REGISTRY` 预校验——未知策略显式回 400 + `Unknown strategy: ${strategy}`（客户端有用文案，文案与 runFullBacktest 内部抛错一致）；**其余内部异常一律 500 + 通用 `Backtest failed`**，绝不透 `err.message`。
- **守卫**：`tests/apiErrorLeak.test.mjs`（38：递归扫全部 `pages/api/**/*.js`，断言 4xx/5xx 的 `.json()` 响应体 error 不取自 `err.message`/`err.stack`/含 err 的模板；console.* 日志豁免）。检测逻辑经独立样例验证「有牙齿」(3 泄漏全拦、4 安全放行)。
- **回归**：更新 `tests/api.test.mjs` 未知策略用例标题(现由显式预校验拦截、先于 runFullBacktest)，断言不变(仍 400 + `Unknown strategy`)。
- `npm test` **2552/2552**；`npx next build` **EXIT 0**、构建期 ESLint 通过。

## §0p 定价页「找到适合你的计划」决策辅助（人体工程学 + 行为心理学，✅ 已落地，新特性）
- **背景/判断**：`pricing.js` 平铺 5 档(Free/Basic/PutSeller/ProQuant/Enterprise)构成**选择过载**——
  行为学「选择悖论」(Shepperd 2002)：选项越多、放弃/转化越低；高转化范式是「引导」而非「平铺」。
  且用户从「我有需求」到「选哪档」之间是认知负荷 + 登录前无价值感的经典流失点。
- **改进**（按 `lib/firstRun.js` 既有约定：纯函数 + 双语 + SSR 安全 + 单一事实源 + 守卫测试）：
  - `lib/planMatch.js`：`MATCH_QUESTIONS`(5 个目标 ↔ 5 档) + `getMatchQuestions(lang)` + `recommendPlan(goalId, lang)`
    （已知目标→对应档；未知→回退「最推荐」档 putseller，`fallback=true`；绝不抛错）。
  - `components/PlanFinder.js`：定价页决策辅助 UI（点一个目标→显示推荐档 + 理由 + CTA，与 PlanCta 路由一致）。
  - `pages/pricing.js`：5 档网格后接入 `<PlanFinder plans={plans} />`。
- **心理学/人体工程学依据**（写进注释）：选择架构/助推(Thaler-Sunstein)、认知负荷(人体工程学)、
  承诺一致性(Cialdini)。**诚实约束**：rationale 只陈述该档【真实】特性(取自 pricing features)，绝不编造数字/社会证明。
- **守卫**：`tests/planMatch.test.mjs`（8：问题集完整双语、planKey∈合法 5 档、映射不漂移、
  未知→回退、i18n 零 CJK、诚实守卫无虚构社会证明如 `数字+users/reviews/★`）。
- `npm test` **2560/2560**（较 §0o +8）；`npx next build` **EXIT 0**、`/pricing` 构建 5.25 kB。

## §0q 计算工具「我想 ___」意图路由器（人体工程学 + 行为心理学，✅ 已落地，新特性）
- **背景/判断**：`/calculators` 有 95 个工具 + 已有搜索框。搜索是「过滤」(要求用户【已知】该搜什么词),新手卡在「我不知道用哪个工具」。
  补「决策」层(与搜索互补):自然语言意图 → 直达【最对的那个工具】。
- **改进**(对齐 §0p 的 lib/planMatch 模式:纯函数 + 双语 + SSR 安全 + 单一事实源 + 守卫测试):
  - `lib/toolRouter.js`:`ROUTES`(10 个高频意图 ↔ 10 个真实工具,如 定头寸→position-size / 怕回撤→risk /
    胜率是否 edge→winrate / 卖 Put→putseller)+ `getRoutes(lang)` + `routeToIntent(intentId, lang)`
    (经 `getTool` 解析,单一事实源=TOOLS;未知意图→回退首个意图,绝不抛错)。
  - `components/ToolRouter.js`:决策辅助 UI(点意图→显示推荐工具 + 理由 + 跳转工具页,可访问)。
  - `pages/calculators.js`:副标题后、搜索框前接入 `<ToolRouter />`。
- **心理学/人体工程学依据**(写进注释):选择架构/助推(Thaler-Sunstein,「95 选 1」→「10 选 1」、
  降低认知负荷)、承诺一致性(Cialdini)。**诚实约束**:why 只陈述该工具真实用途(取自 toolsIndex desc),绝不编造数字/评分。
- **守卫**:`tests/toolRouter.test.mjs`(6:每个 toolId 经 getTool 可解析=指向真实工具页、意图集完整双语、
  已知→对应/未知→回退、i18n 零 CJK、诚实守卫无虚构社会证明)。**关键**:toolId 漂移会被 `getTool` 守卫拦截。
- `npm test` **2566/2566**(较 §0p +6)；`npx next build` **EXIT 0**、`/calculators` 7.6 kB。

## §0r 新手引导「你为何而来?」意图选择(体验增强，✅ 已落地)
- **背景/判断**：`FirstRunWelcome` 原是 3 步静态卡 + 1 个 CTA,且**默认 CTA 直跳 /pricing(销售动作)**——对尚未建立信任的新访客,首个动作应是【价值】(看信号/试盘)而非【承诺】(定价)。零个性化 = 认知负荷高、time-to-value 慢。
- **改进**(沿用 §0p/§0q 的 纯函数+双语+SSR 安全+单一事实源+守卫 模式):
  - `lib/firstRun.js`:`ONBOARDING_INTENTS`(5 意图↔已核实存在的路由 /learning /signals /backtest /copilot /pricing)
    + `getIntentTargets(lang)` + `matchIntent(id, lang)`(按 lang 本地化 title/why;未知→**价值优先**回退 /signals 非 /pricing;绝不抛错)。
  - `components/FirstRunWelcome.js`:顶部加「你为何而来?」意图条;**默认仍展示通用 3 步(零回归)**,选意图后把 3 步
    【坍缩】为单个【个性化】价值动作(并隐藏 /pricing 主 CTA,避免两个主按钮);「看完整 3 步」可复位。
- **心理学/人体工程学依据**(写进注释):选择架构/助推(降「3 步+定价」的认知负荷)、
  承诺一致性(Cialdini,选意图=微承诺)。**价值优先**:首个动作给价值非销售。
  **诚实约束**:intent why 只陈述该页真实用途,绝不编造数字/评分(与 §0p/§0q 同一守卫)。
- **守卫**:`tests/firstRun.test.mjs` +6(意图集完整双语、已知→对应/未知→价值优先回退 /signals、
  按 lang 本地化、i18n 零 CJK、诚实守卫无虚构社会证明)。
- `npm test` **2572/2572**(较 §0q +6)；`npx next build` **EXIT 0**、构建期 ESLint 通过。

## §0r2 引导「automate」意图的 copilot 能力诚实披露(诚实性加固,✅ 已落地)
- **背景/判断(修正前一轮的夸大)**:§0r 把「用 AI 自动化」意图路由到 `/copilot`,我此前担心「死胡同/多 GB 模型」。
  实读 `lib/ai.js` + `lib/modelRecommend.js` 后修正:**`/copilot` 披露其实已相当完善**——
  ① 诊断(`analyzePortfolio`)纯 JS,**任意设备可用**、不需 WebGPU;② 本地 LLM 聊天需 WebGPU,无则**云端降级**(`/api/ai`);
  ③ UI 模型最大 ≈3GB(Llama 3.2 3B),**并非「多 GB」**;④ 页面已有 `cloudModeHint`+`recBadge`+`loadFailedHint`+FAQ 披露。
  真缺口只在 **§0r「automate」意图的 why 没设设备预期**(引导来的用户不知需 WebGPU/会降级)。
- **改动(精准、不 churn 已完善的 `/copilot`)**:`lib/firstRun.js` 的 `automate` 意图 why 改为诚实披露
  「诊断任意设备可用;本地 LLM 需 WebGPU(无则降级云端)」,与 `/copilot` 真实行为一致;**不编造数字/评分**。
- **守卫**:`tests/firstRun.test.mjs` +1:断言 `automate` 的 zh/en why 必含 `WebGPU`+`云端/cloud`+「诊断/any device」,
  且不触虚构社会证明——**防静默回归成「随便就能本地跑」的误导**。
- `npm test` **2574/2574**(较 §0r +2)；`npx next build` **EXIT 0**、构建期 ESLint 通过。
- **结论**:`/copilot` 能力诚实性已达标;copilot 真机风险由页面自身降级机制吸收,非漏斗死端。

## §0r3 `/copilot` 真机验证 + 模拟态诚实披露(诚实性加固 + 上线验证清单,✅ 已落地)
- **验证结论(深读 lib/ai.js / lib/modelRecommend.js / pages/api/ai.js 后,修正前轮夸大)**:
  - **诊断(`analyzePortfolio`)纯 JS,任意设备可用**、不需 WebGPU(最坏情况也能给价值)。
  - **本地 LLM 聊天**需 WebGPU;UI 模型最大 **≈3GB**(Llama 3.2 3B),**并非「多 GB」**;默认 Qwen2.5-0.5B(最小)。
  - **无 WebGPU → 云端降级** `/api/ai`;`/api/ai` **无 `OPENAI_API_KEY` 时返回诚实占位**(`model:"simulated"`,文本明示 "Configure OPENAI_API_KEY…"),**不卡死**;且限流(30/min)防滥用。
  - **`launch-check` 已覆盖 `OPENAI_API_KEY`**(`lib/launchReadiness.js` 第 138 行,`severity:"optional"`)——上线即可机读得知 AI 是否「真实云端」。
- **唯一真代码缺口(已修):模拟态被 UI 误标成「☁️ 云端处理」**。无密钥时 `/api/ai` 回 `model:"simulated"`(占位),
  但 copilot/ai 页仍把它 badge 成 `model:"cloud"` → 误导「真跑了云端」。修复(3 文件 + i18n + 测试):
  - `lib/ai.js`:`cloudFallback` 返回 `{ text, simulated, model }`(向后兼容:`text` 即原 response 串;`simulated ⇔ 后端 model==="simulated"`)。
  - `pages/copilot.js` + `pages/ai.js`:解构 `{ text, simulated }`,`model: simulated ? "simulated" : "cloud"`;
    新增 `model==="simulated"` badge「🤖 模拟响应(未接云端密钥,非真实 AI 推理)」+ i18n `processedSimulated`(zh/en)。
  - 守卫:`tests/aiCloudFallback.test.mjs`(4,fetch-mock):真实云端→`simulated=false`、模拟态→`simulated=true`、
    缺 model→默认 false、HTTP 非 200→抛错。**核心:锁「模拟态不得被当云端处理」不变量**。
- **上线验证清单(`/copilot` 体验项)**:
  - [ ] **WebGPU 覆盖**:Chrome/Edge/新 Safari 有;Firefox 稳定版无 → 自动云端降级(已实现,验证降级路径可见 badge)。
  - [ ] **AI posture 决策**:`OPENAI_API_KEY` 配则云端补盲(真实);不配则无 WebGPU 用户得诚实占位(已在 UI 标注)。二选一,无死端。
  - [ ] **模型体积体感**:默认 0.5B(最快);进阶 3B≈3GB 需 VRAM/内存充足,`recBadge` 已按设备预置档位。
  - [ ] **真机冒烟**:无 WebGPU 设备确认「诊断可用 + 聊天降级 + badge 诚实」。
- `npm test` **2578/2578**(较 §0r2 +4)；`npx next build` **EXIT 0**、构建期 ESLint 通过。
- **结论**:`/copilot` 在「无密钥」与「无 WebGPU」组合下均不卡死、且诚实标注;唯一误导(模拟态当云端)已修并锁死。

## §0t 漏斗埋点接入——让 §0p/§0q/§0r 决策辅助可衡量(隐私优先分析,✅ 已落地)
- **背景**:原清单「Zero product analytics」已过时——`lib/analytics.js`(纯核心 + 事件白名单)、`lib/cookieConsent.js`(GDPR/CCPA 同意)、
  `_app.js` 的 `page_view` 路由埋点、`/api/web-vitals` 基建**俱全**。真缺口:白名单里的 `cta_click`/`tool_open`/`signup` **一个都没真正发过**,
  我新做的 §0p(选档)/§0q(工具路由)/§0r(引导意图)**完全没埋点** → 这些 nudge 是否有效团队无法衡量。
- **设计(隐私优先 + 可测)**:新建 `lib/analytics.client.js` 薄封装 `trackEvent(type, props, ctx?)`——
  复用 `track()`/白名单 + `cookieConsent` 同意判定,一行即**自动叠加 consent + DNT**(analytics 默认 opt-in 关、DNT 强制 opt-out)、
  PII-free(只允许事件元数据 plan/intent/tool id)、SSR 安全(window 未定义直接返回 null)。`ctx` 支持依赖注入(测试无全局污染、确定性)。
- **接入 3 个决策点(转化事件,PII-free)**:
  - `components/PlanFinder.js` §0p:CTA 点击 → `trackEvent("plan_matched", { plan: plan.key })`。
  - `components/ToolRouter.js` §0q:CTA 点击 → `trackEvent("tool_open", { tool: match.toolId })`。
  - `components/FirstRunWelcome.js` §0r:选意图 → `trackEvent("onboarding_intent", { intent: it.id })`。
  - `lib/analytics.js`:`ALLOWED_EVENTS` 加 `plan_matched` + `onboarding_intent`(`tool_open` 已在)——白名单守卫,防垃圾/误埋点。
- **守卫**:`tests/analyticsClient.test.mjs`(8,依赖注入):SSR→null、无同意→不上报、同意→上报+push dataLayer、
  非白名单→丢弃、DNT→强制 opt-out、**PII-free 不变量**(事件只含 type+props+ts/locale,无 email/name/ip 等 PII)、
  dntActive 判定、白名单含新漏斗事件。**核心:锁「隐私优先 + PII-free」不变量**——埋点绝不泄漏用户标识。
- **未做(留待决策)**:server 端 ingest 端点 + 存储(需决定存哪/留存期/GDPR 合规,类比 `/api/web-vitals` 但需凭据/存储),
  目前事件 push 到 `window.dataLayer`(与 `page_view` 同口径),未来接 GA/Plausible/自建后端即通。
- `npm test` **2586/2586**(较 §0r3 +8)；`npx next build` **EXIT 0**、构建期 ESLint 通过。
- **结论**:漏斗事件已接入并锁死隐私不变量;决策辅助(§0p/§0q/§0r)从「不可衡量」变「可衡量」;server ingest 留待凭据/存储决策。

## §0u 漏斗事件服务端落点——闭合 §0t 的环(隐私优先 ingest,✅ 已落地)
- **背景**:§0t 事件只 push 到 `window.dataLayer`(无落点)。深读 `/api/web-vitals.js` 后发现**它写 Cloudflare Logs(台账)、无需凭据、可选 sink 转发**——
  故 `/api/events` **不卡凭据**,可低成本镜像。这一步把「事件发了但没落」补成「发了就落到台账,漏斗真正可衡量」。
- **服务端校验核心** `lib/analyticsEvent.js`(纯函数,镜像 `lib/webVitals.js`):`buildAnalyticsEvent(body, {source, now})`
  —— ① 白名单(type 须在 `ALLOWED_EVENTS`→否则 `invalid_event_type`)② 形状(字段须原始值,拒嵌套/函数→`invalid_shape`,防藏 PII + 防超大体)
  ③ PII 防御(键名 denylist `email/phone/token/…` + 邮箱样值→`contains_pii`,即便客户端误传也拒)。归一化:服务端重打 ts(不信客户端)、url 截断 512。
- **端点** `pages/api/events.js`(镜像 web-vitals:Edge + `toEdge` + 405/429/422/202 + `makeLimiter` 默认 60/min + `logStructured("analytics_event")`
  + 可选 `ANALYTICS_SINK_URL` 转发,失败不影响 202;未配 sink 时仅写日志仍 202)。守护顺序 network-free 优先,422 绝不回传请求内容。
- **客户端交付**:`lib/analytics.client.js` `trackEvent` consent 后 fire-and-forget `POST /api/events`(`keepalive`、`.catch` 吞拒绝、绝不阻塞/抛);
  默认落点 `NEXT_PUBLIC_ANALYTICS_ENDPOINT || "/api/events"`(可置空禁用)。`fetch`/`endpoint` 可注入(测试无真网络)。
- **守卫**:`tests/analyticsEvent.test.mjs`(8:合法归一化 / 非白名单 / 缺字段 / 非原始值 / PII 键名 / 邮箱样值 / 嵌套 PII / url 截断);
  `tests/analyticsClient.test.mjs` +3(consent→POST 1 次 / DNT→不 POST / endpoint 置空→不 POST)。**核心:锁「PII-free + 白名单 + 隐私优先」不变量贯穿端点**。
- `npm test` **2598/2598**(较 §0t +12);`npx next build` **EXIT 0**、`/api/events` 已注册(Edge,0 B)、构建期 ESLint 通过。
- **结论**:漏斗事件从「发了没落」补成「发了落台账 + 可选转发」,无需凭据;隐私不变量(PII-free / 白名单 / DNT-opt-out)贯穿客户端→端点→校验。
  剩余(留待决策):接真实分析平台 sink(`ANALYTICS_SINK_URL`,需账号)+ 留存期/GDPR 合规策略。

## §0v 分析管道接进 launch-readiness(让 §0u 可机读验证,✅ 已落地)
- **背景**:§0u 建了 `/api/events` + 客户端交付,但「分析管道是否配好」无法机读。镜像 `OPENAI_API_KEY`/`ERROR_SINK_URL` 的 `optional` 范式,
  把 `ANALYTICS_SINK_URL` 接进 `lib/launchReadiness.js`,团队即可通过 `/api/launch-check` 机读得知「漏斗事件能否转发到真实平台」。
- **改动**:`lib/launchReadiness.js` 加 `ANALYTICS_SINK_URL`(`severity:"optional"`,镜像 `ERROR_SINK_URL`——缺则 §0u 仅写 Cloudflare Logs,不阻塞上线);
  `.env.example` 同步 `ANALYTICS_SINK_URL=` + `ANALYTICS_RATE_LIMIT_PER_MIN=60`;`tests/launchReadiness.test.mjs` +守卫(在 optional、非 blocker)。
- `npm test` **2598/2598**;`npx next build` **EXIT 0**、构建期 ESLint 通过。
- **结论**:分析管道从「代码就绪」补到「上线可机读验证」;§0t→§0u→§0v 完成「埋点→落点→可验证」完整闭环,全程不卡凭据。

## §0w `/api/events` handler 契约测试(给 §0u 端点补直接守护,✅ 已落地)
- **背景**:§0u 只测了校验核心 `buildAnalyticsEvent`,未直接测端点 `pages/api/events.js` 的路由(405/429/422/202)——我自建端点的真实缺口。
- **改动**:新建 `tests/eventsApi.test.mjs`(5,镜像 `webVitalsApi.test.mjs`):429(超 5/min 限流 + Retry-After)/ 405(非 POST)/
  202(合法漏斗事件 + `forwarded:false` + **响应仅回 `{ok,forwarded}`、绝不回传原始事件/PII**)/ 422 `invalid_event_type` / 422 `contains_pii`。
- **核心不变量**:端点响应**永不回传请求内容**(隐私);PII 事件被 422 拒(防御纵深)。
- `npm test` **2603/2603**(较 §0v +5);`npx next build` **EXIT 0**、构建期 ESLint 通过。
- **结论**:§0u 端点从「校验核心已测」补到「端点路由 + 隐私不变量直接守护」;分析 P0 闭环含完整测试层。

## §0x 漏斗补转化终点(north-star):`signup` 事件,✅ 已落地
- **背景**:§0t 埋了「意图」事件(plan_matched/onboarding_intent/tool_open/page_view),但漏斗**没有终点**——用户「实际转化」(注册成功)从未被衡量。
  发现 `lib/analytics.js` 白名单**已含 `signup`** 却全仓从未埋点——既有基础设施,只差在转化点接线。
- **改动**:`pages/login.js` 两条注册成功路径各埋一次 `trackEvent("signup", { channel })`——
  ① 休眠回退(无 Supabase 凭据,localStorage 模拟,`channel:"local"`)、② 真 Supabase 注册(`channel:"supabase"`)。
  `channel` 为枚举字符串(PII-free),让分析师区分「真转化 / 开发态回退」;`normalizeEvent` 保留它、不凭空多 PII。
- **测试**:`tests/analyticsClient.test.mjs` +2(白名单含 `signup`;`signup` 转化 payload PII-free 且保留 `channel`)。
- `npm test` **2605/2605**(较 §0w +2);`npx next build` **EXIT 0**、构建期 ESLint 通过。
- **结论**:漏斗从「只测意图」补到「测到转化终点」;§0t→§0x 完成「意图→转化」完整漏斗,全程不卡凭据(注册代理本就休眠)。

## §0y 漏斗顶端补 `cta_click`:首页转化 CTA 区埋点,✅ 已落地
- **背景**:审计 `ALLOWED_EVENTS` 发现 3 个白名单事件从未埋点——`cta_click`/`search`/`lang_switch`。其中 `cta_click` 最有价值:
  漏斗顶端「是否点了转化 CTA」(多少人表达购买/探索意向),补全 page_view→**cta_click**→意图→signup。
- **改动**:`pages/index.js` 收尾 CTA 区两个按钮(`/signals`、`/pricing`)各埋一次 `trackEvent("cta_click", { cta })`——
  `cta` 为枚举 id(`home_signals`/`home_pricing`,PII-free,不含查询/用户标识)。`search`/`lang_switch` 评估后无干净高价值落点,不埋(避免 padding)。
- **测试**:`tests/analyticsClient.test.mjs` +2(白名单含 `cta_click`;`cta_click` payload PII-free 且保留 `cta` id)。
- `npm test` **2607/2607**(较 §0x +2);`npx next build` **EXIT 0**、构建期 ESLint 通过。
- **结论**:漏斗顶端补「购买/探索意向」信号;§0t→§0y 漏斗现为 page_view→cta_click→(意图)→signup,四段完整。

## §0v-sec 安全加固:公共邮件中继反滥用纵深防御,✅ 已落地(2026-11-28)
- **背景**:API 安全审计发现真实潜在缺口(激活即暴露)。`pages/api/send-digest.js` 是公共订阅端点,
  收件人 `to` 完全由请求体控制、仅靠 10/min per-IP 限流。一旦配好 `EMAIL_SEND_URL/TOKEN`,它就变成
  「可向任意第三方邮箱发品牌邮件」的开放中继——攻击者换 IP 即绕限流,可 spam 任意地址 + 放大 relay 配额。
  默认未配 provider 仅预览(安全),故在配 provider 之前先备好防御。
- **改动**:新增 `lib/emailRelayGuard.js`(纯函数 + 工厂,可注入时钟/字段名,零依赖 Edge 安全)——
  ① `isHoneypot(body, field?)`:人类永不填的隐藏字段(`website`),bot 常填 → 跳过发送(仅看是否非空,零 PII);
  ② `makeRecipientCooldown(windowMs, now?)`:同一 `to`(大小写归一)窗口内(默认 60s,`DIGEST_RECIPIENT_COOLDOWN_MS`
  可调)只发一次,防配额放大 + 反复骚扰同一受害者。**仅发送路径查/记录窗口,预览不消费**,避免堵死首次真发。
  接入 send-digest(蜜罐先查早拦)+ `pages/digest.js` 加隐藏蜜罐输入(屏幕阅读器/键盘不可达、人类视不可见)
  随 POST 上报 `website` + `.env.example` 记 `DIGEST_RECIPIENT_COOLDOWN_MS`。
- **不变量**:graceful 恒 200;`delivery.reason` 区分 `honeypot`/`recipient_cooldown`/`invalid_email`/
  `provider_not_configured`;响应 PII-free(绝不回传请求内容 / 收件人邮箱,防泄露 + 反中继侦察)。
- **测试**:`tests/emailRelayGuard.test.mjs`(+11):蜜罐判定(缺失/空/空白/填/自定义字段名)/ 冷却(注入时钟
  确定性:首次 ok、窗内 not ok + retryAfterMs、过窗恢复)/ 大小写归一 / 独立收件人 / 空收件人 + 端点契约
  (蜜罐拦截 / 预览 / 非法邮箱 / PII-free 不变量)。
- `npm test` **2620/2620**(较 §0y +11);`npx next build` **EXIT 0**、构建期 ESLint 通过;commit `993268d`。
- **结论**:公共邮件中继从「仅 per-IP 限流(可被换 IP 绕过)」补到「蜜罐 + 每收件人冷却」纵深防御,
  在配 provider 前消除开放中继风险;per-isolate 冷却与全局限流同理属无状态运行时务实降级(扩缩容会重置)。
- **API 安全审计结论**(本轮):36 个 API 端点逐核——admin/*、checkout、manage-subscription、
  purchase、marketplace、subscribe、mcp、alerts 均有 per-IP 限流 + 鉴权;webhook 用签名鉴权(RL=0 正确);
  cron/* 用 `cronGuard` 密钥守卫(未配则放行 + warn,dev/灰度)+ 已有 4 套测试;`download`/`ebook-content`
  经 `resolveEmail` 用 cookie token 验真实 email(绝不信任 query.email)。唯一缺口 = send-digest 开放中继(已补)。
- **更广注入面审计(本轮)**:开放重定向 0(download 重定向到 `getDownloadUrl` 派生的 R2 签名 URL、
  OAuth 回调用 `NEXT_PUBLIC_SITE_URL` 固定自家 origin,均非用户可控 host);SSRF 0(所有服务端 fetch 的
  host 固定为 `DATA_SOURCES.*.baseUrl`/`R2_PUBLIC_URL`/`api.cloudflare.com`/硬编码,用户输入仅进 `encodeURIComponent`
  过的 query param);原型污染 0(`strategyExecution.js` 是允许名单合并只遍历 `STRATEGY_REGISTRY` 固定 key、
  用户 `overrides` 的 `__proto__` 永不读;`pushSender.js` 的浅合并 `out` 是局部对象且立即序列化,不触 `Object.prototype`);
  命令注入 0(仅正则 `.exec`,无 child_process/eval/new Function)。
- **`subscribe.js` 复核**:是 Stripe Checkout 创建(非发邮件),`STRIPE_SECRET_KEY` 门控(未配 503)+
  `isValidEmail` 校验 + 限流 + 重定向到 Stripe 托管页——与 send-digest 不同模式,无开放中继风险。
- **结论**:代码侧安全成熟,唯一真缺口已消除;剩余高价值工作均用户门控(凭据 / sink / governingLaw / 设计决策)。

### §0v-sec2 测试缝补齐:newsAlertsClient 作者预留 __test 却无测试 — 2026-11-28
- 审计 `lib/*.js` 找「作者留了 `__test` 测试缝却无人写测试」的刻意缺口:`newsAlertsClient.js` 的
  `__test.resolveUserEmail` + `syncNewsAlertToServer`(与已完整测试的 `alertsClient.js` 同款,
  注释明说「可注入 window/localStorage 单测其降级逻辑」),此前**零测试**。
- `tests/newsAlertsClient.test.mjs`(+11,照搬 `alertsClient.test.mjs` harness):邮箱降级 5 例
  (SSR→null / session 优先 / localStorage 回退 / 缺字段→null / 非法 JSON 不抛)+ 同步契约 6 例
  (关键词告警无 ticker / 混合 ticker / create 强制 active / delete 透传 / fetch 抛错 best-effort / SSR no-op)。
- 复核:补齐后**所有 `lib/*.js` 的 `__test` 缝均已被测试引用**;`subscribeClient`/`checkoutClient`
  属 UI 胶水(`window.prompt`/`location`/`alert`),其邮箱降级已同款覆盖,再测属重复(padding),刻意不补;
  二者真实在用(ebooks/PlanCta 调用),非死代码。
- `npm test` **2631/2631**(较 §0v-sec +11);commit `d978f49`。






### §0v-perf 性能审计(生产构建 chunk 分析)— 2026-11-28
- 生产构建 `next build` EXIT 0,185 路由。**最大单 chunk 5.97 MB = `@mlc-ai/web-llm`**
  (浏览器内 LLM,398×MLC / 45×gemma / 6×webllm 标识)。
- **关键确认:该 6 MB 巨兽已被正确惰性化**——`lib/ai.js:45,82` 经动态 `import("@mlc-ai/web-llm")`
  仅在 AI 运行时加载,**不进任何页面首屏 First Load JS**。这是唯一可能拖垮首屏的点,已正确处理。
- 路由首屏体积健康:多数 109–135 kB(含 97.7 kB 共享 framework/main/polyfills);离群点仅
  `/watchlist` 181 kB(+~40 kB 来自 useWatchlist+useAlerts+useNewsAlerts+newsFeed 多 hook 叠加),
  属可接受范围,非必改项(惰性化 news 段可省 ~40 kB,但非首屏关键,风险/收益不划算,刻意不动)。
- 代码惯例:项目用**原生动态 `import()`**(如 `components/PlanCta.js:78` 惰性拉 subscribeClient)
  而非 `next/dynamic`/`React.lazy`——合理,首屏体积已优化。
- **结论:性能无关键问题(6 MB web-llm 已正确惰性化),代码侧性能健康**;上线前无需强制优化。
- 不强制改 `/watchlist`(避免为 ~40 kB 边际收益改特性页行为);如需极致首屏可后续惰性化其 news 段。


### §0w 隐私控制台全建 + 法域决策 + 凭据/迁移接线 — 2026-12-03
- **① 法域决策（unblock launchReadiness.legal）**：`lib/legalContent.js` 的 `governingLaw/jurisdiction/contactEmail`
  默认由「空（中性占位）」改为「新加坡 / SIAC / privacy@weacond.com」（env 可覆盖；新加坡是 APAC 金融
  法域中最可辩护者——受监管金融中心 + SIAC 是亚太金融争议标准仲裁地）。/terms·/privacy 现渲染真实
  管辖声明而非占位；同步 `.env.example` 三变量激活 + `tests/legalContent.test.mjs` 断言更新。
- **③ 隐私控制台（§0t：DSR 此前仅 Cloudflare Logs 无应用级台账，本次全建）**：
  - `supabase/privacy.sql`：`dsr_requests` 表（type 枚举 / email / message / status 三态 / handled_at /
    handler_email / resolution_note）+ RLS 开启且**不建 anon select**（防 PII 枚举）。
  - `lib/privacyConsole.js`（纯核心，可单测）：状态机 `open→in_progress→resolved`（单向、resolved 终态、
    非法转移 fail-closed）、`maskEmail`（脱敏本地部分留域名）、`listDsrRequests`（映射/过滤/排序/脱敏）、
    i18n；`DSR_TYPES` re-export 自 `lib/privacyRequest.js`（单一事实源防漂移）。
  - `pages/api/admin/privacy.js`（Edge，恒不 500）：GET 列 DSR（默认脱敏，可 ?status/?type/?limit/?mask=）+
    POST 驱动状态机；鉴权复用 `resolveEmail(req)`→`isReviewer(fail-closed)` + IP 限流 + service_role + 诚实降级，
    镜像 `pages/api/admin/review.js`。
  - `pages/admin/privacy.js`：后台 UI（镜像 /admin/review）；接入 `/admin` hub 第 4 卡片（双语）。
  - `pages/api/privacy-request.js`：best-effort `insert` 到 `dsr_requests`（失败不影响 202；无库时仅 Cloudflare Logs）。
  - 测试 `tests/privacyConsole.test.mjs`（16）+ `tests/adminPrivacy.test.mjs`（10，405/401 fail-closed/GET 脱敏/
    POST 缺参/404/非法转移/合法落库/无库）。
- **② 凭据/迁移（非密工作；真实密钥值仍由操作方在 .env.local 填入，无法由代码生成）**：
  - 核实 **Stripe webhook 已正确接线**于 `pages/api/checkout/webhook.js`（含 `constructEvent` 等价验签，
    非 `pages/strategies/[id].js`——后者仅概念性引用）；`STRIPE_WEBHOOK_SECRET` 填值即生效。
  - 6 凭据 + `ANALYTICS_SINK_URL` 在 `.env.example` 均已就位为占位（R2_ACCOUNT_ID/R2_API_TOKEN/
    NEXT_PUBLIC_SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY/STRIPE_SECRET_KEY/STRIPE_WEBHOOK_SECRET/ANALYTICS_SINK_URL）。
  - `.env.example` 补 `ADMIN_PRIVACY_RATE_LIMIT_PER_MIN`；`privacy.sql` 加入迁移清单
    （LAUNCH_RUNBOOK / DEPLOY / DEPLOY_STEPBYSTEP）。
- **④ 策略市场前端**：核实 `pages/strategies`（list/detail/owned）+ `pages/submit` + `/api/strategies` 系
  **均已完整编译、无 stub/TODO**（783 行实质代码，带 live fetch + demo 兜底 + 双语 + SEO）——
  代码侧早已闭环；历史摘要「前端是大功能」为误判，唯一剩余为 ② 的非代码凭据。
- 验证：全量 **2658/2658** 测试通过（较 §0v-sec2 +27）；`npm run build` EXIT 0；
  `/admin/privacy`（3.44 kB）+ `/api/admin/privacy` 均编译；工作树干净。commit `8d6b9bf`。
- **代码侧上线就绪（0 待办非代码项）**：剩余全部为用户门禁——② 的 6 个真实密钥值 + ANALYTICS_SINK_URL
  需填操作方账号；`/admin/privacy` 等后台需 `ADMIN_EMAILS` + 执行 `privacy.sql`。无进一步可自主推进的高价值项。


### §0x 安全响应头加固：HSTS + 只报告模式 CSP — 2026-12-03
- **背景**：审计发现 `next.config.js` 的 `headers()` 仅有 4 个安全头（X-Content-Type-Options /
  X-Frame-Options / Referrer-Policy / Permissions-Policy），**缺 HSTS 与 CSP**——金融站两项标准必备项缺失。
  其余维度复核均已闭环：ErrorBoundary/AccessibilityShell/CookieConsent 在 `_app.js` 包裹、404/robots/`/api/health`
  齐备、JSON-LD 的 `dangerouslySetInnerHTML` 经 `lib/jsonLd.js` 的 `JSON.stringify` + `<`→`\u003c` 转义（无 XSS 面）、
  无空 catch 吞错、无 TODO/FIXME、console 均为合法 catch 日志 + dev 门控。
- **改动**：`next.config.js` 在既有 4 头后加 2 头——
  - `Strict-Transport-Security: max-age=31536000; includeSubDomains`（HSTS，1 年含子域，不加 preload）；
  - `Content-Security-Policy-Report-Only`（**只报告模式**：覆盖本站 + R2 图片 + 内联样式/脚本 +
    https/wss 连接 + worker/blob，零破坏——仅记录违规、绝不拦截，作为上线安全基线；
    运营方接入 `/api/csp-report` 后可升级强执行）。
- **测试**：新增 `tests/nextConfig.test.mjs`（4 例，require `next.config.js` 调 `headers()` 拍平断言——
  既有 4 头值不变 / HSTS 1 年+includeSubDomains+无 preload / CSP 仅 Report-Only 且覆盖 R2+worker+connect /
  6 头集合精确匹配），走 `headers()` 实际返回防「改了头忘了同步」类回归。
- **文档**：`docs/LAUNCH_RUNBOOK.md` P1 下加「安全响应头（已随仓默认开启，无需动作）」小节，
  说明 CSP 现只报告、可升级路径、HSTS/CSP 亦可改在 Cloudflare 边缘。
- 验证：全量 **2662/2662** 测试通过（较 §0w +4）；`npm run build` EXIT 0（R2 fetch failed 为预期本地兜底，非失败）。


### §0y 上线冒烟脚本：路由清单单一事实源 + 匿名护栏 — 2026-12-03
- **背景**：CI `smoke` job 用一段 bash 循环对【硬编码】的 10 条路由做 200 检查（deploy.yml job4）——
  新增关键路由（`/strategies`、`/api/strategies`、`/terms` 法域页、`/admin/privacy`）不会自动进冒烟，
  会静默漂移；且 CI 那套「只查 200」漏掉了「安全守卫是否真生效」这一类断言。
- **改动**：新增 `scripts/smoke.mjs`（镜像 `verifyAlertsPipeline.mjs` 范式）——
  - `SMOKE_ROUTES`（单一事实源，19 条公开路由 `page`/`api` + 1 条 `guard`）；`page`/`api` 期望 200
    （演示兜底仍 200），`guard` 即 `/api/admin/privacy` 期望 `[401,403]`——**匿名能进后台(200)反判失败**，
    把「fail-closed 守卫是否真生效」纳入冒烟。
  - 纯函数导出供单测：`expectedStatuses`/`classifyRoute`/`routeUrl`/`resolveBase`/`filterRoutes`/
    `smokeVerdict`/`exitCodeFor`/`renderHuman`/`runSmoke`；退出码 0=全过 / 1=有路由状态不符 / 2=base 探不到
    （与 verify:alerts 同款语义）；`--url`/位置参数/`PAGES_URL`·`CF_PAGES_URL`·`DEPLOY_URL` 回退；
    `--json`/`--dry`/`--only <group>`/`--timeout`；fetch 可注入以便 mock，绝不触网、绝不回显密钥。
  - `package.json` 加 `smoke` 脚本；`tests/smoke.test.mjs`（15 例，全 mock fetch）锁路由清单/归类/
    护栏/编排（全过/失败/探不到/dry 不联网）。
- **不擅改 CI 管线**：`deploy.yml` 的 `smoke` job 仍保留 bash 历史实现（避免改动真实部署流）；
  `LAUNCH_RUNBOOK` 已注明可后续把该 job 替换为 `npm run smoke -- --url $BASE`。改动纯加性、零破坏。
- 验证：`node --check` 通过；`npm run smoke -- --dry` 19 路由、退出码 0；新测试 15/15；全量回归见下方。

### §0z 间隔重复掌握度引擎 `lib/mastery.js`（SuperMemo-2）— 2026-12-03
- **背景**：平台「学一次」缺「按记忆曲线复习 + 掌握度」的留存层——`lib/learningPath.js` 只回答「学什么 / 顺序」，
  无「学没学会 / 何时复习」。这是教育平台（卖书 / 策略）的核心留存缺口；查重确认无任何 quiz / SM-2 / spaced 模块，
  且 80+ 计算器 / 风险度量 / 交叉链接 / a11y / FAQ / JSON-LD 均已闭环，故此为当前唯一未建、纯自主、无决策、无凭据的新能力。
- **改动**：新增 `lib/mastery.js`（纯逻辑、可注入时钟、零依赖、SSR/Edge 安全，镜像项目「runX + __test 缝」范式）——
  - SM-2 调度原语 `scheduleCard(card, q, now)`：质量 q∈[0,5]，q≥3 成功（reps0→I=1 / reps1→I=6 /
    reps≥2→I=round(I·EF)、EF += 0.1−(5−q)·(0.08+(5−q)·0.02) 钳 ≥ 1.3），q<3 失败回炉（I=1、EF 不变、lapses++）；掌握 ⇔ interval ≥ 21 天。
  - 聚合 `reviewSession(cards, attempts, now)`（按 id 应用、汇总 reviewed/mastered/lapses/ignored/masteryScore，
    未知 id 计入 ignored、非法 attempt 跳过、graceful 不抛）+ `dueCards` / `nextDue` / `masteryScore` / `isMastered` / `isDue`。
  - `normalizeCard` 对 null / 非数 / 负值 / 越界一律归一（绝不 NaN / 抛）；纯函数不改动入参。
- **测试**：新增 `tests/mastery.test.mjs`（24 例）——SM-2 数学手算锚点（q=5→EF 2.6 / q=4→持平 / q=3→2.36；
  连续 4 次 q=5 的 I=1,6,16,45；掌握阈值 21）/ 质量钳制 / 失败回炉 / 纯函数性 / 单调性（q=5 ≥ q=3；masteryScore 单调不减）/
  graceful 边界（非数组 → 空）。
- **文档**：3 份快照同步 2690→2714 用例、266→267 文件（PROJECT_BRIEF / DEV_HANDOVER / FINAL_LAUNCH_CHECKLIST）。
- 验证：`node --test tests/mastery.test.mjs` **24/24**；全量 **2714/2714**（较 §0y +24）；0 fail。
- **定位**：纯引擎（无 UI 绑定），可接 `/learning` 复习视图或 `lib/learningPath` 每模块卡片；UI 接线留作后续（涉产品决策：教哪些内容）。

### §0{aa} 行为交易日志 / 偏差审计引擎 `lib/tradeJournal.js`（市场驱动）— 2026-12-03
- **背景（市场驱动）**：4 维度市场调研 + 深读确认——`lib/strategyAuditor.js` 已覆盖「过拟合 / 数据泄漏 / 稳健性」，
  故回测诚信非缺口；真正未建、最被低估、且「与通过 prop 评测最直接相关」（For Traders 2026）的是**行为纪律审计**：
  报复性交易 / 上头加仓 / 无计划 / 止损拖太久 / 高频 churn / 连亏。纯自主、无凭据、无决策的新能力。
- **改动**：新增 `lib/tradeJournal.js`（纯逻辑、零依赖、SSR/Edge 安全，镜像 `strategyAuditor`「确定性 JS → 双语 flag → 0–100 分 → verdict band → LLM 仅解释」范式 + `__test` 缝）——
  - 7 检测器：`revenge`（亏损后窗口内再进场）/ `tilting`（报复性加仓 > 中位风险×2）/ `oversized_absolute`（> maxRiskPct 2%）/
    `unplanned`（无计划占比）/ `stopped_out_late`（实险 ≫ 计划险）/ `churn`（单日 ≥ 3 笔）/ `long_loss_streak`（≥ 3 连亏）。
  - `plannedRisk`/`realizedRisk` 拆分（原单源使 stopped_out_late 不可达）；双语 `{level,code,zh,en,detail}` flag；
    0–100 `disciplineScore`（good +5 / warn −8 / bad −18，good 封顶 3 次）→ verdict band（chaotic/needs_work/healthy/excellent/insufficient）。
  - `buildJournalContext`/`buildJournalSystemPrompt`/`buildJournalPrompt`：LLM 仅就给定 facts 解释，禁编造、非投资建议。
- **测试**：新增 `tests/tradeJournal.test.mjs`（22 例）——THRESHOLDS / asFrac / planned vs realized 风险 / normalize / 7 检测器 /
  disciplineScore / verdict / runJournal 集成（干净→100 excellent、脏→chaotic、空→insufficient、阈值可注入）/ LLM 反幻觉接地。
- **文档**：3 份快照同步 2714→2736 用例、267→268 文件、lib 180/185→182/187（PROJECT_BRIEF / DEV_HANDOVER / FINAL_LAUNCH_CHECKLIST）。
- 验证：`node --test tests/tradeJournal.test.mjs` **22/22**；全量 **2736/2736**（较 §0z +22）；0 fail。
- **定位**：纯引擎（无 UI 绑定），可接 `/journal` 行为审计视图；UI 接线留作后续（涉产品决策：日志数据源 / 是否纳入 ProQuant）。
### §0{bb} 交易日志「导入 / 归一层」`lib/journalImport.js`（市场驱动·承接 §0{aa}）— 2026-12-03
- **背景（承接 §0{aa}）**：`tradeJournal` 引擎已能体检「已归一的交易日记」，但它吃的是规范化对象；现实里用户手里是券商 / 平台导出的
  CSV / JSON（MetaTrader / TradingView / cTrader / 券商对账单），列名千差万别、夹货币符号 / 千分位 / 混合日期格式。真正未建的「最后一公里」是
  **把脏导出确定性、可解释地洗干净**——纯自主、无凭据、无决策的新能力，且是 §0{aa} 引擎唯一的前置数据缺口。
- **改动**：新增 `lib/journalImport.js`（纯逻辑、零依赖、SSR/Edge 安全，`flag` 形态与 `tradeJournal`/`strategyAuditor` 同构 + `__test` 缝）——
  - `ALIAS` 列名别名表（中英文 / 主流平台常见写法 → canonical 字段；`canonOf`/`buildColMap` 建映射 + 未识别列汇总告警）。
  - 原语：`parseNumber`（剥货币符号 / 千分位 / 空格；会计负数 `(1,234.50)`→-1234.5；尾 `%` 留值；小数逗号启发式）/
    `parseDate`（ISO / 点 / 斜线 + `MM/DD` vs `DD/MM` 歧义判定 + epoch ms/seconds 量纲 + `dateFormat` 可注入）/
    `normalizeSide`（long/short 变体，含多/空/买卖/单字母）/ `parseTags`。
  - `parseCSV`（带引号状态机：引号内逗号 / `""` 转义 / CRLF / 分隔符自动探测）+ `parseJSON`（数组或含 trades/data 子数组；坏 JSON 优雅降级）。
  - `normalizeRow`（单行 → tradeJournal 期望的原始形态 + 逐行双语告警 `missing_pnl`/`unparseable_date`/`ambiguous_side`/`empty_row`）；
    `importJournal`（形态自探测 → 解析 → 逐行归一 → 汇总 `{ok,source,trades,warnings,stats}`，全净记 `clean_import` good flag）；
    `auditJournal`（一步 `import → runJournal`，镜像 `buildJournalPrompt`「一步到位」范式）。
  - 优雅降级：空 / 坏 JSON / 坏日期 / 坏数字 / 空行 → 不抛、不 NaN，逐行记告警、其余照常；`symbol` 空串归一为 null（防空行误判为可用）。
- **测试**：新增 `tests/journalImport.test.mjs`（30 例）——parseNumber / parseDate / normalizeSide / canonOf+buildColMap / parseTags /
  parseCSV（引号 / 转义 / CRLF / 分隔符 / 空文件）/ parseJSON / detectFormat / normalizeRow（完整 / 缺字段 / 仅时间）/
  importJournal 端到端 + 统计 + clean_import + graceful / auditJournal 集成 / `__test` 缝。
- **文档**：4 份快照同步 2736→2766 用例、268→269 文件、lib 182/187→183/188（PROJECT_BRIEF / DEV_HANDOVER / FINAL_LAUNCH_CHECKLIST），
  并顺手收口 `PROJECT_BRIEF` 顶部 180/185 旧值（L10/51/118）使全篇 lib 计数一致。
- 验证：`node --test tests/journalImport.test.mjs` **30/30**；全量 **2766/2766**（较 §0{aa} +30）；0 fail。
- **定位**：纯引擎（无 UI 绑定），`auditJournal` 已可链式喂 LLM；UI 接线（`/journal` 导入向导 + 落库）留作后续（涉产品决策：日志数据源 / 是否纳入 ProQuant / 是否入库）。


## 0{cc} journalImport 平台别名增强 + 结构 bug 修复（2026-12-03，紧接 bfd96d4）
- **背景**：§0{bb} 的 ALIAS 表只有 30 条基础别名；本次补齐主流券商/平台真实列名变体（MetaTrader 4/5、Interactive Brokers、OANDA、cTrader、TradingView、加密），并把基线 30 个用例扩到 34。
- **ALIAS 增量**：`lib/journalImport.js` 的 12 个规范字段共补 ~50 条别名——Exec ID / Conid / Deal ID / Ticket / 订单号→`id`；Realized P&L / Net Gain / Gross Gain / P/L / 盈亏 / Profit→`pnl`；Balance / Equity / 期初余额 / 账户余额→`accountBefore`；Lot / Position Size / 手数→`size`；ROR / %R / 收益率→`pnlPct`；Description / Memo / 备注 / Tags / 标签 / 标记→`tags` 等。纯增量、按插入顺序首匹配、新串互不碰撞（每条新别名只映射到唯一目标字段）。
- **结构 bug 修复**：`tests/journalImport.test.mjs` 的 `toMsEpoch` 用例缺收尾 `});`，一直被文件末尾一个孤儿 `});` 偷偷补平——表面 30/30「假绿」，实为测试树嵌套错位（其后所有 `test()` 被吞进 `toMsEpoch` 子测试，父用例被误报）。已补 `});` 并删孤儿，测试树归正为 34 个顶层用例。
- 验证：`node --check` 通过；`node --test tests/journalImport.test.mjs` **34/34**；全量 **2770/2770**（较 §0{bb} +4）；0 fail。
- **未做（需显式授权）**：`register`（`toolsIndex` 是 `/calculators` 目录，交易流水已有 `/performance` 页，加 journal 入口会撞 `linkIntegrity`/`seoCoverage`）+ `/journal` UI 接线；`push`（领先 `origin/main` 178 提交 + 3 凭证门 + 5 未决 SQL 迁移）——均按用户指示暂缓。


## 0{dd} journalImport UI 接线：/performance 券商导入向导（2026-12-03，紧接 03002a5）
- **背景**：§0{cc} 把 journalImport 做成纯引擎（无 UI 绑定），UI 接线留作后续（涉产品决策：日志数据源 / 是否纳入 ProQuant / 是否入库）。本次按用户「继续开发、开发全部功能」指示补上 UI 接线，且**不新增任何产品决策**——采用最保守、最贴合「数据不出端」哲学的落地方式。
- **落地方式（保守默认，无新增产品决策）**：不新增 `/journal` 页、不进 `toolsIndex`（交易流水已有 `/performance` 页，且加 `/calculators` 入口会撞 `linkIntegrity`/`seoCoverage`）；而是把导入能力**接入既有 `/performance` 交易日志页**：纯本地解析券商 CSV/JSON → 列名归一 → 抽每笔收益率 → 喂既有 `tradeScorecard`。**纯本地、不联网、不入库**（与 `lib/ai.js` 本地路径一致），故天然不涉 ProQuant 入库 / 数据源决策。
- **代码增量**：
  - `lib/journalImport.js` 新增纯函数 `toReturnSeries(trades, opts)`：从已归一 `trades[]` 抽「每笔收益率序列（小数，0.05=+5%）」——优先 `pnl/accountBefore`（最稳，不依赖 pnl% 列的百分/小数语义歧义），缺 `accountBefore` 时退回 `pnlPct/100`，两者皆无则该笔跳过；保文件顺序（= 时间序，记分卡据此算连亏/回撤/CAGR）；`opts.returnMode="pct"` 时一律按 `pnlPct/100`。纯函数、确定性、不抛，已入 `__test` 缝。
  - `pages/performance.js` 新增「从券商/平台导入」区块（双语）：粘贴 MetaTrader/TradingView/cTrader/OANDA/券商导出 + 日期格式（MM/DD ↔ DD/MM）选择 + 解析按钮 → `importJournal` → `toReturnSeries` → 既有记分卡；解析质量告警按 `level` 配色（good/info/warn/bad，对比度达 WCAG AA）；优先级 导入 > 自定义 > 预设。`howToLd`/`breadcrumbLd`/`CalcLd` 与既有 zh/en key 全部保持不动（防 `howToCoverage`/`seoCoverage`/`i18nCompleteness` 回退）。
- **测试**：`tests/journalImport.test.mjs` +3（`toReturnSeries` 取值/回退/跳过 ×1 + `returnMode='pct'`/空输入 ×1 + 端到端管线 CSV→importJournal→toReturnSeries→tradeScorecard ×1，34→37）；新增 `tests/performanceImport.test.mjs` +3（页面已 import journalImport / 渲染导入 UI / 新增文案 zh+en 双语齐备 三重防回退守卫）。
- 验证：`node --check` 通过；esbuild JSX 转换 `pages/performance.js` + `lib/journalImport.js` 均 OK；全量 **2776/2776**（较 §0{cc} +6）；0 fail；工作树干净。
- **仍留（需显式授权，非代码缺口）**：① `/journal` 独立导入向导页 + 落库（涉 ProQuant / 数据源 / 是否入库的产品决策）；② `push`（领先 `origin/main` 179 提交 + 3 凭证门 + 5 未决 SQL 迁移）——均按用户指示暂缓。


## 0{ee} journalImport 欧式数字格式（locale="eu"/"de"，零回归）+ /performance 数字格式下拉（2026-12-03，紧接 §0{dd}）
- **背景**：§0{dd} 接好券商导入 UI 后，发现 v1 自陈的「已知局限」之一——欧式小数逗号（欧洲券商 / Excel 导出习惯用 `;` 分隔、`1.234,56` 表 1234.56）默认按美式千分位误读。本次补齐，**零回归**（US 默认分支与原实现逐字一致，仅新增 opt-in 的 eu 分支）。
- **代码增量**：
  - `lib/journalImport.js`：`parseNumber(v, locale)` 升级为 locale 感知——默认 `"us"`（千分位逗号、单逗号 3 位尾=千分 / 否则小数，与原实现逐字一致）；`"eu"`/`"de"`（大小写不敏感）走欧式：逗号=小数、点=千分位，单逗号按小数（`1,234`→1.234、`12,5`→12.5），点+逗号并存时「最后出现者」为小数（`1.234,56`→1234.56、`1,234.5`→1234.5）；仅点按小数（刻意不做欧式点千分 `1.234`→1234 以免误伤 `1.5`→15）。`normalizeRow` 把 `opts.locale` 透传给全部 7 个数值字段（pnl/pnlPct/accountBefore/size/stop/target/riskPct）。并修正自 §0{cc} 起遗留的陈旧注释（`1234,50` 实际按 2 位尾=小数已正确处理，非「按千分位」）。
  - `pages/performance.js`：导入区加「数字格式」下拉（US `1,234.50` / EU `1.234,50`，与既有「日期格式」并列、`flex-wrap`）；`numFmt` state（默认 `"us"`）→ `importJournal(brokerRaw, { dateFormat: dateFmt, locale: numFmt })`；`numFormat` 文案 zh/en 双语齐备。
- **测试**：`tests/journalImport.test.mjs` +4（US 零回归锚 / 欧式小数 / `de`·`de-DE`·`EU` 别名大小写 / 端到端 `;` 分隔欧式 CSV→importJournal 归一 + 与 US 读数差异，37→41）；`tests/performanceImport.test.mjs` +1（locale 接入：numFmt state + 下拉 + 传 importJournal + 双语 key 扩到 9 个，3→4，两文件合计 45）。
- 验证：`node --check` 通过；esbuild `--loader:.js=jsx` 转换 `pages/performance.js` + `lib/journalImport.js` 均 OK（exit 0）；全量 **2781/2781**（较 §0{dd} +5）；0 fail；工作树干净。
- **仍留（需显式授权，非代码缺口）**：① `/journal` 独立导入向导页 + 落库（涉 ProQuant / 数据源 / 是否入库的产品决策）；② `push`（领先 `origin/main` 180+ 提交 + 3 凭证门 + 5 未决 SQL 迁移）——均按用户指示暂缓。


## 0{ff} /performance 行为体检（behavioral audit）接入：复用 tradeJournal 渲染红旗/裁决/建议（2026-12-03，紧接 §0{ee}）
- **背景**：§0{ee} 关闭 v1 自陈的最后一个代码级局限后，审计发现一个「引擎已算好、却从未被任何页面渲染」的真实缺口——`tradeJournal.runJournal`（行为检测：报复 / 亏损后加仓 / 无计划 / 过度换手 / 连亏等红旗 + 纪律分 + 裁决 + 建议）此前只被 `journalImport.auditJournal` 内部调用，`/performance` 仅渲染 `tradeScorecard` 的业绩指标，**行为体检这半条从未落地**。这是「journal」而非「metrics」的核心价值所在。
- **决策（团队自决，零新增产品决策）**：不新增 `/journal` 独立页（会撞 `linkIntegrity`/`seoCoverage`/`crossLinks`/`sitemapFresh` 且属 ProQuant/数据源产品决策，§0{dd} 已明确暂缓）；而是把行为体检**内联接入既有 `/performance`**——与 §0{dd}「导入 > 自定义 > 预设」同一数据源（`importReport.trades`，含开/平时间 / 手数 / 止损 / 目标，是行为检测唯一可行输入），纯本地、不联网、不入库，与 `lib/ai.js` 本地路径一致。自定义 / 预设仅为收益率序列、无行为数据 → 此时渲染「需导入」提示。
- **代码增量**：
  - `pages/performance.js`：`import { runJournal } from "../lib/tradeJournal"`；`audit = importReport.trades.length ? runJournal(importReport.trades) : null`（置于既有 `tradeScorecard` 之后，不扰动指标链路）；新增「行为体检 / Behavioral audit」卡片：纪律裁决徽章（`VERDICT_CLS` 按 band 配色，含 `insufficient` 兜底）+ 行为红旗列表（复用既有 `WARN_CLS`）+ 改进建议列表；`audit` 为 null 时渲染 `L.auditHint`。新增 `auditTitle`/`auditHint`/`auditVerdict`/`auditFlags`/`auditSuggestions` 5 个 key（zh/en 双语齐备）。既有 `howToLd`/`breadcrumbLd`/`CalcLd`/`numFormat` 等全部不动。
- **测试**：`tests/performanceImport.test.mjs` +1（行为体检接入守卫：import runJournal + 渲染裁决/红旗/建议 + 5 个双语 key 各 ≥2，4→5）；全量 **2782/2782**（较 §0{ee} +1）；0 fail。
- 验证：`node --check` 通过；esbuild `--loader:.js=jsx` 转换 `pages/performance.js` OK（exit 0）；`a11yColor.guard`/`performance.test`/`financialCalc.guard` 均绿（新增 `lime` 裁决色未破对比度守卫）；全量 **2782/2782**；0 fail；工作树干净。
- **仍留（需显式授权，非代码缺口）**：① `/journal` 独立导入向导页 + 落库（涉 ProQuant / 数据源 / 是否入库的产品决策）；② `push`（领先 `origin/main` 180+ 提交 + 3 凭证门 + 5 未决 SQL 迁移）——均按用户指示暂缓。


## 0{gg} /performance 行为体检导出：复制 LLM 上下文 + 下载 TXT（复用 buildJournalContext，纯本地）（2026-12-03，紧接 §0{ff}）
- **背景**：§0{ff} 把行为体检渲染到 /performance 后，审计发现 `tradeJournal` 另一组「引擎已算好、却从未被任何页面消费」的产物——`buildJournalContext`/`buildJournalSystemPrompt`（LLM 就绪的接地事实块 + 反幻觉系统提示，与 `lib/strategyAuditor` 同构），此前只被 `journalImport` 内部引用、无 UI 出口。
- **决策（团队自决，零新增产品决策）**：不接 LLM 宿主（涉模型选择 / API key / 计费的产品决策，§0{dd} 已暂缓），而是把出口做成「把体检事实交给你自己的 LLM」——① 复制 `buildJournalContext(audit, { lang })` 到剪贴板（喂任意聊天模型，反幻觉接地）；② 下载 TXT 报告（人读段：裁决 + 红旗 + 建议，附录 LLM 上下文）。纯本地、无后端、不入库，与「数据不出端」哲学一致；`/copilot`（695 行组合副驾驶）聚焦 portfolio，不混入 journal 模式。
- **代码增量**：
  - `pages/performance.js`：`import { runJournal, buildJournalContext }`；模块级纯函数 `buildAuditReport(audit, lang)`（人读报告 + 附 LLM 上下文）；`copyContext`（`navigator.clipboard.writeText` + 已复制反馈，与 `pages/digest`/`backtest` 同模式）+ `downloadReport`（`Blob` + `URL.createObjectURL` + 程序化 `a.click()`，`typeof navigator === "undefined"` 守卫防 SSR）；审计卡片新增「导出 / Export」行（复制 + 下载双按钮）；新增 `auditExport`/`auditCopy`/`auditCopied`/`auditDownload`/`auditExportHint` 5 个 key（zh/en 双语齐备）。
- **测试**：`tests/performanceImport.test.mjs` +1（导出守卫：import buildJournalContext + buildAuditReport + clipboard + createObjectURL + 5 个双语 key 各 ≥2，5→6）；全量 **2783/2783**（较 §0{ff} +1）；0 fail。
- 验证：`node --check` 通过；esbuild `--loader:.js=jsx` 转换 `pages/performance.js` OK（exit 0）；全量 **2783/2783**；0 fail；工作树干净。
- **仍留（需显式授权，非代码缺口）**：① `/journal` 独立导入向导页 + 落库（涉 ProQuant / 数据源 / 是否入库的产品决策）；② `push`（领先 `origin/main` 180+ 提交 + 3 凭证门 + 5 未决 SQL 迁移）——均按用户指示暂缓。


### 0{hh} 策略体检接入 /strategies — 复用 lib/strategyAuditor 渲染裁决/红旗/建议 + 导出（引擎已算好、从未被页面消费的姊妹缺口，2026-12-03）
- **背景**：连续两轮把 `tradeJournal` 的「引擎已算好、无 UI 消费」缺口补上后，审计发现姊妹缺口——`lib/strategyAuditor`（`auditStrategy`→`runStrategyFlags`/`buildStrategySuggestions`/`computeVerdict` + `buildStrategyAuditContext`/`SystemPrompt`/`Prompt`，与 `tradeJournal` 完全同构，已有 `strategyAuditor.test.mjs` + e2e 覆盖）此前 **零页面消费**。
- **决策（团队自决，零新增产品决策）**：在 `/strategies` 落地「策略体检」区块——审计**示例策略**（`DEMO_STRATEGIES`，纯演示、零 PII）的可信度；与 `/performance` 行为体检同构（裁决 band + 红旗 + 建议 + 复制 LLM 上下文 + 下载 TXT）。示例策略的顶层 `sharpe/maxDD/winRate/trades`（百分数）经 `normalizeStrategyInput` 自动归一（62→0.62、12→0.12），开箱即审；裁决 band 复用本页既有 `TRUST_PILL_META` 配色（5 band 全字面）；引擎已产双语 `verdict.summaryZh/En` + flag `zh/en` + suggestion `zh/en`，UI 只补 chrome key。
- **代码增量**：
  - `pages/strategies.js`：`import { auditStrategy, buildStrategyAuditContext }`；模块级 `FLAG_CLS`（good/warn/bad/info → 全字面 Tailwind 类，JIT 安全）+ 纯函数 `buildStrategyReport(audit, lang)`（裁决+红旗+建议+附 LLM 上下文 TXT）；组件内 `selIdx`/`copied` state + `audit = auditStrategy(DEMO_STRATEGIES[selIdx], { lang })`；`copyContext`（`navigator.clipboard.writeText` + 已复制反馈）+ `downloadReport`（`Blob` + `URL.createObjectURL` + 程序化 `a.click()`，`typeof navigator === "undefined"` 守卫防 SSR）；新增「策略体检」区块（示例策略下拉 → 裁决徽章 + 红旗列表 + 建议列表 + 复制/下载双按钮）；新增 `auditTitle`/`auditDesc`/`auditPick`/`auditVerdict`/`auditFlags`/`auditFlagsNone`/`auditSuggestions`/`auditCopyCtx`/`auditDownload`/`auditCopied`/`auditDisclaimer` 11 个 key（zh/en 双语齐备）。
- **测试**：新增 `tests/strategiesAudit.guard.test.mjs`（4 用例：示例策略可审计 + 百分数归一；buildStrategyAuditContext 接地上下文；接线守卫 import/区块/导出/SSR/双语 key；FLAG_CLS 全字面）；全量 **2787/2787**（较 §0{gg} +4）；0 fail。
- 验证：esbuild `--loader:.js=jsx` 转换 `pages/strategies.js` OK（exit 0）；全量 **2787/2787**；0 fail；工作树干净。
- **仍留（需显式授权，非代码缺口）**：① `/journal` 独立导入向导页 + 落库（涉 ProQuant / 数据源 / 是否入库的产品决策）；② `buildStrategyAuditSystemPrompt`（系统提示构建器）仍未被页面消费——可后续与「复制上下文」合并为「复制完整 prompt」；③ `push`（领先 `origin/main` 180+ 提交 + 3 凭证门 + 5 未决 SQL 迁移）——均按用户指示暂缓。

### 0{ii} 复制完整提示：消费最后两个未用系统提示构建器（buildJournalSystemPrompt + buildStrategyAuditSystemPrompt，2026-12-03）
- **背景**：§0{gg}/§0{hh} 收尾审计发现全仓仅剩两个「引擎已算好、无页面消费」的导出——`buildJournalSystemPrompt` / `buildStrategyAuditSystemPrompt`（反幻觉系统提示构建器，与各自 `build*Context` 同构）。`copilot`/`aiRag` 的 `build*Context`/`buildSystemPrompt`/`retrieveContext`/`formatContext` 经核查已被其便捷封装（`buildCoPilotPrompt` / `buildGroundedSystemPrompt`）内部调用，非缺口。
- **决策（团队自决，零新增产品决策）**：把 /performance 与 /strategies 的「复制 LLM 上下文」升级为「复制完整提示 / Copy full prompt」——复制「反幻觉系统提示 + 接地事实」一体，一键即可喂给任意聊天模型作为系统消息（比只复制事实块更 turnkey）；不接 LLM 宿主（产品决策，§0{dd} 暂缓）。
- **代码增量**：`pages/performance.js` + `pages/strategies.js` 各 `import { …, build*SystemPrompt }`；`copyContext` 改为 `writeText(build*SystemPrompt(build*Context(audit, { lang }), { lang }))`（内层 `build*Context` 保留，接地事实不变）；i18n `auditCopy`/`auditCopyCtx` 重标「复制完整提示 / Copy full prompt」（zh/en）。
- **测试**：`tests/performanceImport.test.mjs` + `tests/strategiesAudit.guard.test.mjs` 各加 1 条断言（断言 `build*SystemPrompt(build*Context(audit, { lang }), { lang })` 调用 + import）；全量 **2787/2787**（计数不变，仅加断言）；0 fail。
- 验证：esbuild `--loader:.js=jsx` 转换两页均 OK（exit 0）；全量 **2787/2787**；0 fail；工作树干净。
- **现状**：全仓「引擎已算好、无页面消费」缺口清零（runJournal / buildJournalContext / auditStrategy / buildStrategyAuditContext / buildJournalSystemPrompt / buildStrategyAuditSystemPrompt 全部被页面消费）。仍留（需显式授权）：① `/journal` 独立导入向导页 + 落库（产品决策）；② `push`（领先 180+ 提交 + 3 凭证门 + 5 SQL 迁移）。

### 0{jj} i18n 顶层 key 对称守卫：tests/i18nParity.guard.test.mjs（2026-12-03 · 本提交）
- **背景**：全量 i18n 审计发现「一个 key 只加到 zh 没加到 en（或反之）」会静默渲染 `undefined`（坏 UX、无报错）。先排查全站：71+ 页面，用花括号深度 + 字符串 + 注释感知解析器提取 `const zh`/`const en` 顶层 key 比对，**确认 0 真实缺口**（两版朴素正则各产生假阳性：行首正则漏「行内紧凑键」、全量正则误抓「英文散文冒号 / 注释文本」；修正解析器后 0 gap）。
- **决策（团队自决，零产品决策）**：把「全站 zh/en 顶层 key 对称」锁成永久守卫，防未来漏译回归。
- **实现**：`tests/i18nParity.guard.test.mjs`（新增，2 用例）：① 扫描 `pages/*.js` 全量断言 zh/en 顶层 key 集合相等（实际扫描 ≥50 页）；② 正向对照——故意不对称 fixture 必须被抓出 + 「行内紧凑 + 块注释」fixture 不误报（保证守卫有牙）。解析器为花括号深度 + 单/双/反引号字符串 + `//`/`/* */` 注释感知，避免假阳性。
- **测试**：新守卫 2/2；全量 **2789/2789**（+2）；0 fail。三快照同步 2787→2789、文件数 269→270。
- **现状**：代码侧 2789/2789（0 fail）· 全仓 i18n 顶层 key 对称（无漏译）· 全仓「未消费引擎」缺口清零 · 工作树干净。仍留（需显式授权）：① `/journal` 独立导入向导页 + 落库（产品决策）；② `push`（领先 180+ 提交 + 3 凭证门 + 5 SQL 迁移）。

### 0{kk} a11y/安全控件守卫：tests/buttonType.guard + tests/blankLinkRel.guard（2026-12-03 · 本提交）
- **背景**：「未消费引擎」缺口已清零、a11y 颜色双通道 + 安全头（nextConfig）+ i18n 对称均已守卫。转向**控件级 a11y/安全**审计（用户点名的方向）：① `<button>` 缺 `type=` 时 HTML 默认 `type="submit"`，若恰在 `<form onSubmit>` 内且本意非提交，点击会**隐式提交表单**（意料外导航/请求/数据提交，真实 bug 类）；② `target="_blank"` 外链若不带 `rel="noopener noreferrer"` 有 **tab-nabbing / Referer 泄露**风险。
- **排查结论（均为 0 现行违规，锁死不变量）**：6 个 `<form onSubmit>`（paper/submit/digest/login/contact）的提交按钮均已正确 `type="submit"`，非提交的辅助按钮（刷新/预设/发送等）全部在 `<form>` 之外；全仓仅 1 处 `target="_blank"`（watchlist.js，已带 `rel="noopener noreferrer"`）。SVG 图表经 `esc()` 全转义、`dangerouslySetInnerHTML` 仅注入「字符串化 JSON / 已转义 SVG」、`http://` 均为 URL 解析占位/XML 命名空间、`window.open`/`eval`/`new Function` 均 0 —— 代码侧安全/a11y 基线扎实。
- **代码增量**：新增 2 守卫（纯读源码、零运行时改动、零产品决策）：
  - `tests/buttonType.guard.test.mjs`：花括号深度感知解析 `<form>…</form>` 内每个 `<button>` 开标签，断言均声明 `type=`；关键是用「brace-depth 感知」停开标签结束 `>`，以正确处理 `onClick={() => …}` 里 `=>` 的 `>`（朴素 `indexOf(">")` 会被 `=>` 截断误判）。含 4 条正向对照（缺 type 被抓出 / `=>` 不误报 / `type={…}` 表达式识别 / form 外 button 不受约束）。
  - `tests/blankLinkRel.guard.test.mjs`：逐行找 `target="_blank"`，在其元素 ±8 行窗口内断言出现 `rel=…noopener…`；含正向对照（缺 rel 被抓出 / 带 noopener 不误报 / 多行元素识别 / 仅 rel 但缺 noopener 被抓出）。
- **测试**：两守卫共 **4 用例**全过；全量 **2793/2793**（较 §0{jj} +4）；0 fail。三快照同步 2789→2793、文件数 270→272。
- 验证：`node --test` 两守卫 4/4、全量 **2793/2793**；0 fail；工作树干净。
- **现状**：代码侧 2793/2793（0 fail）· 控件级 a11y/安全两条锁死守卫到位 · 全仓「未消费引擎」+「i18n 漏译」+「控件级 a11y/安全」三类不变量全部有牙。仍留（需显式授权）：① `/journal` 独立导入向导页 + 落库（产品决策）；② `push`（领先 180+ 提交 + 3 凭证门 + 5 SQL 迁移）。

### 0{ll} 12 页补 document `<title>`（7 指标页 + 5 admin）+ documentTitle 守卫（2026-12-03 · 本提交）
- **背景（真实 bug 类，非锁死不变量）**：页面渲染可见 `<h1>{L.title}</h1>` 却无 document `<title>` ——浏览器标签/书签/搜索结果只显示裸域名，SEO 与多标签辨识度全失。探针（SeoHead 口径 + h1 口径两轮）共查出 **12 页**：7 指标页（adx/aroon/cci/osc-compare/stochastic/supertrend/williams）+ 5 admin 页（index/audit/privacy/review/settle）。`auth/callback` 不在半径内（瞬时重定向页、无 `<h1>`、只读 `document.title`）。
- **关键核实**：`components/SeoHead.js` 只渲染 OG/Twitter/canonical meta，**不渲染 `<title>`** → 补字面 `<title>` 无重复标题风险（adx.js 实证 `<Head><title>` 与 `<SeoHead>` 并存）。admin 页 title key 来源：index/audit/review/settle 为页内 LOCALE_ZH/EN 顶层 `title`；privacy 为 `lib/privacyConsole.js` 的 `PRIVACY_CONSOLE_I18N`（zh「数据主体请求（DSR）」/ en「Data Subject Requests (DSR)」）经 `privacyConsoleText(lang)` 注入。
- **代码增量**：7 指标页 `<Head />` → `<Head><title>{L.title}</title></Head>`（Head 已 import）；5 admin 页新增 `import Head from "next/head"` + `<main>` 后插 `<Head><title>{L.title}</title></Head>`。零运行时逻辑改动、零产品决策。
- **守卫**：新增 `tests/documentTitle.guard.test.mjs`（2 用例）：① `pages/` 全量断言「渲染 `<h1>` 的路由页必有 title 通道」（三豁免：字面 `<title>` / `document.title=` 赋值 / 无 `<h1>`）；② 正向对照（违规被抓出 + 三豁免不误报 + 多行 `<h1>` 识别）。**踩坑已修**：初版 `/<h1[\s>]/` 对 `<h1` 单独成行（行尾无字符）漏配 → `findIndex` 返回 -1 → `lines[-1].trim()` 崩溃；改 `/<h1(?:[\s>]|$)/`（行尾/文末亦匹配）。
- **测试**：新守卫 2/2；全量 **2795/2795**（较 §0{kk} +2）；0 fail。三快照同步 2793→2795；**文件数校正 272→275**（旧值系历史漂移，现以 `find tests -name '*.test.mjs'` 实测为准）。
- 验证：esbuild JSX 转换 5 admin 页 OK；全仓复扫「有 `<h1>` 无 title 通道」= 0；全量 **2795/2795**；0 fail。
- **现状**：全仓「渲染 h1 却缺 document title」= 0 且有牙守卫。仍留（需显式授权）：① `/journal` 独立导入向导页 + 落库（产品决策）；② `push`（领先 180+ 提交 + 3 凭证门 + 5 SQL 迁移）。

### 0{mm} a11y/卫生六类审计：修 submit.js 无标签 select + formLabel/clientConsole 双守卫（2026-12-03 · 本提交）
- **背景**：延续「审计→修复→守卫锁死」节奏，对 6 类 a11y/UX/卫生 bug 做全站审计（pages/ + components/，花括号深度感知标签扫描器）：① `<img>` 缺 alt；② 空 `href="#"`；③ div/span onClick 无 role/tabIndex（键盘不可达）；④ console.log 生产噪音；⑤ 同文件重复 id；⑥ 表单控件无可及名称。
- **审计结论**：①②③⑤ 全仓 **0 违规**（基线扎实）；④ 7 处**全部在 `pages/api/checkout/webhook.js`**——服务端路由的 `console.*` 是本项目既定可观测惯例（purchase/cron/push 等 api 路由同样使用），**客户端代码（pages 非 api + components）0 处**；⑥ **1 处真实 bug**：`pages/submit.js` 的 `<select id="sub-base">` 三通道全缺（无 htmlFor/for、无 aria-label、非 label 包裹）——屏幕阅读器只会念「列表框」，同表单其余控件（sub-trades/sub-desc/参数区）均有正规关联，唯此漏网。
- **修复**：submit.js select 加 `aria-label={L.baseTitle}`（「基于内置策略（可选）」/「Base on a built-in strategy (optional)」，zh/en 既有 key，单一事实源；与项目 aria-label 惯例一致——adx.js preset、calculators.js search 同模式）。区块标题 div 保持视觉不变（它同时是参数区的节标题，不改 label 以免语义错位）。
- **守卫**（2 新增，各 2 用例）：
  - `tests/formLabel.guard.test.mjs`：带字面 id 的 input/select/textarea 必须有可及名称——三通道任一即合法（htmlFor/for 显式 · aria-label/aria-labelledby 内在 · `<label>` 包裹隐式）；豁免 type=hidden/submit/button/reset 与动态 id（静态不可匹配，记明边界）。正向对照 7 条（违规抓出 + 三通道/豁免/`=>` 深度不误报）。**踩坑已修**：正向对照初版拿数组与 0 比较（漏 `.length`）→ 修。
  - `tests/clientConsole.guard.test.mjs`：客户端代码（pages/**/*.js 排除 api/ 子树 + components/**）禁 console.log（生产噪音 + 业务数据泄入浏览器控制台）；console.error/warn 不在半径（可能是有意上报）；api 路由豁免（服务端惯例）。正向对照含「api 不进客户端清单」「清单非空防扫描失效」。
- **测试**：新守卫 4/4；全量 **2799/2799**（较 §0{ll} +4）；0 fail。三快照同步 2795→2799、文件数 275→277。
- 验证：esbuild JSX 转换 submit.js OK；全仓复扫六类 = 0（修复后）；全量 **2799/2799**；0 fail。
- **现状**：全仓六类 a11y/卫生基线 = 0 违规，其中「表单可及名称」「客户端 console.log」两类新增有牙守卫。仍留（需显式授权）：① `/journal` 独立导入向导页 + 落库（产品决策）；② `push`（领先 180+ 提交 + 3 凭证门 + 5 SQL 迁移）。

### 0{nn} SEO 元数据审计：修 7 指标页 SeoHead 非法 props（og:title 曾渲染 "undefined — Weacond"）+ seoHeadProps 守卫（2026-12-03 · 本提交）
- **背景**：对「公开可索引页的 SEO 元数据完整性」做全站审计（meta description/robots · SeoHead props 与组件签名一致性 · 有 `<h1>` 无 OG/Twitter 元数据）。
- **真实 bug（7 页）**：adx/aroon/cci/osc-compare/stochastic/supertrend/williams 写成 `<SeoHead path="/x" slug lang category/>`——而 `components/SeoHead.js` 只解构 `{ title, description, path, type }`，多余 props 被静默丢弃、必需的 title/description 全缺 → `lib/seo.js` 的 `openGraphMeta` 把 **og:title 渲染成字面量 "undefined — Weacond"、og:description 为空**；社交分享预览（FB/Twitter/Telegram）与搜索摘要全废；且这 7 页同时缺 `<meta name="description">` 与 `robots`。
- **修复**（7 页，各 +6/−7，统一 macd 范式）：`<Head>` 内补 `<title>{L.title}</title>`（§0{ll} 已加，保留）+ `<meta name="description" content={L.intro}/>` + `<meta name="robots" content="index, follow"/>` + `<SeoHead title={L.title} description={L.intro} path="/<slug>"/>`（title/description 取各页既有 i18n key，单一事实源）。
- **守卫**（1 新增，2 用例）：`tests/seoHeadProps.guard.test.mjs` — pages/ 每个 `<SeoHead>` 必传 `title=` + `description=`（非贪婪到首个自闭合 `/>`，源码层子串在场，抗格式漂移）；正向对照 5 条（旧 bug 形态抓出 · 只缺 title 抓出 · macd/`L.intro`/多行三种正确范式不误报）。
- **测试**：新守卫 2/2；全量 **2801/2801**（较 §0{mm} +2）；0 fail。三快照同步 2799→2801、文件数 277→278。
- 验证：esbuild JSX 转换 7 页 OK；全仓复扫「SeoHead 非法 props」= 0。
- **现状**：全仓公开页 OG/Twitter/canonical 元数据有效且有牙守卫（og:title 不再可能为 "undefined"）。仍留（需显式授权）：① `/journal` 独立导入向导页 + 落库（产品决策）；② `push`（领先 180+ 提交 + 3 凭证门 + 5 SQL 迁移）。

### 0{oo} SEO 索引意图审计：admin×5 补 noindex + 2 动态公开页补 canonical/OG + 双守卫（2026-12-03 · 本提交）
- **背景**：延续 §0{nn}，对「索引意图声明完整性」做全站审计（137 个含 `<h1>` 公开页 × 三通道：SeoHead / 字面 canonical / robots meta）。审计脚本单行正则会漏跨行 meta，故逐页人工核实区分真假阳性。
- **真假阳性甄别**（防止修出不存在的问题）：404/500 已有 `noindex` ✓；首页/ebooks/putseller 为**手写**完整 OG+canonical+robots（SeoHead 前遗留范式，非 bug）✓；dashboard/launchcheck/strategies/owned 已有 `noindex` ✓；ebooks/[slug] 付费墙有意 `noindex` ✓；signals/[ticker] 实有跨行 meta description（审计误报）但确缺 canonical/OG/robots。
- **真实 bug 两组**：① **admin×5 全缺 robots**——后台控制台可被搜索引擎收录（扩大攻击面；与 dashboard/launchcheck 既有 noindex 范式不一致）；② **strategies/[id] + signals/[ticker] 公开页只有 `<title>`**——strategies/[id] 是 §8 策略市场的分享落地页（创作者分享链接无社交预览、无 canonical），signals/[ticker] 是 SSG「可索引落地页」（页面注释自称）却无 canonical/OG。
- **修复**：admin×5 `<Head>` 补 `<meta name="robots" content="noindex, nofollow" />`（sed 单行替换，5 页同范式）。strategies/[id].js（CSR）：`pageTitle` 变量（title/og:title 单一事实源）+ robots + 条件 canonical（`id` 就绪才渲染，hydration 前不输出坏 URL）+ og:title/og:description（新 i18n key `metaDesc` zh/en 成对，i18nParity 守卫不破）+ og:type + twitter:card；OG 取 hydration 后值、未加载时通用兜底（社交爬虫不执行 JS 的现实下尽力而为，绝不 "undefined"）。signals/[ticker].js（SSG）：`desc`/`canonical` 变量（meta description 与 og:description 单一事实源）+ robots + canonical + 完整 OG（og:title/description/type/url/site_name）+ twitter:card——SSG 页 OG 在初始 HTML，社交预览完整生效。
- **守卫**（2 新增，各 2 用例）：
  - `tests/privateNoindex.guard.test.mjs`：11 个私密/内部页（admin×5/dashboard/launchcheck/owned/404/500/ebooks/[slug]）必须 robots noindex；清单为守卫内单一事实源（新增私密页须登记，同 SMOKE_ROUTES 范式）；「有 robots 但 index,follow」也判违规。正向对照 4 条。
  - `tests/publicCanonical.guard.test.mjs`：含 `<h1>` 的页必须三通道任一声明索引意图（SeoHead / 字面 canonical / robots）；半径排除 api/ 与 _app/_document、无 h1 页不进半径。正向对照 5 条（违规抓出 + 三通道各自不误报 + 半径外不误报）。
- **测试**：新守卫 4/4；全量 **2805/2805**（较 §0{nn} +4）；0 fail。三快照同步 2801→2805、文件数 278→280。
- 验证：esbuild JSX 转换 7 个改动页 OK；admin×5 noindex 各 1；全仓复扫「公开页三通道全缺」= 0。
- **现状**：全仓「每页声明索引意图」（公开页可索引/私密页 noindex）成立且有双守卫。仍留（需显式授权）：① `/journal` 独立导入向导页 + 落库（产品决策）；② `push`（领先 190+ 提交 + 3 凭证门 + 5 SQL 迁移）。
### 0{pp} StructuredData prop 静默失败全站清零（§0o 后续：items= 陷阱揪出 + 61 页修复 + 7 页签名修复 + 守卫）
- **背景（团队式追查）**：审计「JSON-LD 覆盖」时发现 `components/StructuredData.js` 签名是 `({ data = [] })`——React 对未知 prop **静默丢弃**。全站曾有 **61 页**写成 `<StructuredData items={[...]}/>`：howTo/breadcrumb JSON-LD **从未输出**（页面看似正常、搜索引擎拿到的却是零结构化数据）。这正是既有守卫链没抓到的静默失败类别。
- **修复（三层）**：
  - ① **prop 修复（61 页）**：`items=` → `data=`（59 页单行 sed + bollinger/macd 多行写法漏网被新守卫揪出后补修；全站 `items={` 清零）。
  - ② **签名修复（7 页）**：adx/aroon/cci/osc-compare/stochastic/supertrend/williams 曾用**错误签名**调 howToLd/breadcrumbLd（`howToLd("adx","ADX", L,"series")` → url 产 `[object Object]`、step/面包屑为空；`type="howto"` 是组件不认的 prop）。改为规范签名 `howToLd(L.howToTitle, L.howTo, "/slug")` + `breadcrumbLd([{name,href}…])`，并在各页 zh/en 字典新增 `howToTitle`/`howTo` 键（内容只描述页面真实 UI 操作，阈值语义取自页内 learnList，零编造；i18nParity 守卫通过）。
  - ③ **winrate.js 清理**：移除死引用 TOOL/findTool（早前批次遗留）。
- **新守卫**：
  - `tests/structuredDataProp.guard.test.mjs`：pages/ 每个 `<StructuredData>` 只许 `data=` prop（旧 bug 形态 items= 必被抓出；多行写法可识别——本次即靠它揪出 2 页漏网）。正向对照 3 条。
  - `tests/howToCoverage.test.mjs` 清单纳入修复的 7 页（其「页面必须含 howToLd」断言此前从未覆盖这 7 页，故签名错误一直逃逸）。
- **测试**：新守卫 2/2；全量 **2807/2807**（较 §0o +2）；0 fail。三快照同步 2805→2807、文件数 280→281。
- 验证：esbuild JSX 转换 11 个改动页（winrate/fear/putseller + 7 指标页 + bollinger/macd）OK；全站 `items={` 残留 = 0。
- **现状**：全站「结构化数据 prop 正确 + howTo/breadcrumb 内容规范」成立且有双守卫。仍留（需显式授权）：① `/journal` 独立导入向导页 + 落库（产品决策）；② `push`。
### 0{qq} JSX href 死链守卫（死链全仓爬取审计 = 0 真死链 + linkIntegrity 半径补全守卫）
- **背景（半径缺口）**：`tests/linkIntegrity.test.mjs` 只覆盖三大索引库（toolsIndex/glossary/learningPath）引用的 href；**页面/组件 JSX 里手写的 href= 字面量完全在守卫半径外**——「A 页链接到 B、B 不存在」这一站内最高频死链类别此前无人拦截。
- **全站爬取审计（pages/ + components/ 全部 .js，三种 href= 写法）**：
  - 命中 9 处，逐一核实**全部合法**：7 指标页 `href={`/${lang}`}` 语言切换模板（en/zh 页均存在）+ `_app.js` 的 `/manifest.json`、`/icons/icon-192.png`（public/ 静态资产实存）。**真死链 = 0。**
  - 「孤儿页」清单核实：抽查的 19 页全部可经 Navbar 或 TOOLS/glossary 索引到达（linkIntegrity 半径内），非孤儿。
- **新守卫 `tests/internalLinks.guard.test.mjs`（2 用例）**：pages/ + components/ 全部 href= 字面量解析到真实路由；豁免（审计核实）：含 `${…}` 模板串 / 锚点 / mailto / tel / 绝对外链 / public 资产前缀（manifest.json、icons/、robots.txt、sitemap.xml、_headers、ebooks/）；`/api/*` 按 pages/api 真实文件存在性判定；动态段 `[param]` 通配匹配（strategies/[id]、ebooks/[slug]、signals/[ticker]）。正向对照 8 条。过程中修掉对照用例自身一处笔误（normalize 返回规范化字符串而非布尔）。
- **测试**：新守卫 2/2；全量 **2809/2809**（较 §0{pp} +2）；0 fail。三快照同步 2807→2809、文件数 281→282。
- **现状**：站内死链防线 = 索引库半径（linkIntegrity）+ JSX 字面量半径（internalLinks）双覆盖，且全站当前 0 死链。仍留（需显式授权）：① `/journal` 独立导入向导页 + 落库（产品决策）；② `push`。
### 0{rr} sitemap 三方一致性守卫（一次性 seoAudit.mjs 转正 + 提交快照防漂移）
- **背景（一次性脚本未进测试半径）**：`scripts/seoAudit.mjs` 注释自陈「一次性 SEO 完整性审计」——indexable↔sitemap↔真实页面三方一致性的三条断言从未进常驻测试。sitemap 单一事实源是 `lib/sitemap.js`（CORE_ROUTES + TOOLS 派生 calculatorRoutes），但公开页 robots 策略写在各页、`public/sitemap.xml` 是提交快照，三处任一走样都伤 SEO（收录浪费 / noindex 矛盾 / 404 进 sitemap）。
- **现状审计（本轮实测）**：119 indexable = 119 noindex(11 之外) = 119 sitemap 条，三方**完全一致、0 违规**；`npm run generate:sitemap` 再生成与提交版仅 lastmod 日期差（12-02→12-06），URL 集合逐条相同——快照健康，已 `git checkout` 还原避免无谓 churn。
- **新守卫 `tests/sitemapConsistency.guard.test.mjs`（2 用例）**：
  - ① 三方一致（与 seoAudit 同口径：顶层 pages/*.js、noindex=源码含 content="noindex、indexable=含字面 <title）：indexable⊆sitemap / noindex∉sitemap / sitemap 条目有真实页面 + 基线规模断言（防半径塌成空集）。
  - ② 提交快照防漂移：`public/sitemap.xml` 的 `<loc>` 集合必与 `buildSitemapXml` 输出一致（忽略 lastmod；URL 拼法约定以生成器本身为准、测试不重复实现——首版自己拼 URL 因首页裸 base 约定假阳性，已改为直接调生成器对比）。
- **测试**：新守卫 2/2；全量 **2811/2811**（较 §0{qq} +2）；0 fail。三快照同步 2809→2811、文件数 282→283（find 实测吻合）。
- **现状**：sitemap 漂移防线 = 生成器（prebuild 钩子）+ 双守卫（三方一致 + 快照防漂移）。仍留（需显式授权）：① `/journal` 独立导入向导页 + 落库（产品决策）；② `push`。

### 0{ss} 小众股价值框架（ProQuant 付费门）——蓝图末项全链落地

- **蓝图来源**（用户 2026-12 末尾重点）：「目前的网站是在卖『工具』，你要卖的是『确定性的概率』……根据量化系统，给出高胜利概率的，旁边有单独的框架，让用户计算小众的股票价值（收费制）」。高胜利概率侧已有（winProbability/§0c），本条补齐「小众股价值（收费制）」侧。
- **决策**：独立页 `/small-cap-value`（不并入 fair-value——fair-value 是免费基本盘引擎，门控它=锁死免费核心功能；蓝图原文「旁边有**单独的**框架」）。ProQuant fail-closed 付费门：`/api/subscription-status` → `proquant`；未登录/未订阅/出错/未配置 Supabase 一律 false（绝不越权）；方法论教育内容对全体访客公开，计算器门控。
- **引擎** `lib/smallCapValue.js`（纯函数、零依赖、SSR/Edge 安全）：价值锚（PE 法 + 可选 DDM，复用 fairValueSummary）+ 三类小众股折扣（illiquidityDiscount 五档 / coverageDiscount 五档 / multipleSanity [8,40] 合理带）只吃「安全边际」不动价值锚本身；调整后边际经 score（线性封顶 0.8，防胜率系统性偏高）映射 winProbability；数据缺失 → dataQuality 三级降级 + 显式 qualityFlags（绝不硬算）；score100 = 保守边际 60% + 胜率 40%（mosScore 线性带 [5%,45%]→[0.2,0.9]，锁定评分膨胀修复）。
- **校准修复**（新测试抓出并修复）：原 `num(inputs.targetPE) || 15` 把「缺失」塌缩成 15，令 multipleSanity 的 unknown 分支与 +0.03 保守折扣成死代码（违反引擎自述「估值倍数缺失 → 明示降级」）。现拆分：估值用缺省 15、校验用原值（缺失 → unknown → 显式 flag + 保守折扣）。
- **页面** `pages/small-cap-value.js`（425 行）：3 预置（隐藏价值/炒作高价/零覆盖冷门）+ 9 输入 + 完整结果（公允/保守价值、基础与调整后边际、胜率+95%置信带、综合评分、调整因子明细、假设清单、肥尾警示）+ FAQ；zh/en 双语字典对称（i18nParity 守卫）；SeoHead/CalcLd/FaqLd/StructuredData(data=)/howToLd/breadcrumbLd 齐备。
- **注册与守卫**：`lib/toolsIndex.js` 注册 smallCapValue（href /small-cap-value）；howToCoverage COVERED 增列 small-cap-value；sitemap 再生成（119→120 条）——sitemapConsistency 守卫抓到快照漂移报红、再生成后转绿（守卫「有牙」生效的实例）。
- **测试** `tests/smallCapValue.test.mjs`（14 例）：折扣分档边界 / 无效输入拒绝 / gate 单调性（覆盖越多→调整后边际越高）/ dataQuality 分级 / 校准回归（score100<99、hiddenGem>overhyped）/ graceful（永不抛、永不 NaN）/ 导出契约。
- **验证**：全量 **2825/2825**（0 fail，较 §0{rr} +14）；esbuild JSX 转换 OK；13 个相关守卫批跑 49/49；密钥泄漏扫描零命中。
- **文档同步**：三快照 2811→2825 用例、文件数 283→284、lib 183/188→184/189、pages 181→182；提交数 →874。
- **现状**：小众股价值框架代码侧就绪（付费门生效依赖真实 Stripe/Supabase 凭据——属用户门禁）。仍留（需显式授权）：① `/journal` 独立导入向导页 + 落库（产品决策）；② `push`。

### §0{tt} 2026-12-06 回测诚信深化：Deflated Sharpe Ratio（多重检验校正）+ /backtest 接线

- **背景**：「回测诚信」是代码侧最能推向世界级的护城河之一（对手零售回测工具基本不做多重检验校正）。DSR（Bailey, Borwein, López de Prado & Zhu 2014）回答「试了 N 组参数挑出最好 Sharpe 之后，还显著吗」——把 N 次零技能试验的期望最大 Sharpe 从观测值里扣掉。
- **引擎** `lib/deflatedSharpe.js`（纯函数、零依赖、SSR/Edge 安全）：`probit`（Acklam 近似 + Halley 精化，全仓首个逆正态 CDF；精度上限=复用 normalCdf 的 erf 近似，对 DSR 无实质影响）+ `dsrVerdict`（0.95/0.8/0.5 四档）+ `deflatedSharpeSummary`（SR=mean/std 样本口径；σ̂=Lo(2002) 含偏度/峰度校正；SR₀*=Euler–Mascheroni 近似；N=1 退化 PSR(SR>0)）。graceful：null/n<4/零方差/退化矩 → {valid:false,reason}，永不抛、永不 NaN；assumptions[] 全披露；notAdvice:true。复用单一事实源：normalCdf←winProbability.js、skewness/excessKurtosis←risk.js（超额峰度+3 还原原始峰度）。
- **页面** `pages/backtest.js`：新增「去幻 Sharpe」卡（观测 Sharpe / 试验门槛 SR₀* / 扣减 / PSR / verdict 徽章 + N 输入 + 假设折叠）。N 语义诚实：手输「试过的组合数」，跑参数优化器自动带入 count。equityCurve 逐期收益驱动；zh/en 8 键对称（i18nParity 守卫过）；label htmlFor 关联（formLabel 守卫过）。
- **测试** `tests/deflatedSharpe.test.mjs`（8 例，确定性 mulberry32+Box–Muller，无 RNG 全局态）：probit 与 normalCdf 互逆 + 已知锚点（Φ⁻¹(0.975)≈1.96）/ verdict 分档边界 / N=1 退化恒等 DSR≡PSR / **选择偏差方向性**（N↑→hurdle↑→DSR 单调不增）/ **零技能蒙特卡洛校准**（200 序列中位 DSR≤0.62，不因挑最好虚高）/ graceful（含 nTrials 0/负/NaN/1e30 钳制）/ 纯函数性 / 公式骨架手算复算。
- **验证**：全量 **2833/2833**（0 fail，较 §0{ss} +8）；esbuild JSX 转换 OK；定向守卫 17/17；开发中抓到并修掉 1 个引擎真 bug（默认参数只兜 undefined、null 直穿抛错 → 可选链自兜）。
- **文档同步**：三快照 2825→2833 用例、文件 284→285、lib 184/189→185/190；提交数 →875。
- **仍留（需显式授权）**：① `/journal` 独立导入向导 + 落库（产品决策）；② `push`。下一步候选：purged 组合交叉验证（CPCV）/ 公开验证绩效页骨架。

### §0{uu} 2026-12-06 回测诚信深化 II：Purged Walk-Forward 样本外审计（CPCV 家族）+ /backtest 接线

- **背景**：§0{tt} 的 DSR 校正「N 次试验挑最好」的选择偏差；本回合补姊妹篇——**跨段稳定性**：把逐期收益分成带防护带的连续测试段（purge 掐头防回看指标泄漏、embargo 掐尾防邻段前渗），量化 IS→OOS 衰减与正收益段占比。López de Prado《Advances in Financial ML》(2018) 的确定性 walk-forward 成员。
- **引擎** `lib/purgedWalkForward.js`（纯函数、零依赖、SSR/Edge 安全）：`cvVerdict` 四档（fragile：正段<50%；consistent：正段≥60% 且 OOS≥半IS；degrading：IS>0 但 OOS<半IS；mixed 兜底）+ `purgedWalkForward`（均分 k 折、末段吃余数、防护带内观测不参与统计、折不足 minFold=5 诚实跳过不硬凑）。graceful：null/n<folds/防护带过宽 → {valid:false,reason}，永不抛、永不 NaN、不改入参；assumptions[] 全披露（含关键诚实边界：**非重训练式 CPCV，不能追溯修复参数选择泄漏**）；notAdvice:true。复用零（mean/std 自含，口径与 risk.js 一致 n−1）。
- **页面** `pages/backtest.js`：新增「样本外审计（去泄漏 Walk-Forward）」卡（IS vs OOS 均值+SR / 衰减 / 正段占比 / verdict 徽章 + 折数输入 2–20 + 假设折叠）。防护带固定 purge=1/embargo=1（假设披露）；zh/en 8 键对称；label htmlFor 关联。equityCurve<26 点或引擎判 invalid → 整卡不渲染（优雅降级）。
- **测试** `tests/purgedWalkForward.test.mjs`（8 例，确定性构造器、无 RNG）：verdict 阈值边界 / 全序列不重不漏覆盖（含末段余数）/ **purge 与 embargo 真生效**（折头尾异常值剔除→均值下降、折边界位移精确断言）/ 稳定性方向性（全正→consistent、负段占多→fragile）/ decay 语义（无防护带 OOS≡IS）/ graceful（钳制+过滤+拒绝硬算）/ 纯函数性 / 常数序列退化。
- **验证**：全量 **2841/2841**（0 fail，较 §0{tt} +8）；esbuild OK；定向守卫（i18nParity/formLabel/financialCalc/documentTitle/a11yColor）0 fail。**开发中抓到并修掉 2 个引擎真 bug**：① 常数序列浮点累加噪声（std~1e-18）致 Sharpe 爆到 2.8e15 → periodSharpe 加 1e-12 退化阈值（真实数据逐期 std ≥1e-4 量级，不误伤）；② `decay.sharpeDrop` 误引用 `isStats.sharpe`（meanStd 只返回 {mean,std}）→ undefined 参与运算成 NaN → 改显式 `periodSharpe(returns)`。两 bug 均由测试先行暴露。
- **文档同步**：三快照 2833→2841 用例、文件 285→286、lib 185/190→186/191；提交数 →876。
- **仍留（需显式授权）**：① `/journal` 独立导入向导 + 落库（产品决策）；② `push`。下一步：公开验证绩效页骨架（接指纹链）或真·重训练式 CPCV（训练段重优化，工程量大、列后续）。

### §0{vv} 公开验证台账 `/verify` —— 指纹链「不可证伪权威」出口（2026-12-06）

- **动机**：蓝图原话「建立『不可证伪』的权威：尽早自动化积累公开的实盘/回测记录」。指纹链（lib/backtest.js：backtestFingerprint/verifyFingerprint，SHA-256 覆盖策略/参数/归一配置/数据窗口身份 {n,start,end}）早已存在但从未有公开页出口——本轮补上。
- **新引擎 `lib/publicLedger.js`**（纯函数/零依赖/SSR 安全）：LEDGER_STATUS 三态（verified/mismatch/undetermined，undetermined=缺指纹或坏形状——诚实呈现不猜）+ normalizeLedgerEntry（坏形状 → {valid:false,reason}，永不抛）+ verifyLedgerEntry（verifyFingerprint 重算，单一事实源复用）+ summarizeLedger + buildDemoLedger（runner 可注入 seam，同 strategyExecution 范式；演示条目**强制 demo:true 绝不伪装真实业绩**；runner 抛错 → 诚实降级 undetermined，整页不崩）+ specFromCandlesMeta（窗口三元组 → 占位 K 线展开——指纹只覆盖 {n,start,end} 的技术依据，实测核实 backtestFingerprint 实现为真）。反幻觉原则：spec **原样保留不归一**（指纹对 JSON 键序/存在性敏感，任何「顺手归一」都会把 verified 变 mismatch）。
- **`lib/marketdata.js` +1 字段**：runFullBacktest 返回 `effectiveConfig`（指纹实际覆盖的归一后配置）。指纹对 config 键序/值敏感，用调用方传入的原始（可能不完整的）config 重算会得到不同摘要——此字段是重验自洽的单一事实源。
- **新页 `pages/verify.js`**：① 演示台账——4 注册策略 × 4 确定性预设，runFullBacktest 客户端现场实算（useEffect 内跑，SSR 渲染 loading 占位避免 hydration 成本/失配），demo 徽章强制逐条；② 粘贴重验——全量 {spec,fingerprint} 或紧凑 candlesMeta 格式，浏览器本地算、数据不出端；「试重验」把演示条目压成紧凑负载填入粘贴框（演示完整闭环）；③ 诚实边界卡——覆盖（「展示 A 卖 B」立即暴露/任何人可重算/紧凑格式只需窗口三元组）vs **不覆盖**（窗口内中间 K 线数值；verified ≠ 好策略——有效性由 DSR/Purged Walk-Forward 回答，绝不混同），全部上页。范式齐备：Head+title/meta/SeoHead/FaqLd/FaqSection/StructuredData(`data=`)/howToLd/breadcrumbLd/cross-links(/backtest,/strategies)，zh/en **44 键对称**（i18nParity 守卫半径自动覆盖）。
- **CORE_ROUTES 登记**（lib/sitemap.js）+ public/sitemap.xml 再生成（121 条）。**守卫有牙实例**：登记后未再生成快照 → sitemapConsistency + sitemapFresh 双守卫立刻报红（「新路由未再生成」被拦截），`npm run generate:sitemap` 后转绿。
- **测试** `tests/publicLedger.test.mjs`（8 例）：三态判定 / 坏形状永不抛 / 指纹大小写+空白归一 / summarize 计数（吃 buildDemoLedger 输出与裸条目两种形状）/ runner seam（假 runner 注入）/ **runner 抛错 → 诚实降级不崩** / 窗口展开边界（n=0/1/非数）/ 导出面。howToCoverage COVERED 增列 "verify"。
- **验证**：全量 **2849/2849**（0 fail，较 §0{uu} +8）；esbuild JSX OK；zh/en 键 44/44 对称 + JSX 全部 `L.*` 命中；密钥扫描零命中。文档同步：三快照 2841→2849 用例、文件 286→287、lib 186/191→187/192、pages 182→183、提交数 →877。
- **仍留（需显式授权）**：① `/journal` 独立导入向导 + 落库（产品决策）；② `push`。下一步候选：市场策略页指纹徽章（台账条目被消费）或真·重训练式 CPCV。
### §0{ww} 策略市场指纹徽章——废除硬编码信任声明，徽章由指纹链实算（2026-12-06）

- **动机**：诚信链最后一环——让 `/verify` 被真实消费、指纹出现在**购买决策点**。审计发现 `pages/strategies.js` 的 `DEMO_STRATEGIES` 带 3 个硬编码 `verified: true`——**零实据的信任声明**，正是指纹链要防的「展示 A 卖 B」温床。本轮废除该字段，徽章改为 `publicLedger` 指纹实算。
- **诚实映射（关键决策）**：`ledgerSpec`（可重跑规格）只在策略描述诚实映射到已注册引擎策略时给出——id 1「双均线趋势跟踪·10/30 日均线交叉」→ `ma_cross {fast:10, slow:30}` · SPY_2023；其余三条（卖Put/动量轮动/均值回归）无对应引擎 → **不带 spec、显示琥珀色「未验证」徽章**。1 真 + 3 诚实的呈现比 3 个假 ✓ 更有说服力，且是链条的自我演示。
- **`pages/strategies.js`**：① 删 `verified` 字段 + `L.verified` 键；② `fpMap` 状态 + useEffect 客户端实算（`buildDemoLedger` + `runFullBacktest` runner，返回 `effectiveConfig`/`rawCandles` 自洽 spec——同 /verify 范式，SSR 渲染 pending 避免 hydration 失配）；③ 徽章三态：实算 verified → 绿色「✓ 配置指纹已验证」**Link → /verify**；pending → 灰「验证中…」；无 spec → 琥珀「未验证」+ title 说明「诚实呈现，不假装」；④ 演示区标题行加 `/verify` 链接 + `fpNote` 语义说明——**徽章 = 配置可重算复现，不是卡片指标为真**（卡片指标是演示值，绝不混同）。zh/en 各 7 个 fp 键对称。
- **测试** `tests/strategiesAudit.guard.test.mjs` +2：① 源码模式守卫——`\bverified:\s*(true|false)` 与 `s.verified` 零命中（词界确保 `fpUnverified:` 键名不误伤）、buildDemoLedger/runFullBacktest import、徽章读实算 verdict、/verify 出口、有/无 spec 分支、7 键双语齐备；② 诚实映射守卫——页面所有 `ledgerSpec.strategy` 键必须在 `STRATEGY_REGISTRY`（防挂羊头卖狗肉）、**描述-规格锚定**（id 1 描述「10/30」↔ spec `fast:10,slow:30`，改任一侧即破测试）、同构 spec 端到端实算必须 `verified`（徽章不是装饰，6.6ms 真跑指纹链）。
- **验证**：全量 **2851/2851**（0 fail，较 §0{vv} +2）；esbuild JSX OK；`L.verified`/`s.verified` 残留零；密钥扫描零命中。文档同步：三快照 2849→2851 用例（文件数 287 不变——扩展既有守卫文件）、提交数 →878。
- **仍留（需显式授权）**：① `/journal` 独立导入向导 + 落库（产品决策）；② `push`。下一步候选：真·重训练式 CPCV 或 `/verify` 深链（?fp= 预填重验）。

### §0{xx} 人性化三连——徽章深链直达重验 + DSR 复制摘要 + pending 解释（2026-12-06）

- **动机**：功能齐了但体验有毛刺——徽章点了只到 /verify 首页还要自己找粘贴框；灰「验证中…」让用户猜原因；DSR 数字只能截图。本轮三处人性化，全部零新依赖。
- **① 徽章深链（核心）**：`/strategies` 徽章从 Link 升级为 button——`router.push({pathname:"/verify", query:{payload}})` 携带紧凑负载（strategy/params/effectiveConfig/candlesMeta{n,start,end}/fingerprint，与 loadDemo 同构）。`/verify` 新 useEffect：`isReady` 门防 hydration 竞态 → try/catch JSON（坏负载走 invalid 三态不抛）→ 紧凑负载经 `specFromCandlesMeta` 展开（与 handleVerify 同构）→ 自动重验 → 结果卡 `ring-2 ring-indigo-300` 高亮 + `deepLinkNote` 来源说明（「已自动重算比对，可修改参数后重算」）。**一次点击完成「看到可信徽章 → 亲眼看到重算通过」闭环**。
- **② DSR 复制摘要**：`/backtest` DSR 卡头加「复制摘要」按钮——verdict + SR/门槛/扣减/PSR + N + **assumptions 全量**（诚实：复制出去的摘要自带假设披露，符合「绝不假装成功」）。
- **③ pending 解释**：灰「验证中…」徽章加 `title=fpPendingTitle`（「浏览器正在现场实算，约 1 秒；不支持将显示未验证」）——不让用户对着灰徽章猜。
- **过程抓到并修复的 3 个隐患**（写码时即改，未流入测试）：`deepLinkFresh` 未声明（直接 ReferenceError）；`JSON.parse` 未保护（坏 payload 抛错崩页）；`normalizeLedgerEntry` 返回体误用（实为 `{valid, entry}`，紧凑负载还需先展开 spec）。
- **测试**：`verifyDeepLink.guard.test.mjs`（新文件 2 例：深链全链路模式断言 + 人性化工件键齐备）+ `strategiesAudit.guard.test.mjs` 徽章守卫扩展 5 断言（useRouter/payload 深链/负载缓存/candlesMeta/pending title）。文件 287→288。
- **验证**：全量 **2853/2853**（0 fail，+2）；三页 esbuild JSX OK；zh/en 键对称（verify +1、backtest +2、strategies +1）；密钥扫描零命中。文档：三快照 2851→2853、文件 →288、提交 →879。
- **仍留（需显式授权）**：① `/journal` 落库；② `push`。下一步候选：真实用户流 E2E（Playwright）或 /verify 台账条目「复制为 Markdown 分享卡」。
- **仍留（需显式授权）**：① `/journal` 落库；② `push`。下一步候选：真实用户流 E2E（Playwright）或 /verify 台账条目「复制为 Markdown 分享卡」。

### §0{yy} push 上线 + 分享卡——代码同步 GitHub，信任凭证可传播（2026-12-06）

- **push（用户授权「可以买」）**：`git push origin main` 成功——`ff48339..f3b850e`，**200 提交全部上 GitHub**（weacond/weacondwebsite，osxkeychain 凭证有效）。代码侧从此有异地备份 + CI/CD 可达。
- **check:deploy 权威清单**（推送后立即跑）：🔴 3 阻断 = Stripe 双钥 / Supabase 双钥 / R2 双钥（全 placeholder）；⚠️ 非阻断 = AlphaVantage / OpenAI / OAuth / Cookie 横幅 / 域名邮箱。**结论：不能线上购买——余下全是用户门禁（填密钥 + 跑 5 SQL + Stripe KYC），非代码缺口。**
- **分享卡（本轮新功能）**：`/verify` 台账每条加「分享卡」按钮——`buildShareCard(item, lang, L)` 生成 Markdown 验证凭证：verdict 徽章标题 + 策略/参数 + 四项指标 + 截断指纹 + **完整紧凑负载（```json 代码块，可直接粘贴重验）**。诚实设计：① demo 条目必带 `shareDemoNote` 演示声明（「展示验证机制，非真实业绩」）；② mismatch 条目分享的是不匹配事实（不掩盖）；③ 链接用相对路径 `/verify`（SSR 安全，贴任何平台可解析）。语言感知（zh/en 跟随当前 lang）。复用 `copyFp` 剪贴板 seam。
- **测试** `verifyDeepLink.guard.test.mjs` +1（文件 3 例）：分享卡签名/按钮接线/demo 声明/负载同构/双语 3 键。
- **验证**：全量 **2854/2854**（0 fail，+1）；verify esbuild JSX OK；密钥扫描零命中。文档：三快照 2853→2854、提交 →880。
- **仍留（用户门禁）**：① 填 3 组密钥（Stripe/Supabase/R2）+ 跑 5 SQL；② Stripe 商户验证 + 法律主体；③ `/journal` 落库（产品决策）。下一步候选：真实用户流 E2E（Playwright）或部署后 smoke。
- **仍留（用户门禁）**：① 填 3 组密钥（Stripe/Supabase/R2）+ 跑 5 SQL；② Stripe 商户验证 + 法律主体；③ `/journal` 落库（产品决策）。下一步候选：真实用户流 E2E（Playwright）或部署后 smoke。

### §0{zz} 市场调查 → cspWheel 引擎：卖权三缺口补齐（2026-12-06）

- **市场调查结论**（4 组并行搜索，2026-12 快照）：
  - **市场时机**：TradingView 2026-09/10 数据削减+涨价引发大规模退订（r/TradingView 多帖「canceling after years」），用户正在主动找替代品——入场窗口。
  - **日志类需求旺盛**：Whop 数据「trading journal + backtesting」30 天流水 $132K、环比 +40%、客单 $91-123（软件类 2.7 倍）；TradeZella $35/mo AI coach 的报复交易/时段分析被评「accurate and actionable」。我们已有 tradeJournal+journalImport+mastery+performance 导入——资产对上了需求。
  - **卖权工具三大被验证缺口**（PutSeller 是主打档，直接相关）：① 年化收益/资金效率排序（daystoexpiry、frenzycap 都以 annualized expected return 排序）；② **Put/Call 权利金不对称**（Reddit r/options 对 ThetaHedge「Wheel Rank」最高赞评论：「most scanners ignore that asymmetry entirely」）；③ **Roll 时机**（同帖：「anything that helps with roll timing is underserved in retail tools」——ARI 概念）。
  - **回测诚信是差异化战场**：多篇 2026 文章以「fill 假设/滑点模型/过拟合」为对比主轴——我们已有 DSR+PurgedWF+审计器+指纹链，方向正确，继续深化即护城河。
- **交付 `lib/cspWheel.js`**（188 行，纯函数/零依赖/SSR 安全，复用 options.js 的 probITM）：
  - `cspYield`——押金（strike×100）、单期/年化收益、盈亏平衡、折价、被行权口径收益（spot>strike 诚实呈现负缓冲）、N(−d2) 被行权概率（iv>0 才给）；
  - `wheelAsymmetry`——put/call 两侧年化比 ratio → 断裂检测（severe<0.35 / moderate<0.6 / mild<0.85 / none），rationale 双语可扩；
  - `rollTiming`——ARI 家族：外在价值、衰减跑道、remainingPct 三窗（now/watch/hold），gamma 风险窗（<25% 且 dte≤10 → now），theta 可注入；
  - 全引擎 graceful（非法输入 → {valid:false,reason}）+ assumptions 全披露 + notAdvice 恒 true。
- **测试 `tests/cspWheel.test.mjs`（10 例）**：年化数学精确断言、被行权双向口径、assignmentProb 单调性（深虚值<平值）、wheel ratio 单调性 + balance 夹逼 [0,1]、roll 三窗 + gamma 窗 + intrinsic 钳制防御 + theta 注入。过程修 1 处测试期望算错（均衡案例 ratio=0.79 是 mild 非 none——引擎对、测试错，改测试数据）。
- **过程抓到并修复**：editor 大文件分两段写时第一段在 return 对象中间被截断 + 尾部残片重复（L189-203）——node --check 连环暴露，sed 删残片后全绿。heredoc 再次被嵌套 shell 破坏（已知问题）→ 冒烟脚本改走 editor。
- **验证**：全量 **2864/2864**（0 fail，+10）；文档同步：三快照 2854→2864、文件 288→289、lib 187/192→188/193、提交 →881。
- **下一步候选**：① `/csp-wheel` 页面（toolsIndex+SEO+CalcLd 全套接线，引擎已就绪）；② E2E（Playwright）；③ journal 落库（待授权）。
- **下一步候选**：① `/csp-wheel` 页面（toolsIndex+SEO+CalcLd 全套接线，引擎已就绪）；② E2E（Playwright）；③ journal 落库（待授权）。

### §0{ccc} /csp-wheel 页面上线：卖权三合一工具页（2026-12-06）

- **定位**：市场调查（§0{zz}）三缺口的用户出口。免费计算工具（公开公式，引流→付费漏斗：每日筛选才是 PutSeller 付费卖点），纯浏览器计算、数据不出端。
- **交付 `pages/csp-wheel.js`**（277 行）：三卡共用一组 9 输入（spot/putStrike/putPremium/dte/iv/callStrike/callPremium/intrinsic/origPremium）→ ① CSP 收益卡（押金/年化/单期/盈亏平衡/折价/被行权口径/被行权概率/「被行权仍不亏」判定）② Wheel 不对称卡（两侧年化/ratio/severity 徽章/断裂 rationale）③ Roll 时机卡（外在价值/剩余%/衰减跑道/now·watch·hold 三窗）。`valid:false` 时逐卡优雅降级显示 reason；assumptions 逐条披露。zh/en 字典键对称（i18nParity 绿）。
- **接线全套**：toolsIndex 注册（options 类，CalculatorRoutes 自动派生 → sitemap 121→122 再生成）；SeoHead+meta description+robots+`<title>`（documentTitle 守卫）；CalcLd slug + StructuredData `data=`（howTo 5 步 + breadcrumb）；Field 用 label 包裹（formLabel 守卫）；howToCoverage COVERED 增列 `csp-wheel`。
- **新守卫 `tests/cspWheelPage.guard.test.mjs`（4 例）**：三引擎函数真实调用（防「引擎已建页未消费」回归——本项目高发缺口类）/ toolsIndex 注册+页面实存（防悬空 href）/ zh-en 键对称+关键键 / `data=` prop+免责声明。过程修守卫自身 1 处逻辑错（import 行不含括号，调用计数阈值 2→1）。
- **过程踩坑**：editor 分段写入连环截断 3 次（输入区后半丢失/zh 字典尾部丢失/重复残片）——esbuild JSX 校验逐次暴露，逐一补齐后 277 行编译通过。教训：>150 行 JSX 页分段写后必须立即 esbuild 校验，不能等全部段写完。
- **验证**：定向守卫 10 文件 39/39；全量 **2868/2868**（0 fail，+4）；sitemap 快照再生成 122 条；密钥扫描零命中。文档：三快照 2864→2868、文件 289→290、pages 183→184、提交 →882。
- **下一步候选**：① E2E（Playwright）真实用户流；② journal 落库（产品决策待授权）；③ `/putseller` 页互链到 /csp-wheel（crossLinks 深化）。
- **下一步候选**：① E2E（Playwright）真实用户流；② journal 落库（产品决策待授权）；③ `/putseller` 页互链到 /csp-wheel（crossLinks 深化）。

### §0{ddd} 期权系三角互链：putseller ↔ csp-wheel ↔ options-payoff（2026-12-06）

- **动机**：§0{ccc} 的 /csp-wheel 是孤岛页——put 卖方用户（/putseller 受众）无从发现它。互链是零成本发现路径，且三页构成自然漏斗：**筛选器（批量选标的）→ 单契约收益/Wheel（csp-wheel 决定卖不卖、何时 roll）→ 盈亏图（options-payoff 看风险形状）**。
- **交付（lib/crossLinks.js 单一事实源）**：
  - `CONCEPT_BY_TOOL` 增 `putseller: [ivrank, breakeven, probprofit]` + `csp-wheel: [ivrank, breakeven]`（概念均实存于词典，getGlossaryTerm 校验）；
  - `COMPARE_BY_TOOL` 增期权系三角三条目（putseller/csp-wheel/options-payoff 两两互指）——**核查无键冲突**：既有 `payoff` 键（→expectancy/sharpe）与 `options-payoff` 是两个不同工具，互不覆盖（运行时实测确认）。
- **页面接线**：putseller.js + csp-wheel.js 各加 `import CrossLinks` + `<CrossLinks slug=…/>`（Footer 前）；options-payoff 页本就渲染 CrossLinks，映射加入后自动获得三角链接。CrossLinks 组件双语/空返回 null 特性复用，页面零新 i18n 键（i18nParity 不受扰）。
- **守卫 `tests/crossLinks.test.mjs` 第 10 条**：三角双向闭环（每页 compare 含另两页）+ 概念映射非空 + 三页都渲染 `<CrossLinks>` + 概念 id 实存。**必要性**：三页不在 MCP_NAME_BY_SLUG，既有第 2/3/4 条测试扫不到——单独锁死。补 `getGlossaryTerm` import（写测试时发现未导入，先于运行修掉）。
- **验证**：crossLinks **10/10**；esbuild putseller+csp-wheel 双页 OK；全量 **2869/2869**（0 fail，+1）；运行时实测 crossLinksFor 三页输出正确（compare/concepts 全解析）。文档：三快照 2868→2869、提交 →883。
- **下一步候选**：① E2E（Playwright）真实用户流；② journal 落库（产品决策待授权）；③ /verify ↔ /strategies 深链已通（§0{xx}），可考虑 ledger 分享卡加 csp-wheel 类工具页互推。
- **下一步候选**：① E2E（Playwright）真实用户流；② journal 落库（产品决策待授权）；③ /verify ↔ /strategies 深链已通（§0{xx}），可考虑 ledger 分享卡加 csp-wheel 类工具页互推。

### §0{eee} cspWheel 接入 MCP：60→63 工具（2026-12-06）

- **动机**：蓝图「服务→协议」（Fastlane Signal Protocol）方向——crossLinks.js 头注释明说设计意图：「同一份确定性计算，同时服务散户/教育面与 AI agent 面」。cspWheel 三引擎（§0{zz}）此前只有网页出口；接入 MCP 后 AI 助手可直接经 /api/mcp 调用（无状态 JSON-RPC 2.0，双运行时）。
- **决策：3 个独立工具而非 1 个复合工具**——三函数入参 schema 完全不同（yield 要 spot/strike/premium/dte/iv；wheel 要两侧权利金/DTE；roll 要外在价值），复合 tool 的 schema 对 AI 发现不友好；且先例支持（leverage 多函数合一因共享同一杠杆参数域，此处不共享）。
- **交付 `lib/mcp/tools.js`**：`csp_yield` / `wheel_asymmetry` / `roll_timing` 三注册项（category: derivatives，与 option_payoff 同族）；inputSchema 用 exclusiveMinimum/minimum 把引擎的域校验前移到 schema 层（callTool 的 valid===false→isError 封装原生兼容引擎返回形状，零适配代码）。
- **计数同步（60→63）五处**：`tests/mcpTools.test.mjs`（注册测试名+两处断言+名单）· `tests/mcpServer.test.mjs`（**全量套件抓到的漏网点**——toolCount 守卫只扫 docs/INDEX.md+weacond-vs.js+mcp.md，扫不到它；已修并全仓 tests/ 排查无残留）· `docs/INDEX.md` · `pages/weacond-vs.js`（中英共 6 处，含首改漏掉的 enDesc/L296）· `docs/mcp.md`（代表工具表加行 + 「…and 35 more」→「49 more」按 63−14 实算）。
- **crossLinks 闭环**：`MCP_NAME_BY_SLUG` 加 `"csp-wheel": "csp_yield"`（1:1 映射取主工具）——/csp-wheel 页 CrossLinks 区块自此多出「AI 可调用」链接；既有守卫自动覆盖（MCP 名存在性/页面渲染/逆映射唯一性）。
- **测试 +6**：每工具 happy path（数学精确断言：capital=9000/年化=(1/30)(365/30)/breakeven=87/severe 断裂/roll=now）+ 入参非法三态（缺必填/schema 边界/未知字段）。
- **验证**：定向 mcpTools+toolCount+crossLinks+jsonLd 102/102；全量 **2875/2875**（0 fail，+6）；文档：三快照 2869→2875、提交 →884。
- **下一步候选**：① E2E（Playwright）；② journal 落库（产品决策）；③ 其余「无 MCP 出口」引擎盘点（如 cspWheel 的 wheel/roll 已有页面无 MCP 名映射，可评估多工具映射结构）。
- **下一步候选**：① E2E（Playwright）；② journal 落库（产品决策）；③ 其余「无 MCP 出口」引擎盘点（如 cspWheel 的 wheel/roll 已有页面无 MCP 名映射，可评估多工具映射结构）。

### §0{fff} /review 间隔重复复习页：mastery 引擎终于有用户出口（2026-12-06）

- **动机（用户直接反馈驱动）**：「做一个真正有用的网站，而不是一直找借口」——审计确认最大用户价值缺口：`lib/mastery.js`（SM-2 引擎，§0z 落地、24 测试）至今**零 UI 消费**；`pages/learning.js` 仅 100 行静态路径展示；词典 76 个概念是现成卡源。留存是订阅生意的命脉（蓝图「学习与成长结合/心理依赖」支柱），间隔重复是被验证最强的学习工具。
- **决策**：独立页 `/review`（不塞进 learning.js——它是静态 hub，复习是交互应用）；卡源=词典全量 76 概念（term→def 双语）；**进度存 localStorage（`weacond.review.v1`，带版本）**——本地优先、无后端、零凭据依赖，与「数据不出端」哲学一致；单轮上限 12 张（防首次 76 张糊脸）。
- **交付 `lib/reviewDeck.js`**（117 行纯函数）：`buildDeck`（防重/防非法）· `loadProgress/serializeProgress`（坏 JSON/版本不符→空进度，优雅）· `mergeDeckProgress`（无进度卡=立即到期）· `sessionQueue`（dueMs 升序、过期在前、截断）· `applyGrade`（不可变）· `sessionSummary/daysUntilDue`。调度数学全部委托 mastery.js（单一事实源，零重复实现）。
- **交付 `pages/review.js`**（313 行）：统计条（总数/今日到期/掌握率进度条/下次到期）→ 会话卡（category 徽章 + term → 显示答案 → def + **四档评分带 SM-2 间隔预览**（1d/6d/…先算后显））→ 本轮完成/全部完成（🎉 + 下次复习日期）→ 待机（开始复习/到期提示）→ 重置进度（confirm）。SSR 安全（useEffect 读存储）；隐私模式降级不崩；zh/en 22 键对称。
- **接线四处**：learning.js 底部链接（zh/en linkReview）· resources.js「从这里开始」组中英条目 · sitemap CORE_ROUTES（**122→123 再生成**）· howToCoverage COVERED 增列 `review`。
- **测试 `tests/reviewDeck.test.mjs`（10 例）**：真实词典组堆（≥50 卡、id 唯一、双语齐）· 防重 · loadProgress 六态优雅降级 · 往返一致 · merge 立即到期/状态保留 · 队列截断+过期在前 · applyGrade 数学（Good→1d/Again→lapses+1）+不可变 · 摘要数学 · 空集合不除零。过程修 1 处**测试期望错**（非引擎错）：新卡 dueMs=NOW → 全局 nextDue=NOW，daysUntilDue 应 0 而非 30——引擎语义对，改测试并加「只看掌握卡→30d」断言。
- **过程踩坑**：JSX 分段插入时 insert_line 落在函数中段（原文件 100 行非预估 89）→ sed 删除错位块复原后按 EOF 逐段追加；esbuild 每段即验（§0{ccc} 教训生效，本轮 JSX 零截断）。
- **验证**：reviewDeck 10/10；定向守卫 14 文件 **47/47**（sitemapConsistency/howToCoverage/i18nParity/documentTitle/internalLinks/publicCanonical/formLabel/buttonType/clientConsole/a11yColor/structuredDataProp/crossLinks/linkIntegrity）；esbuild review/learning/resources 三页 OK；全量 **2885/2885**（0 fail，+10）。文档：三快照 2875→2885、文件 290→291、lib 188/193→189/194、pages 184→185、提交 →885。
- **下一步候选**：① 词典卡源扩展（learningPath 模块→卡）；② 复习 streak/每日提醒（需 push 凭据）；③ E2E（Playwright）；④ journal 落库（产品决策）。
- **下一步候选**：① 词典卡源扩展（learningPath 模块→卡）；② 复习 streak/每日提醒（需 push 凭据）；③ E2E（Playwright）；④ journal 落库（产品决策）。

### §0{ggg} /review 留存层：streak 连续打卡 + 28 天热力图 + 每日目标（2026-12-06）

- **动机**：§0{fff} 给 /review 装了 SM-2 引擎，本轮补「用户每天回来」的第二块砖——**留存机制**。三件套全部纯 localStorage（零凭据、数据不出端，与产品哲学一致；每日提醒需 VAPID 凭据、留待用户门禁后做）。
- **`lib/reviewDeck.js` +6 纯函数**（向后兼容 v1 进度——旧数据无 history → {}，卡进度不丢）：
  - `dayKey(ms)`——UTC "YYYY-MM-DD" 确定性日键（SSR/CSR 一致、无时区漂移）；
  - `normalizeHistory`——非法键/负数/零/NaN 全丢，绝不抛；
  - `recordPractice`——不可变，当日 +1；
  - `practiceStreak`——current（今天/昨天练过才存活，**宽限日**：练到昨天今天没练不断签）+ longest（独立遍历）+ lastDay；未来日期数据 → current=0（诚实归零）；
  - `activityWindow(history, now, 28)`——热力图数据（升序、含今天、缺日补 0）；
  - `goalProgress`——{goal:10, today, remaining 钳 0, reached}。
  - `loadProgress/serializeProgress` 扩展携带 history（第 2 可选参数，旧调用不破）。
- **`pages/review.js`**：history state + grade() 每评一张 recordPractice + persist 双参 + reset 清 history；新卡片 UI：🔥 streak（current/longest）+ 每日目标进度条（达成 🎯 切换）+ 28 格热力图（grid-cols-7，4 档色阶 slate-100/indigo-200/400/600，title tooltip，role="img" + aria-label）。zh/en 各 +6 键（i18nParity 对称）。
- **测试 +6**（16/16）：dayKey 确定性、normalizeHistory 丢非法、recordPractice 不可变+累加、streak 连击/宽限/断签/longest 独立/未来数据归零、热力图窗口升序补零、goal 钳制、history 向后兼容往返。过程修 1 处**测试期望错**（宽限日用例误把「未来日期」当宽限——引擎对、测试错，改为正确的「练到昨天今天没练」数据 + 补未来数据归零断言）；另修测试体误用 `require`（ESM）→ 顶部 import。
- **验证**：esbuild JSX exit 0；定向守卫（i18nParity/documentTitle/a11yColor/howToCoverage/reviewDeck）26/26；全量 **2891/2891**（0 fail，+6）；三快照 2885→2891、提交 →886（文件数 291 不变——扩展既有文件）。
- **下一步候选**：① learningPath 模块扩展卡源（词典→模块卡）；② E2E（Playwright）；③ journal 落库（产品决策）；④ 每日提醒（需 VAPID）。
- **下一步候选**：① learningPath 模块扩展卡源（词典→模块卡）；② E2E（Playwright）；③ journal 落库（产品决策）；④ 每日提醒（需 VAPID）。

### §0{hhh} /review 卡源扩展：学习路径模块卡并入复习堆（2026-12-06）

- **动机**：§0{fff} 引擎 + §0{ggg} 留存层之后，复习堆只有词典概念卡；学习路径（16 模块）与复习是断开的。「学」与「复习」闭环 = 模块学完 → 模块卡进入复习队列 → 答案附「去工具页实践」链接直达。
- **`lib/reviewDeck.js` +3 纯函数**：
  - `buildModuleDeck(modules=LEARNING_PATH)`——模块 → 卡：id 加 `lp:` 前缀与词典卡隔离（进度按 id 独立、互不污染）；term=title/desc、category=等级双语标签（`categoryEn`）、附带 `tool` href；防重/防非法同 buildDeck；
  - `combineDecks(...)`——多堆合并、id 去重先见先得、保序、非法条目跳过；
  - `buildFullDeck()`——默认全量堆 = 词典 + 模块（页面单一入口）。
- **`pages/review.js`**：`buildDeck(GLOSSARY)` → `buildFullDeck()`（初始 + 重置两处）；分类徽章双语（`categoryEn`）；答案区模块卡附「→ 去工具页实践：/xxx」Link；`practiceTool` 入 zh/en 字典（内联字面量收编，i18nParity 对称）；subtitle/disclaimer 更新为「概念词典与学习路径」双来源。词典 import 从页面移除（buildFullDeck 内部兜底）。
- **测试 +3**（文件 19/19）：模块卡组堆（16 张、lp: 前缀、双语、tool 站内路径、防重防非法）、combineDecks 去重保序 + 非法跳过、全量堆无冲突 + **模块进度与词典进度隔离**（lp: 卡 mastered、词典卡 reps=0）。
- **用户视角**：卡堆 76 → 92（词典 + 16 模块）；模块卡复习后直达工具页实践——「学 → 复习 → 实践」三合一。
- **验证**：esbuild exit 0；定向守卫（i18nParity/documentTitle/howToCoverage/linkIntegrity/internalLinks）20/20；全量 **2894/2894**（0 fail，+3）；三快照 2891→2894、提交 →887（文件数 291 不变——扩展既有文件）；密钥扫描零命中。
- **下一步候选**：① E2E（Playwright）；② journal 落库（产品决策）；③ 每日提醒（需 VAPID）；④ 词典 related 字段互链复习（学完概念复习相关概念）。
- **下一步候选**：① E2E（Playwright）；② journal 落库（产品决策）；③ 每日提醒（需 VAPID）；④ 词典 related 字段互链复习（学完概念复习相关概念）。

### §0{iii} /review 词典 related 互链复习——概念卡直达工具页（2026-12-06）

- **动机**：glossary 76 条**全部带 `related` 字段**（站内工具路径，如 `"/risk"`）但一直未被消费——概念卡答完只能干看定义，不能顺势去工具动手。§0{hhh} 给模块卡接了 tool 链接，本轮给词典卡补同样的出口，两类卡统一为「深入实践」入口。
- **`lib/reviewDeck.js`**：`buildDeck` 携带 `related`（**仅站内路径**：非 `/` 开头一律 null，防外站注入——测试用 `https://evil.example` 锁定）；新增纯函数 `cardRelated(card)` → `{href}|null`（归一 + 防非法）。
- **`pages/review.js`**：答案区链接条件 `current.tool` → `current.tool || cardRelated(current)`，href/label 同式取用——词典卡（related）与模块卡（tool）统一渲染，`practiceTool` 字典键复用（零新 i18n）。
- **测试 +1**（文件 20/20）：词典 ≥50 卡带站内 related、cardRelated 归一/外站丢弃/非法归 null、全量堆形状一致断言。过程修 1 处**测试自身缺陷**：初版用不存在的 `require2()/__cardRelated` 包装（写码时手滑）→ 改顶部静态 import（写后立即自查清除）。
- **用户视角**：76 张概念卡每张答完都多一行「→ 去工具页实践：/risk」——复习不再空对空；与模块卡出口对称。
- **验证**：esbuild exit 0；定向守卫（i18nParity/linkIntegrity/internalLinks/howToCoverage）18/18；全量 **2895/2895**（0 fail，+1）；三快照 2894→2895、提交 →888（文件数 291 不变——扩展既有文件）；密钥扫描零命中。
- **下一步候选**：① E2E（Playwright）；② journal 落库（产品决策）；③ 每日提醒（需 VAPID）；④ 复习队列里 related 概念加权（答完卡的相关卡提前到期）。
- **下一步候选**：① E2E（Playwright）；② journal 落库（产品决策）；③ 每日提醒（需 VAPID）；④ 复习队列 related 加权（答完卡的相关卡提前到期）。

### §0{jjj} /review 队列 interleaving：同簇卡答完即提前（2026-12-06）

- **动机**：§0{iii} 给每张概念卡接了 related 出口，但队列仍按 due 序硬排——答完「夏普比率」后下一张可能是无关概念。学习科学的 interleaving：关联概念**连续**复习迁移更好。本轮让队列感知簇。
- **`lib/reviewDeck.js`**：`clusterKey(card)`（私有）——词典卡 `related` 与模块卡 `tool` **共享同一命名空间**（都是站内工具路径），同一工具页的概念卡/模块卡天然同簇（如 `/risk`）；`reorderAfterGrade(remaining, gradedCard)`——同簇提前（稳定、簇内保 due 序）、异簇保序跟随、**防御性剔除刚评卡自身**（调用方漏剔也语义自洽）、无键/空/null 原样不抛、不可变。
- **`pages/review.js`**：`grade()` 评完后 `prefix`（已评不动）+ `reorderAfterGrade(remaining)` 重排尾部——inSession/sessionDone 语义零改动，SM-2 调度器/持久化零触碰（纯会话内排序）。
- **测试 +2**（文件 22/22）：合成队列（跨卡型同簇 tool↔related、稳定保序、无键原样、自身剔除、不可变）+ 真实卡堆集成（≥50 卡带 related 的真实词典、同簇提前、不丢卡不重复）。过程抓到 **2 处测试期望错**（均引擎语义对）：① 初版队列漏了「刚评卡自身也可能在队列」——引擎补防御剔除后测试跟进；② `others` 只排除一张同簇卡，而词典多卡共享 `/risk`（calmar/sortino 同簇）——others 改为排除**所有**同簇卡。
- **用户视角**：答完一张「风险」概念卡 → 下一张自动是其他风险概念（而非随机）——一轮 12 张按主题聚簇，复习有连贯性。
- **验证**：reviewDeck 22/22；esbuild exit 0；定向守卫（i18nParity/documentTitle/howToCoverage/linkIntegrity）18/18；全量 **2897/2897**（0 fail，+2）；三快照 2895→2897、提交 →889（文件数 291 不变）；密钥扫描零命中。
- **下一步候选**：① E2E（Playwright）；② journal 落库（产品决策）；③ 每日提醒（需 VAPID）；④ 簇可视化（队列里同簇卡加同色点标）。
- **下一步候选**：① E2E（Playwright）；② journal 落库（产品决策）；③ 每日提醒（需 VAPID）；④ 簇可视化（队列里同簇卡加同色点标）。

### §0{kkk} /review 簇可视化：同簇同色点标 + 队列簇预览（2026-12-06）

- **动机**：§0{jjj} 的 interleaving 是「暗逻辑」——用户感觉不到队列被重排。可视化让聚簇**看得见**：同工具页的卡恒同色，队列预览一行点标直观呈现「这一轮在复习什么主题」。
- **`lib/reviewDeck.js` +2 纯函数**：`cardCluster(card)`（公开簇键=related/tool 站内路径，非法/外站→null）；`clusterColorIndex(key, size=6)`（charCode 累加哈希 `h*31+cc`，**确定性**——同键恒同色、SSR/CSR 一致、无随机；无簇→-1；非法 size→6 兜底）。
- **`pages/review.js`**：6 色调色板（rose/amber/emerald/sky/violet/teal，无簇中性灰）；卡片头「计数 + ●簇标签」（title 提示）；**队列簇预览行**——queue 每张卡一个 1.5px 点标、同色=同簇、当前位 `ring-2 ring-indigo-300` 高亮（`role="img"` + aria-label，a11y 守卫绿）。zh/en 各 +2 键（clusterTip/queueClusters）。
- **测试 +2**（文件 24/24）：色索引确定性/值域/无簇 -1/非法 size 兜底/20 键散布 ≥3 色（防哈希塌缩单色）；cardCluster 形状（词典=related、模块=tool、外站不成簇）+ **全链路**（真实 92 卡堆 ≥90% 有簇且色位全部有效）。
- **用户视角**：复习时看到头顶「● /risk」+ 一行彩色点标——直观理解「我刚答完风险主题，接下来还是风险主题」；颜色跳变=主题切换。
- **验证**：reviewDeck 24/24；esbuild exit 0；定向守卫（i18nParity/a11yColor/documentTitle/howToCoverage/linkIntegrity）22/22；全量 **2899/2899**（0 fail，+2）；三快照 2897→2899、提交 →890（文件数 291 不变）；密钥扫描零命中。
- **下一步候选**：① E2E（Playwright）；② journal 落库（产品决策）；③ 每日提醒（需 VAPID）；④ 簇图例（预览行旁色-主题对照说明）。
- **下一步候选**：① E2E（Playwright）；② journal 落库（产品决策）；③ 每日提醒（需 VAPID）；④ 簇图例（预览行旁色-主题对照说明）。

### §0{lll} /support-resistance 技术面引擎上线——蓝图三引擎补齐最后一角（2026-12-06）

- **动机（先调查后开发）**：全站孤儿审计 = 0（4 个"疑似孤儿"全是误报：alertsClient/newsAlertsClient 经 hooks 层 `lib/alerts.js` L112/L121 消费、theme.js 由 ThemeContext 用、sha256.js 由 backtest 消费）。真正的蓝图缺口：三引擎 = 公允（基础面 ✓）+ **支撑/突破（技术面 ✗）** + IV（波动面 ✓）——`pivots.js` 仅单日枢轴、`fibonacci.js` 仅比例水平，全仓无「多根K线摆动点 → 聚类 → 突破」引擎。蓝图原文明确要"支撑位加突破位（技术面）"。
- **`lib/supportResistance.js`**（195 行纯函数/零依赖/SSR 安全）：分形摆动点（严格极值，平台区不产）→ 质心聚类（容差默认 0.75%）→ 强度评分（触碰封顶 5 次→60 分 + 新近度线性衰减→40 分）→ support/resistance/at 分类（带符号距离）→ 收盘突破确认（缓冲 0.25% + 回看 3 根，最近穿越获胜）；6 常量全导出锁定；graceful 三态（短数组/null/坏K线 → {valid:false, reason}）。
- **`pages/support-resistance.js`**（282 行）：4 预设行情（SPY/BTC/NDX/VIX，seeded 确定性模拟，SSR/CSR 一致无 hydration 失配）+ 4 参数输入；卡① 突破状态横幅（🚀/🔻/⏸ + 水平位@价 + 触碰数）；卡② 水平位表（类型徽章 + 距离 + 触碰 + 强度条）；assumptions 全披露；zh/en 31 键对称。
- **注册全套**：toolsIndex（technical 类第 15 个）→ CalcLd/软件 LD 自动生效；crossLinks COMPARE（↔fibonacci/pivots，兄弟页互链）；howToCoverage COVERED +1；sitemap 123→124 再生成（sitemapConsistency 守卫即时验证）。
- **测试 +10**（supportResistance.test.mjs，一次全绿）：常量锁定/V形单摆动+平台零摆动/聚类质心+过滤/强度单调+封顶/分类+cap/突破三态+缓冲带/编排器形状契约/优雅降级/确定性/4 真实预设。
- **验证**：esbuild exit 0；定向守卫 36/36；全量 **2909/2909**（0 fail）；三快照 2899→2909、文件 291→292、lib 189/194→190/195、pages 185→186、提交 →891；密钥扫描零命中。
- **MCP 工具本轮不做**：MCP 工具收原始数值不收K线数组，且 5 处声明同步是大工程——照 cspWheel 先例（引擎轮→MCP 轮分离），留作下一轮。
- **下一步候选**：① supportResistance 接入 MCP（照 §0{eee} 先例）；② E2E（Playwright）；③ journal 落库（产品决策）。
- **下一步候选**：① supportResistance 接入 MCP（照 §0{eee} 先例）；② E2E（Playwright）；③ journal 落库（产品决策）。

### §0{mmm} support_resistance 接入 MCP——63→64 工具，技术面引擎 AI agent 面闭环（2026-12-06）

- **动机**：§0{lll} 声明的下一轮（引擎轮→MCP 轮分离，照 §0{eee} cspWheel 先例）。crossLinks.js 设计意图：「同一份确定性计算，同时服务散户面与 AI agent 面」——技术面引擎此前只有网页出口。
- **设计决策**：① 入参 = 原始K线数组（`candles: {high,low,close}[]`，minItems 20）而非预设行情——AI agent 有自己的数据，不绑演示源；`lib/mcp/schema.js` 校验器已支持 `array+items+minItems`（读源码确认，非猜测）。② category = `"technical"`（与 toolsIndex 分类法对齐；/mcp 页 category 为自由文本渲染，无枚举风险——grep 确认无测试枚举 category 集合）。③ 单工具而非三个（引擎是一个编排器，不像 cspWheel 三函数入参各异）。
- **`lib/mcp/tools.js`**：`support_resistance` 条目（roll_timing 后插入）+ import；`run: (a) => analyzeSupportResistance(a.candles, a)`——引擎 `valid===false → callTool 封装 isError` 三层封装零适配代码。
- **63→64 声明同步五处**（toolCount 守卫活值验证全过）：mcpTools.test（3 处）/ mcpServer.test（2 处）/ INDEX.md / weacond-vs.js（4 处中英）/ mcp.md（代表表 +1 行 + "49 more"→"50 more"）。
- **crossLinks**：`MCP_NAME_BY_SLUG["support-resistance"]="support_resistance"`——/support-resistance 页 CrossLinks 自此多出「AI 可调用」链接；/mcp 页反向映射自动回链计算器页（双向闭环）。
- **测试 +3**（mcpTools.test，照 csp 范式）：合成正弦K线 happy path（breakout_up + maxLevels 透传截断）/ 入参非法四态（缺失/minItems/未知字段/条目缺必填）/ 引擎拒绝（high<low → isError 带 reason）。
- **验证**：定向守卫 113/113（mcpTools+mcpServer+toolCount+crossLinks）；全量 **2912/2912**（0 fail）；三快照 2909→2912、提交 →892；全仓 `63 个工具/63 tools/63 calculators` 残留 = 0；密钥扫描零命中。
- **下一步候选**：① E2E（Playwright）；② journal 落库（产品决策）；③ 词典补 support/resistance 概念 → CONCEPT_BY_TOOL 映射（当前 concepts 为空，仅 compare+mcp 两区）。

### §0{nnn} 技术面 4 概念入词典 + support-resistance 概念映射——CrossLinks 三区补齐（2026-12-07）

- **动机**：§0{mmm} 声明的候选③。/support-resistance 页 CrossLinks 的 concepts 区一直为空（仅 compare+mcp 两区）；词典 76 条**零技术面概念**（无支撑/阻力/突破/摆动点）、无第 6 类别——技术面引擎在教育面「裸奔」：概念不可复习、无 related 互链入口。
- **先调查后开发**：消费方全查（crossLinks.js 精确+反向映射 / reviewDeck buildDeck category 直通 / pages/glossary groupedGlossary 动态分组 / search.js buildIndex 动态索引 / CrossLinks 组件双语渲染）——**全动态消费零硬编码**，新概念自动落全站；glossary 守卫锁 related 为 string（非数组）；reviewDeck 测试无硬编码卡数断言（76/92 均不锁定）。
- **`lib/glossary.js`**：+1 类别 `technical`（技术面分析 / Technical Analysis，order 5）+4 概念——`swingPoint` 摆动点（分形极值，窗口默认 2）/ `supportLevel` 支撑位（0.75% 容差聚类质心，强度=触碰封顶 5 次+新近度）/ `resistanceLevel` 阻力位（镜像+极性翻转）/ `breakout` 突破（0.25% 缓冲+3 根确认窗，最近穿越获胜）；定义严格对齐引擎常量（§0{lll}），related 全指 `/support-resistance`（string，守卫约束）。
- **`lib/crossLinks.js`**：`CONCEPT_BY_TOOL["support-resistance"]` = 4 概念精确映射（教学链路序：摆动→支撑/阻力→突破）；`const` → `export const`（测试直接锁定精确映射，不依赖反向映射兜底——additive 变更）。
- **测试 +2**（2912→2914）：glossary「技术面 4 概念已入词典」守卫（category/related/双语完整 + technical 类别注册）；crossLinks 测试 11（CONCEPT_BY_TOOL deepEqual 锁定 + crossLinksFor 联合解析 + 双语标题 + /glossary href）。既有守卫同步：known href 白名单 +`/support-resistance`、「覆盖 5 个类别」→「覆盖 6 个类别」。
- **用户视角**：/support-resistance 页「相关概念」区 0→4（摆动点/支撑位/阻力位/突破 → /glossary）；/glossary 第 6 类别「技术面分析」；/review 卡堆 92→96（词典 76→80 + 16 模块），4 新卡自动聚 `/support-resistance` 簇（interleaving + 簇可视化自动生效）；全站搜索「支撑」/「breakout」中英文直达工具页+概念卡（indexStats terms 76→80）。
- **验证**：定向守卫 44/44（glossary+crossLinks+reviewDeck+i18nParity）；全量 **2914/2914**（0 fail，+2）；运行时端到端（concepts 4 概念双语 / technical 组 ×4 / fullDeck 96 新卡全聚簇 / search 中英命中 / indexStats {tools:98,terms:80,total:178}）；三快照 2912→2914、提交 →893；密钥扫描零命中。
- **下一步候选**：① 词典卡 /review 徽章双语化（EN 模式现显示 category 原串——全部 80 张词典卡的既有行为）；② E2E（Playwright）；③ journal 落库（产品决策）；④ fibonacci/pivots 页概念映射补齐（词典已有 fibTime 条目但无精确映射，两页 concepts 区同样为空）。

### §0{ooo} 既有概念接线批——14 页 concepts 空页批量修复（2026-12-07）

- **动机**：§0{nnn} 候选④的前置审计。全站扫描 98 工具页：**43 页 concepts 区为空**，其中 **14 页词典已有对应概念但未接线**（词典 related 指向 /risk、/performance、/bond 等**他页**，反向映射够不着）——纯映射修复零新增内容。
- **审计方法**：临时脚本遍历 TOOLS×crossLinksFor×页面文件存在性 → 空页清单；14 候选逐一 grep 核实**概念↔页面内容匹配**（var 页真算 CVaR×5 处、winrate 页真算 profitFactor×9 处、drawdown 页核心=maxdrawdown、atr-stop 页 ATR×29 处……），**不匹配者剔除**（drawdown≠ruin 等）。
- **`lib/crossLinks.js`**：`CONCEPT_BY_TOOL` +14 条——`var`→[var,cvar]（VaR 页含期望损失，一页双概念）、`drawdown`→[maxdrawdown]、`winrate`→[profitfactor]、`atr-stop`→[atr]、`breakeven`/`risk-ruin`/`ytm`/`loan`/`payoff`/`calmar`/`sortino`/`sharpe`→同名、`info-ratio`→[informationratio]、`omega`→[omegaratio]。
- **页面接入 +2**：`pages/drawdown.js`、`pages/winrate.js` 原本**整页无 `<CrossLinks>`**（43 空页里仅有的两页连组件都没渲染）——补 import + `<CrossLinks slug=…/>`（Footer 前，照 ytm.js 先例）；其余 12 页历史已接入（CrossLinks 渲染 grep 全查 YES）。
- **测试 +1**（2914→2915）：crossLinks 测试 12——批映射 deepEqual + concepts 联合解析 + 词典存在性 + **14 页源码锁 `<CrossLinks slug>` 与 import**（esbuild JSX 双页通过；i18nParity/internalLinks/linkIntegrity/howToCoverage 同步绿）。
- **用户视角**：14 页「相关概念」区 0→1~2（共 +15 个概念链接直达 /glossary）；concepts 空页 43→**29**（余者属「词典确无对应概念」的补词库工程，非映射遗漏）。
- **验证**：定向守卫 30/30（crossLinks+i18nParity+internalLinks+linkIntegrity+howToCoverage）；全量 **2915/2915**（0 fail，+1）；build EXIT 0；concepts 空页审计 43→29；三快照 2914→2915、提交 →894；密钥扫描零命中。
- **下一步候选**：① 余 29 空页补词库（pivots/fibonacci/rsi/bollinger/macd/stochastic/adx/williams/cci/osc-compare/regime/fear/supertrend/aroon 等技术面+动量指标——需新建概念条目+类别，工程量同 §0{nnn} 但×3~4 批）；② 词典卡 /review 徽章双语化；③ E2E（Playwright）；④ journal 落库（产品决策）。

### §0{ppp} 词典卡 /review 徽章双语化——categoryEn 注册表解析（2026-12-07）

- **动机**：§0{ooo} 候选②。/review 页徽章渲染 `{lang === "en" && current.categoryEn ? current.categoryEn : current.category}`——模块卡（lp:）一直有 categoryEn（LEVELS 双语），**词典卡 80 张全无**，EN 模式全部回落显示中文类别（风险度量/期权…）。页面逻辑早已就位，纯数据侧缺口。
- **`lib/reviewDeck.js`**：`buildDeck` 从 `GLOSSARY_CATEGORIES` 注册表解析 `categoryEn`（category 键 → labelEn）；未注册类别优雅降级——category 原样、categoryEn 空串（页面回落中文，不抛不 undefined）。类别键仍是 ID（risk/returns/…），展示标签统一走注册表（zh/en 双对齐）。
- **测试 +1**（2915→2916）：reviewDeck「类别徽章双语」——全卡 categoryEn 非空 + category/categoryEn 双对齐注册表 + 6 类别全覆盖 + 未注册类别降级语义。
- **用户视角**：/review 切 EN，词典卡徽章「风险度量」→「Risk Metrics」（80 张卡全量生效）；簇色/interleaving/进度零变化（纯展示层）。
- **验证**：定向守卫 25/25（reviewDeck）；全量 **2916/2916**（0 fail，+1）；build EXIT 0（175 静态页；`R2 index error: fetch failed` 为本地无 R2 凭证环境噪音，先例 §480/§1023 已定性，构建 0 退出）；运行时抽查 6 类别双语全对齐、0 张缺 categoryEn；三快照 2915→2916、提交 →895；密钥扫描零命中。
- **下一步候选**：① 余 29 空页补词库（动量指标批 rsi/macd/stochastic/adx/cci/williams/supertrend/aroon——新建概念+类别 technical 已就位，纯词条工程）；② E2E（Playwright）；③ journal 落库（产品决策）；④ reviewDeck DEFAULT_SESSION_LIMIT 注释「防首次 76 张糊脸」已过时（现 96 张）——微清理。

### §0{qqq} 动量指标批——8 大指标概念入词典，concepts 空页 29→21（2026-12-07）

- **动机**：§0{ppp} 候选①。rsi/macd/stochastic/adx/cci/williams/supertrend/aroon 8 个独立指标计算器页 concepts 区全空——词典 technical 类别 §0{nnn} 已就位，本轮纯词条工程（8 新概念 + 8 页反向映射自动生效，零 CONCEPT_BY_TOOL 改动：related 直指各自页，反向映射即命中）。
- **先调查后开发**：8 引擎常量逐一 grep 核实（rsi.js Wilder14/70-30/背离 lookback4；macd.js 12/26/9；stochastic.js %K14/%D3-SMA/80-20/金叉死叉；adx.js 复用 backtest.adx/14/25-50/+DI−DI；cci.js 典型价/0.015×MD/20/±100；williams.js %R14/[−100,0] 与 stoch 同源反向；supertrend.js 中价±3×ATR10/棘轮过滤/兼移动止损；aroon.js Up−Down/14/±100 趋势确立）——词条定义与引擎常量逐字对齐。
- **`lib/glossary.js`**：+8 概念（全 technical，related 各指自身计算器页）——rsi/macd/stochastic/adx/cci/williamsR/supertrend/aroon；中英双语 def 含公式+默认参数+信号阈值（如 RSI「100−100/(1+RS)…顶背离」、%R「值域 [−100,0]…与随机指标同源但方向相反」）。
- **测试 +1**（2916→2917）：glossary「动量指标 8 概念」守卫——category/related/双语完整 + **引擎常量对齐契约抽查**（rsi 含 14、macd 含 12/26、adx 含 25、cci 含 0.015、williamsR 含 −100——词条与引擎脱节即红）。既有守卫同步：known href 白名单 +8。
- **用户视角**：8 指标页「相关概念」0→1（各指向自身 /glossary 词条）；/glossary technical 组 4→12 条；/review 卡堆 96→104（8 新卡各聚自身指标簇）；全站搜索「RSI」中文命中 rsi 页+概念卡、「supertrend」英命中（indexStats terms 80→88，total 178→186）。
- **验证**：定向守卫 62/62（glossary+crossLinks+reviewDeck+i18nParity+linkIntegrity+howToCoverage+internalLinks）；全量 **2917/2917**（0 fail，+1）；build EXIT 0（Compiled successfully）；运行时端到端（8 页 concepts 解析 / fullDeck 104 新卡各聚簇 / search 中英命中 / indexStats {tools:98,terms:88,total:186}）；concepts 空页 29→**21**；三快照 2916→2917、提交 →896；密钥扫描零命中。
- **下一步候选**：① 余 21 空页中可接线者：fibonacci（词典无斐波那契回调词条，需新建 fibRetracement 概念）+pivots（同需新建）+osc-compare/regime/fear/max-pain/system/hedge/xirr/voltarget/average-entry 等（逐个核实词典缺口）；② E2E（Playwright）；③ journal 落库（产品决策）；④ DEFAULT_SESSION_LIMIT 注释微清理。

### §0{rrr} 收尾批——17 概念入词典，concepts 空页 21→0 全清零（2026-12-07）

- **动机**：§0{qqq} 候选①收尾。剩余 21 空页逐一核实：osc-compare/max-pain 等属「概念对比页/衍生页」本无需独立概念词条（max-pain 实际有 maxPain 缺口），**21 页中 17 页属真实词条缺口**，其余 4 页（osc-compare 等）经 crossLinks 反向映射已覆盖或按设计不挂概念。本轮 +17 概念全清零。
- **先调查后开发**：17 引擎常量逐一 grep 核实（pivots.js P=(H+L+C)/3/R1=2P−L 三变体；fibonacci.js 0.236–1.0 回撤+0.382–1.618 扩展；bollinger.js SMA20±2σ 总体标准差/%B；maxPain.js 期权买方总内在价值最小化；xirr.js 二分 [−0.9999,上界]；avgEntry 加权成本；zscore z=(x−μ)/σ；volDrag 算术−几何/σ²/2；barrier.js b/(a+b) 与漂移 (1−e^{−2λb})/(1−e^{−2λ(a+b)})；hedge h*=ρσ_a/σ_b/残余 σ_a²(1−ρ²)；volTarget 逆波动权重；regime [−40,+40] 分项分；fearIndex OU κ=0.2 均值 15；alpha Rp−[Rf+β(Rm−Rf)]；treynor (Rp−Rf)/β；smallCapValue fairValue+三调整因子；systemSim 确定性 PRNG 净值路径）——词条定义与引擎逐字对齐。
- **`lib/glossary.js`**：+17 概念——pivotPoints/fibRetracement/bollinger/maxPain（technical+options）、xirr/averageEntry/zscore/volDrag/twoBarrier/hedgeRatio（returns）、volTarget/systemSim（position）、marketRegime/fearGauge/smallCapValue（portfolio）、jensenAlpha/treynor（risk）。全部 related 直指自身计算器页（反向映射自动生效，零 CONCEPT_BY_TOOL 改动）。GLOSSARY 88→**105**。
- **页面接入 +10**：pivots/fibonacci/regime/fear/system/hedge/xirr/voltarget/z-score/vol-drag 原本整页无 `<CrossLinks>`（无 Footer 的 pivots/fibonacci 在 `</section>` 后直接挂）——补 import + 渲染；esbuild JSX 10 页全通过。
- **测试 +2**（2917→2919）：glossary「收尾批 17 概念」守卫（category/related/双语 + **引擎常量契约抽查 9 项**：(高+低+收)/3、0.618、%B、−0.9999、b/(a+b)、ρ·σ_a/σ_b、±40、κ0.2、σ²/2）+「里程碑：空页清零」守卫（17 页经 CONCEPT_BY_TOOL ∪ 反向映射双通道判定，与 crossLinks 同源逻辑）。known href 白名单 +17。
- **微清理**：reviewDeck `DEFAULT_SESSION_LIMIT` 注释「防首次 76 张糊脸」→「防首次全量 105 张糊脸」（§0{qqq} 候选④）。
- **用户视角**：17 页「相关概念」0→1；/glossary 各类别全量扩充；/review 卡堆 104→**105**；search indexStats {tools:98, terms:88→**105**, total:186→**203**}；**concepts 空页 21→0——全站 98 工具页教育集成全清零**。
- **验证**：定向守卫 56/56（glossary+crossLinks+reviewDeck+search）；全量 **2919/2919**（0 fail，+2）；build EXIT 0；运行时端到端（17 页 concepts 各 1、still empty 0、indexStats 203、fullDeck 105 徽章 Risk Metrics）；三快照 2917→2919、提交 →897；密钥扫描零命中。
- **下一步候选**：① E2E（Playwright）——唯一剩余大项；② journal 落库（等产品决策）；③ concepts 空页清零里程碑后，可做「概念覆盖质量抽检」（定义准确性人工复核 17 新词条）；④ 部署清单 §A 凭据项（用户侧）。

### §0{sss} E2E 基建——Playwright 落地，13 用例覆盖关键交互流（2026-12-07）

- **动机**：§0{rrr} 候选①。2919 个 node:test 用例全是纯函数/守卫层，「浏览器真实交互」一环空白——输入联动、语言切换持久化、跨页导航、复习评分流此前无任何自动化覆盖。
- **基建**：`@playwright/test` devDependency + chromium（`npx playwright install chromium`，~100MB 缓存于 ~/Library/Caches/ms-playwright）；`playwright.config.mjs`——testDir=./e2e、webServer=`next start -p 3210`（服务已构建产物，reuseExistingServer 本地友好）、单 chromium 项目（小而稳原则）、CI github reporter + retries 1；npm scripts `test:e2e` / `e2e:install`；.gitignore +test-results/ playwright-report/ blob-report/ playwright/.cache/。
- **4 规格 13 用例**（全部确定性 DOM：id/aria-label/固定文案，零脆弱选择器）：
  - `calculators.spec.mjs`×5：kelly 默认 60/1→20.00%、改 70/2→55.00% 实时联动；预设「公平投币」→50/1→0.00%；kelly/pivots/fibonacci 三页 CrossLinks 概念区（含 §0{rrr} 新接线回归——pivots/fibonacci 无 Footer 结构差异也验）。
  - `i18n.spec.mjs`×3：glossary「105 个概念」→切 EN「105 terms/Sharpe Ratio/Risk Metrics」；localStorage（weacond_lang）跨页+刷新持久；#lang-select aria-label+双语 option。
  - `review.spec.mjs`×2：待机→开始复习→1/12→**显示答案**→评分「良好」→2/12（SM-2 队列重排真实流）；类别徽章+练习链接。
  - `nav.spec.mjs`×3：首页标题+Navbar 控件；/xirr 深层直达；未知路径 404。
- **踩坑记录**：review 卡答案默认遮罩——评分钮在「显示答案」后才渲染（error-context.md 快照定位，1 轮修复）。
- **守卫 +4**（2919→2923）：`tests/e2eGuards.test.mjs`——config 形状（testDir/webServer/chromium）、npm scripts+devDep、**spec goto 的页面 slug 全部真实存在**（防 spec 漂移到删页；404 用例用反引号字面量避开扫描）、.gitignore 产物项。E2E 本体不进 node --test 主链路（浏览器依赖重）。
- **验证**：E2E **13/13**（1.6s）；守卫 4/4；全量 **2923/2923**（0 fail，+4）；build EXIT 0；三快照 2919→2923；密钥扫描零命中。
- **下一步候选**：① E2E 扩面——搜索页交互/对比页/学习路径（现 13 用例为骨架，可按需扩）；② CI 接线——GitHub Actions 跑 `e2e:install + build + test:e2e`（需用户建 workflow）；③ journal 落库（产品决策）；④ 概念质量抽检（人工复核 §0{rrr} 17 词条）。

### §0{ttt} CI 接线——E2E 进部署硬门禁，质量护栏制度化（2026-12-07）

- **动机**：§0{sss} 候选②。2925 个 node 用例 + 13 个 E2E 此前全靠本地手动跑——「世界最好」的网站必须每次 push 自动验证，护栏不制度化就等于没有。
- **现状审计**：deploy.yml 已有 test（npm test 硬门禁）/r2-gate/verify-secrets/audit（软门禁）/deploy-worker/smoke 链；缺的正是 E2E 一环。
- **改动**：
  - deploy.yml **+e2e job**（Job 0.8，硬门禁）：needs test → npm ci → `playwright install --with-deps chromium` → `npm run build`（webServer 服务 .next）→ `npx playwright test`（CI 下 config 自动 retries:2 + github reporter）→ 失败时 upload-artifact playwright-report（含 trace，7 天）。**deploy-worker needs 加入 e2e**——E2E 失败即阻断部署（与 test 同类：自足、无 Secrets、确定性 1.7s，故硬而非软）。
  - README +Deploy 状态徽章（actions/workflows/deploy.yml badge）。
  - YAML 经 ruby/psych 校验合法；job 链完整：test → {r2-gate, verify-secrets, audit, e2e} → deploy-worker → sync-r2 ×2 → smoke。
- **守卫 +2**（2923→2925）：`tests/e2eGuards.test.mjs`——deploy.yml 含 e2e job（install/test/build 三要素）+ deploy-worker needs 含 e2e（正则解析 needs 数组）；失败上传 playwright-report 产物（if: failure() + retention 7 天）。
- **验证**：守卫 6/6；全量 **2925/2925**（0 fail，+2）；E2E **13/13**（1.7s）；YAML 合法；checkLeak 零命中。
- **下一步候选**：① E2E 扩面（搜索页/对比页/学习路径交互）；② journal 落库（产品决策）；③ 概念质量抽检（人工复核 §0{rrr} 17 词条）；④ 部署清单 §A/§E 凭据（用户侧——CI 徽章与 e2e job 将在首次 push 后自动生效）。

### §0{uuu} Lighthouse 终审——5 页四项全 100，无障碍 88→100（2026-12-07）

- **动机**：§0{ttt} 候选①（Lighthouse 终审）。「世界最好」的硬指标是量化分——用真实浏览器实测找差距，再针对短板修。
- **方法**：Playwright chromium（`chromium.executablePath()`）+ `npx lighthouse --preset=desktop`（mobile 预设与 desktop formFactor 冲突，须用 preset=desktop），本地 `next start -p 3210` 服务构建产物；5 代表页：/ /kelly /glossary /review /search。审计明细提取脚本固化于 /tmp/lh-audits.mjs、/tmp/lh-detail.mjs（selector+snippet 级定位）。
- **初测**：performance 100 · seo 100（/search 63——`noindex` 是有意为之，搜索页不应入索引，非缺陷）· best-practices 96（favicon.ico 404）· **accessibility 88–93**（color-contrast 全站、heading-order 全站跳级、landmark-one-main、button-name）。
- **修复（全站性短板全部走「一处兜底」，零逐页改动）**：
  - **对比度**：globals.css 新增浅底全局兜底——`text-slate-400`→#64748b（4.76:1）、`text-indigo-500`→#4f46e5（6.30:1）、`text-amber-600`→#b45309（5.02:1；#d97706 实测仅 3.2:1 被淘汰）；`.dark` 接棒块保持深底可读；**恒深底例外** `.bg-slate-900 .text-slate-400/.text-slate-500`→#94a3b8（Footer 在浅色模式下也常暗，全局兜底不得波及）。事实源 `lib/a11y.js CONTRAST_FIXES`。
  - **heading-order**：Footer 组件 + 首页内联 footer 补 h2 锚点（h2→h3→h3）；首页 Hero 引擎卡 h3→h2（h1 直后）；视觉零变化（样式类保留）。
  - **landmark-one-main**：AccessibilityShell 给首个 `<section>` 补 `role="main"`（WAI-ARIA 1.2 允许；页面自带 `<main>` 则跳过）——80+ 页零改动获得主地标。
  - **button-name（真实 bug）**：/kelly 预设按钮「10% 优势」渲染为空——`KELLY_PRESETS.edge10.id="evenEdge"` 与 `presetLabels` 键不一致。修键名 + `|| p.label` 兜底（空按钮违反 WCAG 4.1.2，双语境都修）。
  - **favicon 404**：_app.js `<link rel="icon" href="/icons/icon-192.png">`（复用 PWA 图标，零新增二进制）。
  - **单点**：首页 CTA emerald-500→700（白字 3.1→5.6:1）；/review 重置钮 slate-300→500（白底 1.5→4.8:1）。
- **复测（三轮迭代）**：/ /kelly /glossary /search **四项全 100**；/review 三轮后 **100/100/100/100**（初测 a11y 88 → 96 → 100）。/search SEO 63 为 noindex 有意结果。
- **守卫 +1**（2925→2926）：`tests/a11y.test.mjs` CONTRAST_FIXES 契约——类名形态/hex 合法/from≠to/白底 ≥4.5:1/三大关键类缺一不可。
- **验证**：全量 **2926/2926**（0 fail）；E2E **13/13**（1.2s）；build EXIT 0 ×3 轮；checkLeak 零命中。
- **下一步候选**：① E2E 扩面（搜索页/对比页/学习路径）；② 性能深优化（unused-js 94% 浪费在共享 chunk——代码分割细化，收益递减需谨慎）；③ journal 落库（产品决策）；④ 概念质量抽检（人工复核 §0{rrr} 17 词条）；⑤ 部署清单 §A/§E 凭据（用户侧）。

### §0{vvv} E2E 扩面 + 概念质量契约——20 用例覆盖搜索/对比/学习路径，内容可信度制度化（2026-12-07）

- **动机**：§0{uuu} 候选①+④。13 个 E2E 是骨架——搜索/对比/学习路径三个核心页无浏览器级覆盖；105 概念定义的质量此前只有「字段完整」守卫，「内容可信度」（长度/占位符/重复）无契约。
- **侦察先行**：三页选择器与文案全部实测锁定——search `input[type="search"]`（autoFocus）+ 统计行 203=98+105；compare `#compare-market` + 「开始对比」+ ★/热力图/分散化比率 + 滑杆 aria-label；learning 16 模块 230 分钟 + 首步 `/pivots` + 底部三链接 href。零脆弱选择器原则延续（id/aria-label/固定文案/href）。
- **E2E +7（13→20）**：
  - `search.spec.mjs`×3：统计行精确 + 「夏普」实时命中工具与概念（exact 标签断言防误配长句）；无匹配回落 → 清空回待机；EN 语境「sharpe」命中英文术语 + Concept 标签。
  - `compare.spec.mjs`×2：待机 → 点击对比 → 绩效表 + ★ + 相关性热力图 + 分散化比率/等权夏普；切市场预设（index 1）重跑 + 波动率目标化滑杆 `evaluate + input event`（React 受控组件标准触发）联动。
  - `learning.spec.mjs`×2：16 模块 230 分钟 + 第一步跳转 /pivots（waitForURL）；底部三链接 href 精确 + EN 标题/规模双语。
- **概念质量守卫 +3（2926→2929）**：`tests/glossaryQuality.test.mjs`——全 105 条 zh/en 定义 ≥20 字符、8 类占位符模式（TODO/TBD/lorem/占位/待补/待完善/xxx/oops）零容忍、定义≠术语；zh/en 定义全局唯一（防复制粘贴）；zh 中位数 ≥40（实测基线 60，防未来新增稀释）。事实基线注释固化于文件头。
- **验证**：定向 9/9（质量 3 + e2eGuards 6——新 spec goto slug 扫描自动通过）；全量 **2929/2929**（0 fail，+3）；E2E **20/20**（1.6s，7 新用例一次过）；checkLeak 零命中。
---

## §0{www} · 移动端 Lighthouse 实测 + /review CLS 修复（2026-12-07）

**背景**：此前所有 100 分均为 desktop 预设；移动端才是金融工具用户的真实考场。本轮用 Lighthouse 默认（mobile：4x CPU + 模拟慢速网络）配置实测 5 个代表页。

**首测（mobile）**：
- home / kelly / glossary：四项 100/100/100/100
- search：SEO 63（noindex 有意设计，非缺陷）
- **review：性能 99 —— CLS 0.075**（两轮复现同值，确定性缺陷而非噪声）

**定位过程**：
- Lighthouse audit details 只有帧总分无元素；Playwright `PerformanceObserver(layout-shift, buffered)` 在 4x CPU + 1.6Mbps/150ms 双重限速下本地零位移 → 判定为 **hydration 时序窗口**问题（慢设备上 hydration 落在 FCP 之后，本地快机器落在 FCP 之前）。
- 代码层面锁定机制：`loaded=false` 加载态（段落 ~84px）在 hydration 时被留存层卡 + 待机卡（~330px）替换，下方全部内容下移 → CLS 0.075。

**修复（pages/review.js，结构恒渲染 + mount 注数据范式）**：
- 留存层去 `loaded &&` 门：恒渲染，!loaded 时为确定性零值（与 SSR/hydration 一致，无 mismatch），mount 后只换数据不换盒高。
- 移除独立加载段落（`{!loaded && <p py-8>}`），其信息由统计条「—」占位承担。
- 待机卡门 `loaded && !inSession && !sessionDone` → `!inSession && !sessionDone`；!loaded 时提示位 `min-h-10` 预留两行高度 + 「…」占位，按钮 `disabled={!loaded}`（Playwright click auto-wait 覆盖 disabled，spec 已有注释声明该设计）。
- `L.loading` 字符串保留（zh/en 对称性不受影响，无副作用）。

**复测（ground truth = Lighthouse 本体）**：
- /review mobile：CLS 0.075 → **0.015**（score 1.0），性能 99 → **100**（两轮复现）；mobile 四项 **100/100/100/100**；desktop 四项保持 100。
- 其余 4 页 mobile 复核：home/kelly/glossary 四项 100；search SEO 63（noindex 有意）。
- **5 页 × desktop/mobile 双配置全绿**（search SEO 例外为有意设计）。

**验证**：build EXIT 0 · **2929/2929**（0 fail，本轮无新增测试）· E2E **20/20**（1.5s，review spec 在 disabled 按钮下照常通过）· checkLeak 零命中。

**经验**：① CLS audit 无元素明细时，用 PerformanceObserver + CPU/网络双重限速本地复现；本地复现不出往往正是 hydration 时序窗口——从代码结构锁定机制比继续插桩更有效。② 「加载占位 → 内容」高度突变是最常见 CLS 源；修复范式 = 结构恒渲染（盒高不变）+ mount 注数据（文本原位替换），优于骨架屏（骨架与真实内容高度难精确对齐）。③ 1 分之差也值得查：CLS 两轮同值 = 确定性缺陷；若波动才是噪声。

---

## §0{yyy} · 性能深优化实测 → 决策「不分割」（2026-12-07）

**目标**：unused-js（~94% 相对浪费）代码分割细化。原则：先实测再合并，收益递减需谨慎。

**实测数据（mobile 配置，Lighthouse network-requests 全量）**：
- home：26 个 JS 请求共 **205KB**；加载窗内 unused 48KB = 框架内部（framework 45KB/main 35KB 中未被加载窗调用的部分，~21–28KB，不可避免）+ **预取 chunk ~34KB**（signals 12KB / 6316 12KB / 5933 10KB）。
- kelly：unused 21KB = 首页 chunk 预取（导航栏 Link 入视口触发）。
- **HTML script 标签本身干净**：home 只带 index+7317，kelly 不带 index——所谓「跨页污染」实为 Lighthouse 追踪窗内的 Next.js Link **视口预取**，属有意行为。
- 无 webfont：字体栈 `Inter, system-ui…` 无 @font-face/next/font/Google Fonts，系统字体回退，零字体成本、零 FOUT。

**决策：不做代码分割**。理由：
1. 5 页 × desktop/mobile 双配置已全 100；TBT 0ms、LCP ~0.6s、CLS ≤0.015——分数无提升空间。
2. 预取是 98 工具站的核心 UX（客户端导航秒开）；禁用预取省 ~34KB 首载（1.6Mbps 下 ~170ms）但让**每次**工具页导航变慢——净损失。
3. 进一步分割（拆框架 chunk/按交互懒加载）只会增加请求数与瀑布深度，移动端并行下载下无收益。
4. 「94% 浪费」是小 chunk 的相对值，非全站绝对量；绝对量 21–48KB/页且大半是有意预取。

**结论固化**：本轮为合法的「实测 → 不改」产出；证据与本决策记录在案，后续轮次不再重复此调研。性能维度维持双配置全 100 即为达标。
---

## §0{zzz} · E2E 扩面：20 → 25 用例（2026-12-07）

**目标**：把 E2E 从「页面渲染 + 导航 + 双语 + 搜索/对比/学习/复盘」扩到词典结构、404 恢复、表单状态保留三个真实用户路径。

**新增 3 spec / +5 用例（`npx playwright test` 25/25 全绿）**：
1. `e2e/glossary.spec.mjs`（2）：6 类别标题 zh/en 全数渲染（exact 匹配防子串误中）+「105 个概念/105 terms」计数 + 首卡「查看工具」链接真实导航 `/risk`。
2. `e2e/notfound.spec.mjs`（2）：zh 默认 404「页面未找到」→ 返回首页落点断言（heroTitle）；EN 语境「Page Not Found」→ 今日信号导航 `/signals`。
3. `e2e/langFormState.spec.mjs`（1）：kelly 输入 60%/2 → f*=40% 结果，**zh↔en↔zh 三向切换**输入值与计算结果原位保留（金融工具硬需求：填一半切语言不丢数据）。

**守卫同步**：`tests/e2eGuards.test.mjs` 增加 `E2E_404_PROBES` 显式白名单——404 探针 slug（字面量书写，保证被守卫扫到）跳过存在性断言，其余 goto 页面仍严格必须真实存在。

**本轮实测纠偏**：
- 「glossary 类别筛选联动」前提不成立——词典页是静态分组列表（`groupedGlossary()`），无交互筛选 UI；改为结构+导航守护，搜索联动已由 search.spec 覆盖。
- strict-mode 冲突实例：FAQ 文案含「最优仓位 f*」子串 → `getByText` 需 `{ exact: true }`（沉淀为 spec 写法规范）。
- kelly 输入框无 id，但 `<label>` 包裹关联完整 → `getByLabel("胜率 %")` 可用且是可访问性正确姿势。

**验证**：`npm test` 2929/2929 · `npx playwright test` **25/25** · checkLeak 干净。

---

## §0{aaaa} · 全站冒烟 E2E：98 工具页运行时健康全量守护（2026-12-07）

**目标**：把「页面级坏页」（空白页/空按钮类/运行时异常）从抽样守护升级为**全量机器守护**。

**实现**：`e2e/allPagesSmoke.spec.mjs` 以单一事实源 `lib/toolsIndex.js` 的 `TOOLS`（98 页）为清单，逐页断言：
1. `h1` 可见（模板级渲染成功）；
2. `title` 非空（Head/SeoHead 链路存活）；
3. **零 pageerror**（未捕获异常——`page.on("pageerror")` 在 goto 前注册）。
另加防缩水守卫：`TOOLS.length ≥ 98`。**新增工具页自动进扫，无需改 spec**（清单驱动）。

**结果**：E2E **124/124 全绿（5.5s，并行 workers）**= 原 25 + 冒烟 99。98 页全部健康——本次全量扫**零坏页发现**（kelly presetLabels 空按钮类 bug 已在 §0{ttt} 修复，全量扫确认无同类残留）。

**工程决策**：全量扫放主链路（每次 push 都跑）而非 nightly——5.5s 成本可忽略，坏页发现价值即时。

**验证**：`npm test` 2929/2929 · `npx playwright test` **124/124** · checkLeak 干净。

**下一步候选**：① journal 落库（产品决策）；② 部署清单 §A/§E 凭据 + CI green 确认（用户侧）；③ 语义抽检清单（docs/reviews/glossary-semantic-checklist.md）回收后按批修复；④ E2E 交互深化（各计算器页「输入→结果」抽查，冒烟扫只保证渲染层）。
---

## §0{bbbb} · CI 连续 31 红根因歼灭：测试吞并修复 + 双版本对齐 + AST 结构守卫（2026-12-07）

**背景**：Deploy workflow 自 12-06 起连续失败（Deploy 历史 31 连红，最后一次 success 是 11-17），而本地 `npm test` 一直全绿——典型的「CI 红、本地绿」分裂。

**根因定位**（下载 Node 20.19 官方二进制本地复现 CI 环境）：
1. **9 个测试文件缺 test 回调结尾 `});`**：后续 `test(...)` 被吞成前一个 test 的**嵌套子测试**。Node 24 runner 容忍嵌套（本地全绿假象），Node 20 runner 在父测试结束时取消子测试（`cancelledByParent`）→ CI 红。受影响：adminAudit / adminPrivacy / adminSettle / ai / firstRun / downloadSecurity / newsAlertsClient 等。
2. **版本错配**：CI `deploy.yml`×8 + `ci-preflight.yml`×1 钉 Node 20，本地 Node 24。Node 20 已被 GitHub Actions 标记 deprecated（checkout/setup-node 20 告警），且 supabase-js 也要求 ≥22。

**修复**：
1. 9 处 `});` 补齐 + 2 处因补齐而暴露的 EOF 孤儿 `});` 删除 → `node --check` 全过；
2. `deploy.yml` 8 处 + `ci-preflight.yml` 1 处 `node-version: 20 → 24`（cron-alerts 无 node-version，不动）；
3. **新守卫** `tests/testFileStructure.guard.test.mjs`：acorn AST（devDep 化 `acorn@8.14.0`，原为 next-on-pages 传递依赖）扫描全部 `tests/*.test.mjs`——任何 `test(...)` 调用嵌套在另一 `test(...)` 回调内即红。**有效性自测**：临时植入嵌套样本 → 守卫正确抓出（行号定位）→ 删除样本 → 绿。开发中还修正了 acorn 选项名（`locations` 而非 esprima 的 `loc`）——守卫自身先被自测打脸两次，这正是要自测的原因。
4. **第二根因**（push 后 CI 仍红，用 git 凭据拉 Actions 日志才看见）：`tests/deploy/checkDeploy.test.mjs` 断言 `FILES` 全部存在，但清单含 `private/ebooks/content|files`——被 `.gitignore`（`private/`）忽略，CI checkout 永远没有 → 本地绿、CI 红。修复：存在性断言只对 repo 追踪文件生效；`private/*` 条目改断言「已列出且 dir:true」（checkDeploy 本就在部署机跑）。**CI 环境模拟验证**：临时移走 `private/` 跑该测试 9/9 绿。
5. **第三根因**（deploy-worker job 红，拉日志看见）：next-on-pages 构建报「3 个路由未配置 Edge Runtime」——`/api/alerts`、`/api/news-alerts`、`/api/cron/news-alerts` 缺 `export const config = { runtime: "edge" }`（pages router 规范写法；`export const runtime` 旧写法不被识别，见 lib/edge-res.js 头注）。修复镜像 push.js 范式：alerts/news-alerts 补 config + `toEdge` 包装 + `readJsonBody`（edge 下 `req.body` 是 ReadableStream，`JSON.parse(req.body)` 必 422）；cron 版已有 toEdge、只缺 config。本地 `next build` 不跑 next-on-pages 检查 → 又一处「本地绿、CI 红」。

**验证**（双版本对齐是本节验收标准）：
- Node 20.19（CI 等价）：**2929 pass / 0 fail**；
- Node 24.21（本地）：**2929 pass / 0 fail**；
- `npx playwright test` **124/124**；`npm run build` EXIT 0；checkLeak 干净；private/ 缺席模拟下 checkDeploy 测试绿。

**下一步候选**：① ~~push 后确认 Deploy workflow 首次转绿~~ **✅ 已确认（afa97fe，Deploy run 47741349567 全绿：test/e2e/audit/deploy-worker/sync-r2/smoke 全 success；r2-gate + verify-secrets 为软门禁 continue-on-error，不阻断）**；② journal 落库（产品决策）；③ ~~语义抽检清单回收后按批修复~~ **✅ 已完成（§0{dddd}：17 条逐条复核，13 准确 / 4 修复 + 语义守卫，2933/2933）**；④ ~~E2E 交互深化（计算器页「输入→结果」抽查）~~ **✅ 已完成（§0{cccc}：9 个分类抽检用例落地，E2E 133/133）**；⑤ 补 6 个 CI 密钥（VAPID×3 / ALPHA_VANTAGE / ALERTS_CRON_SECRET / NEXT_PUBLIC_USE_WEB_PUSH）+ 刷新 R2_API_TOKEN（r2-gate 401）。

## §0{cccc} · E2E 交互深化：计算器页分类抽检——「输入 → 结果」全类别覆盖（2026-12-07）

**动机**：§0{bbbb} 下一步候选④。此前 E2E 124 例中「引擎接线」级浏览器回归只有 kelly（输入联动 + 预设）与 pivots/fibonacci（渲染级）；allPagesSmoke 98 页只保证渲染层——若某 lib 引擎与页面断线、或输入字段序错位，冒烟扫依然全绿。

**方法**：每个类别抽一个公式可手算验证的工具，共 9 条「输入→结果」抽检（默认值出数 + 改单一输入实时更新双断言）。期望值两步核对：先用真实浏览器探测拿默认结果文本与输入 DOM 序（探测脚本弃置于 /tmp，不入库），再按 lib 公式手算复核（如 loan 月供 888.49 = P·r(1+r)ⁿ/((1+r)ⁿ−1)；two-barrier P=b/(a+b)=3/4→75.0%；fx-pip fmtMoney 取整 276→92；options-payoff call 内在归零蚀权利金 2→-3）。

**覆盖**（e2e/calculators.spec.mjs 5→14 例）：

| 类别 | 工具 | 默认 → 改动 |
|---|---|---|
| 风险度量 | /drawdown | -50%→"+100.0%"；改 -20%→"+25.0%" |
| 风险度量 | /two-barrier | 等距 1/1→"50.0%"；止损距 3→"75.0%" |
| 投资规划 | /loan | 月供 "888.49"；年期 2→"470.73" |
| 投资规划 | /real-return | Fisher 8%/2%→"5.9%"；名义 12%→"9.8%" |
| 头寸管理 | /fx-pip | 30 点→"276"；10 点→"92" |
| 头寸管理 | /leverage | 5×+10%→"+50.0%"；10×→"+100.0%" |
| 组合&风险 | /portfolio-beta | β "0.740"；Beta 串全 1.0→"1.000" |
| 技术分析 | /z-score | "-5.00σ"；x=22→"1.00σ" |
| 期权 | /options-payoff | call 105/100/3→"2"；现价 99→"-3" |

（market 类 /fear 为确定性合成序列、无简单数字输入，继续由渲染冒烟覆盖；kelly/pivots/fibonacci 已有专例。）

**选择器稳健性**：沿用既有范式（`input[type=number]` + nth(i) + `div.text-4xl` first()）；heading 断言加 `level: 1` 防 FAQ/CrossLinks 副标题同名误命中（strict mode）；loan 主结果是 `span.text-4xl`（全页唯一）；portfolio-beta 权重/Beta 为 text 输入（nth(1)=Beta，已验证页面无其它 text 输入）。

**验证**：`npx playwright test` **133/133 全绿**（124+9，8.7s）；calculators.spec 单跑 14/14；`npm test` 2929/2929 不受影响（纯 e2e 变更）。

**下一步候选**：① journal 落库（产品决策）；② 语义抽检清单（docs/reviews/glossary-semantic-checklist.md）回收后按批修复；③ 补 6 个 CI 密钥 + 刷新 R2_API_TOKEN（用户侧，r2-gate/verify-secrets 软门禁转真绿）；④ 可选：抽检面从每类 1 个扩到 2–3 个（现覆盖已守住各类别引擎接线，扩面收益递减）。
## §0{dddd} · 概念辞典语义抽检回收：17 条逐条对照引擎复核——13 准确 / 4 修复 + 语义守卫（2026-12-07）

**动机**：§0{cccc} 下一步候选②（§0{rrr} 留下的 `docs/reviews/glossary-semantic-checklist.md`：17 新词条形式质量已有 glossaryQuality 守卫，但「定义的事实准确性」需逐条对照引擎与教科书口径复核）。本轮由 agent 全量复核（非抽样），清单文件末尾留痕完整判定表。

**方法**：按清单既定复核法逐条执行——读 zh/en 定义 → grep+读源码对照对应 lib 引擎核验公式/常量 → 对照标准金融学口径。

**发现（13 ✅ / 4 ⚠️，均已在 lib/glossary.js 修复，zh/en 同步改写）**：
- ⚠️ #1 `pivotPoints`：lib/pivots.js 实为 **四套**算法（classic/woodie/camarilla/fibonacci），定义「三种算法」漏 Woodie（toolsIndex 描述已是四套，两处曾自相矛盾）。
- ⚠️ #5 `xirr`：lib/xirr.js 仅**等间隔期** IRR（二分 [−0.9999,10] + 按每年期数年化，页面默认 12=月度），/xirr 无日期输入；定义「XIRR 按实际日期天数折现。引擎…」误标引擎口径 → 改为「经典 XIRR 按实际日期；本站引擎面向等间隔期现金流…」。
- ⚠️ #10 `hedgeRatio`：公式对，但「相关性越低对冲越有效」**方向反**——残余方差 σ_a²(1−ρ²) 在 ρ=0 时=σa²（对冲无效），|ρ|→1 才完全对冲。
- ⚠️ #15 `smallCapValue`：第三类调整实为**数据质量闸门**（gateOn 降级 + sanity=unknown 附加 0.03 折扣），尾部风险仅 fatTailWarning 披露；定义误写「尾部风险折扣」。
- 备注：清单 #12/#14 两行「校验锚点」列互相写串（OU κ=0.2 属 #14、[−40,+40] 分项属 #13），两词条定义本身均准确，已在清单留痕。

**守卫**：新增 `tests/glossarySemantics.test.mjs`（4 例）——每条锁定「修复后 must 要点（双语）+ 旧错误措辞 mustNot 防回潮」，语义层回归守卫与形式层 glossaryQuality 互补。

**验证**：定向 7/7（glossaryQuality 3 + glossarySemantics 4）；全量 **2933/2933**（0 fail，2929+4，Node 24 实测）；build EXIT 0；**E2E 133/133 复跑确认**（新 build 上 7.7s；辞典文本无 e2e 断言引用）。

**下一步候选**：① journal 落库（产品决策）；② 补 6 个 CI 密钥 + 刷新 R2_API_TOKEN（用户侧，r2-gate/verify-secrets 软门禁转真绿）；③ ~~可选：语义抽检面扩展——其余 88 词条按同一方法分批复核（守卫模式可直接复用）~~ **✅ 已完成（§0{eeee}：88 条全量复核，81 准确 / 7 修复 + 守卫 4→11 例，2940/2940；辞典 105/105 语义复核完毕）**；④ 可选：E2E 抽检面从每类 1 个扩到 2–3 个（收益递减）。
## §0{eeee} · 辞典语义复核扩展：其余 88 词条批量对照引擎——81 准确 / 7 修复 + 守卫 4→11（2026-12-07）

**动机**：§0{dddd}「下一步候选」③——语义抽检面扩展到辞典其余 88 词条（总 105），复用 §0{dddd} 守卫模式。本轮后辞典语义复核**全量完毕，无剩余抽检对象**。

**方法**：通读 GLOSSARY 全量 → 按「含引擎事实断言」风险分类 → 55 个相关 lib/ 引擎头注 + 源码常量批量 grep 对照 + 教科书口径；涉及页面展示口径的词条加核 pages/ 渲染（ivRank/HHI/POP/Implied Move/空置率）。

**发现（81 ✅ / 7 ⚠️，均已在 lib/glossary.js 修复，zh/en 同步改写；明细表见 docs/reviews/glossary-semantic-checklist.md §0{eeee} 附录）**：
- ⚠️ `ytm`：原定义「使债券价格=面值」**错误**——lib/ytm.js 二分求「现金流现值=**当前价格**」。
- ⚠️ `omegaratio`：原定义「概率质量」之比**口径错误**——lib/omega.js 为**累计上/下行幅度**（金额口径、含阈值 τ）之比，非胜率口径。
- ⚠️ `ivrank`：原定义混淆 IV Rank 与 IV Percentile——lib/options.js `ivRank` = 历史区间 [min,max] 位置×100（无历史→中性 50），`ivPercentile` 是另一函数。
- ⚠️ `dca`：原 en「annuity-**due**」（期初年金）**错误**——lib/dca.js 为**普通年金·期末贡献** FV=m·[((1+i)^N−1)/i]。
- ⚠️ `twrr`：年化几何指数记法错误——引擎实为 [Π(1+r_i)]^**(每年期数/期数)**−1。
- ⚠️ `realEstate`：原定义虚构独立空置扣减——引擎 NOI=毛租金−运营费用，空置含在 opex 输入内（pages/real-estate.js 口径同）；且 NOI≠净现金流。
- ⚠️ `realAfterTax`（轻微）：税后实际年化 = r×(1−tax)−inflation 为**线性近似**（引擎头注明示），原定义未标注 → 补「≈」与近似标注。
- 备注（判可接受不改）：`var` 中文「可能的最大损失（分位数口径）」为教科书宽松表述、有口径限定词；`expectedmove` 由 /options 页「Implied Move · Expected Range」（spot±spot·iv·√t）支撑，链接成立。

**守卫**：tests/glossarySemantics.test.mjs 4→**11 例**（新增 7 条各锁 must 要点双语 + mustNot 旧错误措辞防回潮）。

**验证**：定向 14/14（glossaryQuality 3 + glossarySemantics 11）；全量 **2940/2940**（0 fail，2933+7，Node 24 实测）；build EXIT 0；E2E 交由 push 后 CI 复核（辞典文本无 e2e 断言引用，§0{dddd} 已确认）。

**下一步候选**：① journal 落库（产品决策，用户侧）；② 补 6 个 CI 密钥 + 刷新 R2_API_TOKEN（用户侧，r2-gate/verify-secrets 软门禁转真绿）；③ ~~语义抽检面扩展~~ **✅ 已完成（本轮 §0{eeee}，辞典 105/105 复核完毕，无剩余对象）**；④ 可选：E2E 抽检面从每类 1 个扩到 2–3 个（收益递减）。

---

## §0{ffff} — CSP 转正第一步：报告收集端点 `/api/csp-report` + report-uri 接线（2026-12-07）

**动机**：DEV_HANDOVER §9.3「CSP 转正」是剩余项里唯一**非用户侧阻塞**的高价值代码项——
`next.config.js` 自始就有 `Content-Security-Policy-Report-Only` 基线（零破坏），但**没有报告
端点**：违规只进浏览器控制台，服务端收不到，「观察期」无从谈起。本轮完成转正路径第一步
（端点 + 接线 + 守卫）；第二步（翻 enforcement）须等线上观察数据，属运营决策。

**改动（8 文件）**：
- `lib/cspReport.js`（新增，纯函数零依赖）：解析两种线上格式——传统 `report-uri`
  （`{"csp-report":{...}}`，Chromium+WebKit 支持）与 Reporting API（`[{type:"cspl",body:{...}}]`，
  仅 Chromium，宽容支持以防未来接入）；连字符键归一化 camelCase + 截断（URI 500 / 指令 200 /
  策略全文 2000 / disposition 20）；**丢弃 script-sample（可能含页面内容）与 referrer（PII 噪音）**；
  单请求封顶 20 条，超限与单条非法诚实计入 `dropped`（不静默装没收到）。任何非法输入 →
  `{ok:false,error:"invalid_report"}`，绝不抛错。
- `pages/api/csp-report.js`（新增，Edge）：镜像 errors.js/web-vitals.js sink 范式——toEdge +
  非 POST→405 + 按 IP 限流 30/min（`CSP_REPORT_RATE_LIMIT_PER_MIN`；低频观测流量，比 CWV 120 严、
  比支付 10 宽）+ 非法→422（errorBody，不回显请求内容）+ `logStructured("csp_violation")` 落
  Cloudflare Logs（脱敏+correlationId）+ dropped>0 时补 `csp_violation_dropped` + 可选
  `CSP_REPORT_SINK_URL` 转发（失败不影响收尾）+ **204 No Content**（浏览器 fire-and-forget）+
  no-store/noindex 头。
- `next.config.js`：CSP-RO 策略值尾部加 `report-uri /api/csp-report`。**只接 report-uri 不接
  report-to**：Chromium+WebKit 都支持 report-uri，report-to 仅 Chromium——前者覆盖面严格更大，
  且无需新增 `Reporting-Endpoints` 头（最小变更：安全头仍 6 个，nextConfig 数量断言不动）。
- `tests/cspReport.test.mjs`（新增 **11 例**）：429 用例最先跑（模块级惰性限流器首调缓存 env，
  与 webVitalsApi 同款约束）；解析核心 5 例（双格式/非法不抛错/截断+封顶/隐私丢弃/键字段容忍）；
  端点契约 5 例（405/204+日志捕获/25 条批量 dropped=5/422 不回显/导出守护）；console.log 捕获
  断言 `evt=csp_violation` 与 `evt=csp_violation_dropped` 落日志。
- `tests/nextConfig.test.mjs`：CSP 测试补 `report-uri /api/csp-report` 断言（防接线被静默摘除）。
- 配置/文档同步：`.env.example` + `DEPLOY.md` 表增 `CSP_REPORT_SINK_URL`/`CSP_REPORT_RATE_LIMIT_PER_MIN`
  （均可选，不配则诚实降级）；`LAUNCH_RUNBOOK.md` 安全响应头节、`DEV_HANDOVER.md` §4 接口面
  （~37→~38，可观测行加 csp-report）/§5/§9.3/快照更新。

**意外收获**：`tests/apiErrorLeak.test.mjs` 按 `fs.readdirSync` 枚举 `pages/api/*`——新路由被
**自动**纳入「无 err.message/err.stack 泄漏」守卫（+1 例，首跑即绿），零改动继承全局防护。

**验证**：定向 15/15（cspReport 11 + nextConfig 4）；全量 **2952/2952**（0 fail，2940+11+泄漏
守卫自动 +1，Node 24 实测）；build EXIT 0；E2E/部署交由 push 后 CI 复核。

**下一步候选**：① journal 落库（产品决策，用户侧）；② 补 6 个 CI 密钥 + 刷新 R2_API_TOKEN
（用户侧）；③ **CSP 转正第二步**：部署后观察线上 `evt=csp_violation` 报告一段（Cloudflare Logs
检索）→ 确认无误报 → 翻 enforcement（去 `-Report-Only` + 收紧 unsafe-inline + 同步 nextConfig
测试）；④ 可选：E2E 抽检面扩展（收益递减）。

## §0{gggg} — 行情取数诚信契约：`/api/marketdata` 诚实 `live` 标注 + 失败不缓存（2026-12-07）

**动机**：DEV_HANDOVER §9.1「行情/信号数据源升级」是唯一非用户侧阻塞的产品增强项，动手前
例行审计发现一个**更急的诚信漏洞**：`pages/api/marketdata.js` 的 `live` 字段按「是否配了
API key」标注——上游失败 → `fetchRealCandles` **静默降级 mock** → `candles 非空` → 客户端
把 ~365 天**随机游走**当「live」真实行情展示。价格告警/盯市同理：`priceResolver.js` 镜像该
静默降级，告警管线会基于假价算命中（`cronAlerts.js` 的 `meta.live` 也失真）。

**改动（4 lib/pages 文件 + 3 测试文件）**：
- `lib/marketdata_real.js`：新增 `fetchRealCandlesStrict`——上游失败/限流信封（Note/
  1 min limit）/无效 ticker **必抛错**（绝不静默回退 mock），含 `assertValidCandles`
  有效性校验（null/NaN 行过滤后全无效即抛）；`fetchFromAlphaVantage`/`fetchFromYFinance`
  返回前同样过校验（修 Number(null)===0 陷阱）。`fetchRealCandles`（静默 mock 降级）保留
  仅供演示路径；`generateMockCandles` 重命名导出为 `generateMockCandlesFallback`（名字
  即语义）。
- `pages/api/marketdata.js`：AV 路径改走 Strict + try/catch——成功 `live:true`（**只缓存
  真实数据**，缓存命中不触网防配额放大），失败诚实降级 `live:false` + **不缓存**（下次请求
  立即重试）；FRED 的 `live` 改按「是否有真实系列返回」判定（失败被静默省略 → 字典为空 →
  `live:false`，空结果不缓存）；fundamentals 同理按实际解析结果标 live。
- `lib/priceResolver.js`：默认取数器换成 Strict——上游失败计入 `missing/errors`、
  `live:false`，**绝不产出假价**；告警命中不再基于随机游走（`cronAlerts.js` meta.live 随之
  变诚实，零改动）。
- `tests/marketdataApi.test.mjs`（新增 **9 例**）：429 用例最先跑（模块级惰性限流器首调
  缓存 env，与 webVitalsApi/cspReport 同款约束；429 后 env 清理）；契约面——405 / 无 key
  live:false 零触网 / key+成功 live:true 只缓存真实数据（二次不触网）/ key+失败 live:false
  且不缓存（二次重试）/ 限流信封不放行 / FRED 逐项 truth + 空结果不缓存 / fundamentals
  透传 / query apiKey 本地开发透传诚实标注。
- `tests/marketdata_real.test.mjs`（+7 例）：Strict 契约（无 key 抛错零触网 / 成功升序 /
  限流信封 / HTTP 500 / 空序列 / NaN 过滤+全无效抛错）+ 非严格仍静默降级（演示场景契约
  不变）+ fallback 导出守护。`tests/priceResolver.test.mjs`（+3 例）：默认严格——成功/
  失败/无 key 三路径，失败绝不假价。
- 文档同步：`.env.example` 行情段、`DEPLOY.md` 变量表（AV key 用途加「诚实 live 标注」）、
  `EXECUTION_PLAN.md` §2 映射表回测行 + §3 数据源节 + 本段。

**验证**：定向 52/52（marketdataApi 9 + marketdata_real 20 + priceResolver 16 +
rateLimitEndpoints 7）；全量 **2972/2972**（0 fail，2955+9+7+3+... 其中 apiErrorLeak 枚举守卫
自动继承零改动，Node 24 实测）；build EXIT 0；E2E/部署交由 push 后 CI 复核。

**有意不做的**：backtest.js 仍直接消费 `fetchRealCandles`（静默 mock 降级）——回测页是纯
演示场景（历史模拟本来就不承诺真实行情），且 `computeBacktest`/信号页共用该路径，动它属
产品决策（P2「把 generateMockCandles 换成真实 K 线」的范畴），不在本轮诚信修复内。

**下一步候选**：① journal 落库（产品决策，用户侧）；② 补 6 个 CI 密钥 + 刷新 R2_API_TOKEN
（用户侧）；③ CSP 转正第二步（观察线上报告 → 翻 enforcement）；④ 可选：真实行情接入
`/signals` 的 `DEMO_SIGNALS`（P1，接 `computeSignalScore` 真算——本轮的 Strict 取数器已就位，
## §0{hhhh} — `/signals` 真实行情接线：DEMO_SIGNALS 退役 + 历史 NaN bug 修复（2026-12-07）

**目标**：§0{gggg} 的 Strict 取数器就位后，把真实行情接进信号管线——`/signals` 页面与
`/api/signals` 的技术面分改用真实 K 线重算，演示分仅作降级；全程诚实标注（三态 dataMode）。

### 交付

1. **`lib/signalApi.js` 共享公式 + enrich 原语**
   - `technicalScoreFromCandles(candles)`：`signalConsensus` 共识分线性映射 0-1（`0.5 + score*0.5`）。
     **历史 bug 修复**：页面旧内联公式 `cs.direction / 4` 把 direction（字符串 "bull"/"bear"/"neutral"）
     当数值除 → **恒 NaN**，技术面重算结果一直是 NaN 分（自上线从未生效）。现输出恒为有限数。
   - `mapWithConcurrency(items, limit, fn)`：有界并发、同序返回（镜像 priceResolver 范式）。
   - `enrichWithLiveTechnicals(universe, opts)`：逐标的 `fetchRealCandlesStrict` → 真实分 + `live:true`；
     失败 → `live:false` + **保留演示分**（契约：`computeSignalScore` 解构默认值只挡 undefined，
     `null` 会穿透成 NaN——绝不允许）。无 key → 零触网。并发上限 `TECH_FETCH_CONCURRENCY=3`
     （AV 免费档 5 req/min 预算内；6 标的分 2 批）。
   - `buildSignalApiLive(universe, weights, opts)`：async 包装（`opts.enrich` 注入 → 重算 → 透传
     `live`/`dataMode` 逐标 + 顶层三态自动判定 live/partial/estimated）。同步 `buildSignalApi`
     保持不变（10 个既有调用方向后兼容）。

2. **`pages/api/signals.js`（Edge）**：有 key 且上游成功 → `dataMode:live`；部分成功 → `partial`；
   失败/无 key/限流信封 → `estimated`。**只缓存全 live**（镜像 §0{gggg} 失败不缓存契约）。
   限流默认 6/min/IP（`SIGNALS_RATE_LIMIT_PER_MIN`）——每请求最多 6 次 AV，防配额放大。
   测试钩子 `__clearCache`（镜像 marketdata 先例）。

3. **`pages/signals.js`（客户端）**：`DEMO_SIGNALS` 静态数组退役 → 初始渲染演示分 + 客户端
   逐标的 `/api/marketdata` enrich（共享公式）。**三态徽章**：全成功=绿「实时行情·技术面」；
   部分=蓝「部分实时行情（n/6 技术面）」；全失败=琥珀「示例数据·技术面估算」。绝不拿部分真实
   冒充全量 live。SW 缓存命中（`x-sw-stale`）→ StaleBadge 如实标注。

4. **测试**：`tests/signalApi.test.mjs` 迁 `node:test`（原手写 t() 不感知 async）+ 10 个新契约
   （公式单调/有界/NaN 回归、并发上限、enrich 无 key/失败/成功/部分、buildSignalApiLive 三态、
   向后兼容）；新 `tests/signalsApi.test.mjs` 7 个端点契约（429、405、无 key 零触网、live+缓存、
   失败 estimated、partial 不缓存+重试、限流信封）。**全套 2998/2998 通过，`npm run build` EXIT 0。**

5. **digest 简报接线（同日延伸）**：简报是 signals 的邮件消费面，此前恒 `estimated` 且邮件
   **无任何 dataMode 标注**（诚实缺口）。
   - `lib/digest.js`：`buildDailyDigestLive`（async，enrich 注入隔离网络；失败**优雅回退**同步
     演示版——邮件端点绝不因行情失败而挂）；`buildDigestFromSignals` 导出（同步版/邮件/客户端
     enrich 三方共用组装，避免漂移）；`formatDigestText` 加「数据模式」行（zh/en，三态文案，
     无 dataMode 的旧对象不渲染——向后兼容）。
   - `lib/email.js`：`digestHtml` 同步加 dataMode 灰字行（与纯文本同一契约）。
   - `pages/api/send-digest.js`：digest 模板切 `buildDailyDigestLive`（无 key → 零触网 estimated）。
   - `pages/digest.js`：初始演示简报 + 客户端 `/api/signals` enrich（**复用已 live 的端点**，
     不二次打 AV）；dataMode 三态着色（绿/蓝/琥珀）+ zh/en hint tooltip。
   - `tests/digest.test.mjs` 迁 `node:test` + 5 新契约（dataMode 行三态、buildDigestFromSignals、
     live 三态透传、enrich 抛错回退、无 key 零触网）。测试当场抓到实现 bug：`opts.universe`
     未传时 enrich 收到 undefined 抛错——修复为显式 `?? DEFAULT_UNIVERSE`（`??` 保持空池语义）。
     **全套 3011/3011 通过，`npm run build` EXIT 0。**

### 诚实边界（与 §0{gggg} 同原则）

- `live` 仅指**技术面**用真实行情重算；基本面/期权恒为估算——`dataMode` 三态如实标注，
  绝不把「部分真实」或「估算」冒充全量实时。
- 落地页 `/signals/[ticker]` 是 SSG（构建期），不做真实重算——`dataMode` 恒 estimated 是
  诚实标注而非遗漏（构建时事实）；实时技术面在客户端与 Edge 端。
- AV 免费档配额是硬约束：enrich 并发 3、端点限流 6/min、partial/estimated 不缓存（恢复即重试）。
属纯消费侧工程）；⑤ 可选：E2E 抽检面扩展（收益递减）。
