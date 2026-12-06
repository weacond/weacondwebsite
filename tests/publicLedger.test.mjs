// tests/publicLedger.test.mjs — 公开验证账本引擎测试（指纹链闭环）
import { test } from "node:test";
import assert from "node:assert/strict";
import { LEDGER_STATUS, normalizeLedgerEntry, verifyLedgerEntry, summarizeLedger, buildDemoLedger, specFromCandlesMeta } from "../lib/publicLedger.js";
import { backtestFingerprint } from "../lib/backtest.js";

// 确定性假 K 线（无 RNG）：30 根，价格线性+轻微锯齿
const candles = Array.from({ length: 30 }, (_, i) => ({
  date: `2024-01-${String(i + 1).padStart(2, "0")}`,
  open: 100 + i, high: 101 + i, low: 99 + i, close: 100 + i + (i % 2 ? 0.5 : -0.5), volume: 1000,
}));
const spec = { strategy: "ma_cross", params: { fast: 5, slow: 15 }, config: { initialCapital: 100000 }, candles };
const goodFp = backtestFingerprint(spec);

test("normalizeLedgerEntry：合法条目归一（fingerprint trim+lower、demo 严格布尔）", () => {
  const r = normalizeLedgerEntry({ id: "a1", title: "T", spec, fingerprint: `  ${goodFp.toUpperCase()} `, demo: "yes", dataSource: 42 });
  assert.equal(r.valid, true);
  assert.equal(r.entry.fingerprint, goodFp); // 大小写/空白归一
  assert.equal(r.entry.demo, false); // "yes" ≠ true → 严格布尔
  assert.equal(r.entry.dataSource, "unknown"); // 非字符串 → unknown
  assert.equal(r.entry.id, "a1");
  // spec 原样保留（指纹对键序敏感，不得归一）
  assert.equal(r.entry.spec, spec);
});

test("normalizeLedgerEntry：坏形状全部 valid:false + reason，永不抛", () => {
  for (const bad of [undefined, null, 42, "x", [], {}, { spec: null }, { spec: {} }, { spec: { strategy: "" } }, { spec: { strategy: "ma_cross" }, fingerprint: "zz" }, { spec: { strategy: "ma_cross" }, fingerprint: 123 }]) {
    const r = normalizeLedgerEntry(bad);
    assert.equal(r.valid, false, `${JSON.stringify(bad)} 应 invalid`);
    assert.ok(typeof r.reason === "string" && r.reason.length > 0);
  }
});

test("verifyLedgerEntry：三态——verified / mismatch / undetermined", () => {
  const ok = verifyLedgerEntry({ spec, fingerprint: goodFp });
  assert.equal(ok.status, LEDGER_STATUS.VERIFIED);
  assert.equal(ok.ok, true);
  assert.equal(ok.expected, goodFp);

  const tampered = verifyLedgerEntry({ spec: { ...spec, params: { fast: 6, slow: 15 } }, fingerprint: goodFp });
  assert.equal(tampered.status, LEDGER_STATUS.MISMATCH);
  assert.equal(tampered.mismatch, true);

  const noFp = verifyLedgerEntry({ spec });
  assert.equal(noFp.status, LEDGER_STATUS.UNDETERMINED);
  assert.equal(noFp.reason, "no_fingerprint");

  // 账本条目包装（{valid,entry}）与裸条目两种形态都吃
  assert.equal(verifyLedgerEntry({ valid: true, entry: { spec, fingerprint: goodFp } }).status, LEDGER_STATUS.VERIFIED);
  assert.equal(verifyLedgerEntry(null).status, LEDGER_STATUS.UNDETERMINED);
});

test("summarizeLedger：混合账本计数（verified/mismatch/undetermined/invalid）", () => {
  const ledger = [
    { valid: true, entry: { spec, fingerprint: goodFp } },
    { valid: true, entry: { spec: { ...spec, params: { fast: 9, slow: 20 } }, fingerprint: goodFp } },
    { valid: true, entry: { spec } },
    { valid: false, reason: "x" },
  ];
  const s = summarizeLedger(ledger);
  assert.deepEqual(s, { total: 4, verified: 1, mismatch: 1, undetermined: 1, invalid: 1 });
  assert.deepEqual(summarizeLedger(), { total: 0, verified: 0, mismatch: 0, undetermined: 0, invalid: 0 });
  assert.deepEqual(summarizeLedger(null), { total: 0, verified: 0, mismatch: 0, undetermined: 0, invalid: 0 });
});

test("buildDemoLedger：runner 实算 → verified；每条强制 demo:true", () => {
  const ledger = buildDemoLedger(
    [{ id: "d1", title: "MA cross demo", strategy: "ma_cross", params: { fast: 5, slow: 15 }, config: { initialCapital: 100000 }, candles }],
    (s) => ({ fingerprint: backtestFingerprint({ strategy: s.strategy, params: s.params, config: s.config, candles: s.candles }), metrics: { sharpe: 1.23 } }),
  );
  assert.equal(ledger.length, 1);
  assert.equal(ledger[0].valid, true);
  assert.equal(ledger[0].status, LEDGER_STATUS.VERIFIED);
  assert.equal(ledger[0].entry.demo, true); // 强制带标
  assert.equal(ledger[0].entry.metrics.sharpe, 1.23);
});

test("buildDemoLedger：graceful——无 runner/runner 抛错/坏 spec 全部诚实降级", () => {
  // 无 runner → undetermined（无指纹），不崩
  const noRunner = buildDemoLedger([{ strategy: "ma_cross", candles }]);
  assert.equal(noRunner[0].valid, true);
  assert.equal(noRunner[0].status, LEDGER_STATUS.UNDETERMINED);
  // runner 抛错 → 同样 undetermined，绝不整页崩
  const throwing = buildDemoLedger([{ strategy: "ma_cross" }], () => { throw new Error("boom"); });
  assert.equal(throwing[0].valid, true);
  assert.equal(throwing[0].status, LEDGER_STATUS.UNDETERMINED);
  // 坏 spec（缺 strategy / 非对象）→ valid:false + reason + demo:true
  const bad = buildDemoLedger([null, { params: {} }, "x"], () => ({ fingerprint: goodFp }));
  assert.equal(bad.length, 3);
  for (const b of bad) {
    assert.equal(b.valid, false);
    assert.equal(b.demo, true);
    assert.ok(typeof b.reason === "string" && b.reason.length > 0);
  }
  assert.deepEqual(buildDemoLedger(null), []);
  assert.deepEqual(buildDemoLedger("x"), []);
});

test("端到端：真 runFullBacktest 接线（runner 返回 spec → verified；篡改 → mismatch）", () => {
  // 页面生产用法：runner 注入 runFullBacktest，并返回其 spec（含 rawCandles）+ fingerprint。
  // 这里用 backtestFingerprint 复算等价指纹，验证闭环语义：spec 自洽 → verified；篡改 params → mismatch。
  const ledger = buildDemoLedger(
    [
      { id: "e1", strategy: "ma_cross", params: { fast: 5, slow: 15 }, config: {}, candles },
      { id: "e2", strategy: "rsi", params: { period: 14 }, config: {}, candles },
    ],
    (s) => {
      const spec = { strategy: s.strategy, params: s.params, config: s.config, candles: s.candles };
      return { fingerprint: backtestFingerprint(spec), spec }; // spec 回传 = 页面约定
    },
  );
  assert.equal(ledger.length, 2);
  for (const item of ledger) {
    assert.equal(item.status, LEDGER_STATUS.VERIFIED);
    // 条目 spec 必须是 runner 回传的那份（含 K 线）→ 任何人可重算
    assert.ok(Array.isArray(item.entry.spec.candles), "条目 spec 应携带实际 K 线");
    assert.equal(verifyLedgerEntry(item.entry).status, LEDGER_STATUS.VERIFIED);
  }
  assert.equal(summarizeLedger(ledger).verified, 2);
  // 篡改任一条参数 → mismatch（防「展示 A、卖 B」的核心不变量）
  ledger[0].entry.spec.params.fast = 99;
  assert.equal(verifyLedgerEntry(ledger[0].entry).status, LEDGER_STATUS.MISMATCH);
});

test("specFromCandlesMeta：窗口三元组 → 最小 K 线展开（粘贴重验工具）", () => {
  const s = specFromCandlesMeta({ strategy: "ma_cross", params: { fast: 5, slow: 15 }, config: {}, n: 3, start: "2024-01-01", end: "2024-03-01" });
  assert.equal(s.candles.length, 3);
  assert.equal(s.candles[0].date, "2024-01-01");
  assert.equal(s.candles[2].date, "2024-03-01");
  assert.equal(s.candles[1].date, ""); // 中间根无需日期（指纹只取首末）
  // 指纹自洽：展开后的窗口身份 = 真实 {n, start, end} → 与真实指纹一致
  const realFp = backtestFingerprint({ strategy: "ma_cross", params: { fast: 5, slow: 15 }, config: {}, candles: [{ date: "2024-01-01" }, { date: "" }, { date: "2024-03-01" }] });
  const expandedFp = backtestFingerprint(s);
  assert.equal(expandedFp, realFp);
  // graceful：n 非法 → 0 根；n=1 → 单根；缺 strategy → ""（由 normalize 拒收）
  assert.equal(specFromCandlesMeta({ strategy: "x", n: "abc" }).candles.length, 0);
  assert.equal(specFromCandlesMeta({ strategy: "x", n: -5 }).candles.length, 0);
  const one = specFromCandlesMeta({ strategy: "x", n: 1, start: "d" });
  assert.equal(one.candles.length, 1);
  assert.equal(one.candles[0].date, "d");
  assert.equal(specFromCandlesMeta().strategy, "");
  assert.deepEqual(specFromCandlesMeta(null), specFromCandlesMeta());
});