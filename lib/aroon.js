// lib/aroon.js — 阿隆指标 Aroon（独立计算器，复用 backtest.aroon 数学，单一事实源），纯函数
//
// Aroon（Wilder）= 领先型趋势指标，衡量价格距最近 N 根高/低点的「领先程度」：
//   Aroon Up   = 100 × (N−1 − 距最高价步数) / (N−1)；Aroon Down 用最低价。
//   值域 [0,100]，越接近 100 表示该方向越领先（价格越贴近近期极值）。
// 衍生：振荡器 Oscillator = Up − Down ∈ [−100,100]，>0 偏多、<0 偏空。
// 信号：Up > Down 偏多、Down > Up 偏空（动量领先指标，常先于价格反转）。
// 需要 OHLC（high/low/close）；首个有效值在 index = period−1。确定性、零外部依赖。教育性参考，非投资建议。
import { aroon as backtestAroon } from "./backtest.js";
import { parseCandles, lastValid } from "./candleInput.js";
import { extendPreset } from "./indicatorChart.js";
export const STORAGE_KEY = "weacond:aroon:v1";

function num(x) {
  const n = typeof x === "number" ? x : parseFloat(String(x));
  return Number.isFinite(n) ? n : 0;
}

// 判定（领先动量方向，供 UI + a11y 颜色）
function classifyAroon(up, down) {
  if (up == null || down == null)
    return { key: "neutral", label: "无数据", labelEn: "No data", color: "text-stone-500" };
  const osc = up - down;
  if (osc > 0)
    return { key: "bullish", label: "上动量领先(偏多)", labelEn: "Up leads (bullish)", color: "text-emerald-600" };
  if (osc < 0)
    return { key: "bearish", label: "下动量领先(偏空)", labelEn: "Down leads (bearish)", color: "text-rose-600" };
  return { key: "neutral", label: "均衡(中性)", labelEn: "Balanced", color: "text-amber-600" };
}

// 综合视图：给定 OHLC 序列 + 周期，输出最新 Aroon Up/Down + 振荡器 + 判定
// 数据不足(< period 根) → {valid:false, count}；绝不抛。
export function aroonSummary(inputs = {}) {
  const { candles, series, period = 14 } = inputs;
  const arr = parseCandles(series != null ? series : candles);
  const p = Math.max(2, Math.round(num(period)) || 14);
  const minLen = p; // 首个有效 Aroon 在 index = p−1，需 p 根
  if (arr.length < minLen) return { valid: false, count: arr.length, minLen };
  const { up, down } = backtestAroon(arr, p);
  const upLast = lastValid(up);
  const downLast = lastValid(down);
  const oscillator = upLast != null && downLast != null ? upLast - downLast : null;
  const band = classifyAroon(upLast, downLast);
  return {
    valid: true,
    up: upLast,
    down: downLast,
    oscillator,
    signal: band.key,
    bandLabel: band.label,
    bandLabelEn: band.labelEn,
    bandColor: band.color,
    count: arr.length,
    period: p,
    // 全序列供图表（页端按有效起点切片再传图；candles 为价格 K 线，up/down 为 0–100 振荡器）
    chart: { up, down, candles: arr },
  };
}

// 预设：常见 Aroon 情景（OHLC，每行 high,low,close）。
export const AROON_PRESETS = {
  uptrend: {
    id: "uptrend",
    label: "强上升(上领先)",
    labelEn: "Uptrend (Up leads)",
    series:
      "101,99,100\n102,100,101\n103,101,102\n105,102,104\n106,104,105\n108,105,107\n109,107,108\n111,108,110\n112,110,111\n114,111,113\n115,113,114\n117,114,116\n118,116,117\n120,117,119\n121,119,120\n123,120,122\n124,122,123\n126,123,125\n127,125,126\n129,126,128\n130,128,129\n132,129,131\n133,131,132\n135,132,134\n136,134,135\n138,135,137\n139,137,138\n141,138,140\n142,140,141",
    period: 14,
  },
  downtrend: {
    id: "downtrend",
    label: "强下降(下领先)",
    labelEn: "Downtrend (Down leads)",
    series:
      "141,139,140\n140,138,139\n138,136,137\n137,135,134\n135,133,133\n134,132,131\n132,130,129\n131,129,128\n129,127,126\n128,126,125\n126,124,123\n125,123,122\n123,121,120\n122,120,119\n120,118,117\n119,117,116\n117,115,114\n116,114,113\n114,112,111\n113,111,110\n111,109,108\n110,108,107\n108,106,105\n107,105,103\n105,103,102\n104,102,101\n102,100,99\n101,99,98\n99,97,96\n98,96,95",
    period: 14,
  },
  reversal: {
    id: "reversal",
    label: "见顶反转(下转领先)",
    labelEn: "Top reversal (Down leads)",
    // 先扬后抑：上涨一段后回落，末端 Aroon Down 领先（动量转空）
    series:
      "101,99,100\n102,100,101\n103,101,102\n105,102,104\n106,104,105\n108,105,107\n109,107,108\n111,108,110\n112,110,111\n114,111,113\n115,113,114\n116,114,115\n113,112,111\n111,110,109\n109,108,107\n107,106,105\n105,104,103\n103,102,101\n101,100,99\n99,98,97\n97,96,95\n95,94,93\n93,92,91\n91,90,89\n89,88,87\n87,86,85\n85,84,83\n83,82,81\n81,80,79\n79,78,77",
    period: 14,
  },
};

// 图表需要更长序列：每个预设前置 10 根同向引导，使 Aroon 起算后(需 p 根)有足够有效点
// （尾窗逐字不变，末值判定不变，分类守卫仍通过）。
for (const p of Object.values(AROON_PRESETS)) p.series = extendPreset(p.series, 10);

export { num };
