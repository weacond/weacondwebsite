// tests/ledgerStore.test.mjs — 信号账本数据层守卫（Phase B：映射 round-trip + 结算打分不变量）
//
// 覆盖：entryToRow/rowToEntry 逐字符保真（指纹/链哈希依赖 issuedAt 原样）；
// scoreOutcome 判定顺序（already_settled > stop > target > horizon > open）与亏损优先；
// fail-closed（bad_price/bad_asof/bad_id/bad_outcome/no_client 全部显式 reason，绝不猜）；
// planSettlement 分桶计数互斥；load/write 用假链式 client（无网络）。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  entryToRow,
  rowToEntry,
  scoreOutcome,
  planSettlement,
  loadOpenEntries,
  writeOutcome,
  LEDGER_ROW_COLUMNS,
  LEDGER_TABLE,
} from "../lib/ledgerStore.js";
import { normalizeSignalEntry } from "../lib/signalLedger.js";

// ──  fixtures ──
// BASE = long-premium 语义（与 gradeSignal 的 dir 口径一致）：入场权利金 5.2，
// 止损在下（3）、止盈在上（7）——price ≤ stop 触损、price ≥ target 触盈。
// short-premium（CSP/CC 卖方）用 direction:"short" 镜像（stop 在上、target 在下）。
const BASE = {
  symbol: "AAPL",
  side: "CSP",
  issuedAt: "2026-12-01",
  strike: 200,
  expiry: "2027-01-15",
  entryPrice: 5.2,
  targetPrice: 7,
  stopPrice: 3,
  horizonDays: 30,
  confidence: 70,
  dataSource: "manual",
};
const UUID = "11111111-2222-3333-4444-555555555555";

// 假链式 supabase client：select/is/order/update/eq 均回自身，then 解析为预设结果。
function fakeClient(result, opts = {}) {
  const calls = { update: null, eq: null };
  const q = {
    select() { return q; },
    is() { return q; },
    order() { return q; },
    update(payload) { calls.update = payload; return q; },
    eq(col, val) { calls.eq = { col, val }; return q; },
    then(res, rej) {
      if (opts.throws) return Promise.reject(new Error(opts.throws)).then(res, rej);
      return Promise.resolve(result).then(res, rej);
    },
  };
  return { client: { from: (t) => (t === LEDGER_TABLE ? q : q) }, calls };
}

// ── entryToRow / rowToEntry ──

test("entryToRow：有效条目 → row 列集合与 LEDGER_ROW_COLUMNS 完全一致（不缺一列、不多一列）", () => {
  const r = entryToRow(BASE);
  assert.equal(r.ok, true);
  assert.deepEqual(Object.keys(r.row).sort(), [...LEDGER_ROW_COLUMNS].sort());
});

test("entryToRow：无效条目 → ok:false + reason（绝不产出半行）", () => {
  assert.equal(entryToRow({ ...BASE, symbol: "" }).ok, false);
  assert.equal(entryToRow(null).ok, false);
  assert.equal(entryToRow({ ...BASE, side: "NOPE" }).ok, false);
});

test("entryToRow：缺省价格列保持 null（不编造 0 或默认值）", () => {
  const r = entryToRow({ symbol: "SPY", side: "PUT", issuedAt: "2026-12-01" });
  assert.equal(r.ok, true);
  assert.equal(r.row.strike, null);
  assert.equal(r.row.entry_price, null);
  assert.equal(r.row.target_price, null);
  assert.equal(r.row.stop_price, null);
  assert.equal(r.row.horizon_days, null);
  assert.equal(r.row.confidence, null);
  assert.equal(r.row.outcome, null);
});

test("entryToRow：id 透传（有则带、无则 null 交 DB 分配）", () => {
  assert.equal(entryToRow({ ...BASE, id: UUID }).row.id, UUID);
  assert.equal(entryToRow(BASE).row.id, null);
});

test("entryToRow：demo 只认显式 true（'yes'/1/true 字符串都不算）", () => {
  assert.equal(entryToRow({ ...BASE, demo: true }).row.demo, true);
  assert.equal(entryToRow({ ...BASE, demo: "yes" }).row.demo, false);
  assert.equal(entryToRow({ ...BASE, demo: 1 }).row.demo, false);
});

test("rowToEntry ∘ entryToRow：round-trip 逐字符保真（issuedAt/价格/note 原样）", () => {
  const input = { ...BASE, note: "含 中文与\"引号\"、emoji 🎯", demo: true, id: UUID };
  const row = entryToRow(input).row;
  const back = rowToEntry(row);
  assert.equal(back.ok, true);
  const ref = normalizeSignalEntry(input).entry;
  assert.deepEqual(back.entry, ref);
  assert.equal(back.entry.issuedAt, "2026-12-01"); // 字符串原样，绝不变 Date
  assert.equal(back.entry.note, input.note);
});

test("rowToEntry：PG numeric 字符串 → 数字（JSON 序列化容错）", () => {
  const row = { ...entryToRow(BASE).row, strike: "200.5", entry_price: "5.20", confidence: "70" };
  const back = rowToEntry(row);
  assert.equal(back.ok, true);
  assert.equal(back.entry.strike, 200.5);
  assert.equal(back.entry.entryPrice, 5.2);
  assert.equal(back.entry.confidence, 70);
});

test("rowToEntry：坏行 → ok:false（缺 symbol / 非对象 / side 漂移）", () => {
  assert.equal(rowToEntry({ ...entryToRow(BASE).row, symbol: null }).ok, false);
  assert.equal(rowToEntry(null).ok, false);
  assert.equal(rowToEntry([1, 2]).ok, false);
  assert.equal(rowToEntry({ ...entryToRow(BASE).row, side: "csp-lower" }).ok, false);
});

test("rowToEntry：outcome 形状坏 → outcomeInvalid 标记（数据质量可见，不丢条目）", () => {
  const row = { ...entryToRow(BASE).row, outcome: { exitPrice: 0, resolvedBy: "target" }, outcome_invalid: true };
  const back = rowToEntry(row);
  assert.equal(back.ok, true);
  assert.equal(back.entry.outcome, null);
  assert.equal(back.entry.outcomeInvalid, true);
});

// ── scoreOutcome：判定顺序不变量 ──

test("scoreOutcome：long 触损（price ≤ stop）→ stop", () => {
  const r = scoreOutcome(BASE, { price: 2.9, asOf: "2026-12-10", source: "alphaVantage" });
  assert.equal(r.settled, true);
  assert.equal(r.outcome.resolvedBy, "stop");
  assert.equal(r.outcome.exitPrice, 2.9);
  assert.equal(r.outcome.resolvedAt, "2026-12-10");
  assert.deepEqual(r.meta, { source: "alphaVantage", priceMode: "strict" });
});

test("scoreOutcome：long 触盈（price ≥ target）→ target", () => {
  const r = scoreOutcome(BASE, { price: 7.5, asOf: "2026-12-10" });
  assert.equal(r.settled, true);
  assert.equal(r.outcome.resolvedBy, "target");
});

test("scoreOutcome：倒挂阈值（数据错误形状）双触 → stop 优先（亏损优先诚实，绝不自美）", () => {
  // 正常 long（stop<target）单价不可能双触；倒挂条目（target 3 < stop 8）是数据错误，
  // 此时 price 5 同时 ≥target 且 ≤stop——不变量：一律记 stop（按最坏情形诚实入账）。
  const inverted = { ...BASE, targetPrice: 3, stopPrice: 8 };
  const r = scoreOutcome(inverted, { price: 5, asOf: "2026-12-10" });
  assert.equal(r.settled, true);
  assert.equal(r.outcome.resolvedBy, "stop");
});

test("scoreOutcome：short-premium 镜像（price ≥ stop 触损、price ≤ target 触盈）", () => {
  const short = { ...BASE, direction: "short", targetPrice: 3, stopPrice: 8 };
  assert.equal(scoreOutcome(short, { price: 8.5, asOf: "2026-12-10" }).outcome.resolvedBy, "stop");
  assert.equal(scoreOutcome(short, { price: 2.5, asOf: "2026-12-10" }).outcome.resolvedBy, "target");
  assert.equal(scoreOutcome(short, { price: 5, asOf: "2026-12-10" }).settled, false); // 区间内 → open
});

test("scoreOutcome：horizon 到期（asOf = issuedAt + horizonDays 当日）→ horizon", () => {
  const r = scoreOutcome(BASE, { price: 5.2, asOf: "2026-12-31", source: "yfinance" }); // 中性价（3<5.2<7）
  assert.equal(r.settled, true);
  assert.equal(r.outcome.resolvedBy, "horizon");
  assert.equal(r.outcome.exitPrice, 5.2);
});

test("scoreOutcome：horizon 未到期（差一天）→ open（绝不提前结算）", () => {
  const r = scoreOutcome(BASE, { price: 5.2, asOf: "2026-12-30" });
  assert.equal(r.settled, false);
  assert.equal(r.reason, "open");
});

test("scoreOutcome：阈值命中优先于 horizon（同日双条件 → target，信息量更大）", () => {
  const r = scoreOutcome(BASE, { price: 7.5, asOf: "2026-12-31" }); // 既到期又触盈
  assert.equal(r.settled, true);
  assert.equal(r.outcome.resolvedBy, "target");
});

test("scoreOutcome：无 stop/target/horizon 的条目永远 open（不编造结算规则）", () => {
  const bare = { symbol: "SPY", side: "CALL", issuedAt: "2026-01-01" };
  const r = scoreOutcome(bare, { price: 999, asOf: "2027-06-01" });
  assert.equal(r.settled, false);
  assert.equal(r.reason, "open");
});

test("scoreOutcome：已有 outcome → already_settled（幂等保护，绝不重复结算）", () => {
  const settledEntry = { ...BASE, outcome: { exitPrice: 3, resolvedBy: "target", resolvedAt: "2026-12-05" } };
  const r = scoreOutcome(settledEntry, { price: 1, asOf: "2026-12-10" });
  assert.equal(r.settled, false);
  assert.equal(r.reason, "already_settled");
});

test("scoreOutcome：坏价一律 bad_price（缺失/0/负数/NaN/字符串垃圾——绝不猜价结算）", () => {
  for (const price of [undefined, null, 0, -5, NaN, "abc", "", {}]) {
    const r = scoreOutcome(BASE, { price, asOf: "2026-12-10" });
    assert.equal(r.settled, false, `price=${String(price)} 应 bad_price`);
    assert.equal(r.reason, "bad_price");
  }
});

test("scoreOutcome：坏 asOf → bad_asof（无基准时刻绝不结算）", () => {
  for (const asOf of [undefined, "", "not-a-date", 12345]) {
    const r = scoreOutcome(BASE, { price: 5, asOf });
    assert.equal(r.settled, false);
    assert.equal(r.reason, "bad_asof");
  }
});

test("scoreOutcome：无效条目 → invalid_entry（在价格校验之前，坏条目不浪费行情）", () => {
  const r = scoreOutcome({ ...BASE, symbol: "" }, { price: 5, asOf: "2026-12-10" });
  assert.equal(r.settled, false);
  assert.equal(r.reason, "invalid_entry");
});

test("scoreOutcome：exitPrice 四舍五入 4 位（与 backtest 口径一致）", () => {
  const r = scoreOutcome(BASE, { price: 101.234567, asOf: "2026-12-10" });
  assert.equal(r.outcome.exitPrice, 101.2346);
});

// ── planSettlement ──

test("planSettlement：混合批次分桶互斥（settled+open+noPrice+invalid = 总数）", () => {
  const entries = [
    BASE,                                     // AAPL 触损 → settled
    { ...BASE, symbol: "MSFT", stopPrice: 1, targetPrice: 999 }, // MSFT 价 500 在区间内 → open
    { ...BASE, symbol: "TSLA" },              // TSLA 无价 → noPrice
    { ...BASE, symbol: "", side: "BAD" },     // 坏条目 → invalid
  ];
  const p = planSettlement(entries, { AAPL: 2.9, MSFT: 500 }, "2026-12-10", "alphaVantage");
  assert.equal(p.ok, true);
  assert.equal(p.settled, 1);
  assert.equal(p.open, 1);
  assert.equal(p.noPrice, 1);
  assert.equal(p.invalid, 1);
  assert.equal(p.error, 0);
  assert.equal(p.settled + p.open + p.noPrice + p.invalid + p.error, entries.length);
  assert.equal(p.results[0].outcome.resolvedBy, "stop");
  assert.equal(p.results[2].reason, "no_price");
});

test("planSettlement：priceMap 值支持 number 与 {price} 两种形状；大小写不敏感", () => {
  const p = planSettlement([BASE], { aapl: { price: 7.9 } }, "2026-12-10");
  assert.equal(p.settled, 1);
  const p2 = planSettlement([BASE], { AAPL: 7.9 }, "2026-12-10");
  assert.equal(p2.settled, 1);
});

test("planSettlement：results.index 对齐入参下标（cron 据此取 entry.id 回写）", () => {
  const p = planSettlement([BASE, { ...BASE, symbol: "MSFT", stopPrice: 1, targetPrice: 999 }], { AAPL: 7.9 }, "2026-12-10");
  assert.deepEqual(p.results.map((r) => r.index), [0, 1]);
});

test("planSettlement：非数组 → ok:false（永不抛）", () => {
  assert.equal(planSettlement(null).ok, false);
  assert.equal(planSettlement("nope").ok, false);
});

test("planSettlement：asOf 非法 → 全部 error 桶（调用方 bug 显式可见，不静默 open）", () => {
  const p = planSettlement([BASE], { AAPL: 7.9 }, "garbage");
  assert.equal(p.error, 1);
  assert.equal(p.results[0].reason, "bad_asof");
});

// ── loadOpenEntries / writeOutcome（假链式 client，无网络）──

test("loadOpenEntries：未注入 client → no_client（fail-closed，绝不抛）", async () => {
  for (const bad of [null, undefined, {}, 42]) {
    const r = await loadOpenEntries(bad);
    assert.equal(r.ok, false);
    assert.equal(r.reason, "no_client");
  }
});

test("loadOpenEntries：好行映射为条目、坏行计入 invalid（数据质量可见，不阻塞好行）", async () => {
  const goodRow = { ...entryToRow(BASE).row, id: UUID };
  const badRow = { ...goodRow, side: "DRIFT" };
  const { client } = fakeClient({ data: [goodRow, badRow], error: null });
  const r = await loadOpenEntries(client);
  assert.equal(r.ok, true);
  assert.equal(r.entries.length, 1);
  assert.equal(r.entries[0].symbol, "AAPL");
  assert.equal(r.invalid, 1);
  assert.ok(r.invalidReasons[0].includes("side"));
});

test("loadOpenEntries：查询 error → query_failed；client 抛 → query_threw（都显式可见）", async () => {
  const { client: c1 } = fakeClient({ data: null, error: { message: "permission denied" } });
  const r1 = await loadOpenEntries(c1);
  assert.equal(r1.ok, false);
  assert.match(r1.reason, /^query_failed:/);

  const { client: c2 } = fakeClient(null, { throws: "network down" });
  const r2 = await loadOpenEntries(c2);
  assert.equal(r2.ok, false);
  assert.match(r2.reason, /^query_threw:/);
});

test("writeOutcome：未注入 client → no_client；坏 id → bad_id（uuid 强校验）", async () => {
  const r0 = await writeOutcome(null, { id: UUID });
  assert.equal(r0.reason, "no_client");
  const { client } = fakeClient({ error: null });
  for (const badId of [undefined, "", "not-a-uuid", 123, `${UUID}-extra`]) {
    const r = await writeOutcome(client, { id: badId, outcome: { exitPrice: 3, resolvedBy: "target" } });
    assert.equal(r.ok, false);
    assert.equal(r.reason, "bad_id");
  }
});

test("writeOutcome：坏 outcome → bad_outcome（exitPrice≤0 / resolvedBy 不在 RESOLVED_BY / 缺失）", async () => {
  const { client } = fakeClient({ error: null });
  const bads = [
    null,
    { exitPrice: 0, resolvedBy: "target" },
    { exitPrice: -1, resolvedBy: "target" },
    { exitPrice: 3, resolvedBy: "flip" }, // RESOLVED_BY 无 flip（代码事实源为准）
    { exitPrice: 3 },
    "nope",
  ];
  for (const outcome of bads) {
    const r = await writeOutcome(client, { id: UUID, outcome });
    assert.equal(r.ok, false);
    assert.equal(r.reason, "bad_outcome");
  }
});

test("writeOutcome：合法回写 → ok:true，且 update 载荷只含允许列（与 DB trigger 白名单一致）", async () => {
  const { client, calls } = fakeClient({ error: null });
  const r = await writeOutcome(client, {
    id: UUID,
    outcome: { exitPrice: 3, resolvedBy: "target", resolvedAt: "2026-12-05" },
    settledAt: "2026-12-10T00:00:00.000Z",
    meta: { source: "alphaVantage", priceMode: "strict" },
  });
  assert.equal(r.ok, true);
  assert.deepEqual(calls.eq, { col: "id", val: UUID });
  const allowed = new Set(["outcome", "outcome_invalid", "settled_at", "settle_meta", "updated_at"]);
  for (const key of Object.keys(calls.update)) {
    assert.ok(allowed.has(key), `update 载荷越列：${key}（trigger 会拒绝）`);
  }
  assert.deepEqual(calls.update.outcome, { exitPrice: 3, resolvedBy: "target", resolvedAt: "2026-12-05" });
  assert.equal(calls.update.settled_at, "2026-12-10T00:00:00.000Z");
  assert.equal(calls.update.settle_meta.source, "alphaVantage");
});

test("writeOutcome：resolvedAt 缺失 → null（诚实：行情口径时刻不编造）；DB error → update_failed", async () => {
  const { client, calls } = fakeClient({ error: null });
  const r = await writeOutcome(client, { id: UUID, outcome: { exitPrice: 3, resolvedBy: "horizon" } });
  assert.equal(r.ok, true);
  assert.equal(calls.update.outcome.resolvedAt, null);

  const { client: c2 } = fakeClient({ error: { message: "immutable trigger fired" } });
  const r2 = await writeOutcome(c2, { id: UUID, outcome: { exitPrice: 3, resolvedBy: "stop" } });
  assert.equal(r2.ok, false);
  assert.match(r2.reason, /^update_failed:/);
});