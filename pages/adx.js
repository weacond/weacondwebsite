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
  adxSummary,
  ADX_PRESETS,
} from "../lib/adx.js";
import { commonValidStart } from "../lib/indicatorChart.js";
import IndicatorChart from "../components/IndicatorChart";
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

export default function AdxPage() {
  const {
    lang,
    setLang,
  } = useLanguage();
  const L = lang === "en" ? en : zh;
  const [series, setSeries] = useState("");
  const [period, setPeriod] = useState("14");
  const [preset, setPreset] = useState("uptrend");

  const loadPreset = (id) => {
    const p = ADX_PRESETS[id];
    if (!p) return;
    setPreset(id);
    setSeries(p.series || "");
    if (p.period) setPeriod(String(p.period));
  };

  const result = useMemo(() => adxSummary({ series, period }), [series, period]);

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
            <dt className="text-stone-500">{L.adx}</dt>
            <dd className="font-mono font-semibold text-stone-900 tabular-nums">
              {result.adx?.toFixed(1) ?? "—"}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-stone-500">+DI</dt>
            <dd className="font-mono font-semibold text-emerald-600 tabular-nums">
              {result.plusDI?.toFixed(1) ?? "—"}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-stone-500">−DI</dt>
            <dd className="font-mono font-semibold text-rose-600 tabular-nums">
              {result.minusDI?.toFixed(1) ?? "—"}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-stone-500">{L.judge}</dt>
            <dd className={`font-semibold ${result.bandColor}`}>
              {L[result.strength] ? `${L[result.strength]} · ${L[result.dir] || result.dir}` : L[result.signal] || result.signal}
            </dd>
          </div>
        </dl>
      </div>
    );
  }, [result, L]);

  // 图表序列：对齐到有效起点（ADX 预热期最长，对齐到它）
  const chart = useMemo(() => {
    if (!result || !result.valid || !result.chart) return null;
    const start = commonValidStart([result.chart.adx, result.chart.plusDI, result.chart.minusDI]);
    return {
      adx: result.chart.adx.slice(start),
      plusDI: result.chart.plusDI.slice(start),
      minusDI: result.chart.minusDI.slice(start),
      candles: result.chart.candles.slice(start),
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
              {Object.values(ADX_PRESETS).map((p) => (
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

          <div className="mt-3">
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
        </Card>

        <Card className="mt-4 p-5" aria-live="polite">
          <h2 className="mb-3 text-base font-semibold text-stone-800">
            {L.result}
          </h2>
          {resultCard}
        </Card>

        <Card className="mt-4 p-5">
          <h2 className="mb-3 text-base font-semibold text-stone-800">
            {L.candleTitle}
          </h2>
          <CandleChart
            candles={chart ? chart.candles : []}
            title={L.candleTitle}
            empty={L.needMore}
          />
          <p className="mt-2 text-xs text-stone-400">{L.candleLegend}</p>
        </Card>

        <Card className="mt-4 p-5">
          <h2 className="mb-3 text-base font-semibold text-stone-800">
            {L.chartTitle}
          </h2>
          <IndicatorChart
            indicator={chart ? chart.adx : []}
            overlays={
              chart
                ? [
                    { data: chart.plusDI, color: "#10b981", dash: "3,2" },
                    { data: chart.minusDI, color: "#f43f5e", dash: "3,2" },
                  ]
                : []
            }
            bands={[{ value: 25, color: "#cbd5e1", label: "25" }]}
            yMin={0}
            yMax={100}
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
      <CalcLd slug="adx" />
      <StructuredData data={[
        howToLd(L.howToTitle, L.howTo, "/adx"),
        breadcrumbLd([{ name: "Home", href: "/" }, { name: "ADX", href: "/adx" }]),
      ]} />
      <CrossLinks slug="adx" lang={lang} />
      <Head>
        <title>{L.title}</title>
        <meta name="description" content={L.intro} />
        <meta name="robots" content="index, follow" />
        <SeoHead title={L.title} description={L.intro} path="/adx" />
      </Head>
    </div>
  );
}

const zh = {
  title: "ADX 平均趋向指数 计算器",
  intro:
    "ADX（Average Directional Index）衡量趋势强度（与方向无关，值越高越强）；配合 +DI/−DI 判断方向。每行输入一根 K 线（high,low,close），即时计算。",
  inputs: "输入 OHLC 序列",
  series: "K 线序列（每行 high,low,close[,volume]）",
  seriesPh: "101,98,99\n102,99,101\n…（每行一根 K 线）",
  seriesHint: "每行 3 个数字：最高、最低、收盘（可选第 4 列成交量 volume）；行间用换行或分号分隔。",
  period: "ADX 周期",
  preset: "示例",
  uptrend: "强上升趋势",
  downtrend: "强下降趋势",
  sideways: "震荡(弱趋势)",
  result: "计算结果",
  adx: "ADX",
  judge: "判定",
  strong: "强趋势",
  trending: "有趋势",
  weak: "弱趋势",
  bullish: "+DI 主导(偏多)",
  bearish: "−DI 主导(偏空)",
  candleTitle: "K 线图",
  candleLegend: "K 线蜡烛图：绿涨红跌，悬停查看 OHLC（缺 open 时以前一根收盘近似）；ADX 衡量趋势强度，+DI/−DI 判断方向。",
  chartTitle: "ADX / DI 图",
  chartLegend: "实线 ADX；绿/红虚线为 +DI / −DI；灰线 25 为趋势强弱阈值。",
  learnTitle: "关于 ADX",
  learn:
    "ADX = 100 × |DI+ − DI−| / (DI+ + DI−) 的平滑；ADX 越高趋势越强（与方向无关）。",
  learnList: [
    "ADX > 25 常视为存在趋势，> 50 为强趋势。",
    "+DI > −DI 偏多，−DI > +DI 偏空。",
    "ADX 衡量强度而非方向，需与 +DI/−DI 配合判断方向。",
    "本工具为教育性参考，不构成投资建议。",
  ],
  howToTitle: "如何使用 ADX 计算器",
  howTo: [
    "粘贴或选择 OHLC 序列（也可一键套用内置预设）。",
    "计算器按所选周期计算 ADX 与 +DI/−DI。",
    "读取趋势强度判定与图表，配合 +DI/−DI 判断方向。",
  ],
  disclaimer:
    "本工具提供教育性指标参考，计算结果不构成投资建议。市场有风险，决策需谨慎。",
  needMore: "数据不足，无法计算",
  needMoreSub: "需要至少",
};

const en = {
  title: "ADX (Average Directional Index) Calculator",
  intro:
    "ADX measures trend strength (direction-agnostic — the higher the stronger); with +DI/−DI it shows direction. Enter one candle per line (high,low,close) for instant results.",
  inputs: "Enter OHLC series",
  series: "Candle series (high,low,close[,volume] per line)",
  seriesPh: "101,98,99\n102,99,101\n…(one candle per line)",
  seriesHint:
    "3 numbers per line: high, low, close, plus an optional 4th volume column. Lines separated by newline or semicolon.",
  period: "ADX period",
  preset: "Presets",
  uptrend: "Strong uptrend",
  downtrend: "Strong downtrend",
  sideways: "Sideways (weak)",
  result: "Result",
  adx: "ADX",
  judge: "Signal",
  strong: "Strong trend",
  trending: "Trending",
  weak: "Weak trend",
  bullish: "+DI leads (bullish)",
  bearish: "−DI leads (bearish)",
  candleTitle: "Candlestick chart",
  candleLegend: "Candlesticks (green up / red down, open approximated by prior close when absent), hover for OHLC; ADX gauges trend strength, +DI/−DI show direction.",
  chartTitle: "ADX / DI chart",
  chartLegend: "Solid = ADX; green/red dashed = +DI / −DI; grey line 25 marks trend-strength threshold.",
  learnTitle: "About ADX",
  learn:
    "ADX = 100 × |DI+ − DI−| / (DI+ + DI−), smoothed; a higher ADX means a stronger trend (regardless of direction).",
  learnList: [
    "ADX above 25 is often seen as a trend; above 50 is strong.",
    "+DI above −DI is bullish; −DI above +DI is bearish.",
    "ADX gauges strength, not direction — pair with +DI/−DI for direction.",
    "This tool is for educational reference, not investment advice.",
  ],
  howToTitle: "How to use the ADX calculator",
  howTo: [
    "Paste or pick an OHLC series (or start from a built-in preset).",
    "The calculator computes ADX and +DI/−DI for the chosen period.",
    "Read the trend-strength verdict and charts; pair ADX with +DI/−DI for direction.",
  ],
  disclaimer:
    "Educational reference only; not investment advice. Markets carry risk.",
  needMore: "Not enough data",
  needMoreSub: "Need at least",
};

export async function getStaticProps() {
  const props = {
    tool: getToolBySlug("adx"),
    category: "technical",
    howtoSteps: [
      {
        zh: "在“K 线序列”按 high,low,close 输入",
        en: "Enter your candles as high,low,close",
      },
      {
        zh: "设置 ADX 周期",
        en: "Set the ADX period",
      },
      {
        zh: "查看 ADX / +DI / −DI 结果",
        en: "Read the ADX / +DI / −DI result",
      },
    ],
  };
  return {
    props,
  };
}
