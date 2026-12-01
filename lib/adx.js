// lib/adx.js — 平均趋向指数 ADX（独立计算器，复用 backtest.adx 数学，单一事实源），纯函数
//
// ADX(Wilder)= 趋势强度（与方向无关，值越高越强）；+DI 偏多、−DI 偏空。
// 信号：ADX > 25 视为有趋势，> 50 强趋势；+DI > −DI 偏多、< 偏空。
// 需要 OHLC（high/low/close）。首个有效 ADX 在 index = 2×period−1。确定性、零外部依赖。教育性参考，非投资建议。
import { adx as backtestAdx } from "./backtest.js";
import { parseCandles, lastValid } from "./candleInput.js";
import { extendPreset } from "./indicatorChart.js";
export const STORAGE_KEY = "weacond:adx:v1";

function num(x) {
  const n = typeof x === "number" ? x : parseFloat(String(x));
  return Number.isFinite(n) ? n : 0;
}

// 判定（趋势强度 + 方向），供 UI + a11y 颜色
function classifyAdx(adx, plusDI, minusDI) {
  if (adx == null) return { key: "neutral", label: "无数据", labelEn: "No data", color: "text-stone-500" };
  const dir = plusDI >= minusDI ? "bullish" : "bearish";
  let strength;
  if (adx >= 50) strength = "strong";
  else if (adx >= 25) strength = "trending";
  else strength = "weak";
  const color =
    dir === "bullish"
      ? "text-emerald-600"
      : dir === "bearish"
        ? "text-rose-600"
        : "text-amber-600";
  const label =
    dir === "bullish"
      ? `+DI 主导(${strength})`
      : `−DI 主导(${strength})`;
  const labelEn =
    dir === "bullish"
      ? `+DI leads (${strength})`
      : `−DI leads (${strength})`;
  return { key: `${strength}-${dir}`, label, labelEn, color, strength, dir };
}

// 综合视图：给定 OHLC 序列 + 周期，输出最新 ADX / +DI / −DI + 判定
// 数据不足(≤ 2×period 根)→{valid:false, count}；绝不抛。
export function adxSummary(inputs = {}) {
  const { candles, series, period = 14 } = inputs;
  const arr = parseCandles(series != null ? series : candles);
  const p = Math.max(1, Math.round(num(period)) || 14);
  const minLen = 2 * p + 1; // 首个有效 ADX 在 index = 2p−1，需 2p+1 根
  if (arr.length < minLen) return { valid: false, count: arr.length, minLen };
  const { adx, plusDI, minusDI } = backtestAdx(arr, p);
  const adxLast = lastValid(adx);
  const plusLast = lastValid(plusDI);
  const minusLast = lastValid(minusDI);
  const band = classifyAdx(adxLast, plusLast, minusLast);
  return {
    valid: true,
    adx: adxLast,
    plusDI: plusLast,
    minusDI: minusLast,
    signal: band.key,
    strength: band.strength,
    dir: band.dir,
    bandLabel: band.label,
    bandLabelEn: band.labelEn,
    bandColor: band.color,
    count: arr.length,
    period: p,
    // 全序列供图表（页端 trimLeadingNulls 去预热期 null 再传图）；candles 为原始 OHLC 供 K 线图
    chart: { adx, plusDI, minusDI, candles: arr },
  };
}

// 预设：常见 ADX 情景（OHLC，每行 high,low,close）。
export const ADX_PRESETS = {
  uptrend: {
    id: "uptrend",
    label: "强上升趋势",
    labelEn: "Strong uptrend",
    series:
      "101,98,99\n102,99,101\n103,100,102\n105,101,104\n106,103,105\n108,104,107\n109,106,108\n111,107,110\n112,109,111\n114,110,113\n115,112,114\n117,113,116\n118,115,117\n120,116,119\n121,118,120\n123,119,122\n124,121,123\n126,122,125\n127,124,126\n129,125,128\n130,127,129\n132,128,131\n133,130,132\n135,131,134\n136,133,135\n138,134,137\n139,136,138\n140,137,139\n142,138,141\n143,140,142",
    period: 14,
  },
  downtrend: {
    id: "downtrend",
    label: "强下降趋势",
    labelEn: "Strong downtrend",
    series:
      "138,135,136\n137,134,135\n136,133,134\n134,131,132\n133,130,131\n131,128,129\n130,127,128\n128,125,126\n127,124,125\n125,122,123\n124,121,122\n122,119,120\n121,118,119\n119,116,117\n118,115,116\n116,113,114\n115,112,113\n113,110,111\n112,109,110\n110,107,108\n109,106,107\n107,104,105\n106,103,104\n104,101,102\n103,100,101\n101,98,99\n100,97,98\n99,96,97\n97,94,95\n96,93,94",
    period: 14,
  },
  sideways: {
    id: "sideways",
    label: "震荡(弱趋势)",
    labelEn: "Sideways (weak)",
    series:
      "101,98,99\n99,96,98\n100,97,99\n98,95,97\n99,96,98\n101,98,100\n100,97,99\n98,95,97\n100,97,99\n101,98,100\n99,96,98\n98,95,97\n100,97,99\n101,98,100\n99,96,98\n98,95,97\n100,97,99\n101,98,100\n99,96,98\n100,97,99\n98,95,97\n100,97,99\n101,98,100\n99,96,98\n98,95,97\n100,97,99\n99,96,98\n100,97,99\n98,95,97\n100,97,99",
    period: 14,
  },
};

// 图表需要更长序列：每个预设前置 10 根同向引导，使 ADX 起算后(需 2p+1)有 ≥10 个有效点
// （尾窗逐字不变，末值分类不变，分类守卫仍通过）。
for (const p of Object.values(ADX_PRESETS)) p.series = extendPreset(p.series, 10);

export { num };
