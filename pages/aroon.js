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
  aroonSummary,
  AROON_PRESETS,
} from "../lib/aroon.js";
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

export default function AroonPage() {
  const {
    lang,
    setLang,
  } = useLanguage();
  const L = lang === "en" ? en : zh;
  const [series, setSeries] = useState("");
  const [period, setPeriod] = useState("14");
  const [preset, setPreset] = useState("uptrend");

  const loadPreset = (id) => {
    const p = AROON_PRESETS[id];
    if (!p) return;
    setPreset(id);
    setSeries(p.series || "");
    if (p.period) setPeriod(String(p.period));
  };

  const result = useMemo(() => aroonSummary({ series, period }), [series, period]);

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
            <dt className="text-stone-500">{L.aroonUp}</dt>
            <dd className="font-mono font-semibold text-stone-900 tabular-nums">
              {result.up?.toFixed(1) ?? "—"}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-stone-500">{L.aroonDown}</dt>
            <dd className="font-mono font-semibold text-stone-900 tabular-nums">
              {result.down?.toFixed(1) ?? "—"}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-stone-500">{L.oscillator}</dt>
            <dd className={`font-mono font-semibold ${result.bandColor}`}>
              {result.oscillator?.toFixed(1) ?? "—"}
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
  // 图表序列：对齐到 Aroon 首个有效值（预热期之外）
  const chart = useMemo(() => {
    if (!result || !result.valid || !result.chart) return null;
    const start = commonValidStart([result.chart.up, result.chart.down]);
    return {
      up: result.chart.up.slice(start),
      down: result.chart.down.slice(start),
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
              {Object.values(AROON_PRESETS).map((p) => (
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
              className="w-32 rounded-md border border-stone-300 px-3 py-1.5 text-sm"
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
            indicator={chart ? chart.up : []}
            overlays={
              chart ? [{ data: chart.down, color: "#f43f5e", dash: "4,3" }] : []
            }
            bands={[{ value: 50, color: "#cbd5e1", label: "50" }]}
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
      <CalcLd slug="aroon" />
      <StructuredData data={[
        howToLd(L.howToTitle, L.howTo, "/aroon"),
        breadcrumbLd([{ name: "Home", href: "/" }, { name: "Aroon", href: "/aroon" }]),
      ]} />
      <CrossLinks slug="aroon" lang={lang} />
      <Head>
        <title>{L.title}</title>
        <meta name="description" content={L.intro} />
        <meta name="robots" content="index, follow" />
        <SeoHead title={L.title} description={L.intro} path="/aroon" />
      </Head>
    </div>
  );
}


const zh = {
  title: "Aroon 阿隆 计算器",
  intro:
    "Aroon（T. Bulkowski）量化趋势的领先指标：Aroon Up 看 period 周期内最高价距今多久，Aroon Down 看最低价距今多久，Oscillator = Up − Down。Up>Down 偏多。每行输入一根 K 线（high,low,close），即时计算。",
  inputs: "输入 OHLC 序列",
  series: "K 线序列（每行 high,low,close[,volume]）",
  seriesPh: "101,99,100\n102,100,101\n…（每行一根 K 线）",
  seriesHint: "每行 3 个数字：最高、最低、收盘（可选第 4 列成交量 volume）；行间用换行或分号分隔。",
  period: "Aroon 周期",
  preset: "示例",
  uptrend: "强上升趋势",
  downtrend: "强下降趋势",
  reversal: "趋势反转",
  result: "计算结果",
  aroonUp: "Aroon Up",
  aroonDown: "Aroon Down",
  oscillator: "Aroon Oscillator",
  judge: "判定",
  candleTitle: "K 线图",
  candleLegend: "红绿 K 线为价格走势（缺 open 时以前一根收盘近似）。悬停查看 OHLC。",
  chartTitle: "Aroon 振荡器",
  chartLegend:
    "实线 Aroon Up（紫）；红色虚线 Aroon Down；灰色 50 为参考线。Up 持续高于 Down 为多头主导。",
  learnTitle: "关于 Aroon",
  learn:
    "Aroon Up 衡量距 period 周期最高价的距离，Aroon Down 同理于最低价；两者在 0–100 间，Oscillator 给出净偏向。",
  learnList: [
    "Aroon Up 接近 100 = 最近就是周期高点，趋势偏强上行。",
    "Aroon Down 接近 100 = 最近就是周期低点，趋势偏强下行。",
    "Up 上穿 Down = 转多；下穿 = 转空。",
    "Aroon 是领先指标，可能先于价格转折，但会假信号。",
    "本工具为教育性参考，不构成投资建议。",
  ],
  howToTitle: "如何使用 Aroon 计算器",
  howTo: [
    "粘贴或选择 OHLC 序列（也可套用内置预设）。",
    "计算器按所选周期计算 Aroon Up/Down。",
    "观察 Up/Down 交叉与接近 100 的极值，判断趋势强弱与转折。",
  ],
  disclaimer:
    "本工具提供教育性指标参考，计算结果不构成投资建议。市场有风险，决策需谨慎。",
  needMore: "数据不足，无法计算",
  needMoreSub: "需要至少",
};


const en = {
  title: "Aroon Indicator Calculator",
  intro:
    "Aroon (T. Bulkowski) is a leading trend measure: Aroon Up tracks how far the highest high in `period` sits from the latest bar; Aroon Down tracks the lowest low; Oscillator = Up − Down. Up > Down biases long. Enter one candle per line (high,low,close) for instant results.",
  inputs: "Enter OHLC series",
  series: "Candle series (high,low,close[,volume] per line)",
  seriesPh: "101,99,100\n102,100,101\n…(one candle per line)",
  seriesHint:
    "3 numbers per line: high, low, close, plus an optional 4th volume column. Lines separated by newline or semicolon.",
  period: "Aroon period",
  preset: "Presets",
  uptrend: "Strong uptrend",
  downtrend: "Strong downtrend",
  reversal: "Trend reversal",
  result: "Result",
  aroonUp: "Aroon Up",
  aroonDown: "Aroon Down",
  oscillator: "Aroon Oscillator",
  judge: "Signal",
  candleTitle: "Candlestick chart",
  candleLegend: "Red/green candles = price (open approximated by prior close when absent). Hover for OHLC.",
  chartTitle: "Aroon Oscillator",
  chartLegend:
    "Solid = Aroon Up (purple); red dashed = Aroon Down; grey 50 is the reference. Up holding above Down = bullish dominance.",
  learnTitle: "About Aroon",
  learn:
    "Aroon Up measures the distance to the highest high over `period`; Aroon Down the same for the lowest low. Both range 0–100, and the Oscillator shows the net bias.",
  learnList: [
    "Aroon Up near 100 = the recent high is the period high — strong uptrend.",
    "Aroon Down near 100 = the recent low is the period low — strong downtrend.",
    "Up crossing above Down = bullish; below = bearish.",
    "Aroon is leading and can turn before price, but it whipsaws.",
    "This tool is for educational reference, not investment advice.",
  ],
  howToTitle: "How to use the Aroon calculator",
  howTo: [
    "Paste or pick an OHLC series (or start from a built-in preset).",
    "The calculator computes Aroon Up/Down for the chosen period.",
    "Watch Up/Down crosses and values near 100 to read trend strength and turns.",
  ],
  disclaimer:
    "Educational reference only; not investment advice. Markets carry risk.",
  needMore: "Not enough data",
  needMoreSub: "Need at least",
};

export async function getStaticProps() {
  const props = {
    tool: getToolBySlug("aroon"),
    category: "technical",
    howtoSteps: [
      {
        zh: "在“K 线序列”按 high,low,close 输入",
        en: "Enter your candles as high,low,close",
      },
      {
        zh: "设置 Aroon 周期",
        en: "Set the Aroon period",
      },
      {
        zh: "对比 Aroon Up / Down 与 Oscillator",
        en: "Compare Aroon Up / Down and the Oscillator",
      },
    ],
  };
  return {
    props,
  };
}

