import Head from "next/head";
import { useState, useMemo } from "react";
import Link from "next/link";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import SeoHead from "../components/SeoHead";
import CrossLinks from "../components/CrossLinks";
import {
  useLanguage,
} from "../contexts/LanguageContext";
import {
  supertrendSummary,
  SUPERTREND_PRESETS,
} from "../lib/supertrend.js";
import { commonValidStart } from "../lib/indicatorChart.js";
import CandleChart from "../components/CandleChart";
import CalcLd from "../components/CalcLd";
import StructuredData from "../components/StructuredData";
import { howToLd, breadcrumbLd } from "../lib/jsonLd";
import { getToolBySlug } from "../lib/toolsIndex.js";

function Card({ children, className = "", ...rest }) {
  return (
    <div
      className={`rounded-2xl bg-white shadow-sm ring-1 ring-stone-200/70 ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
}

export default function SupertrendPage() {
  const {
    lang,
    setLang,
  } = useLanguage();
  const L = lang === "en" ? en : zh;
  const [series, setSeries] = useState("");
  const [period, setPeriod] = useState("10");
  const [mult, setMult] = useState("3");
  const [preset, setPreset] = useState("uptrend");

  const loadPreset = (id) => {
    const p = SUPERTREND_PRESETS[id];
    if (!p) return;
    setPreset(id);
    setSeries(p.series || "");
    if (p.period) setPeriod(String(p.period));
    if (p.mult) setMult(String(p.mult));
  };

  const result = useMemo(() => supertrendSummary({ series, period, mult }), [series, period, mult]);

  const resultCard = useMemo(() => {
    if (!result || !result.valid) {
      return (
        <div>
          <p className="text-sm text-stone-500">
            {L.needMore}
            <br />
            <span className="text-stone-400">
              {L.needMoreSub}
              {result?.minLen != null ? ` ${result.minLen}` : ""}
            </span>
          </p>
        </div>
      );
    }
    return (
      <div>
        <dl className="space-y-2 text-sm">
          <div className="flex justify-between">
            <dt className="text-stone-500">{L.supertrend}</dt>
            <dd className="font-mono font-semibold text-stone-900 tabular-nums">
              {result.supertrend?.toFixed(2) ?? "—"}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-stone-500">{L.judge}</dt>
            <dd className={`font-semibold ${result.bandColor}`}>{result.bandLabel}</dd>
          </div>
        </dl>
      </div>
    );
  }, [result, L]);

  // 图表序列：对齐到 Supertrend 首个有效值（预热期之外）
  const chart = useMemo(() => {
    if (!result || !result.valid || !result.chart) return null;
    const start = commonValidStart([result.chart.supertrend]);
    return {
      close: result.chart.close.slice(start),
      supertrend: result.chart.supertrend.slice(start),
      candles: (result.chart.candles || []).slice(start),
    };
  }, [result]);

  return (
    <div className="min-h-screen bg-stone-50 text-stone-800">
      <Navbar lang={lang} setLang={setLang} />
      <main className="mx-auto max-w-3xl px-5 py-10">
        <nav
          aria-label="breadcrumb"
          className="mb-5 text-sm text-stone-500"
        >
          <Link href={`/${lang}`} className="hover:text-stone-700">
            {lang === "en" ? "Home" : "首页"}
          </Link>
          <span className="mx-2">/</span>
          <Link
            href="/calculators"
            className="hover:text-stone-700"
          >
            {lang === "en" ? "Tools" : "工具"}
          </Link>
          <span className="mx-2">/</span>
          <span className="text-stone-800">{L.title}</span>
        </nav>

        <h1 className="text-2xl font-bold text-stone-900">{L.title}</h1>
        <p className="mt-2 text-stone-600">{L.intro}</p>

        <Card className="mt-6 p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-stone-800">
              {L.inputs}
            </h2>
            <label
              htmlFor="preset"
              className="text-xs text-stone-500"
            >
              {L.preset}
            </label>
            <select
              id="preset"
              className="rounded-md border border-stone-300 bg-white px-2 py-1 text-sm"
              value={preset}
              onChange={(e) => loadPreset(e.target.value)}
              aria-label={L.preset}
            >
              {Object.values(SUPERTREND_PRESETS).map((p) => (
                <option
                  key={p.id}
                  value={p.id}
                >
                  {lang === "en" ? p.labelEn : p.label}
                </option>
              ))}
            </select>
          </div>

          <label
            className="mb-2 block text-sm font-medium text-stone-700"
            htmlFor="series"
          >
            {L.series}
          </label>
          <textarea
            id="series"
            className="w-full rounded-md border border-stone-300 px-3 py-2 font-mono text-sm"
            rows={6}
            value={series}
            onChange={(e) => setSeries(e.target.value)}
            placeholder={L.seriesPh}
          />
          <p className="mt-1 text-xs text-stone-400">{L.seriesHint}</p>

          <div className="mt-3 grid grid-cols-2 gap-3">
            <div>
              <label
                className="mb-1 block text-xs font-medium text-stone-500"
                htmlFor="period"
              >
                {L.period}
              </label>
              <input
                id="period"
                type="number"
                min="1"
                step="1"
                className="w-full rounded-md border border-stone-300 px-3 py-1.5 text-sm"
                value={period}
                onChange={(e) => setPeriod(e.target.value)}
              />
            </div>
            <div>
              <label
                className="mb-1 block text-xs font-medium text-stone-500"
                htmlFor="mult"
              >
                {L.mult}
              </label>
              <input
                id="mult"
                type="number"
                min="0.1"
                step="0.1"
                className="w-full rounded-md border border-stone-300 px-3 py-1.5 text-sm"
                value={mult}
                onChange={(e) => setMult(e.target.value)}
              />
            </div>
          </div>
        </Card>

        <Card className="mt-4 p-5" aria-live="polite">
          <h2 className="mb-3 text-base font-semibold text-stone-800">
            {L.result}
          </h2>
          {resultCard}
        </Card>

        <Card className="mt-4 p-5">
          <h2 className="mb-3 text-base font-semibold text-stone-800">
            {L.chartTitle}
          </h2>
          <CandleChart
            candles={chart ? chart.candles : []}
            overlay={
              chart
                ? { data: chart.supertrend, color: "#f59e0b", label: L.chartOverlay }
                : null
            }
            title={L.chartTitle}
            empty={L.needMore}
          />
          <p className="mt-2 text-xs text-stone-400">{L.chartLegend}</p>
        </Card>

        <Card className="mt-4 p-5">
          <h2 className="text-base font-semibold text-stone-800">
            {L.learnTitle}
          </h2>
          <p className="mt-1 text-sm text-stone-600">{L.learn}</p>
          <ul className="mt-3 space-y-1.5 text-sm text-stone-600">
            {L.learnList.map((li, i) => (
              <li key={i} className="flex gap-2">
                <span className="text-emerald-600">·</span>
                <span>{li}</span>
              </li>
            ))}
          </ul>
        </Card>

        <p className="mt-4 text-xs text-stone-400">{L.disclaimer}</p>
      </main>
      <Footer />
      <CalcLd slug="supertrend" />
      <StructuredData data={[
        howToLd(L.howToTitle, L.howTo, "/supertrend"),
        breadcrumbLd([{ name: "Home", href: "/" }, { name: "Supertrend", href: "/supertrend" }]),
      ]} />
      <CrossLinks slug="supertrend" lang={lang} />
      <Head>
        <title>{L.title}</title>
        <meta name="description" content={L.intro} />
        <meta name="robots" content="index, follow" />
        <SeoHead title={L.title} description={L.intro} path="/supertrend" />
      </Head>
    </div>
  );
}


const zh = {
  title: "Supertrend 超级趋势 计算器",
  intro:
    "Supertrend（Wilder）是基于 ATR 的趋势跟踪系统：趋势线 = 中价 ± mult×ATR 经「只向有利方向移动」过滤；收盘站上趋势线为多头，跌破为空头。每行输入一根 K 线（high,low,close），即时计算。",
  inputs: "输入 OHLC 序列",
  series: "K 线序列（每行 high,low,close[,volume]）",
  seriesPh: "101,99,100\n102,100,101\n…（每行一根 K 线）",
  seriesHint: "每行 3 个数字：最高、最低、收盘（可选第 4 列成交量 volume）；行间用换行或分号分隔。",
  period: "ATR/趋势周期",
  mult: "ATR 倍数",
  preset: "示例",
  uptrend: "强上升趋势",
  downtrend: "强下降趋势",
  choppy: "震荡(无趋势)",
  result: "计算结果",
  supertrend: "Supertrend 线",
  judge: "判定",
  chartTitle: "K 线 / Supertrend 图",
  chartOverlay: "Supertrend",
  chartLegend:
    "红绿 K 线为价格走势（缺 open 时以前一根收盘近似）；橙色虚线 Supertrend 趋势线（收盘在其上为多头、其下为空头）。悬停看 OHLC。",
  learnTitle: "关于 Supertrend",
  learn:
    "Supertrend = 中价 ± mult×ATR，经「只向有利方向移动」过滤后成趋势线；收盘价穿越趋势线即翻向。",
  learnList: [
    "收盘站上 Supertrend = 多头(看涨)；跌破 = 空头(看跌)。",
    "ATR 倍数(mult)越大，趋势线越宽松、信号越少但更稳。",
    "趋势线本身可作移动止损位（趋势反转即离场）。",
    "震荡市会反复假突破，宜与趋势强度(如 ADX)配合过滤。",
    "本工具为教育性参考，不构成投资建议。",
  ],
  howToTitle: "如何使用 Supertrend 计算器",
  howTo: [
    "粘贴或选择 OHLC 序列（也可套用内置预设）。",
    "设置 ATR 周期与倍数，计算器绘制 Supertrend 趋势线。",
    "读取多空判定；趋势线可作移动止损参考，震荡市注意假突破。",
  ],
  disclaimer:
    "本工具提供教育性指标参考，计算结果不构成投资建议。市场有风险，决策需谨慎。",
  needMore: "数据不足，无法计算",
  needMoreSub: "需要至少",
};


const en = {
  title: "Supertrend Calculator",
  intro:
    "Supertrend (Wilder) is an ATR-based trend-following system: the trend line = mid ± mult×ATR, filtered to move only in the favorable direction; a close above it is long, below is short. Enter one candle per line (high,low,close) for instant results.",
  inputs: "Enter OHLC series",
  series: "Candle series (high,low,close[,volume] per line)",
  seriesPh: "101,99,100\n102,100,101\n…(one candle per line)",
  seriesHint:
    "3 numbers per line: high, low, close, plus an optional 4th volume column. Lines separated by newline or semicolon.",
  period: "ATR / trend period",
  mult: "ATR multiplier",
  preset: "Presets",
  uptrend: "Strong uptrend",
  downtrend: "Strong downtrend",
  choppy: "Choppy (no trend)",
  result: "Result",
  supertrend: "Supertrend line",
  judge: "Signal",
  chartTitle: "Candle / Supertrend chart",
  chartOverlay: "Supertrend",
  chartLegend:
    "Red/green candles = price (open approximated by prior close when absent); orange dashed = Supertrend line (close above = long, below = short). Hover for OHLC.",
  learnTitle: "About Supertrend",
  learn:
    "Supertrend = mid ± mult×ATR, filtered to move only in the favorable direction; a close crossing it flips the trend.",
  learnList: [
    "Close above Supertrend = long (bullish); below = short (bearish).",
    "A larger ATR multiplier widens the line — fewer but more stable signals.",
    "The trend line itself can act as a trailing stop.",
    "In ranging markets it whipsaws — pair with a strength filter (e.g. ADX).",
    "This tool is for educational reference, not investment advice.",
  ],
  howToTitle: "How to use the Supertrend calculator",
  howTo: [
    "Paste or pick an OHLC series (or start from a built-in preset).",
    "Set the ATR period and multiplier; the calculator draws the Supertrend line.",
    "Read the bullish/bearish verdict; the line doubles as a trailing-stop reference — watch fake breakouts in chop.",
  ],
  disclaimer:
    "Educational reference only; not investment advice. Markets carry risk.",
  needMore: "Not enough data",
  needMoreSub: "Need at least",
};

export async function getStaticProps() {
  const props = {
    tool: getToolBySlug("supertrend"),
    category: "technical",
    howtoSteps: [
      {
        zh: "在“K 线序列”按 high,low,close 输入",
        en: "Enter your candles as high,low,close",
      },
      {
        zh: "设置 ATR 周期与倍数",
        en: "Set the ATR period and multiplier",
      },
      {
        zh: "查看 Supertrend 线与趋势方向",
        en: "Read the Supertrend line and direction",
      },
    ],
  };
  return {
    props,
  };
}

