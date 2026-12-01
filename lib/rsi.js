// lib/rsi.js — RSI 相对强弱指标（Wilder 平滑）+ 超买/超卖判定 + 背离检测，纯函数
//
// 概念：RSI = 100 − 100/(1+RS)，RS = 平均涨幅 / 平均跌幅（Wilder 平滑，非 SMA）。
//   · 经典阈值：>70 超买、<30 超卖、其间中性。
//   · 背离：价格创新高/新低而 RSI 未同步 → 顶背离（看跌）/ 底背离（看涨）。
// 与 lib/backtest.js 的 rsi() 算法【完全一致】（Wilder 平滑，首个有效值落在 index=period，
// 需 period+1 个点），保证全站 RSI 结果跨页一致；本模块额外支持价格序列解析与判定/背离。
// 确定性、零外部依赖。教育性参考，非投资建议。
export const STORAGE_KEY = "weacond:rsi:v1";

function num(x) {
  const n = typeof x === "number" ? x : parseFloat(String(x));
  return Number.isFinite(n) ? n : 0;
}

// 把价格序列解析为数字数组（数组或逗号/分号/空格分隔字符串）；非正数（≤0）剔除。
export function parsePrices(prices) {
  const arr = Array.isArray(prices)
    ? prices
    : String(prices == null ? "" : prices).split(/[,;\s]+/);
  return arr.map((x) => num(x)).filter((x) => Number.isFinite(x) && x > 0);
}

// Wilder 平滑 RSI 序列——与 lib/backtest.js 的 rsi() 逐位一致（保证全站一致）。
// @param {number[]} prices 收盘价序列（>0，预热期 <period+1 全为 null）
// @param {number} period 周期，默认 14
// @returns {number[]} 与 prices 等长；预热期（前 period 个）为 null，首个有效值在 index=period
export function rsi(prices, period = 14) {
  const p = Math.max(1, Math.round(num(period)) || 14);
  const data = parsePrices(prices);
  const result = new Array(data.length).fill(null);
  if (data.length <= p) return result; // 数据不足以形成 RSI（首个有效值需 index=p，故需 p+1 点）
  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= p; i++) {
    const diff = data[i] - data[i - 1];
    if (diff > 0) gains += diff;
    else losses -= diff;
  }
  let avgGain = gains / p;
  let avgLoss = losses / p;
  result[p] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = p + 1; i < data.length; i++) {
    const diff = data[i] - data[i - 1];
    avgGain = (avgGain * (p - 1) + Math.max(diff, 0)) / p;
    avgLoss = (avgLoss * (p - 1) + Math.max(-diff, 0)) / p;
    result[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return result;
}

// 最新 RSI 值（从尾部跳过预热 null）；序列不足 → null。
export function latestRsi(prices, period = 14) {
  const series = rsi(prices, period);
  for (let i = series.length - 1; i >= 0; i--) {
    if (Number.isFinite(series[i])) return series[i];
  }
  return null;
}

// 超买/超卖判定（三通道：key/label/labelEn/color，供 UI + a11y 颜色）。
// 非法值（NaN/非数字）→ invalid。
export function rsiBand(value, overbought = 70, oversold = 30) {
  const raw = value;
  const v = num(raw);
  if (raw === null || raw === undefined || Number.isNaN(raw)) {
    return { key: "invalid", label: "无效", labelEn: "Invalid", color: "text-slate-400" };
  }
  if (v >= overbought) return { key: "overbought", label: "超买", labelEn: "Overbought", color: "text-rose-600" };
  if (v <= oversold) return { key: "oversold", label: "超卖", labelEn: "Oversold", color: "text-emerald-600" };
  return { key: "neutral", label: "中性", labelEn: "Neutral", color: "text-amber-600" };
}
// 背离检测：把近端窗口(2×lookback 个有效点)分为「较早」与「最近」两半，比较价格/RSI 极值。
//   · 顶背离(看跌)：最近价格高 > 较早价格高，但最近 RSI 高 < 较早 RSI 高。
//   · 底背离(看涨)：最近价格低 < 较早价格低，但最近 RSI 低 > 较早 RSI 低。
// 数据不足(有效点 < 2×lookback)→ {type:"none", reason:"insufficient"}；绝不抛。
export function rsiDivergence(prices, period = 14, lookback = 4) {
  const p = Math.max(1, Math.round(num(period)) || 14);
  const data = parsePrices(prices);
  const series = rsi(data, p);
  const pts = [];
  for (let i = 0; i < data.length; i++) {
    if (Number.isFinite(series[i])) pts.push({ price: data[i], rsi: series[i] });
  }
  const lb = Math.max(2, Math.round(num(lookback)) || 4);
  if (pts.length < lb * 2) return { type: "none", reason: "insufficient" };
  const recent = pts.slice(pts.length - lb);
  const older = pts.slice(pts.length - lb * 2, pts.length - lb);
  const maxP = (a) => Math.max(...a.map((x) => x.price));
  const minP = (a) => Math.min(...a.map((x) => x.price));
  const maxR = (a) => Math.max(...a.map((x) => x.rsi));
  const minR = (a) => Math.min(...a.map((x) => x.rsi));
  if (maxP(recent) > maxP(older) && maxR(recent) < maxR(older)) return { type: "bearish", reason: "top_divergence" };
  if (minP(recent) < minP(older) && minR(recent) > minR(older)) return { type: "bullish", reason: "bottom_divergence" };
  return { type: "none" };
}

// 综合视图：给定价格序列 + 周期，输出最新 RSI、判定、背离、序列。
// 数据不足(period+1 点) → {valid:false, count}；绝不抛。
export function rsiSummary(inputs = {}) {
  const { prices, series, period = 14, overbought = 70, oversold = 30, lookback = 4 } = inputs;
  const arr = parsePrices(series != null ? series : prices);
  const p = Math.max(1, Math.round(num(period)) || 14);
  if (arr.length <= p) return { valid: false, count: arr.length };
  const rsiSeries = rsi(arr, p);
  const value = latestRsi(arr, p);
  if (value == null) return { valid: false, count: arr.length };
  const band = rsiBand(value, overbought, oversold);
  const div = rsiDivergence(arr, p, lookback);
  return {
    valid: true,
    value,
    band: band.key,
    bandLabel: band.label,
    bandLabelEn: band.labelEn,
    bandColor: band.color,
    divergence: div.type,
    count: arr.length,
    period: p,
    series: rsiSeries,
    firstValidIndex: p,
    overbought,
    oversold,
  };
}

// 预设：常见 RSI 情景（价格序列示例，含超买/超卖/背离）。
export const RSI_PRESETS = {
  uptrend: {
    id: "uptrend",
    label: "上涨趋势(超买)",
    labelEn: "Uptrend (overbought)",
    series: "100,101,102,103,104,105,106,107,108,109,110,111,112,113,114,115,116,117,118,119",
    period: 14,
  },
  downtrend: {
    id: "downtrend",
    label: "下跌趋势(超卖)",
    labelEn: "Downtrend (oversold)",
    series: "119,118,117,116,115,114,113,112,111,110,109,108,107,106,105,104,103,102,101,100",
    period: 14,
  },
  neutral: {
    id: "neutral",
    label: "震荡(中性)",
    labelEn: "Sideways (neutral)",
    series: "100,101,99,101,100,102,98,100,101,99,100,101,99,100,102,98,100,101,99,100",
    period: 14,
  },
  momentumExhaustion: {
    id: "momentumExhaustion",
    label: "高位动量衰竭",
    labelEn: "Momentum exhaustion (high RSI)",
    // 强涨后涨幅收窄：RSI 高位降温，可能现顶背离（页面如实展示检测结果）
    series: "100,103,106,109,111,113,114.5,116,117,117.6,118.1,118.5,118.8,119,119.2,119.35,119.5,119.6,119.7,119.8",
    period: 14,
  },
  quick: {
    id: "quick",
    label: "快速 RSI(周期 2)",
    labelEn: "Fast RSI (period 2)",
    series: "100,101,100,102,101,103,102,104,103,105",
    period: 2,
  },
};

export { num };

