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
import { macdSummary, MACD_PRESETS } from "../lib/macd";
import { commonValidStart } from "../lib/indicatorChart.js";
import IndicatorChart from "../components/IndicatorChart";
import CandleChart from "../components/CandleChart";
import { parseCandles } from "../lib/candleInput.js";
const zh = {
  title: "MACD 指标计算器",
  subtitle:
    "MACD = 快 EMA − 慢 EMA：从价格序列算 MACD 线、信号线、柱状图，读动能、识别金叉/死叉与背离。教育性参考，非投资建议。",
  howToTitle: "如何使用 MACD 计算器",
  howTo: [
    "粘贴收盘价序列（逗号/空格分隔），或点预设载入示例。",
    "设置快/慢/信号线 EMA 周期（默认 12/26/9）。",
    "读取 MACD 线、信号线、柱状图、最近交叉与判定。",
  ],
  seriesLabel: "收盘价序列（逗号/空格分隔）",
  fastLabel: "快线 EMA",
  slowLabel: "慢线 EMA",
  signalLabel: "信号线 EMA",
  presetLabels: {
    golden: "金叉(看多)",
    bearish: "空头动能",
    fast: "快速 MACD(5/13/5)",
  },
  resultTitle: "结果",
  macdLabel: "MACD 线",
  signalLineLabel: "信号线",
  histLabel: "柱状图",
  crossLabel: "最近交叉",
  bandLabel: "判定",
  countLabel: "有效样本数",
  crossText: {
    golden: "金叉",
    death: "死叉",
    none: "无",
  },
  bandText: {
    bullish: "多头(MACD>signal)",
    bearish: "空头(MACD<signal)",
    neutral: "中性",
  },
  learnTitle: "学习",
  learn:
    "MACD(快慢均线的收敛/发散)衡量两条价格 EMA 的差距:MACD = 快 EMA − 慢 EMA,信号线是 MACD 的 EMA,柱状图 = MACD − 信号线。MACD 在信号线之上(柱状图为正)是多头动能,之下是空头动能。金叉(MACD 上穿信号线)是动能转多,死叉是反向。顶/底背离——价格创新高/低而 MACD 未同步——常预示反转。MACD 衡量动能与趋势,不衡量价值;在强趋势中可长时间保持同号,故应与价格背景结合,不要仅凭交叉交易。本工具 EMA 与站内回测引擎的 MACD 完全一致。",
  chartTitle: "MACD 图",
  needMore: "数据不足，无法绘图",
  candleTitle: "K 线图",
  candleLegend: "收盘价 K 线(绿涨红跌;高/低/收同价、开取前收,均为收盘价合成),作为价格背景;MACD 衡量动能与趋势,需结合价格背景解读。",
  ohlcToggle: "使用真实 OHLC(每行 high,low,close[,vol])",
  seriesLabelOhlc: "OHLC 序列(每行 high,low,close[,vol],换行/分号分隔)",
  ohlcHint: "空或非法行将被忽略;指标仍基于收盘价,真实 OHLC 仅用于 K 线影线。",
  ohlcParsed: (n) => `已解析 ${n} 根 K 线`,
  candleLegendReal: "真实 OHLC K 线(绿涨红跌,悬停看 OHLC),作为价格背景;MACD 衡量动能与趋势,需结合价格背景解读。",
  chartLegend: "实线 MACD，橙色虚线为信号线；柱状图(正绿/负红)为 MACD − 信号线，0 轴为基准。",
};
const en = {
  title: "MACD Calculator",
  subtitle:
    "MACD = fast EMA − slow EMA. From a price series compute the MACD line, signal line and histogram, read momentum and spot golden / death crossovers. Educational, not investment advice.",
  howToTitle: "How to use the MACD calculator",
  howTo: [
    "Paste a close-price series (comma/space separated), or tap a preset.",
    "Set the fast / slow / signal EMA periods (default 12/26/9).",
    "Read the MACD line, signal, histogram, last crossover and the band.",
  ],
  seriesLabel: "Close-price series (comma/space separated)",
  fastLabel: "Fast EMA",
  slowLabel: "Slow EMA",
  signalLabel: "Signal EMA",
  presetLabels: {
    golden: "Golden cross",
    bearish: "Bearish momentum",
    fast: "Fast MACD (5/13/5)",
  },
  resultTitle: "Results",
  macdLabel: "MACD line",
  signalLineLabel: "Signal line",
  histLabel: "Histogram",
  crossLabel: "Last crossover",
  bandLabel: "Band",
  countLabel: "Valid samples",
  crossText: {
    golden: "Golden cross",
    death: "Death cross",
    none: "None",
  },
  bandText: {
    bullish: "Bullish (MACD>signal)",
    bearish: "Bearish (MACD<signal)",
    neutral: "Neutral",
  },
  learnTitle: "Learn",
  learn:
    "MACD measures the gap between two price EMAs: MACD = fast EMA − slow EMA, the signal line is the EMA of MACD, and the histogram is MACD − signal. MACD above the signal (positive histogram) is bullish momentum; below is bearish. A golden cross (MACD crosses above the signal) is a momentum turn up; a death cross is the reverse. Bullish / bearish divergence — price makes a new high / low while MACD does not — often precedes a reversal. MACD measures momentum and trend, not value; in a strong trend it can stay on one side for a long time, so read it with price context — never trade the crossover alone. The EMA here matches the backtest engine's MACD exactly.",
  chartTitle: "MACD chart",
  needMore: "Not enough data",
  candleTitle: "Candlestick chart",
  candleLegend: "Close-based candlesticks (green up / red down; high/low equal close and open is the prior close — synthesized from close) as price context; MACD gauges momentum and trend, read it with price context.",
  ohlcToggle: "Use real OHLC (high,low,close[,vol] per line)",
  seriesLabelOhlc: "OHLC series (high,low,close[,vol] per line, newline/semicolon separated)",
  ohlcHint: "Empty or invalid rows are ignored; the indicator still uses closes — real OHLC only drives the candle wicks.",
  ohlcParsed: (n) => `Parsed ${n} candle(s)`,
  candleLegendReal: "Real OHLC candles (green up / red down, hover for OHLC) as price context; MACD gauges momentum and trend, read it with price context.",
  chartLegend: "Solid = MACD line, orange dashed = signal line; bars (green positive / red negative) are MACD − signal, with the 0 axis as baseline.",
};
function fmtX(x, d = 3) {
  if (x == null || !Number.isFinite(x)) return "—";
  return Number(x).toFixed(d);
}

export default function MacdPage() {
  const { lang } = useLanguage();
  const L = lang === "en" ? en : zh;
  const [series, setSeries] = useState(MACD_PRESETS.golden.series);
  const [fast, setFast] = useState(12);
  const [slow, setSlow] = useState(26);
  const [signal, setSignal] = useState(9);
  const [useOHLC, setUseOHLC] = useState(false);

  const res = useMemo(() => {
    if (useOHLC) {
      const candles = parseCandles(series);
      if (!candles.length) return { valid: false, minLen: 35, count: 0 };
      return macdSummary({ candles, fast, slow, signal });
    }
    return macdSummary({ series, fast, slow, signal });
  }, [series, fast, slow, signal, useOHLC]);
  const applyPreset = (p) => {
    setSeries(p.series);
    setFast(p.fast);
    setSlow(p.slow);
    setSignal(p.signal);
    setUseOHLC(false);
  };

  // OHLC 模式下已解析的有效 K 线数(让用户即时看到数据是否被正确读取)
  const ohlcParsedCount = useMemo(
    () => (useOHLC ? parseCandles(series).length : 0),
    [series, useOHLC],
  );

  // 图表数据：MACD 线 + 信号线(叠加) + 柱状图(histogram)，三序列同起点；0 轴为基准
  const chart = useMemo(() => {
    if (!res || !res.valid || !res.chart) return null;
    const start = commonValidStart([res.chart.macd, res.chart.signal, res.chart.histogram]);
    return {
      macd: res.chart.macd.slice(start),
      signal: res.chart.signal.slice(start),
      histogram: res.chart.histogram.slice(start),
      candles: res.chart.candles ? res.chart.candles.slice(start) : [],
    };
  }, [res]);

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <Head>
        <title>{L.title}</title>
        <meta name="description" content={L.subtitle} />
        <meta name="robots" content="index, follow" />
        <SeoHead title={L.title} description={L.subtitle} path="/macd" />
      </Head>
      <CalcLd slug="macd" />
      <StructuredData
        items={[
          howToLd(L.howToTitle, L.howTo, "/macd"),
          breadcrumbLd([{ name: "Home", href: "/" }, { name: "MACD", href: "/macd" }]),
        ]}
      />
      <Navbar />
      <section className="pt-24 pb-16 px-4">
        <div className="max-w-2xl mx-auto">
          <h1 className="text-3xl font-bold mb-2">{L.title}</h1>
          <p className="text-slate-500 mb-6">{L.subtitle}</p>
          <div className="flex flex-wrap gap-2 mb-6">
            {Object.values(MACD_PRESETS).map((p) => (
              <button
                key={p.id}
                onClick={() => applyPreset(p)}
                className="px-3 py-1.5 rounded-full text-xs bg-white border border-slate-200 hover:border-indigo-300 transition"
              >
                {L.presetLabels[p.id] || p.label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-3 mb-6">
            <label className="block col-span-3">
              <span className="text-xs text-slate-500">
                {useOHLC ? L.seriesLabelOhlc : L.seriesLabel}
              </span>
              <textarea
                value={series}
                rows={4}
                onChange={(e) => setSeries(e.target.value)}
                className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-200 text-sm font-mono"
              />
              <label className="mt-2 flex items-center gap-2 text-xs text-slate-500">
                <input
                  type="checkbox"
                  checked={useOHLC}
                  onChange={(e) => setUseOHLC(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>{L.ohlcToggle}</span>
              </label>
              {useOHLC ? (
                <p className="mt-1 text-xs text-slate-400">
                  {L.ohlcHint}
                  {ohlcParsedCount > 0 ? ` · ${L.ohlcParsed(ohlcParsedCount)}` : null}
                </p>
              ) : null}
            </label>
            <label className="block">
              <span className="text-xs text-slate-500">{L.fastLabel}</span>
              <input
                type="number"
                value={fast}
                min={1}
                max={50}
                onChange={(e) =>
                  setFast(Math.max(1, parseInt(e.target.value) || 1))
                }
                className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-200 text-sm font-mono"
              />
            </label>
            <label className="block">
              <span className="text-xs text-slate-500">{L.slowLabel}</span>
              <input
                type="number"
                value={slow}
                min={1}
                max={100}
                onChange={(e) =>
                  setSlow(Math.max(1, parseInt(e.target.value) || 1))
                }
                className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-200 text-sm font-mono"
              />
            </label>
            <label className="block">
              <span className="text-xs text-slate-500">{L.signalLabel}</span>
              <input
                type="number"
                value={signal}
                min={1}
                max={50}
                onChange={(e) =>
                  setSignal(Math.max(1, parseInt(e.target.value) || 1))
                }
                className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-200 text-sm font-mono"
              />
            </label>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-5 mb-6">
            <h2 className="text-sm font-semibold text-slate-700 mb-3">{L.resultTitle}</h2>
            {res.valid ? (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="text-xs text-slate-400">{L.macdLabel}</div>
                  <div className="font-mono text-xl">{fmtX(res.macd)}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">{L.signalLineLabel}</div>
                  <div className="font-mono text-xl">{fmtX(res.signal)}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">{L.histLabel}</div>
                  <div className="font-mono text-xl">{fmtX(res.histogram)}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">{L.crossLabel}</div>
                  <div className="font-semibold text-lg">{L.crossText[res.crossover] || res.crossover}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">{L.bandLabel}</div>
                  <div className={"font-semibold text-lg " + res.bandColor}>
                    {L.bandText[res.signal_key] || res.signal_key}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">{L.countLabel}</div>
                  <div className="font-mono text-lg">{res.count}</div>
                </div>
              </div>
            ) : (
              <p className="text-slate-400 text-sm">
                {lang === "en"
                  ? "Need at least " + (res.minLen || 35) + " prices for a valid MACD."
                  : "至少需要 " + (res.minLen || 35) + " 个价格才能计算 MACD。"}
              </p>
            )}
          </div>
          {res.valid ? (
            <div className="bg-white rounded-xl border border-slate-200 p-5 mb-6">
              <h2 className="text-sm font-semibold text-slate-700 mb-3">{L.candleTitle}</h2>
              <CandleChart
                candles={chart ? chart.candles : []}
                title={L.candleTitle}
                empty={L.needMore}
              />
              <p className="text-xs text-slate-400 mt-2">
                {chart && chart.candles && chart.candles.length
                  ? res.chart.synthesizedCandles === false
                    ? L.candleLegendReal
                    : L.candleLegend
                  : L.candleLegend}
              </p>
            </div>
          ) : null}
          {res.valid ? (
            <div className="bg-white rounded-xl border border-slate-200 p-5 mb-6">
              <h2 className="text-sm font-semibold text-slate-700 mb-3">{L.chartTitle}</h2>
              <IndicatorChart
                indicator={chart ? chart.macd : []}
                overlays={chart ? [{ data: chart.signal, color: "#f59e0b", dash: "4,3" }] : []}
                bars={chart ? chart.histogram : []}
                bands={[{ value: 0, color: "#cbd5e1", label: "0" }]}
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
      <CrossLinks slug="macd" />
      <Footer />
    </div>
  );
}
