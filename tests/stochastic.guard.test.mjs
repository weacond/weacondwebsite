// tests/stochastic.guard.test.mjs — 随机指标 Stochastic（lib/stochastic.js）理论不变量
//
// 锁定：
//   ① 高位预设 → overbought + %K>80
//   ② 低位预设 → oversold + %K<20
//   ③ 反空测：高位 %K > 低位 %K（证明模型非平凡）
//   ④ 数据不足(< kP+dP−1)→valid:false；绝不抛
//   ⑤ 非法参数回退默认(14/3)
//   ⑥ %K/%D ∈ [0,100]
//   ⑦ 预设全部合法
import { test } from "node:test";
import assert from "node:assert/strict";
import { stochasticSummary, STOCH_PRESETS } from "../lib/stochastic.js";

// ① 高位 → overbought + %K>80
test("① 高位预设 → overbought + %K>80", () => {
  const r = stochasticSummary(STOCH_PRESETS.overbought);
  assert.ok(r.valid);
  assert.equal(r.signal, "overbought");
  assert.ok(r.k > 80, "超买 %K>80");
  assert.ok(r.k <= 100 && r.d <= 100, "%K/%D≤100");
});

// ② 低位 → oversold + %K<20
test("② 低位预设 → oversold + %K<20", () => {
  const r = stochasticSummary(STOCH_PRESETS.oversold);
  assert.ok(r.valid);
  assert.equal(r.signal, "oversold");
  assert.ok(r.k < 20, "超卖 %K<20");
  assert.ok(r.k >= 0 && r.d >= 0, "%K/%D≥0");
});

// ③ 反空测：高位 %K > 低位 %K
test("③ 反空测：高位 %K > 低位 %K", () => {
  const ob = stochasticSummary(STOCH_PRESETS.overbought);
  const os = stochasticSummary(STOCH_PRESETS.oversold);
  assert.ok(ob.k > os.k, "高位 %K 应>低位 %K");
});

// ④ 数据不足 → valid:false；绝不抛
test("④ 数据不足→valid:false；绝不抛", () => {
  const r = stochasticSummary({ series: "101,98,99", kPeriod: 14, dPeriod: 3 });
  assert.equal(r.valid, false);
  assert.equal(r.minLen, 16, "minLen = kP+dP−1 = 16");
  assert.doesNotThrow(() => stochasticSummary({}));
  assert.doesNotThrow(() => stochasticSummary({ series: "abc" }));
});

// ⑤ 非法参数回退默认(14/3)
test("⑤ 非法参数回退默认(14/3)", () => {
  const r = stochasticSummary({ series: STOCH_PRESETS.overbought.series, kPeriod: 0, dPeriod: 0 });
  assert.equal(r.kPeriod, 14, "kPeriod 回退 14");
  assert.equal(r.dPeriod, 3, "dPeriod 回退 3");
});

// ⑥ 所有预设 %K/%D ∈ [0,100]
test("⑥ %K/%D ∈ [0,100]", () => {
  for (const p of Object.values(STOCH_PRESETS)) {
    const r = stochasticSummary(p);
    if (!r.valid) continue;
    assert.ok(r.k >= 0 && r.k <= 100, `${p.id} %K∈[0,100]`);
    assert.ok(r.d >= 0 && r.d <= 100, `${p.id} %D∈[0,100]`);
  }
});

// ⑦ 预设全部合法
test("STOCH_PRESETS 全部合法", () => {
  for (const p of Object.values(STOCH_PRESETS)) {
    const r = stochasticSummary(p);
    assert.ok(r.valid, `${p.id} 应有效`);
    assert.ok(r.count > 0, `${p.id} 应有样本`);
  }
});

// ⑧ 图表 candles 形状正确：与 closes 等长、每根 high≥low、字段有限
test("⑧ chart.candles 形状正确（等长、high≥low、字段有限）", () => {
  const r = stochasticSummary(STOCH_PRESETS.overbought);
  const candles = r.chart.candles;
  assert.ok(Array.isArray(candles), "candles 为数组");
  assert.equal(candles.length, r.chart.closes.length, "candles 与 closes 等长");
  assert.ok(candles.length > 0, "candles 非空");
  for (const c of candles) {
    assert.ok(Number.isFinite(c.high) && Number.isFinite(c.low) && Number.isFinite(c.close), "H/L/C 均为有限数");
    assert.ok(c.high >= c.low, "high≥low");
  }
});
