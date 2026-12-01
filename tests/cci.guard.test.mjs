// tests/cci.guard.test.mjs — 商品通道指标 CCI（lib/cci.js）理论不变量
//
// 锁定：
//   ① 强势预设 → signal=overbought + CCI>100
//   ② 弱势预设 → signal=oversold + CCI<−100
//   ③ 反空测：强势 CCI > 弱势 CCI（证明模型非平凡，CCI 反映偏离度）
//   ④ 数据不足(< period)→valid:false；绝不抛
//   ⑤ 非法参数回退默认(20)
//   ⑥ 预设全部合法
//   ⑦ 中性预设 → signal=neutral（|CCI|<100）
import { test } from "node:test";
import assert from "node:assert/strict";
import { cciSummary, CCI_PRESETS } from "../lib/cci.js";

// ① 强势 → overbought + CCI>100
test("① 强势预设 → signal=overbought + CCI>100", () => {
  const r = cciSummary(CCI_PRESETS.overbought);
  assert.ok(r.valid);
  assert.equal(r.signal, "overbought");
  assert.ok(r.cci > 100, "强势 CCI>100");
});

// ② 弱势 → oversold + CCI<−100
test("② 弱势预设 → signal=oversold + CCI<−100", () => {
  const r = cciSummary(CCI_PRESETS.oversold);
  assert.ok(r.valid);
  assert.equal(r.signal, "oversold");
  assert.ok(r.cci < -100, "弱势 CCI<−100");
});

// ③ 反空测：强势 CCI > 弱势 CCI
test("③ 反空测：强势 CCI > 弱势 CCI", () => {
  const ob = cciSummary(CCI_PRESETS.overbought);
  const os = cciSummary(CCI_PRESETS.oversold);
  assert.ok(ob.cci > os.cci, "强势 CCI 应>弱势 CCI");
});

// ④ 数据不足 → valid:false；绝不抛
test("④ 数据不足→valid:false；绝不抛", () => {
  const r = cciSummary({ series: "101,98,99", period: 20 });
  assert.equal(r.valid, false);
  assert.equal(r.minLen, 20, "minLen = period = 20");
  assert.doesNotThrow(() => cciSummary({}));
  assert.doesNotThrow(() => cciSummary({ series: "abc" }));
});

// ⑤ 非法参数回退默认(20)
test("⑤ 非法参数回退默认(20)", () => {
  const r = cciSummary({ series: CCI_PRESETS.overbought.series, period: 0 });
  assert.equal(r.period, 20, "period 回退 20");
});

// ⑥ 预设全部合法
test("⑥ CCI_PRESETS 全部合法", () => {
  for (const p of Object.values(CCI_PRESETS)) {
    const r = cciSummary(p);
    assert.ok(r.valid, `${p.id} 应有效`);
    assert.ok(r.count > 0, `${p.id} 应有样本`);
  }
});

// ⑦ 中性预设 → neutral
test("⑦ 中性预设 → signal=neutral", () => {
  const r = cciSummary(CCI_PRESETS.neutral);
  assert.ok(r.valid);
  assert.equal(r.signal, "neutral");
  assert.ok(Math.abs(r.cci) < 100, "中性 |CCI|<100");
});

// ⑧ 图表 candles 形状正确：与 CCI 等长、每根 high≥low、字段有限
test("⑧ chart.candles 形状正确（等长、high≥low、字段有限）", () => {
  const r = cciSummary(CCI_PRESETS.overbought);
  const candles = r.chart.candles;
  assert.ok(Array.isArray(candles), "candles 为数组");
  assert.equal(candles.length, r.chart.cci.length, "candles 与 CCI 等长");
  assert.ok(candles.length > 0, "candles 非空");
  for (const c of candles) {
    assert.ok(Number.isFinite(c.high) && Number.isFinite(c.low) && Number.isFinite(c.close), "H/L/C 均为有限数");
    assert.ok(c.high >= c.low, "high≥low");
  }
});
