"use client";

import { useState, useMemo, useEffect } from "react";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import CrossLinks from "../components/CrossLinks";
import { useLanguage } from "../contexts/LanguageContext";
import Head from "next/head";
import SeoHead from "../components/SeoHead";
import CalcLd from "../components/CalcLd";
import FaqLd from "../components/FaqLd";
import FaqSection from "../components/FaqSection";
import StructuredData from "../components/StructuredData";
import { howToLd, breadcrumbLd } from "../lib/jsonLd";
import { smallCapValueSummary, SMALLCAP_PRESETS } from "../lib/smallCapValue";
import { getAuthFetchHeaders } from "../lib/supabase.js";
import Link from "next/link";

// 「小众股价值框架」——用户蓝图 2026-12：「旁边有单独的框架，让用户计算小众的股票价值（收费制）」。
// ProQuant 付费门（fail-closed）：/api/subscription-status 的 proquant 字段；未登录/未订阅/
// 出错/未配置 Supabase 一律 false（绝不越权），页面退化为「框架教育内容 + 锁定计算器 + 引导订阅」。
// 计算引擎 lib/smallCapValue.js 为纯函数、不依赖门控（可单测、可 SSR）。

const PRESET_IDS = ["hiddenGem", "overhyped", "neglected"];

function Field({ label, value, onChange, min, max, step }) {
  return (
    <label className="block text-sm">
      <span className="text-slate-600">{label}</span>
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none"
      />
    </label>
  );
}

function Stat({ label, value, hint }) {
  return (
    <div className="bg-white rounded-xl p-4 border border-slate-100">
      <div className="text-xs text-slate-500">{label}</div>
      <div className="text-lg font-semibold mt-1">{value}</div>
      {hint ? <div className="text-[11px] text-slate-400 mt-1">{hint}</div> : null}
    </div>
  );
}

function pct(x) {
  return Number.isFinite(x) ? `${(x * 100).toFixed(1)}%` : "—";
}

export default function SmallCapValuePage() {
  const { lang } = useLanguage();
  const L = lang === "en" ? en : zh;

  // ── ProQuant 付费门（fail-closed）──
  const [proquant, setProquant] = useState(false);
  const [gateChecked, setGateChecked] = useState(false);
  useEffect(() => {
    let alive = true;
    getAuthFetchHeaders()
      .then((headers) => fetch("/api/subscription-status", { credentials: "include", headers }))
      .then((r) => (r.ok ? r.json() : { proquant: false }))
      .then((d) => {
        if (!alive) return;
        setProquant(Boolean(d && d.proquant));
        setGateChecked(true);
      })
      .catch(() => {
        if (alive) setGateChecked(true); // 网络失败 → 保持 false（fail-closed）
      });
    return () => { alive = false; };
  }, []);

  // ── 输入（默认值 = 隐藏价值预置，首屏即有结果）──
  const [price, setPrice] = useState(12);
  const [eps, setEps] = useState(1.6);
  const [targetPE, setTargetPE] = useState(12);
  const [d0, setD0] = useState(0.3);
  const [g, setG] = useState(2); // 百分比
  const [r, setR] = useState(10); // 百分比
  const [volumeM, setVolumeM] = useState(3); // 日均成交额（百万美元）
  const [analysts, setAnalysts] = useState(1);
  const [sigmaPct, setSigmaPct] = useState(7); // 单期波动（百分比）

  const res = useMemo(
    () =>
      smallCapValueSummary({
        price,
        eps,
        targetPE,
        d0,
        g: Number(g) / 100,
        r: Number(r) / 100,
        avgDailyVolumeUsd: Number(volumeM) * 1e6,
        analystCount: Number(analysts),
        sigmaPer: Number(sigmaPct) / 100,
        horizon: 63,
      }),
    [price, eps, targetPE, d0, g, r, volumeM, analysts, sigmaPct],
  );

  const applyPreset = (id) => {
    const p = SMALLCAP_PRESETS[id];
    if (!p) return;
    setPrice(p.price);
    setEps(p.eps);
    setTargetPE(p.targetPE);
    setD0(p.d0);
    setG(p.g * 100);
    setR(p.r * 100);
    setVolumeM(p.avgDailyVolumeUsd / 1e6);
    setAnalysts(p.analystCount);
    setSigmaPct(p.sigmaPer * 100);
  };

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <Head>
        <title>{L.title} — Weacond</title>
        <meta name="description" content={L.subtitle} />
        <SeoHead title={L.title} description={L.subtitle} path="/small-cap-value" />
      </Head>
      <CalcLd slug="small-cap-value" />
      <FaqLd questions={L.faqs} />
      <StructuredData data={[
        howToLd(L.howToTitle, L.howTo, "/small-cap-value"),
        breadcrumbLd([{ name: "Home", href: "/" }, { name: L.title, href: "/small-cap-value" }]),
      ]} />
      <Navbar />
      <section className="pt-24 pb-16 px-4">
        <div className="max-w-3xl mx-auto">
          <div className="flex items-center gap-2 mb-2">
            <span className="text-3xl">💎</span>
            <h1 className="text-3xl font-bold">{L.title}</h1>
          </div>
          <p className="text-slate-500 mb-6">{L.subtitle}</p>

          {/* 框架教育内容（公开，不受门控）——锁定用户也能读到方法论 */}
          <div className="bg-white rounded-xl border border-slate-100 p-5 mb-6 text-sm space-y-2">
            <h2 className="font-semibold text-slate-800">{L.frameworkTitle}</h2>
            <p className="text-slate-500">{L.frameworkBody}</p>
            <ul className="text-slate-600 space-y-1 list-disc pl-5">
              <li>{L.factorLiq}</li>
              <li>{L.factorCov}</li>
              <li>{L.factorMult}</li>
            </ul>
          </div>

          {!gateChecked ? (
            <p className="text-sm text-slate-400">{L.checking}</p>
          ) : !proquant ? (
            <div className="bg-white rounded-xl border border-amber-200 p-6 mb-6">
              <h2 className="font-semibold text-amber-800 mb-2">{L.lockedTitle}</h2>
              <p className="text-sm text-slate-600 mb-4">{L.lockedBody}</p>
              <Link
                href="/pricing"
                className="inline-block bg-indigo-600 text-white text-sm font-medium px-5 py-2.5 rounded-lg hover:bg-indigo-700 transition"
              >
                {L.lockedCta}
              </Link>
            </div>
          ) : (
            <>
              {/* 预置场景 */}
              <div className="mb-4">
                <div className="text-xs text-slate-500 mb-2">{L.presetsLabel}</div>
                <div className="flex flex-wrap gap-2">
                  {PRESET_IDS.map((id) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => applyPreset(id)}
                      className="px-3 py-1.5 rounded-full text-xs bg-white border border-slate-200 hover:border-indigo-300 transition text-slate-700 hover:text-indigo-600"
                    >
                      {L.presetLabels[id]}
                    </button>
                  ))}
                </div>
              </div>

              {/* 输入 */}
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mb-6">
                <Field label={L.price} value={price} onChange={setPrice} min={0} step="0.01" />
                <Field label={L.eps} value={eps} onChange={setEps} min={0} step="0.01" />
                <Field label={L.targetPE} value={targetPE} onChange={setTargetPE} min={0} step="0.1" />
                <Field label={L.d0} value={d0} onChange={setD0} min={0} step="0.01" />
                <Field label={L.g} value={g} onChange={setG} min={0} step="0.1" />
                <Field label={L.r} value={r} onChange={setR} min={0} step="0.1" />
                <Field label={L.volumeM} value={volumeM} onChange={setVolumeM} min={0} step="0.1" />
                <Field label={L.analysts} value={analysts} onChange={setAnalysts} min={0} step="1" />
                <Field label={L.sigma} value={sigmaPct} onChange={setSigmaPct} min={0} step="0.5" />
              </div>

              {res && res.valid ? (
                <div className="space-y-4">
                  {/* 价值与安全边际 */}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <Stat label={L.fairValue} value={`$${Number(res.fairValue).toFixed(2)}`} />
                    <Stat label={L.conservative} value={`$${Number(res.conservativeValue).toFixed(2)}`} hint={L.conservativeHint} />
                    <Stat label={L.baseMos} value={pct(res.baseMarginOfSafety)} />
                    <Stat label={L.adjMos} value={pct(res.adjustedMarginOfSafety)} hint={L.adjMosHint} />
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <Stat label={L.upside} value={pct(res.upside)} />
                    <Stat label={L.bandLabel} value={L.band[res.band] || res.band} />
                    <Stat label={L.winProb} value={pct(res.win.probOfProfit)} hint={`${L.winBand95}: ${pct(res.win.confidenceBand[0])} – ${pct(res.win.confidenceBand[1])}`} />
                    <Stat label={L.score100} value={String(res.score100)} hint={L.scoreHint} />
                  </div>

                  {/* 调整因子明细 */}
                  <div className="bg-white rounded-xl border border-slate-100 p-5 text-sm">
                    <h2 className="font-semibold text-slate-800 mb-3">{L.adjustmentsTitle}</h2>
                    <ul className="space-y-1.5 text-slate-600">
                      <li>💧 {L.factorLiqShort}: {res.adjustments.liquidity.tier} (−{pct(res.adjustments.liquidity.discount)}) — {res.adjustments.liquidity.note}</li>
                      <li>🔭 {L.factorCovShort}: {res.adjustments.coverage.tier} (−{pct(res.adjustments.coverage.discount)}) — {res.adjustments.coverage.note}</li>
                      <li>🧮 {L.factorMultShort}: {res.adjustments.multiple.sanity} — {res.adjustments.multiple.note}</li>
                      <li>Σ {L.totalDiscount}: {pct(res.adjustments.totalDiscount)} → {L.qualityLabel}: {L.quality[res.dataQuality] || res.dataQuality}</li>
                    </ul>
                    {res.qualityFlags.length > 0 && (
                      <div className="mt-3 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-3">
                        {res.qualityFlags.join("；")}
                      </div>
                    )}
                  </div>

                  {/* 胜率判定 */}
                  <div className="bg-white rounded-xl border border-slate-100 p-5 text-sm">
                    <span className={`inline-block px-2.5 py-1 rounded-full text-xs font-medium ${res.win.verdict === "high" ? "bg-emerald-100 text-emerald-800" : res.win.verdict === "mid" ? "bg-amber-100 text-amber-800" : "bg-rose-100 text-rose-800"}`}>
                      {L.verdict[res.win.verdict] || res.win.verdict}
                    </span>
                    <p className="text-slate-500 mt-2">{L.winNote}</p>
                  </div>

                  {/* 假设清单（反幻觉：全部披露） */}
                  <div className="bg-white rounded-xl border border-slate-100 p-5 text-sm">
                    <h2 className="font-semibold text-slate-800 mb-3">{L.assumptionsTitle}</h2>
                    <ul className="space-y-1.5 text-slate-500 list-disc pl-5">
                      {res.assumptions.map((a, i) => <li key={i}>{a}</li>)}
                    </ul>
                    {res.fatTailWarning && (
                      <p className="mt-3 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-3">
                        ⚠️ {L.fatTail}
                      </p>
                    )}
                  </div>
                </div>
              ) : (
                <p className="text-sm text-rose-600">{L.invalid}</p>
              )}

              <FaqSection faqs={L.faqs} title={L.faqTitle} />
            </>
          )}

          <p className="mt-8 text-xs text-slate-400">{L.disclaimer}</p>

          <div className="mt-6 flex flex-wrap gap-2 text-xs">
            <Link href="/fair-value" className="text-indigo-600 hover:underline">{L.linkFairValue}</Link>
            <span className="text-slate-300">·</span>
            <Link href="/winrate" className="text-indigo-600 hover:underline">{L.linkWinrate}</Link>
            <span className="text-slate-300">·</span>
            <Link href="/black-swan" className="text-indigo-600 hover:underline">{L.linkBlackSwan}</Link>
          </div>

          <CrossLinks slug="small-cap-value" />
        </div>
      </section>
      <Footer />
    </div>
  );
}
const zh = {
  title: "小众股价值框架",
  subtitle:
    "大盘股有机构覆盖与深度流动性，散户难有超额视角；市值小、覆盖稀的小众股定价错误更多——但噪音大、倍数失真、尾部更肥。本框架用「价值锚 + 三类小众股折扣 + 盈利概率」给出可解释、可披露假设的评估（ProQuant 功能）。",
  howToTitle: "如何使用小众股价值框架",
  howTo: [
    "先读框架说明：流动性 / 覆盖度 / 估值倍数三类折扣如何作用于安全边际。",
    "点击预置场景（隐藏价值 / 炒作高价 / 零覆盖冷门）快速体验三种典型形态。",
    "输入现价、EPS、保守目标 PE，以及股息 D0、增长 g、要求回报 r（可选 DDM）。",
    "填写日均成交额（百万美元）、分析师覆盖数与单期波动，读取保守价值、调整后安全边际与盈利概率。",
    "核对假设清单与数据可信度标记：任何降级都会明示，绝不硬算。",
  ],
  frameworkTitle: "框架在做什么",
  frameworkBody:
    "价值锚沿用 PE 法（EPS × 保守目标 PE，可选 DDM 并列）。小众股的三类结构性折扣——流动性、覆盖度、估值倍数可信度——不直接砍价值，而是吃掉「安全边际」：价值是锚，折扣是执行成本与信息不对称的定价。最后把调整后边际映射为盈利概率（正态近似 + 肥尾警示）。",
  factorLiq: "💧 流动性折扣：日成交金额越低，进出成本与滑点越高，折扣越重（<0.5M 美元按极重 −15%）。",
  factorCov: "🔭 覆盖度折扣：分析师覆盖越少，信息不对称越强、纠错越慢（零覆盖按极重 −12%）。",
  factorMult: "🧮 倍数可信度：目标 PE 超出合理带 [8, 40] → 警惕价值陷阱或炒作（不硬折价值，只降数据可信度）。",
  factorLiqShort: "流动性",
  factorCovShort: "覆盖度",
  factorMultShort: "倍数",
  totalDiscount: "合计折扣",
  presetsLabel: "预置场景",
  presetLabels: {
    hiddenGem: "隐藏价值（流动性差但覆盖稀少）",
    overhyped: "炒作高价（高 PE + 覆盖扎堆）",
    neglected: "零覆盖冷门（无人问津）",
  },
  price: "现价 ($)",
  eps: "每股收益 EPS ($)",
  targetPE: "保守目标 PE",
  d0: "股息 D0 ($)",
  g: "永续增长 g (%)",
  r: "要求回报 r (%)",
  volumeM: "日均成交额 (百万美元)",
  analysts: "分析师覆盖数",
  sigma: "单期波动 σ (%)",
  fairValue: "公允价值（PE 法）",
  conservative: "保守价值",
  conservativeHint: "现价 × (1 + 调整后边际)",
  baseMos: "基础安全边际",
  adjMos: "调整后安全边际",
  adjMosHint: "扣除流动性/覆盖/倍数折扣",
  upside: "上涨空间",
  bandLabel: "边际分档",
  band: { deep: "深度便宜 (≥50%)", cheap: "便宜 (30–50%)", fair: "合理 (<30%)", overvalued: "高估 (<0)", na: "—" },
  winProb: "盈利概率",
  winBand95: "95% 置信带",
  winNote: "概率由调整后边际映射的 score 喂入胜率模型（正态近似）；置信带把评估期当作样本量代理，仅供参考。",
  score100: "综合评分 (0–100)",
  scoreHint: "保守边际 60% + 胜率 40%（教育性启发式）",
  qualityLabel: "数据可信度",
  quality: { high: "高（核心输入齐备）", medium: "中", low: "低（多项缺失，结论降级使用）" },
  adjustmentsTitle: "调整因子明细",
  assumptionsTitle: "假设与局限（全部披露）",
  fatTail: "小众股肥尾显著重于大盘：正态近似系统性高估确定性，极端行情下实际亏损概率高于本模型输出。",
  verdict: { high: "高胜率档", mid: "中等", low: "低胜率档", unknown: "未知" },
  invalid: "请输入合法的现价与 EPS（均需 > 0）；亏损股请用风控/黑天鹅模块。",
  disclaimer: "教育性参考，非投资建议。小众股尾部风险显著高于大盘；本框架不编造目标价与评级，所有折扣与降级均显式披露。",
  checking: "正在校验订阅状态…",
  lockedTitle: "🔒 本框架为 ProQuant 功能",
  lockedBody:
    "计算器与完整评估（保守价值 / 调整因子 / 盈利概率 / 假设清单）面向 ProQuant 订阅用户开放。上方方法论说明对所有访客公开。",
  lockedCta: "查看 ProQuant 方案 →",
  faqTitle: "常见问题",
  faqs: [
    { q: "为什么折扣作用于「安全边际」而不是直接砍价值？", a: "价值是估值锚（PE/DDM 的产出），流动性与覆盖度是执行成本与信息不对称——它们影响你「能以多大把握买到」，而非公司本身值多少钱。把折扣并入安全边际，既保留价值锚的稳定性，又让保守价值诚实反映小众股的现实折价。" },
    { q: "数据不全时框架会硬算吗？", a: "不会。核心输入（现价/EPS）缺失直接拒绝估值；流动性、覆盖度、目标 PE 缺失会给出显式的质量标记（dataQuality 降级 + 提示语），按保守方向处理折扣，绝不假装数据齐备。" },
    { q: "盈利概率是怎么来的？可信吗？", a: "由调整后安全边际映射为 score，喂入基于正态近似的首次 Passage Time 模型（评估期默认 63 个交易日 ≈ 一个季度）。它衡量「方向性把握」，不是收益承诺；置信带把评估期当样本量代理，属粗略近似。肥尾警示永远开启。" },
    { q: "这个框架适合大盘股吗？", a: "可以算，但意义有限：大盘股流动性与覆盖充足，三类折扣趋近于零，输出退化为普通公允价值 + 胜率评估。它的存在理由是为覆盖稀、流动性浅的小众股提供诚实的折价视角。" },
  ],
  linkFairValue: "公允价值计算器",
  linkWinrate: "胜率显著性检验",
  linkBlackSwan: "黑天鹅防御",
};
const en = {
  title: "Small-Cap Value Framework",
  subtitle:
    "Large caps carry analyst coverage and deep liquidity; small, neglected names misprice more — but with more noise, distorted multiples and fatter tails. This framework combines a value anchor + three small-cap discounts + win probability into an explainable, assumption-disclosed assessment (ProQuant feature).",
  howToTitle: "How to use the Small-Cap Value Framework",
  howTo: [
    "Read the framework notes first: how liquidity / coverage / multiple-sanity discounts act on the margin of safety.",
    "Click a preset (hidden gem / overhyped / neglected) to feel the three typical shapes.",
    "Enter price, EPS and a conservative target P/E, plus dividend D0, growth g and required return r (optional DDM).",
    "Fill in average daily volume ($M), analyst coverage and per-period volatility, then read the conservative value, adjusted margin of safety and win probability.",
    "Check the assumptions list and data-quality flags: every degradation is explicit — the model never computes blindly.",
  ],
  frameworkTitle: "What the framework does",
  frameworkBody:
    "The value anchor follows the P/E method (EPS × conservative target P/E, optional DDM alongside). Three structural small-cap discounts — liquidity, coverage and multiple sanity — do not slash value; they eat the margin of safety: value is the anchor, discounts price in execution costs and information asymmetry. The adjusted margin is then mapped to a win probability (normal approximation + fat-tail warning).",
  factorLiq: "💧 Liquidity discount: the lower the daily traded value, the higher the entry/exit cost and slippage (below $0.5M gets the heaviest −15%).",
  factorCov: "🔭 Coverage discount: fewer analysts means stronger information asymmetry and slower error correction (zero coverage gets the heaviest −12%).",
  factorMult: "🧮 Multiple sanity: a target P/E outside the sane band [8, 40] flags value traps or hype (no hard value cut; it degrades data quality instead).",
  factorLiqShort: "Liquidity",
  factorCovShort: "Coverage",
  factorMultShort: "Multiple",
  totalDiscount: "Total discount",
  presetsLabel: "Presets",
  presetLabels: {
    hiddenGem: "Hidden gem (illiquid but under-covered)",
    overhyped: "Overhyped (high P/E + crowded coverage)",
    neglected: "Neglected (zero coverage)",
  },
  price: "Price ($)",
  eps: "EPS ($)",
  targetPE: "Conservative target P/E",
  d0: "Dividend D0 ($)",
  g: "Perpetual growth g (%)",
  r: "Required return r (%)",
  volumeM: "Avg daily volume ($M)",
  analysts: "Analyst coverage",
  sigma: "Per-period σ (%)",
  fairValue: "Fair value (P/E)",
  conservative: "Conservative value",
  conservativeHint: "price × (1 + adjusted MoS)",
  baseMos: "Base margin of safety",
  adjMos: "Adjusted margin of safety",
  adjMosHint: "after liquidity/coverage/multiple discounts",
  upside: "Upside",
  bandLabel: "MoS band",
  band: { deep: "Deep (≥50%)", cheap: "Cheap (30–50%)", fair: "Fair (<30%)", overvalued: "Overvalued (<0)", na: "—" },
  winProb: "Win probability",
  winBand95: "95% band",
  winNote: "The probability feeds the adjusted margin (as a score) into the win-rate model (normal approximation); the band treats the horizon as a sample-size proxy — indicative only.",
  score100: "Composite score (0–100)",
  scoreHint: "60% conservative MoS + 40% win probability (educational heuristic)",
  qualityLabel: "Data quality",
  quality: { high: "High (all core inputs)", medium: "Medium", low: "Low (multiple gaps — use conclusions with care)" },
  adjustmentsTitle: "Adjustment breakdown",
  assumptionsTitle: "Assumptions & limitations (fully disclosed)",
  fatTail: "Small caps carry much fatter tails than large caps: the normal approximation systematically overstates certainty — in extreme regimes the real loss probability is higher than this model shows.",
  verdict: { high: "High-win tier", mid: "Moderate", low: "Low-win tier", unknown: "Unknown" },
  invalid: "Enter a valid price and EPS (both > 0); for loss-makers use the risk / black-swan modules.",
  disclaimer: "Educational only, not investment advice. Small-cap tail risk is far heavier than large caps; this framework never fabricates target prices or ratings — every discount and degradation is disclosed.",
  checking: "Checking subscription status…",
  lockedTitle: "🔒 This framework is a ProQuant feature",
  lockedBody:
    "The calculator and full assessment (conservative value / adjustments / win probability / assumptions) are open to ProQuant subscribers. The methodology notes above are public to every visitor.",
  lockedCta: "See ProQuant plans →",
  faqTitle: "FAQ",
  faqs: [
    { q: "Why do discounts hit the margin of safety instead of value directly?", a: "Value is the valuation anchor (the P/E/DDM output); liquidity and coverage are execution costs and information asymmetry — they change how confidently you can buy, not what the business is worth. Folding discounts into the margin of safety keeps the anchor stable while making the conservative value honestly reflect small-cap reality." },
    { q: "Does the framework compute blindly with missing data?", a: "No. Missing core inputs (price/EPS) refuse valuation outright; missing liquidity, coverage or target P/E produce explicit quality flags (data-quality degradation + notes), discounts move in the conservative direction, and it never pretends the data is complete." },
    { q: "Where does the win probability come from — can I trust it?", a: "The adjusted margin of safety is mapped to a score and fed into a first-passage-time model under a normal approximation (default horizon of 63 trading days ≈ one quarter). It measures directional conviction, not a return promise; the band treats the horizon as a sample-size proxy — a rough approximation. The fat-tail warning is always on." },
    { q: "Is this framework suitable for large caps?", a: "You can run it, but it adds little: with ample liquidity and coverage the three discounts approach zero and the output degenerates into a plain fair-value + win-rate assessment. It exists precisely to give neglected, illiquid small caps an honest discounted view." },
  ],
  linkFairValue: "Fair-value calculator",
  linkWinrate: "Win-rate significance",
  linkBlackSwan: "Black-swan defense",
};
