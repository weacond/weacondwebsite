// tests/adx.guard.test.mjs — ADX 趋向指数（lib/adx.js）理论不变量
//
// 锁定：
//   ① 上升预设 → dir=bullish + +DI>−DI
//   ② 下降预设 → dir=bearish + −DI>+DI
//   ③ 反空测：震荡 ADX < 趋势 ADX（证明模型非平凡，ADX 反映强度）
//   ④ 数据不足(≤ 2×period)→valid:false；绝不抛
//   ⑤ 非法参数回退默认(14)
//   ⑥ ADX ∈ [0,100]
//   ⑦ 预设全部合法
import { test } from "node:test";
import assert from "node:assert/strict";
import { adxSummary, ADX_PRESETS } from "../lib/adx.js";

// ① 上升 → bullish + +DI>−DI
test("① 上升预设 → dir=bullish + +DI>−DI", () => {
  const r = adxSummary(ADX_PRESETS.uptrend);
  assert.ok(r.valid);
  assert.equal(r.dir, "bullish");
  assert.ok(r.plusDI > r.minusDI, "上升 +DI>−DI");
});

// ② 下降 → bearish + −DI>+DI
test("② 下降预设 → dir=bearish + −DI>+DI", () => {
  const r = adxSummary(ADX_PRESETS.downtrend);
  assert.ok(r.valid);
  assert.equal(r.dir, "bearish");
  assert.ok(r.minusDI > r.plusDI, "下降 −DI>+DI");
});

// ③ 反空测：震荡 ADX < 趋势 ADX
test("③ 反空测：震荡 ADX < 上升趋势 ADX", () => {
  const up = adxSummary(ADX_PRESETS.uptrend);
  const side = adxSummary(ADX_PRESETS.sideways);
  assert.ok(side.adx < up.adx, "震荡 ADX 应<趋势 ADX");
});

// ④ 数据不足 → valid:false；绝不抛
test("④ 数据不足→valid:false；绝不抛", () => {
  const r = adxSummary({ series: "101,98,99", period: 14 });
  assert.equal(r.valid, false);
  assert.equal(r.minLen, 29, "minLen = 2×period+1 = 29");
  assert.doesNotThrow(() => adxSummary({}));
  assert.doesNotThrow(() => adxSummary({ series: "abc" }));
});

// ⑤ 非法参数回退默认(14)
test("⑤ 非法参数回退默认(14)", () => {
  const r = adxSummary({ series: ADX_PRESETS.uptrend.series, period: 0 });
  assert.equal(r.period, 14, "period 回退 14");
});

// ⑥ ADX ∈ [0,100]
test("⑥ ADX ∈ [0,100]", () => {
  for (const p of Object.values(ADX_PRESETS)) {
    const r = adxSummary(p);
    if (!r.valid) continue;
    assert.ok(r.adx >= 0 && r.adx <= 100, `${p.id} ADX∈[0,100]`);
    assert.ok(r.plusDI >= 0 && r.plusDI <= 100, `${p.id} +DI∈[0,100]`);
    assert.ok(r.minusDI >= 0 && r.minusDI <= 100, `${p.id} −DI∈[0,100]`);
  }
});

// ⑦ 预设全部合法
test("ADX_PRESETS 全部合法", () => {
  for (const p of Object.values(ADX_PRESETS)) {
    const r = adxSummary(p);
    assert.ok(r.valid, `${p.id} 应有效`);
    assert.ok(r.count > 0, `${p.id} 应有样本`);
  }
});

// ⑧ 图表 candles 形状正确：与 ADX 等长、每根 high≥low、字段有限
test("⑧ chart.candles 形状正确（等长、high≥low、字段有限）", () => {
  const r = adxSummary(ADX_PRESETS.uptrend);
  const candles = r.chart.candles;
  assert.ok(Array.isArray(candles), "candles 为数组");
  assert.equal(candles.length, r.chart.adx.length, "candles 与 ADX 等长");
  assert.ok(candles.length > 0, "candles 非空");
  for (const c of candles) {
    assert.ok(Number.isFinite(c.high) && Number.isFinite(c.low) && Number.isFinite(c.close), "H/L/C 均为有限数");
    assert.ok(c.high >= c.low, "high≥low");
  }
});
