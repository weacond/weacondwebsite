// lib/stochastic.js — 随机指标 Stochastic（独立计算器，复用 backtest.stochastic 数学，单一事实源），纯函数
//
// %K = 100 × (close − lowestLow) / (highestHigh − lowestLow) over kPeriod；%D = SMA(%K, dPeriod)。
// 信号：%K > 80 超买、< 20 超卖；%K 上穿 %D = 金叉(看多)，下穿 = 死叉(看空)。
// 需要 OHLC（high/low/close）。确定性、零外部依赖。教育性参考，非投资建议。
import { stochastic as backtestStochastic } from "./backtest.js";
import { parseCandles, lastValid } from "./candleInput.js";
import { extendPreset } from "./indicatorChart.js";
export const STORAGE_KEY = "weacond:stochastic:v1";

function num(x) {
  const n = typeof x === "number" ? x : parseFloat(String(x));
  return Number.isFinite(n) ? n : 0;
}

// 判定（%K 超买/超卖 + %K 对 %D 方向），供 UI + a11y 颜色
function classifyStoch(k, d) {
  if (k == null || d == null) return { key: "neutral", label: "中性", labelEn: "Neutral", color: "text-amber-600" };
  if (k > 80) return { key: "overbought", label: "超买(>80)", labelEn: "Overbought (>80)", color: "text-rose-600" };
  if (k < 20) return { key: "oversold", label: "超卖(<20)", labelEn: "Oversold (<20)", color: "text-emerald-600" };
  return { key: "neutral", label: "中性", labelEn: "Neutral", color: "text-amber-600" };
}

// 综合视图：给定 OHLC 序列 + 周期，输出最新 %K/%D + 判定 + 最近交叉
// 数据不足(< kPeriod+dPeriod−1 根)→{valid:false, count}；绝不抛。
export function stochasticSummary(inputs = {}) {
  const { candles, series, kPeriod = 14, dPeriod = 3 } = inputs;
  const arr = parseCandles(series != null ? series : candles);
  const kp = Math.max(1, Math.round(num(kPeriod)) || 14);
  const dp = Math.max(1, Math.round(num(dPeriod)) || 3);
  const minLen = kp + dp - 1;
  if (arr.length < minLen) return { valid: false, count: arr.length, minLen };
  const { k, d } = backtestStochastic(arr, kp, dp);
  const kLast = lastValid(k);
  const dLast = lastValid(d);
  // 最近一次 %K 与 %D 交叉
  let crossover = "none";
  for (let i = 1; i < k.length; i++) {
    if (Number.isFinite(k[i]) && Number.isFinite(k[i - 1]) && Number.isFinite(d[i]) && Number.isFinite(d[i - 1])) {
      if (k[i - 1] <= d[i - 1] && k[i] > d[i]) crossover = "golden";
      else if (k[i - 1] >= d[i - 1] && k[i] < d[i]) crossover = "death";
    }
  }
  const band = classifyStoch(kLast, dLast);
  return {
    valid: true,
    k: kLast,
    d: dLast,
    signal: band.key,
    bandLabel: band.label,
    bandLabelEn: band.labelEn,
    bandColor: band.color,
    crossover,
    count: arr.length,
    kPeriod: kp,
    dPeriod: dp,
    // 全序列供图表（页端 trimLeadingNulls 去预热期 null 再传图）
    // candles 为原始 OHLC（供 K 线图），closes 为收盘价序列（兼容旧消费方）
    chart: { closes: arr.map((c) => c.close), candles: arr, k, d },
  };
}

// 预设：常见随机指标情景（OHLC，每行 high,low,close）。
export const STOCH_PRESETS = {
  overbought: {
    id: "overbought",
    label: "高位超买",
    labelEn: "Overbought (high)",
    series:
      "101,98,99\n102,99,101\n103,100,102\n105,101,104\n106,103,105\n108,104,107\n109,106,108\n111,107,110\n112,109,111\n114,110,113\n115,112,114\n117,113,116\n118,115,117\n120,116,119\n121,118,120\n123,119,122",
    kPeriod: 14,
    dPeriod: 3,
  },
  oversold: {
    id: "oversold",
    label: "低位超卖",
    labelEn: "Oversold (low)",
    series:
      "121,118,120\n120,117,119\n119,116,118\n117,114,116\n116,113,115\n114,111,113\n113,110,112\n111,108,110\n110,107,109\n108,105,107\n107,104,106\n105,102,104\n104,101,103\n102,99,101\n101,98,100\n99,96,98",
    kPeriod: 14,
    dPeriod: 3,
  },
  quick: {
    id: "quick",
    label: "快速随机(3/1)",
    labelEn: "Fast Stochastic (3/1)",
    series:
      "100,98,99\n101,99,100\n100,98,99\n102,100,101\n103,101,102\n102,100,101\n104,102,103\n105,103,104\n104,102,103\n106,104,105\n107,105,106\n106,104,105\n108,106,107\n109,107,108\n108,106,107",
    kPeriod: 3,
    dPeriod: 1,
  },
};

// 图表需要更长序列：每个预设前置 16 根同向引导，使 %D 起算后有 ≥16 个有效点
// （尾窗逐字不变，末值分类不变，分类守卫仍通过）。
for (const p of Object.values(STOCH_PRESETS)) p.series = extendPreset(p.series, 16);

export { num };
