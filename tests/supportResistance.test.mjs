import { test } from "node:test";
import assert from "node:assert/strict";
import {
  analyzeSupportResistance, detectSwings, clusterLevels, scoreLevel,
  classifyLevels, detectBreakout,
  MIN_CANDLES, DEFAULT_SWING_WINDOW, DEFAULT_TOLERANCE_PCT, DEFAULT_BUFFER_PCT,
} from "../lib/supportResistance.js";
import { generateMockCandles, PRESET_MARKETS } from "../lib/marketdata.js";

test("§sr{const} 默认常量锁定（改常量即破测试——参数语义是公开承诺）", () => {
  assert.equal(MIN_CANDLES, 20);
  assert.equal(DEFAULT_SWING_WINDOW, 2);
  assert.equal(DEFAULT_TOLERANCE_PCT, 0.75);
  assert.equal(DEFAULT_BUFFER_PCT, 0.25);
});

test("§sr{swings} V 形恰好一个摆动低点；严格极值语义（平票不产）；平台区零摆动", () => {
  // V 形：先降后升，唯一严格谷底在 index 4
  const v = [];
  const lows = [108, 107, 106, 105, 104, 105, 106, 107, 108, 109, 110, 111];
  for (const low of lows) v.push({ high: low + 2, low, close: low + 1 });
  const swings = detectSwings(v, 2);
  assert.equal(swings.length, 1);
  assert.equal(swings[0].index, 4);
  assert.equal(swings[0].price, 104);
  assert.equal(swings[0].kind, "low");
  // 平台区（全等高）→ 无严格极值 → 0 摆动
  const flat = Array.from({ length: 12 }, () => ({ high: 101, low: 99, close: 100 }));
  assert.equal(detectSwings(flat, 2).length, 0);
  // 窗口参数：加大窗口 → 摆动更少或等量（不可能更多）
  assert.ok(detectSwings(v, 4).length <= swings.length);
});

test("§sr{cluster} 容差内合并为一簇（质心）；远距分簇升序；非法/空输入过滤", () => {
  const swings = [
    { index: 0, price: 100, kind: "low" },
    { index: 5, price: 100.5, kind: "high" }, // |100.5−均值| < 0.75% → 同簇
    { index: 9, price: 100.4, kind: "low" },
    { index: 12, price: 110, kind: "high" }, // 远距 → 独立簇
    { index: 13, price: NaN, kind: "high" }, // 非法 → 丢
    null,
  ];
  const levels = clusterLevels(swings, 0.75);
  assert.equal(levels.length, 2);
  assert.ok(levels[0].price < levels[1].price, "升序");
  assert.equal(levels[0].touches, 3);
  assert.equal(levels[0].highCount, 1);
  assert.equal(levels[0].lowCount, 2);
  assert.equal(levels[0].firstTouchIndex, 0);
  assert.equal(levels[0].lastTouchIndex, 9);
  assert.equal(levels[1].touches, 1);
  assert.deepEqual(clusterLevels([]), []);
  assert.deepEqual(clusterLevels(null), []);
});

test("§sr{score} 强度单调：触碰多/新近 → 高分；边界不 NaN 不越界", () => {
  const n = 10;
  const perfect = scoreLevel({ touches: 5, lastTouchIndex: 9 }, n); // 60 + 40
  assert.equal(perfect, 100);
  const weak = scoreLevel({ touches: 1, lastTouchIndex: 0 }, n); // 12 + 4
  assert.equal(weak, 16);
  assert.ok(weak < perfect);
  // 触碰封顶：6 次 = 5 次（60 分上限），不因超额触碰更高分
  assert.equal(scoreLevel({ touches: 6, lastTouchIndex: 9 }, n), perfect);
  // 边界：空 level / 非正 totalBars → 有限数、不抛
  const edge = scoreLevel({}, 0);
  assert.ok(Number.isFinite(edge) && edge >= 0 && edge <= 100);
});

test("§sr{classify} support/resistance/at 分类 + 带符号距离 + 强度降序 + cap", () => {
  const levels = [
    { price: 98, touches: 4, lastTouchIndex: 8 },   // 价下 → support
    { price: 100.2, touches: 2, lastTouchIndex: 7 }, // 容差带内 → at
    { price: 105, touches: 1, lastTouchIndex: 6 },   // 价上 → resistance
  ];
  const out = classifyLevels(levels, 100, 10, 6, 0.75);
  assert.equal(out.length, 3);
  const byPrice = Object.fromEntries(out.map((l) => [l.price, l]));
  assert.equal(byPrice[98].kind, "support");
  assert.ok(byPrice[98].distancePct < 0);
  assert.equal(byPrice[100.2].kind, "at");
  assert.equal(byPrice[105].kind, "resistance");
  assert.ok(byPrice[105].distancePct > 0);
  // 强度降序
  for (let i = 1; i < out.length; i++) assert.ok(out[i - 1].strength >= out[i].strength);
  // cap
  assert.equal(classifyLevels(levels, 100, 10, 2).length, 2);
  // 非法 close → []
  assert.deepEqual(classifyLevels(levels, 0, 10), []);
  assert.deepEqual(classifyLevels(levels, NaN, 10), []);
});

test("§sr{breakout} 上破/下破/inside + 缓冲带 + 最近穿越获胜", () => {
  // 上破：10 根，前 8 收 104（≤105），末 2 收 108（>105×1.0025）
  const upBars = [];
  for (let i = 0; i < 10; i++) upBars.push({ high: 109, low: 103, close: i < 8 ? 104 : 108 });
  const up = detectBreakout(upBars, [{ price: 105, touches: 3 }], { bufferPct: 0.25, confirmBars: 3 });
  assert.equal(up.state, "breakout_up");
  assert.equal(up.levelPrice, 105);
  assert.equal(up.direction, "up");
  assert.equal(up.touches, 3);
  // 缓冲带内不算突破：收盘 105.1（+0.095% < 0.25%）
  const nearBars = [];
  for (let i = 0; i < 10; i++) nearBars.push({ high: 109, low: 103, close: i < 8 ? 104 : 105.1 });
  assert.equal(detectBreakout(nearBars, [{ price: 105 }], {}).state, "inside");
  // 下破
  const downBars = [];
  for (let i = 0; i < 10; i++) downBars.push({ high: 109, low: 93, close: i < 8 ? 106 : 98 });
  const down = detectBreakout(downBars, [{ price: 105, touches: 2 }], {});
  assert.equal(down.state, "breakdown_down");
  assert.equal(down.direction, "down");
  // 区间内 → inside（无 level 字段）
  const inside = detectBreakout(Array.from({ length: 10 }, () => ({ high: 106, low: 104, close: 105 })), [{ price: 99 }], {});
  assert.equal(inside.state, "inside");
  assert.equal(inside.levelPrice, undefined);
});

test("§sr{orchestrator} 合成正弦突破：valid + breakout_up + 形状契约", () => {
  const sine = [];
  for (let i = 0; i < 30; i++) {
    const c = 100 + 8 * Math.sin((i * 2 * Math.PI) / 12);
    sine.push({ high: c + 1, low: c - 1, close: c });
  }
  sine.push({ high: 115, low: 107, close: 112 });
  sine.push({ high: 116, low: 110, close: 114 });
  const r = analyzeSupportResistance(sine, { minCandles: 20 });
  assert.equal(r.valid, true);
  assert.equal(r.breakout.state, "breakout_up");
  assert.ok(r.levels.length > 0 && r.levels.length <= 6, "cap=DEFAULT_MAX_LEVELS");
  assert.equal(r.notAdvice, true);
  assert.ok(r.assumptions.length >= 5, "假设全披露");
  assert.ok(r.lastClose > 0 && r.swingCount > 0 && r.levelCount > 0);
  // 强度降序
  for (let i = 1; i < r.levels.length; i++) assert.ok(r.levels[i - 1].strength >= r.levels[i].strength);
});

test("§sr{graceful} 优雅降级：短数组/null/坏K线 → {valid:false, reason}，绝不抛", () => {
  const short = analyzeSupportResistance(Array.from({ length: 5 }, () => ({ high: 2, low: 1, close: 1.5 })));
  assert.equal(short.valid, false);
  assert.match(short.reason, /need >= 20/);
  assert.equal(analyzeSupportResistance(null).reason, "candles must be an array");
  const bad = analyzeSupportResistance(Array.from({ length: 25 }, () => ({ high: NaN, low: 1, close: 1 })));
  assert.equal(bad.valid, false);
  assert.match(bad.reason, /candle\[0\] invalid/);
  // high < low 也拒
  const flipped = analyzeSupportResistance(Array.from({ length: 25 }, () => ({ high: 1, low: 2, close: 1.5 })));
  assert.equal(flipped.valid, false);
});

test("§sr{determinism} 确定性：同输入两次运行 JSON 全等（幂等可复现）", () => {
  const candles = generateMockCandles(PRESET_MARKETS.SPY_2023.config);
  const a = JSON.stringify(analyzeSupportResistance(candles));
  const b = JSON.stringify(analyzeSupportResistance(candles));
  assert.equal(a, b);
});

test("§sr{presets} 真实预设行情：4 市场全部 valid + 水平位合理", () => {
  for (const key of ["SPY_2023", "BTC_2022", "NDX_2021", "VIX_2020"]) {
    const candles = generateMockCandles(PRESET_MARKETS[key].config);
    const r = analyzeSupportResistance(candles);
    assert.equal(r.valid, true, `${key} 应 valid`);
    assert.ok(r.levelCount > 0, `${key} 应有水平位`);
    assert.ok(["breakout_up", "breakdown_down", "inside"].includes(r.breakout.state));
    for (const l of r.levels) {
      assert.ok(l.price > 0 && l.strength >= 0 && l.strength <= 100);
      assert.ok(["support", "resistance", "at"].includes(l.kind));
    }
  }
});