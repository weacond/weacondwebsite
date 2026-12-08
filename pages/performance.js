"use client";

import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import { useLanguage } from "../contexts/LanguageContext";
import { useState } from "react";
import Head from "next/head";
import SeoHead from "../components/SeoHead.js";
import CalcLd from "../components/CalcLd";
import StructuredData from "../components/StructuredData";
import { howToLd, breadcrumbLd } from "../lib/jsonLd";
import { TRADE_PRESETS, tradeScorecard, gradePerformance } from "../lib/performance";
import { importJournal, toReturnSeries } from "../lib/journalImport";
import { runJournal, buildJournalContext, buildJournalSystemPrompt } from "../lib/tradeJournal";


const GRADE_CLS = {
  emerald: "bg-emerald-100 text-emerald-700 border-emerald-300",
  amber: "bg-amber-100 text-amber-700 border-amber-300",
  orange: "bg-orange-100 text-orange-700 border-orange-300",
  rose: "bg-rose-100 text-rose-700 border-rose-300",
  slate: "bg-slate-100 text-slate-600 border-slate-300",
};

// 解析告警配色（与 journalImport 的 level 对应；good/info/warn/bad 四档，对比度达 WCAG AA）。
const WARN_CLS = {
  good: "bg-emerald-50 text-emerald-700 border-emerald-200",
  info: "bg-slate-50 text-slate-600 border-slate-200",
  warn: "bg-amber-50 text-amber-800 border-amber-200",
  bad: "bg-rose-50 text-rose-700 border-rose-200",
};

// 纪律裁决配色（verdict.band → 四档 + insufficient；对比度达 WCAG AA，与 WARN_CLS 同风格）。
const VERDICT_CLS = {
  excellent: "bg-emerald-50 text-emerald-700 border-emerald-200",
  healthy: "bg-lime-50 text-lime-700 border-lime-200",
  needs_work: "bg-amber-50 text-amber-800 border-amber-200",
  chaotic: "bg-rose-50 text-rose-700 border-rose-200",
  insufficient: "bg-slate-50 text-slate-500 border-slate-200",
};

function parseReturns(text) {
  return String(text)
    .split(/[\s,]+/)
    .map((s) => parseFloat(s))
    .filter((x) => Number.isFinite(x));
}

// 把行为体检 audit 拼成可导出的纯文本报告：人读段（裁决 + 红旗 + 建议）+ LLM 就绪上下文。
// 纯本地、确定性；buildJournalContext 即「喂给你自己的 LLM」的接地事实块（反幻觉、不联网）。
function buildAuditReport(audit, lang = "zh") {
  const a = audit || {};
  const v = a.verdict || {};
  const L = [];
  L.push("Weacond 交易行为体检报告 / Trading Behaviour Audit");
  L.push("(本地计算，数据不出端；教育性反馈，非投资建议 / computed on-device, not investment advice)");
  L.push("");
  L.push(
    `纪律裁决 / Discipline verdict: ${v.band || "insufficient"}${v.disciplineScore != null ? ` (${v.disciplineScore}/100)` : ""}`,
  );
  L.push(lang === "en" ? v.summaryEn || "" : v.summaryZh || "");
  L.push("");
  L.push("行为红旗 / Behavioural flags:");
  L.push(
    Array.isArray(a.flags) && a.flags.length
      ? a.flags.map((f) => `- ${lang === "en" ? f.en : f.zh}`).join("\n")
      : "- （无）/ none",
  );
  L.push("");
  L.push("改进建议 / Suggestions:");
  L.push(
    (Array.isArray(a.suggestions) ? a.suggestions : []).map((s) => `- ${lang === "en" ? s.en : s.zh}`).join("\n") ||
    "- （无）/ none",
  );
  L.push("");
  L.push("--- LLM-ready grounded context (paste into any chat model) ---");
  L.push(buildJournalContext(audit, { lang }));
  return L.join("\n");
}

export default function PerformancePage() {
  const { lang } = useLanguage();
  const L = lang === "en" ? en : zh;
  const [presetId, setPresetId] = useState("edge");
  const [custom, setCustom] = useState("");
  const [periods, _setPeriods] = useState(252);
  const [brokerRaw, setBrokerRaw] = useState("");
  const [dateFmt, setDateFmt] = useState("mdy");
  const [numFmt, setNumFmt] = useState("us");
  const [importReport, setImportReport] = useState(null);

  const preset = TRADE_PRESETS[presetId];
  const customVals = parseReturns(custom);
  const usingCustom = customVals.length >= 2;
  // 券商导入：纯本地解析（journalImport 无 I/O、不联网、不入库）→ 归一 → 抽收益率序列。
  const importReturns = importReport && importReport.ok ? toReturnSeries(importReport.trades) : [];
  const usingImport = importReturns.length >= 2;
  // 优先级：导入 > 自定义 > 预设。
  const trades = usingImport ? importReturns : usingCustom ? customVals : preset.trades;
  const sc = tradeScorecard(trades, { periods });
  const grade = gradePerformance(sc);
  // 行为体检：仅「导入」路径有完整交易对象（含开/平时间、手数、止损/目标）可跑行为检测；
  // 自定义/预设只是收益率序列、无行为数据，故 audit 为 null 时渲染「需导入」提示。
  const audit =
    importReport && Array.isArray(importReport.trades) && importReport.trades.length > 0
      ? runJournal(importReport.trades)
      : null;
  // 导出：复制完整提示（反幻觉系统提示 + 接地事实）/ 下载 TXT 报告——纯本地，无后端、不入库。
  const [copied, setCopied] = useState(false);
  const copyContext = () => {
    if (typeof navigator === "undefined" || !navigator.clipboard || !audit) return;
    navigator.clipboard
      .writeText(buildJournalSystemPrompt(buildJournalContext(audit, { lang }), { lang }))
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => {});
  };
  const downloadReport = () => {
    if (typeof navigator === "undefined" || !audit) return;
    const blob = new Blob([buildAuditReport(audit, lang)], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `weacond-behaviour-audit-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };
  const pct = (v) => (Number.isFinite(v) ? (v * 100).toLocaleString(undefined, { maximumFractionDigits: 1 }) + "%" : "—");
  const num = (v) => (Number.isFinite(v) ? v.toLocaleString(undefined, { maximumFractionDigits: 2 }) : "—");

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <Head>
        <title>{L.title}</title>
        <meta name="description" content={L.subtitle} />
        <meta name="robots" content="index, follow" />
        <SeoHead title={L.title} description={L.subtitle} path="/performance" />

      </Head>
      <CalcLd slug="performance" />
      <StructuredData data={[
        howToLd(L.howToTitle, L.howTo, "/performance"),
        breadcrumbLd([{ name: "Home", href: "/" }, { name: "Trade Journal / Performance", href: "/performance" }]),
      ]} />
      <Navbar />
      <section className="pt-24 pb-16 px-4">
        <div className="max-w-5xl mx-auto">
          <h1 className="text-3xl font-bold mb-2">{L.title}</h1>
          <p className="text-slate-500 mb-8">{L.subtitle}</p>

          {/* 预设 + 输入 */}
          <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 mb-6">
            <h2 className="text-lg font-bold mb-3">{L.preset}</h2>
            <div className="flex flex-wrap gap-2">
              {Object.values(TRADE_PRESETS).map((p) => (
                <button
                  key={p.id}
                  onClick={() => setPresetId(p.id)}
                  disabled={usingCustom || usingImport}
                  className={`px-3 py-2 rounded-lg text-sm font-medium transition-all ${
                    !usingCustom && !usingImport && preset.id === p.id
                      ? "bg-indigo-600 text-white shadow"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200 disabled:opacity-40"
                  }`}
                >
                  {lang === "en" ? p.nameEn : p.name}
                </button>
              ))}
            </div>
            <p className="text-sm text-slate-500 mt-3">{lang === "en" ? preset.descEn : preset.desc}</p>

            <h2 className="text-lg font-bold mt-6 mb-3">{L.custom}</h2>
            <textarea
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              rows={3}
              placeholder="0.05, -0.02, 0.04, -0.03, 0.06 ..."
              aria-label={lang === "en" ? "Custom return series" : "自定义收益率序列"}
              className="w-full text-sm font-mono p-3 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400"
            />
            <p className="text-xs text-slate-400 mt-2">{L.customHint}</p>
          </div>
          {/* 券商导入（CSV/JSON）→ 归一 → 喂记分卡（纯本地：不联网、不入库） */}
          <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 mb-6">
            <h2 className="text-lg font-bold mb-3">{L.importTitle}</h2>
            <p className="text-sm text-slate-500 mb-3">{L.importHint}</p>
            <div className="flex flex-wrap items-center gap-3 mb-2">
              <label htmlFor="perf-datefmt" className="text-xs text-slate-500">{L.dateFormat}</label>
              <select
                id="perf-datefmt"
                value={dateFmt}
                onChange={(e) => setDateFmt(e.target.value)}
                className="text-sm border border-slate-200 rounded-lg px-2 py-1 bg-white"
              >
                <option value="mdy">MM/DD/YYYY</option>
                <option value="dmy">DD/MM/YYYY</option>
              </select>
              <label htmlFor="perf-numfmt" className="text-xs text-slate-500">{L.numFormat}</label>
              <select
                id="perf-numfmt"
                value={numFmt}
                onChange={(e) => setNumFmt(e.target.value)}
                className="text-sm border border-slate-200 rounded-lg px-2 py-1 bg-white"
              >
                <option value="us">US 1,234.50</option>
                <option value="eu">EU 1.234,50</option>
              </select>
            </div>
            <textarea
              value={brokerRaw}
              onChange={(e) => setBrokerRaw(e.target.value)}
              rows={6}
              placeholder={L.importPlaceholder}
              aria-label={lang === "en" ? "Broker data to import" : "待导入的券商数据"}
              className="w-full text-xs font-mono p-3 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400"
            />
            <div className="flex items-center gap-3 mt-2">
              <button
                onClick={() => setImportReport(importJournal(brokerRaw, { dateFormat: dateFmt, locale: numFmt }))}
                className="px-3 py-2 rounded-lg text-sm font-medium bg-indigo-600 text-white shadow hover:bg-indigo-700"
              >
                {L.importParse}
              </button>
              {importReport && (
                <span className="text-xs text-slate-500">
                  {L.importStat} {importReport.stats.rowsIn}→{importReport.stats.rowsOut}
                  {importReport.stats.skipped > 0 ? ` · ${importReport.stats.skipped} ${L.importSkipped}` : ""}
                </span>
              )}
            </div>
            {usingImport && <p className="text-xs text-emerald-600 mt-2">{L.importActive(importReturns.length)}</p>}
            {importReport && importReport.warnings.length > 0 && (
              <ul className="mt-3 space-y-1">
                {importReport.warnings.map((w, i) => (
                  <li key={i} className={`text-xs px-2 py-1 rounded ${WARN_CLS[w.level] || WARN_CLS.info}`}>
                    {lang === "en" ? w.en : w.zh}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {/* 评级徽章 */}
          <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 mb-6">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">{L.grade}</h2>
              <span className={`text-sm font-bold px-3 py-1 rounded-full border ${GRADE_CLS[grade.color]}`}>
                {lang === "en" ? grade.labelEn : grade.label}
              </span>
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-3 mt-4 text-center">
              <Metric label={L.totalReturn} value={pct(sc.totalReturn)} accent={sc.totalReturn >= 0 ? "text-emerald-600" : "text-rose-600"} />
              <Metric label={L.winRate} value={pct(sc.winRate)} />
              <Metric label={L.profitFactor} value={num(sc.profitFactor)} accent={sc.profitFactor >= 1 ? "text-emerald-600" : "text-rose-600"} />
              <Metric label={L.payoff} value={num(sc.payoff)} />
              <Metric label={L.expectancy} value={pct(sc.expectancy)} accent={sc.expectancy >= 0 ? "text-emerald-600" : "text-rose-600"} />
              <Metric label={L.probRuin} value={pct(sc.probRuin)} accent={sc.probRuin < 0.5 ? "text-emerald-600" : "text-rose-600"} />
              <Metric label={L.sharpe} value={num(sc.sharpe)} />
              <Metric label={L.sortino} value={num(sc.sortino)} />
              <Metric label={L.maxLossStreak} value={num(sc.maxLosingStreak)} accent="text-rose-600" />
              <Metric label={L.maxWinStreak} value={num(sc.maxWinStreak)} accent="text-emerald-600" />
              <Metric label={L.trades} value={num(sc.n)} />
              <Metric label={L.cagr} value={pct(sc.cagr)} />
            </div>
            <p className="text-[10px] text-slate-400 mt-3 text-center">
              {L.count} {sc.wins}W / {sc.losses}L / {sc.scratch}·
            </p>
          </div>

          {/* 行为体检：仅「导入」路径有完整交易对象（开/平时间、手数、止损/目标）可跑行为检测；
              自定义/预设只是收益率序列、无行为数据 → audit 为 null 时给「需导入」提示。 */}
          <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 mb-6">
            <h2 className="text-lg font-bold mb-3">{L.auditTitle}</h2>
            {!audit ? (
              <p className="text-sm text-slate-500">{L.auditHint}</p>
            ) : (
              <>
                <div className="flex items-center justify-between mb-3">
                  <span className="text-sm font-medium text-slate-500">{L.auditVerdict}</span>
                  <span className={`text-sm font-bold px-3 py-1 rounded-full border ${VERDICT_CLS[audit.verdict.band] || VERDICT_CLS.insufficient}`}>
                    {audit.verdict.disciplineScore != null ? `${audit.verdict.disciplineScore}/100` : "—"}
                  </span>
                </div>
                <p className="text-sm text-slate-600 mb-4">{lang === "en" ? audit.verdict.summaryEn : audit.verdict.summaryZh}</p>
                {audit.flags.length > 0 && (
                  <div className="mb-4">
                    <div className="text-xs font-semibold text-slate-500 mb-2">{L.auditFlags}</div>
                    <ul className="space-y-1">
                      {audit.flags.map((f, i) => (
                        <li key={i} className={`text-xs px-2 py-1 rounded ${WARN_CLS[f.level] || WARN_CLS.info}`}>
                          {lang === "en" ? f.en : f.zh}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <div>
                  <div className="text-xs font-semibold text-slate-500 mb-2">{L.auditSuggestions}</div>
                  <ul className="space-y-1">
                    {audit.suggestions.map((sg, i) => (
                      <li key={i} className="text-xs text-slate-600 px-2 py-1">
                        {lang === "en" ? sg.en : sg.zh}
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="mt-4 pt-4 border-t border-slate-100">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-slate-500 mr-1">{L.auditExport}</span>
                    <button
                      onClick={copyContext}
                      className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 text-slate-700 hover:bg-slate-200"
                    >
                      {copied ? L.auditCopied : L.auditCopy}
                    </button>
                    <button
                      onClick={downloadReport}
                      className="px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-600 text-white hover:bg-indigo-700"
                    >
                      {L.auditDownload}
                    </button>
                  </div>
                  <p className="text-[10px] text-slate-400 mt-1">{L.auditExportHint}</p>
                </div>
              </>
            )}
          </div>

          <p className="mt-8 text-center text-xs text-slate-400">{L.disclaimer}</p>
        </div>
      </section>
      <Footer />
    </div>
  );
}

function Metric({ label, value, accent }) {
  return (
    <div className="bg-slate-50 rounded-lg p-2">
      <div className="text-[10px] text-slate-400">{label}</div>
      <div className={`text-sm font-mono font-semibold ${accent || "text-slate-700"}`}>{value}</div>
    </div>
  );
}

const zh = {
  title: "交易日志 / 业绩报告",
  subtitle: "输入一串每笔交易收益率（小数，如 0.05 = +5%），读出胜率、盈利因子、盈亏比、期望、连亏、夏普/索提诺与破产概率，并评级。教育性工具，非投资建议。",
  howToTitle: "如何使用交易日志/业绩报告计算器",
  howTo: [
    "输入一串每笔交易收益率（小数，如 0.05 = +5%，逗号/空格分隔）。",
    "计算器读出胜率、盈利因子、盈亏比、期望与连亏。",
    "查看夏普/索提诺、破产概率与综合评级。",
  ],
  preset: "选择示例",
  custom: "自定义交易日志",
  customHint: "每笔收益率以逗号/空格/换行分隔，至少 2 笔；留空则用上方示例。",
  importTitle: "从券商 / 平台导入",
  importHint: "粘贴 MetaTrader / TradingView / cTrader / OANDA / 券商对账单的 CSV 或 JSON；本地解析、不联网、不入库，直接读出业绩。",
  importPlaceholder:
    "Symbol,Entry Time,Exit Time,Side,P&L,Account Before,Size\nEURUSD,2024-01-02 09:30,2024-01-02 11:00,long,123.45,10000,1\nGBPUSD,2024-01-03 10:15,2024-01-03 14:20,short,-58.20,10123.45,0.5",
  dateFormat: "日期格式",
  numFormat: "数字格式",
  importParse: "解析",
  importStat: "解析",
  importSkipped: "行跳过",
  importActive: (n) => `已用导入的 ${n} 笔交易计算下方业绩`,
  auditTitle: "行为体检",
  auditHint: "导入券商 CSV/JSON 后，本地检测行为红旗（报复 / 亏损后加仓 / 无计划 / 过度换手 / 连亏等），不联网、不入库；自定义与预设仅为收益率序列、无行为数据。",
  auditVerdict: "纪律裁决",
  auditFlags: "行为红旗",
  auditSuggestions: "改进建议",
  auditExport: "导出",
  auditCopy: "复制完整提示",
  auditCopied: "已复制 ✓",
  auditDownload: "下载 TXT 报告",
  auditExportHint: "全程本地：把体检事实复制为 LLM 上下文喂给你自己的 AI，或下载为 TXT；不联网、不入库。",
  grade: "业绩评级",
  totalReturn: "累计收益",
  winRate: "胜率",
  profitFactor: "盈利因子",
  payoff: "盈亏比",
  expectancy: "每笔期望",
  probRuin: "破产概率",
  sharpe: "夏普",
  sortino: "索提诺",
  maxLossStreak: "最长连亏",
  maxWinStreak: "最长连盈",
  trades: "交易数",
  cagr: "年化",
  count: "胜负",
  disclaimer: "示例日志为教学示意；盈利因子/期望/破产概率为历史统计估计，未来表现可能不同。本工具不构成投资建议。",
};
const en = {
  title: "Trade Journal / Performance",
  subtitle: "Enter a list of per-trade returns (decimals, e.g. 0.05 = +5%) to read win rate, profit factor, payoff, expectancy, losing streaks, Sharpe/Sortino & ruin odds, plus a grade. Educational tool, not investment advice.",
  howToTitle: "How to use the trade journal / performance calculator",
  howTo: [
    "Enter a list of per-trade returns (decimals, e.g. 0.05 = +5%, comma/space-separated).",
    "The calculator reads win rate, profit factor, payoff, expectancy and losing streaks.",
    "See Sharpe/Sortino, ruin odds and the overall grade.",
  ],
  preset: "Choose example",
  custom: "Custom trade log",
  customHint: "Per-trade returns separated by comma/space/line, at least 2; leave blank to use an example above.",
  importTitle: "Import from broker / platform",
  importHint: "Paste a MetaTrader / TradingView / cTrader / OANDA / broker export (CSV or JSON). Parsed locally — no network, not stored — then read your performance.",
  importPlaceholder:
    "Symbol,Entry Time,Exit Time,Side,P&L,Account Before,Size\nEURUSD,2024-01-02 09:30,2024-01-02 11:00,long,123.45,10000,1\nGBPUSD,2024-01-03 10:15,2024-01-03 14:20,short,-58.20,10123.45,0.5",
  dateFormat: "Date format",
  numFormat: "Number format",
  importParse: "Parse",
  importStat: "Parsed",
  importSkipped: "skipped",
  importActive: (n) => `Using ${n} imported trade(s) for the performance below`,
  auditTitle: "Behavioral audit",
  auditHint: "Import a broker CSV/JSON to run a local behavioural check for red flags (revenge / over-sizing after a loss / unplanned / over-trading / loss streaks) — no network, not stored. Custom & preset are return-series only, with no behavioural data.",
  auditVerdict: "Discipline verdict",
  auditFlags: "Behavioural flags",
  auditSuggestions: "Suggestions",
  auditExport: "Export",
  auditCopy: "Copy full prompt",
  auditCopied: "Copied ✓",
  auditDownload: "Download TXT report",
  auditExportHint: "Fully local: copy the audit facts as LLM context for your own AI, or download a TXT — no network, not stored.",
  grade: "Performance Grade",
  totalReturn: "Total Return",
  winRate: "Win Rate",
  profitFactor: "Profit Factor",
  payoff: "Payoff",
  expectancy: "Expectancy",
  probRuin: "Prob. Ruin",
  sharpe: "Sharpe",
  sortino: "Sortino",
  maxLossStreak: "Max Loss Streak",
  maxWinStreak: "Max Win Streak",
  trades: "Trades",
  cagr: "CAGR",
  count: "W/L",
  disclaimer: "Example logs are illustrative; profit factor / expectancy / ruin odds are historical estimates and future results may differ. Not investment advice.",
};

