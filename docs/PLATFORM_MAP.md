# 平台 / 代码 / 法律 总图（PLATFORM MAP）

> 目的：把「快车道金融智能系统」12 节手册 ↔ 你 `weacondwebsite` 仓库里**已落地的代码** ↔
> **平台** ↔ **法律处理** ↔ **你还需要做什么** 一次性对齐。
> 状态图例：✅ 已实现 · ⚠️ 代码已写好、待你配置（密钥/数据库/牌照）· 🧑 属人工/法务/运营，非代码 · 🚧 路线图后期。
> 生成依据：对仓库实际代码的核查（非手册假设）。**结论先行：手册 ≈ 已实现，剩的是配置与法律，不是写功能。**

## 0. 一句话结论
- **平台已锁定且合规**：托管 **Cloudflare Pages**（已脱离 Vercel 商用付费）；内容/电子书 **Cloudflare R2**（Notion 已从代码移除）；数据 **Supabase**；支付 **Stripe**；本地 AI **浏览器 WebGPU/WebLLM + 云端兜底**。
- **12 节手册几乎全部有对应代码**（见下表）。
- **真正剩下的不是代码，是三件事**：① 你账号里的密钥/数据库/价格配置；② 法律（请律师 + 牌照/KYC）；③ 营销运营。
- **法律红线**：本平台 = 教育与参考、**不代客理财/不代下单**（手册 §4），故**当前无需金融牌照**；一旦要做「复制交易/托管资金/自动执行」，须先 KYC/AML + 在目标辖区（US/MY/SG/EU）做法律评估与牌照准备（🧑，非代码）。

## 1. 平台裁决（你要的「用什么平台」）
| 关注点 | 选用 | 商用条款 | 状态 |
|---|---|---|---|
| 网站托管 | **Cloudflare Pages**（`weacondwebsite` 项目） | CF Pages 商用免费，**已替代 Vercel**（Vercel 商用需付费） | ✅ 已部署 |
| 内容 / 电子书 / PDF | **Cloudflare R2** 双桶（`weacond-public` 预览 + `weacond-private` 签名下载） | R2 出网零费，**已替代 Notion**（Notion 商用需付费） | ✅ 代码就绪 ⚠️ 配 3 个 R2 变量 |
| 数据库 / 用户 / 购买记录 | **Supabase** | 免费档够用 | ✅ 库代码就绪 ⚠️ 建表 |
| 支付 / 订阅 | **Stripe**（`@stripe/stripe-js` + `lib/stripe.js`） | 按交易抽成 | ✅ 代码就绪 ⚠️ 配 key + 价格 |
| 本地 AI 推理 | **浏览器 WebGPU + `@mlc-ai/web-llm`**（无 GPU 时云端兜底） | 模型须 **Apache-2.0/MIT**（Qwen 等） | ✅ 已实现 |
| 定时 / 触发 | **GitHub Actions `schedule`**（或 QStash / CF Worker，三选一） | 免费 | ✅ 就绪 ⚠️ 启用 |

> 数据流（电子书/策略）：购买 → Stripe Checkout → **webhook 落库** → 下载时校验购买 → **R2 签名 URL** 回浏览器。
> 这条链路在 `lib/ebookStore.js` + `lib/r2.js` + `lib/stripe.js` + `pages/api/checkout` + `pages/api/download.js` 全部就绪。

## 2. 12 节手册 → 代码 → 状态 → 你还要做什么
| § | 手册主题 | 对应代码（已存在） | 状态 | 你还需要做 |
|---|---|---|---|---|
| 1 | 本地优先架构 | `lib/ai.js`（`loadLocalModel`/`localInferenceStream`/`cloudFallback`/`checkWebGPUSupport`/`MODEL_METADATA`）、`pages/ai.js`、`pages/copilot.js`、`pages/api/ai.js` | ✅ | 无（已跑通浏览器本地推理 + 兜底） |
| 2 | 开发/运营成本 | M5 Pro 本地开发，无云端 GPU | ✅ | 无 |
| 3 | 提升 AI「智商」(RAG/反幻觉) | `lib/aiRag.js`（`buildGroundedSystemPrompt`/`appendSources`/`looksUncertain`：仅依文档、查不到即答不知道、附来源） | ✅ | 扩充 RAG 知识库文档（内容运营） |
| 4 | 法律/合规/风控 | `lib/legalContent.js`、`pages/privacy.js`、`pages/terms.js`、`pages/about.js`、各策略页免责 | ✅ 代码 / 🧑 法务 | **请律师审 ToS/隐私**；启用执行/托管前做 KYC/AML + 牌照 |
| 5 | 技术/数据/API | `lib/marketdata.js`、`lib/marketdata_real.js`、`pages/api/marketdata.js`、`pages/api/signals.js`、`lib/cronGuard.js` | ✅ 代码 / ⚠️ 数据源 | 配 `ALPHA_VANTAGE_API_KEY`（或接第二家冗余源） |
| 6 | 营销/增长 | `lib/digest.js`、`lib/email.js`、`pages/api/send-digest.js`、`pages/nps.js` | ✅ | 上线 7 天邮件序列（内容） |
| 7 | UX/用户旅程/任务系统 | `lib/onboarding.js`、`lib/onboardingTrigger.js`、`lib/learningPath.js`、`pages/learning.js` | ✅ | 无 |
| 8 | 创作者生态/分成（估值引擎） | `lib/marketplace.js`（`REVENUE_SPLIT` 50/30/20 + `CREATOR_TIERS` 阶梯 + `computeSplit` 整数美分余数归平台 + `REVIEW_STATES` 审核状态机 + 上架准入）、`pages/strategies/[id].js`（Get→`/api/strategies/[id]/purchase`→`createStrategyCheckoutSession`→webhook→`strategy_sales`） | ✅ 代码 / ⚠️ 配置 | 配 Stripe 价格 + 建 `strategy_sales` 表；创作者上架走审核流 |
| 9 | 黑天鹅/尾部防御 | `pages/black-swan.js` + 波动率/对冲逻辑 | ✅ | 配触发阈值（可后台参数化） |
| 10 | KPI/监控 | `pages/nps.js`、`lib/performance.js`、`lib/analytics.js`、`pages/api/health.js` | ✅ | 接一个看板（可选） |
| 11 | 路线图/就绪度 | `lib/launchReadiness.js`（机读「还差配什么」+ 专业邮箱判定）、`pages/launchcheck.js`、`pages/api/launch-check.js` | ✅ | 跑 `preflight:alerts` / 看 `/launchcheck` |
| 12 | MVP/清单 | 100+ 计算器 + `pages/dashboard.js` + 本地 AI + 市场 + 黑天鹅 | ✅ | 见 §3 |

## 3. 你「还要做什么」（按性质分，不是写代码）
### A. 账号/配置（约 10 分钟，照 `docs/launch-checklist.md` 逐条点；AI 替不了）
- [ ] 6 个告警密钥（`VAPID_PRIVATE_KEY`/`NEXT_PUBLIC_VAPID_PUBLIC_KEY`/`VAPID_SUBJECT`/`ALERTS_CRON_SECRET`/`ALPHA_VANTAGE_API_KEY`/`NEXT_PUBLIC_USE_WEB_PUSH=true`）→ GitHub Actions Secrets
- [ ] `STRIPE_SECRET_KEY` + 各产品/价格 ID（电子书/策略/订阅）→ 配好后 §8 的「Payment coming soon」自动变成真实收款
- [ ] `R2_ACCOUNT_ID` / `R2_API_TOKEN` / `R2_PUBLIC_URL` → 启用 R2 双桶（`npm run enable:r2` 校验）
- [ ] Supabase 建表（`push_subscriptions`/`price_alerts`/`strategy_sales`/购买记录）→ `supabase/*.sql`
- [ ] 启用 Cron 触发器（GitHub Actions schedule / QStash / CF Worker 三选一）

### B. 法律（🧑 请人，非代码 —— 你要的「怎么处理法律」）
1. **现状安全**：平台定位为「教育与参考，不构成投资建议」，各页已挂免责声明 → **当前无需金融牌照**。
2. **必做（上线前）**：请律师审 `privacy.js` / `terms.js` 文案，按你的主要用户辖区（US/MY/SG/EU）补「争议解决/数据出境/税务」条款。
3. **触发即停的红线**：一旦要做「复制交易 / 代客下单 / 托管资金」，**必须先**做 KYC/AML + 目标辖区牌照评估（手册 §4），否则法律风险极高。
4. **数据源授权**：商业化时，行情/数据源需采购可商用许可并禁二次分发超限（写进供应商合同）。
5. **宣传合规**：禁用「保证回报」等绝对化表述（手册 §4）。

### C. 运营/营销（🧑 非代码）
- 7 天邮件序列、社群（Telegram/Discord）、YouTube/短视频、联盟返佣、定价 A/B（手册 §6/§12）。

## 4. 一句话给你
- **代码侧：≈ 100% 已实现，无需再写功能。** 你要的「功能怎么实现/什么平台/什么代码」= 上表。
- **你实际要做的**：§3-A 配置（10 分钟，照 `launch-checklist.md`）+ §3-B 请律师审法律（唯一真正的「卡点」，且是人的事）。
- **本地 AI 隐私卖点**（你反复强调的核心）：`/ai` 已用浏览器 WebGPU 本地推理 + 云端兜底 + 反幻觉 RAG，**策略/数据不出设备**——卖点已是可运行功能。

## 5. 相关入口
- 上线清单（可勾选）：`docs/launch-checklist.md`
- 告警部署手册：`docs/price-alerts-deploy.md`
- 总流程：`docs/LAUNCH_RUNBOOK.md`（P2.5）
- 就绪度机读：`lib/launchReadiness.js` / 页 `/launchcheck`
- 本地 AI：`lib/ai.js` + `lib/aiRag.js` + `pages/ai.js` + `pages/copilot.js`
- 市场/分润：`lib/marketplace.js` + `pages/strategies/[id].js`
- 法律文案：`lib/legalContent.js` + `pages/privacy.js` + `pages/terms.js`
