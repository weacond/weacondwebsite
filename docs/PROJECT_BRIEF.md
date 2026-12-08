# Weacond — 工程师级速览 / 总入口（PROJECT_BRIEF）

> **这是什么**：30 分钟看懂 Weacond 的「速览快照」——产品 → 架构 → 代码布局 → 子系统 →
> 约定 → 数据 → 接口 → 跑/测/部署 → 红线 → 现状 → 续作。
> **层级（别混为一谈）**：根目录 `PLAN.md` 是**唯一事实来源（SoT）**；`docs/DEV_HANDOVER.md`
> 是**操作细节 / 续作手册**；本文是**速览，非事实来源**——冲突时以 `PLAN.md` / `DEV_HANDOVER.md` 为准。
>
> **快照 2026-12-08** · 数字为**时点快照**，会随提交漂移。刷新：
> ```bash
> ls lib/*.js | wc -l                 # 顶层 lib（191；含子目录另计 5 → 196）
> find pages -name '*.js' | wc -l     # pages 总数（187；其中 api 40 / admin 5 / auth 1）
> find components -name '*.js' | wc -l# components（31）
> find tests -name '*.test.mjs'|wc -l # 测试文件（302）
> git rev-list --count HEAD           # 提交数（933 @ 2026-12-08）
> npm run test | tail                 # 用例总数（3025 pass / 0 fail）
> ```

---

## 0. 一句话定位
**Weacond = 面向散户的金融决策平台:AI + 量化 + 教育三合一。** 浏览器端跑本地 LLM(数据不出端)、量化指标/回测/信号/电子书商城/价格告警,Cloudflare 全边缘托管、零推理费。

## 1. 产品 / 商业
| 档位 | 月/年 | 核心 |
|---|---|---|
| Free | $0 | 每日信号摘要 + 3 天试用 |
| Basic | $9.9/$99 | 技术指标 + 电子书 + 任务 |
| **PutSeller** | **$29.9/$299** | 每日 5–10 份 put + IV Rank + Greeks + 风控(主打) |
| ProQuant | $149/$1490 | 回测 + 模拟盘 + 实时 WS + API |
| Enterprise | $999+ | 白标 / 自托管 / SLA / 跟单 |

## 2. 技术架构(谁管什么)
```
浏览器(Next.js 14 Pages Router + React 18 + Tailwind + PWA)
  ├─ WebGPU + Qwen2.5 GGUF (web-llm)  ← 本地 LLM,0.5B/1.5B/3B/7B/14B 分级
  └─ 调用 ↓
Cloudflare Pages (@cloudflare/next-on-pages → wrangler pages deploy)
  ├─ pages/api/* (40 个边缘路由, nodejs_compat_v2)
  │    ├─ 读/写 → Supabase (Postgres + Auth)
  │    ├─ 内容/电子书 → R2 (REST + env, 零出口费)
  │    ├─ 收款 → Stripe (手写 HMAC 验签)
  │    └─ 推送 → Web Push (VAPID) / 邮件中继
  └─ GitHub Actions → Cloudflare Pages (CI/CD)
```
**关键栈**:Next 14.2.35 · React 18 · Supabase JS ^2.57 · Stripe ^3.5 · PWA。
**AI**:`lib/ai.js` 把 UI 简写映射到 web-llm 模型 ID,`checkWebGPUSupport()` 探测,不支持自动降级。

## 3. 代码库布局(快照 2026-12-08,数字见顶部刷新命令)
| 目录 | 量 | 职责 |
|---|---|---|
| `lib/` | 191(顶层)/196(含子目录) | 业务/指标/基础设施(纯函数为主) |
| `pages/` | 187(40 api / 5 admin / 1 auth + ~141 功能页) | 页面 + 边缘路由 |
| `components/` | 31 | UI(图表/计算器/StructuredData 等) |
| `scripts/` | `.mjs` | 运维/构建/校验(checkDeploy/smoke/checkLeak/enableR2/verifyAlerts…) |
| `supabase/` | 5 `.sql` | 迁移(按序跑) |
| `tests/` | 302 文件 / 3025 用例(0 fail) | 单元 + 部署守卫 |

> 计数口径:`lib` 顶层 191,含子目录共 196;`pages/api` 40 即边缘路由全集;`pages/admin` 5
> = 4 个审核台(audit/review/settle/privacy)+ 1 index 路由;`pages/auth` 1 = OAuth callback。

## 4. 核心子系统(各域去哪)
| 子系统 | 入口 | 说明 |
|---|---|---|
| **AI/推理** | `lib/{ai,aiRag,copilot}.js` | web-llm + RAG + 本地 Copilot;WebGPU 优先,WASM 降级 |
| **量化指标** | `lib/*.js`(ATR/Bollinger/CCI/Aroon/Kelly/MaxPain…) | ~120 个纯函数指标,全可单测 |
| **回测/信号** | `lib/{backtest,signals,signalApi}.js` + `pages/backtest` | 本地回测 + 信号历史 |
| **策略市场/分润** | `lib/marketplace.js` + `pages/api/strategies/*` + `pages/admin/review` | 用户投稿→审核→销售→分润,§8 |
| **收款** | `pages/api/checkout{,/webhook}` + `lib/{stripe,checkoutClient}.js` | Stripe + 手写 HMAC 验签 |
| **价格/新闻告警** | `lib/{alerts,newsAlerts,push,pushSender}.js` + `pages/api/cron/*` | Web Push + cron + 反滥用 |
| **鉴权/后台** | `lib/{adminAuth,oauth,resolveEmail}.js` + `pages/admin/*` | fail-closed 白名单,4 审核台 |
| **隐私/DSR** | `lib/{privacyConsole,privacyRequest,privacyAudit}.js` + `pages/admin/privacy` | GDPR/CCPA 台账,状态机 + RLS |
| **分析/可观测** | `lib/{analytics,errorEnvelope,launchReadiness}.js` | 漏斗 + 错误包 + 就绪报告 |
| **内容/电子书** | `lib/r2.js` + `pages/api/ebook-content` | R2 私有桶 + 购买校验 |

## 5. 五条开发约定(续作必须遵守,违反即破防)
1. **fail-closed**:`ADMIN_EMAILS` 空→无人是审核员(`adminAuth`),后台绝不默认开放。
2. **限流是诚实降级**:~20 写路由用 per-isolate 内存桶;全局限流须 CF WAF/Upstash(未开通前不加全局=死代码)。
3. **单一事实来源**:`READINESS_CHECKS`/`SMOKE_ROUTES`/`checkDeploy.FILES` 三处改须同步回归测试。
4. **纯函数 + 零依赖 + 可单测**:I/O 隔离到可注入 seam(如 `__test.resolveUserEmail`)。
5. **优雅降级**:无密钥→演示数据/仅日志/不崩,**绝不假装成功**。

## 6. 数据层(5 迁移,**按序**跑真实 Supabase)
`schema.sql`(purchases/subscriptions+RLS)→`marketplace.sql`(4 表+4 函数)→`price_alerts.sql`(push_subscriptions/price_alerts)→`news_alerts.sql`→`privacy.sql`(dsr_requests+RLS)。
**RLS 设计=deny-all**:不建 select 策略,读走 `check_purchase()` 的 `SECURITY DEFINER`。

## 7. 接口面(40 个 `/api/*`)
后台 `admin/{audit,review,settle,privacy}`(fail-closed)· 收款 `checkout`/`checkout/webhook`/`subscription-status` · 告警 `alerts`/`cron/*`/`push`/`news-*` · 内容 `download`/`ebook-content`/`signals` · 市场 `marketplace`/`strategies/*` · 用户 `auth`/`nps`/`digest`/`privacy-request` · 可观测 `health`/`launch-check`/`errors`/`events`/`web-vitals` · AI `ai`/`backtest`/`mcp`。

## 8. 跑 / 构建 / 测试 / 部署
```bash
npm install && cp .env.example .env.local   # 起步
npm run dev                                   # 开发
npm run test                                  # 3025/3025(0 fail, 快照 2026-12-08)
npm run test:e2e                              # Playwright E2E(25 用例;先 npm run e2e:install + build)
npm run build                                 # prebuild 先 checkLeak(拦密钥泄漏)+sitemap
npm run check:deploy                          # 密钥/集成/SQL/文件 自检(🔴=阻断)
npm run smoke -- --url https://<域名>         # 上线冒烟(0/1/2)
npm run deploy                                # next-on-pages → wrangler pages deploy
```

## 9. 红线 / 不变量(续作者别破坏)
- **A. Stripe webhook 手写 HMAC 验签**(非 SDK):缺密钥→503、验签失败→400;密钥须与后台完全一致否则静默丢单。守护:`tests/webhook.test.mjs`。
- **B. RLS deny-all**:绝不可加 `for select using(true)`(PII 泄漏)。
- **C. MCP 端点默认公开**:对外前决定是否设 `MCP_API_KEY` 收口。
- **已守护正面项**:无真实密钥入库(checkSecrets+checkLeak 双闸门)· cron 恒 200 健康探针 · 后台 fail-closed。

## 10. 现状 / 余下(快照 2026-12-08)
- **代码侧上线就绪**:933 提交 · **3025/3025 测试(0 fail，Node 24)** · **E2E 133/133**(含 98 工具页全量冒烟扫 + 9 计算器分类抽检「输入→结果」) · 辞典语义复核 105 条完毕：94 准确 / 11 修复 + 语义守卫 11 例(§0{dddd}+§0{eeee}) · build EXIT 0 · 工作树干净 · **CI Deploy 31 连红终结、首转全绿**(三根因：9 测试文件吞并修复 + checkDeploy 误断言 gitignored private/ + 3 API 路由缺 edge config；workflow 钉 Node 24 + AST 结构守卫) · 安全头(HSTS+CSP)· 隐私控制台 · 法域 Singapore/SIAC · 冒烟单一事实源 · Lighthouse 5 页 desktop+mobile 双配置四项全 100(§0{www} /review 移动端 CLS 0.075→0.015；§0{yyy} 实测后决策不做代码分割)。
- **余下=你门禁(非代码缺口)**:① 填真实密钥(Stripe/Supabase/R2/VAPID/AlphaVantage/ADMIN_EMAILS)② 跑 5 个 SQL ③ 真机 WebGPU 冒烟 ④ CI Secrets 同步 ⑤ Stripe 商户验证+法律主体(1–3 周,非你能控)。详见 `docs/FINAL_LAUNCH_CHECKLIST.md` §A→§G。

## 11. 怎么续作(新人 30 分钟上手路径)
1. 读 `docs/INDEX.md` → `docs/DEV_HANDOVER.md`(续作手册,10 节)→ 本简报。
2. 跑 `npm run check:deploy` 看阻断项;`npm run test` 确认基线绿。
3. 新特性继承 §5 五约定 + §9 红线;改单一事实源三处必同步测试。
4. 卡点查 `docs/`(部署 `LAUNCH_RUNBOOK`/上线 `FINAL_LAUNCH_CHECKLIST`/执行 `EXECUTION_PLAN`/配置 `SETUP_GUIDE`/成本 `cost.md`)。

---

**一句话**:`lib 191/196 + pages 187` 的 Next.js/Cloudflare 边缘金融平台,本地 WebGPU 跑 Qwen,
五约定(fail-closed / 诚实降级 / 单一事实源 / 纯函数可测 / 优雅降级)是开发铁律;
代码已就绪,余下是你门禁(密钥 + 迁移 + 真机)。
完整操作细节见 `docs/DEV_HANDOVER.md` · 上线勾选项见 `docs/FINAL_LAUNCH_CHECKLIST.md` · 事实来源见 `PLAN.md`。
> 本文数字为 2026-12-08 快照(实测 `npm run test` 3025/3025, EXIT 0);过期请用顶部刷新命令重算,并同步更新 DEV_HANDOVER 头部快照行。
