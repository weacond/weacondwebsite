# 波九交接文档（宏观简报每日推送）— 2026-12-09

> 用途：PLAN §3.2「突发消息/宏观简报」宏观线的代码侧完结交接。约定沿用 DEV_HANDOVER.md §2 五条核心约定
> （纯函数核心 + 单一事实源 + fail-closed + 诚实降级 + 改源必同步回归测试），本波全部继承。
> 新闻线（`/api/cron/news-alerts`）此前已落地；本波补的是**宏观简报线**：FRED+AV 采集 → 确定性双语简报
> → Web Push 广播，恒带免责声明（不构成投资建议）。

## 基线（全部实测验证，非声称）
- node 测试 **3124/3124**（含新增 `tests/macroBriefing.test.mjs` **24 用例** + `tests/cronMacroBriefing.test.mjs` **9 用例**）
- lint 0（新文件 `npx eslint --max-warnings 0` EXIT 0）
- **无新 SQL 迁移**（复用 `push_subscriptions` 表）、**无新必需密钥**（VAPID/FRED/AV/Supabase 全用既有项）
- e2e 未重跑：本波零页面改动（routeInventory 只扫 pages/，新路由为纯 API，不在其扫描面）——诚实声明

## 新增文件（6）
| 文件 | 作用 |
|---|---|
| `lib/macroBriefing.js` | 纯核心（无网络/DOM/Supabase）：`buildMacroBriefing`（双语组合；regime/风险分/配置建议**全部复用 `assessMacroState` 单一事实源**）+ `buildMacroBriefingPushPayload`（title≤60/body≤200；正文恒以短免责声明结尾，超长先截主体）+ `runMacroBriefingDispatch`（镜像 newsDispatch：闸门顺序/单条失败不阻断/410 去重收集/汇总零 PII） |
| `lib/macroBriefingData.js` | 采集层：`collectMacroIndicators`（FRED DFF/CPIAUCSL/UNRATE/BAMLC0A0CM + AV VIX 日线；**无 key 的源零触网**；单系列失败→该因子 null 绝不臆造；CPI 指数→**同比 %** 换算对齐引擎阈值语义） |
| `pages/api/cron/macro-briefing.js` | Edge 路由（`config.runtime="edge"` + `toEdge`）：cronGuard（`MACRO_BRIEFING_CRON_SECRET` 回退 `ALERTS_CRON_SECRET`）→ 无订阅者**不触网**直接 inert → 采集 → 组合 → `makeVapidSender` 广播 → 410 死订阅 best-effort 清理；恒 200，绝不 500 |
| `.github/workflows/cron-macro-briefing.yml` | 每日推送触发器（镜像 cron-alerts.yml 休眠 schedule 范式；默认仅 workflow_dispatch；启用 = 取消 schedule 注释 + Secrets 配 `ALERTS_CRON_SECRET`；默认 13:00 UTC = 21:00 MYT/SGT） |
| `tests/macroBriefing.test.mjs` | 24 用例：build（双语/regime 映射/disclaimer 恒在/缺失诚实/非法输入归一）+ payload（长度上限/免责声明永完整/tag 去重）+ dispatch（闸门/计数/410/零 PII）+ collect（fetch stub 零真实网络：无 key 零触网/CPI YoY/限流信封→null） |
| `tests/cronMacroBriefing.test.mjs` | 9 用例端点契约：405/401（header 错、?token= 错）/200（secret 匹配、ALERTS 回退）/无后端 inert 不触网/有订阅无数据 key→`insufficient_live_data`/两 helper 契约 |

## 同步修改（3 文件）
- `.env.example`：新增「宏观简报每日推送」段（3 个可选变量 + 启用步骤 + 诚实语义说明）
- `docs/DEV_HANDOVER.md` §4 接口面：告警/cron 行 += `cron/macro-briefing`
- `PLAN.md` §3.2：「突发消息/宏观简报」行 → ✅ 代码已落地（余下 = 配密钥 + 取消 workflow schedule 注释）

## 上线动作（你侧）
1. 主站 env（CF Pages / .env.local）：`VAPID_PRIVATE_KEY` + `VAPID_SUBJECT`（推送必需，价格告警同款）；
   `FREDSERIESKEY` 或 `ALPHA_VANTAGE_API_KEY`（简报数据源，任一即可跑通 ≥3 因子闸门）；Supabase service role（订阅表）。
2. GitHub 仓库 Secrets 配 `ALERTS_CRON_SECRET`（或单独的 `MACRO_BRIEFING_CRON_SECRET`）；CF Pages 侧配同名 env。
3. 启用每日自动：取消 `.github/workflows/cron-macro-briefing.yml` 的 `schedule:` 注释（或 QStash 订阅
   `GET /api/cron/macro-briefing?token=…`，与价格告警同一触发器哲学）。
4. 手动验证：Actions → Cron Macro Briefing → Run workflow；或 `curl "https://<域名>/api/cron/macro-briefing?token=$SECRET"`
   ——应回 `{ok:true, summary:{reason:…}}`；配齐密钥+有订阅者时应见 `delivered>0`。

## 诚实边界（有意为之，非缺陷）
- **诚实闸门**：实时因子 < `MACRO_BRIEFING_MIN_LIVE_FACTORS`（默认 3/5）→ `reason=insufficient_live_data`，
  **绝不发纯演示简报**（§0{gggg} 同口径）；简报对象本身恒带 `dataStatus:live|partial` + `missingFactors` 披露。
- 推送去重靠 `tag=macro-briefing-<date>`（浏览器/OS 层同日覆盖）——GitHub 调度 ~1 分钟抖动/手动重跑不刷屏。
- 简报落地页 = 既有 `/macro`（无新页面）；邮件通道不在本波范围（站内无面向访客邮件后端，与波八同一边界）。
- 限流不适用（cron 端点由 cronGuard 鉴权，无匿名面）；`preview` 语义 = 本周期零送达。
- FRED 免费档经 Alpha Vantage 代理（`fetchFredSeries` 既有通道），配额与 AV 同额——每日 1 次 ×4 系列，预算内。

## 本波教训（新增）
- **FRED 信封是降序（最新在前）**：`fetchFredSeries` 内部 reverse 成升序后取尾为最新。测试 fixture 必须按
  降序写——本波第一版 fixture 按升序写，测试当场抓到（rates 取成 4.30 而非 4.50），修正后锁死。
- **CPI 语义错位陷阱**：FRED CPIAUCSL 是指数水平（~315），而 `assessMacroState` 通胀阈值语义是 **YoY %**
  （缺省 3.2、门槛 >4）——把指数直喂引擎会恒判「高通胀」。采集层负责换算（≥13 点位才算，不足→null）。
- **测试桩正则吃数字**：`/series_id=([A-Z]+)/` 匹配不到 `BAMLC0A0CM`（含数字）→ 桩返回空 → liveCount 少 1。
  桩要按真实 ID 字符集写（`[A-Z0-9]+`）。
- **410 语义计数**：`{ok:false, status:410}` 在 dispatch 里计 `failed`（非 skipped）——两处测试断言先写错、
  被测试自己打脸后修正。计数契约以实现注释为准：ok→delivered / skipped:true→skipped / 其余（含 410、抛错）→failed。