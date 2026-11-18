// components/CreatorRevenue.js — 创作者分润透明面板（手册 §8 创作者生态，护城河可见化）
//
// 把 lib/marketplace.js 的「阶梯分润 + 审核要求 + 收益测算」做成可见 UI：
//   · 透明 = 信任（向潜在创作者说清「平台/创作者/推广者各拿多少」，降不确定焦虑）。
//   · 收益测算：输入月销量 × 单价 → 用 computeSplit 算出创作者实得（随销量升档）。
// SSR 安全：useState 初始值在服务端/客户端一致 → 无 hydration mismatch；
//   纯逻辑（分润/守恒/越界）已在 lib/marketplace.js 单测，本组件只负责展示与输入。
"use client";

import { useState } from "react";
import {
  computeSplit,
  splitForTier,
  CREATOR_TIERS,
  REVIEW_STATES,
  RISK_LEVELS,
} from "../lib/marketplace.js";

const fmtUSD = (cents) => {
  const dollars = Math.max(0, Math.trunc(cents || 0)) / 100;
  return "$" + dollars.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

export default function CreatorRevenue({ lang = "zh" }) {
  const L = lang === "en" ? en : zh;
  // 默认 50 份 × $9.90/月；服务端/客户端初始一致 → 无 hydration mismatch。
  const [sales, setSales] = useState(50);
  const [priceCents, setPriceCents] = useState(990);

  const salesN = Number.isFinite(sales) && sales >= 0 ? Math.trunc(sales) : 0;
  const priceN = Number.isFinite(priceCents) && priceCents >= 0 ? Math.trunc(priceCents) : 0;
  const monthlyCents = salesN * priceN;
  const split = computeSplit(monthlyCents, { salesTier: salesN });
  const tier = splitForTier(salesN);
  const nextTier = CREATOR_TIERS.filter((t) => t.minSales > salesN).sort((a, b) => a.minSales - b.minSales)[0];

  return (
    <section className="bg-white rounded-xl p-6 shadow-sm border border-slate-100" aria-label={L.title}>
      <h3 className="font-semibold text-lg mb-1">{L.title}</h3>
      <p className="text-sm text-slate-500 mb-5">{L.subtitle}</p>

      <div className="grid sm:grid-cols-3 gap-3 mb-6">
        {CREATOR_TIERS.map((t) => (
          <div
            key={t.label}
            className={`rounded-lg border p-4 ${t.label === tier.label ? "border-indigo-300 bg-indigo-50" : "border-slate-100"}`}
          >
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-1">{t.label}</div>
            <div className="text-2xl font-bold text-indigo-600">{Math.round(t.creator * 100)}%</div>
            <div className="text-xs text-slate-500 mt-1">{L.youGet}</div>
            <div className="text-xs text-slate-400 mt-2">{L.minSales}: {t.minSales}+</div>
            <div className="text-xs text-slate-400">
              {L.splitLine.replace("{p}", Math.round(t.platform * 100)).replace("{c}", Math.round(t.creator * 100)).replace("{m}", Math.round(t.promoter * 100))}
            </div>
          </div>
        ))}
      </div>

      <div className="grid sm:grid-cols-2 gap-4 mb-6">
        <div>
          <label className="block text-xs text-slate-500 mb-1" htmlFor="cr-sales">{L.salesLabel}</label>
          <input
            id="cr-sales"
            type="number"
            min="0"
            value={salesN}
            onChange={(e) => setSales(Number(e.target.value))}
            className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200"
          />
          <label className="block text-xs text-slate-500 mt-3 mb-1" htmlFor="cr-price">{L.priceLabel}</label>
          <input
            id="cr-price"
            type="number"
            min="0"
            step="100"
            value={priceN}
            onChange={(e) => setPriceCents(Number(e.target.value))}
            className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200"
          />
          <div className="text-xs text-slate-400 mt-1">{L.priceHint}</div>
        </div>
        <div className="rounded-lg bg-slate-50 p-4 flex flex-col justify-center">
          <div className="text-xs text-slate-500 mb-1">{L.monthlyRevenue}</div>
          <div className="text-2xl font-bold text-slate-900 mb-3">{fmtUSD(monthlyCents)}</div>
          {split ? (
            <div className="space-y-1 text-sm">
              <div className="flex justify-between"><span className="text-slate-500">{L.youTake}</span><span className="font-semibold text-indigo-600">{fmtUSD(split.creatorCents)}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">{L.platform}</span><span className="text-slate-700">{fmtUSD(split.platformCents)}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">{L.promoter}</span><span className="text-slate-700">{fmtUSD(split.promoterCents)}</span></div>
              {nextTier && salesN < nextTier.minSales && (
                <div className="text-xs text-amber-600 pt-1">
                  {L.nextTier.replace("{n}", nextTier.minSales - salesN).replace("{pct}", Math.round(nextTier.creator * 100))}
                </div>
              )}
            </div>
          ) : (
            <div className="text-sm text-slate-400">{L.na}</div>
          )}
        </div>
      </div>

      <div className="border-t border-slate-100 pt-4">
        <div className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-2">{L.reviewTitle}</div>
        <div className="flex flex-wrap gap-2 mb-3">
          {REVIEW_STATES.map((st) => (
            <span key={st} className="text-xs bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full">{st}</span>
          ))}
        </div>
        <ul className="text-xs text-slate-500 space-y-1 list-disc list-inside">
          <li>{L.reqRisk}：{RISK_LEVELS.join(" / ")}</li>
          <li>{L.reqAssumptions}</li>
          <li>{L.reqSample}</li>
          <li>{L.reqPlagiarism}</li>
        </ul>
      </div>
    </section>
  );
}

const zh = {
  title: "创作者分润透明",
  subtitle: "你上传策略，平台帮你审核 + 分发，收入这样分（随你的累计销量升档，越卖越赚）。",
  youGet: "你（创作者）",
  minSales: "累计销量",
  splitLine: "平台 {p}% · 你 {c}% · 推广 {m}%",
  salesLabel: "月销量（份）",
  priceLabel: "单价（美分）",
  priceHint: "$9.9/月 = 990；$29.9/月 = 2990",
  monthlyRevenue: "月流水",
  youTake: "你实得",
  platform: "平台",
  promoter: "推广者",
  nextTier: "再卖 {n} 份 → 升档，你拿 {pct}%",
  na: "—",
  reviewTitle: "上架要求",
  reqRisk: "需标注风险等级",
  reqAssumptions: "需列出回测假设（佣金/滑点/流动性）",
  reqSample: "需有回测样本（≥ 1 笔）",
  reqPlagiarism: "抄袭检测 + 人工仲裁（相似度 ≥ 0.85 进人审）",
};
const en = {
  title: "Creator Revenue — Transparent",
  subtitle: "Upload a strategy; we review + distribute. Here's the split — it rises with your cumulative sales.",
  youGet: "You (creator)",
  minSales: "Cumulative sales",
  splitLine: "Platform {p}% · You {c}% · Promoter {m}%",
  salesLabel: "Monthly sales (units)",
  priceLabel: "Price (USD cents)",
  priceHint: "$9.9/mo = 990; $29.9/mo = 2990",
  monthlyRevenue: "Monthly revenue",
  youTake: "You take",
  platform: "Platform",
  promoter: "Promoter",
  nextTier: "Sell {n} more → next tier, you get {pct}%",
  na: "—",
  reviewTitle: "Listing requirements",
  reqRisk: "Declare a risk level",
  reqAssumptions: "List backtest assumptions (commission/slippage/liquidity)",
  reqSample: "Provide backtest sample (≥ 1 trade)",
  reqPlagiarism: "Plagiarism check + human arbitration (≥ 0.85 similarity → review)",
};

