// tests/rsi.guard.test.mjs — RSI 相对强弱指标（lib/rsi.js）理论不变量
//
// 锁定：
//   ① 与 lib/backtest.js 的 rsi() 逐位一致（全站 RSI 跨页一致）
//   ② Wilder 平滑：全涨→100、全跌→0；首个有效值落在 index=period（需 period+1 点）
//   ③ 取值区间 [0,100]
//   ④ 超买/超卖/中性/无效判定 + 边界（70/30）
//   ⑤ 价格解析：逗号/分号/空格分隔、剔除非正数
//   ⑥ 背离检测：数据不足→none；绝不抛
//   ⑦ rsiSummary：数据不足→valid:false；绝不抛
//   ⑧ 反空测：断言确实能区分超买 vs 中性
import { test } from "node:test";
import assert from "node:assert/strict";
import { rsi, latestRsi, rsiBand, rsiDivergence, rsiSummary, parsePrices, RSI_PRESETS } from "../lib/rsi.js";
import { rsi as backtestRsi } from "../lib/backtest.js";

// ① 与回测引擎的 RSI 完全一致
test("① rsi() 与 backtest.rsi() 逐位一致（全站跨页一致）", () => {
  const prices = [100, 101, 102, 100, 103, 105, 104, 106, 107, 105, 108, 109, 107, 110, 111, 109, 112, 113, 111, 114, 116, 115];
  const a = rsi(prices, 14);
  const b = backtestRsi(prices, 14);
  let maxDiff = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] == null || b[i] == null) {
      assert.equal(a[i], b[i], `index ${i} null 不一致`);
      continue;
    }
    maxDiff = Math.max(maxDiff, Math.abs(a[i] - b[i]));
  }
  assert.ok(maxDiff < 1e-12, `maxDiff=${maxDiff}`);
});

// ② 全涨→100，全跌→0；首个有效值在 index=period
test("② Wilder 平滑：全涨→100、全跌→0、首个有效值在 index=period", () => {
  const up = Array.from({ length: 30 }, (_, i) => 100 + i);
  const down = Array.from({ length: 30 }, (_, i) => 200 - i);
  assert.equal(latestRsi(up, 14), 100, "全涨 RSI=100（avgLoss=0）");
  assert.equal(latestRsi(down, 14), 0, "全跌 RSI=0（avgGain=0）");
  // 首个有效值在 index=period（14），需 period+1=15 点
  assert.equal(rsi(up, 14)[13], null, "预热期 index13=null");
  assert.ok(rsi(up, 14)[14] != null, "index14=首个有效值");
  assert.deepEqual(rsi([1, 2, 3, 4, 5], 14).filter((x) => x != null), [], "不足 15 点全 null");
});

// ③ 取值区间 [0,100]
test("③ RSI 取值恒在 [0,100]", () => {
  const prices = [100, 102, 101, 103, 105, 104, 106, 108, 107, 109, 111, 110, 112, 114, 113, 115, 117, 116, 118, 120];
  const series = rsi(prices, 14);
  for (const v of series) {
    if (v != null) assert.ok(v >= 0 && v <= 100, `RSI=${v} 越界`);
  }
});

// ④ 判定 + 边界
test("④ 超买/超卖/中性/无效判定 + 边界(70/30)", () => {
  assert.equal(rsiBand(80).key, "overbought");
  assert.equal(rsiBand(20).key, "oversold");
  assert.equal(rsiBand(50).key, "neutral");
  assert.equal(rsiBand(70).key, "overbought", "边界 70=超买");
  assert.equal(rsiBand(30).key, "oversold", "边界 30=超卖");
  assert.equal(rsiBand(69.99).key, "neutral", "69.99=中性");
  assert.equal(rsiBand(NaN).key, "invalid");
  assert.equal(rsiBand(null).key, "invalid");
  assert.equal(rsiBand(undefined).key, "invalid");
  // 三通道完整性
  for (const k of ["overbought", "oversold", "neutral", "invalid"]) {
    const b = rsiBand(k === "overbought" ? 90 : k === "oversold" ? 10 : k === "neutral" ? 50 : NaN);
    assert.ok(b.key && b.label && b.labelEn && b.color, `${k} 三通道完整`);
  }
});

// ⑤ 价格解析
test("⑤ parsePrices：逗号/分号/空格分隔 + 剔除非正数", () => {
  assert.deepEqual(parsePrices("10,20,-5, ,abc,30"), [10, 20, 30]);
  assert.deepEqual(parsePrices("10;20;30"), [10, 20, 30]);
  assert.deepEqual(parsePrices("10 20 30"), [10, 20, 30]);
  assert.deepEqual(parsePrices([1, -2, 3, 0, 4]), [1, 3, 4], "剔除非正数");
  assert.deepEqual(parsePrices(""), [], "空串→空数组");
  assert.deepEqual(parsePrices(null), [], "null→空数组");
});

// ⑥ 背离检测：数据不足→none，绝不抛
test("⑥ rsiDivergence：数据不足→none；绝不抛", () => {
  assert.equal(rsiDivergence([1, 2, 3], 14).type, "none");
  assert.equal(rsiDivergence([], 14).type, "none");
  // 充足数据也应返回合法 type
  const up = Array.from({ length: 30 }, (_, i) => 100 + i);
  assert.ok(["bullish", "bearish", "none"].includes(rsiDivergence(up, 14).type));
});

// ⑦ rsiSummary：数据不足→valid:false；充足→有效；绝不抛
test("⑦ rsiSummary：数据不足→valid:false；充足→有效", () => {
  assert.deepEqual(rsiSummary({ series: "1,2,3", period: 14 }), { valid: false, count: 3 });
  assert.deepEqual(rsiSummary({ series: "", period: 14 }), { valid: false, count: 0 });
  const up = rsiSummary({ series: RSI_PRESETS.uptrend.series, period: 14 });
  assert.ok(up.valid, "上涨预设有效");
  assert.ok(up.value >= 70, "上涨 RSI≥70");
  assert.equal(up.band, "overbought");
  assert.ok(["bullish", "bearish", "none"].includes(up.divergence));
});

// ⑧ 反空测：预设能区分超买 vs 中性（断言测试非平凡）
test("⑧ 反空测：上涨→超买、震荡→中性（非平凡）", () => {
  const up = rsiSummary({ series: RSI_PRESETS.uptrend.series, period: 14 });
  const mid = rsiSummary({ series: RSI_PRESETS.neutral.series, period: 14 });
  assert.equal(up.band, "overbought", "上涨→超买");
  assert.equal(mid.band, "neutral", "震荡→中性");
  assert.ok(up.value > mid.value, "上涨 RSI 应显著高于震荡");
});

// 额外：RSI_PRESETS 全部可解析且产生合法结果（防预设腐化）
test("RSI_PRESETS 全部可解析且合法", () => {
  for (const p of Object.values(RSI_PRESETS)) {
    const s = rsiSummary({ series: p.series, period: p.period });
    assert.ok(s.valid, `${p.id} 预设应有效`);
    assert.ok(s.value >= 0 && s.value <= 100, `${p.id} RSI 越界`);
    assert.ok(s.bandLabel && s.bandLabelEn, `${p.id} 缺 label`);
  }
});
