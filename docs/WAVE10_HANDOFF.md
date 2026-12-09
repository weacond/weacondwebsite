# 波十交接文档（B 端 API Sandbox / 开发者门户）— 2026-12-09

> 用途：PLAN §3.2「API Sandbox / 开发者门户」Phase A 代码侧完结交接。约定沿用 DEV_HANDOVER.md §2 五条核心约定
> （纯函数核心 + 单一事实源 + fail-closed + 诚实降级 + 改源必同步回归测试），本波全部继承。
> 选型依据：PLAN §7「先 B 端 API 授权（杠杆最大）」+ 监管摩擦四候选中最低（Route A 内：
> 非持牌活动；原始 feeds 再分发授权为唯一真约束，已做成产品边界而非事后补丁）。

## 基线（全部实测验证，非声称）
- node 测试 **3129/3129**（含新增 `tests/apiCatalog.guard.test.mjs` **5 用例**）
- lint 0（新文件 `npx eslint --max-warnings 0` EXIT 0）
- `next build` EXIT 0；`/developers` 静态预渲染 8.12 kB（build log line 125）
- sitemap 三方一致守卫曾抓回新页漏登记 → `lib/sitemap.js` CORE_ROUTES 补 `/developers` +
  `npm run generate:sitemap` 再生成快照（126 条 URL）——守卫有牙的实证
- build 期 27 次 `R2 index error: fetch failed` = 既有诚实降级（桶未建 → 本地 index.json 兜底），非本波回归

## 新增文件（3）
| 文件 | 作用 |
|---|---|
| `lib/apiCatalog.js` | 目录单一事实源：5 条端点（mcp/marketdata/signals/strategies/health）+ 纯函数 `buildGetUrl`/`buildRpcBody`/`buildCurl`（门户控制台、curl 片段、测试共用同一份逻辑） |
| `pages/developers.js` | 门户页：目录卡片（限流/鉴权如实标注）+ 交互控制台（同源 fetch；GET 表单 / MCP JSON-RPC body；可选 Bearer key **仅存内存**）+ curl 片段复制 + 合规段（Route A 四边界）+ 恒显双语免责声明 |
| `tests/apiCatalog.guard.test.mjs` | 5 用例：①path 真实存在+字段契约 ②**rateLimit/authKind 对照 API 源码核对**（写限流但源码无 makeLimiter → 抓回）③沙箱面只读/计算型 ③b 纯函数契约 ④门户单一事实源 import + 双语免责声明恒在 |

## 同步修改（3 文件）
- `lib/sitemap.js`：CORE_ROUTES += `/developers`（三方一致守卫要求）
- `public/sitemap.xml`：`npm run generate:sitemap` 再生成（126 条）
- `PLAN.md` §3.2：API Sandbox 行 → ✅ Phase A 已落地（余下 = B 端密钥发放模型 + 付费数据授权决策）

## 监管边界（本波做成设计，非事后补丁）
- **非持牌**：只暴露计算型确定性输出（SFA 非持牌活动：数据/工具/教育）；写操作（下单/支付/cron）不入沙箱面
- **非投资建议**：门户恒显免责声明 + 目录页合规段四点；端点响应自带 disclaimer 字段（既有）
- **数据出处诚实**：dataMode live/partial/estimated 既有口径；原始 feeds 仅服务端授权密钥透传（fail-closed）；
  B 端应消费计算输出而非再分发原始数据（合规段 c3 写死）
- **限流如实**：目录字段由守卫对照源码（MCP 120 / marketdata 30 / signals 6 / strategies 60 /min per IP）

## 上线动作（你侧）
1. B 端商用接入 = 设 `MCP_API_KEY` 收口 + 邮件发密钥与数据授权说明（门户已写联系路径）
2. 付费数据源授权（PLAN Phase 2「至少 1 份付费数据源」）决策后，marketdata/signals 自动受益，门户无需改动
3. 手动验证：`/developers` 控制台跑一次 `tools/list` + `marketdata?symbol=SPY`，应见 JSON 响应与耗时

## 诚实边界（有意为之，非缺陷）
- 控制台密钥输入框 `type=password` 且**绝不持久化**（无 localStorage/cookie）；curl 片段只带 `$MCP_API_KEY` 占位符
- 限流计数为 per-isolate 内存桶（既有现实）；生产全局限流属上线后边缘层（DEV_HANDOVER §9.2）
- 目录 5 条 = 当前只读/计算型公开面；新增端点须同步 `lib/apiCatalog.js`（守卫测试防漂移）
- e2e 未重跑：本波零既有页面改动；新页由 routeInventory 自动扫入（与波九同一边界声明）

## 本波教训（新增）
- **守卫测试当场抓回两处自造漂移**：①目录首版把 strategies 写成 rateLimit:null 而源码有 makeLimiter；
  ②测试自身路径拼接 pages/api + /api/… 双前缀。教训：字段声明必须对照源码写，守卫要真扫源码而非信注释。
- **新页必须进 sitemap CORE_ROUTES**：三方一致守卫（indexable↔sitemap↔真实页面）对带字面 `<title` 的新页
  立刻报错；改完还要 `npm run generate:sitemap` 再生成快照，否则快照与源漂移。