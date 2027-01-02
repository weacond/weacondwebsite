import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import { useLanguage } from "../contexts/LanguageContext";
import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { useState, useEffect, useRef } from "react";
import { usePaper, markPositions } from "../lib/paper";
import { manageSubscription } from "../lib/subscribeClient.js";
import { notifyOnboardingProgress } from "../lib/onboardingTrigger.js";
import EmptyState from "../components/EmptyState";
import { getAuthFetchHeaders, getSupabaseClient } from "../lib/supabase.js";


// 任务系统 — 3天体验引导
// done_hint 此前只有中文（title 有 _en 而 hint 没有）——英文用户看到中文任务提示。补齐。
const TASKS = [
  { day: 0, title_zh: "查看今日 SignalCard", title_en: "View Today's SignalCard", done_hint: "点击信号页并浏览任意一张卡片", done_hint_en: "Open the Signals page and browse any card" },
  { day: 1, title_zh: "观看教学视频", title_en: "Watch Tutorial", done_hint: "完成 3 分钟 SignalCard 解读", done_hint_en: "Finish the 3-minute SignalCard walkthrough" },
  { day: 2, title_zh: "完成模拟下单", title_en: "Complete Paper Trade", done_hint: "在模拟账户中执行一笔交易", done_hint_en: "Place one trade in the paper account" },
];

export default function Dashboard() {
  const { lang } = useLanguage();
  const L = lang === "en" ? en : zh;
  const router = useRouter();

  const [owned, setOwned] = useState([]);
  const [subs, setSubs] = useState([]);
  const [justBought, setJustBought] = useState(false);
  // 3 天任务进度：真实派生自本地 store（信号访问 / 教学 / 模拟交易），非硬编码
  const [taskState, setTaskState] = useState({ seenSignals: false, seenTutorial: false });
  const [markLive, setMarkLive] = useState(null);
  // onboarding 邮件收件人兜底：Supabase session 邮箱（真用户的 localStorage weacond_user 为空）
  const sessionEmailRef = useRef("");
  const { trades, realizedPnl, positions, totalPnl } = usePaper();

  useEffect(() => {
    setTaskState({
      seenSignals: localStorage.getItem("weacond_seen_signals") === "1",
      seenTutorial: localStorage.getItem("weacond_seen_tutorial") === "1",
    });
    if (router.isReady && router.query.success === "true") setJustBought(true);
    getAuthFetchHeaders()
      .then((headers) => fetch("/api/purchases", { credentials: "include", headers }))
      .then((r) => (r.ok ? r.json() : { slugs: [] }))
      .then((d) => {
        const slugs = Array.isArray(d.slugs) ? d.slugs : [];
        localStorage.setItem("weacond_purchases", JSON.stringify(slugs));
        setOwned(slugs);
      })
      .catch(() => {});
    // 有效订阅（§0e 落库 + §0g 状态端点）：服务端真实来源，无则空数组，绝不阻塞渲染
    getAuthFetchHeaders()
      .then((headers) => fetch("/api/subscription-status", { credentials: "include", headers }))
      .then((r) => (r.ok ? r.json() : { subscriptions: [] }))
      .then((d) => {
        const list = Array.isArray(d.subscriptions) ? d.subscriptions : [];
        setSubs(list);
      })
      .catch(() => {});
  }, [router.isReady, router.query.success]);

  // 会话门：Supabase 配置时以服务端 session 为准，未登录 → 登录页。
  // 游客不再看到「3天体验中/退出登录」的演示仪表盘；Supabase 未配置时保留本地演示模式。
  // 会话解析失败按游客演示降级放行——不阻塞仪表盘（与下方 purchases 拉取的诚实降级一致）。
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const client = getSupabaseClient();
        if (!client) return; // Supabase 未配置：本地演示模式
        const { data } = await client.auth.getSession();
        if (data && data.session && data.session.user && data.session.user.email) {
          sessionEmailRef.current = data.session.user.email;
        } else if (!cancelled) {
          router.replace("/login");
        }
      } catch { /* 会话解析失败：降级为游客演示 */ }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 盯市：进入仪表盘即用 /api/marketdata 最新价更新持仓现价，浮动盈亏随之真实化（无 key 时演示价）
  const refreshPrices = async () => {
    const tickers = [...new Set(positions.map((p) => p.ticker))];
    if (!tickers.length) return;
    try {
      const results = await Promise.all(
        tickers.map(async (t) => {
          try {
            const res = await fetch(`/api/marketdata?symbol=${encodeURIComponent(t)}&interval=Daily&months=1`);
            if (!res.ok) return null;
            const data = await res.json();
            const c = data.candles || [];
            const last = c[c.length - 1];
            if (!last || !last.close) return null;
            return { ticker: t, price: Number(last.close), live: !!data.live };
          } catch {
            return null;
          }
        })
      );
      const map = {};
      let anyLive = false;
      results.filter(Boolean).forEach((r) => {
        map[r.ticker] = r.price;
        if (r.live) anyLive = true;
      });
      markPositions(map);
      setMarkLive(anyLive);
    } catch {
      /* 静默：盯市失败不影响仪表盘其余内容 */
    }
  };

  // 落地即盯市：进入仪表盘自动用最新价更新持仓（仅一次，避免循环）
  useEffect(() => {
    refreshPrices();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Day0 看过信号 · Day1 看过教学 · Day2 完成模拟交易（全部真实派生）
  const completedTasks = {
    0: taskState.seenSignals,
    1: taskState.seenTutorial,
    2: trades.length > 0,
  };
  const progress = Object.values(completedTasks).filter(Boolean).length / TASKS.length * 100;

  // 任务完成 → 触发 onboarding 序列邮件（手册 §7 留存漏斗）：仅在「新完成一个任务」时发一次
  // （useRef 去重，避免每次渲染重发）；须用户已同意接收邮件（consent 标志）且有邮箱，否则静默不发——尊重同意。
  // 全程 try/catch + 端点恒 200（未配 provider 仅预览），绝不阻断 / 报错。
  const lastFiredDay = useRef(-1);
  useEffect(() => {
    try {
      const days = [
        taskState.seenSignals ? 0 : -1,
        taskState.seenTutorial ? 1 : -1,
        trades.length > 0 ? 2 : -1,
      ].filter((d) => d >= 0);
      if (days.length === 0) return;
      const highest = Math.max(...days);
      if (highest === lastFiredDay.current) return;
      lastFiredDay.current = highest;
      const consent = localStorage.getItem("weacond_email_consent") === "1";
      if (!consent) return;
      const user = JSON.parse(localStorage.getItem("weacond_user") || "{}");
      // 收件人兜底：Supabase session 邮箱（真用户的 localStorage weacond_user 为空，见会话门 effect）
      const to = ((user && user.email) || sessionEmailRef.current || "").trim();
      if (!to) return;
      notifyOnboardingProgress(
        { seenSignals: taskState.seenSignals, seenTutorial: taskState.seenTutorial, trades: trades.length },
        { to, lang, name: user.name || "" }
      );
    } catch {
      /* 静默：触发失败绝不影响仪表盘其余内容 */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskState.seenSignals, taskState.seenTutorial, trades.length]);

  const markTutorialDone = () => {
    localStorage.setItem("weacond_seen_tutorial", "1");
    setTaskState((s) => ({ ...s, seenTutorial: true }));
  };

  const handleLogout = async () => {
    // 真登出：清 Supabase session。此前只清 localStorage，session 仍在——
    // 「登出」后服务端仍认识该用户（purchases/订阅仍可查），属假登出。
    try {
      const client = getSupabaseClient();
      if (client) await client.auth.signOut();
    } catch { /* signOut 失败也清本地并跳转 */ }
    localStorage.removeItem("weacond_user");
    router.push("/");
  };

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <Head>
        <title>{L.title}</title>
        <meta name="robots" content="noindex, nofollow" />
      </Head>
      <Navbar />
      <section className="pt-24 pb-16 px-4">
        <div className="max-w-5xl mx-auto">
          {/* 用户信息 */}
          <div className="flex items-center justify-between mb-8">
            <div>
              <h1 className="text-2xl font-bold">{L.title}</h1>
              {/* 副标题如实反映订阅状态：有生效订阅时不再谎称「Free · 体验中」（下方订阅列表已显示生效订阅） */}
              <p className="text-sm text-slate-500">
                {subs.length > 0
                  ? lang === "en"
                    ? "Subscription active"
                    : "订阅已生效"
                  : `${L.freePlan} · ${L.trialing}`}
              </p>
            </div>
            <button onClick={handleLogout}
              className="text-sm text-slate-500 hover:text-red-600 transition-colors">
              {L.logout}
            </button>
          </div>

          {/* 任务进度 */}
          <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-100 mb-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-bold">{L.taskTitle}</h2>
              <span className="text-sm text-indigo-600 font-medium">{Math.round(progress)}%</span>
            </div>
            <div className="h-2 bg-slate-100 rounded-full overflow-hidden mb-6">
              <div className="h-full bg-indigo-500 rounded-full transition-all duration-500"
                style={{width:`${progress}%`}} />
            </div>
            <div className="space-y-3">
              {TASKS.map((task, i) => (
                <div key={i} className="flex items-center justify-between p-3 rounded-lg bg-slate-50">
                  <div className="flex items-center gap-3">
                    <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs ${completedTasks[task.day]?"bg-green-500 text-white":"bg-slate-200"}`}>
                      {completedTasks[task.day] ? "✓" : task.day + 1}
                    </div>
                    <div>
                      <div className={`text-sm font-medium ${completedTasks[task.day]?"line-through text-slate-400":""}`}>
                        Day {task.day}: {lang === "en" ? task.title_en : task.title_zh}
                      </div>
                      <div className="text-xs text-slate-400">{lang === "en" ? task.done_hint_en : task.done_hint}</div>
                    </div>
                  </div>
                  {!completedTasks[task.day] &&
                    (task.day === 1 ? (
                      <button onClick={markTutorialDone} className="text-xs text-indigo-600 hover:underline">
                        {L.markDone}
                      </button>
                    ) : (
                      <Link href={task.day === 0 ? "/signals" : "/paper"} className="text-xs text-indigo-600 hover:underline">
                        {L.goNow}
                      </Link>
                    ))}
                </div>
              ))}
            </div>
          </div>

          {/* 快捷入口 */}
          <div className="grid md:grid-cols-3 gap-4">
            <Link href="/signals" className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 hover:shadow-md transition-shadow">
              <div className="text-2xl mb-2">📊</div>
              <h3 className="font-semibold mb-1">{L.qlSignals}</h3>
              <p className="text-sm text-slate-500">{L.qlSignalsDesc}</p>
            </Link>
            <Link href="/ebooks" className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 hover:shadow-md transition-shadow">
              <div className="text-2xl mb-2">📚</div>
              <h3 className="font-semibold mb-1">{L.qlEbooks}</h3>
              <p className="text-sm text-slate-500">{L.qlEbooksDesc}</p>
            </Link>
            <Link href="/pricing" className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 hover:shadow-md transition-shadow">
              <div className="text-2xl mb-2">⚡</div>
              <h3 className="font-semibold mb-1">{L.qlPricing}</h3>
              <p className="text-sm text-slate-500">{L.qlPricingDesc}</p>
            </Link>
          </div>

          {/* 模拟账户概览（真实来自 lib/paper.js store，进入即盯市） */}
          <div className="mt-6">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-bold">{L.paperSummary}</h2>
              {markLive !== null && (
                <span
                  className={`text-xs px-2 py-0.5 rounded-full ${
                    markLive ? "bg-green-100 text-green-700" : "bg-amber-100 text-amber-700"
                  }`}
                >
                  {markLive
                    ? lang === "en"
                      ? "Live prices"
                      : "实时价"
                    : lang === "en"
                    ? "Demo prices"
                    : "演示价"}
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="bg-white rounded-xl p-4 shadow-sm border border-slate-100">
                <div className="text-xs text-slate-400 mb-1">{L.openPos}</div>
                <div className="text-2xl font-bold">{positions.length}</div>
              </div>
              <div className="bg-white rounded-xl p-4 shadow-sm border border-slate-100">
                <div className="text-xs text-slate-400 mb-1">{L.realizedPnlLabel}</div>
                <div className={`text-2xl font-bold ${realizedPnl >= 0 ? "text-green-600" : "text-red-500"}`}>
                  {realizedPnl >= 0 ? "+" : ""}${realizedPnl.toFixed(0)}
                </div>
              </div>
              <div className="bg-white rounded-xl p-4 shadow-sm border border-slate-100">
                <div className="text-xs text-slate-400 mb-1">{L.floatPnlLabel}</div>
                <div className={`text-2xl font-bold ${totalPnl >= 0 ? "text-green-600" : "text-red-500"}`}>
                  {totalPnl >= 0 ? "+" : ""}${totalPnl.toFixed(0)}
                </div>
              </div>
              <div className="bg-white rounded-xl p-4 shadow-sm border border-slate-100">
                <div className="text-xs text-slate-400 mb-1">{L.closedTrades}</div>
                <div className="text-2xl font-bold">{trades.length}</div>
              </div>
            </div>

            {/* 逐仓浮动盈亏 */}
            {positions.length > 0 && (
              <div className="mt-4 bg-white rounded-xl shadow-sm border border-slate-100 overflow-hidden">
                <div className="grid grid-cols-5 gap-2 px-4 py-2 bg-slate-50 text-xs text-slate-500 font-medium">
                  <span>{lang === "en" ? "Ticker" : "标的"}</span>
                  <span className="text-right">{lang === "en" ? "Qty" : "数量"}</span>
                  <span className="text-right">{lang === "en" ? "Entry" : "成本"}</span>
                  <span className="text-right">{lang === "en" ? "Current" : "现价"}</span>
                  <span className="text-right">{lang === "en" ? "Unrealized" : "浮动盈亏"}</span>
                </div>
                {positions.map((p) => {
                  const upnl = (Number(p.current) - Number(p.entry)) * Number(p.qty);
                  return (
                    <div
                      key={p.id}
                      className="grid grid-cols-5 gap-2 px-4 py-2 text-sm border-t border-slate-50 items-center"
                    >
                      <span className="font-medium">{p.name || p.ticker}</span>
                      <span className="text-right text-slate-500">{p.qty}</span>
                      <span className="text-right text-slate-500">${Number(p.entry).toFixed(2)}</span>
                      <span className="text-right text-slate-500">${Number(p.current).toFixed(2)}</span>
                      <span className={`text-right font-medium ${upnl >= 0 ? "text-green-600" : "text-red-500"}`}>
                        {upnl >= 0 ? "+" : ""}${upnl.toFixed(0)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="mt-3 flex items-center justify-between">
              <Link href="/paper" className="text-sm text-indigo-600 hover:underline">
                {L.goToPaper} →
              </Link>
              {positions.length > 0 && <span className="text-xs text-slate-400">{L.riskHint}</span>}
            </div>
          </div>

          {/* 我的订阅（服务端真实来源 /api/subscription-status）：有效订阅 + 管理/取消入口 */}
          <div className="mt-6">
            <div className="flex items-center justify-between">
              <h2 className="font-bold mb-3">{lang === "zh" ? "我的订阅" : "My Subscriptions"}</h2>
              {subs.length > 0 && (
                <button
                  type="button"
                  onClick={() => manageSubscription(lang)}
                  className="text-sm text-indigo-600 hover:underline mb-3"
                >
                  {lang === "zh" ? "管理 / 取消订阅 →" : "Manage / cancel →"}
                </button>
              )}
            </div>
            {subs.length === 0 ? (
              <EmptyState kind="subscriptions" lang={lang} />
            ) : (
              <div className="grid md:grid-cols-2 gap-3">
                {subs.map((s, i) => (
                  <div
                    key={s.stripe_subscription_id || s.id || i}
                    className="flex items-center justify-between bg-white rounded-lg border border-slate-100 px-4 py-3"
                  >
                    <span className="text-sm font-medium text-slate-700">
                      {(s.plan || "subscription")
                        .replace(/-/g, " ")
                        .replace(/\b\w/g, (c) => c.toUpperCase())}
                      {s.interval && (
                        <span className="text-xs text-slate-400 ml-2">
                          {s.interval === "year"
                            ? lang === "zh"
                              ? "年付"
                              : "annual"
                            : lang === "zh"
                            ? "月付"
                            : "monthly"}
                        </span>
                      )}
                    </span>
                    <span className="text-xs text-indigo-600">
                      {s.status === "trialing"
                        ? lang === "zh"
                          ? "试用中"
                          : "trialing"
                        : lang === "zh"
                        ? "有效"
                        : "active"}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 我的电子书（服务端真实来源 /api/purchases） */}
          <div className="mt-6">
            {justBought && (
              <div className="mb-4 bg-green-50 border border-green-200 text-green-700 text-sm px-4 py-3 rounded-lg">
                {lang === "zh" ? "✓ 购买成功！你的书已添加到下方列表。" : "✓ Purchase successful! Added to your library below."}
              </div>
            )}
            <h2 className="font-bold mb-3">{lang === "zh" ? "我的电子书" : "My Ebooks"}</h2>
            {owned.length === 0 ? (
              <EmptyState kind="ebooks" lang={lang} />
            ) : (
              <div className="grid md:grid-cols-2 gap-3">
                {owned.map((s) => (
                  <Link key={s} href={`/ebooks/${s}`}
                    className="flex items-center justify-between bg-white rounded-lg border border-slate-100 px-4 py-3 hover:shadow-sm transition-shadow">
                    <span className="text-sm font-medium text-slate-700">
                      {s === "bundle-all"
                        ? (lang === "zh" ? "全套 25 本" : "Complete Bundle (25)")
                        : s.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}
                    </span>
                    <span className="text-xs text-indigo-600">{lang === "zh" ? "阅读 →" : "Read →"}</span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
      <Footer />
    </div>
  );
}

const zh = {
  title:"我的仪表盘", freePlan:"Free 方案", taskTitle:"3天体验任务",
  goNow:"去完成", markDone:"标记已看",
  paperSummary:"模拟账户概览", openPos:"持仓数", realizedPnlLabel:"已实现盈亏",
  floatPnlLabel:"浮动盈亏", closedTrades:"已平仓", goToPaper:"进入模拟盘",
  riskHint:"浮动盈亏基于最新市价，实时盯市",
  trialing:"3天体验中", logout:"退出登录",
  qlSignals:"今日信号", qlSignalsDesc:"查看三引擎合成评分",
  qlEbooks:"投资书房", qlEbooksDesc:"学习投资知识",
  qlPricing:"升级方案", qlPricingDesc:"解锁全部功能",
};
const en = {
  title:"My Dashboard", freePlan:"Free Plan", taskTitle:"3-Day Trial Tasks",
  goNow:"Go", markDone:"Mark watched",
  paperSummary:"Paper Account", openPos:"Open positions", realizedPnlLabel:"Realized P&L",
  floatPnlLabel:"Floating P&L", closedTrades:"Closed trades", goToPaper:"Open paper trading",
  riskHint:"Floating P&L marked to latest market price",
  trialing:"3-day trial", logout:"Sign out",
  qlSignals:"Today's Signals", qlSignalsDesc:"See the 3-engine composite score",
  qlEbooks:"Ebook Library", qlEbooksDesc:"Learn investing",
  qlPricing:"Upgrade", qlPricingDesc:"Unlock all features",
};