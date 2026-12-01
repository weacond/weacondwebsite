// lib/cci.js — 商品通道指标 CCI（独立计算器，复用 backtest.cci 数学，单一事实源），纯函数
//
// CCI = (典型价 − 其均值) / (0.015 × 平均偏差)，衡量价格偏离其平均的程度。
// 信号：CCI > +100 超买(偏强)、< −100 超卖(偏弱)；±200 为更强阈值。
// 典型价 TP = (高 + 低 + 收) / 3；需要 OHLC（high/low/close）。确定性、零外部依赖。教育性参考，非投资建议。
import { cci as backtestCci } from "./backtest.js";
import { parseCandles, lastValid } from "./candleInput.js";
import { extendPreset } from "./indicatorChart.js";
export const STORAGE_KEY = "weacond:cci:v1";

function num(x) {
  const n = typeof x === "number" ? x : parseFloat(String(x));
  return Number.isFinite(n) ? n : 0;
}

// 判定（CCI 超买/超卖/中性），供 UI + a11y 颜色
function classifyCci(v) {
  if (v == null || Number.isNaN(v)) return { key: "neutral", label: "中性", labelEn: "Neutral", color: "text-amber-600" };
  if (v > 100) return { key: "overbought", label: "超买(>+100)", labelEn: "Overbought (>+100)", color: "text-rose-600" };
  if (v < -100) return { key: "oversold", label: "超卖(<−100)", labelEn: "Oversold (<-100)", color: "text-emerald-600" };
  return { key: "neutral", label: "中性", labelEn: "Neutral", color: "text-amber-600" };
}

// 综合视图：给定 OHLC 序列 + 周期，输出最新 CCI + 判定
// 数据不足(< period 根)→{valid:false, count}；绝不抛。
export function cciSummary(inputs = {}) {
  const { candles, series, period = 20 } = inputs;
  const arr = parseCandles(series != null ? series : candles);
  const p = Math.max(1, Math.round(num(period)) || 20);
  const minLen = p;
  if (arr.length < minLen) return { valid: false, count: arr.length, minLen };
  const out = backtestCci(arr, p);
  const v = lastValid(out);
  const band = classifyCci(v);
  return {
    valid: true,
    cci: v,
    signal: band.key,
    bandLabel: band.label,
    bandLabelEn: band.labelEn,
    bandColor: band.color,
    count: arr.length,
    period: p,
    // 全序列供图表；candles 为原始 OHLC 供 K 线图
    chart: { cci: out, candles: arr },
  };
}

// 预设：常见 CCI 情景（OHLC，每行 high,low,close）。
export const CCI_PRESETS = {
  overbought: {
    id: "overbought",
    label: "强势超买",
    labelEn: "Strong (overbought)",
    series:
      "101,98,99\n102,99,101\n103,100,102\n105,101,104\n106,103,105\n108,104,107\n109,106,108\n111,107,110\n112,109,111\n114,110,113\n115,112,114\n117,113,116\n118,115,117\n120,116,119\n121,118,120\n123,119,122\n124,121,123\n126,122,125\n127,124,126\n129,125,128\n130,127,129\n132,128,131\n133,130,132\n135,131,134",
    period: 20,
  },
  oversold: {
    id: "oversold",
    label: "弱势超卖",
    labelEn: "Weak (oversold)",
    series:
      "135,132,134\n134,131,133\n133,130,132\n131,128,130\n130,127,129\n128,125,127\n127,124,126\n125,122,124\n124,121,123\n122,119,121\n121,118,120\n119,116,118\n118,115,117\n116,113,115\n115,112,114\n113,110,112\n112,109,111\n110,107,109\n109,106,108\n107,104,106\n106,103,105\n104,101,103\n103,100,102\n101,98,100",
    period: 20,
  },
  neutral: {
    id: "neutral",
    label: "均值回归",
    labelEn: "Neutral",
    series:
      "101,99,100\n100,98,99\n99,97,98\n101,99,100\n100,98,99\n99,97,98\n101,99,100\n100,98,99\n99,97,98\n101,99,100\n100,98,99\n99,97,98\n101,99,100\n100,98,99\n99,97,98\n101,99,100\n100,98,99\n99,97,98\n101,99,100\n100,98,99\n101,99,100\n100,98,99\n99,97,98\n100,98,99",
    period: 20,
  },
};

// 图表需要更长序列：每个预设前置 8 根同向引导，使 CCI 起算后有 ≥8 个有效点
// （尾窗逐字不变，末值分类不变，分类守卫仍通过）。
for (const p of Object.values(CCI_PRESETS)) p.series = extendPreset(p.series, 8);

export { num };
