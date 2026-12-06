import Head from "next/head";
import { useState, useMemo } from "react";
import Link from "next/link";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import SeoHead from "../components/SeoHead";
import CrossLinks from "../components/CrossLinks";
import { useLanguage } from "../contexts/LanguageContext";
import { rsiSummary } from "../lib/rsi.js";
import { stochasticSummary, STOCH_PRESETS } from "../lib/stochastic.js";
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

export default function OscComparePage() {
  const {
    lang,
    setLang,
  } = useLanguage();
  const L = lang === "en" ? en : zh;
  const [series, setSeries] = useState("");
  const [rsiPeriod, setRsiPeriod] = useState("14");
  const [stochK, setStochK] = useState("14");
  const [stochD, setStochD] = useState("3");
  const [preset, setPreset] = useState("overbought");

  const loadPreset = (id) => {
    const p = STOCH_PRESETS[id];
    if (!p) return;
    setPreset(id);
    setSeries(p.series || "");
    if (p.kPeriod) setStochK(String(p.kPeriod));
    if (p.dPeriod) setStochD(String(p.dPeriod));
  };

  // 随机指标吃 OHLC；RSI 由同一段 K 线的收盘价派生（两者同源、按 K 线索引对齐）。
  const stoch = useMemo(
    () => stochasticSummary({ series, kPeriod: stochK, dPeriod: stochD }),
    [series, stochK, stochD]
  );
  const rsi = useMemo(
    () =>
      stoch && stoch.valid
        ? rsiSummary({ prices: stoch.chart.closes, period: rsiPeriod })
        : null,
    [stoch, rsiPeriod]
  );

  const ready = !!(stoch && stoch.valid && rsi && rsi.valid);

  const chart = useMemo(() => {
    if (!ready || !rsi.series || !stoch.chart.k) return null;
    const start = commonValidStart([rsi.series, stoch.chart.k]);
    return {
      candles: stoch.chart.candles.slice(start),
      rsi: rsi.series.slice(start),
      stochK: stoch.chart.k.slice(start),
    };
  }, [ready, rsi, stoch]);

  const resultCard = useMemo(() => {
    if (!ready) {
      return (
        <div>
          <p className="text-sm text-stone-500">
            {L.needMore}
            <br />
            <span className="text-stone-400">
              {L.needMoreSub}
              {stoch?.minLen != null ? ` ${stoch.minLen}` : ""}
            </span>
          </p>
        </div>
      );
    }
    return (
      <div>
        <dl className="space-y-2 text-sm">
          <div className="flex justify-between">
            <dt className="text-stone-500">RSI ({rsi.period})</dt>
            <dd className="font-mono font-semibold text-stone-900 tabular-nums">
              {rsi.value?.toFixed(1) ?? "—"}
              <span className={`ml-2 ${rsi.bandColor}`}>
                {lang === "en" ? rsi.bandLabelEn : rsi.bandLabel}
              </span>
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-stone-500">Stoch %K (%D)</dt>
            <dd className="font-mono font-semibold text-stone-900 tabular-nums">
              {stoch.k?.toFixed(1) ?? "—"} / {stoch.d?.toFixed(1) ?? "—"}
              <span className={`ml-2 ${stoch.bandColor}`}>
                {lang === "en" ? stoch.bandLabelEn : stoch.bandLabel}
              </span>
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-stone-500">{L.crossover}</dt>
            <dd className="font-semibold">
              {stoch.crossover === "golden"
                ? L.golden
                : stoch.crossover === "death"
                ? L.death
                : L.none}
            </dd>
          </div>
        </dl>
        <p className="mt-3 text-xs text-stone-400">{L.readHint}</p>
      </div>
    );
  }, [ready, rsi, stoch, L, lang]);

  return (
    <div className="min-h-screen bg-stone-50 text-stone-800">
      <Navbar lang={lang} setLang={setLang} />
      <main className="mx-auto max-w-3xl px-5 py-10">
        <nav aria-label="breadcrumb" className="mb-5 text-sm text-stone-500">
          <Link href={`/${lang}`} className="hover:text-stone-700">
            {lang === "en" ? "Home" : "首页"}
          </Link>
          <span className="mx-2">/</span>
          <Link href="/calculators" className="hover:text-stone-700">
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
            <label htmlFor="preset" className="text-xs text-stone-500">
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
                <option key={p.id} value={p.id}>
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

          <div className="mt-3 grid grid-cols-3 gap-3">
            <div>
              <label
                className="mb-1 block text-xs font-medium text-stone-500"
                htmlFor="rsiPeriod"
              >
                {L.rsiPeriod}
              </label>
              <input
                id="rsiPeriod"
                type="number"
                min="2"
                step="1"
                className="w-full rounded-md border border-stone-300 px-3 py-1.5 text-sm"
                value={rsiPeriod}
                onChange={(e) => setRsiPeriod(e.target.value)}
              />
            </div>
            <div>
              <label
                className="mb-1 block text-xs font-medium text-stone-500"
                htmlFor="stochK"
              >
                {L.stochK}
              </label>
              <input
                id="stochK"
                type="number"
                min="2"
                step="1"
                className="w-full rounded-md border border-stone-300 px-3 py-1.5 text-sm"
                value={stochK}
                onChange={(e) => setStochK(e.target.value)}
              />
            </div>
            <div>
              <label
                className="mb-1 block text-xs font-medium text-stone-500"
                htmlFor="stochD"
              >
                {L.stochD}
              </label>
              <input
                id="stochD"
                type="number"
                min="1"
                step="1"
                className="w-full rounded-md border border-stone-300 px-3 py-1.5 text-sm"
                value={stochD}
                onChange={(e) => setStochD(e.target.value)}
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
            indicator={chart ? chart.rsi : []}
            overlays={
              chart
                ? [{ data: chart.stochK, color: "#0ea5e9", dash: "4,3" }]
                : []
            }
            bands={[
              { value: 80, color: "#f43f5e", label: "OB 80" },
              { value: 70, color: "#fb923c", label: "OB 70" },
              { value: 30, color: "#4ade80", label: "OS 30" },
              { value: 20, color: "#10b981", label: "OS 20" },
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
      <CalcLd slug="osc-compare" />
      <StructuredData data={[
        howToLd(L.howToTitle, L.howTo, "/osc-compare"),
        breadcrumbLd([{ name: "Home", href: "/" }, { name: "RSI × Stochastic comparison", href: "/osc-compare" }]),
      ]} />
      <CrossLinks slug="osc-compare" lang={lang} />
      <Head>
        <title>{L.title}</title>
        <meta name="description" content={L.intro} />
        <meta name="robots" content="index, follow" />
        <SeoHead title={L.title} description={L.intro} path="/osc-compare" />
      </Head>
    </div>
  );
}

const zh = {
  title: "双震荡器对比（RSI × 随机指标）",
  intro:
    "同一价格序列上同时叠加 RSI 与随机指标 %K，二者均在 0–100 区间，可直接对比超买/超卖是否一致，捕捉动量共振与背离。",
  inputs: "输入与周期",
  series: "K 线序列（每行 high,low,close[,volume]）",
  seriesPh: "101,98,99\n102,99,101\n…（每行一根 K 线）",
  seriesHint:
    "每行 3 个数字：最高、最低、收盘（可选第 4 列成交量）；行间用换行或分号分隔。RSI 由收盘价派生，随机指标用全部 K 线。",
  rsiPeriod: "RSI 周期",
  stochK: "%K 周期",
  stochD: "%D 周期",
  preset: "示例",
  result: "对比结果",
  crossover: "%K/%D 交叉",
  golden: "金叉（%K 上穿 %D）",
  death: "死叉（%K 下穿 %D）",
  none: "无交叉",
  readHint:
    "两线同向超买（>70/80）= 动量共振、偏强；同向超卖（<30/20）= 共振、偏弱；一超买一超卖或价格/指标背离 = 警示信号。",
  candleTitle: "K 线图",
  candleLegend:
    "K 线蜡烛图：绿涨红跌，悬停查看 OHLC（缺 open 时以前一根收盘近似）；为两个震荡器提供价格背景。",
  chartTitle: "RSI × 随机指标 %K 叠加图",
  chartLegend:
    "实线 = RSI，蓝色虚线 = 随机指标 %K；红/橙虚线为超买（80/70），绿虚线为超卖（20/30）。",
  learnTitle: "如何读对比",
  learn:
    "RSI 与随机指标 %K 都衡量动量、且都在 0–100，故可叠加对照。共振增强信号，分歧则提示反转风险。",
  learnList: [
    "RSI 70/30、随机指标 80/20 是各自的超买/超卖阈值。",
    "两条线同时超买/超卖，动能共振，信号更强。",
    "价格创新高而指标未同步（背离）= 反转警示。",
    "本工具为教育性参考，不构成投资建议。",
  ],
  howToTitle: "如何使用双震荡器对比",
  howTo: [
    "粘贴或选择 OHLC 序列（也可套用内置预设）。",
    "计算器同时计算 RSI 与随机指标并同图对比。",
    "观察两条线的超买/超卖共振与背离，作为反转警示。",
  ],
  disclaimer:
    "本工具提供教育性指标参考，计算结果不构成投资建议。市场有风险，决策需谨慎。",
  needMore: "数据不足，无法计算",
  needMoreSub: "需要至少",
};

const en = {
  title: "Oscillator Compare (RSI × Stochastic)",
  intro:
    "Overlay RSI and Stochastic %K on the same series. Both live in 0–100, so you can directly compare whether overbought/oversold agree — spotting momentum convergence and divergence.",
  inputs: "Inputs & periods",
  series: "Candle series (high,low,close[,volume] per line)",
  seriesPh: "101,98,99\n102,99,101\n…(one candle per line)",
  seriesHint:
    "3 numbers per line: high, low, close, plus an optional 4th volume column. Lines separated by newline or semicolon. RSI uses closes; Stochastic uses the full candles.",
  rsiPeriod: "RSI period",
  stochK: "%K period",
  stochD: "%D period",
  preset: "Presets",
  result: "Comparison",
  crossover: "%K/%D cross",
  golden: "Golden cross (%K up through %D)",
  death: "Death cross (%K down through %D)",
  none: "No cross",
  readHint:
    "Both overbought (>70/80) = momentum convergence, bullish; both oversold (<30/20) = convergence, bearish; one overbought + one oversold, or a price/indicator divergence = caution.",
  candleTitle: "Candlestick chart",
  candleLegend:
    "Candlesticks (green up / red down, open approximated by prior close when absent), hover for OHLC; price context for both oscillators.",
  chartTitle: "RSI × Stochastic %K overlay",
  chartLegend:
    "Solid = RSI; blue dashed = Stochastic %K; red/orange dashed = overbought (80/70), green dashed = oversold (20/30).",
  learnTitle: "How to read the comparison",
  learn:
    "RSI and Stochastic %K both measure momentum and both sit in 0–100, so they overlay cleanly. Agreement strengthens a signal; disagreement flags reversal risk.",
  learnList: [
    "RSI uses 70/30; Stochastic uses 80/20 as overbought/oversold.",
    "Both overbought/oversold = momentum convergence, a stronger signal.",
    "Price makes a new high but the indicator doesn't (divergence) = reversal warning.",
    "This tool is for educational reference, not investment advice.",
  ],
  howToTitle: "How to use the RSI × Stochastic comparison",
  howTo: [
    "Paste or pick an OHLC series (or start from a built-in preset).",
    "The calculator computes RSI and Stochastic together on one chart.",
    "Watch for overbought/oversold resonance and divergence between the two lines as reversal warnings.",
  ],
  disclaimer:
    "Educational reference only; not investment advice. Markets carry risk.",
  needMore: "Not enough data",
  needMoreSub: "Need at least",
};

export async function getStaticProps() {
  const props = {
    tool: getToolBySlug("osc-compare"),
    category: "technical",
    howtoSteps: [
      {
        zh: "在“K 线序列”按 high,low,close 输入",
        en: "Enter your candles as high,low,close",
      },
      {
        zh: "设置 RSI / %K / %D 周期",
        en: "Set the RSI / %K / %D periods",
      },
      {
        zh: "查看 RSI 与随机指标的叠加对比",
        en: "Read the RSI vs Stochastic overlay",
      },
    ],
  };
  return {
    props,
  };
}