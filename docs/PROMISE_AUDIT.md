# 付费权益兑现审计（PROMISE_AUDIT）— 波十九 · 2026-12-10

> 审计问题：**定价页承诺的每一项付费权益，全站是否有真实实体？**
> 方法：逐条 grep pages/ lib/ pages/api/ 找实体代码；空头发票 = 实体零命中，或与本站合规文本自相矛盾。
> 原则：**少一个卖点好过一张空头发票**——兑现不了的承诺就是违背 `/contract` 诚实契约。

## 审计结果总表（5 档 × 29 项权益）

| 档 | 权益 | 实体 | 状态 | 处置 |
|---|---|---|---|---|
| Free | 每日信号速报 | `pages/signals.js` + `cron/send-digest.js` | ✅ | — |
| Free | 3天高级体验 | `pages/dashboard.js` 3 天任务系统（真实派生自本地 store） | ✅ | — |
| Free | 基础电子书 | `public/ebooks/`（25 本） | ✅ | — |
| Free | ~~社区访问~~ | **无实体** | ❌ 空头发票 | **改为「全量工具库」**（98 工具，`lib/toolsIndex.js`） |
| Basic | 每日技术信号 | `pages/signals.js` | ✅ | — |
| Basic | 月度电子书 | `public/ebooks/` | ✅ | — |
| Basic | 关注与收藏 | `pages/watchlist.js` | ✅ | — |
| Basic | 基础任务体系 | `pages/dashboard.js` | ✅ | — |
| Basic | Web Push | `pages/api/push.js` + `cron/alerts.js` | ✅ | — |
| PutSeller | 5-10条卖Put | `pages/signals.js`（upgradePrompt 承诺 + 信号列表） | ✅ | — |
| PutSeller | IV Rank/Fair Value | `pages/digest.js` IV Rank + fair-value 引擎 | ✅ | — |
| PutSeller | Greeks摘要 | `pages/options.js` `strategyGreeks` | ✅ | — |
| PutSeller | 风控建议 | `lib/copilot.js` 风控 flags | ✅ | — |
| PutSeller | ~~导出表格~~ | **零导出代码** | ❌ 空头发票 | **兑现：`lib/signalExport.js` + /signals 导出按钮**（不删权益） |
| PutSeller | Push+邮件 | `api/push.js` + `send-digest.js` | ✅ | — |
| PutSeller | 黑天鹅模块 | `pages/black-swan.js` | ✅ | — |
| ProQuant | 回测引擎 | `pages/backtest.js` | ✅ | — |
| ProQuant | 模拟交易 | `pages/paper.js` | ✅ | — |
| ProQuant | 实时信号 | `pages/signals.js` + `cron/alerts.js` | ✅ | — |
| ProQuant | 高配API | `pages/developers.js` + `lib/apiCatalog.js` | ✅ | — |
| ProQuant | 策略市场 | `pages/strategies.js` | ⚠️ 演示 | 页面已诚实标注「演示策略（示例，非真实数据）」；能力展示，非真交易 |
| ProQuant | 绩效面板 | `pages/performance.js` | ✅ | — |
| ProQuant | ~~VIP社群~~（$149/月！） | **无实体** | ❌ 空头发票 | **移除**（真建社区后加回并给入口） |
| Enterprise | 高配API+行情 | `api/marketdata`（无密钥 fail-closed） | ✅ | — |
| Enterprise | 白标 | `pages/about.js` 路线图 12-18 月 | ⚠️ 路线图 | B2B 按需报价保留；销售话术不得承诺交付期 |
| Enterprise | 专属经理 | 人工承诺 | ⚠️ 路线图 | 同上 |
| Enterprise | SLA | `lib/supportConsole.js` 工单系统 | ✅ | — |
| Enterprise | 私有化部署 | `pages/about.js` 路线图 | ⚠️ 路线图 | 同上 |
| Enterprise | ~~复制交易~~ | **自相矛盾**：`lib/legalContent.js` 第 11 条「复制交易功能在上线前须完成牌照申请」 | ❌ 监管红线 | **移除**（zh+en）——自己条款说没牌照，定价页却当卖点卖 |

## SLA 绑定修复

「VIP ≤5 分钟」在 3 个文件共 8 处（`pages/contact.js` ×4、`lib/supportConsole.js` ×2、
`lib/supportTicket.js` ×2）引用不存在的「VIP」档。全部改为真实档位 **ProQuant**，
语义不变（优先客服响应），引用不再悬空。

## 遗留决策（非阻塞，已按默认执行）

1. **导出按钮无付费门禁**：/signals 页数据本来公开（demo/partial 三态徽章如实标注），
   导出按钮导出的是「看得见的东西」，免费用户也能用。若要「导出表格」成为 PutSeller
   独占门禁，需加登录态校验（依赖用户侧 Supabase 密钥，尚未配置）。**已按默认「不门禁」执行，可随时改。**
2. **策略市场演示**：ProQuant「策略市场」权益当前是演示页（诚实标注）。真交易依赖创作者
   生态与真实供给，不在本审计范围；定位叙事已退役（波十八），不再作为卖点宣传。
3. **Enterprise 路线图项**（白标/专属经理/私有化部署）：作为 B2B 按需报价卖点保留，
   但 `pages/about.js` 路线图已诚实标注 12-18 月；销售时不得承诺具体交付期。

## 回归防护

- `tests/pricingPromises.guard.test.mjs`：空头发票文案零命中 / SLA 无悬空 VIP / zh-en 条数对等 /
  条数基线（free 4 / proquant 6 / enterprise 5）——四锁。
- `tests/signalExport.test.mjs`：CSV 纯函数单测（表头/行数/RFC4180 转义/dataMode fail-safe/
  空数组/无 BOM/SSR 安全）。

---

## 波二十 · 数据源深审（performance / paper）+ 移动端导航清理

### A. 数据源深审（复核波十九 ✅ 列的「演示还是真实数据？」遗留项）

| 页面 | 数据源结论 | 证据 |
|---|---|---|
| `/performance` | **真实（用户自有数据）** | 用户粘贴自有交易收益序列或券商 CSV/JSON，`lib/journalImport.js` 本地解析（不联网、不入库），`lib/performance.js` 实时计算记分卡；预设为教学示例且明示（disclaimer「示例日志为教学示意」）。无假数据冒充。 |
| `/paper` | **结构诚实，修一处文案** | 虚拟资金（START_CASH=$100k，localStorage 持久化）；盯市走 `/api/marketdata`，demo/live 双态注记（markDemoNote/markLiveNote）本就存在。修复：行情拉取失败时旧文案错误归因「未配置 API key」（实为网络故障同样触发）→ 改中性归因「实时行情不可用」。 |
| `/compare` vs `/weacond-vs` | **两页各正其职，非遗留** | `/compare` = 多策略回测对比工具（复用 lib/backtest 真实计算）；`/weacond-vs` = GEO/SEO 定位对比落地页。Footer 与导航各指一页，无需清理。 |

### B. 移动端静态 QA + 导航位裁剪

1. **viewport meta 全站缺失**（最大发现）：`_document.js`/`_app.js` 均无——移动端按 ~980px
   虚拟宽渲染再缩放，全部 sm/md/lg 响应式断点失效。已在 `_document.js` 全局修复。
2. **Navbar 常驻「我的策略」按钮移除**（桌面 + 移动）：策略市场为演示期、登录链路依赖
   Supabase（用户待办③，未配置），按钮 = 死胡同漏斗。`/strategies/owned` 页面保留
   （含未登录/空/有数据三态处理），直链或策略详情页链接可达；鉴权上线后重估。
3. **定宽/溢出扫描**：全站仅 2 处 `min-w-[120px]/[160px]`（compare.js、watchlist.js），
   均配 `flex-1` 可安全收缩；数据表格容器均带 `overflow-x-auto`。无溢出风险。
4. **守卫**：`tests/mobileNav.guard.test.mjs` 三锁（viewport 存在 / Navbar 无 myStrategies /
   演示价注记中性归因 + zh-en 对等）。