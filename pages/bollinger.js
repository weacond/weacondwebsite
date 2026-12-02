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
import { bollingerSummary, BOLLINGER_PRESETS } from "../lib/bollinger";
import IndicatorChart from "../components/IndicatorChart";
import CandleChart from "../components/CandleChart";
import { parseCandles } from "../lib/candleInput.js";
const zh = {
  title: "布林带(Bollinger Bands)计算器",
  subtitle:
    "布林带 = 均线 ± k·σ：从价格序列算上下中轨、%B 位置与带宽，识别超买/超卖、捕捉收窄变盘。教育性参考，非投资建议。",
  howToTitle: "如何使用布林带计算器",
  howTo: [
    "粘贴收盘价序列（逗号/空格分隔），或点预设载入示例。",
    "设置周期（默认 20）与带宽 k（默认 2）。",
    "读取上/中/下轨、%B、带宽与判定（超买/超卖/中性）。",
  ],
  seriesLabel: "收盘价序列（逗号/空格分隔）",
  periodLabel: "周期(SMA)",
  stdDevLabel: "带宽 k(标准差)",
  presetLabels: {
    uptrend: "上涨突破上轨",
    downtrend: "下跌跌破下轨",
    squeeze: "窄幅震荡(收窄)",
  },
  resultTitle: "结果",
  upperLabel: "上轨",
  lowerLabel: "下轨",
  midLabel: "中轨(SMA)",
  pctBLabel: "%B 位置",
  bandwidthLabel: "带宽 %",
  bandLabel: "判定",
  countLabel: "有效样本数",
  bandText: {
    overbought: "突破上轨(超买)",
    oversold: "跌破下轨(超卖)",
    neutral: "带内(中性)",
  },
  learnTitle: "学习",
  learn:
    "布林带用两条随波动张合的轨道包住价格:中轨是简单移动均线,上下轨距中轨 k 个标准差。价格上穿上轨(或 %B > 1)统计上超买(可能见顶);跌破下轨(%B < 0)超卖(可能见底),但单凭此不构成买卖信号。带宽(上下轨间距占中轨的百分比)收窄即'挤压',波动压缩,常预示变盘。布林带衡量波动与相对位置,不衡量趋势或价值;在强趋势中价格可长时间沿上轨运行,故应与趋势/动能指标(如 MACD、RSI)配合使用。本工具标准差与站内回测引擎一致(总体 σ)。",
  chartTitle: "布林带图",
  needMore: "数据不足，无法绘图",
  chartLegend: "实线为收盘价;红/绿虚线为上下轨、橙虚线为中轨(SMA)。价格触及上轨偏超买、跌破下轨偏超卖。",
  candleTitle: "K 线图",
  candleLegend: "收盘价 K 线(绿涨红跌;高/低/收同价、开取前收,均为收盘价合成,悬停查看数值);红/橙/绿虚线为上/中/下轨,价格触及上轨偏超买、跌破下轨偏超卖。",
  ohlcToggle: "使用真实 OHLC(每行 high,low,close[,vol])",
  seriesLabelOhlc: "OHLC 序列(每行 high,low,close[,vol],换行/分号分隔)",
  ohlcHint: "空或非法行将被忽略;指标仍基于收盘价,真实 OHLC 仅用于 K 线影线。",
  ohlcParsed: (n) => `已解析 ${n} 根 K 线`,
  candleLegendReal: "真实 OHLC K 线(绿涨红跌,悬停看 OHLC);红/橙/绿虚线为上/中/下轨,价格触及上轨偏超买、跌破下轨偏超卖。",
};
const en = {
  title: "Bollinger Bands Calculator",
  subtitle:
    "Bollinger Bands = SMA ± k·σ. From a price series compute the upper/middle/lower bands, %B position and bandwidth, read overbought / oversold, and detect squeeze. Educational, not investment advice.",
  howToTitle: "How to use the Bollinger Bands calculator",
  howTo: [
    "Paste a close-price series (comma/space separated), or tap a preset.",
    "Set the period (default 20) and band width k (default 2).",
    "Read the upper / middle / lower bands, %B, bandwidth and the band.",
  ],
  seriesLabel: "Close-price series (comma/space separated)",
  periodLabel: "Period (SMA)",
  stdDevLabel: "Band width k (σ)",
  presetLabels: {
    uptrend: "Uptrend (break upper)",
    downtrend: "Downtrend (break lower)",
    squeeze: "Squeeze (narrow)",
  },
  resultTitle: "Results",
  upperLabel: "Upper band",
  lowerLabel: "Lower band",
  midLabel: "Middle (SMA)",
  pctBLabel: "%B position",
  bandwidthLabel: "Bandwidth %",
  bandLabel: "Band",
  countLabel: "Valid samples",
  bandText: {
    overbought: "Above upper (overbought)",
    oversold: "Below lower (oversold)",
    neutral: "Within bands",
  },
  learnTitle: "Learn",
  learn:
    "Bollinger Bands wrap a price in two volatility-flexible tracks: the middle is a simple moving average and the outer bands sit k standard deviations out. A price above the upper band (or %B > 1) is statistically overbought (possible top); below the lower band (%B < 0) is oversold (possible bottom) — neither a buy/sell by itself. A shrinking bandwidth (the range as a % of the middle band) is a 'squeeze': volatility compression that often precedes a move. Bands measure volatility and relative position, not trend or value; in a strong trend price can ride the upper band for a long time, so read them with a trend/momentum filter (e.g. MACD, RSI). The standard deviation here matches the backtest engine (population σ).",
  chartTitle: "Bollinger Bands chart",
  needMore: "Not enough data",
  chartLegend: "Solid = close price; red/green dashed = upper/lower bands, orange dashed = middle (SMA). Touching the upper band leans overbought, breaking the lower leans oversold.",
  candleTitle: "Candlestick chart",
  candleLegend: "Close-based candlesticks (green up / red down; high/low equal close and open is the prior close — all synthesized, hover for values); red/orange/green dashed = upper/middle/lower bands. Touching the upper leans overbought, breaking the lower leans oversold.",
  ohlcToggle: "Use real OHLC (high,low,close[,vol] per line)",
  seriesLabelOhlc: "OHLC series (high,low,close[,vol] per line, newline/semicolon separated)",
  ohlcHint: "Empty or invalid rows are ignored; the indicator still uses closes — real OHLC only drives the candle wicks.",
  ohlcParsed: (n) => `Parsed ${n} candle(s)`,
  candleLegendReal: "Real OHLC candles (green up / red down, hover for OHLC); red/orange/green dashed = upper/middle/lower bands. Touching the upper leans overbought, breaking the lower leans oversold.",
};
function fmtX(x, d = 2) {
  if (x == null || !Number.isFinite(x)) return "—";
  return Number(x).toFixed(d);
}

export default function BollingerPage() {
  const { lang } = useLanguage();
  const L = lang === "en" ? en : zh;
  const [series, setSeries] = useState(BOLLINGER_PRESETS.uptrend.series);
  const [period, setPeriod] = useState(20);
  const [stdDev, setStdDev] = useState(2);
  const [useOHLC, setUseOHLC] = useState(false);

  const res = useMemo(() => {
    if (useOHLC) {
      const candles = parseCandles(series);
      if (!candles.length) return { valid: false, period, count: 0 };
      return bollingerSummary({ candles, period, stdDev });
    }
    return bollingerSummary({ series, period, stdDev });
  }, [series, period, stdDev, useOHLC]);
  const applyPreset = (p) => {
    setSeries(p.series);
    setPeriod(p.period);
    setStdDev(p.stdDev);
    setUseOHLC(false);
  };

  // OHLC 模式下已解析的有效 K 线数(让用户即时看到数据是否被正确读取)
  const ohlcParsedCount = useMemo(
    () => (useOHLC ? parseCandles(series).length : 0),
    [series, useOHLC],
  );

  // 图表数据：收盘价主线上叠加 上/中/下三轨（预热期前为 null，渲染器自动断线）
  const chart = useMemo(() => {
    if (!res || !res.valid || !res.chart) return null;
    return {
      close: res.chart.close,
      upper: res.chart.upper,
      mid: res.chart.mid,
      lower: res.chart.lower,
      candles: res.chart.candles,
    };
  }, [res]);

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <Head>
        <title>{L.title}</title>
        <meta name="description" content={L.subtitle} />
        <meta name="robots" content="index, follow" />
        <SeoHead title={L.title} description={L.subtitle} path="/bollinger" />
      </Head>
      <CalcLd slug="bollinger" />
      <StructuredData
        items={[
          howToLd(L.howToTitle, L.howTo, "/bollinger"),
          breadcrumbLd([{ name: "Home", href: "/" }, { name: "Bollinger", href: "/bollinger" }]),
        ]}
      />
      <Navbar />
      <section className="pt-24 pb-16 px-4">
        <div className="max-w-2xl mx-auto">
          <h1 className="text-3xl font-bold mb-2">{L.title}</h1>
          <p className="text-slate-500 mb-6">{L.subtitle}</p>
          <div className="flex flex-wrap gap-2 mb-6">
            {Object.values(BOLLINGER_PRESETS).map((p) => (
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
              <span className="text-xs text-slate-500">{L.periodLabel}</span>
              <input
                type="number"
                value={period}
                min={2}
                max={50}
                onChange={(e) =>
                  setPeriod(Math.max(2, parseInt(e.target.value) || 2))
                }
                className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-200 text-sm font-mono"
              />
            </label>
            <label className="block">
              <span className="text-xs text-slate-500">{L.stdDevLabel}</span>
              <input
                type="number"
                value={stdDev}
                min={0.5}
                max={4}
                step={0.1}
                onChange={(e) => setStdDev(parseFloat(e.target.value) || 2)}
                className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-200 text-sm font-mono"
              />
            </label>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-5 mb-6">
            <h2 className="text-sm font-semibold text-slate-700 mb-3">{L.resultTitle}</h2>
            {res.valid ? (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="text-xs text-slate-400">{L.upperLabel}</div>
                  <div className="font-mono text-xl">{fmtX(res.upper)}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">{L.lowerLabel}</div>
                  <div className="font-mono text-xl">{fmtX(res.lower)}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">{L.midLabel}</div>
                  <div className="font-mono text-xl">{fmtX(res.mid)}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">{L.bandLabel}</div>
                  <div className={"font-semibold text-lg " + res.bandColor}>
                    {L.bandText[res.signal] || res.signal}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">{L.pctBLabel}</div>
                  <div className="font-mono text-lg">{fmtX(res.pctB, 4)}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">{L.bandwidthLabel}</div>
                  <div className="font-mono text-lg">{fmtX(res.bandwidth, 3)}%</div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">{L.countLabel}</div>
                  <div className="font-mono text-lg">{res.count}</div>
                </div>
              </div>
            ) : (
              <p className="text-slate-400 text-sm">
                {lang === "en"
                  ? "Need at least " + (res.period || 20) + " prices for valid bands."
                  : "至少需要 " + (res.period || 20) + " 个价格才能计算布林带。"}
              </p>
            )}
          </div>
          {res.valid ? (
            <div className="bg-white rounded-xl border border-slate-200 p-5 mb-6">
              <h2 className="text-sm font-semibold text-slate-700 mb-3">{L.candleTitle}</h2>
              <CandleChart
                candles={chart ? chart.candles : []}
                overlays={
                  chart
                    ? [
                        { data: chart.upper, color: "#ef4444", label: L.upperLabel, dash: "4,3" },
                        { data: chart.mid, color: "#f59e0b", label: L.midLabel, dash: "2,2" },
                        { data: chart.lower, color: "#10b981", label: L.lowerLabel, dash: "4,3" },
                      ]
                    : []
                }
                title={L.candleTitle}
                empty={L.needMore}
              />
              <p className="text-xs text-slate-400 mt-2">
                {res.chart && res.chart.synthesizedCandles === false
                  ? L.candleLegendReal
                  : L.candleLegend}
              </p>
            </div>
          ) : null}
          {res.valid ? (
            <div className="bg-white rounded-xl border border-slate-200 p-5 mb-6">
              <h2 className="text-sm font-semibold text-slate-700 mb-3">{L.chartTitle}</h2>
              <IndicatorChart
                indicator={chart ? chart.close : []}
                overlays={
                  chart
                    ? [
                        { data: chart.upper, color: "#ef4444", dash: "4,3" },
                        { data: chart.mid, color: "#f59e0b", dash: "2,2" },
                        { data: chart.lower, color: "#10b981", dash: "4,3" },
                      ]
                    : []
                }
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
      <CrossLinks slug="bollinger" />
      <Footer />
    </div>
  );
}
