// lib/supertrend.js — 超级趋势 Supertrend（独立计算器，复用 backtest.supertrend 数学，单一事实源），纯函数
//
// Supertrend（Wilder）= 基于 ATR 的趋势跟踪系统：
//   基准上轨 = (high+low)/2 + mult×ATR，下轨 = (high+low)/2 − mult×ATR，
//   经「只向有利方向移动」的过滤后得 finalUpper/finalLower；
//   收盘 > 上一根 Supertrend → 翻多(up)，收盘 < 上一根 → 翻空(down)，方向持久化。
// 信号：direction=up 多头（看涨）、down 空头（看跌）。
// 需要 OHLC（high/low/close）；首个有效值在 index = period−1（ATR 预热）。确定性、零外部依赖。教育性参考，非投资建议。
import { supertrend as backtestSupertrend } from "./backtest.js";
import { parseCandles, lastValid } from "./candleInput.js";
import { extendPreset } from "./indicatorChart.js";
export const STORAGE_KEY = "weacond:supertrend:v1";

function num(x) {
  const n = typeof x === "number" ? x : parseFloat(String(x));
  return Number.isFinite(n) ? n : 0;
}

// 取序列最后一个非 null 的方向
function lastDir(dir) {
  for (let i = dir.length - 1; i >= 0; i--) {
    if (dir[i] === "up" || dir[i] === "down") return dir[i];
  }
  return null;
}

// 判定（趋势方向，供 UI + a11y 颜色）
function classifySupertrend(direction, value) {
  if (direction == null || value == null)
    return { key: "neutral", label: "无数据", labelEn: "No data", color: "text-stone-500" };
  if (direction === "up")
    return { key: "bullish", label: "多头(看涨)", labelEn: "Long (bullish)", color: "text-emerald-600" };
  return { key: "bearish", label: "空头(看跌)", labelEn: "Short (bearish)", color: "text-rose-600" };
}

// 综合视图：给定 OHLC 序列 + 周期/倍数，输出最新 Supertrend 线 + 方向 + 判定
// 数据不足(< period+1 根) → {valid:false, count}；绝不抛。
export function supertrendSummary(inputs = {}) {
  const { candles, series, period = 10, mult = 3 } = inputs;
  const arr = parseCandles(series != null ? series : candles);
  const p = Math.max(1, Math.round(num(period)) || 10);
  const m = num(mult) > 0 ? num(mult) : 3;
  const minLen = p + 1; // 首个有效 Supertrend 在 index = p−1，需 p+1 根方有方向
  if (arr.length < minLen) return { valid: false, count: arr.length, minLen };
  const { supertrend: st, direction } = backtestSupertrend(arr, p, m);
  const stLast = lastValid(st);
  const dir = lastDir(direction);
  const band = classifySupertrend(dir, stLast);
  const lastClose = arr[arr.length - 1].close;
  // 价格相对趋势线的位置：收盘在 Supertrend 之上为多头，之下为空头
  const above = stLast != null ? lastClose > stLast : null;
  return {
    valid: true,
    supertrend: stLast,
    direction: dir,
    above,
    signal: band.key,
    bandLabel: band.label,
    bandLabelEn: band.labelEn,
    bandColor: band.color,
    count: arr.length,
    period: p,
    mult: m,
    // 全序列供图表（页端按有效起点切片再传图）
    chart: { close: arr.map((c) => c.close), supertrend: st, direction, candles: arr },
  };
}

// 预设：常见 Supertrend 情景（OHLC，每行 high,low,close）。
export const SUPERTREND_PRESETS = {
  uptrend: {
    id: "uptrend",
    label: "强上升趋势",
    labelEn: "Strong uptrend",
    series:
      "101,99,100\n102,100,101\n103,101,102\n105,102,104\n106,104,105\n108,105,107\n109,107,108\n111,108,110\n112,110,111\n114,111,113\n115,113,114\n117,114,116\n118,116,117\n120,117,119\n121,119,120\n123,120,122\n124,122,123\n126,123,125\n127,125,126\n129,126,128\n130,128,129\n132,129,131\n133,131,132\n135,132,134\n136,134,135\n138,135,137\n139,137,138\n141,138,140\n142,140,141\n144,141,143",
    period: 10,
    mult: 3,
  },
  downtrend: {
    id: "downtrend",
    label: "强下降趋势",
    labelEn: "Strong downtrend",
    series:
      "139,137,138\n138,136,137\n137,135,136\n135,133,134\n134,132,133\n132,130,131\n131,129,130\n129,127,128\n128,126,127\n126,124,125\n125,123,124\n123,121,122\n122,120,121\n120,118,119\n119,117,118\n117,115,116\n116,114,115\n114,112,113\n113,111,112\n111,109,110\n110,108,109\n108,106,107\n107,105,106\n105,103,104\n104,102,103\n102,100,101\n101,99,100\n99,97,98\n98,96,97\n96,94,95",
    period: 10,
    mult: 3,
  },
  choppy: {
    id: "choppy",
    label: "震荡(无趋势)",
    labelEn: "Choppy (no trend)",
    series:
      "101,98,99\n99,96,97\n100,97,98\n102,99,100\n100,97,98\n99,96,97\n101,98,99\n102,99,100\n100,97,98\n99,96,97\n101,98,99\n102,99,100\n100,97,98\n99,96,97\n101,98,99\n102,99,100\n100,97,98\n99,96,97\n101,98,99\n102,99,100\n100,97,98\n99,96,97\n101,98,99\n102,99,100\n100,97,98\n99,96,97\n101,98,99\n102,99,100\n100,97,98\n99,96,97",
    period: 10,
    mult: 3,
  },
};

// 图表需要更长序列：每个预设前置 10 根同向引导，使 Supertrend 起算后(需 p+1)有足够有效点
// （尾窗逐字不变，末值方向不变，分类守卫仍通过）。
for (const p of Object.values(SUPERTREND_PRESETS)) p.series = extendPreset(p.series, 10);

export { num };
