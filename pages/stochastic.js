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
  stochasticSummary,
  STOCH_PRESETS,
} from "../lib/stochastic.js";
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

export default function StochasticPage() {
  const {
    lang,
    setLang,
  } = useLanguage();
  const L = lang === "en" ? en : zh;
  const [series, setSeries] = useState("");
  const [kPeriod, setKPeriod] = useState("14");
  const [dPeriod, setDPeriod] = useState("3");
  const [preset, setPreset] = useState("overbought");

  const loadPreset = (id) => {
    const p = STOCH_PRESETS[id];
    if (!p) return;
    setPreset(id);
    setSeries(p.series || "");
    if (p.kPeriod) setKPeriod(String(p.kPeriod));
    if (p.dPeriod) setDPeriod(String(p.dPeriod));
  };

  const result = useMemo(() => stochasticSummary({ series, kPeriod, dPeriod }), [
    series,
    kPeriod,
    dPeriod,
  ]);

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
            <dt className="text-stone-500">%K</dt>
            <dd className="font-mono font-semibold text-stone-900 tabular-nums">
              {result.k?.toFixed(1) ?? "—"}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-stone-500">%D</dt>
            <dd className="font-mono font-semibold text-stone-900 tabular-nums">
              {result.d?.toFixed(1) ?? "—"}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-stone-500">{L.judge}</dt>
            <dd className={`font-semibold ${result.bandColor}`}>
              {L[result.signal] || result.signal}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-stone-500">{L.cross}</dt>
            <dd className="font-semibold text-stone-800">
              {L[result.crossover] || L.none}
            </dd>
          </div>
        </dl>
      </div>
    );
  }, [result, L]);

  // 图表序列：对齐到共同有效起点（%D 预热期更长，对齐到它）
  const chart = useMemo(() => {
    if (!result || !result.valid || !result.chart) return null;
    const start = commonValidStart([result.chart.k, result.chart.d]);
    return {
      k: result.chart.k.slice(start),
      d: result.chart.d.slice(start),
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
              {Object.values(STOCH_PRESETS).map((p) => (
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
                htmlFor="kPeriod"
              >
                {L.kPeriod}
              </label>
              <input
                id="kPeriod"
                type="number"
                min="1"
                step="1"
                className="w-full rounded-md border border-stone-300 px-3 py-1.5 text-sm"
                value={kPeriod}
                onChange={(e) => setKPeriod(e.target.value)}
              />
            </div>
            <div>
              <label
                className="mb-1 block text-xs font-medium text-stone-500"
                htmlFor="dPeriod"
              >
                {L.dPeriod}
              </label>
              <input
                id="dPeriod"
                type="number"
                min="1"
                step="1"
                className="w-full rounded-md border border-stone-300 px-3 py-1.5 text-sm"
                value={dPeriod}
                onChange={(e) => setDPeriod(e.target.value)}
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
            indicator={chart ? chart.k : []}
            overlay={chart ? chart.d : []}
            bands={[
              { value: 80, color: "#f43f5e", label: "OB 80" },
              { value: 20, color: "#10b981", label: "OS 20" },
            ]}
            yMin={0}
            yMax={100}
            title={L.chartTitle}
            empty={L.needMore}
          />
          <p className="mt-2 text-xs text-stone-400">
            {L.chartLegend}
          </p>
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
      <CalcLd slug="stochastic" />
      <StructuredData data={[
        howToLd(L.howToTitle, L.howTo, "/stochastic"),
        breadcrumbLd([{ name: "Home", href: "/" }, { name: "Stochastic", href: "/stochastic" }]),
      ]} />
      <CrossLinks slug="stochastic" lang={lang} />
      <Head>
        <title>{L.title}</title>
        <meta name="description" content={L.intro} />
        <meta name="robots" content="index, follow" />
        <SeoHead title={L.title} description={L.intro} path="/stochastic" />
      </Head>
    </div>
  );
}

const zh = {
  title: "随机指标 Stochastic 计算器",
  intro:
    "随机指标（Stochastic %K / %D）衡量收盘价在近期最高/最低价区间中的位置，常用于识别超买、超卖与趋势拐点。每行输入一根 K 线（high,low,close），即时计算。",
  inputs: "输入 OHLC 序列",
  series: "K 线序列（每行 high,low,close[,volume]）",
  seriesPh: "101,98,99\n102,99,101\n…（每行一根 K 线）",
  seriesHint: "每行 3 个数字：最高、最低、收盘（可选第 4 列成交量 volume）；行间用换行或分号分隔。",
  kPeriod: "%K 周期",
  dPeriod: "%D 周期",
  preset: "示例",
  overbought: "高位超买",
  oversold: "低位超卖",
  quick: "快速随机(3/1)",
  result: "计算结果",
  judge: "判定",
  chartTitle: "%K / %D 图",
  chartLegend: "实线 %K，虚线 %D；红/绿虚线为超买(80)/超卖(20)阈值。",
  candleTitle: "K 线图",
  candleLegend:
    "红绿 K 线为价格走势（缺 open 时以前一根收盘近似）；悬停查看 OHLC，配合下方 %K/%D 判断超买超卖。",
  cross: "最近交叉",
  golden: "金叉（看多）",
  death: "死叉（看空）",
  none: "无",
  overbought_sig: "超买(>80)",
  oversold_sig: "超卖(<20)",
  neutral: "中性",
  learnTitle: "关于随机指标",
  learn:
    "%K = 100 × (收盘 − 区间最低) / (区间最高 − 区间最低)；%D 为 %K 的平滑线。",
  learnList: [
    "%K > 80 常视为超买，< 20 视为超卖。",
    "%K 上穿 %D 为金叉（看多），下穿为死叉（看空）。",
    "震荡市假信号多，常与趋势指标（如 ADX）配合。",
    "本工具为教育性参考，不构成投资建议。",
  ],
  howToTitle: "如何使用随机指标计算器",
  howTo: [
    "粘贴或选择 OHLC 序列（也可套用内置预设）。",
    "计算器计算 %K/%D 与超买超卖区。",
    "读取金叉/死叉判定与图表，震荡市宜与趋势指标配合。",
  ],
  disclaimer:
    "本工具提供教育性指标参考，计算结果不构成投资建议。市场有风险，决策需谨慎。",
  needMore: "数据不足，无法计算",
  needMoreSub: "需要至少",
};

const en = {
  title: "Stochastic Oscillator Calculator",
  intro:
    "The Stochastic Oscillator (%K / %D) measures where the close sits within the recent high-low range, used to spot overbought/oversold conditions and potential turning points. Enter one candle per line (high,low,close) for instant results.",
  inputs: "Enter OHLC series",
  series: "Candle series (high,low,close[,volume] per line)",
  seriesPh: "101,98,99\n102,99,101\n…(one candle per line)",
  seriesHint:
    "3 numbers per line: high, low, close, plus an optional 4th volume column. Lines separated by newline or semicolon.",
  kPeriod: "%K period",
  dPeriod: "%D period",
  preset: "Presets",
  overbought: "Overbought (high)",
  oversold: "Oversold (low)",
  quick: "Fast Stochastic (3/1)",
  result: "Result",
  judge: "Signal",
  chartTitle: "%K / %D chart",
  chartLegend: "Solid = %K, dashed = %D; red/green dashed lines mark overbought(80)/oversold(20).",
  candleTitle: "Candlestick chart",
  candleLegend:
    "Red/green candles = price (open approximated by prior close when absent). Hover for OHLC; pair with the %K/%D panel below to read overbought/oversold.",
  cross: "Recent cross",
  golden: "Golden (bullish)",
  death: "Death (bearish)",
  none: "None",
  overbought_sig: "Overbought (>80)",
  oversold_sig: "Oversold (<20)",
  neutral: "Neutral",
  learnTitle: "About Stochastic",
  learn:
    "%K = 100 × (close − low) / (high − low) over the %K period; %D smooths %K.",
  learnList: [
    "%K above 80 is often overbought; below 20 is oversold.",
    "%K crossing above %D is a golden cross (bullish); below is death (bearish).",
    "False signals are common in ranging markets — pair with trend filters like ADX.",
    "This tool is for educational reference, not investment advice.",
  ],
  howToTitle: "How to use the Stochastic calculator",
  howTo: [
    "Paste or pick an OHLC series (or start from a built-in preset).",
    "The calculator computes %K/%D and the overbought/oversold zones.",
    "Read golden/dead cross verdicts and charts; pair with a trend indicator in choppy markets.",
  ],
  disclaimer:
    "Educational reference only; not investment advice. Markets carry risk.",
  needMore: "Not enough data",
  needMoreSub: "Need at least",
};

export async function getStaticProps() {
  const props = {
    tool: getToolBySlug("stochastic"),
    category: "technical",
    howtoSteps: [
      {
        zh: "在“K 线序列”按 high,low,close 输入",
        en: "Enter your candles as high,low,close",
      },
      {
        zh: "设置 %K / %D 周期",
        en: "Set the %K / %D periods",
      },
      {
        zh: "查看 %K / %D / 判定结果",
        en: "Read the %K / %D / signal",
      },
    ],
  };
  return {
    props,
  };
}
