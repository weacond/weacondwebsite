"use client";

// pages/watchlist.js — 收藏标的页
// 用 localStorage（lib/watchlist.js）持久化，响应式渲染；每个标的可一键跳转回测 / AI。

import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import WatchlistButton from "../components/WatchlistButton";
import { useWatchlist } from "../lib/watchlist";
import { useAlerts } from "../lib/alerts";
import { useNewsAlerts } from "../lib/useNewsAlerts";
import { fetchNewsHeadlines } from "../lib/newsFeedClient";
import { selectFiredNewsAlerts } from "../lib/newsAlerts";
import {
  isPushSupported,
  subscribeToPush,
  unsubscribePush,
  getCurrentSubscription,
  describePushError,
} from "../lib/push";
import { useLanguage } from "../contexts/LanguageContext";
import { useState, useEffect } from "react";
import Head from "next/head";
import SeoHead from "../components/SeoHead.js";
import Link from "next/link";

// 相对时间（人因：相对时间比绝对时间戳更易扫读）；按 lang 选 locale，Intl 不可用回退本地化时间串。
// 仅客户端有真实数据时调用（newsFeed.headlines 在 SSR 为空）。
function relTime(ts, lang) {
  const t = Number(ts);
  if (!Number.isFinite(t) || t <= 0) return "";
  try {
    const rtf = new Intl.RelativeTimeFormat(lang === "en" ? "en" : "zh", { numeric: "auto" });
    const min = Math.round((Date.now() - t) / 60000);
    if (Math.abs(min) < 60) return rtf.format(-min, "minute");
    if (Math.abs(min) < 1440) return rtf.format(-Math.round(min / 60), "hour");
    return rtf.format(-Math.round(min / 1440), "day");
  } catch {
    return new Date(t).toLocaleString();
  }
}

export default function WatchlistPage() {
  const { lang } = useLanguage();
  const L = lang === "en" ? en : zh;
  const { list, count, toggle } = useWatchlist();
  const { list: alertList, add: addAlert, remove: removeAlert } = useAlerts(); // 价格告警（本地持久化 + best-effort 落库）
  const { list: newsAlertList, add: addNewsAlert, remove: removeNewsAlert } = useNewsAlerts(); // 突发新闻告警（本地持久化 + best-effort 落库；服务端 cron 触发推送）
  // 推送通知状态：checking|unsupported|off|on|busy
  const [pushState, setPushState] = useState("checking");
  // 诚实 UX：订阅失败不再静默回落 off（旧版用户点「开启」毫无反馈），显示原因文案。
  const [pushError, setPushError] = useState("");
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
    setPushError("");
    try {
      await subscribeToPush(vapidKey);
      setPushState("on");
    } catch (e) {
      setPushState("off");
      setPushError(describePushError(e, lang));
    }
  };
  const disablePush = async () => {
    setPushState("busy");
    setPushError("");
    try {
      await unsubscribePush();
      setPushState("off");
    } catch (e) {
      setPushState("on");
      setPushError(describePushError(e, lang));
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
      setAlertMsg(L.alertMsgBad);
      return;
    }
    addAlert({ ticker: t, direction: alertDir, price: p }); // 本地 + best-effort 落库
    setAlertMsg("");
    setAlertPrice("");
  };

  // 突发新闻告警表单 state（标的可选；关键词可多个，空格 / 逗号分隔）；与价格告警共用一张卡，由 alertMode 切换
  const [alertMode, setAlertMode] = useState("price"); // "price" | "news"
  const [newsTicker, setNewsTicker] = useState("");
  const [newsKeywords, setNewsKeywords] = useState("");
  const [newsMsg, setNewsMsg] = useState("");
  const setNewsAlert = () => {
    const t = (newsTicker || "").toUpperCase();
    const kws = (newsKeywords || "").split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
    if (!t && kws.length === 0) {
      setNewsMsg(L.newsMsgBad);
      return;
    }
    addNewsAlert({ ticker: t || undefined, keywords: kws }); // 本地 + best-effort 落库
    setNewsMsg("");
    setNewsKeywords("");
  };

  // 突发新闻流：拉近期标题（GET /api/news-headlines）；命中本用户新闻告警的高亮；best-effort（失败回退缓存/空）
  const [newsFeed, setNewsFeed] = useState({ headlines: [], live: false, errors: 0, timespan: "1h" });
  const [newsFeedLoading, setNewsFeedLoading] = useState(false);
  const loadNewsFeed = async () => {
    setNewsFeedLoading(true);
    const out = await fetchNewsHeadlines({ timespan: "1h", limit: 15 });
    setNewsFeed(out);
    setNewsFeedLoading(false);
  };
  useEffect(() => {
    loadNewsFeed();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // 命中本用户新闻告警的标题 id 集合（纯函数；空 = 无命中）。headline id 取 id/url/title 兜底。
  const firedHeadlineIds = new Set(
    selectFiredNewsAlerts(newsAlertList, newsFeed.headlines).map(
      (f) => f.headline && (f.headline.id || f.headline.url || f.headline.title),
    ),
  );
  const headId = (h) => h.id || h.url || h.title;
  // 人因：命中优先置顶 + 可"仅看命中"过滤（降低认知负荷；默认全列）
  const [newsMatchOnly, setNewsMatchOnly] = useState(false);
  const orderedHeadlines = [...newsFeed.headlines].sort((a, b) => {
    const am = firedHeadlineIds.has(headId(a)) ? 0 : 1;
    const bm = firedHeadlineIds.has(headId(b)) ? 0 : 1;
    return am - bm;
  });
  const visibleHeadlines = newsMatchOnly
    ? orderedHeadlines.filter((h) => firedHeadlineIds.has(headId(h)))
    : orderedHeadlines;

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
        <meta name="description" content={L.subtitle} />
        <meta name="robots" content="noindex, nofollow" />
        <SeoHead title={L.title} description={L.subtitle} path="/watchlist" />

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
                {count} {L.watchedSuffix}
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
            {/* 订阅失败诚实披露（describePushError 映射原因；无失败不渲染） */}
            {pushError && <p data-testid="push-error" className="text-xs text-amber-600 mt-3">⚠ {pushError}</p>}
          </div>

          {/* 告警卡：价格告警 / 突发新闻 切换（本地 + best-effort 落库；触发时推送） */}
          {count > 0 && (
            <div className="mt-8 border-t border-slate-100 pt-6">
              <div className="flex items-center justify-between gap-4 mb-3">
                <div>
                  <h2 className="text-lg font-semibold">
                    {alertMode === "news" ? L.newsAlertTitle : L.alertTitle}
                  </h2>
                  <p className="text-xs text-slate-500 mt-1">
                    {alertMode === "news" ? L.newsAlertDesc : L.alertDesc}
                  </p>
                </div>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => setAlertMode("price")}
                    className={`text-xs px-3 py-1.5 rounded-lg transition-colors ${alertMode === "price" ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}
                  >
                    {L.alertModePrice}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAlertMode("news")}
                    className={`text-xs px-3 py-1.5 rounded-lg transition-colors ${alertMode === "news" ? "bg-rose-600 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}
                  >
                    {L.alertModeNews}
                  </button>
                </div>
              </div>

              {alertMode === "price" ? (
                <>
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
                </>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={newsTicker}
                      onChange={(e) => setNewsTicker(e.target.value)}
                      className="text-xs border border-slate-200 rounded-lg px-2 py-1.5 bg-white"
                    >
                      <option value="">{L.newsTickerOptional}</option>
                      {sorted.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={newsKeywords}
                      onChange={(e) => setNewsKeywords(e.target.value)}
                      placeholder={L.newsKeywords}
                      className="text-xs border border-slate-200 rounded-lg px-2 py-1.5 flex-1 min-w-[160px]"
                    />
                    <button
                      type="button"
                      onClick={setNewsAlert}
                      className="text-xs px-3 py-1.5 rounded-lg bg-rose-600 text-white hover:bg-rose-500 transition-colors whitespace-nowrap"
                    >
                      {L.newsSet}
                    </button>
                  </div>
                  {newsMsg && <p className="text-xs text-amber-600 mt-2">{newsMsg}</p>}
                  <p className={`text-xs mt-2 ${pushState === "on" ? "text-green-600" : "text-amber-600"}`}>
                    {pushState === "on" ? L.newsLive : L.newsOffline}
                  </p>
                  {newsAlertList.length > 0 ? (
                    <ul className="mt-3 space-y-2">
                      {newsAlertList.map((a) => (
                        <li key={a.id} className="flex items-center justify-between bg-slate-50 rounded-lg px-3 py-2">
                          <span className="text-xs text-slate-700">
                            {a.ticker ? <span className="font-semibold mr-1">{a.ticker}</span> : null}
                            {(a.keywords || []).map((k) => (
                              <span key={k} className="ml-1 inline-block bg-rose-100 text-rose-700 rounded px-1.5 py-0.5">
                                {k}
                              </span>
                            ))}
                          </span>
                          <button
                            type="button"
                            onClick={() => removeNewsAlert(a.id)}
                            className="text-xs text-slate-400 hover:text-red-500 transition-colors"
                            title={L.remove}
                          >
                            ✕
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-slate-400 mt-3">{L.newsNone}</p>
                  )}
                </>
              )}
            </div>
          )}

          {/* 突发新闻流（人因优化）：命中优先 + "仅看命中"过滤 + 相对时间 + 可及性；独立于收藏；best-effort */}
          <div className="mt-8 border-t border-slate-100 pt-6">
            {/* 头部：标题 + 命中摘要徽标 + "仅看命中"开关 + 刷新 */}
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <div className="min-w-0">
                <h2 className="text-lg font-semibold flex items-center gap-2">
                  {L.newsFeedTitle}
                  {firedHeadlineIds.size > 0 ? (
                    <span
                      className="text-xs font-semibold text-rose-700 bg-rose-100 rounded-full px-2 py-0.5 tabular-nums"
                      aria-label={`${L.newsFeedMatched} ${firedHeadlineIds.size}`}
                    >
                      {L.newsFeedMatched} {firedHeadlineIds.size}
                    </span>
                  ) : null}
                </h2>
                <p className="text-xs text-slate-500 mt-1">{L.newsFeedDesc}</p>
              </div>
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={newsMatchOnly}
                    onChange={(e) => setNewsMatchOnly(e.target.checked)}
                    className="accent-rose-600 h-3.5 w-3.5"
                  />
                  {L.newsFeedMatchOnly}
                </label>
                <button
                  type="button"
                  onClick={loadNewsFeed}
                  disabled={newsFeedLoading}
                  aria-busy={newsFeedLoading}
                  aria-label={L.newsFeedRefresh}
                  className="text-xs px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 disabled:opacity-50 transition-colors whitespace-nowrap focus:outline-none focus:ring-2 focus:ring-indigo-400"
                >
                  {newsFeedLoading ? "…" : L.newsFeedRefresh}
                </button>
              </div>
            </div>
            {/* 状态行：实时/离线 + 命中计数 */}
            <p className={`text-xs mb-2 ${newsFeed.live ? "text-green-600" : "text-amber-600"}`}>
              {newsFeed.live ? L.newsFeedLive : L.newsFeedOffline}
              {firedHeadlineIds.size > 0 ? ` · ${L.newsFeedMatched} ${firedHeadlineIds.size}` : null}
            </p>
            {/* aria-live 区：刷新/过滤变化时屏幕阅读器播报；命中优先 + 可过滤 */}
            <div aria-live="polite" aria-busy={newsFeedLoading}>
              {visibleHeadlines.length > 0 ? (
                <ul role="list" className="space-y-2">
                  {visibleHeadlines.map((h) => {
                    const id = headId(h);
                    const matched = firedHeadlineIds.has(id);
                    return (
                      <li
                        key={id}
                        role="listitem"
                        className={`flex items-start justify-between gap-3 rounded-lg px-3 py-2 transition-colors ${matched ? "bg-rose-50 ring-1 ring-rose-200" : "bg-slate-50"}`}
                      >
                        <div className="min-w-0">
                          {h.url ? (
                            <a
                              href={h.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={h.title}
                              className="text-sm text-slate-800 hover:text-rose-600 hover:underline block focus:outline-none focus:ring-2 focus:ring-rose-300 rounded"
                            >
                              {h.title}
                            </a>
                          ) : (
                            <span className="text-sm text-slate-800 block">{h.title}</span>
                          )}
                          <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
                            {h.source || ""}
                            {h.ts ? ` · ${relTime(h.ts, lang)}` : ""}
                          </p>
                        </div>
                        {matched ? (
                          <span className="shrink-0 text-xs font-semibold text-rose-700 bg-rose-100 rounded px-1.5 py-0.5">
                            {L.newsFeedHit}
                          </span>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              ) : newsFeedLoading && newsFeed.headlines.length === 0 ? (
                <p className="text-xs text-slate-400 mt-2">{L.newsFeedLoading}</p>
              ) : newsFeed.headlines.length > 0 ? (
                <p className="text-xs text-slate-400 mt-2">{L.newsFeedNoMatch}</p>
              ) : (
                <p className="text-xs text-slate-400 mt-2">{L.newsFeedNone}</p>
              )}
            </div>
          </div>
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
  alertModePrice: "价格告警",
  alertModeNews: "突发新闻",
  newsAlertTitle: "突发新闻告警",
  newsAlertDesc: "设标的或关键词，相关新闻标题出现时推送提醒你。",
  newsTickerOptional: "可选标的",
  newsKeywords: "关键词（空格 / 逗号分隔）",
  newsSet: "设新闻告警",
  newsLive: "已开启推送，命中标题时会提醒你",
  newsOffline: "开启推送后，命中标题时才能收到提醒",
  newsNone: "暂无新闻告警，设一个关键词或标的吧",
  newsFeedTitle: "突发新闻流",
  newsFeedDesc: "近期标题；命中你设的新闻告警时会高亮，并推送提醒你。",
  newsFeedRefresh: "刷新",
  newsFeedLive: "实时",
  newsFeedOffline: "暂不可用（演示 / 离线）",
  newsFeedNone: "暂无新闻",
  newsFeedHit: "命中",
  alertMsgBad: "请选择标的并输入正价格。",
  newsMsgBad: "请输入标的或至少一个关键词。",
  watchedSuffix: "个标的",
  newsFeedMatchOnly: "仅看命中",
  newsFeedMatched: "命中",
  newsFeedNoMatch: "暂无命中，关掉「仅看命中」可看全部",
  newsFeedLoading: "加载中…",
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
  alertModePrice: "Price alerts",
  alertModeNews: "Breaking news",
  newsAlertTitle: "Breaking-news alerts",
  newsAlertDesc: "Set a symbol or keywords; you'll be notified when related headlines appear.",
  newsTickerOptional: "Optional symbol",
  newsKeywords: "Keywords (space / comma separated)",
  newsSet: "Add news alert",
  newsLive: "Push is on — you'll be notified when matching headlines appear",
  newsOffline: "Enable push to be notified when matching headlines appear",
  newsNone: "No news alerts yet — add a keyword or symbol",
  newsFeedTitle: "Breaking-news feed",
  newsFeedDesc: "Recent headlines; those matching your news alerts are highlighted and pushed to you.",
  newsFeedRefresh: "Refresh",
  newsFeedLive: "Live",
  newsFeedOffline: "Unavailable (demo / offline)",
  newsFeedNone: "No news",
  newsFeedHit: "Match",
  alertMsgBad: "Pick a symbol and a positive price.",
  newsMsgBad: "Enter a symbol or at least one keyword.",
  watchedSuffix: "watched",
  newsFeedMatchOnly: "Only matches",
  newsFeedMatched: "Matched",
  newsFeedNoMatch: "No matches yet — turn off \"Only matches\" to see all",
  newsFeedLoading: "Loading…",
};
