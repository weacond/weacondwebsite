// lib/williams.js — 威廉指标 Williams %R（独立计算器，复用 backtest.williams 数学，单一事实源），纯函数
//
// %R = -100 × (区间最高 − 收盘) / (区间最高 − 区间最低)，值域 [−100, 0]。
// 信号：%R > −20 超买、< −80 超卖；与随机指标 %K 方向相反（%R 在 0 附近为高位）。
// 需要 OHLC（high/low/close）。确定性、零外部依赖。教育性参考，非投资建议。
import { williams as backtestWilliams } from "./backtest.js";
import { parseCandles, lastValid } from "./candleInput.js";
import { extendPreset } from "./indicatorChart.js";
export const STORAGE_KEY = "weacond:williams:v1";

function num(x) {
  const n = typeof x === "number" ? x : parseFloat(String(x));
  return Number.isFinite(n) ? n : 0;
}

// 判定（%R 超买/超卖/中性），供 UI + a11y 颜色
function classifyWilliams(r) {
  if (r == null || Number.isNaN(r)) return { key: "neutral", label: "中性", labelEn: "Neutral", color: "text-amber-600" };
  if (r > -20) return { key: "overbought", label: "超买(>−20)", labelEn: "Overbought (>-20)", color: "text-rose-600" };
  if (r < -80) return { key: "oversold", label: "超卖(<−80)", labelEn: "Oversold (<-80)", color: "text-emerald-600" };
  return { key: "neutral", label: "中性", labelEn: "Neutral", color: "text-amber-600" };
}

// 综合视图：给定 OHLC 序列 + 周期，输出最新 %R + 判定
// 数据不足(< period 根)→{valid:false, count}；绝不抛。
export function williamsSummary(inputs = {}) {
  const { candles, series, period = 14 } = inputs;
  const arr = parseCandles(series != null ? series : candles);
  const p = Math.max(1, Math.round(num(period)) || 14);
  const minLen = p;
  if (arr.length < minLen) return { valid: false, count: arr.length, minLen };
  const out = backtestWilliams(arr, p);
  const rLast = lastValid(out);
  const band = classifyWilliams(rLast);
  return {
    valid: true,
    r: rLast,
    signal: band.key,
    bandLabel: band.label,
    bandLabelEn: band.labelEn,
    bandColor: band.color,
    count: arr.length,
    period: p,
    // 全序列供图表；candles 为原始 OHLC（供 K 线图）
    chart: { candles: arr, r: out },
  };
}

// 预设：常见 Williams %R 情景（OHLC，每行 high,low,close）。
export const WILLIAMS_PRESETS = {
  overbought: {
    id: "overbought",
    label: "高位超买",
    labelEn: "Overbought (high)",
    series:
      "101,98,99\n102,99,101\n103,100,102\n105,101,104\n106,103,105\n108,104,107\n109,106,108\n111,107,110\n112,109,111\n114,110,113\n115,112,114\n117,113,116\n118,115,117\n120,116,119\n121,118,120\n123,119,122",
    period: 14,
  },
  oversold: {
    id: "oversold",
    label: "低位超卖",
    labelEn: "Oversold (low)",
    series:
      "123,120,122\n122,119,121\n121,118,120\n119,116,118\n118,115,117\n116,113,115\n115,112,114\n113,110,112\n112,109,111\n110,107,109\n109,106,108\n107,104,106\n106,103,105\n104,101,103\n103,100,102\n101,98,100",
    period: 14,
  },
  neutral: {
    id: "neutral",
    label: "中部震荡",
    labelEn: "Neutral (range)",
    series:
      "101,98,100\n100,97,99\n102,99,101\n99,96,98\n101,98,100\n100,97,99\n102,99,101\n99,96,98\n101,98,100\n100,97,99\n102,99,101\n99,96,98\n101,98,100\n100,97,99\n102,99,101\n100,97,99",
    period: 14,
  },
};

// 图表需要更长序列：每个预设前置 16 根同向引导，使 %R 起算后有 ≥16 个有效点
// （尾窗逐字不变，末值分类不变，分类守卫仍通过）。
for (const p of Object.values(WILLIAMS_PRESETS)) p.series = extendPreset(p.series, 16);

export { num };
