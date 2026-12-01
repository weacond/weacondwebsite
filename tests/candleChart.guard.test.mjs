// tests/candleChart.guard.test.mjs — 纯 SVG 蜡烛图 lib 的守护测试（node --test，不依赖构建/DOM）。
//
// 锁定 lib/candleChart.js 的不变量：
//   - withOpen 缺 open 时按前一根收盘补（首根用自身收盘）；
//   - layoutCandles 几何：x 递增、yPrice 单调递减、count/蜡烛宽合理；
//   - renderCandleChart 产出合法 <svg> 字符串，含 K 线元素，且无 NaN；
//   - priceTicks / timeTicks 落在合法区间；
//   - 空/不足数据不抛，返回占位 SVG。
// 目的：防「几何/渲染回归 + 静默 NaN 崩溃」。
import { test } from "node:test";
import assert from "node:assert";
import {
  withOpen,
  layoutCandles,
  renderCandleChart,
  priceTicks,
  timeTicks,
} from "../lib/candleChart.js";

// 一段确定性 K 线（high,low,close；无 open，测试推导）
const candles = [
  { high: 105, low: 95, close: 100 },
  { high: 110, low: 100, close: 108 },
  { high: 112, low: 104, close: 105 },
  { high: 108, low: 98, close: 100 },
  { high: 115, low: 100, close: 113 },
];

test("withOpen：缺 open 时按前一根收盘补，首根用自身收盘", () => {
  const out = withOpen(candles);
  assert.ok(out[0].open === out[0].close, "首根 open 应等于自身 close");
  assert.ok(out[1].open === candles[0].close, "第 2 根 open 应等于第 1 根 close");
  for (let i = 1; i < out.length; i++) {
    assert.ok(out[i].open === out[i - 1].close, `第 ${i} 根 open 应等于前一根 close`);
  }
});

test("withOpen：给定 open 时保留，不被覆盖", () => {
  const out = withOpen([{ open: 50, high: 60, low: 40, close: 55 }]);
  assert.ok(out[0].open === 50, "给定 open 应保留");
});

test("layoutCandles：x 递增、yPrice 单调递减、count 与蜡烛宽合理", () => {
  const G = layoutCandles({ candles, width: 600, height: 300 });
  assert.ok(G.count === 5, "count 应等于蜡烛数");
  assert.ok(G.x(1) > G.x(0), "x 应随下标递增");
  // 价高 → y 小（屏幕坐标），故 yPrice(hi) < yPrice(lo)
  assert.ok(G.yPrice(G.priceHi) < G.yPrice(G.priceLo), "yPrice 应单调递减");
  assert.ok(G.candleW >= 1 && G.candleW <= 14, "蜡烛宽应在 [1,14]");
  assert.ok(G.step > 0, "step 应为正");
});

test("renderCandleChart：产出合法 svg 字符串且无 NaN", () => {
  const svg = renderCandleChart({ candles, width: 600, height: 300 });
  assert.ok(svg.startsWith("<svg"), "应为 <svg 开头");
  assert.ok(svg.includes("</svg>"), "应闭合 </svg>");
  assert.ok(!svg.includes("NaN"), "SVG 不得含 NaN（静默崩溃）");
  // 5 根蜡烛 → 5 根影线 <line ... stroke-width="1"> + 5 个实体 <rect>
  const wicks = (svg.match(/stroke-width="1"/g) || []).length;
  assert.ok(wicks >= 5, "应至少 5 根影线，实际 " + wicks);
});

test("renderCandleChart：叠加线（如 supertrend）出现在图中", () => {
  const st = [null, null, 102, 103, 101];
  const svg = renderCandleChart({
    candles,
    overlay: { data: st, color: "#f59e0b", label: "Supertrend" },
    width: 600,
    height: 300,
  });
  assert.ok(svg.includes("#f59e0b"), "叠加线颜色应出现");
  assert.ok(svg.includes('stroke-dasharray'), "叠加线应为虚线");
});

test("renderCandleChart：空数据不抛，返回占位 svg", () => {
  const svg = renderCandleChart({ candles: [], width: 600, height: 300 });
  assert.ok(svg.includes("数据不足"), "空数据应给出占位文案");
  assert.ok(!svg.includes("NaN"), "占位也不得含 NaN");
});

test("priceTicks：刻度落在 [lo,hi] 内且数量合理", () => {
  const ticks = priceTicks(95, 115, 5);
  assert.ok(ticks.length >= 2, "至少 2 条刻度");
  for (const t of ticks) assert.ok(t >= 95 && t <= 115, `刻度 ${t} 应在区间内`);
});

test("timeTicks：下标在 [0,count-1] 且含首尾", () => {
  const t = timeTicks(50, 5);
  assert.ok(t[0] === 0, "应含首下标 0");
  assert.ok(t[t.length - 1] === 49, "应含末下标 count-1");
  for (const i of t) assert.ok(i >= 0 && i < 50, "下标应在区间内");
});

test("renderCandleChart：成交量柱（volume=true）出现在图中", () => {
  const withVol = candles.map((c) => ({ ...c, volume: 1000 }));
  const svg = renderCandleChart({ candles: withVol, volume: true, width: 600, height: 320 });
  assert.ok(svg.includes('opacity="0.7"'), "成交量柱应有半透明填充");
  assert.ok(!svg.includes("NaN"), "含量柱也不得含 NaN");
});
