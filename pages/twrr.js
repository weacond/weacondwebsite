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
import { twrrSummary, TWRR_PRESETS } from "../lib/twrr";
const zh = {
  title: "时间加权收益率 (TWRR) 计算器",
  subtitle: "总收益 = Π(1+r)−1（几何链接，对现金流中性）；年化几何 vs 算术；波动拖累。教育性参考，非投资建议。",
  howToTitle: "如何使用时间加权收益率 TWRR 计算器",
  howTo: [
    "输入各子期收益序列（空格/逗号分隔，如 0.02 -0.01 0.03）。",
    "设定每年期数 PPY。",
    "计算器几何链接：总收益 = Π(1+r_i)−1（对资金进出中性）。",
    "查看年化几何 vs 算术、波动拖累（AM≥GM）。",
  ],
  returnsLabel: "每期收益 %（逗号/空格分隔）", ppyLabel: "每年期数",
  presetLabels: { steady: "稳健月 +1%", volatile: "震荡 ±3%", bullRun: "牛市 6个月", daily: "日收益 0.1%", losses: "连续亏损" },
  resultTitle: "结果", countLabel: "期数", totalLabel: "总收益", annLabel: "年化几何", dragLabel: "波动拖累", bandLabel: "年化等级",
  bandText: { negative: "负", low: "低", moderate: "中", high: "高", "very-high": "极高", invalid: "无效" },
  learnTitle: "学习",
  learn: "TWRR 几何链接各子期收益，对资金进出中性，适合评估投资经理。总收益=Π(1+r_i)−1；年化几何=[Π(1+r_i)]^(年/期)−1。算术年化=均值×每年期数；几何通常更低，差额=波动拖累（AM≥GM）。连续大波动会显著拉低复合收益。"
};
const en = {
  title: "Time-Weighted Return (TWRR) Calculator",
  subtitle: "Total return = Π(1+r)−1 (geometric linking, flow-neutral); annualized geometric vs arithmetic; volatility drag. Educational reference, not investment advice.",
  howToTitle: "How to use the Time-Weighted Return (TWRR) calculator",
  howTo: [
    "Enter the sub-period return series (space/comma separated, e.g. 0.02 -0.01 0.03).",
    "Set the periods per year (PPY).",
    "The calculator links geometrically: total return = Π(1+r_i)−1 (neutral to cash flows in/out).",
    "View annualized geometric vs arithmetic and volatility drag (AM ≥ GM).",
  ],
  returnsLabel: "Period returns % (comma/space separated)", ppyLabel: "Periods per year (PPY)",
  presetLabels: { steady: "Steady +1%/mo", volatile: "Choppy ±3%", bullRun: "Bull 6mo", daily: "Daily 0.1%", losses: "Consecutive losses" },
  resultTitle: "Results", countLabel: "Periods", totalLabel: "Total Return", annLabel: "Annualized (Geo)", dragLabel: "Vol. Drag", bandLabel: "Annual Level",
  bandText: { negative: "Negative", low: "Low", moderate: "Moderate", high: "High", "very-high": "Very high", invalid: "Invalid" },
  learnTitle: "Learn",
  learn: "TWRR links sub-period returns geometrically and is neutral to cash flows, so it suits evaluating a money manager. Total return = Π(1+r_i)−1; annualized geometric = [Π(1+r_i)]^(years/periods)−1. Arithmetic annualization = mean × periods-per-year; geometric is usually lower, and the gap is the volatility drag (AM ≥ GM). A run of large swings materially depresses compounded returns.",
};

function fmtPct(x) {
  if (!Number.isFinite(x)) return "—";
  return (x * 100).toFixed(3) + "%";
}

export default function TwrrPage() {
  const { lang } = useLanguage();
  const L = lang === "en" ? en : zh;
  const [returnsStr, setReturnsStr] = useState("0.05, 0.08, -0.02, 0.1");
  const [ppy, setPpy] = useState(12);
  const res = useMemo(
    () => twrrSummary({ returns: returnsStr, periodsPerYear: ppy }),
    [returnsStr, ppy],
  );
  const applyPreset = (p) => {
    setReturnsStr(p.returns); setPpy(p.periodsPerYear);
  };
  const band = res.band || "invalid";
  const bandColor =
    band === "negative" ? "text-rose-600" :
    band === "low" ? "text-emerald-600" :
    band === "moderate" ? "text-indigo-600" :
    band === "high" ? "text-amber-600" :
    band === "very-high" ? "text-emerald-500" :
    "text-slate-400";
  return (
    <div className="min-h-screen bg-white">
      <Head>
        <title>{L.title} — Weacond</title>
        <meta name="description" content={L.subtitle} />
        <meta name="robots" content="index, follow" />
        <SeoHead title={L.title} description={L.subtitle} path="/twrr" />

        <meta name="description" content={L.subtitle} />
      </Head>
      <CalcLd slug="twrr" />
      <StructuredData items={[
        howToLd(L.howToTitle, L.howTo, "/twrr"),
        breadcrumbLd([{ name: "Home", href: "/" }, { name: "Time-Weighted Return (TWRR)", href: "/twrr" }]),
      ]} />
      <Navbar />
      <section className="max-w-2xl mx-auto px-4 py-10">
        <h1 className="text-2xl font-bold text-slate-900 mb-1">{L.title}</h1>
        <p className="text-sm text-slate-500 mb-6">{L.subtitle}</p>
        <div className="flex flex-wrap gap-2 mb-6">
          {Object.values(TWRR_PRESETS).map((p) => (
            <button key={p.id} onClick={() => applyPreset(p)}
              className="text-xs px-3 py-1.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200 hover:border-indigo-300 transition">
              {L.presetLabels[p.id] || p.label}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3 mb-6">
          <label className="block col-span-2">
            <span className="text-xs text-slate-500">{L.returnsLabel}</span>
            <input type="text" value={returnsStr}
              onChange={(e) => setReturnsStr(e.target.value)}
              className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-200 text-sm font-mono" />
          </label>
          <label className="block">
            <span className="text-xs text-slate-500">{L.ppyLabel}</span>
            <input type="number" value={ppy} min={1} step={1}
              onChange={(e) => setPpy(Math.max(1, parseFloat(e.target.value) || 1))}
              className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-200 text-sm font-mono" />
          </label>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-5 mb-6">
          <h2 className="text-sm font-semibold text-slate-700 mb-3">{L.resultTitle}</h2>
          {res.valid ? (
            <div className="grid grid-cols-2 gap-3">
              <div><div className="text-xs text-slate-400">{L.countLabel}</div><div className="font-mono text-lg">{res.count}</div></div>
              <div><div className="text-xs text-slate-400">{L.totalLabel}</div><div className="font-mono text-lg">{fmtPct(res.total)}</div></div>
              <div><div className="text-xs text-slate-400">{L.annLabel}</div><div className="font-mono text-lg">{fmtPct(res.annualized)}</div></div>
              <div>
                <div className="text-xs text-slate-400">{L.dragLabel}</div>
                <div className="font-mono text-lg">{res.drag === null ? "—" : fmtPct(res.drag)}</div>
              </div>
              <div>
                <div className="text-xs text-slate-400">{L.bandLabel}</div>
                <div className={`font-semibold ${bandColor}`}>{L.bandText[band] || band}</div>
              </div>
            </div>
          ) : <p className="text-slate-400 text-sm">{L.subtitle}</p>}
        </div>
        <div className="bg-indigo-50 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-indigo-900 mb-2">{L.learnTitle}</h2>
          <p className="text-sm text-indigo-800 leading-relaxed">{L.learn}</p>
        </div>
      </section>
      <CrossLinks slug="twrr" />
      <Footer />
    </div>
  );
}