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
  clampViewport,
  zoomViewport,
  panViewport,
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

// ── 视口数学（缩放/平移/钳制）：组件交互的纯函数，单一事实源、可单测 ──────────
test("clampViewport：输出 0≤start≤end≤count-1 且窗口≥minSpan", () => {
  for (const [s, e] of [[0, 3], [48, 52], [-5, 10], [100, 200], [30, 30], [NaN, NaN]]) {
    const [cs, ce] = clampViewport(s, e, 50, 5);
    assert.ok(cs >= 0 && ce <= 49, `[${s},${e}] 应落在边界内 → [${cs},${ce}]`);
    assert.ok(cs <= ce, "start 应≤end");
    assert.ok(ce - cs + 1 >= 5, "窗口应≥minSpan(5)");
  }
});

test("clampViewport：count<minSpan 时取全量；count=0 → [0,0]", () => {
  const [cs, ce] = clampViewport(0, 0, 3, 5);
  assert.ok(cs === 0 && ce === 2, "count=3<5 应取全量 [0,2]");
  assert.ok(clampViewport(0, 0, 0, 5).join(",") === "0,0", "count=0 → [0,0]");
});

test("zoomViewport：放大/缩小窗口、围绕锚点、越界钳制", () => {
  const zIn = zoomViewport(10, 40, 100, 0.5, 0.5, 5);
  assert.ok(zIn[1] - zIn[0] + 1 < 31, "放大后窗口应更小");
  assert.ok(zIn[1] - zIn[0] + 1 >= 5, "窗口仍≥minSpan");
  const mid = (zIn[0] + zIn[1]) / 2;
  assert.ok(Math.abs(mid - 25.5) <= 1, `锚点 0.5 中点应≈25.5，实际 ${mid}`);
  const zOut = zoomViewport(0, 4, 100, 3, 0.5, 5);
  assert.ok(zOut[1] - zOut[0] + 1 > 5, "缩小后窗口应更大");
  const big = zoomViewport(0, 4, 100, 100, 0.5, 5);
  assert.ok(big[0] === 0 && big[1] === 99, "大幅缩小应钳到全量 [0,99]");
});

test("panViewport：平移并按边界钳制、窗口不变", () => {
  const [ps, pe] = panViewport(10, 40, 100, 20, 5);
  assert.ok(ps === 30 && pe === 60, "右移 20 → [30,60]");
  const right = panViewport(10, 40, 100, 1000, 5);
  assert.ok(right[1] === 99 && right[1] - right[0] + 1 >= 5, "右移到头钳到 99 且窗口≥minSpan");
  const left = panViewport(10, 40, 100, -1000, 5);
  assert.ok(left[0] === 0, "左移到头钳到 0");
});

test("renderCandleChart：窗口子集渲染仍为合法 svg 且无 NaN（缩放路径不破）", () => {
  const svg = renderCandleChart({ candles: candles.slice(1, 4), width: 600, height: 300 });
  assert.ok(svg.startsWith("<svg") && svg.includes("</svg>"), "窗口渲染应为合法 svg");
  assert.ok(!svg.includes("NaN"), "窗口渲染不得含 NaN");
});
