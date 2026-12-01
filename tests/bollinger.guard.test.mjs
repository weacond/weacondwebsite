// tests/bollinger.guard.test.mjs — 布林带（lib/bollinger.js）理论不变量
//
// 锁定：
//   ① 上 > 中 > 下，bandwidth>0
//   ② 中轨 = 最后 period 点均值
//   ③ 上涨突破上轨 → overbought；下跌跌破下轨 → oversold
//   ④ 震荡带宽 < 趋势带宽（反空测，证明带宽真反映波动）
//   ⑤ 数据不足(<period)→valid:false；绝不抛
//   ⑥ 反空测：带宽对 k 单调（k 越大带宽越大）
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bollingerSummary,
  BOLLINGER_PRESETS,
  parsePrices,
} from "../lib/bollinger.js";

// ① 上 > 中 > 下，bandwidth>0
test("① 上 > 中 > 下，bandwidth>0", () => {
  const r = bollingerSummary(BOLLINGER_PRESETS.uptrend);
  assert.ok(r.valid);
  assert.ok(r.upper > r.mid && r.mid > r.lower, "上>中>下");
  assert.ok(r.bandwidth > 0, "带宽>0");
});

// ② 中轨 = 最后 period 点均值
test("② 中轨 = 最后 period 点均值", () => {
  const series = BOLLINGER_PRESETS.uptrend.series;
  const arr = parsePrices(series);
  const mean20 = arr.slice(-20).reduce((a, b) => a + b, 0) / 20;
  const r = bollingerSummary({ series, period: 20, stdDev: 2 });
  assert.ok(Math.abs(r.mid - mean20) < 1e-6, "中轨应=最后20点均值");
});

// ③ 突破方向
test("③ 上涨→overbought；下跌→oversold", () => {
  assert.equal(bollingerSummary(BOLLINGER_PRESETS.uptrend).signal, "overbought");
  assert.equal(bollingerSummary(BOLLINGER_PRESETS.downtrend).signal, "oversold");
});

// ④ 震荡带宽 < 趋势带宽
test("④ 震荡带宽 < 趋势带宽", () => {
  const up = bollingerSummary(BOLLINGER_PRESETS.uptrend).bandwidth;
  const sq = bollingerSummary(BOLLINGER_PRESETS.squeeze).bandwidth;
  assert.ok(up > sq, "趋势带宽应>震荡带宽");
});

// ⑤ 数据不足 → valid:false；绝不抛
test("⑤ 数据不足→valid:false；绝不抛", () => {
  const r = bollingerSummary({ series: "1,2,3", period: 20, stdDev: 2 });
  assert.equal(r.valid, false);
  assert.equal(r.count, 3);
  assert.doesNotThrow(() => bollingerSummary({}));
  assert.doesNotThrow(() => bollingerSummary({ series: "abc" }));
});

// ⑥ 带宽对 k 单调（反空测）
test("⑥ 带宽随 k 单调递增", () => {
  const a = bollingerSummary({ series: BOLLINGER_PRESETS.uptrend.series, period: 20, stdDev: 1.5 });
  const b = bollingerSummary({ series: BOLLINGER_PRESETS.uptrend.series, period: 20, stdDev: 3 });
  assert.ok(b.bandwidth > a.bandwidth, "k 越大带宽越大");
});

// 预设全部合法
test("BOLLINGER_PRESETS 全部合法", () => {
  for (const p of Object.values(BOLLINGER_PRESETS)) {
    const r = bollingerSummary(p);
    assert.ok(r.valid, `${p.id} 应有效`);
    assert.ok(r.count > 0, `${p.id} 应有样本`);
  }
});

// ⑧ 图表 candles 形状正确：与 close 等长、每根 high≥low、字段有限（close-based K 线）
test("⑧ chart.candles 形状正确（等长、high≥low、字段有限）", () => {
  const r = bollingerSummary(BOLLINGER_PRESETS.uptrend);
  const candles = r.chart.candles;
  assert.ok(Array.isArray(candles), "candles 为数组");
  assert.equal(candles.length, r.chart.close.length, "candles 与 close 等长");
  assert.ok(candles.length > 0, "candles 非空");
  for (const c of candles) {
    assert.ok(Number.isFinite(c.high) && Number.isFinite(c.low) && Number.isFinite(c.close), "H/L/C 均为有限数");
    assert.ok(c.high >= c.low, "high≥low");
  }
});
