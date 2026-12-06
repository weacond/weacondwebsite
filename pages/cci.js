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
  cciSummary,
  CCI_PRESETS,
} from "../lib/cci.js";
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

export default function CciPage() {
  const {
    lang,
    setLang,
  } = useLanguage();
  const L = lang === "en" ? en : zh;
  const [series, setSeries] = useState("");
  const [period, setPeriod] = useState("20");
  const [preset, setPreset] = useState("overbought");

  const loadPreset = (id) => {
    const p = CCI_PRESETS[id];
    if (!p) return;
    setPreset(id);
    setSeries(p.series || "");
    if (p.period) setPeriod(String(p.period));
  };

  const result = useMemo(() => cciSummary({ series, period }), [series, period]);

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
            <dt className="text-stone-500">CCI</dt>
            <dd className="font-mono font-semibold text-stone-900 tabular-nums">
              {result.cci?.toFixed(1) ?? "—"}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-stone-500">{L.judge}</dt>
            <dd className={`font-semibold ${result.bandColor}`}>
              {lang === "en" ? result.bandLabelEn : result.bandLabel}
            </dd>
          </div>
        </dl>
      </div>
    );
  }, [result, L, lang]);

  // 图表序列：对齐到有效起点（去掉预热期 null）
  const chart = useMemo(() => {
    if (!result || !result.valid || !result.chart) return null;
    const start = commonValidStart([result.chart.cci]);
    return {
      cci: result.chart.cci.slice(start),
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
              {Object.values(CCI_PRESETS).map((p) => (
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
            indicator={chart ? chart.cci : []}
            bands={[
              { value: 100, color: "#f43f5e", label: "OB +100" },
              { value: -100, color: "#10b981", label: "OS −100" },
              { value: 0, color: "#cbd5e1", label: "0" },
            ]}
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
      <CalcLd slug="cci" />
      <StructuredData data={[
        howToLd(L.howToTitle, L.howTo, "/cci"),
        breadcrumbLd([{ name: "Home", href: "/" }, { name: "CCI", href: "/cci" }]),
      ]} />
      <CrossLinks slug="cci" lang={lang} />
      <Head>
        <title>{L.title}</title>
        <meta name="description" content={L.intro} />
        <meta name="robots" content="index, follow" />
        <SeoHead title={L.title} description={L.intro} path="/cci" />
      </Head>
    </div>
  );
}

const zh = {
  title: "商品通道指标 CCI 计算器",
  intro:
    "商品通道指标 CCI 衡量价格偏离其移动平均的程度，用于识别趋势与超买、超卖。每行输入一根 K 线（high,low,close），即时计算。",
  inputs: "输入 OHLC 序列",
  series: "K 线序列（每行 high,low,close[,volume]）",
  seriesPh: "101,98,99\n102,99,101\n…（每行一根 K 线）",
  seriesHint: "每行 3 个数字：最高、最低、收盘（可选第 4 列成交量 volume）；行间用换行或分号分隔。",
  period: "CCI 周期",
  preset: "示例",
  overbought: "强势超买",
  oversold: "弱势超卖",
  neutral: "均值回归",
  result: "计算结果",
  judge: "判定",
  candleTitle: "K 线图",
  candleLegend: "K 线蜡烛图：绿涨红跌，悬停查看 OHLC（缺 open 时以前一根收盘近似）；CCI 衡量价格偏离其均值的程度。",
  chartTitle: "CCI 图",
  chartLegend: "实线 CCI；红/绿虚线为超买(+100)/超卖(−100)，灰线为 0 轴。",
  learnTitle: "关于 CCI",
  learn:
    "CCI = (典型价 − 其均值) / (0.015 × 平均偏差)；典型价 = (高 + 低 + 收) / 3。",
  learnList: [
    "CCI > +100 视为超买(偏强)，< −100 视为超卖(偏弱)。",
    "±200 为更强的阈值，常见于突破或反转。",
    "CCI 对均值回归敏感，震荡市假信号多。",
    "本工具为教育性参考，不构成投资建议。",
  ],
  howToTitle: "如何使用 CCI 计算器",
  howTo: [
    "粘贴或选择 OHLC 序列（也可套用内置预设）。",
    "计算器按所选周期计算 CCI。",
    "读取 ±100/±200 阈值判定与图表，留意震荡市假信号。",
  ],
  disclaimer:
    "本工具提供教育性指标参考，计算结果不构成投资建议。市场有风险，决策需谨慎。",
  needMore: "数据不足，无法计算",
  needMoreSub: "需要至少",
};

const en = {
  title: "Commodity Channel Index (CCI) Calculator",
  intro:
    "The Commodity Channel Index (CCI) measures how far price deviates from its moving average, used to spot trends and overbought/oversold conditions. Enter one candle per line (high,low,close) for instant results.",
  inputs: "Enter OHLC series",
  series: "Candle series (high,low,close[,volume] per line)",
  seriesPh: "101,98,99\n102,99,101\n…(one candle per line)",
  seriesHint:
    "3 numbers per line: high, low, close, plus an optional 4th volume column. Lines separated by newline or semicolon.",
  period: "CCI period",
  preset: "Presets",
  overbought: "Strong (overbought)",
  oversold: "Weak (oversold)",
  neutral: "Neutral",
  result: "Result",
  judge: "Signal",
  candleTitle: "Candlestick chart",
  candleLegend: "Candlesticks (green up / red down, open approximated by prior close when absent), hover for OHLC; CCI measures how far price deviates from its mean.",
  chartTitle: "CCI chart",
  chartLegend: "Solid = CCI; red/green dashed lines mark overbought(+100)/oversold(−100), grey = 0.",
  learnTitle: "About CCI",
  learn:
    "CCI = (typical price − its mean) / (0.015 × mean deviation), where typical price = (high + low + close) / 3.",
  learnList: [
    "CCI above +100 is often overbought; below −100 is oversold.",
    "±200 is a stronger threshold, common at breakouts or reversals.",
    "CCI is sensitive to mean reversion; false signals abound in ranges.",
    "This tool is for educational reference, not investment advice.",
  ],
  howToTitle: "How to use the CCI calculator",
  howTo: [
    "Paste or pick an OHLC series (or start from a built-in preset).",
    "The calculator computes CCI for the chosen period.",
    "Read the ±100/±200 threshold verdict and charts; watch for choppy-market fake signals.",
  ],
  disclaimer:
    "Educational reference only; not investment advice. Markets carry risk.",
  needMore: "Not enough data",
  needMoreSub: "Need at least",
};

export async function getStaticProps() {
  const props = {
    tool: getToolBySlug("cci"),
    category: "technical",
    howtoSteps: [
      {
        zh: "在“K 线序列”按 high,low,close 输入",
        en: "Enter your candles as high,low,close",
      },
      {
        zh: "设置 CCI 周期",
        en: "Set the CCI period",
      },
      {
        zh: "查看 CCI / 判定结果",
        en: "Read the CCI / signal",
      },
    ],
  };
  return {
    props,
  };
}
