// lib/bollinger.js — 布林带（独立计算器，复用 backtest.bollinger 的数学，单一事实源），纯函数
//
// 布林带：中轨 = SMA(close, period)，上下轨 = 中轨 ± k·σ（σ 为该窗口标准差，与 backtest 一致用总体 σ=√(Σ/period)）。
// 衍生：%B = (price−lower)/(upper−lower)，bandwidth = (upper−lower)/mid×100。
// 信号：价格/ %B 突破上轨（>1 / >upper）= 超买/可能见顶；跌破下轨（<0 / <lower）= 超卖/可能见底；收窄 = 变盘。
// 确定性、零外部依赖。教育性参考，非投资建议。
import { bollinger as backtestBollinger } from "./backtest.js";
export const STORAGE_KEY = "weacond:bollinger:v1";

function num(x) {
  const n = typeof x === "number" ? x : parseFloat(String(x));
  return Number.isFinite(n) ? n : 0;
}

// 价格序列 → 数字数组（逗号/分号/空格分隔），剔除非正数
export function parsePrices(prices) {
  const arr = Array.isArray(prices) ? prices : String(prices == null ? "" : prices).split(/[,;\s]+/);
  return arr.map((x) => num(x)).filter((x) => Number.isFinite(x) && x > 0);
}

// 取序列最后一个非 null 值；全 null → null
function lastValid(arr) {
  for (let i = arr.length - 1; i >= 0; i--) {
    if (Number.isFinite(arr[i])) return arr[i];
  }
  return null;
}

// 判定（三通道，供 UI + a11y 颜色）
function classifyBands(pctB, upper, lower, last) {
  if (pctB == null) return { key: "neutral", label: "中性", labelEn: "Neutral", color: "text-amber-600" };
  if (pctB > 1 || last > upper) return { key: "overbought", label: "突破上轨(超买)", labelEn: "Above upper (overbought)", color: "text-rose-600" };
  if (pctB < 0 || last < lower) return { key: "oversold", label: "跌破下轨(超卖)", labelEn: "Below lower (oversold)", color: "text-emerald-600" };
  return { key: "neutral", label: "带内(中性)", labelEn: "Within bands", color: "text-amber-600" };
}

// 综合视图：给定价格序列 + 周期/带宽，输出最新布林带 + %B + bandwidth + 信号
// 数据不足(< period 点) → {valid:false, count}；绝不抛。
export function bollingerSummary(inputs = {}) {
  const { prices, series, candles, period = 20, stdDev = 2 } = inputs;
  // 可选真实 OHLC 蜡烛：提供时以真实 high/low 显示影线，收盘价喂指标数学（指标本就基于收盘价，结果不变）；
  // 缺省回退「收盘价合成蜡烛」(high=low=close)。先滤非正/缺字段，保证 arr 与 realCandles 逐根对齐。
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
  const p = Math.max(2, Math.round(num(period)) || 20);
  const k = num(stdDev) > 0 ? num(stdDev) : 2;
  if (arr.length < p) return { valid: false, count: arr.length, period: p };
  const { mid, upper, lower } = backtestBollinger(realCandles || arr.map((c) => ({ close: c })), p, k);
  const upperLast = lastValid(upper);
  const lowerLast = lastValid(lower);
  const midLast = lastValid(mid);
  const lastPrice = arr[arr.length - 1];
  const bandwidth = midLast ? ((upperLast - lowerLast) / midLast) * 100 : null;
  const pctB =
    upperLast !== lowerLast && upperLast != null
      ? (lastPrice - lowerLast) / (upperLast - lowerLast)
      : null;
  const band = classifyBands(pctB, upperLast, lowerLast, lastPrice);
  return {
    valid: true,
    last: lastPrice,
    upper: upperLast,
    lower: lowerLast,
    mid: midLast,
    pctB,
    bandwidth,
    signal: band.key,
    bandLabel: band.label,
    bandLabelEn: band.labelEn,
    bandColor: band.color,
    count: arr.length,
    period: p,
    stdDev: k,
    chart: {
      close: arr,
      upper,
      mid,
      lower,
      candles: realCandles || arr.map((c) => ({ high: c, low: c, close: c })),
      synthesizedCandles: !realCandles,
    },
  };
}

// 预设：常见布林带情景。
export const BOLLINGER_PRESETS = {
  uptrend: {
    id: "uptrend",
    label: "上涨突破上轨",
    labelEn: "Uptrend (break upper)",
    series: "100,101,102,103,105,107,109,111,113,116,119,122,125,128,131,134,137,140,143,146,150,160",
    period: 20,
    stdDev: 2,
  },
  downtrend: {
    id: "downtrend",
    label: "下跌跌破下轨",
    labelEn: "Downtrend (break lower)",
    series: "150,146,143,140,137,134,131,128,125,122,119,116,113,111,109,107,105,103,102,101,100,85",
    period: 20,
    stdDev: 2,
  },
  squeeze: {
    id: "squeeze",
    label: "窄幅震荡(收窄)",
    labelEn: "Squeeze (narrow)",
    series: "100,100.5,99.5,100,100.3,99.7,100.1,99.9,100.2,99.8,100,100.1,99.9,100,100.2,99.8,100,100.1,99.9,100",
    period: 20,
    stdDev: 2,
  },
};

export { num };
