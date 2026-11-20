"use client";

// pages/strategies/[id].js — 单条已上架策略详情（手册 §8 用户侧）
// 拉 /api/strategies/[id]（PII-free），展示完整回测 + 风险 + 作者 + 价格。
// 「获取」：免费 → POST /api/strategies/[id]/purchase 落认领；付费已配 Stripe → 200 pending + checkout_url（跳收款，所有权由 /api/checkout/webhook 落库）；
// 未配 Stripe → 202 requires_checkout 前向兼容降级。「在回测中试用」→ /backtest?strategy=<id>（展示本策略公开绩效，非引擎重跑）。
import { useState, useEffect } from "react";
import Navbar from "../../components/Navbar";
import Footer from "../../components/Footer";
import { useLanguage } from "../../contexts/LanguageContext";
import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { strategyMetrics } from "../../lib/marketplace.js";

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

  // 「我的策略」：登录后拉已拥有列表（PII-free，仅 id 列表），判断当前策略是否已获取
  const [owned, setOwned] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [claimMsg, setClaimMsg] = useState("");
  const id = router.query.id ? String(router.query.id) : "";

  useEffect(() => {
    if (state.status !== "ok" || !id) return;
    fetch("/api/strategies/owned", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : { owned: [] }))
      .then((d) => setOwned(Array.isArray(d.owned) && d.owned.map(String).includes(id)))
      .catch(() => setOwned(false));
  }, [state.status, id]);

  // 「获取」：免费 → 落一条认领（201 / 200 claimed）；付费已配 Stripe → 200 {status:"pending",checkout_url}（跳收款，所有权由 webhook 落库）；
  // 付费未配 Stripe → 202 requires_checkout（前向兼容降级）；401 → 提示登录。
  async function handleClaim() {
    if (!id || owned || claiming) return;
    setClaiming(true);
    setClaimMsg("");
    try {
      const r = await fetch(`/api/strategies/${encodeURIComponent(id)}/purchase`, {
        method: "POST",
        credentials: "include",
      });
      const d = await r.json().catch(() => ({}));
      // 付费已配 Stripe：200 pending → 跳 Stripe 收款页（不直接置 owned；所有权由 webhook 落库后下次进入刷新）
      if (r.status === 200 && d.status === "pending" && d.checkout_url) {
        setClaimMsg(L.checkoutRedirect);
        window.location.assign(d.checkout_url);
        return;
      }
      if (r.status === 201 || (r.status === 200 && d.status !== "pending")) {
        setOwned(true);
        setClaimMsg(d.alreadyOwned ? L.alreadyOwned : L.claimed);
      } else if (r.status === 202) {
        setClaimMsg(L.checkoutComing);
      } else if (r.status === 401) {
        setClaimMsg(L.loginToClaim);
      } else {
        setClaimMsg(L.claimFailed);
      }
    } catch (_e) {
      setClaimMsg(L.claimFailed);
    } finally {
      setClaiming(false);
    }
  }

  const s = state.strategy;
  // 指标经 strategyMetrics 从嵌套投影抽取（单一事实源，与 /backtest banner 同源）
  const metrics = strategyMetrics(s);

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
                  <Stat label={L.sharpe} value={metrics.sharpe} />
                  <Stat label={L.maxDD} value={metrics.maxDD} suffix="%" tone="red" />
                  <Stat label={L.winRate} value={metrics.winRate} suffix="%" />
                  <Stat label={L.trades} value={metrics.trades} />
                </div>
              ) : (
                <p className="text-sm text-slate-400 mb-6">{L.noBacktest}</p>
              )}

              <div className="mt-6 pt-6 border-t border-slate-100">
                <p className="text-xs text-slate-400 max-w-md mb-4">{L.disclaimer}</p>
                <div className="flex flex-wrap items-center gap-3">
                  {owned ? (
                    <Link
                      href="/strategies/owned"
                      className="inline-block bg-green-50 text-green-700 px-6 py-2.5 rounded-lg font-semibold hover:bg-green-100 transition-colors"
                    >
                      ✓ {L.owned}
                    </Link>
                  ) : s.price_cents && s.price_cents > 0 ? (
                    <button
                      onClick={handleClaim}
                      disabled={claiming}
                      className="inline-block bg-indigo-600 text-white px-6 py-2.5 rounded-lg font-semibold hover:bg-indigo-500 transition-colors disabled:opacity-50"
                    >
                      {claiming ? L.claiming : `${L.get} · $${(s.price_cents / 100).toFixed(2)}`}
                    </button>
                  ) : (
                    <button
                      onClick={handleClaim}
                      disabled={claiming}
                      className="inline-block bg-indigo-600 text-white px-6 py-2.5 rounded-lg font-semibold hover:bg-indigo-500 transition-colors disabled:opacity-50"
                    >
                      {claiming ? L.claiming : L.getFree}
                    </button>
                  )}
                  <Link
                    href={`/backtest?strategy=${encodeURIComponent(id)}`}
                    className="inline-block bg-slate-100 text-slate-700 px-6 py-2.5 rounded-lg font-semibold hover:bg-slate-200 transition-colors"
                  >
                    {L.tryInBacktest}
                  </Link>
                </div>
                {claimMsg && <p className="text-xs text-slate-500 mt-2">{claimMsg}</p>}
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
  owned: "已获取",
  get: "获取",
  getFree: "免费获取",
  claiming: "获取中…",
  claimed: "已获取该策略 ✓",
  alreadyOwned: "你已拥有该策略",
  checkoutComing: "支付功能即将上线，可先在回测中试用",
  checkoutRedirect: "正在跳转收款…",
  loginToClaim: "请先登录后获取",
  claimFailed: "获取失败，请重试",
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
  owned: "Owned",
  get: "Get",
  getFree: "Get for Free",
  claiming: "Getting…",
  claimed: "You now own this strategy ✓",
  alreadyOwned: "You already own this strategy",
  checkoutComing: "Payment coming soon — try it in backtest first",
  checkoutRedirect: "Redirecting to payment…",
  loginToClaim: "Please sign in to get this strategy",
  claimFailed: "Could not get — please retry",
};