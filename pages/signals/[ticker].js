"use client";
// i18n：此页面此前纯中文（SSG 落地页，6 个可索引 ticker 页）——英文用户从 /signals 点进来
// 看到全中文详情页。改为 useLanguage 双语（与全站一致：SSR/爬虫得 zh 默认 HTML，
// EN 用户挂载后切 EN；getStaticProps 构建期数据不变，可索引性不变）。
import Head from "next/head";
import Link from "next/link";
import Navbar from "../../components/Navbar";
import Footer from "../../components/Footer";
import StructuredData from "../../components/StructuredData";
import { softwareLd } from "../../lib/jsonLd.js";
import { buildTickerLanding, DEFAULT_UNIVERSE } from "../../lib/signalApi.js";
import { useLanguage } from "../../contexts/LanguageContext";

// 6 个标的 → 6 个可索引落地页（无 fallback，未知 ticker 404）。
export function getStaticPaths() {
  return {
    paths: DEFAULT_UNIVERSE.map((u) => ({ params: { ticker: u.ticker } })),
    fallback: false,
  };
}

export async function getStaticProps({ params }) {
  const signal = buildTickerLanding(params.ticker);
  if (!signal) return { notFound: true };
  return { props: { signal } };
}

export default function TickerSignalPage({ signal }) {
  const { lang } = useLanguage();
  const L = lang === "en" ? en : zh;
  const pct = (n) => `${Math.round(Number(n) * 100)}%`;
  // EN 模式用 rationaleEn（buildTickerLanding 构建期烘焙的英文 rationale）；ZH 保持原 JSON 呈现不变。
  const rationale =
    lang === "en"
      ? typeof signal.rationaleEn === "string"
        ? signal.rationaleEn
        : Object.values(signal.rationaleEn || signal.rationale || {}).join("; ")
      : typeof signal.rationale === "string"
        ? signal.rationale
        : JSON.stringify(signal.rationale);
  // §0{oo}：SSG 可索引落地页——补 canonical/OG/robots（社交爬虫不执行 JS，OG 必须在初始 HTML）；
  // desc 单一事实源（meta description 与 og:description 共用，防口径漂移）
  const desc =
    lang === "en"
      ? `${signal.ticker} (${signal.name}) three-engine signal: win probability ${pct(
          signal.probOfProfit
        )} (95% CI ${pct(signal.confidenceBand[0])}–${pct(
          signal.confidenceBand[1]
        )}). Educational reference, not investment advice.`
      : `${signal.ticker}（${signal.name}）三引擎信号：盈利概率 ${pct(
          signal.probOfProfit
        )}（95% 区间 ${pct(signal.confidenceBand[0])}–${pct(
          signal.confidenceBand[1]
        )}）。教育性参考，非投资建议。`;
  const canonical = `https://weacond.com/signals/${signal.ticker}`;

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <Head>
        <title>
          {L.titleTpl(signal.ticker, pct(signal.probOfProfit))}
        </title>
        <meta name="description" content={desc} />
        <meta name="robots" content="index, follow" />
        <link rel="canonical" href={canonical} />
        <meta property="og:title" content={L.ogTitleTpl(signal.ticker)} />
        <meta property="og:description" content={desc} />
        <meta property="og:type" content="website" />
        <meta property="og:url" content={canonical} />
        <meta property="og:site_name" content="Weacond" />
        <meta name="twitter:card" content="summary" />
      </Head>
      <StructuredData
        data={[
          softwareLd({
            id: `signal-${signal.ticker}`,
            icon: "📈",
            title: `${signal.ticker} 信号`,
            titleEn: `${signal.ticker} Signal`,
            desc: `${signal.ticker} 三引擎信号，盈利概率 ${pct(signal.probOfProfit)}，含 95% 置信区间与假设。`,
            descEn: `${signal.ticker} three-engine signal, win probability ${pct(
              signal.probOfProfit
            )}, with 95% CI and assumptions.`,
            href: `/signals/${signal.ticker}`,
            category: "market",
          }),
        ]}
      />
      <Navbar />
      <section className="pt-24 pb-16 px-4">
        <div className="max-w-3xl mx-auto">
          <Link href="/signals" className="text-sm text-indigo-600 hover:underline">
            {L.backToAll}
          </Link>
          <h1 className="text-3xl font-bold mt-2">
            {signal.ticker} · {signal.name}
          </h1>
          <p className="text-slate-500 mt-1">
            {L.rankLine(signal.rank, signal.total, signal.engine, signal.dataMode)}
          </p>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-6">
            <Stat label={L.statWinProb} value={pct(signal.probOfProfit)} />
            <Stat
              label={L.statCI}
              value={`${pct(signal.confidenceBand[0])}–${pct(signal.confidenceBand[1])}`}
            />
            <Stat label={L.statScore} value={Number(signal.score).toFixed(1)} />
            <Stat label="IV Rank" value={String(signal.ivRank)} />
          </div>

          <div className="mt-6 rounded-xl p-5 border border-slate-100 bg-white">
            <h3 className="font-semibold mb-2">{L.assumptionsTitle}</h3>
            <p className="text-sm text-slate-600">{signal.assumptions && signal.assumptions.probability}</p>
            <p className="text-sm text-slate-500 mt-2">{rationale}</p>
          </div>

          <p className="text-xs text-slate-400 mt-6 leading-relaxed">{lang === "en" ? (signal.disclaimerEn || signal.disclaimer) : signal.disclaimer}</p>
          <Link
            href="/pricing"
            className="inline-block mt-4 text-sm text-indigo-600 hover:underline"
          >
            {L.upgradeCta}
          </Link>
        </div>
      </section>
      <Footer />
    </div>
  );
}

function Stat({ label, value }) {
  return (
    <div className="bg-white rounded-xl p-4 border border-slate-100">
      <div className="text-xs text-slate-500">{label}</div>
      <div className="text-lg font-semibold mt-1">{value}</div>
    </div>
  );
}

const zh = {
  titleTpl: (t, p) => `${t} 信号 — 盈利概率 ${p} | Weacond`,
  ogTitleTpl: (t) => `${t} 信号 — Weacond`,
  backToAll: "← 全部信号",
  rankLine: (rank, total, engine, mode) => `排名 ${rank}/${total}（按盈利概率）· ${engine} · 数据 ${mode}`,
  statWinProb: "盈利概率",
  statCI: "95% 区间",
  statScore: "综合分",
  assumptionsTitle: "假设与解读（可解释性）",
  upgradeCta: "升级查看实时数据 →",
};
const en = {
  titleTpl: (t, p) => `${t} Signal — Win Probability ${p} | Weacond`,
  ogTitleTpl: (t) => `${t} Signal — Weacond`,
  backToAll: "← All signals",
  rankLine: (rank, total, engine, mode) => `Rank ${rank}/${total} (by win probability) · ${engine} · Data ${mode}`,
  statWinProb: "Win probability",
  statCI: "95% CI",
  statScore: "Composite score",
  assumptionsTitle: "Assumptions & interpretation (explainability)",
  upgradeCta: "Upgrade for live data →",
};
