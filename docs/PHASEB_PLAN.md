# Phase B 数据层方案 — 发行与结算管道（2026-12-10）

> 状态：**代码层就绪，硬门禁未过**（用户 Supabase 密钥 + 数据源最终确认）。
> 本文件 = 期权数据源选型对比（§1）+ 管道架构（§2）+ schema 摘要（§3）+ 诚实不变量（§4）+ 验收与门禁（§5）。
> 关联：PLAN.md 附录 J · docs/FUTURE_DIRECTION.md Phase B/C · supabase/signal_ledger.sql · lib/ledgerStore.js

## 0. TL;DR（结论先行）

**结算不需要期权链数据，也不需要新付费数据源。** 结算 cron 的判定只用到「标的最新价」
对比发行时的 stop/target/horizon（lib/signalLedger.js 的条目语义是权利金/标的价阈值），
现有 `lib/marketdata_real.js` 的 **fetchRealCandlesStrict**（Alpha Vantage 免费层 → yfinance 兜底，
绝不静默回退 mock）已经覆盖。期权链 API（Greeks/IV/实时报价）只有当 Phase C 页面要展示
**合约级明细**时才需要——届时再按 §1 选型升级，现在不为用不上的数据付费。

本波已交付（全部无门禁、可测试）：
- `supabase/signal_ledger.sql`：signal_ledger（append-only + 发行不可变 trigger + RLS 公开读）+ ledger_chain_anchors（链头锚点登记）。
- `lib/ledgerStore.js`：entryToRow/rowToEntry（round-trip 保真）、scoreOutcome（结算打分纯函数）、planSettlement（批量规划）、loadOpenEntries/writeOutcome（client 注入、fail-closed）。
- `pages/api/cron/settle-ledger.js`：结算 cron（恒 200 不 500；未配密钥 inert 降级；严格行情价，绝不 mock 结算）。
- `pages/api/admin/issue-signal.js`（波十六）：发行端点——admin 鉴权 + 服务端指纹 + 同指纹查重（409）+
  outcome 拒收（发行永远 open）；**触发方式定案 = admin 手动发行**（anchors 的 manual 渠道口径一致；
  市场策略自动同步为后续增量）。GET 列账本 + summarize 汇总（Phase C 数据面同构）。
- `tests/ledgerStore.test.mjs`（34 例）+ `tests/signalLedgerSchema.test.mjs`（11 例，SQL↔代码双向列比对 + trigger 白名单覆盖检查）。三轮变异审查全部被捕获。
- `tests/adminIssueSignal.test.mjs`（14 例）+ `tests/cronSettleLedger.test.mjs`（8 例）（波十六）：
  路由层契约守卫（405/401/422/409/502/inert/坏行计数/恒 200）；变异审查（null id 不剔除 /
  指纹覆盖行禁用 / outcome 守卫移除）全部被捕获。

## 1. 期权/行情数据源选型（2026-12 调研）

调研口径：本站结算 cron 的真实需求 =「小型账本（≤50 标的）每日 1 次 EOD/延迟现价」。
以下价格为 2026-11/12 各 vendor 页面核实值（来源：optionsstack.com 19-API 对比、各官网）。

| 数据源 | 免费层 | 起步价 | 对本站的适配度 |
|---|---|---|---|
| **Alpha Vantage**（已集成） | 25 req/day（**不含期权链**；股价日线免费） | $49.99/mo（期权链 Premium） | ✅ **现状够用**：结算只要股价；25/天 ≥ 账本标的数即可 |
| **Massive（原 Polygon.io）** | Basic $0：5 calls/min、EOD、2 年历史 | Starter $29/mo（15 分钟延迟 + 当时期权 Greeks/IV） | 🔜 Phase C 若展示合约明细：$29 档即有延迟期权链；EOD 股价也可从此走 |
| EODHD | 未验证 | $39.99/mo 期权 add-on（EOD、含 IV/Greeks） | 备选：比 Polygon 贵、能力重叠 |
| Intrinio | — | Individual $150/mo | ❌ 个人站成本过高 |
| Unusual Whales | — | Options Starter $99/mo | ❌ 同上 |
| Finnhub 等 | 免费层有股价、期权受限 | — | 备选，无必要 |

**决策规则（写死，避免将来重复讨论）**：
1. 结算只碰股价 → 永远走 fetchRealCandlesStrict（AV key 优先、yfinance 兜底、失败 = no_price）。
2. 账本标的数逼近 AV 免费配额（25/天）→ 先换 Massive Basic（免费 EOD、5/min）做股价源，仍不花钱。
3. Phase C 需要合约级展示（Greeks/IV/延迟链）→ 上 Massive Starter（$29/mo），**届时需用户确认付费**。
4. 实时报价永远不买：结算按 EOD 口径，实时性对「发行→结算」管道无价值，只增加 OPRA/exchange 费用面。

## 2. 管道架构（发行 → 结算 → 链 → 锚点）

```
发行（pages/api/admin/issue-signal.js，service_role；**波十六定案 = admin 手动发行**——
  市场策略自动同步为后续增量，anchors 渠道枚举保留 manual 语义）
  ├─ 鉴权（ADMIN_EMAILS 白名单，fail-closed）+ IP 限流 + outcome 拒收（发行永远 open）
  ├─ 指纹服务端计算（客户端 fingerprint/id 一律不采信）→ entryToRow → 同指纹查重（已存在 → 409）
  └─ insert signal_ledger（null id 剔除 → DB gen_random_uuid 分配；seq identity；发行列自此不可变）
结算（cron/settle-ledger，service_role）
  ├─ loadOpenEntries：outcome is null，按 seq 升序（= 链序）
  ├─ fetchLatestClose：AV → yfinance，全败 = no_price（绝不 mock 结算）
  ├─ planSettlement：scoreOutcome 逐条判定（stop > target > horizon；已结算 = already_settled）
  └─ writeOutcome：只动 outcome/settled_at/settle_meta/updated_at（DB trigger 白名单同款）
链（lib/ledgerChain.js，波十四已交付）
  └─ buildChain(发行快照条目) → head；outcome 不进哈希 → 补结算永不崩链
锚点（ledger_chain_anchors 表，本波建）
  └─ 发布 head（channel: git/blog/tweet/manual + anchor_ref 外链）→ Phase C 页面 verifyChain 重验
```

## 3. Schema 摘要（全文见 supabase/signal_ledger.sql）

- **signal_ledger**：条目侧 18 列（与 LEDGER_ROW_COLUMNS 一一对应，守卫双向比对）+ DB 侧 5 列
  （seq identity unique / created_at / updated_at / settled_at / settle_meta）。
  `issued_at` 存 **text**（ISO 字符串逐字符保真——指纹/链哈希提交的就是归一后的原样字符串）。
  发行不可变 trigger：update 只许动结算 4 列 + updated_at，发行列任何变化直接 raise。
  RLS：anon/authenticated 公开读（账本即产品，含亏损）；零写策略，写走 service_role。
- **ledger_chain_anchors**：head（64-hex）+ channel 枚举 + anchor_ref 外链 + anchored_at；公开读。

## 4. 诚实不变量（本波代码层落实）

1. **绝不用 mock 价结算**：cron 只用 fetchRealCandlesStrict；取不到价 → no_price 桶顺延。
2. **亏损优先**：阈值双触（倒挂数据）一律记 stop；exitPrice 按行情口径，不粉饰。
3. **幂等**：already_settled 双保险（load 过滤 + score 拒重）；writeOutcome 载荷列 = trigger 白名单（守卫测试锁死）。
4. **fail-closed**：no_client / bad_id / bad_outcome / bad_price / bad_asof 全部显式 reason，绝不猜、绝不抛。
5. **结算可溯源**：settle_meta = { source: alphaVantage|yfinance, priceMode: "strict" } 随回写落库。
6. **EOD 口径结算局限（披露，波十六补记）**：cron 每日跑一次 → 两次运行之间的**日内触点可能漏判**；
   exitPrice = cron 运行时刻的收盘价，**不是真实触点价**。方向上是保守的（触点发生后最近一轮 EOD
   才结算，价差在 settle_meta 的 asOf 里如实可见），绝不回填粉饰。若未来需要盘中口径 → 按 §1
   决策规则 2 升级调度频率/数据源，而非改判定语义。
7. **发行永远 open**：发行端点拒收 outcome（422 outcome_not_allowed）；结算结果只由结算 cron 后补。
   发行快照不可变是哈希链 stability 的前提——任何「预结算发行」在门口就被拒绝。

## 5. 验收与门禁

**已达成（本波）**：
- [x] `tests/ledgerStore.test.mjs` 34/34、`tests/signalLedgerSchema.test.mjs` 11/11；三轮变异审查（issued_at 类型漂移 / trigger 漏锁 / 删幂等保护）全部被捕获，还原后 45/45 复绿。
- [x] 全量 `npm test` / lint / `next build` 绿（见 PLAN.md 附录 J 验证记录）。
- [x] 波十六路由层守卫：`tests/adminIssueSignal.test.mjs` 14/14 + `tests/cronSettleLedger.test.mjs` 8/8；
  变异审查（null id 不剔除 / 指纹覆盖行禁用 / outcome 守卫移除）全部被捕获，还原后复绿。
  注：settle 路由的**取价路径**不在路由测试内（fetchRealCandlesStrict 触真实网络）——打分/规划
  由 ledgerStore 纯函数测试全覆盖，路由测试只覆盖守卫与降级路径（边界已在此披露）。

**硬门禁（用户决策，代码层无法替代）**：
- [ ] Supabase 项目 + `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY`；SQL 在 SQL Editor 执行。
- [ ] 数据源确认：默认走 §1 决策规则 1（零新增成本）；若直接上合约级展示则确认 Massive Starter $29/mo。
- [ ] cron 部署：`LEDGER_SETTLE_CRON_SECRET`（或复用 ALERTS_CRON_SECRET）+ 调度器指向 `/api/cron/settle-ledger`。
- [ ] 集成验收（配密钥后）：`POST /api/admin/issue-signal` 发行 1 条 → cron 结算 → `GET /api/admin/issue-signal` 汇总查询走通；未配置时页面诚实降级。

**Phase C 依赖**：账本页直接复用 buildChain/verifyChain/verifyChainLinks + anchors 表；demo 条目的公开页语义（全链 vs 子集+链证明）待 Phase C 决策。