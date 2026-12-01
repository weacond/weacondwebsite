// tests/williams.guard.test.mjs — 威廉指标 Williams %R（lib/williams.js）理论不变量
//
// 锁定：
//   ① 高位预设 → signal=overbought + %R>−20
//   ② 低位预设 → signal=oversold + %R<−80
//   ③ 反空测：高位 %R > 低位 %R（值域 [−100,0]，证明模型非平凡）
//   ④ 数据不足(< period)→valid:false；绝不抛
//   ⑤ 非法参数回退默认(14)
//   ⑥ %R ∈ [−100, 0]
//   ⑦ 预设全部合法
import { test } from "node:test";
import assert from "node:assert/strict";
import { williamsSummary, WILLIAMS_PRESETS } from "../lib/williams.js";

// ① 高位 → overbought + %R>−20
test("① 高位预设 → signal=overbought + %R>−20", () => {
  const r = williamsSummary(WILLIAMS_PRESETS.overbought);
  assert.ok(r.valid);
  assert.equal(r.signal, "overbought");
  assert.ok(r.r > -20, "高位 %R>−20");
});

// ② 低位 → oversold + %R<−80
test("② 低位预设 → signal=oversold + %R<−80", () => {
  const r = williamsSummary(WILLIAMS_PRESETS.oversold);
  assert.ok(r.valid);
  assert.equal(r.signal, "oversold");
  assert.ok(r.r < -80, "低位 %R<−80");
});

// ③ 反空测：高位 %R > 低位 %R
test("③ 反空测：高位 %R > 低位 %R", () => {
  const ob = williamsSummary(WILLIAMS_PRESETS.overbought);
  const os = williamsSummary(WILLIAMS_PRESETS.oversold);
  assert.ok(ob.r > os.r, "高位 %R 应>低位 %R");
});

// ④ 数据不足 → valid:false；绝不抛
test("④ 数据不足→valid:false；绝不抛", () => {
  const r = williamsSummary({ series: "101,98,99", period: 14 });
  assert.equal(r.valid, false);
  assert.equal(r.minLen, 14, "minLen = period = 14");
  assert.doesNotThrow(() => williamsSummary({}));
  assert.doesNotThrow(() => williamsSummary({ series: "abc" }));
});

// ⑤ 非法参数回退默认(14)
test("⑤ 非法参数回退默认(14)", () => {
  const r = williamsSummary({ series: WILLIAMS_PRESETS.overbought.series, period: 0 });
  assert.equal(r.period, 14, "period 回退 14");
});

// ⑥ %R ∈ [−100, 0]
test("⑥ %R ∈ [−100, 0]", () => {
  for (const p of Object.values(WILLIAMS_PRESETS)) {
    const r = williamsSummary(p);
    if (!r.valid) continue;
    assert.ok(r.r >= -100 && r.r <= 0, `${p.id} %R∈[−100,0]`);
  }
});

// ⑦ 预设全部合法
test("WILLIAMS_PRESETS 全部合法", () => {
  for (const p of Object.values(WILLIAMS_PRESETS)) {
    const r = williamsSummary(p);
    assert.ok(r.valid, `${p.id} 应有效`);
    assert.ok(r.count > 0, `${p.id} 应有样本`);
  }
});

// ⑧ 图表 candles 形状正确：与 %R 等长、每根 high≥low、字段有限
test("⑧ chart.candles 形状正确（等长、high≥low、字段有限）", () => {
  const r = williamsSummary(WILLIAMS_PRESETS.overbought);
  const candles = r.chart.candles;
  assert.ok(Array.isArray(candles), "candles 为数组");
  assert.equal(candles.length, r.chart.r.length, "candles 与 %R 等长");
  assert.ok(candles.length > 0, "candles 非空");
  for (const c of candles) {
    assert.ok(Number.isFinite(c.high) && Number.isFinite(c.low) && Number.isFinite(c.close), "H/L/C 均为有限数");
    assert.ok(c.high >= c.low, "high≥low");
  }
});
