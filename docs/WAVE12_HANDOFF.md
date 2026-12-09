# WAVE 12 交接 — 定位转向 + Phase A 信号账本地基（2026-12-09）

> 上游依据：`docs/FUTURE_DIRECTION.md`（定位开发书）· 本波 = 该书 Phase A 落地。
> 验证：`npm test` **3166/3166**（新增 31）· lint EXIT 0 · `next build` EXIT 0。

## 本波做了什么

1. **定位转向定案**（用户驱动：「没有特别性」→ 三轮市场调研 → 重想方向）：
   从「AI+量化+教育三合一」转向**「可验证的期权收入平台」**——每条荐势带公开、防篡改、
   含亏损的绩效记录。完整论证/证据/路线图见 `docs/FUTURE_DIRECTION.md`。
2. **文档落库**：
   - `docs/FUTURE_DIRECTION.md`（新建，§0–§9：定位/诊断/市场证据/三支柱/资产盘点/
     Phase A–G 路线图/砍掉清单/风险/KPI）；
   - `PLAN.md` 附录 D（优先级增补：账本线第一优先、B 端 API 降为最后；PLAN.md 仍是 SoT）；
   - `docs/INDEX.md` 收录新文档。
3. **Phase A 开发增量**：`lib/signalLedger.js`（350 行，纯函数、零新依赖）——
   - `normalizeSignalEntry`：发行条目归一+校验（缺省字段一律 null，绝不编造）；
   - `signalSpecFromEntry`/`fingerprintSignalEntry`/`verifySignalEntry`：指纹**复用**
     `lib/backtest.js`（单一事实源）+ `publicLedger.js` 的 LEDGER_STATUS 三态；
     指纹只覆盖发行快照，outcome 后补不改变指纹；
   - `gradeSignal`：won/lost/even/open/unresolved 五态 + R 倍数（无风险基准 → null，绝不编造 R）；
   - `summarizeSignalLedger`：胜率/累计 R/最大回撤（按 issuedAt 时间序）/置信度校准桶/
     demo 隔离（默认剔除但 demoCount 上报）/**无剔除亏损的开关**。
4. **守卫测试**：`tests/signalLedger.test.mjs` 31 个测试，逐条守卫 5 条诚实不变量
   （demo 隔离 / open 不计胜负 / 无基准不编 R / 坏输入不抛 / 亏损永远在）。

## 开发中发现并修复的真 bug

- **normalize 非幂等**：`outcomeInvalid` 是派生字段，已归一条目再归一时标记丢失
  （summarize 会对已归一条目再归一 → 数据质量问题被吞）。修复：归一时保留原标记；
  新增幂等守卫测试（`deepEqual(once, twice)`）。**这条是测试先红后绿抓出来的。**

## 关键决策（下一波不要推翻，除非用户改主意）

- 护城河 = 账本年龄（时间累积 + 工程防篡改），不是任何单个功能。
- 变现顺序：PutSeller 做深 → 账本历史作 ProQuant 增值 → B2B API 最后（G）。
- 砍掉：筛选器军备竞赛 / 电子书收入线 / 指标数量卖点 / 策略市场（暂停）/ 企业版（暂停）。

## 剩余工作（按阻塞状态排序）

| 项 | 状态 |
|---|---|
| Phase B 发行/结算管道 | ⛔ 门禁：Supabase 密钥（用户）+ 期权数据源决策（PLAN.md §4 ⚠️） |
| Phase D 诚实契约页 | ✅ 无阻塞，下一波可做（RULES 抽单一事实源 → 公开页） |
| Phase C 公开账本页 | 依赖 B |
| Phase E 落地页重定位 | 建议依赖 C |
| git push | 本地 main 领先 origin **3 个提交**（Wave 10/11/12），等用户指令 |

## 命令速查

```bash
npm test                                  # 3166/3166
node --test tests/signalLedger.test.mjs   # 只跑本波新增（31）
npm run lint && npx next build            # 均 EXIT 0
```