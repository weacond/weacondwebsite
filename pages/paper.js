"use client";

import { useState, useEffect, useMemo } from "react";
import Navbar from "../components/Navbar";
import { useLanguage } from "../contexts/LanguageContext";
import { usePaper, markPositions } from "../lib/paper";
import StaleBadge from "../components/StaleBadge";
// 修复：EmptyState 曾在 3 处使用但未导入 → 空持仓（新用户默认态）触发 ReferenceError，
// 整页落入 ErrorBoundary 兜底。补上导入；并以 tests/componentImports.guard.test.mjs 静态守卫防复发。
import EmptyState from "../components/EmptyState";
import Head from "next/head";
import SeoHead from "../components/SeoHead.js";
import Footer from "../components/Footer";
import { useRouter } from "next/router";

// 账户起始现金（美元）：余额 = 起始现金 + 已实现盈亏，随平仓实时更新。
// 此前页面硬编码 "$105,870" 静态余额，与下方浮盈/已实现盈亏对不上账（关单后余额不动，令人困惑）。
const START_CASH = 100000;

export default function PaperPage() {
  const { lang } = useLanguage();
  const L = lang === "en" ? en : zh;
  const [tab, setTab] = useState("positions");
  const { positions, trades, openPosition, closePosition, realizedPnl, totalPnl } = usePaper();
  const [form, setForm] = useState({ ticker: "", name: "", qty: "1", entry: "" });
  const router = useRouter();
  const [marking, setMarking] = useState(false);
  const [markLive, setMarkLive] = useState(null);
  const [wlPrices, setWlPrices] = useState({});
  const [wlLive, setWlLive] = useState(null);
  const [lastMarked, setLastMarked] = useState(null);
  const [markStale, setMarkStale] = useState(false); // 持仓盯市：任一现价来自 SW 缓存
  const [markStaleAt, setMarkStaleAt] = useState(null);
  const [wlStale, setWlStale] = useState(false); // 观察列表：任一现价来自 SW 缓存
  const [wlStaleAt, setWlStaleAt] = useState(null);

  // 盯市：用 /api/marketdata 最新价更新各持仓现价，浮动盈亏随之真实化（无 key 时为演示价）
  const refreshPrices = async () => {
    const tickers = [...new Set(positions.map((p) => p.ticker))];
    if (!tickers.length) return;
    setMarking(true);
    try {
      const results = await Promise.all(tickers.map(async (t) => {
        try {
          const res = await fetch(`/api/marketdata?symbol=${encodeURIComponent(t)}&interval=Daily&months=1`);
          if (!res.ok) return null;
          const stale = res.headers.get("x-sw-stale") === "1";
          const data = await res.json();
          const c = data.candles || [];
          const last = c[c.length - 1];
          if (!last || !last.close) return null;
          return { ticker: t, price: Number(last.close), live: !!data.live, stale };
        } catch {
          return null;
        }
      }));
      const map = {};
      let anyLive = false;
      let anyStale = false;
      results.filter(Boolean).forEach((r) => { map[r.ticker] = r.price; if (r.live) anyLive = true; if (r.stale) anyStale = true; });
      markPositions(map);
      setMarkLive(anyLive);
      setMarkStale(anyStale);
      setMarkStaleAt(anyStale ? Date.now() : null);
      if (Object.keys(map).length > 0) setLastMarked(new Date().toLocaleTimeString());
    } finally {
      setMarking(false);
    }
  };

  // 落地即盯市：进入 /paper 自动用最新价更新持仓，浮动盈亏即时真实化
  // 进入页面即盯市一次；refreshPrices 每渲染重建，入依赖会每次渲染重复 fetch——有意 mount-once。
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { refreshPrices(); }, []);

  // 观察列表实时/演示价（无 key 时演示兜底）
  const WL = ["SPY", "QQQ", "AAPL", "NVDA", "TSLA", "MSFT"];
  const loadWatchlist = async () => {
    try {
      const results = await Promise.all(WL.map(async (t) => {
        try {
          const res = await fetch(`/api/marketdata?symbol=${encodeURIComponent(t)}&interval=Daily&months=1`);
          if (!res.ok) return null;
          const stale = res.headers.get("x-sw-stale") === "1";
          const data = await res.json();
          const c = data.candles || [];
          const last = c[c.length - 1];
          if (!last || !last.close) return null;
          const first = c[0];
          const change = first && first.close ? ((last.close - first.close) / first.close) * 100 : null;
          return { ticker: t, price: Number(last.close), change, live: !!data.live, stale };
        } catch {
          return null;
        }
      }));
      const map = {};
      let anyLive = false;
      let anyStale = false;
      results.filter(Boolean).forEach((r) => { map[r.ticker] = r; if (r.live) anyLive = true; if (r.stale) anyStale = true; });
      setWlPrices(map);
      setWlLive(anyLive);
      setWlStale(anyStale);
      setWlStaleAt(anyStale ? Date.now() : null);
    } catch {
      /* 静默，网格保留占位 */
    }
  };

  useEffect(() => {
    if (tab === "watchlist" && Object.keys(wlPrices).length === 0) loadWatchlist();
    // 仅首次进 tab 且无价时拉；loadWatchlist 每渲染重建，入依赖会在加载完成前
    // 重复并发 fetch（空判断挡不住在途请求）——有意。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  // 交易绩效分析：从已平仓交易算胜率 / 利润因子 / 平均盈亏 / 期望值 / 最佳最差
  const analytics = useMemo(() => {
    const closed = trades;
    const n = closed.length;
    if (n === 0) return null;
    const wins = closed.filter((t) => t.win);
    const losses = closed.filter((t) => !t.win);
    const grossProfit = wins.reduce((s, t) => s + t.pnl, 0);
    const grossLoss = Math.abs(losses.reduce((s, t) => s + t.pnl, 0));
    const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : (grossProfit > 0 ? Infinity : 0);
    const best = closed.reduce((m, t) => (t.pnl > m.pnl ? t : m), closed[0]);
    const worst = closed.reduce((m, t) => (t.pnl < m.pnl ? t : m), closed[0]);
    return {
      n,
      winRate: (wins.length / n) * 100,
      profitFactor,
      avgWin: wins.length ? grossProfit / wins.length : 0,
      avgLoss: losses.length ? grossLoss / losses.length : 0,
      expectancy: (grossProfit - grossLoss) / n,
      best,
      worst,
      realized: grossProfit - grossLoss,
    };
  }, [trades]);

  // 累计已实现盈亏曲线（按平仓日排序）：用于绩效 tab 的 SVG 折线
  const pnlCurve = useMemo(() => {
    if (trades.length === 0) return [];
    const sorted = [...trades].sort((a, b) => (a.closeDate < b.closeDate ? -1 : a.closeDate > b.closeDate ? 1 : 0));
    let cum = 0;
    const pts = [{ i: 0, cum: 0 }];
    sorted.forEach((t, i) => { cum += t.pnl || 0; pts.push({ i: i + 1, cum }); });
    return pts;
  }, [trades]);

  // 盈亏曲线 SVG 几何（基于 pnlCurve，含 0 基准线）
  const curveGeom = (() => {
    if (pnlCurve.length < 2) return null;
    const cums = pnlCurve.map((p) => p.cum);
    const minC = Math.min(0, ...cums);
    const maxC = Math.max(0, ...cums);
    const range = maxC - minC || 1;
    const W = 600, H = 120, pad = 10;
    const toXY = (p) => {
      const x = (p.i / (pnlCurve.length - 1)) * W;
      const y = pad + (H - 2 * pad) * (1 - (p.cum - minC) / range);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    };
    const zeroY = pad + (H - 2 * pad) * (1 - (0 - minC) / range);
    return { W, H, path: pnlCurve.map(toXY).join(" "), zeroY };
  })();

  // 从信号/收藏页跳转：?symbol=NVDA 预填开仓表单的标的
  useEffect(() => {
    if (router.isReady && router.query.symbol) {
      setForm((f) => ({ ...f, ticker: String(router.query.symbol).toUpperCase() }));
      setTab("positions");
    }
  }, [router.isReady, router.query.symbol]);

  const submitOrder = (e) => {
    e.preventDefault();
    openPosition({ ticker: form.ticker, name: form.name, qty: Number(form.qty), entry: Number(form.entry) });
    setForm({ ticker: "", name: "", qty: "1", entry: "" });
    setTab("positions");
  };

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <Head><title>{L.title}</title>
        <meta name="description" content={L.subtitle} />
        <meta name="robots" content="noindex, nofollow" />
        <SeoHead title={L.title} description={L.subtitle} path="/paper" />
</Head>
      <Navbar />
      <section className="pt-24 pb-16 px-4">
        <div className="max-w-5xl mx-auto">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h1 className="text-3xl font-bold">{L.title}</h1>
              <p className="text-slate-500">{L.subtitle}</p>
            </div>
            <div className="text-right">
              <div className="text-sm text-slate-400">{L.balance}</div>
              {/* 动态余额 = 起始现金 + 已实现盈亏（平仓即变）；此前为静态 $105,870，与盈亏行对不上账 */}
              <div className={`text-2xl font-bold ${START_CASH + realizedPnl >= START_CASH ? "text-green-600" : "text-red-500"}`}>
                ${(START_CASH + realizedPnl).toLocaleString("en-US", { maximumFractionDigits: 0 })}
              </div>
              <div className={`text-xs mt-1 ${totalPnl >= 0 ? "text-green-600" : "text-red-500"}`}>{L.floatPnl} {totalPnl >= 0 ? "+" : ""}${totalPnl.toFixed(0)}</div>
              <div className={`text-xs ${realizedPnl >= 0 ? "text-green-600" : "text-red-500"}`}>{L.realizedPnl} {realizedPnl >= 0 ? "+" : ""}${realizedPnl.toFixed(0)}</div>
            </div>
          </div>
          <div className="flex gap-4 mb-6 border-b">
            {[["positions", L.positions], ["history", L.history], ["performance", L.performance], ["watchlist", L.watchlist]].map(([key, label]) => (
              <button key={key} onClick={() => setTab(key)}
                className={`pb-2 px-2 text-sm font-medium ${tab === key ? "text-indigo-600 border-b-2 border-indigo-600" : "text-slate-400 hover:text-slate-600"}`}>
                {label}
              </button>
            ))}
          </div>
          {tab === "positions" && (
            <div className="space-y-6">
              <form onSubmit={submitOrder} className="bg-white rounded-xl p-4 shadow-sm border border-slate-100 grid grid-cols-2 md:grid-cols-4 gap-3 items-end">
                <div>
                  <label htmlFor="paper-ticker" className="block text-xs text-slate-400 mb-1">{L.ticker}</label>
                  <input id="paper-ticker" value={form.ticker} onChange={(e) => setForm({ ...form, ticker: e.target.value })}
                    placeholder="TSLA" required
                    className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm uppercase focus:outline-none focus:ring-2 focus:ring-indigo-500" />
                </div>
                <div>
                  <label htmlFor="paper-qty" className="block text-xs text-slate-400 mb-1">{L.qty}</label>
                  <input id="paper-qty" value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })}
                    type="number" min="1" required
                    className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
                </div>
                <div>
                  <label htmlFor="paper-entry" className="block text-xs text-slate-400 mb-1">{L.entry}</label>
                  <input id="paper-entry" value={form.entry} onChange={(e) => setForm({ ...form, entry: e.target.value })}
                    type="number" step="0.01" min="0.01" placeholder="0.00" required
                    className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
                </div>
                <button type="submit"
                  className="bg-indigo-600 text-white text-sm font-medium rounded-lg py-2 px-4 hover:bg-indigo-700 transition-colors">
                  {L.openPosition}
                </button>
              </form>
              <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-semibold">{L.currentPositions}</h3>
                  <div className="flex items-center gap-3">
                    {lastMarked && <span className="text-xs text-slate-400">{L.lastUpdated} {lastMarked}</span>}
                    <StaleBadge stale={markStale} at={markStaleAt} lang={lang} />
                    <button type="button" onClick={refreshPrices} disabled={marking}
                      className="text-xs bg-slate-100 text-slate-700 px-3 py-1 rounded-full hover:bg-slate-200 disabled:opacity-50 transition-colors">
                      {marking ? L.marking : L.refreshPrice}
                    </button>
                  </div>
                </div>
                {markLive !== null && positions.length > 0 && (
                  <p className={`text-xs mb-3 ${markLive ? "text-green-600" : "text-amber-600"}`}>
                    {markLive ? L.markLiveNote : L.markDemoNote}
                  </p>
                )}
                {positions.length === 0 ? (
                  <EmptyState kind="positions" lang={lang} cta={false} />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead><tr className="text-left border-b">
                        <th className="pb-2 pr-4 text-slate-400">{L.ticker}</th>
                        <th className="pb-2 pr-4 text-slate-400">{L.name}</th>
                        <th className="pb-2 pr-4 text-slate-400">{L.qty}</th>
                        <th className="pb-2 pr-4 text-slate-400">{L.entry}</th>
                        <th className="pb-2 pr-4 text-slate-400">{L.current}</th>
                        <th className="pb-2 pr-4 text-slate-400">{L.pnl}</th>
                        <th className="pb-2 pr-4 text-slate-400">{L.action}</th>
                      </tr></thead>
                      <tbody>
                        {positions.map((h) => {
                          const pnl = (h.current - h.entry) * h.qty;
                          const pnlPct = ((h.current - h.entry) / h.entry * 100).toFixed(2);
                          return (
                            <tr key={h.id} className="border-b border-slate-50">
                              <td className="py-2 pr-4 font-bold">{h.ticker}</td>
                              <td className="py-2 pr-4 text-slate-500">{h.name}</td>
                              <td className="py-2 pr-4">{h.qty}</td>
                              <td className="py-2 pr-4 font-mono">${h.entry}</td>
                              <td className="py-2 pr-4 font-mono">${h.current}</td>
                              <td className={`py-2 pr-4 font-mono font-semibold ${pnl > 0 ? "text-green-600" : "text-red-500"}`}>
                                {pnl > 0 ? "+" : ""}${pnl.toFixed(0)} ({pnlPct}%)
                              </td>
                              <td className="py-2 pr-4">
                                <button onClick={() => closePosition(h.id)}
                                  className="text-xs text-red-500 hover:text-red-700 font-medium hover:underline">{L.sell}</button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
          {tab === "history" && (
            <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100">
              <h3 className="font-semibold mb-4">{L.closedTrades}</h3>
              {trades.length === 0 ? (
                <EmptyState kind="history" lang={lang} cta={false} />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead><tr className="text-left border-b">
                      <th className="pb-2 pr-4 text-slate-400">{L.ticker}</th>
                      <th className="pb-2 pr-4 text-slate-400">{L.entry}</th>
                      <th className="pb-2 pr-4 text-slate-400">{L.exit}</th>
                      <th className="pb-2 pr-4 text-slate-400">{L.qty}</th>
                      <th className="pb-2 pr-4 text-slate-400">{L.pnl}</th>
                      <th className="pb-2 pr-4 text-slate-400">{L.closeDate}</th>
                    </tr></thead>
                    <tbody>
                      {trades.map((t) => (
                        <tr key={t.id} className="border-b border-slate-50">
                          <td className="py-2 pr-4 font-bold">{t.ticker}</td>
                          <td className="py-2 pr-4 font-mono">${t.entry}</td>
                          <td className="py-2 pr-4 font-mono">${t.exit}</td>
                          <td className="py-2 pr-4">{t.qty}</td>
                          <td className={`py-2 pr-4 font-mono font-semibold ${t.pnl > 0 ? "text-green-600" : "text-red-500"}`}>
                            {t.pnl > 0 ? "+" : ""}${t.pnl.toFixed(0)} ({t.pnlPct.toFixed(2)}%)
                          </td>
                          <td className="py-2 pr-4 text-slate-400">{t.closeDate}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
          {tab === "watchlist" && (
            <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-semibold">{L.watchlist}</h3>
                <button type="button" onClick={loadWatchlist}
                  className="text-xs bg-slate-100 text-slate-700 px-3 py-1 rounded-full hover:bg-slate-200 transition-colors">{L.refreshPrice}</button>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {WL.map((t) => {
                  const p = wlPrices[t];
                  return (
                    <div key={t} className="p-3 bg-slate-50 rounded-lg text-center">
                      <div className="font-bold">{t}</div>
                      {p ? (
                        <>
                          <div className="font-mono text-sm my-1">${Number(p.price).toFixed(2)}</div>
                          {p.change != null ? (
                            <div className={`text-xs ${p.change >= 0 ? "text-green-600" : "text-red-500"}`}>{p.change >= 0 ? "+" : ""}{Number(p.change).toFixed(2)}%</div>
                          ) : <div className="text-xs text-slate-400 mt-1">—</div>}
                        </>
                      ) : (
                        <div className="text-xs text-slate-400 mt-1">{L.simulated}</div>
                      )}
                    </div>
                  );
                })}
              </div>
              {wlLive !== null && (
                <div className="flex items-center gap-2 mt-3">
                  <p className={`text-xs ${wlLive ? "text-green-600" : "text-amber-600"}`}>
                    {wlLive ? L.markLiveNote : L.markDemoNote}
                  </p>
                  <StaleBadge stale={wlStale} at={wlStaleAt} lang={lang} />
                </div>
              )}
            </div>
          )}
          {tab === "performance" && (
            <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100">
              <h3 className="font-semibold mb-4">{L.performance}</h3>
              {analytics ? (
                <>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    <div className="p-3 bg-slate-50 rounded-lg text-center">
                      <div className="text-xs text-slate-400">{L.winRate}</div>
                      <div className="text-2xl font-bold">{analytics.winRate.toFixed(1)}%</div>
                    </div>
                    <div className="p-3 bg-slate-50 rounded-lg text-center">
                      <div className="text-xs text-slate-400">{L.profitFactor}</div>
                      <div className="text-2xl font-bold">{analytics.profitFactor === Infinity ? "∞" : analytics.profitFactor.toFixed(2)}</div>
                    </div>
                    <div className="p-3 bg-slate-50 rounded-lg text-center">
                      <div className="text-xs text-slate-400">{L.avgWin}</div>
                      <div className="text-2xl font-bold text-green-600">+${analytics.avgWin.toFixed(0)}</div>
                    </div>
                    <div className="p-3 bg-slate-50 rounded-lg text-center">
                      <div className="text-xs text-slate-400">{L.avgLoss}</div>
                      <div className="text-2xl font-bold text-red-500">-${analytics.avgLoss.toFixed(0)}</div>
                    </div>
                    <div className="p-3 bg-slate-50 rounded-lg text-center">
                      <div className="text-xs text-slate-400">{L.expectancy}</div>
                      <div className={`text-2xl font-bold ${analytics.expectancy >= 0 ? "text-green-600" : "text-red-500"}`}>
                        {analytics.expectancy >= 0 ? "+" : ""}${analytics.expectancy.toFixed(0)}
                      </div>
                    </div>
                    <div className="p-3 bg-slate-50 rounded-lg text-center">
                      <div className="text-xs text-slate-400">{L.realized}</div>
                      <div className={`text-2xl font-bold ${analytics.realized >= 0 ? "text-green-600" : "text-red-500"}`}>
                        {analytics.realized >= 0 ? "+" : ""}${analytics.realized.toFixed(0)}
                      </div>
                    </div>
                    <div className="p-3 bg-slate-50 rounded-lg text-center">
                      <div className="text-xs text-slate-400">{L.bestTrade}</div>
                      <div className="text-lg font-bold text-green-600">+${analytics.best.pnl.toFixed(0)}</div>
                      <div className="text-xs text-slate-400">{analytics.best.ticker}</div>
                    </div>
                    <div className="p-3 bg-slate-50 rounded-lg text-center">
                      <div className="text-xs text-slate-400">{L.worstTrade}</div>
                      <div className="text-lg font-bold text-red-500">${analytics.worst.pnl.toFixed(0)}</div>
                      <div className="text-xs text-slate-400">{analytics.worst.ticker}</div>
                    </div>
                  </div>
                  {curveGeom && (
                    <div className="mt-6">
                      <div className="text-xs text-slate-400 mb-2">{L.pnlCurveTitle}</div>
                      <svg viewBox={`0 0 ${curveGeom.W} ${curveGeom.H}`} className="w-full h-32" preserveAspectRatio="none">
                        <line x1="0" y1={curveGeom.zeroY} x2={curveGeom.W} y2={curveGeom.zeroY} stroke="#e2e8f0" strokeDasharray="4 4" />
                        <polyline points={curveGeom.path} fill="none" stroke={analytics.realized >= 0 ? "#16a34a" : "#dc2626"} strokeWidth="2" strokeLinejoin="round" />
                      </svg>
                      <div className="flex justify-between text-xs text-slate-400 mt-1">
                        <span className={analytics.realized >= 0 ? "text-green-600" : "text-red-500"}>{analytics.realized >= 0 ? "+" : ""}${analytics.realized.toFixed(0)}</span>
                        <span>{L.tradesCount}{analytics.n}</span>
                      </div>
                    </div>
                  )}
                  <p className="text-xs text-slate-400 mt-4">{L.tradesCount} {analytics.n}</p>
                </>
              ) : (
                <EmptyState kind="performance" lang={lang} />
              )}
            </div>
          )}
          <p className="mt-6 text-center text-xs text-slate-400">{L.disclaimer}</p>
        </div>
      </section>
      <Footer />
    </div>
  );
}

const zh = {
  title: "模拟交易", subtitle: "虚拟资金练习，验证策略前先在模拟盘验证",
  balance: "账户余额", floatPnl: "浮动盈亏", realizedPnl: "已实现盈亏",
  positions: "持仓", history: "历史", watchlist: "观察列表",
  currentPositions: "当前持仓", ticker: "代码", name: "名称", qty: "数量",
  refreshPrice: "刷新现价", marking: "盯市中...", markLiveNote: "现价已用实时行情（Alpha Vantage）更新", markDemoNote: "现价为演示数据（未配置 API key）", lastUpdated: "更新于 ",
  entry: "成本价", current: "现价", exit: "卖出价", pnl: "盈亏", action: "操作",
  openPosition: "开仓", sell: "平仓",
  closedTrades: "已平仓交易", closeDate: "平仓日",
  performance: "绩效", winRate: "胜率", profitFactor: "利润因子", avgWin: "平均盈利", avgLoss: "平均亏损",
  expectancy: "期望值", realized: "已实现", bestTrade: "最佳交易", worstTrade: "最差交易",
  tradesCount: "共 ", pnlCurveTitle: "累计已实现盈亏",
  simulated: "模拟价格",
  disclaimer: "模拟交易不构成投资建议。实际交易结果可能与模拟不同。",
};
const en = {
  title: "Paper Trading", subtitle: "Practice with virtual funds. Validate strategies before going live.",
  balance: "Account Balance", floatPnl: "Unrealized P&L", realizedPnl: "Realized P&L",
  positions: "Positions", history: "History", watchlist: "Watchlist",
  currentPositions: "Current Positions", ticker: "Ticker", name: "Name", qty: "Qty",
  refreshPrice: "Refresh prices", marking: "Marking...", markLiveNote: "Prices updated from live data (Alpha Vantage)", markDemoNote: "Prices are demo data (no API key configured)", lastUpdated: "Updated ",
  entry: "Entry", current: "Current", exit: "Exit", pnl: "P&L", action: "Action",
  openPosition: "Open", sell: "Close",
  closedTrades: "Closed Trades", closeDate: "Closed",
  performance: "Performance", winRate: "Win Rate", profitFactor: "Profit Factor", avgWin: "Avg Win", avgLoss: "Avg Loss",
  expectancy: "Expectancy", realized: "Realized", bestTrade: "Best Trade", worstTrade: "Worst Trade",
  tradesCount: "Trades: ", pnlCurveTitle: "Cumulative Realized P&L",
  simulated: "Simulated",
  disclaimer: "Paper trading does not constitute investment advice. Actual results may differ.",
};

