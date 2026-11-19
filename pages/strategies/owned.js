"use client";

import { useState, useEffect } from "react";
import Navbar from "../../components/Navbar";
import { useLanguage } from "../../contexts/LanguageContext";
import Head from "next/head";
import Link from "next/link";

export const metadata = {
  title: "我的策略 — Weacond",
  description: "你已获取的量化策略，一键在回测中试用",
  robots: { index: false, follow: true },
};

// 与 /api/strategies/owned（仅 id，PII-free）取数，与市场目录 /api/strategies 求交得绩效摘要。
// 三种态：未登录(401)→登录提示；已登录空(200 [])→引导去市场；已登录有→列表。
export default function MyStrategiesPage() {
  const { lang } = useLanguage();
  const L = lang === "en" ? en : zh;
  // status: "loading" | "anon" | "empty" | "ok" | "error"
  const [state, setState] = useState({ status: "loading", items: [] });

  useEffect(() => {
    let alive = true;
    Promise.all([
      fetch("/api/strategies/owned", { credentials: "include" }).then(async (r) => ({ status: r.status, data: await r.json().catch(() => ({})) })),
      fetch("/api/strategies").then(async (r) => (r.ok ? r.json().catch(() => ({ strategies: [] })) : { strategies: [] })),
    ])
      .then(([owned, catalog]) => {
        if (!alive) return;
        if (owned.status === 401) return setState({ status: "anon", items: [] });
        const ids = new Set((Array.isArray(owned.data.owned) ? owned.data.owned : []).map(String));
        if (ids.size === 0) return setState({ status: "empty", items: [] });
        const items = (catalog.strategies || []).filter((s) => s.id != null && ids.has(String(s.id)));
        setState({ status: items.length ? "ok" : "empty", items });
      })
      .catch(() => alive && setState({ status: "error", items: [] }));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <Head>
        <title>{L.title}</title>
        <meta name="description" content={L.desc} />
        <meta name="robots" content="noindex, follow" />
      </Head>
      <Navbar />
      <main className="max-w-4xl mx-auto px-4 py-12">
        <h1 className="text-2xl font-bold mb-1">{L.heading}</h1>
        <p className="text-slate-500 mb-6">{L.subtitle}</p>

        {state.status === "loading" && <div className="text-slate-400 py-12 text-center">{L.loading}</div>}

        {state.status === "anon" && (
          <div className="bg-white rounded-xl p-8 border border-slate-100 text-center">
            <p className="text-slate-600 mb-4">{L.anon}</p>
            <div className="flex gap-3 justify-center">
              <Link href="/login" className="px-5 py-2.5 rounded-lg bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-500 transition-colors">{L.login}</Link>
              <Link href="/strategies" className="px-5 py-2.5 rounded-lg bg-slate-100 text-slate-700 text-sm font-semibold hover:bg-slate-200 transition-colors">{L.browseMarket}</Link>
            </div>
          </div>
        )}

        {state.status === "empty" && (
          <div className="bg-white rounded-xl p-8 border border-slate-100 text-center">
            <p className="text-slate-600 mb-4">{L.empty}</p>
            <Link href="/strategies" className="px-5 py-2.5 rounded-lg bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-500 transition-colors">{L.browseMarket}</Link>
          </div>
        )}

        {state.status === "error" && <div className="text-amber-600 text-sm">{L.error}</div>}

        {state.status === "ok" && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {state.items.map((s) => {
              const price = s.price_cents ? `$${(s.price_cents / 100).toFixed(2)}` : L.free;
              return (
                <div key={String(s.id)} className="bg-white rounded-xl p-5 border border-slate-100 hover:shadow-md transition-shadow">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-semibold">{s.name}</h3>
                      <p className="text-xs text-slate-500 mt-0.5">{s.author ? `by ${s.author}` : L.unknownAuthor}</p>
                    </div>
                    <span className="shrink-0 text-xs font-medium text-green-600 bg-green-50 px-2 py-0.5 rounded">{price}</span>
                  </div>
                  <dl className="grid grid-cols-3 gap-2 mt-4 text-center">
                    <div>
                      <dt className="text-[10px] text-slate-400 uppercase">{L.sharpe}</dt>
                      <dd className="text-sm font-semibold">{s.sharpe != null ? s.sharpe : "—"}</dd>
                    </div>
                    <div>
                      <dt className="text-[10px] text-slate-400 uppercase">{L.maxDD}</dt>
                      <dd className="text-sm font-semibold">{s.maxDrawdown != null ? `-${s.maxDrawdown}%` : "—"}</dd>
                    </div>
                    <div>
                      <dt className="text-[10px] text-slate-400 uppercase">{L.trades}</dt>
                      <dd className="text-sm font-semibold">{s.numTrades != null ? s.numTrades : "—"}</dd>
                    </div>
                  </dl>
                  <div className="flex gap-2 mt-4">
                    <Link href={`/strategies/${encodeURIComponent(String(s.id))}`} className="flex-1 text-center px-3 py-2 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold hover:bg-slate-200 transition-colors">
                      {L.viewDetail}
                    </Link>
                    <Link href={`/backtest?strategy=${encodeURIComponent(String(s.id))}`} className="flex-1 text-center px-3 py-2 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-500 transition-colors">
                      {L.tryInBacktest}
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}

const zh = {
  title: "我的策略",
  desc: "你已获取的量化策略",
  heading: "我的策略",
  subtitle: "你已获取的量化策略，一键在回测中试用",
  loading: "加载中…",
  anon: "登录后查看并管理你的策略",
  login: "登录",
  browseMarket: "去策略市场",
  empty: "你还没有获取任何策略，去策略市场挑选一个",
  error: "加载失败，请刷新重试",
  free: "免费",
  unknownAuthor: "作者未公开",
  sharpe: "夏普",
  maxDD: "最大回撤",
  trades: "交易数",
  viewDetail: "查看详情",
  tryInBacktest: "在回测中试用 →",
};

const en = {
  title: "My Strategies",
  desc: "Your acquired quantitative strategies",
  heading: "My Strategies",
  subtitle: "Strategies you own — run them in backtest with one click",
  loading: "Loading…",
  anon: "Sign in to view and manage your strategies",
  login: "Sign in",
  browseMarket: "Browse Marketplace",
  empty: "You haven't acquired any strategies yet — pick one from the marketplace",
  error: "Failed to load. Please refresh.",
  free: "Free",
  unknownAuthor: "Author not disclosed",
  sharpe: "Sharpe",
  maxDD: "Max DD",
  trades: "Trades",
  viewDetail: "Details",
  tryInBacktest: "Try in Backtest →",
};