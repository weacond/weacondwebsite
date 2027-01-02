# Weacond — 主计划（Master Plan / 单一事实来源）

> 这份文件是全局主计划；它合并并取代了仓库里零散的子手册，这些子手册已归档到 `docs/plans/`：
> `docs/plans/START_HERE.md` / `docs/plans/GUIDE.md` / `docs/plans/EXECUTION_PLAN.md` /
> `docs/plans/EBOOK_PLAN.md` / `docs/plans/DEPLOY.md`。它们仍可作细节参考，但**以本文件为准**；
> 文档总索引见 `docs/INDEX.md`。
> 目标读者：你（个人 / 1–3 人小团队）。最后更新：见 git log。
>
> 一句话结论：**你的架构已经搭好 80%，且已经迁移到 Cloudflare。现在唯一卡在“能不能卖书”的
> 是一件事——去 Cloudflare 账号里建两个 R2 桶。** 其余都是“填密钥 + 注册法律主体”。

---

## 0. TL;DR（先读这 5 条）

1. **平台已验证**：Vercel 免费版**禁止商用**（其 ToS §5 写明 Hobby 仅 personal / non-commercial）；
   你的站要收钱，所以**换成 Cloudflare Pages**（免费、允许商用、带宽不限）是正确的。
   Notion 不是“托管平台”而是“文档 SaaS”，它不放进代码——你说的“Notion 换 R2”其实指
   **把电子书正文/PDF 存进 Cloudflare R2**，这一步**已经写好**，只差建桶。
2. **架构（已建好）**：Cloudflare Pages（Next.js 14，`@cloudflare/next-on-pages`）
   + Supabase（用户/购买记录）+ Stripe（收款）+ R2（电子书内容，双桶）+ Alpha Vantage/FRED（行情/宏观）
   + 本地 AI（`@mlc-ai/web-llm`，WebGPU，无 WebGPU 自动降级到云端）。
3. **唯一阻断上线销售的项**：R2 的 `weacond-public` / `weacond-private` 两个桶尚未在 Cloudflare
   账号里创建 → `wrangler.toml` 里 R2 绑定被注释掉 → 下载接口 500。**用 `node scripts/enableR2.mjs` 一条命令解决。**
4. **法律**：走 **Route A（SaaS + 数据 + 教育，不碰代客理财/代下单/资金托管）** → **不需要金融牌照
   （CMSL 等）**，只需：每页免责声明（已做）+ 服务条款/隐私政策（已做）+ 数据源授权 + 注册法律主体。
5. **本周可执行**：见第 6 节“本周 5 件事”。做完后跑 `npm run check:deploy` 应输出“可购买就绪”。

---

## 1. 平台验证结论（已用官方条款核验）

| 旧选择 | 问题 | 换成 | 为什么对 | 商用 | 状态 |
|---|---|---|---|---|---|
| **Vercel** | 免费 Hobby 版 ToS 明示**仅个人/非商用**；要商用需 Pro（$20/座席/月） | **Cloudflare Pages** | 免费、**允许商用**、带宽不限、500 次构建/月；`next-on-pages` 支持 Next 14 | ✅ 免费允许 | **代码已迁移完成** |
| **Notion** | 是“文档 SaaS”，不是托管层；放正文进 Notion 无法对付费用户做门禁/计量 | **Cloudflare R2**（双桶） | 对象存储、**出站流量（egress）免费**、免费 10GB/月、$0.015/GB；可与 Next 服务端签名 URL 配合做付费门禁 | ✅ 免费允许 | **代码已写好，差建桶** |

**核验来源**：
- Vercel ToS §5 “Hobby Plan … You shall only use the Services under a Hobby plan for your personal or non-commercial use.”
- Cloudflare Pages 免费版：无“仅个人使用”限制，静态文件免费且不限带宽，500 次构建/月，Workers 10 万请求/天免费。
- Cloudflare R2 定价：Standard $0.015/GB-月，**Egress 免费**；免费额度 10GB-月 + 100 万次 Class A + 1000 万次 Class B。
  注意：`r2.dev`/`*.r2.cloudflarestorage.com` 公共域名适合开发；生产建议绑自定义域名；大文件视频类需走 Cloudflare 付费服务，
  但**你的电子书 PDF（中等体积）在免费额度内没问题**。

> **结论：你的两个替换判断都对。无需回退 Vercel/Notion。**

---

## 2. 当前架构（已建好）

```
                 ┌─────────────────────────────────────────────┐
   用户浏览器  ─▶ │  Cloudflare Pages（Next.js 14 + next-on-pages）│
   (weacond.com)  │  静态页 + /api/* 路由 + 本地 AI(WebGPU)        │
                 └───────┬───────────┬───────────┬──────────────┘
                         │           │           │
                  Stripe │     Supabase │     Cloudflare R2 │
                  (收款)  │     (用户/购买)│  (电子书内容双桶) │
                         │           │           │
              Alpha Vantage / FRED（行情/宏观，可选，缺失则优雅降级）
```

**页面（`pages/`）→ 数据源 → 状态**

| 功能 | 路由 | 平台/依赖 | 代码位置 | 状态 |
|---|---|---|---|---|
| 信号卡 | `/signals` | Alpha Vantage | `pages/signals.js`, `components/SignalHistory.js` | ✅（无 key 降级） |
| 回测 | `/backtest` | 纯本地 | `lib/backtest.js`（16 策略 + 网格优化 + MFI） | ✅ 完成 |
| 宏观 | `/macro` | FRED | `pages/macro.js` | ✅（无 key 降级） |
| 模拟盘 | `/paper` | 本地 + 行情 | `pages/paper.js` | ✅ 完成 |
| 期权/IV | `/options` | 本地/行情 | `pages/options.js` | ✅ |
| 策略对比 | `/strategies`, `/compare` | 本地 | `pages/strategies.js`, `pages/compare.js` | ✅ |
| 黑天鹅 | `/black-swan` | 本地蒙特卡洛 | `pages/black-swan.js` | ✅ 完成 |
| 本地 AI | `/ai` | `@mlc-ai/web-llm` WebGPU + 云端降级 | `pages/ai.js`, `lib/ai*` | ✅（无 WebGPU 降级） |
| 电子书 | `/ebooks` | **R2（双桶）** + Stripe + Supabase | `pages/ebooks.js`, `lib/r2.js`, `scripts/uploadR2.mjs` | ⚠️ **差建 R2 桶** |
| 仪表盘 | `/dashboard` | Supabase | `pages/dashboard.js` | ✅ |
| 定价 | `/pricing` | Stripe | `pages/pricing.js`, `lib/stripe.js` | ✅ |
| 登录 | `/login` | Supabase Auth | `pages/login.js` | ✅ |
| 法务 | `/terms`, `/privacy` | 静态 | `lib/legalContent.js` | ✅ 中英双语 |

**关键脚本（已存在）**：`scripts/uploadR2.mjs`（上传内容）、`scripts/syncR2.js`（校验）、
`scripts/checkDeploy.mjs`（就绪度自检）、`scripts/checkLeak.mjs`（防付费全文泄漏，build 前钩子）、
`scripts/genEbooks.mjs`（生成 25 本目录）。CI：`.github/workflows/deploy.yml`（3 个 job：
发布 Pages + 同步公开 R2 + 同步私有 R2，均带熔断）。

---

## 3. 功能 → 实现 → 平台 → 代码 → 法律（核心映射表）

这是你要的“我的功能要怎么实现，要用到什么平台，什么代码，要怎么处理相关法律”。
按“已建好 / 待做”分列。

### 3.1 已建好（你只需接密钥 + 建桶）

| 功能 | 怎么用 | 平台 | 代码 | 法律要点 |
|---|---|---|---|---|
| 信号/回测/宏观/期权/黑天鹅/模拟盘 | 纯本地计算，数据缺失则演示 | Cloudflare Pages | `lib/*`, `pages/*` | 每页免责声明（已在 `Footer` + 各页）；**禁止“保证回报”式表述** |
| 本地 AI 对话/分析 | WebGPU 本地推理，无 GPU 降级云端 | Pages + 可选 OpenAI | `pages/ai.js` | 模型须为 **Apache-2.0/MIT**（如 Qwen3/Mistral/DeepSeek-V3 开源版）；禁用 NC 模型 |
| 电子书销售 | 预览走公开桶，正文/PDF 走私有桶 + 签名 URL | **R2 + Stripe + Supabase** | `lib/r2.js`, `lib/stripe.js`, `scripts/uploadR2.mjs` | 付费内容 = 数字商品，需税务设置；7 天退款（已在 ToS） |
| 定价/订阅 | 动态定价在代码里 | Stripe | `lib/stripe.js`, `pages/pricing.js` | 退款政策、自动续费、争议处理（已在 ToS） |

### 3.2 待做（代码或控制台）

| 功能 | 怎么用 | 平台 | 代码/动作 | 法律/合规 |
|---|---|---|---|---|
| **R2 建桶（解锁卖书）** | 两条命令建桶+开公共访问 | Cloudflare R2 | **`node scripts/enableR2.mjs`**（本次新增） | 无 |
| 本地支付方式（RHB / Touch'n Go，马来） | 收款本地化 | 第三方支付网关 | 需新写 `lib/payments/`（Phase 2） | 资金入境/外汇合规 |
| API Sandbox / 开发者门户 | 卖“确定性”给 B 端 | Pages `/api` | ✅ Phase A 已落地（波十）：`/developers` 门户 + `lib/apiCatalog.js` 单一事实源 + 交互控制台 + 守卫测试；余下 = B 端密钥发放模型 + 付费数据授权决策 | 需 **API 使用条款**（已在 ToS §5）+ 速率限制 |
| 策略市场 / 创作者分成 | 上架/审核/结算 | Supabase + R2 | 需新写（Phase 3） | **创作者合同模板**（原创性/风险披露/分成） |
| 复制交易 / 代下单 | 自动执行 | 券商 API | **Phase 4，且必须先做牌照评估** | **Route C：需金融牌照 + KYC/AML**，暂不做 |
| 突发消息/宏观简报 | 抓取+推送 | Web Push / 邮件 | ✅ 代码已落地（波九）：新闻线 `/api/cron/news-alerts` + 宏观线 `lib/macroBriefing.js`/`lib/macroBriefingData.js` + `/api/cron/macro-briefing` + `.github/workflows/cron-macro-briefing.yml`；余下 = 配 VAPID/数据密钥 + 取消 workflow schedule 注释（见 `.env.example` 宏观简报段） | 内容免责声明 + 不得构成投资建议（简报恒带 disclaimer，推送正文恒带短免责声明——测试锁死） |

---

## 4. 法律与合规（你应该怎么做）

**总原则：走 Route A —— 只做 SaaS + 数据 + 教育，不碰资金托管、不代客理财、不代下单。**
这样你**不需要金融牌照**（如新加坡 CMSL、美国 broker-dealer 牌照），只用技术 + 法律文本即可合规运营。
复制交易/托管属于 Route C，等你年营收上千万、有法务团队时再走。

| 事项 | 现状 | 你要做 |
|---|---|---|
| 每页免责声明 | ✅ 已在 `Footer` + `signals/options/backtest/…` | 上线前确认所有新页面都引入 `<Footer/>` |
| 服务条款 / 隐私政策 | ✅ `lib/legalContent.js` 中英双语 | 上线前请律师过一遍（尤其数据共享、争议解决、管辖地） |
| 数字商品税务 | 部分 | 在 Stripe 后台开启税务设置（按用户所在地区自动计税、出发票） |
| 数据源授权 | ⚠️ 待确认 | 逐一核对 **Alpha Vantage / FRED / 任何付费行情** 的商用与二次分发条款；商用需采购授权 |
| 模型合规 | ⚠️ 需核对 | 只上架 **Apache-2.0 / MIT** 模型；保留每个模型的 LICENSE 文件与来源 |
| 退款/争议 | ✅ 7 天无条件退款（ToS §4） | Stripe 开启纠纷（dispute）自动记录与人工复核 |
| 反滥用 | ⚠️ 需做 | 多账户检测、IP 限流、API 速率限制、行为异常检测（Phase 2） |
| KYC / AML | 暂不需要 | **仅当未来做托管/代下单（Route C）时启用** |
| 法律主体 | ❌ 未注册 | 注册一个公司（SaaS/数据/教育性质），作为收款与合同主体 |

> 合规最低集（上线前必须）：① 每页免责声明；② 完整 ToS + 隐私政策；③ 数据源商用授权；
> ④ 模型 LICENSE 核验；⑤ 注册法律主体；⑥ 收款邮箱 `weacond@gmail.com` 可用。

---

## 5. 商业化（定价 / 支付 / 退款）

- **支付通道**：初期 **Stripe（国际）+ 本地（RHB/Touch'n Go，Phase 2）**；中长期加 USDT。
- **动态定价在代码里**（`lib/stripe.js`，无需在 Stripe 后台逐个建产品）。
- **分层**（与 `pages/pricing.js` 对齐，可按 A/B 调整权重）：
  - Free（引流）：注册 + 3 天高级体验。
  - Basic：$9.9/月 或 $99/年。
  - PutSeller（主推）：$29.9–59/月 或 $299–590/年。
  - ProQuant（回测/API）：$149–199/月 或 $1490/年。
  - Enterprise：$999+/月，按需报价 + SLA。
- **退款**：7 天无条件（年付首次/活动除外），24h 内处理（已在 ToS）。
- **发票/税务**：Stripe 自动发票 + 用户仪表盘可下载；按地区自动计税。

---

## 6. 本周就能做的 5 件事（含“去哪个控制台点哪里”）

> 目标：本周结束跑 `npm run check:deploy` 输出“**可购买就绪**”。

1. **建 R2 两桶（解锁卖书）**：在 `.env.local` 填 `CLOUDFLARE_API_TOKEN`（Dashboard→My Profile→API Tokens→
   “Edit Cloudflare Workers / R2 read+write”）与 `CLOUDFLARE_ACCOUNT_ID`，然后
   `node scripts/enableR2.mjs` → 自动创建 `weacond-public`/`weacond-private` 并开公共访问。
   之后 `node scripts/uploadR2.mjs --dry` 预演、去掉 `--dry` 真传。
2. **在 `wrangler.toml` 取消 R2 绑定注释**（桶建好后），并按 `.env.example` 把
   `R2_PUBLIC_URL / R2_ACCOUNT_ID / R2_API_TOKEN` 填好。
3. **建 Supabase 项目**：`supabase.com → New Project`，在 SQL Editor 执行 `supabase/schema.sql`，
   把 anon key / service role key 填入 Secrets（service role 仅服务端）。
4. **建 Stripe 收款**：复制 `sk_live_` 与 `whsec_`；创建 Webhook `https://weacond.com/api/checkout/webhook`
   （事件 `checkout.session.completed`、`invoice.payment_failed`）。
5. **在 GitHub 仓库 Settings → Secrets and variables** 设置：`R2_*`、`SUPABASE_*`、`STRIPE_*`、
   `ALPHA_VANTAGE_API_KEY`、`FREDSERIESKEY`、`NEXT_PUBLIC_SITE_URL=https://weacond.com`。
   然后 `git push` → CI 自动发布 + 同步 R2。

> 法律主体注册、数据源商用授权可与上面并行，属“上线前必做”，非“本周硬卡点”。

---

## 7. 路线图（现实版 · 个人/小团队）

> 你原手册的“16–20 人 / 65k–110k USD 月成本 / 1 亿美金估值”是**终局愿景**，不是当下。
> 当下你是 1 人在 MacBook M5 Pro 上开发。好消息是：**手册里 Phase 1/2 的多数功能你已经做完了。**

- **Phase 0（本周）**：解锁卖书（R2 + 密钥 + 法律主体）。→ 立刻有现金流。
- **Phase 1（0–2 月）**：MVP 上线 = 信号 + 公允价值(阶段A) + 仪表盘 + 3 天任务 + Stripe/本地支付 + 客服工单。
- **Phase 2（2–4 月）**：黑天鹅（✅已做）+ API Sandbox + 自动任务发放 + 至少 1 份付费数据源。
- **Phase 3（4–8 月）**：回测/模拟盘（✅已做）+ 策略市场初版（上架/审核/分成）。
- **Phase 4（8–12 月）**：券商复制交易 + 实时 WebSocket + 企业 API（**需牌照评估**）。
- **Phase 5（12–18 月）**：多语、白标、税务导出、国际化 SaaS。

**“不可或缺”护城河（你的终局）**：数据积累（历史回测+实时）+ 品牌信任（公开长期绩效单）
+ 平台生态（策略市场 + API 授权）。优先级：先 B 端 API 授权（杠杆最大），再生态。

---

## 8. 风险与坑

- **R2 绑定未恢复**：桶没建好前，`wrangler.toml` 保持注释，否则 `/api/*` 会 500（已知现象，已在注释说明）。
- **付费全文泄漏**：`checkLeak.mjs` + CI 熔断会阻断把全文/PDF 放进 `public/`。正文只在 `private/` 与私有 R2 桶。
- **模型许可证**：务必只上架 Apache-2.0/MIT；保留 LICENSE，避免侵权诉讼。
- **数据源商用**：免费额度（如 Alpha Vantage 5 次/分）与商用条款需核对，商用要采购授权。
- **复制交易/托管**：未做牌照前**绝不**上线；这是 Route C。
- **本地 AI 降级**：无 WebGPU 时走云端（需 `OPENAI_API_KEY`），不配则返回占位，属预期。

---

## 9. 参考链接

- Cloudflare Pages + Next.js：https://developers.cloudflare.com/pages/framework-guides/nextjs/
- R2 定价/出站免费：https://developers.cloudflare.com/r2/pricing/
- Vercel ToS（Hobby 非商用）：https://vercel.com/legal/terms
- Stripe Webhooks：https://stripe.com/docs/webhooks
- Supabase RLS：https://supabase.com/docs/guides/database/postgres/row-level-security

---

## 附录 A：书放在哪（速查）

共 **25 本**，每本**中英双语**（英文=默认 `.md` 无后缀；中文=`.cn.md` / `.cn.pdf`）。

| 位置 | 内容 | 文件数 | 上哪个 R2 桶 |
|---|---|---|---|
| `private/ebooks/content/` | 全书正文（`.md` + `.cn.md`） | 50 | 私有桶 `weacond-private`（key `content/{slug}(.cn).md`） |
| `private/ebooks/files/` | 可下载 PDF（`.pdf` + `.cn.pdf`） | 50 | 私有桶 `weacond-private`（key `files/{slug}(.cn).pdf`） |
| `public/ebooks/preview/` | 第 1 章预览（公网可读） | 50 | 公开桶 `weacond-public`（key `preview/{slug}(.cn).md`） |
| `public/ebooks/index.json` | 目录（slug/中英标题/价格/类别） | 1 | 公开桶 `weacond-public`（key `index.json`） |

- 目录/编目源 = `public/ebooks/index.json`；定价读自 `lib/stripe.js`；消费方 `pages/ebooks/[slug].js`、`pages/api/ebook-content.js`、`pages/api/checkout*.js`。
- R2 客户端 = `lib/r2.js`（公开 `fetchEbookIndex`/`fetchEbookContent`；私有 `presignPrivate`/`fetchPrivateContent`，走 `R2_ACCOUNT_ID`+`R2_API_TOKEN` 的 REST API）。
- 生成/上传：`node scripts/genEbooks.mjs`（补占位内容，幂等）、`node scripts/uploadR2.mjs`（传 R2，先 `--dry`）。
- 守卫：`scripts/checkLeak.mjs`（build 前）+ CI 熔断，确保付费全文绝不进 `public/`。

## 附录 B：本次新增/改动文件

| 文件 | 作用 |
|---|---|
| `PLAN.md`（本文件） | 单一事实来源：平台结论/架构/功能→平台→代码→法律/路线图/风险 |
| `scripts/enableR2.mjs` | 一条命令幂等建双桶 + 开公共访问；`--dry` 预演、`--check` 只读自检（可挂 CI） |
| `wrangler.toml` | R2 绑定改为「安全恢复模板」（保持注释，含前置步骤；桶不存在则不取消以免破坏部署） |
| `docs/pricing-standalone.html` | 可打印/转 PDF：三档定价 + CTA + 7 天邮件序列 + SLA + 合规底线（无外部依赖） |
| `package.json` | 新增 `enable:r2` 与 `check:r2` 脚本 |

> 验证状态：`node --check` 通过、`npm run check:r2` 在缺密钥时给清晰提示并退出 1、
> `--dry` 正常、`checkLeak` 通过、`npm test` 401/401 全绿。应用代码未改动，仅新增脚本/文档/配置。

---

## 附录 C：本批次开发增量（4 项全做）

| 项 | 结论 | 验证 |
|---|---|---|
| ① 宏观接 FRED | **已存在**：`pages/macro.js` 的 `loadFred()`/`loadYieldCurve()` 已拉 `/api/marketdata?fred=…`，无 key 时诚实回退演示值。无需改动。 | build 通过 |
| ② 新增指标 | 新增 **CMF（Chaikin 资金流）** 指标 + `cmf` 资金流策略（momentum 类），进 `STRATEGY_REGISTRY`，回测/对比 UI 自动可用。 | 2 个新测试 |
| ③ OAuth 登录 | `/api/auth` 增 `oauth` action（provider 白名单 + 优雅降级）+ `pages/login.js` 增第三方登录按钮（`NEXT_PUBLIC_OAUTH_PROVIDERS` 控制，未配则不渲染）。 | 1 个新测试 + build |
| ④ CI R2 门禁 | `deploy.yml` 增 `r2-gate` job（`enableR2 --check`）：未配密钥自动跳过、配好即强制；`deploy-worker` 依赖它。 | YAML 校验通过 |

> 本批次后：`npm test` **404/404** 全绿；`next build` 退出 0（`/login`、`/macro`、`/pricing` 等全部编译通过）。
> 仍待你提供密钥（提供即自动生效，无需改代码）：
> - **FRED**：`FREDSERIESKEY`（或 `ALPHA_VANTAGE_API_KEY`）→ 宏观页出真实利率/通胀/就业/信用利差。
> - **OAuth**：在 Supabase Dashboard 配好 provider 的 client 凭证，并设 `NEXT_PUBLIC_OAUTH_PROVIDERS`（如 `google,github`）→ 登录页出现第三方登录按钮。
> - **R2**：`R2_API_TOKEN` + `R2_ACCOUNT_ID` → `npm run enable:r2` 建桶，CI `r2-gate` 变强制门禁。
>
> 追加：① `/ebooks` 落地页（已存在：R2 公开桶 + 本地 `index.json` 兜底 + 已购校验）；
> ② 新增 `pages/auth/callback.js` 闭环 OAuth（supabase 自动换 session，未配则回登录页，
> 8s 兜底）；③ CMF 作为**可选第 5 票**纳入 `signalConsensus`/`signalConsensusSeries`
> （`opts.cmf`，默认 4 票行为完全不变，零回归）。测试 **406/406** 全绿，`next build` 退出 0。
---

## 附录 D：定位转向（2026-12-09 · 详见 docs/FUTURE_DIRECTION.md）

Wave 11 完成后经三轮市场调研确定方向转向：从「AI+量化+教育三合一」转向
**「可验证的期权收入平台」**——每条荐势都带公开、防篡改、包含亏损的绩效记录。
定位依据、市场证据、砍掉清单、KPI 见 `docs/FUTURE_DIRECTION.md`；
**本文件仍是唯一事实来源**，本附录只调整优先级：

1. **公开账本线提为第一优先**：Phase A 信号账本地基（`lib/signalLedger.js`，本批已落地）→
   Phase B 发行/结算管道（受 Supabase 密钥 + 期权数据源决策门禁）→ Phase C 公开账本页。
2. **§7 Step 6「B 端 API」降为最后（Phase G）**：没有验证账本的 API 卖不动；账本成熟是 API 可售的前提。
3. **砍掉清单**（不再投入，已有代码保留不删）：筛选器军备竞赛 / 电子书作为收入线 /
   指标数量作为卖点 / 策略市场（暂停）/ 企业版（暂停）。

## 附录 E：波十三增量 — Phase D 诚实契约页（2026-12-09）

FUTURE_DIRECTION Phase D 落地（无阻塞项，与 B/C 并行线）：

1. **规则单一事实源**：`lib/complianceRules.js`（新建）——合规禁则表 COMPLIANCE_RULES
   （7 条，含 banned/honest 双语文案字段）+ 扫描器 scanSourceLines + 豁免机制
   （NEGATION/isExempt/COMMENT_LINE/okIf）全部抽出；`tests/complianceCopy.guard.test.mjs`
   重构为 import 同一份实现，行为不变。
2. **自我豁免窄道**：规则文件内 COMPLIANCE-RULES-BEGIN/END 标记区的禁词字面量是审查
   对象本身（meta 内容），豁免仅限该文件该标记区；守卫测试三测双侧锁死（区内豁免/
   他文件伪装不豁免/区外照常抓）。
3. **公开页 `/contract`**（`pages/contract.js`）：从 lib 渲染禁则清单（禁止说 → 诚实
   替代）、机器审查机制、诚实边界自陈（行级启发式局限/豁免机制/审查半径之外），
   双语 + SeoHead + FaqLd + 面包屑。页面源码不含任何禁词字面量与手抄规则。
4. **守卫**：`tests/contractPage.guard.test.mjs`（4 测）锁单一事实源、全量渲染无截断、
   CORE_ROUTES/sitemap.xml/Footer 注册、内链真实、局限自陈在场。
5. **注册**：`lib/sitemap.js` CORE_ROUTES += /contract（public/sitemap.xml 已再生成，
   127 条 URL）；Footer 法律列 += 诚实契约入口。
6. **验证**：npm test 3175/3175 · lint EXIT 0 · next build EXIT 0（/contract 静态预渲染）。

## 附录 F：波十三加固批 — FaqLd 全站修复 + 渲染层冒烟 + 信任页闭环（2026-12-10）

附录 E 同日续作（不新增阶段，加固 Phase D 落地的验证深度与链接闭环）：

1. **FaqLd 全站 bug 修复**：旧实现把 `dangerouslySetInnerHTML` 直接传给 `<Head>`
   组件（React 组件不消费该 prop），FAQPage JSON-LD 全站静默丢失——contract/verify
   等 10+ 个用 FaqLd 的页面预渲染 HTML 中 FAQ 结构化数据为零（实测确认）。改为
   StructuredData 同款正确模式（Head 内真实 `<script>` 子节点），修复后 FAQPage
   序列化进静态 HTML（Google 静态抓取可见，不再依赖客户端注水）。源码层防回归锁：
   contractRender.smoke「FaqLd 修复锁」（无条件跑）。
2. **渲染层冒烟**（`tests/contractRender.smoke.test.mjs`，4 测）：读 `.next` 预渲染
   产物断言 7 条规则全量入 HTML、禁语字面量只以 line-through 审查样本形态出现
   （精确 span 匹配——禁语会在依据文字中被多次引用，首现+窗口定位不可靠）、
   FAQPage/Question 入 HTML、结构件齐全。产物缺失/旧于源码时显式 skip（打印原因，
   非静默）；FaqLd 锁不依赖产物恒跑。
3. **信任页闭环**：/verify 交叉链接区 += /contract pill（zh/en 字典键对称）；
   /terms 的 legalContent `compliance` 章节 += 数据驱动链接；/privacy 页底 +=
   「相关页面」互链行（/terms + /contract）。contractPage.guard 测试③扩展 ⑥ 断言
   （三处来路 + verify 双字典键 + terms 章节 link）。
4. **R2 构建噪声清零**：`fetchEbookIndex` 失败原每调用点打一条 error（构建 27 条）；
   模块级去重实测无效（Next 按页独立打包，标志跨 bundle 不共享，只能 27→16），
   改为完全静默降级——返回 [] 契约不变，调用方（pages/ebooks.js）保留单条
   fallback 日志作为唯一降级信号。构建日志噪声 27→0。
5. **冒烟清单**：`SMOKE_ROUTES` += /contract、/verify（均静态页恒 200；/verify
   本就在 CORE_ROUTES/sitemap.xml，属补冒烟清单遗漏，非新注册）。
6. **验证**：npm test 3179/3179（0 skipped——渲染冒烟真实执行）· lint EXIT 0 ·
   next build EXIT 0（R2 噪声 0 条，FAQPage 入 contract/verify 静态 HTML）。

## 附录 G：波十三加固批 II — JSON-LD 全站覆盖守卫（2026-12-10）

附录 F 同日续作（FaqLd 修复的系统化收口）：

1. **全站确认**：24 个 `<FaqLd>` 页面的预渲染 HTML 全部含 FAQPage（修复无漏网）。
2. **`tests/jsonLdCoverage.render.test.mjs`**（2 测）：① 泛化覆盖——遍历 pages/
   动态发现 FaqLd 页面并断言其 HTML 含 FAQPage+Question（新页面漏注/回归即现形，
   不再是手工 grep）；② 转义一致性锁——CalcLd/putseller 的 ld+json 序列化必须
   '<' 转义 + 全站扫描未来新增裸 JSON.stringify→ld+json 调用点。
3. **转义补洞**：`components/CalcLd.js`、`pages/putseller.js` 两处裸 stringify 补
   `.replace(/</g,"\\u003c")`（防 `</script>` 闭合注入；weacond-vs/mcp 经 toScript
   已转义，_app 防闪烁脚本为常量字符串，均无需改）。
4. **变异测试**：篡改 verify.html（FAQPage→FAQZZZ）→ 守卫如实变红；重建 → 变绿。
   首轮变异 FAQPagex 因子串包含未触发——测量本身经一轮 debug 后才可信。
5. **验证**：npm test **3181/3181**（0 skipped）· lint EXIT 0 · build EXIT 0。

## 附录 H：第四轮市场调研与 AI 代理分发支柱（2026-12-10）

依据 `docs/MARKET_RESEARCH_2026-12.md`（四线并行检索：竞品/验证类玩家/AI 代理生态/需求侧）。
定位句与三支柱不变，增量如下：

1. **新支柱④「AI 代理优先分发」**：MCP 工具一年 5k→177k（AISI）、券商 MCP 开战
   （Robinhood/IBKR/Webull 等）、Yahoo AI 引用流量单月翻倍（BrightEdge）、AI 中介搜索
   利好小站（HKU/SSRN）。落地第一项：`public/llms.txt`（站点 AI 自述入口）+
   `public/robots.txt` 对 `/api/mcp` 开 Allow 例外 + `tests/llmsTxt.guard.test.mjs`
   （4 测：关键入口在场/站内链接无死链/robots 例外顺序/文案过 COMPLIANCE_RULES 禁语审查）。
2. **账本紧迫性上调**：验证类玩家跨垂直复制（ChainRated/Trading365/Koryu/Kinfo/Collective2），
   期权垂直空交集仍在但窗口收窄——Phase B（Supabase+期权数据源）仍是唯一硬门禁且更急。
3. **定价参考**：Trading365「免费层延迟 6h / 会员即时」→ PutSeller 免费层可考虑延迟账本快照。
4. **新内容角度**：「DIY 期权收入 vs 备兑 ETF」（$192.2B ETF 赛道 + 散户期权份额 33% 新高
   + 2026-06 保证金新规；protail 人群）——纯内容无门禁，可立即做。
5. 后续无门禁动作：MCP 端点注册公开目录（Smithery/mcp.so/awesome-mcp）；账本机器可读 API 随 Phase C。

## 附录 I：信号账本防篡改哈希链（2026-12-10，波十四）

网站核心 =「公开可验证的信号账本」。Phase A（`lib/signalLedger.js`）解决单条记录的
归一/结算/指纹；本波补上**账本级防篡改**——`lib/ledgerChain.js` 把整本账链接成哈希链，
落地调研（`docs/MARKET_RESEARCH_2026-12.md` §2）里 Koryu/ChainRated 的「hash chain
certified history / attested ledger」可信模型，是蓝图「不可证伪的权威」与 Phase C 公开
账本页的核心地基。

1. **链结构**：`chainHash_i = SHA256({v, prev: chainHash_{i-1}, fp, at, seq})`；创世哈希
   `CHAIN_GENESIS` 确定性派生自版本戳 `CHAIN_VERSION`（跨运行可复现、自带规则版本语义）。
   `seq` 入链 → 重排同值条目也逃不过；输入顺序 = 记录顺序，重排即篡改。
2. **诚实不变量**（测试逐条守卫）：① 链提交到「发行快照指纹」，outcome 是事后结算不入链
   ——**补结算绝不崩链**（有专测）；② 坏条目 → `incomplete` + `head=null`，绝不用占位哈希
   假装续链；③ 无锚点 → `undetermined`（无锚点无法证明整本账未被整体替换，绝不谎称 verified）；
   ④ demo 条目照常入链（链承诺记录序列完整性，剔除 demo 会制造链缺口）。
3. **API**：`buildChain(entries)` / `verifyChain(entries, reportedHead)`（三态 + 逐条指纹自洽
   计数）/ `verifyChainLinks(storedLinks, reportedHead)`（逐条断点定位 `brokenAt`）/
   `chainHashFor` / `chainLinkPayload`（透明审计）。复用 `lib/backtest.js` 指纹与
   `publicLedger.LEDGER_STATUS`，单一事实源。纯函数、SSR/Edge 安全、零外部依赖。
4. **变异验证（怀疑测量本身）**：① `headMatches` 恒真变异 → 6 测红；② 去掉 `prev` 链式依赖
   变异 → 「修改**中间**条目」测红（该测专门守卫 prev 的独特价值——改尾条目无 prev 也能
   靠内容变检测，改中间条目必须靠 prev 传递）。两轮变异先红后绿，证明测试真有效。
5. **结构守卫抓出真 bug**：新测试文件曾因 genesis 测试缺 `});` 被 `testFileStructure.guard`
   的 acorn AST 扫描判为「嵌套 test 吞并」（Node 24 本地全绿假象 / Node 20 cancelledByParent
   教训）——补闭合 + 删文件尾孤立 `});` 后守卫转绿。守卫机制本身经实战验证有效。
6. **验证**：`tests/ledgerChain.test.mjs` **24/24**（篡改检测：改内容/改中间/删/重排/插/
   追加/补结算/坏条目/存储链接断点）· 结构守卫 1/1 · `npm test` **3209/3209**（0 skipped）·
   lint EXIT 0 · build EXIT 0。
7. **后续**：Phase C 公开账本页直接复用本模块（建链→发布 head 锚点→页面重验 + 断点展示）；
   锚点的「对外发布渠道」（git 提交/博客/推文）随 Phase B 数据管道确定。

## 附录 J — Phase B 数据层落地（2026-12-10）：schema + 结算管道 + 数据源选型

**交付**（详见 `docs/PHASEB_PLAN.md`）：
1. `supabase/signal_ledger.sql`：`signal_ledger`（append-only 账本：条目侧 18 列与
   `LEDGER_ROW_COLUMNS` 一一对应；`issued_at` 存 text 保 round-trip 逐字符保真；**发行不可变
   trigger**——update 只许动 outcome/outcome_invalid/settled_at/settle_meta/updated_at；
   RLS 公开读 + 零 anon 写策略）+ `ledger_chain_anchors`（链头锚点登记：head 64-hex +
   channel 枚举 + anchor_ref 外链，Phase C 发布渠道的数据面）。
2. `lib/ledgerStore.js`（纯函数优先 + client 注入 + fail-closed）：`entryToRow`/`rowToEntry`
   （复用 normalizeSignalEntry 单一事实源，PG numeric 字符串容错）、`scoreOutcome`
   （判定顺序 already_settled > stop > target > horizon > open；**亏损优先**：倒挂阈值双触记
   stop；坏价/坏时刻一律显式 reason，绝不猜）、`planSettlement`（批量分桶 settled/open/
   noPrice/invalid/error 互斥）、`loadOpenEntries`/`writeOutcome`（no_client 降级；回写载荷列
   = trigger 白名单）。
3. `pages/api/cron/settle-ledger.js`：结算 cron（edge + toEdge + cronGuard；恒 200 不 500；
   未配密钥 inert 降级）。取价只用 `fetchRealCandlesStrict`（AV → yfinance 兜底，**绝不用
   mock 价结算**；取不到价进 no_price 桶顺延）；settle_meta 按符号落真实来源 + priceMode:"strict"。
4. **数据源选型结论**（2026-12 调研，PHASEB_PLAN §1）：结算只需标的现价 → **零新增成本**
   （AV 免费层 25 req/day 够用）；期权链 API（Massive/原 Polygon $29+m、EODHD $39.99、
   Intrinio $150+）推迟到 Phase C 需要合约级展示时再决策；实时报价永远不买。

**测试与变异审查**：
- `tests/ledgerStore.test.mjs` **34/34** + `tests/signalLedgerSchema.test.mjs` **11/11**
  （SQL↔代码**双向**列比对；trigger 白名单逐列覆盖检查——新增列漏锁即红）。
- 三轮变异全部被捕获：① issued_at text→timestamptz（红）② trigger 摘掉 direction 锁（红）
  ③ 删 already_settled 幂等保护（红）；还原后 45/45 复绿、MUTANT 零残留。
  教训：变异 ③ 的 `git checkout` 还原对**未跟踪新文件**静默失效（MUTANT 一度残留）——
  新文件变异审查必须用编辑器显式还原并 grep 复核。
- fixture 语义纠错：BASE 曾按「short-premium 口径」（target<stop）配 long 方向条目，
  暴露测试自身 fixture 错误——权利金语义以 gradeSignal 的 dir 口径为准（long premium：
  stop 在下/target 在上；short premium 镜像）。

**验证**：`npm test` **3255/3255**（0 fail 0 skipped；基线 3210 + 本波 45）· `npm run lint`
EXIT 0 · `next build` EXIT 0（`/api/cron/settle-ledger` 进 edge 出包）。

**门禁（用户决策）**：Supabase 密钥 + SQL 执行；cron 部署（LEDGER_SETTLE_CRON_SECRET）；
集成验收「发行→结算→汇总」。Phase C 页面复用 buildChain/verifyChain + anchors 表。

## 附录 K：波十六 — 信号发行端点 + 路由层守卫（2026-12-10）

**交付**：
1. `pages/api/admin/issue-signal.js`：发行端点（Phase B 写路径补齐）。**触发方式定案 =
   admin 手动发行**（与 ledger_chain_anchors 的 manual 渠道口径一致；市场策略自动同步为后续
   增量）。守护顺序：405 → 429（ADMIN_ISSUE_RATE_LIMIT_PER_MIN，默认 10/min）→ 401
   （ADMIN_EMAILS 白名单 fail-closed）→ 422（outcome 拒收 / bad_entry）→ 409（同指纹查重，
   查重不可用则放行续发——append-only 里重复可见）→ 200 dry-run（未配密钥，applied:false
   绝不谎报成功）→ insert → 502（写失败）。指纹/id 由服务端定（客户端传入一律不采信；
   insert 载荷剔除 null id，防显式 NULL 撞 gen_random_uuid 默认值）。GET = 列账本
   （seq 倒序 ≤500）+ rowToEntry 归一 + 坏行计数 + summarizeSignalLedger 汇总（Phase C 数据面同构）。
2. `tests/adminIssueSignal.test.mjs` **14 例** + `tests/cronSettleLedger.test.mjs` **8 例**：
   路由层契约守卫（上波自曝短板 #2 补齐）。边界披露：settle 路由的**取价路径**不入路由测试
   （fetchRealCandlesStrict 触真实网络）——打分/规划由 ledgerStore 纯函数测试全覆盖，路由测试
   只测守卫与降级（405/401/422/409/502/inert/坏行/恒 200）。
3. 文档：PHASEB_PLAN §0 交付清单 / §2 发行管道细化 / §4 新增不变量 **#6 EOD 结算局限**
   （上波自曝短板 #3 补记：日内触点漏判 + exitPrice=cron 时刻收盘价而非真实触点价，方向保守、
   不回填粉饰）与 **#7 发行永远 open** / §5 验收更新；FUTURE_DIRECTION Phase B 状态行。

**变异审查（4 变异）**：① null id 不剔除 → 红 ✓ ② 删「客户端指纹 delete」行 → **0 红 =
等价变异体**（后续 `input.fingerprint = fingerprint` 无条件覆盖才是真防线——如实披露，不硬算
捕获）②b 禁用指纹覆盖行 → 红 ✓×2 ③ 移除 outcome 守卫 → 红 ✓；还原后 14/14 复绿、diff
IDENTICAL、MUTANT 零残留。教训：等价变异体要先判「是否改变行为」再评估测试职责。

**验证（真实 EXIT，非管道尾）**：`npm test` **3278/3278**（0 fail 0 skipped；= 3255 基线 +
本波路由测试 22 + apiErrorLeak 守卫**按路由文件逐个生成 test** 对新端点 +1——差 1 已查明，
非回归）· `npm run lint` EXIT 0 · `next build` EXIT 0（`/api/admin/issue-signal` 进 edge 出包
88.9 kB）。

**剩余（硬门禁，用户决策）**：Supabase 密钥 + SQL 执行；cron 部署（LEDGER_SETTLE_CRON_SECRET）；
集成验收「POST 发行 → cron 结算 → GET 汇总」。下一步链式项：Phase C 公开账本页（复用
buildChain/verifyChain/verifyChainLinks + anchors 表 + GET 数据面）。

## 附录 L：波十七 — Phase C 公开账本页（数据面端点 + /track-record）（2026-12-10）

附录 K「下一步链式项」的同日执行：Phase C 代码层落地（不新增阶段）。

1. **数据面**：`pages/api/public/ledger.js`（GET only，edge runtime）——anon client（RLS 公开读，
   绝不 service_role 上公开路径）；IP 限流（`PUBLIC_LEDGER_RATE_LIMIT_PER_MIN` 默认 60/min）；
   seq 升序 ≤1000 条；响应 `{ entries（rowToEntry 归一 + gradeSignal 评级）, summary, chain,
   anchor（最新一条）, verification（verifyChain 三态）, invalidRows }`；未配 Supabase → 200
   `dev:true` 冷启动（genesis 链头 + undetermined——「账本年龄 0 天」即叙事，绝不谎称有数据）；
   查询 error/throw → 502 `db_error`（errorEnvelope，恒不 500、细节不外泄）。坏行不入链但计数可见。
2. **页面**：`pages/track-record.js`——含亏损列表、R 倍数/收益率（returnPct 百分数口径，无二次缩放）、
   demo 标注、指纹截断 + `/verify` 重验入口、链头锚点展示、**浏览器独立重验**（页面不信 API 的
   verification——用 ledgerChain 纯函数从 entries 重算 head 再与锚点比对，三态诚实呈现）。
   注册 `CORE_ROUTES`（priority 0.7/weekly）+ sitemap 重生成（128 条 URL）。
3. **测试**：`tests/publicLedgerApi.test.mjs`（8 例：405/冷启动/正常读+链头确定性/坏行计数/
   锚点 verified 与 mismatch/无锚点 undetermined/502 双路径/本地重验一致）+
   `tests/trackRecordPage.guard.test.mjs`（5 例：buildChain/verifyChain 真实调用、数据源消费、
   冷启动叙事与 /verify 入口双语、无 console、CORE_ROUTES+sitemap 实存、zh/en 键对称）。

**变异审查（4 变异，全红）**：① 冷启动 `dev:true→false` → 红 ✓ ② 删 `invalidRows++` → 红 ✓
③ 移除 `ledgerRes.error` 守卫 → 红 ✓ ④ 页面改信 API verification（删本地 verifyChain 调用）→ 红 ✓；
还原后 13/13 复绿、diff IDENTICAL、MUTANT 零残留。无等价变异体（本波 4/4 全捕获）。

**验证（真实 EXIT，非管道尾）**：`npm test` **3292/3292**（0 fail 0 skipped；= 3278 上波基线 +
本波 13 + apiErrorLeak 守卫按路由文件生成对新端点 +1——差 1 同波十六口径，非回归）·
`npm run lint` EXIT 0 · `next build` EXIT 0（`/track-record` 静态出包 6 kB；
`/api/public/ledger` edge 88.9 kB）。

**剩余（硬门禁，用户决策）**：Supabase 密钥 + SQL 执行（含 anchors 表写入渠道）；集成验收
「发行 → 锚点 → 公开页 verified」。未做（如实披露）：校准图、dataMode 图例、verifyChainLinks
逐条断点展示——账本非空后有意义时再补。

---

## 附录 M：波十八 — Phase E 落地页重定位 + 信任脊柱 + 商业方案（2026-12-10）

**交付**：
- 叙事退役：`pages/index.js` / `pages/about.js` / `lib/jsonLd.js` 清除「三位一体 / 策略市场 /
  strategy marketplace / trinity」；hero/title/OG/twitter/FAQ 换为 §0 定位句
  「可验证的期权收入平台：我们不承诺收益，我们出示记录」（中英双语）。
- 信任脊柱：首页 hero 信任行 + footerNav/footerLegal 直达 `/track-record` `/verify` `/contract`；
  `components/Navbar.js` 增 trackRecord/verify 导航项（双语标签，trackRecord 进 MENU_PRIMARY，
  共 9 项 ≤ 7±2）；`components/Footer.js` navLinks 增公开账本/公开验证；`public/llms.txt` 增
  track-record 条目。
- `docs/BUSINESS_PLAN.md`：商业方案 + 风险清单 R1–R4 + R4 发行预注册清单（用户侧一次性待办）。
- 新守卫 `tests/homePositioning.guard.test.mjs`：定位句在场 / 叙事退役零命中 / 信任脊柱链接 /
  双语标签 / llms 条目 / 无 console，六测锁死。

**验证**：npm test / npm run lint / npx next build 全绿（退出码见波十八报告）；
变异复查：删定位句、删信任链接各做一次，守卫必红后恢复。

**剩余（硬门禁，用户决策）**：Supabase 密钥 + SQL 执行 + cron 部署 + 法务主体
（清单见 `docs/BUSINESS_PLAN.md` §6）。

---

## 附录 N：波十九 — 付费权益兑现审计（2026-12-10）

**触发**：用户问「哪些是没用的」→ 盘点发现定价页存在空头发票权益（承诺未实现的功能 =
违背 `/contract` 诚实契约，且 ProQuant 是 $149/月付费档）。

**审计**：5 档 × 29 项权益（zh/en 双语清单）逐条 grep 全站实体（pages/ lib/ pages/api/），
结论全表见 `docs/PROMISE_AUDIT.md`。结果：22 ✅ / 4 ⚠️（演示或路线图，均已诚实标注）/ 3 ❌ 空头发票。

**三处空头发票修复**：
1. Free「社区访问」/ ProQuant「VIP社群」——全站无社区实体。Free 改「全量工具库」
   （98 工具真实存在，`lib/toolsIndex.js`）；ProQuant 移除该项（7→6 条）。
2. Enterprise「复制交易」——与 `lib/legalContent.js` 第 11 条金融合规「复制交易功能在
   上线前须完成牌照申请」自相矛盾（自己条款说没牌照，定价页却当卖点卖）。zh/en 移除。
3. PutSeller「导出表格」——全站零导出代码。**不删权益，兑现之**：新 `lib/signalExport.js`
   （`buildSignalsCsv` 纯函数 + `downloadCsv` 浏览器下载；dataMode 写进 CSV 每行，
   示例数据绝不冒充实时）+ `/signals` 页导出按钮（中英双语 + 诚实提示文案）。

**SLA 绑定**：「VIP ≤5 分钟」悬空引用（引用不存在的 VIP 档）3 文件 8 处
（`pages/contact.js` ×4、`lib/supportConsole.js` ×2、`lib/supportTicket.js` ×2）
全部改为真实档位 ProQuant，语义不变（优先客服）。已验证全站无 `vip` 档位逻辑，改名纯动文案。

**新守卫/测试**：`tests/pricingPromises.guard.test.mjs`（空头发票文案零命中 / SLA 无悬空
VIP / zh-en 条数对等 / 条数基线 free 4·proquant 6·enterprise 5，四锁）；
`tests/signalExport.test.mjs`（CSV 纯函数单测：表头 / 行数 / RFC4180 转义 / dataMode
fail-safe / 空数组 / 无 BOM / SSR 安全）。

**验证**：npm test / npm run lint / npx next build 全绿（退出码见波十九报告）；
变异复查：向 proquant 清单重新插回「VIP社群」一次，守卫必红后恢复。

**遗留决策（已按默认执行，可随时改）**：导出按钮无付费门禁（/signals 数据本公开，
导出的是「看得见的东西」）；若要成为 PutSeller 独占需登录态校验（依赖用户侧 Supabase 密钥）。

**剩余（硬门禁，用户决策）**：同波十八不变——Supabase 密钥 + SQL 执行 + cron 部署 + 法务主体。

## 波二十（2026-12-10）· 数据源深审 + 移动端基本功

**A. performance/paper 数据源深审**（复核波十九 ✅ 列遗留项，结论入档 `docs/PROMISE_AUDIT.md`）：
`/performance` 是用户自有数据真实计算（本地券商 CSV 导入、不联网不入库，预设明示教学示例）；
`/paper` 虚拟资金 + demo/live 双态注记，结构诚实。修复一处错误归因：演示价注记
「未配置 API key」→「实时行情不可用」（拉取失败也可能是网络问题，不得误导）。
`/compare` 与 `/weacond-vs` 查明为两页各正其职（回测对比工具 vs GEO 定位页），非遗留。

**B. 移动端 QA + 导航位裁剪**：① 全站 viewport meta 缺失（移动端响应式地基，断点全失效）——
`_document.js` 全局修复；② Navbar 常驻「我的策略」按钮移除（策略市场演示期 + 登录未接通
= 死胡同漏斗；owned 页保留，鉴权上线后重估）；③ 定宽/表格溢出扫描通过（仅 2 处 min-w
且配 flex-1，表格均有 overflow-x-auto）。

**新守卫**：`tests/mobileNav.guard.test.mjs` 三锁（viewport 存在 / Navbar 无 myStrategies /
演示价注记中性归因 + zh-en 对等）。

**验证**：npm test / npm run lint / npx next build 全绿（退出码见波二十报告）；
变异复查：删 viewport / 加回 myStrategies / 还原演示价旧文案，逐一验红后恢复。

**剩余（硬门禁，用户决策）**：同波十八/十九不变——Supabase 密钥 + SQL 执行 + cron 部署 + 法务主体。

## 波二十补遗（2026-12-10）· 业主身份确认 = 马来西亚（修正法务/收款/部署推荐）

**用户确认：业主为马来西亚籍。** 此为用户指令要求入档的关键事实；以下三条优先于本文档旧段落与历史报告中的相关表述。

1. **收款：Stripe Malaysia 官方支持，无需绕道。** Stripe MY（BNM 注册表在列）：本地卡/FPX 3% + RM1.00，国际卡 +1%（≈4% + RM1.00），货币转换 +2%，Alipay 2.9% + RM1.00，GrabPay 3%，争议费 RM90，提现 T+7 至马来西亚银行账户。**现有 checkout 层（`lib/stripe.js` + webhook + purchases 表）就是标准 Stripe 集成 = 零改码，填密钥即用。** 此前「大陆个人 → Creem/Paddle MoR + 重写支付层」路线作废（那是针对大陆身份的绕道方案）。开户注意：若 Stripe MY 注册流程不接受个人身份，先注册 SSM Enterprise（独资，费用数百令吉级）再开；无论如何建议注册 SSM——正式经营身份、报税、银行开户核验都更顺。
2. **法务辖区 = 马来西亚证券委员会（SC），CMSA 2007 Schedule 2。** SC《Guidance Note on Provision of Investment Advice》：任何可能诱导买入/卖出/持有的推荐 = 「就证券提供建议」；**以收费订阅形式提供此类建议（fee-based subscription）直接落入持牌业务认定**；**免责声明本身不豁免持牌义务**。无牌经营罚则：最高 10 年监禁和/或 RM1000 万罚款。对本项目三个含义：① Route A（SaaS + 数据 + 教育）不变，卖工具/日志/计算器/教育内容不构成持牌活动 ✅；② **现有付费 signals/策略订阅（买卖点 + 收费）正中 SC「advising」要件——商业模式必须调整**（候选：signals 转免费教育内容做漏斗 / 付费只留纯工具与数据 / 定价前先取法律意见）；③ 大陆市场建议不变（不 targeted、不做人民币定价）。
3. **部署目标修正：Cloudflare Pages，不是 Vercel。** 本文档 §1 已核验 Vercel Hobby ToS 禁商用，代码已迁移 Cloudflare Pages（`wrangler.toml` + `scripts/enableR2.mjs` 在库）。历史报告中「部署到 Vercel」的说法一律以本条为准。R2 现状：`.env.local` 的 R2 密钥已填真值（桶名 + 公网 URL），下一步 `npm run check:r2` 确认两桶存在 → 取消 wrangler 桶绑定注释 → 电子书销售链路即通。

**业主待办（更新版）**：① Supabase 15 分钟（注册 → Singapore region → SQL Editor 跑 `supabase/` 下 7 个文件 → 回传 Project URL + anon + service_role 三密钥）；② Stripe MY 注册（stripe.com/my，备 IC/护照 + 本地银行账户；不接受个人则先 SSM）；③ Cloudflare Pages 连仓库 + 加 env（我备好清单）；④ 一个产品决策：信号订阅变现方式（默认建议：signals 转免费教育内容 + 付费只留工具，我随后调整定价页与文案）。

## 波二十一（2026-12-10）· 全案按业主地点（马来西亚）重新推导

复核方法：以「业主 = 马来西亚个人」为唯一输入，对每一环节从头重推；补遗第 1/2/3 条结论全部维持，新增税务、结算、Connect、PDPA 四块事实。

**A. 法律主体与税务（LHDN）**
- 主体默认路径：**SSM 独资（Enterprise）→ LHDN 营业所得税档（MyTax，开始营业 30 天内申报）→ Stripe MY 开户**。独资登记/续费费用为数十至数百令吉级（以 ssm.com.my 为准），一次解决开户、报税、银行核验三件事；Stripe 官网未明写个人能否注册，先 SSM 即消除该不确定性。
- 所得税：营业收入并入个人所得申报（Form B），累进 0–30%；课税所得 ≤ RM35k 因退税条款实际税负趋近 0（具体年度适用以 LHDN 为准）——起步阶段几乎不交税。
- e-Invoice（MyInvois）：LHDN 官方时间表页（2025-12-07 更新）：营业额 ≤ RM100 万豁免、RM100 万–500 万自 2026-01-01 起强制；另有第三方报道 2026-09-01 豁免线提至 RM300 万（Guideline v4.8，**待 LHDN 官网核实**）。Weacond 现营收 0 → **当前无需 e-Invoice**，但有收入第一天起保留完整账目（达标后需回溯）。
- 服务税：现全部销售面向海外客户 = 服务出口，一般不在马来西亚服务税范围；若未来向马来西亚居民收费，先问会计是否落入应税类别。

**B. 收款（Stripe MY）**
- 费率（官方定价页）：本地卡/FPX 3% + RM1.00；国际卡 +1%；货币转换 +2%；Alipay 2.9% + RM1.00；GrabPay 3%；争议费 RM90；提现 T+7。
- 结算：默认 MYR 至马来西亚银行账户；美元计价收款会被转换（+2%）。**推荐：USD 定价、接受 2% 转换成本**（最简单）；规模大后再看多币种结算/美元账户。
- 开户材料：SSM 注册证明 + IC（NRIC）+ 本地银行账户。**零改码**：`lib/stripe.js` + webhook + purchases 表即标准集成，填 `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` 即用。
- 策略市场 Connect：马来西亚可用（support.stripe.com 官方页），但**有跨境 application fee 限制**——马来平台不可对非马来 connected account 的交易抽平台费 → 市场功能上线时：要么只收马来卖家平台费，要么平台收入改走上架费/订阅费而非交易抽成。

**C. 法务（SC Malaysia / CMSA 2007 + 大陆 + PDPA）**
- SC Guidance Note：收费订阅形式提供买卖建议 = 持牌业务，免责声明不豁免，无牌罚则最高 10 年监禁 / RM1000 万。结论比补遗更硬：**信号/策略订阅不卖**（默认方案：signals 转免费教育漏斗，收费只留工具/数据/电子书 = Route A 纯粹形态）。此结论与用户所在地无关且对马来西亚居民最直接适用。
- 大陆市场：不 targeted、不做人民币定价（证监会口径与业主国籍无关，维持）。
- PDPA 2010（含 2024 修正）：隐私政策已有；Supabase 新加坡区数据驻留可接受；未来若发生数据泄露注意修正案的通报义务。

**D. 基础设施（修正历史报告残留）**
- 部署 = **Cloudflare Pages**（Vercel Hobby ToS 禁商用，本文档 §1 已核验）；历史报告中一切「部署到 Vercel / Vercel cron」作废，cron 用 Cloudflare scheduled triggers（wrangler.toml）。
- Supabase Singapore region = 马来西亚直连延迟最优，标准 Postgres 可随时迁走。
- R2：桶名/公网 URL 真值，`CLOUDFLARE_ACCOUNT_ID`/`CLOUDFLARE_API_TOKEN` 仍是占位符（`npm run check:r2` EXIT=1 实测）→ 用户填两行 → bot 跑 check + 上传电子书 + 解锁 wrangler 绑定。

**E. 业主待办（最终版，按依赖排序）**
1. Supabase 15 分钟（注册 → Singapore → 7 个 SQL → 回传 3 密钥）【无依赖，立即可做】
2. SSM 独资注册（线上，通常当天~数日；数十至数百令吉）【无依赖】
3. Stripe MY 开户（SSM 证明 + IC + 银行账户）→ 回传 secret/webhook keys【依赖 2】
4. Cloudflare：Account ID + API Token 填 `.env.local` 16–17 行 → bot 接手 check:r2 + 电子书上传【无依赖】
5. LHDN MyTax 营业税务档（有收入后 30 天内；可与 2 同步办）【依赖 2】
6. 产品决策：信号变现改「免费教育内容 + 付费工具」【默认方案，用户无异议即按此执行定价页/文案改造】

**F. bot 侧（无门禁，可随时开工）**：refund 政策页；合规文案收口（educational 定位、不承诺收益、不卖建议口径，含定价页按决策 6 重构）；playwright e2e 冒烟（viewport + 汉堡菜单）。

---

## 波二十二（2026-12-10）：全站复检——法域默认改马来西亚 + /refund 退款政策页

**触发**：业主指令「网站重新检查多一次有没有问题，然后推进最新的网站」。

**复检结果（真实 EXIT 码）**
- 全量验证：`npm test` **3315/3315 全绿** · `npm run lint` EXIT=0 · `next build` EXIT=0（含新增 /refund 静态页）。
- 发现并修复 **2 个实质问题**：
  1. **默认适用法律法域仍是 Singapore/SIAC**（业主所在地未知时的 pre-launch 旧决策）。无新加坡主体而声称新加坡法管辖属不当陈述 → `lib/legalContent.js` 默认改为 **Malaysia / the courts of Malaysia**（独资主体走法院比 SIAC 仲裁经济；env `NEXT_PUBLIC_GOVERNING_LAW`/`NEXT_PUBLIC_JURISDICTION` 仍可覆盖，未来注册其他主体零改码）。
  2. **退款政策页缺失**（波二十一 F 项、Stripe 收款上线前置）→ 本轮补齐。

**改动（commit `f84e8dd`，6 文件 +285/−148，已 push origin/main）**
- `lib/legalContent.js`：法域默认 + 决策注释更新；新增 `REFUND_SECTIONS` 6 节（scope/request/processing/window/digital/chargeback，口径与 terms §4 一致：7 天无条件退款、年付首次及活动除外、平台侧 24 小时内处理、银行入账 5–10 工作日）+ `REFUND_META`；terms/privacy META 日期 → 2026-12；terms §4 增 → /refund 交叉链接。
- `pages/refund.js`：新页面（复用 terms.js 渲染模式，中英双语，SEO path=/refund）。
- `components/Footer.js`：中英「退款政策 / Refund Policy」链接。
- `lib/sitemap.js` + `public/sitemap.xml`：CORE_ROUTES += /refund；`npm run generate:sitemap` 重生成（首跑 TEST_EXIT=1 = 静态地图脱节守卫如期报警 → 重生成后全绿，守卫机制按设计工作）。
- `tests/legalContent.test.mjs`：管辖断言从旧弱断言（`includes("Singapore") || governingLaw` 恒真）升级为「条款渲染实际 governingLaw」（env 覆盖鲁棒）；新增 3 个退款守卫（双语完整性 / 关键要素 id / 页面+Footer+sitemap+交叉链接就位）。

**变异复查（铁律 5）**：从 `lib/sitemap.js` 移除 /refund 路由 → 新交叉链接守卫立即红（MUT_EXIT=1）→ 复原 → 绿（RESTORE_EXIT=0）。守卫真实有效。

**遗留（未做 + 原因）**
- 合规文案收口 / 定价页按决策 6 重构（signals 免费、付费仅工具+数据）：**商业模式变更，等业主一句话确认**，bot 不擅动。
- contactEmail 不一致：privacy §6 硬编码 `weacond@gmail.com` vs 默认 `privacy@weacond.com` → 等业主给真实域名邮箱后统一（不能猜）。
- playwright e2e 冒烟：无门禁，排队下一波。

**本节验证**：`git log --oneline -1` = f84e8dd（origin/main 同步）；`git status --short` 空；push 输出 `8d4bf15..f84e8dd main -> main` PUSH_EXIT=0。
---

## 波二十三（2026-12-10）：e2e 全套首跑——修陈旧文案断言 + 新增文案新鲜度守卫；VAPID 预生成；业主事实入档（≥18 岁 / 域名已购）

**触发**：业主确认两个事实——① 年满 18 岁 ② weacond.com 域名已购。结论：SSM 独资 + Stripe Malaysia 路径**完全可行**（无需家长/监护人主体备选）；域名成本 = 0，启动成本 ≈ 仅 SSM 注册费（数十令吉量级，以 ezBiz 结算页为准）。

**e2e 全套首跑（16 个 spec 文件，442 用例）**
- 首跑 **441/442**：唯一失败 = `e2e/notfound.spec.mjs` 期望首页 h1 为「让投资变得轻松」——该文案波十八已退役，现行定位句为「我们不承诺收益，我们出示记录」（pages/index.js，由 tests/homePositioning.guard.test.mjs 波十八守卫锁死，且 BUSINESS_PLAN/FUTURE_DIRECTION/MARKET_RESEARCH/llms.txt/jsonLd 五处同步）。e2e 一直无门禁 → 期望静默过期，首跑即暴露。
- 修 spec 期望 + 注释标明与守卫同源 → 单 spec 2/2（SPEC_EXIT=0），全套 **442/442**（E2E_FULL_EXIT=0，32.5s）。

**新增守卫（针对根因同类）**
- `tests/e2eCopyFreshness.guard.test.mjs`：notfound.spec 首页 h1 断言的期望串必须在 pages/index.js 源码中逐字在场——未来文案再改而 e2e 未同步 → 本守卫在 node --test 门禁内秒级红。局限（诚实声明）：只覆盖首页定位句这一处；其余 spec 锚定 id/aria-label 等确定性 DOM，过期风险低，不强行扩半径。
- 变异复查（铁律 5）：spec 改回旧文案「让投资变得轻松」→ **MUT_EXIT=1**（守卫红，ERR_ASSERTION）→ `git checkout` 复原 → **RESTORE_EXIT=0**（绿）。中途一次教训：grep TAP 模式未匹配 → `&&` 链断裂致变异滞留工作树，已即时发现并复原（git status 空）。

**bot 侧预工作（业主少一步）**
- VAPID 密钥对（EC P-256）预生成 → `.env.vapid.local`（gitignore `.env.*` 覆盖，`git check-ignore` 实证 IGNORE_OK；SUBJECT 已改 `mailto:alerts@weacond.com`）。私钥仅存本地；业主把 VAPID_SUBJECT / VAPID_PRIVATE_KEY（**建议 JWK 格式**，避免 PEM 换行转义）/ NEXT_PUBLIC_VAPID_PUBLIC_KEY 贴进 GitHub Secrets 即可，覆盖 11 blockers 中 3 个。
- deploy.yml 官方 secrets 白名单 **17 项**确认（唯一权威清单）：CF_ACCOUNT_ID、CLOUDFLARE_API_TOKEN、R2_ACCOUNT_ID、R2_API_TOKEN、R2_PUBLIC_URL、STRIPE_SECRET_KEY、STRIPE_WEBHOOK_SECRET、SUPABASE_SERVICE_ROLE_KEY、NEXT_PUBLIC_SUPABASE_URL、NEXT_PUBLIC_SUPABASE_ANON_KEY、NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY、VAPID_PRIVATE_KEY、VAPID_SUBJECT、NEXT_PUBLIC_VAPID_PUBLIC_KEY、NEXT_PUBLIC_USE_WEB_PUSH、ALPHA_VANTAGE_API_KEY、ALERTS_CRON_SECRET。
- supabase/ 7 个 SQL 执行顺序确认：schema.sql 先（基础表），其余 6 个（marketplace/news_alerts/price_alerts/privacy/signal_ledger/support_tickets）为功能表。

**本节验证（真实 EXIT 码）**：修复后全量链——`npm test` **3316/3316**（TEST_EXIT=0，含新守卫）· `npm run lint` EXIT=0 零警告 · `next build` EXIT=0 · e2e **442/442**。代码 commit `88c7e36`（2 文件 +31/−1）；本节文档 commit 随后 push。

**遗留（未做 + 原因）**
- 新鲜度守卫不覆盖其余 15 个 spec 的文案断言（它们锚定确定性 DOM；扩半径需逐页源码映射，性价比低）。
- 合规文案收口 / 定价页重构（signals 免费化）：仍等业主一句话确认（商业模式变更，bot 不擅动）。
- contactEmail 不一致：等业主真实域名邮箱（建议 Cloudflare Email Routing 免费转发 alerts@/privacy@weacond.com）。

**业主待办（5 件，依赖序）**：① Supabase（Singapore region → 跑 supabase/*.sql，schema.sql 先 → 3 密钥）② SSM 独资注册（≥18 已确认）→ Stripe MY 开户（SSM 证明 + IC + 本地银行账户）→ 3 密钥 ③ Cloudflare 账号（Account ID + API Token → R2 建桶 + Pages 部署）④ Alpha Vantage 免费 key（2 分钟）⑤ signals 免费化一句话决策。
**本节验证**：纯文档无代码改动；事实来源 = stripe.com/en-my/pricing（官方）、support.stripe.com Connect availability for Malaysia（官方）、hasil.gov.my e-Invoice timeline（官方，2025-12-07 更新）、sc.com.my Guidance Note on Provision of Investment Advice（官方 PDF）；e-Invoice 2026-09 门槛变化与 Stripe 个人开户两项为第三方/不确定信息，均已标注。

---

## 波二十四（2026-12-16）：AI 趋势产品可行性计算——「搜集消息→AI 趋势分析」判词 = 付费信号产品双重不可行，免费漏斗有条件可行

**触发**：业主提议「持续的推算，或者可以做趋势，只要搜集足够的消息，交给 AI」，要求先算可行性（业主答复「计算可能性」）。

**方法**：三支柱定量计算（有效性/成本/合规）+ 营收测算，全文 = `docs/FEASIBILITY_AI_TREND_2026-12.md`（含全部来源与日期）。证据基础 = ①2025–2026 学术实证链（arXiv 2611.03985 盲测 / 2611.22177 记忆实验 / 2608.14014 百万事件定价吸收 / JFE GPT-4 新闻 / KDD FINSABER / NBER w35093 反例如实列出）；②内部凸性反脆弱研究线批130 收官结论（四维空间穷尽，可达上界 11.45–17.04% < net 19.6%）；③2026-12 实时价格（LLM API / 新闻数据源，多来源交叉核对）；④波二十补遗/波二十一已核的 SC 与 Stripe MY 事实。

**判词**：
1. **技术可行且便宜**：新闻管线波九已落地（news-alerts + macro-briefing），月成本 $5–200（典型 $50–100），增量开发≈0。
2. **有效性不可行（作为交易辅助）**：产品延迟链（发布→推送→用户行动 ≈ 1 小时–1 天）比市场定价吸收速度（发布日当天完成 2.8 倍于 20 日后的变动；开盘即 priced-in）慢 1–2 个数量级；盲测+成本后净收益≈0/负是 2026 年文献的一致结论；内部研究线证明连理论可达集都穷尽了。
3. **合规不可行（收费方向性建议）**：「趋势分析」本质 = 方向判断 → SC「诱导买卖」要件正中，免责声明不豁免（罚则最高 10 年/RM1000 万）。产品价值与合规安全互斥。
4. **商业三死锁**：有效性×合规×广告风险（与定位句「我们不承诺收益，我们出示记录」冲突）。
5. **有条件可行路径** = 波二十一默认方案：趋势/新闻内容做**免费教育漏斗**，付费只留工具/数据/电子书（Route A 纯粹形态）。
6. **持续 MC 推算不重启**：批130 四维空间零残留已归档；重跑仅在换市场假设时有意义。

**业主待办（新增 0 项；既有 5 件不变）**：本计算不改变波二十三轮起的待办清单；「⑤ signals 免费化一句话决策」与本判词一致（免费漏斗方案获得独立可行性计算支持）。

**本节验证**：纯文档无代码改动（`docs/FEASIBILITY_AI_TREND_2026-12.md` 新增 + `docs/INDEX.md` 登记 + 本节）；学术来源 = arxiv.org / JFE(ScienceDirect) / ACM DL / NBER / MDPI 原文摘要；价格来源 = OpenAI/Anthropic/Google 官方定价页（经 2026-12-13/14 第三方指数交叉核对）+ financialtalkshow.com 新闻 API 排名（2026-12-08）；内部证据 = 凸性反脆弱MC 项目 RESULTS.md 批130 节（verify162/162b EXIT=0 已复核）。局限披露见报告 §G（美股口径外推 Bursa 方向安全、非法律意见）。
## 波二十三补遗 · Supabase 数据库落地（2026-12-23）

- **key 配置**：Supabase 三值已写入 `.env.local`（新格式 `sb_publishable_`/`sb_secret_`，
  gitignore 生效，不进仓库）。实测：secret key → REST 根 200；publishable key → Auth 200、
  数据层 `/rest/v1/purchases` 200。（REST 根路径按设计只认 secret key，此前的 401 非 key 故障。）
- **建表路径**：数据库密码业主未保存（当年 GitHub 登录建项），改走 Management API
  `POST /v1/projects/{ref}/database/query` + 7 天 scoped PAT（Database=read-write）。
  脚本 `/tmp/supa-run/migrate-api.mjs`：整文件一次执行、被拒自动降级逐条（切分器自测 SPLIT_EXIT=0）。
- **结果**：7 个 SQL 文件全部 HTTP 201；验证 `TABLES=13/13 FUNCS=8/8 RLS=13/13` →
  `RESULT=ALL_OK`（MIG_EXIT=0）。
- **清单修正（章程§四）**：旧 13 表清单系凭记忆重建（profiles/strategies/downloads/
  privacy_consents/revenue_splits 五名在 SQL 真源中不存在），已作废；新清单逐名追溯
  `supabase/*.sql` 的 CREATE TABLE 行号。代码合同核对：代码 11 个字面表名 +
  `LEDGER_TABLE=signal_ledger` + `ANCHORS_TABLE=ledger_chain_anchors` + 动态常量
  （`news_alerts`/`price_alerts`/`push_subscriptions`，均可 env 覆盖）⊆ 库内 13 表。
- **Auth 开关实测**：`external.email=true`、`disable_signup=false` → 注册/登录路径可用；
  Supabase 默认 mailer 发确认信（限速），上线前需配自定义 SMTP（已排队）。
- **PAT 处置**：7 天有效；本批验证完毕，业主可在 `dashboard/account/tokens` 随时删除。
## 波二十四预备 · SSM  sole-proprietor 注册口径（2026-12-23 抓取官方页）

- **渠道**：SSM 官方 EzBiz Online，入口为 SSM4U portal。真源：ssm.com.my
  ROB/EzBiz-Online 页原文 "Available 24 hours a day, 7 days a week by accessing
  SSM4U Portal"。ssm4u.com.my 主站抓取失败（fetch failed），portal 存在性由官方页
  引用 + `crs/rms/myllp/crmsv.ssm4u.com.my` 子域群 + SSM 知识库激活流程
  （"Login SSM4U → Verify Now → Upload MyKad, selfie"）三重佐证。**SSM4U 账户 URL
  未直接验证**——业主操作时以官方页链接为准。
- **资格**：马来西亚公民/永久居民、18 岁以上；须注册并激活 SSM4U 账户。
- **费用**（官方 EzBiz 页）：新注册 Personal Name RM30/年、Trade Name RM60/年；
  分支 RM5/年/个；变更 RM20；付款 FPX（网银）或信用卡。
- **时限**：client charter = 申请后 1 个工作日（24h）内审批；证书批准后 90 天内
  可自行下载，逾期需经服务商购买。
- **注意**：MySSM 手机应用关闭至 2027-06-30 → 一律用网页端。
- **待业主拍板**：Trade Name（推荐：品牌名注册，配 Stripe 店面）vs Personal Name；
  MSIC 业务活动码待表单界面截图共决（不凭空指认码号）。
**本节验证**：纯文档无代码改动；事实来源 = stripe.com/en-my/pricing（官方）、support.stripe.com Connect availability for Malaysia（官方）、hasil.gov.my e-Invoice timeline（官方，2025-12-07 更新）、sc.com.my Guidance Note on Provision of Investment Advice（官方 PDF）；e-Invoice 2026-09 门槛变化与 Stripe 个人开户两项为第三方/不确定信息，均已标注。

## 波二十四补遗 · 域名注册商确认 = Cloudflare（2026-12-23，业主陈述 + NS 实测）

- 业主陈述：weacond.com 在 Cloudflare 账号下。实测佐证：`dig NS weacond.com +short`
  → `luciane.ns.cloudflare.com` / `pedro.ns.cloudflare.com`（DIG_EXIT=0）→ 域名 DNS
  本就在 Cloudflare 侧，**NS 切换步骤作废**（旧清单「NS 改两个地址」不再需要）。
- 影响：
  1. **Pages 自定义域**：部署后把 weacond.com / www 绑到 Pages 项目；DNS 记录待
     `CLOUDFLARE_API_TOKEN` 到手后由我经 API 写入（需 Zone DNS Edit 权限），业主零手工。
  2. **Email Routing**：weacond.com zone 开免费 Email Routing → destination = 业主 Gmail →
     privacy@ / alerts@ 两条路由转发；闭环 PLAN.md:641/669 的 contactEmail 遗留
     （开通后：`NEXT_PUBLIC_CONTACT_EMAIL=privacy@weacond.com` + 移除 privacy §6 硬编码
     `weacond@gmail.com`，归已排队的合规文案批）。
  3. **续费**：Cloudflare Registrar 按成本价续费（无加价）；确切金额以账户域名页为准，
     文档不写死数字。
  4. **业主剩余 Cloudflare 动作收敛为两件**：Account ID + API Token；Email Routing
     开通 + 两条路由（点击操作 ≈5 分钟）。
- 证据边界：业主口头陈述 + 公共 DNS 实测；账户内部状态（token 权限、Email Routing
  是否已开）未核，待业主给 token 后复核。

## 波二十五 · 电子书合规审阅（基准批）+ 定价/币种提案（待业主拍板）（2026-12-23）

### 电子书审阅（基准 = options-and-derivatives 精读 + 全量 50 稿扫描）
- **方法**：红线词表（guaranteed return / risk-free / no loss / must buy / buy now /
  sell now / should buy / get rich / double your money / 稳赚 / 必涨 / 必买 / 保本 /
  保证收益 / 稳操胜券 / 肯定赚 / 立即买入）+ 免责声明词表（not investment advice /
  educational / 不构成 / 仅供 / 投资有风险 …）全量 grep；抽样精读最高风险类
  options-and-derivatives（EN+CN 双稿 + PDF 存在性）。
- **结果**：免责声明 **50/50 全覆盖**（每稿 dis 命中 ≥11）；红线真命中 **0**——
  全部命中为技术名词或引用反驳：risk-free asset / 无风险资产（组合理论专名）、
  保本点 = break-even、bonds 书专章驳「无风险」迷思、contrarian note 明写
  「be cautious, not *sell now*」。
- **边缘披露（判不违规、留痕）**：financial-markets.cn.md:1074「几乎无风险地吃下差价」
  与 :1091 套利上限讨论——描述性经济学+脚注 † 限制条件，非买卖指令。
- **基准书质量**：课程编号（Book 22/25）、章节固定结构（Hook/Concept/Principle/
  历史案例/数值例/常见错误/框架）、数字一律标「示意性教学估计」、educational
  notice + 免责声明含辖区条款。**判定 PASS，无需逐本修**；其余 24 本由同词表
  同方法全量扫描覆盖（扫描即基准扩展，非抽查外推）。
- **语言事实**：双语 = **英文 + 中文**（`.cn.md`），**非马来文**；马来文版若要做
  为 MY 本地市场单独批。
- **证据边界**：词表扫描证明「无承诺/无指令性措辞」，**不证明**内容金融正确性；
  金融正确性抽检不在本批（已排队）。

### 定价/币种提案（待业主一句话拍板）
- 现状：signals 付费档 + 工具 + 电子书 flat 700 cents；`lib/stripe.js:126/182/303`
  硬编码 `currency: "usd"`。
- **选项 A 维持 USD**：利 = 国际买家价格感知统一、Stripe 默认；弊 = MY 本地买家
  承担跨境费/汇率、RM3 级商品标美元别扭、与独资主体+本地客群错位。
- **选项 B 改 MYR**：利 = 本地信任、Stripe MY  payouts 回 MY 银行无汇损、本地卡
  无 FX 费、RM 整数定价；弊 = 国际买家见 MYR（Stripe checkout 自动换算展示）。
- **建议 B**（业主事实卡 = 马来西亚本地 + 独资主体），除非战略市场明确为全球。
- 改 B 的范围：`lib/stripe.js` 3 处 currency + 价格表 + pricing 页文案 + 合规文案
  币种标注；工作量 ≈ 半天。
- **同拍板项**：signals 免费化（付费只留工具/数据/电子书）——回「按方案改」即与
  币种选项一并执行；不回不擅动。
- **开放问题披露**：中文稿存在 → 若销售面向含大陆买家，跨境数字商品合规另题，
## 波二十六 · Cloudflare Token 接入 + R2 端到端实测 + 付费交付修复（2026-12-24）

- 业主创建 `weacond-launch` token（Pages Edit / R2 Storage Edit / DNS Firewall+Settings+Views
  Edit，无过期）→ 写入 `R2_API_TOKEN`；Account ID 经 API 推得 `58da1f7e…` → `R2_ACCOUNT_ID`。
  token verify = active（CURL_EXIT=0）。
- 双桶预存（2026-10-16 创建）→ `npm run check:r2` EXIT 0（两桶均在）。
- **修①**：`enableR2.mjs` 桶列表按 `result` 数组解析，API 实际返回 `result.buckets`
  （实测崩 ❌）→ 兼容两形状（commit `b3502a6`）。
- `uploadR2` 实跑：151 对象（公开桶 preview 50 + index.json；私有桶 content 50 + PDF 50），
  UPLOAD_EXIT=0。
- **修②**：`syncR2.js` 是旧版校验器（引用不存在的 `r2Url` 导出 + 旧桶名 `weacond-ebooks`，
  根本跑不起来）→ 重写为对齐现双桶架构：API HEAD 以本地目录为应上传清单校验
  （私有桶缺 = 判负），公开 URL 可达性仅告警（站点有本地兜底）。实测 EXIT 0，151/151 在桶。
- **修③（关键，付费链路）**：旧 `generateSignedUrl` 调 client/v4 不存在的
  `/objects/{key}/presign` 端点（实测 404）→ 已购用户点下载实际得 403「未购买」。
  改服务端流式交付：新增 `getDownloadEntitlement`（invalid/free/denied/paid 四态）+
  `fetchPrivateBytes`（实测 661237 字节、`%PDF-` magic）；`pages/api/download.js`
  付费书直接流式回字节（Content-Disposition attachment），免费书才 302；
  删除死代码 `getSignedContentUrl` 与 `generateSignedUrl`；`getDownloadUrl` 保留为
  deprecated 导出位（platformContract 测试锁导出存在性）。
- 验证：模块导入冒烟 OK；`npm test` **3316 pass / 0 fail**（TEST_EXIT=0）。
- 审计更新：configured 11/23，**blockers 3**（Stripe ×3）。
- **剩余缺陷（非阻断）**：`R2_PUBLIC_URL` 主机错（`weacond-public.r2.cloudflarestorage.com`
  不解析，HTTP 000）；站点页面有本地 `public/ebooks/` 兜底故功能不受影响；**待业主在
  Dashboard → R2 → weacond-public → Settings 开 Public access 并回贴 URL** 后改 env
  （同时修好免费书 302 目标）。GET public-buckets 端点返回 10015 no-route，状态无法经 API 核。
- 证据边界：付费流式交付未带真实购买记录走完整 HTTP 链路（原语已各自实测；entitlement
  逻辑由测试覆盖）；公开桶 Public access 开关状态未核。
## 波二十七 · 书本内容质量/一致性抽查（预登记 2026-12-24 · 判据先写后跑）

范围：`private/ebooks/content/` 25 slug × 2 语言（50 文件、5.44MB；最小 64KB、最大 204KB，无残桩）。
**本批不改书内容**：PDF 为成品，改 md 会使 md/PDF 一致性失效；修复另排队。
判据（封闭）：
- C1 结构：每 slug 双语齐备；每文件含主标题与「免责声明/Disclaimer」；正文 ≥2000 字符；同 slug en/cn 章节标题数差 ≤1。
- C2 翻译完整性：cn 汉字数 / en 词数 ∈ [1.2, 2.6]，出界 = 人工读候选。
- C3 数字离群：行内含 年化/annual/return/回报/收益/yield/复利/compound 且百分比 >30 → 标记人工读。
- C4 算式复核候选：行内含 复利/compound 且 ≥2 数字含等号 → 抽候选（≤40 条），人工复算。
- C5 跨书重复：en 稿 5-gram shingle 包含度 >0.6 = 复制粘贴嫌疑。
- C6 链接：站内链接须能解析到 pages/ 或 public/ 或 index slug；外链每文件抽 ≤3 条，GET（8s 超时）非 2xx 标记。
- C7 过期日期：提及年份 ≥2027 标记。
- C8 占位残留：TODO/TBD/FIXME/Lorem ipsum/`{{ }}` 标记。
预期（防事后改规则）：C1 预期全过（无残桩已实测）；C8 预期 0；C6 预期少量外链失效；C3/C4/C5/C7 预期 0–5 条。
裁定词表：CONFIRMED/PARTIAL/MINOR/AMBIGUOUS/零证据；每条标记由本会话读原文人工裁定，不以摘要替身。
### 波二十七 结果（2026-12-24 实跑 · scripts/checkBooks.mjs EXIT 0）
- 筛查面：25 slug × 2 语言 = 50 文件全量；C1/C2/C5/C7/C8 **全零**：结构/免责声明/长度/双语章节一致/翻译比/跨书重复/未来年份/占位残留皆干净。
- C6：稿内链接语法 **0 条**（站内/外链皆无）→ 无死链风险；来源以散文引用呈现。
- C3 初版判据过松（命中 403，预登记预期 0–5）→ 披露后收紧为「回报主张相邻百分比」重跑：命中 1 = the-nature-of-money L109 Weimar 恶性通胀月率 29,500%（历史事实、带来源与月率标注）→ 裁定 **MINOR（筛查误报，不改内容）**。
- C4 初版 37 条 → 收紧为真实算式行 49 条；本会话逐条读原文复算**全对**：1.0595^30≈56,600 / 1.07^30≈76,100 / 差 19,500；1.099^30=16.98 / 1.05^30=4.32 / 比 3.93 / 追平 4.9 点；算术 12.5 vs 几何 11.48 / 拖累 1.02；+50−50→0.75→−25%；(0.99)^30=0.74 / (0.98)^30=0.55 / (0.97)^30=0.40 / 1.02^30=1.81；0.98³=0.941；1.03^30=2.43 / 1.04^30=3.24；1.10^10≈25,930；1.08^30≈100,600；月复利年金≈1.5M；「87% 增量在后 20 年」=7.904/9.0627=87.2%；Fisher 精确 1.94%；货币放大 18.8%；g=30%×50%=15%；0.50+0.25=0.75；换手 12%×0.02%≈0.002% / 50%×0.02%=0.01% → 裁定：**零算术缺陷**。
- 结论：25 册双语抽查通过；**不改书内容**（md/PDF 一致性不受影响）。
- 最弱点：抽查 = 机械筛查 + 候选复算，非全文逐行人证；历史数字（Weimar、IRA 年份）未逐条对原始来源（书内有散文引用）。
  本批不展开、不阻断上线。

## 波二十七（2026-12-24）：货币显示层 + 支付方式文案诚实化
- 背景：业主问「国际顾客不可能被要求付 MYR」→ 核代码澄清：Stripe 会话货币全站硬编码
  `usd`（lib/stripe.js 三处：书籍 / 策略 / 订阅），国际顾客从来不会被扣 MYR；
  此前「MYR + USD 参考」推荐属**显示层**建议，表述不清造成误会，本批落地显示层方案。
- 实施：新增 `lib/currency.js`（显示层换算；`MYR_DISPLAY_RATE = 4.2` 为披露常量，
  **不触碰收款链路**）+ `components/CurrencyToggle.js`（US$/RM 切换，默认 usd，
  国际访客零干扰）；接入三处：`pages/pricing.js`、`pages/ebooks.js`、
  `pages/ebooks/[slug].js`；选 RM 时附「结算以 USD 计、发卡行换算」脚注（zh/en 字典）。
- 支付方式文案诚实化：旧文案列 RHB 银行转账 / Touch'n Go / PayPal / USDT / 邮件发票，
  但 Stripe checkout 实际仅 `payment_method_types: ["card"]` → 收敛为「信用卡 +
  更多支付方式即将推出（FPX / 电子钱包）」，不再承诺未接通的方式。
- 验证：`npm test` **3320 pass / 0 fail**（新增 `tests/currencyDisplay.test.mjs` 4 组用例，
  含非法货币回落 usd 守卫）；eslint 涉改 5 文件 EXIT=0；`next build` EXIT=0。
- 剩余：真正 MYR 结算（含 FPX）= 未来批次，需双币种价格表 + 业主定 MYR 价位；
## 波二十五 · 业主执行 Runbook + 两项合规收口（2027-01-02）

- **Runbook 真源 = `docs/plans/OWNER_RUNBOOK.md`**（U/B/C 三线并行，点击粒度；本附录不承载裁决）。
- **e-Invoice 豁免线官方核实（撤销波二十一「待核」标记）**：LHDN Guideline v4.8（2026-08-30，hasil.gov.my 官方 PDF + 官方媒体声明）：豁免线 RM1M→RM3M，**2026-09-01 生效**，含 1.6.10 集团/持股限制（非个人股东/子公司/关联公司营收 ≥RM3M 者不豁免）。独资个人 + 营收 0 = 豁免；有收入第一天起保留账目。
- **模型许可合规修复（审计发现违 §3.1/§8「只上架 Apache-2.0/MIT」）**：Llama-3.2-3B（Community License，非 Apache/MIT）移出 curated 列表，替换为 **Qwen2.5-7B（Apache 2.0，HF LICENSE 文件实证）**；`getAvailableModels()` 增 `LICENSE_VETTED_PREFIXES` 白名单过滤（web-llm 全量列表未核验家族源头过滤）；新增许可守卫测试。commit `d6b8b84`：3344/3343 pass/0 fail/1 skipped，lint 0 警告，deploy completed success。
- **wrangler `[[r2_buckets]]` 解注释需求撤销**：实测 `lib/r2.js` 走 REST + env（`R2_ACCOUNT_ID`/`R2_API_TOKEN`），不读 wrangler binding → 步骤 5「取消注释」非必需（波二十补遗旧说法修正）。
  策略 checkout 仍 USD；参考汇率常量若市场变动只改 lib/currency.js 一行。