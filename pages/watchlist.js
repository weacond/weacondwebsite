"use client";

// pages/watchlist.js — 收藏标的页
// 用 localStorage（lib/watchlist.js）持久化，响应式渲染；每个标的可一键跳转回测 / AI。

import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import WatchlistButton from "../components/WatchlistButton";
import { useWatchlist } from "../lib/watchlist";
import { useAlerts } from "../lib/alerts";
import {
  isPushSupported,
  subscribeToPush,
  unsubscribePush,
  getCurrentSubscription,
} from "../lib/push";
import { useLanguage } from "../contexts/LanguageContext";
import { useState, useEffect } from "react";
import Head from "next/head";
import Link from "next/link";

export default function WatchlistPage() {
  const { lang } = useLanguage();
  const L = lang === "en" ? en : zh;
  const { list, count, toggle } = useWatchlist();
  const { list: alertList, add: addAlert, remove: removeAlert } = useAlerts(); // 价格告警（本地持久化 + best-effort 落库）
  // 推送通知状态：checking|unsupported|off|on|busy
  const [pushState, setPushState] = useState("checking");
  const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "";
  useEffect(() => {
    let alive = true;
    (async () => {
      if (!isPushSupported()) {
        if (alive) setPushState("unsupported");
        return;
      }
      try {
        const sub = await getCurrentSubscription();
        if (alive) setPushState(sub ? "on" : "off");
      } catch {
        if (alive) setPushState("off");
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const enablePush = async () => {
    setPushState("busy");
    try {
      await subscribeToPush(vapidKey);
      setPushState("on");
    } catch {
      setPushState("off");
    }
  };
  const disablePush = async () => {
    setPushState("busy");
    try {
      await unsubscribePush();
      setPushState("off");
    } catch {
      setPushState("on");
    }
  };
  const sorted = [...list].sort();
  const [prices, setPrices] = useState({});
  const [loadingPrices, setLoadingPrices] = useState(false);
  const [pricesLive, setPricesLive] = useState(null);
  const [loadError, setLoadError] = useState(false);

  // 价格告警表单 state（标的来自收藏列表；突破/跌破 + 触发价）
  const [alertTicker, setAlertTicker] = useState("");
  const [alertDir, setAlertDir] = useState("above");
  const [alertPrice, setAlertPrice] = useState("");
  const [alertMsg, setAlertMsg] = useState("");
  const setAlert = () => {
    const p = Number(alertPrice);
    const t = (alertTicker || (sorted[0] || "")).toUpperCase();
    if (!t || !Number.isFinite(p) || p <= 0) {
      setAlertMsg(lang === "en" ? "Pick a symbol and a positive price." : "请选择标的并输入正价格。");
      return;
    }
    addAlert({ ticker: t, direction: alertDir, price: p }); // 本地 + best-effort 落库
    setAlertMsg("");
    setAlertPrice("");
  };

  // 为每个收藏标的拉最新行情（/api/marketdata）；无 key 时接口返回演示数据并标 live:false
  const loadPrices = async () => {
    if (!sorted.length) return;
    setLoadingPrices(true);
    setLoadError(false);
    try {
      const results = await Promise.all(sorted.map(async (sym) => {
        try {
          const res = await fetch(`/api/marketdata?symbol=${encodeURIComponent(sym)}&interval=Daily&months=1`);
          if (!res.ok) return null;
          const data = await res.json();
          const c = data.candles || [];
          const last = c[c.length - 1];
          const prev = c[c.length - 2];
          if (!last || !last.close) return null;
          const price = Number(last.close);
          const change = prev ? ((price - Number(prev.close)) / Number(prev.close)) * 100 : 0;
          return { symbol: sym, price, change, live: !!data.live };
        } catch {
          return null;
        }
      }));
      const map = {};
      let anyLive = false;
      results.filter(Boolean).forEach((r) => { map[r.symbol] = r; if (r.live) anyLive = true; });
      setPrices(map);
      setPricesLive(anyLive);
      if (results.every((r) => r === null)) setLoadError(true); // 全部失败 → 触发重试提示
    } catch {
      setLoadError(true);
    } finally {
      setLoadingPrices(false);
    }
  };

  useEffect(() => {
    loadPrices();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.join(",")]);

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <Head>
        <title>{L.title}</title>
        {/* 个人化收藏页（localStorage），不应被搜索引擎收录 */}
        <meta name="robots" content="noindex, nofollow" />
      </Head>
      <Navbar />
      <section className="pt-24 pb-16 px-4">
        <div className="max-w-4xl mx-auto">
          <div className="flex items-center justify-between mb-8">
            <div>
              <h1 className="text-3xl font-bold">{L.title}</h1>
              <p className="text-slate-500 text-sm mt-1">{L.subtitle}</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={loadPrices}
                disabled={loadingPrices}
                className="text-xs bg-indigo-600 text-white px-3 py-1 rounded-full hover:bg-indigo-700 disabled:opacity-50 transition-colors"
              >
                {loadingPrices ? "…" : L.refresh}
              </button>
              <span className="text-xs bg-slate-200 text-slate-700 px-3 py-1 rounded-full">
                {count} {lang === "en" ? "watched" : "个标的"}
              </span>
            </div>
          </div>

          {count === 0 ? (
            <div className="bg-white rounded-xl p-10 text-center border border-slate-100">
              <p className="text-slate-500 mb-4">{L.empty}</p>
              <Link
                href="/signals"
                className="inline-block bg-indigo-600 text-white font-semibold py-2 px-6 rounded-lg hover:bg-indigo-500 transition-colors"
              >
                {L.goSignals}
              </Link>
            </div>
          ) : (
            <>
              {loadError && (
                <div className="flex items-center justify-between bg-amber-50 border border-amber-200 rounded-xl p-4 mb-3">
                  <span className="text-sm text-amber-700">{L.loadError}</span>
                  <button type="button" onClick={loadPrices}
                    className="text-xs bg-amber-600 text-white px-3 py-1 rounded-full hover:bg-amber-700 transition-colors">{L.retry}</button>
                </div>
              )}
              {loadingPrices && Object.keys(prices).length === 0 ? (
                <div className="space-y-3">
                  {Array.from({ length: sorted.length }).map((_, i) => (
                    <div key={i} className="flex items-center justify-between bg-white rounded-xl p-4 border border-slate-100 shadow-sm">
                      <div className="flex items-center gap-3">
                        <div className="w-12 h-5 bg-slate-200 rounded animate-pulse" />
                        <div className="w-20 h-4 bg-slate-100 rounded animate-pulse" />
                      </div>
                      <div className="flex gap-2">
                        <div className="w-12 h-6 bg-slate-100 rounded animate-pulse" />
                        <div className="w-12 h-6 bg-slate-100 rounded animate-pulse" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-3">
                  {sorted.map((t) => (
                <div
                  key={t}
                  className="flex items-center justify-between bg-white rounded-xl p-4 border border-slate-100 shadow-sm"
                >
                  <div className="flex items-center gap-3">
                    <span className="text-lg font-bold">{t}</span>
                    {prices[t] && (
                      <span className="text-sm font-mono text-slate-500">
                        ${prices[t].price.toFixed(2)}
                        <span className={`ml-1 ${prices[t].change >= 0 ? "text-green-600" : "text-red-500"}`}>
                          {prices[t].change >= 0 ? "+" : ""}{prices[t].change.toFixed(2)}%
                        </span>
                      </span>
                    )}
                    <WatchlistButton ticker={t} compact />
                  </div>
                  <div className="flex gap-2 text-xs">
                    <Link
                      href={`/backtest?symbol=${encodeURIComponent(t)}`}
                      className="px-3 py-1.5 bg-slate-100 text-slate-700 rounded-lg hover:bg-slate-200 transition-colors"
                    >
                      {L.backtest}
                    </Link>
                    <Link
                      href="/ai"
                      className="px-3 py-1.5 bg-indigo-600 text-white rounded-lg hover:bg-indigo-500 transition-colors"
                    >
                      {L.ai}
                    </Link>
                    <button
                      type="button"
                      onClick={() => toggle(t)}
                      className="px-3 py-1.5 text-slate-400 hover:text-red-500 transition-colors"
                      title={L.remove}
                    >
                      ✕
                    </button>
                  </div>
                </div>
                  ))}
                </div>
              )}
            </>
          )}

          {count > 0 && pricesLive !== null && (
            <p className={`text-xs mt-4 text-center ${pricesLive ? "text-green-600" : "text-amber-600"}`}>
              {pricesLive ? L.liveNote : L.demoNote}
            </p>
          )}
          <p className="text-xs text-slate-400 mt-6 text-center">{L.note}</p>

          {/* 推送通知卡 */}
          <div className="mt-8 border-t border-slate-100 pt-6">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold">{L.pushTitle}</h2>
                <p className="text-xs text-slate-500 mt-1">{L.pushDesc}</p>
              </div>
              {pushState === "unsupported" ? (
                <span className="text-xs text-slate-400 whitespace-nowrap">{L.pushUnsupported}</span>
              ) : pushState === "on" ? (
                <button
                  type="button"
                  onClick={disablePush}
                  className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 transition-colors whitespace-nowrap"
                >
                  {L.pushDisable}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={enablePush}
                  disabled={pushState === "busy" || pushState === "checking"}
                  className="text-xs px-3 py-1.5 rounded-lg bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  {pushState === "busy" ? "…" : L.pushEnable}
                </button>
              )}
            </div>
            {pushState === "on" && <p className="text-xs text-green-600 mt-3">✓ {L.pushOn}</p>}
          </div>

          {/* 价格告警卡：为收藏标的设突破/跌破价；触发时推送（本地 + best-effort 落库） */}
          {count > 0 && (
            <div className="mt-8 border-t border-slate-100 pt-6">
              <div className="flex items-center justify-between gap-4 mb-3">
                <div>
                  <h2 className="text-lg font-semibold">{L.alertTitle}</h2>
                  <p className="text-xs text-slate-500 mt-1">{L.alertDesc}</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={alertTicker}
                  onChange={(e) => setAlertTicker(e.target.value)}
                  className="text-xs border border-slate-200 rounded-lg px-2 py-1.5 bg-white"
                >
                  <option value="">{L.alertSymbol}</option>
                  {sorted.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => setAlertDir("above")}
                    className={`text-xs px-3 py-1.5 rounded-lg transition-colors ${alertDir === "above" ? "bg-red-600 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}
                  >
                    {L.alertAbove}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAlertDir("below")}
                    className={`text-xs px-3 py-1.5 rounded-lg transition-colors ${alertDir === "below" ? "bg-green-600 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}
                  >
                    {L.alertBelow}
                  </button>
                </div>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  value={alertPrice}
                  onChange={(e) => setAlertPrice(e.target.value)}
                  placeholder={L.alertPrice}
                  className="text-xs border border-slate-200 rounded-lg px-2 py-1.5 w-28"
                />
                <button
                  type="button"
                  onClick={setAlert}
                  className="text-xs px-3 py-1.5 rounded-lg bg-indigo-600 text-white hover:bg-indigo-500 transition-colors whitespace-nowrap"
                >
                  {L.alertSet}
                </button>
              </div>
              {alertMsg && <p className="text-xs text-amber-600 mt-2">{alertMsg}</p>}
              <p className={`text-xs mt-2 ${pushState === "on" ? "text-green-600" : "text-amber-600"}`}>
                {pushState === "on" ? L.alertLive : L.alertOffline}
              </p>
              {alertList.length > 0 ? (
                <ul className="mt-3 space-y-2">
                  {alertList.map((a) => (
                    <li key={a.id} className="flex items-center justify-between bg-slate-50 rounded-lg px-3 py-2">
                      <span className="text-xs text-slate-700">
                        <span className="font-semibold">{a.ticker}</span>{" "}
                        {a.direction === "above" ? L.alertAbove : L.alertBelow} ${Number(a.price).toFixed(2)}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeAlert(a.id)}
                        className="text-xs text-slate-400 hover:text-red-500 transition-colors"
                        title={L.remove}
                      >
                        ✕
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-400 mt-3">{L.alertNone}</p>
              )}
            </div>
          )}
        </div>
      </section>
      <Footer />
    </div>
  );
}

const zh = {
  title: "我的收藏",
  subtitle: "你标记的标的 · 本地存储 · 一键回测 / AI 解读",
  empty: "还没有收藏。去信号页点 ☆ 添加感兴趣的标的。",
  goSignals: "去信号页",
  backtest: "回测",
  ai: "AI 解读",
  remove: "移除",
  refresh: "刷新行情",
  liveNote: "现价为实时行情（Alpha Vantage）",
  demoNote: "现价为演示数据（未配置 API key）",
  loadError: "行情加载失败，请重试",
  retry: "重试",
  note: "收藏保存在你的浏览器本地，不会上传服务器。",
  pushTitle: "推送通知",
  pushDesc: "开启后，你关注的标的突破/跌破设定价时，浏览器会提醒你。",
  pushEnable: "开启推送",
  pushDisable: "关闭推送",
  pushOn: "推送已开启",
  pushUnsupported: "当前浏览器不支持推送通知",
  alertTitle: "价格告警",
  alertDesc: "为收藏标的设突破/跌破价，触发时推送提醒你。",
  alertSymbol: "选择标的",
  alertAbove: "突破",
  alertBelow: "跌破",
  alertPrice: "触发价",
  alertSet: "设价",
  alertLive: "已开启推送，触发时会提醒你",
  alertOffline: "开启推送后，触发时才能收到提醒",
  alertNone: "暂无告警，设一个突破/跌破价吧",
};
const en = {
  title: "My Watchlist",
  subtitle: "Your starred symbols · stored locally · one-click backtest / AI",
  empty: "Nothing saved yet. Go to Signals and tap ☆ to add symbols.",
  goSignals: "Go to Signals",
  backtest: "Backtest",
  ai: "AI",
  remove: "Remove",
  refresh: "Refresh",
  liveNote: "Prices are live (Alpha Vantage)",
  demoNote: "Prices are demo data (no API key configured)",
  loadError: "Failed to load prices, please retry",
  retry: "Retry",
  note: "Your watchlist is stored locally in your browser and never uploaded.",
  pushTitle: "Push notifications",
  pushDesc: "When a symbol you track crosses a set price, your browser will notify you.",
  pushEnable: "Enable push",
  pushDisable: "Disable push",
  pushOn: "Push notifications are on",
  pushUnsupported: "Your browser doesn't support push",
  alertTitle: "Price alerts",
  alertDesc: "Set a break-up / break-down price for a symbol; we'll push you when it's hit.",
  alertSymbol: "Symbol",
  alertAbove: "Above",
  alertBelow: "Below",
  alertPrice: "Price",
  alertSet: "Set",
  alertLive: "Push is on — you'll be notified when it triggers",
  alertOffline: "Enable push to be notified when it triggers",
  alertNone: "No alerts yet — set a break-up / break-down price",
};
