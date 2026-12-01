// tests/macd.guard.test.mjs — MACD（lib/macd.js）理论不变量
//
// 锁定：
//   ① 金叉预设 → bullish + crossover=golden
//   ② 空头预设 → bearish + crossover=death
//   ③ histogram 符号与 signal 一致
//   ④ 数据不足(<slow+signal)→valid:false；绝不抛
//   ⑤ 非法参数回退默认(12/26/9)
//   ⑥ 反空测：金叉 histogram > 空头 histogram（证明模型非平凡）
//   ⑦ 预设全部合法
import { test } from "node:test";
import assert from "node:assert/strict";
import { macdSummary, MACD_PRESETS } from "../lib/macd.js";

// ① 金叉 → bullish + golden
test("① 金叉预设 → bullish + crossover=golden", () => {
  const g = macdSummary(MACD_PRESETS.golden);
  assert.ok(g.valid);
  assert.equal(g.crossover, "golden");
  assert.equal(g.signal_key, "bullish");
  assert.ok(g.histogram > 0, "金叉柱状图>0");
});

// ② 空头 → bearish + death
test("② 空头预设 → bearish + crossover=death", () => {
  const b = macdSummary(MACD_PRESETS.bearish);
  assert.ok(b.valid);
  assert.equal(b.crossover, "death");
  assert.equal(b.signal_key, "bearish");
  assert.ok(b.histogram < 0, "空头柱状图<0");
});

// ③ histogram 符号与 signal 一致
test("③ histogram 符号与 signal 一致", () => {
  for (const p of Object.values(MACD_PRESETS)) {
    const r = macdSummary(p);
    if (!r.valid) continue;
    if (r.histogram > 0) assert.equal(r.signal_key, "bullish");
    if (r.histogram < 0) assert.equal(r.signal_key, "bearish");
  }
});

// ④ 数据不足 → valid:false；绝不抛
test("④ 数据不足→valid:false；绝不抛", () => {
  const r = macdSummary({ series: "1,2,3,4,5", fast: 12, slow: 26, signal: 9 });
  assert.equal(r.valid, false);
  assert.equal(r.minLen, 35);
  assert.doesNotThrow(() => macdSummary({}));
  assert.doesNotThrow(() => macdSummary({ series: "abc" }));
});

// ⑤ 非法参数回退默认
test("⑤ 非法参数回退默认(12/26/9)", () => {
  const r = macdSummary({ series: MACD_PRESETS.golden.series, fast: 0, slow: 0, signal: 0 });
  assert.equal(r.fast, 12, "fast 回退 12");
  assert.equal(r.slow, 26, "slow 回退 26");
  assert.equal(r.signalPeriod, 9, "signal 回退 9");
});

// ⑥ 反空测：金叉 hist > 空头 hist
test("⑥ 反空测：金叉 histogram > 空头 histogram", () => {
  const g = macdSummary(MACD_PRESETS.golden);
  const b = macdSummary(MACD_PRESETS.bearish);
  assert.ok(g.histogram > b.histogram, "金叉 hist 应>空头 hist");
});

// ⑦ 预设全部合法
test("MACD_PRESETS 全部合法", () => {
  for (const p of Object.values(MACD_PRESETS)) {
    const r = macdSummary(p);
    assert.ok(r.valid, `${p.id} 应有效`);
    assert.ok(r.count > 0, `${p.id} 应有样本`);
  }
});

// ⑧ 图表 candles 形状正确：与 MACD 等长、每根 high≥low、字段有限（close-based K 线）
test("⑧ chart.candles 形状正确（等长、high≥low、字段有限）", () => {
  const r = macdSummary(MACD_PRESETS.golden);
  const candles = r.chart.candles;
  assert.ok(Array.isArray(candles), "candles 为数组");
  assert.equal(candles.length, r.chart.macd.length, "candles 与 MACD 等长");
  assert.ok(candles.length > 0, "candles 非空");
  for (const c of candles) {
    assert.ok(Number.isFinite(c.high) && Number.isFinite(c.low) && Number.isFinite(c.close), "H/L/C 均为有限数");
    assert.ok(c.high >= c.low, "high≥low");
  }
});
