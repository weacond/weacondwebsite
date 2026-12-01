"use client";
import { useState, useMemo } from "react";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import CrossLinks from "../components/CrossLinks";
import { useLanguage } from "../contexts/LanguageContext";
import Head from "next/head";
import SeoHead from "../components/SeoHead.js";
import CalcLd from "../components/CalcLd";
import StructuredData from "../components/StructuredData";
import { howToLd, breadcrumbLd } from "../lib/jsonLd";
import { rsiSummary, RSI_PRESETS } from "../lib/rsi";
import { commonValidStart, trimLeadingNulls } from "../lib/indicatorChart.js";
import IndicatorChart from "../components/IndicatorChart";
const zh = {
  title: "RSI 相对强弱指标计算器",
  subtitle:
    "Wilder 平滑 RSI：从价格序列算最新 RSI，判超买/超卖/中性，并检测顶/底背离。经典阈值 70/30。教育性参考，非投资建议。",
  howToTitle: "如何使用 RSI 计算器",
  howTo: [
    "粘贴收盘价序列（逗号/空格分隔），或点预设载入示例。",
    "设置 RSI 周期（默认 14），可改超买/超卖阈值。",
    "读取最新 RSI、判定（超买/超卖/中性）与背离信号。",
  ],
  seriesLabel: "收盘价序列（逗号/空格分隔）",
  periodLabel: "RSI 周期",
  overboughtLabel: "超买阈值",
  oversoldLabel: "超卖阈值",
  presetLabels: {
    uptrend: "上涨趋势(超买)",
    downtrend: "下跌趋势(超卖)",
    neutral: "震荡(中性)",
    momentumExhaustion: "高位动量衰竭",
    quick: "快速 RSI(周期 2)",
  },
  resultTitle: "结果",
  rsiLabel: "最新 RSI",
  bandLabel: "判定",
  divergenceLabel: "背离",
  countLabel: "有效样本数",
  firstValidLabel: "首个有效值位置",
  bandText: {
    overbought: "超买",
    oversold: "超卖",
    neutral: "中性",
    invalid: "无效",
  },
  divText: { bullish: "底背离（看涨）", bearish: "顶背离（看跌）", none: "无背离" },
  learnTitle: "学习",
  learn:
    "RSI（相对强弱指标）衡量一段周期内平均涨幅与平均跌幅的相对强弱，取值 0–100：>70 视为超买（上涨过热）、<30 视为超卖（下跌过热）、其间为中性。本工具用 Wilder 平滑（非简单平均），与站内回测引擎的 RSI 完全一致。背离（divergence）指价格创新高/新低而 RSI 未同步，常预示动能衰竭与反转：顶背离（价高 RSI 低）偏空、底背离（价低 RSI 高）偏多。RSI 在强趋势中可长时间停留在超买/超卖区，故应结合趋势与其它指标，单看 RSI 易被假突破误导。",
  chartTitle: "RSI 曲线",
  chartLegend: "RSI 折线(0–100)；红/绿虚线为超买/超卖阈值。突破 70 偏超买、跌破 30 偏超卖。",
};
const en = {
  title: "RSI (Relative Strength Index)",
  subtitle:
    "Wilder-smoothed RSI from a price series: latest RSI, overbought/oversold/neutral read, and top/bottom divergence. Classic 70/30 thresholds. Educational, not investment advice.",
  howToTitle: "How to use the RSI calculator",
  howTo: [
    "Paste a close-price series (comma/space separated), or tap a preset.",
    "Set the RSI period (default 14); optionally change the overbought/oversold thresholds.",
    "Read the latest RSI, the band (overbought/oversold/neutral), and any divergence.",
  ],
  seriesLabel: "Close-price series (comma/space separated)",
  periodLabel: "RSI period",
  overboughtLabel: "Overbought threshold",
  oversoldLabel: "Oversold threshold",
  presetLabels: {
    uptrend: "Uptrend (overbought)",
    downtrend: "Downtrend (oversold)",
    neutral: "Sideways (neutral)",
    momentumExhaustion: "Momentum exhaustion (high RSI)",
    quick: "Fast RSI (period 2)",
  },
  resultTitle: "Results",
  rsiLabel: "Latest RSI",
  bandLabel: "Band",
  divergenceLabel: "Divergence",
  countLabel: "Valid samples",
  firstValidLabel: "First valid index",
  bandText: {
    overbought: "Overbought",
    oversold: "Oversold",
    neutral: "Neutral",
    invalid: "Invalid",
  },
  divText: { bullish: "Bottom divergence (bullish)", bearish: "Top divergence (bearish)", none: "No divergence" },
  learnTitle: "Learn",
  learn:
    "RSI (Relative Strength Index) measures the relative strength of average gains vs. average losses over a period, on a 0–100 scale: above 70 is overbought (up-move overheated), below 30 is oversold (down-move overheated), and in between is neutral. This tool uses Wilder smoothing (not a simple average) and matches the backtest engine's RSI exactly. Divergence is when price makes a new high/low while RSI does not, often signaling momentum exhaustion and reversal: a top divergence (higher price high, lower RSI high) is bearish; a bottom divergence (lower price low, higher RSI low) is bullish. In strong trends RSI can stay overbought/oversold for a long time, so it should be read with the trend and other indicators — a lone RSI reading is easily fooled by false breakouts.",
  chartTitle: "RSI curve",
  chartLegend: "RSI line (0–100); red/green dashed lines mark the overbought/oversold thresholds. Above 70 leans overbought, below 30 leans oversold.",
};
function fmtX(x) {
  if (!Number.isFinite(x)) return "—";
  return x.toFixed(2);
}

export default function RsiPage() {
  const { lang } = useLanguage();
  const L = lang === "en" ? en : zh;
  const [series, setSeries] = useState(RSI_PRESETS.uptrend.series);
  const [period, setPeriod] = useState(14);
  const [overbought, setOverbought] = useState(70);
  const [oversold, setOversold] = useState(30);

  const res = useMemo(
    () =>
      rsiSummary({
        series,
        period,
        overbought,
        oversold,
      }),
    [series, period, overbought, oversold],
  );
  const applyPreset = (p) => {
    setSeries(p.series);
    setPeriod(p.period);
  };

  // 图表数据：RSI 序列（去前导 null，只画预热期之后）+ 70/30 阈值带
  const chart = useMemo(() => {
    if (!res || !res.valid || !res.series) return null;
    const rsiLine = trimLeadingNulls(res.series);
    return { rsi: rsiLine };
  }, [res]);

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <Head><title>{L.title}</title>
        <meta name="description" content={L.subtitle} />
        <meta name="robots" content="index, follow" />
        <SeoHead title={L.title} description={L.subtitle} path="/rsi" />
      </Head>
      <CalcLd slug="rsi" />
      <StructuredData items={[
        howToLd(L.howToTitle, L.howTo, "/rsi"),
        breadcrumbLd([{ name: "Home", href: "/" }, { name: "RSI", href: "/rsi" }]),
      ]} />
      <Navbar />
      <section className="pt-24 pb-16 px-4">
        <div className="max-w-2xl mx-auto">
          <h1 className="text-3xl font-bold mb-2">{L.title}</h1>
          <p className="text-slate-500 mb-6">{L.subtitle}</p>
          <div className="flex flex-wrap gap-2 mb-6">
            {Object.values(RSI_PRESETS).map((p) => (
              <button key={p.id} onClick={() => applyPreset(p)}
                className="px-3 py-1.5 rounded-full text-xs bg-white border border-slate-200 hover:border-indigo-300 transition">
                {L.presetLabels[p.id] || p.label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-3 mb-6">
            <label className="block col-span-3">
              <span className="text-xs text-slate-500">{L.seriesLabel}</span>
              <textarea value={series} rows={4}
                onChange={(e) => setSeries(e.target.value)}
                className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-200 text-sm font-mono" />
            </label>
            <label className="block">
              <span className="text-xs text-slate-500">{L.periodLabel}</span>
              <input type="number" value={period} min={2} max={50}
                onChange={(e) => setPeriod(Math.max(2, parseInt(e.target.value) || 2))}
                className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-200 text-sm font-mono" />
            </label>
            <label className="block">
              <span className="text-xs text-slate-500">{L.overboughtLabel}</span>
              <input type="number" value={overbought} min={50} max={95}
                onChange={(e) => setOverbought(parseFloat(e.target.value) || 70)}
                className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-200 text-sm font-mono" />
            </label>
            <label className="block">
              <span className="text-xs text-slate-500">{L.oversoldLabel}</span>
              <input type="number" value={oversold} min={5} max={50}
                onChange={(e) => setOversold(parseFloat(e.target.value) || 30)}
                className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-200 text-sm font-mono" />
            </label>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-5 mb-6">
            <h2 className="text-sm font-semibold text-slate-700 mb-3">{L.resultTitle}</h2>
            {res.valid ? (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="text-xs text-slate-400">{L.rsiLabel}</div>
                  <div className="font-mono text-2xl text-indigo-600">{fmtX(res.value)}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">{L.bandLabel}</div>
                  <div className={"font-semibold text-lg " + res.bandColor}>
                    {L.bandText[res.band] || res.band}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">{L.divergenceLabel}</div>
                  <div className="font-mono text-base text-slate-700">
                    {L.divText[res.divergence] || res.divergence}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">{L.countLabel}</div>
                  <div className="font-mono text-lg">{res.count}</div>
                </div>
              </div>
            ) : (
              <p className="text-slate-400 text-sm">
                {lang === "en" ? "Need at least " + (period + 1) + " prices for a valid RSI." : "至少需要 " + (period + 1) + " 个价格才能计算 RSI。"}
              </p>
            )}
          </div>
          {res.valid ? (
            <div className="bg-white rounded-xl border border-slate-200 p-5 mb-6">
              <h2 className="text-sm font-semibold text-slate-700 mb-3">{L.chartTitle}</h2>
              <IndicatorChart
                indicator={chart ? chart.rsi : []}
                bands={[
                  { value: overbought, color: "#ef4444", label: String(overbought) },
                  { value: oversold, color: "#10b981", label: String(oversold) },
                ]}
                yMin={0}
                yMax={100}
                title={L.chartTitle}
              />
              <p className="text-xs text-slate-400 mt-2">{L.chartLegend}</p>
            </div>
          ) : null}
          <div className="bg-indigo-50 rounded-xl p-5">
            <h2 className="text-sm font-semibold text-indigo-900 mb-2">{L.learnTitle}</h2>
            <p className="text-sm text-indigo-800 leading-relaxed">{L.learn}</p>
          </div>
        </div>
      </section>
      <CrossLinks slug="rsi" />
      <Footer />
    </div>
  );
}

