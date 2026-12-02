// lib/macd.js — MACD 指标（独立计算器，复用 backtest.macd 的数学，单一事实源），纯函数
//
// MACD = EMA(close, fast) − EMA(close, slow)；signal = EMA(MACD, signalPeriod)；histogram = MACD − signal。
// 信号：MACD 上穿 signal = 金叉(看多)，下穿 = 死叉(看空)；MACD>0 多头动能，<0 空头；
//       背离：价格创新高/低而 MACD 未同步（与 RSI 背离同源，但基于趋势）。
// 确定性、零外部依赖。教育性参考，非投资建议。
import { macd as backtestMacd } from "./backtest.js";
export const STORAGE_KEY = "weacond:macd:v1";

function num(x) {
  const n = typeof x === "number" ? x : parseFloat(String(x));
  return Number.isFinite(n) ? n : 0;
}

// 价格序列 → 数字数组（逗号/分号/空格分隔），剔除非正数
export function parsePrices(prices) {
  const arr = Array.isArray(prices) ? prices : String(prices == null ? "" : prices).split(/[,;\s]+/);
  return arr.map((x) => num(x)).filter((x) => Number.isFinite(x) && x > 0);
}

// 取序列最后一个非 null 值
function lastValid(arr) {
  for (let i = arr.length - 1; i >= 0; i--) {
    if (Number.isFinite(arr[i])) return { value: arr[i], index: i };
  }
  return { value: null, index: -1 };
}

// 判定 MACD 信号（三通道，供 UI + a11y 颜色）
function classifyMacd(macdV, signalV, histV) {
  if (macdV == null || signalV == null) return { key: "neutral", label: "中性", labelEn: "Neutral", color: "text-amber-600" };
  if (histV > 0) return { key: "bullish", label: "多头(MACD>signal)", labelEn: "Bullish (MACD>signal)", color: "text-emerald-600" };
  if (histV < 0) return { key: "bearish", label: "空头(MACD<signal)", labelEn: "Bearish (MACD<signal)", color: "text-rose-600" };
  return { key: "neutral", label: "中性", labelEn: "Neutral", color: "text-amber-600" };
}

// 综合视图：给定价格序列 + 参数，输出最新 MACD/signal/histogram + 信号 + 最近交叉
// 数据不足(需 slow+signal 预热) → {valid:false, count}；绝不抛。
export function macdSummary(inputs = {}) {
  const { prices, series, candles, fast = 12, slow = 26, signal = 9 } = inputs;
  // 可选真实 OHLC 蜡烛：提供时以真实 high/low 显示影线，收盘价喂指标数学（MACD 基于收盘价，结果不变）；
  // 缺省回退「收盘价合成蜡烛」。先滤非正/缺字段，保证 arr 与 realCandles 逐根对齐。
  let realCandles = null;
  let arr;
  if (Array.isArray(candles) && candles.length) {
    realCandles = candles
      .filter((c) => c && num(c.close) > 0 && num(c.high) > 0 && num(c.low) > 0)
      .map((c) => ({ high: num(c.high), low: num(c.low), close: num(c.close) }));
    arr = realCandles.map((c) => c.close);
  } else {
    arr = parsePrices(series != null ? series : prices);
  }
  const f = Math.max(1, Math.round(num(fast)) || 12);
  const s = Math.max(1, Math.round(num(slow)) || 26);
  const sig = Math.max(1, Math.round(num(signal)) || 9);
  // 需 slow 根形成慢线 EMA，再加 signal 根形成 signal 线
  const minLen = s + sig;
  if (arr.length < minLen) return { valid: false, count: arr.length, minLen };
  const { macd, signal: signalLine, histogram } = backtestMacd(realCandles || arr.map((c) => ({ close: c })), f, s, sig);
  const mLast = lastValid(macd);
  const sigLast = lastValid(signalLine);
  const histLast = lastValid(histogram);
  const macdV = mLast.value;
  const signalV = sigLast.value;
  const histV = histLast.value;
  // 最近一次交叉（macd 与 signal 异号翻转）
  let crossover = "none";
  let crossoverIndex = -1;
  for (let i = 1; i < histogram.length; i++) {
    if (Number.isFinite(histogram[i]) && Number.isFinite(histogram[i - 1])) {
      if (histogram[i - 1] <= 0 && histogram[i] > 0) {
        crossover = "golden";
        crossoverIndex = i;
      } else if (histogram[i - 1] >= 0 && histogram[i] < 0) {
        crossover = "death";
        crossoverIndex = i;
      }
    }
  }
  const band = classifyMacd(macdV, signalV, histV);
  return {
    valid: true,
    macd: macdV,
    signal: signalV,
    histogram: histV,
    signal_key: band.key,
    bandLabel: band.label,
    bandLabelEn: band.labelEn,
    bandColor: band.color,
    crossover,
    crossoverIndex,
    count: arr.length,
    fast: f,
    slow: s,
    signalPeriod: sig,
    chart: {
      macd,
      signal: signalLine,
      histogram,
      candles: realCandles || arr.map((c) => ({ high: c, low: c, close: c })),
      synthesizedCandles: !realCandles,
    },
  };
}

// 预设：常见 MACD 情景。
export const MACD_PRESETS = {
  golden: {
    id: "golden",
    label: "金叉(看多)",
    labelEn: "Golden cross",
    series: "100,99,98,97,96,95,94,93,92,91,90,91,93,95,98,101,104,108,112,116,120,124,128,132,136,140,144,148,152,156,160,164,168,172,176,180,184,188,192,196",
    fast: 12,
    slow: 26,
    signal: 9,
  },
  bearish: {
    id: "bearish",
    label: "空头动能",
    labelEn: "Bearish momentum",
    series: "100,104,108,112,116,120,124,128,132,136,140,144,148,152,156,160,156,152,148,144,140,136,132,128,124,120,116,112,108,104,100,96,92,88,84,80,76,72,68,64",
    fast: 12,
    slow: 26,
    signal: 9,
  },
  fast: {
    id: "fast",
    label: "快速 MACD(5/13/5)",
    labelEn: "Fast MACD (5/13/5)",
    series: "100,101,100,102,103,102,104,105,104,106,107,106,108,109,108,110,111,110,112,113,112,114,115,114,116",
    fast: 5,
    slow: 13,
    signal: 5,
  },
};

export { num };
