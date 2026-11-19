"use client";

// pages/strategies/[id].js — 单条已上架策略详情（手册 §8 用户侧）
// 拉 /api/strategies/[id]（PII-free），展示完整回测 + 风险 + 作者 + 价格。
// 「获取」= 在 /backtest 试用（复用 metadata.strategy_id 挂载，沿用现有产品路径，无需新增收款基建）。
import { useState, useEffect } from "react";
import Navbar from "../../components/Navbar";
import Footer from "../../components/Footer";
import { useLanguage } from "../../contexts/LanguageContext";
import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";

export default function StrategyDetail() {
  const { lang } = useLanguage();
  const router = useRouter();
  const L = lang === "en" ? en : zh;
  const [state, setState] = useState({ status: "loading" });

  useEffect(() => {
    if (!router.isReady) return;
    const id = router.query.id;
    if (!id) {
      setState({ status: "notfound" });
      return;
    }
    setState({ status: "loading" });
    fetch(`/api/strategies/${encodeURIComponent(id)}`)
      .then((r) => (r.ok ? r.json() : { error: "not_found" }))
      .then((d) => {
        if (d.error || !d.strategy) setState({ status: "notfound" });
        else setState({ status: "ok", strategy: d.strategy });
      })
      .catch(() => setState({ status: "notfound" }));
  }, [router.isReady, router.query.id]);

  const s = state.strategy;

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <Head>
        <title>{s ? `${s.strategy_name} — ${L.title}` : L.title}</title>
      </Head>
      <Navbar />
      <section className="pt-24 pb-16 px-4">
        <div className="max-w-3xl mx-auto">
          <Link href="/strategies" className="text-sm text-slate-500 hover:text-indigo-600">
            ← {L.back}
          </Link>

          {state.status === "loading" && (
            <p className="text-slate-500 mt-8">{L.loading}…</p>
          )}

          {state.status === "notfound" && (
            <div className="text-center py-16">
              <div className="text-5xl mb-4">🔍</div>
              <p className="text-slate-500 text-lg">{L.notfound}</p>
              <Link href="/strategies" className="inline-block mt-4 text-indigo-600 hover:underline">
                {L.back} →
              </Link>
            </div>
          )}

          {state.status === "ok" && s && (
            <div className="mt-6 bg-white rounded-xl p-8 shadow-sm border border-slate-100">
              <div className="flex items-start justify-between mb-2">
                <h1 className="text-2xl font-bold">{s.strategy_name || L.untitled}</h1>
                {s.price_cents && s.price_cents > 0 ? (
                  <span className="font-bold text-indigo-600">${(s.price_cents / 100).toFixed(2)}</span>
                ) : (
                  <span className="font-medium text-green-600">{L.free}</span>
                )}
              </div>
              <div className="flex gap-3 text-xs text-slate-500 mb-6">
                {s.category && <span className="px-2 py-0.5 rounded bg-slate-100">{s.category}</span>}
                {s.risk_level && <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-700">{L.risk}: {s.risk_level}</span>}
                {s.author && <span>@{s.author}</span>}
                <span>{s.sales_count || 0} {L.sold}</span>
              </div>

              {s.backtest ? (
                <div className="grid grid-cols-4 gap-2 text-center mb-6">
                  <Stat label={L.sharpe} value={s.backtest.sharpe} />
                  <Stat label={L.maxDD} value={s.backtest.maxDD} suffix="%" tone="red" />
                  <Stat label={L.winRate} value={s.backtest.winRate} suffix="%" />
                  <Stat label={L.trades} value={s.backtest.trades} />
                </div>
              ) : (
                <p className="text-sm text-slate-400 mb-6">{L.noBacktest}</p>
              )}

              <div className="flex items-center justify-between mt-6 pt-6 border-t border-slate-100">
                <p className="text-xs text-slate-400 max-w-md">{L.disclaimer}</p>
                <Link
                  href="/backtest"
                  className="ml-4 inline-block bg-indigo-600 text-white px-6 py-2.5 rounded-lg font-semibold hover:bg-indigo-500 transition-colors"
                >
                  {L.tryInBacktest}
                </Link>
              </div>
            </div>
          )}
        </div>
      </section>
      <Footer />
    </div>
  );
}

function Stat({ label, value, suffix, tone }) {
  const shown = value === null || value === undefined || value === 0 ? "—" : `${value}${suffix || ""}`;
  return (
    <div>
      <div className="text-xs text-slate-400">{label}</div>
      <div className={`font-bold text-sm ${tone === "red" ? "text-red-500" : "text-slate-800"}`}>{shown}</div>
    </div>
  );
}

const zh = {
  title: "策略详情",
  back: "返回策略市场",
  loading: "加载",
  notfound: "未找到该策略（可能已下架或不存在）",
  untitled: "未命名策略",
  free: "免费",
  risk: "风险",
  sold: "人购买",
  sharpe: "夏普",
  maxDD: "最大回撤",
  winRate: "胜率",
  trades: "交易笔数",
  noBacktest: "暂无回测数据",
  disclaimer: "策略表现基于历史回测，不代表未来收益。使用前请充分理解风险。",
  tryInBacktest: "在回测中试用 →",
};
const en = {
  title: "Strategy Detail",
  back: "Back to Marketplace",
  loading: "Loading",
  notfound: "Strategy not found (may be offlined or nonexistent)",
  untitled: "Untitled Strategy",
  free: "Free",
  risk: "Risk",
  sold: "sold",
  sharpe: "Sharpe",
  maxDD: "Max DD",
  winRate: "Win",
  trades: "Trades",
  noBacktest: "No backtest data",
  disclaimer: "Strategy performance is based on historical backtests and does not guarantee future results. Understand risks before use.",
  tryInBacktest: "Try in Backtest →",
};