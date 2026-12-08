"use client";

import { useEffect, useMemo, useState } from "react";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import { useLanguage } from "../contexts/LanguageContext";
import Head from "next/head";
import SeoHead from "../components/SeoHead";
import StructuredData from "../components/StructuredData";
import { howToLd, breadcrumbLd } from "../lib/jsonLd";
import Link from "next/link";
import { scheduleCard } from "../lib/mastery";
import {
  buildFullDeck, loadProgress, serializeProgress, mergeDeckProgress,
  sessionQueue, applyGrade, sessionSummary, cardRelated, reorderAfterGrade, cardCluster, clusterColorIndex,
  recordPractice, practiceStreak, activityWindow, goalProgress,
  PROGRESS_KEY, DEFAULT_SESSION_LIMIT, _DEFAULT_DAILY_GOAL,
} from "../lib/reviewDeck";

export default function ReviewPage() {
  const { lang } = useLanguage();
  const L = lang === "en" ? en : zh;
  const [loaded, setLoaded] = useState(false);
  const [cards, setCards] = useState([]);
  const [history, setHistory] = useState({}); // 练习史 {day: count}（localStorage）
  const [queue, setQueue] = useState([]); // 本轮会话的卡 id 序列
  const [idx, setIdx] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [reviewed, setReviewed] = useState(0);

  // 本地优先：进度存 localStorage，无后端、数据不出端。SSR 安全：useEffect 内读取。
  useEffect(() => {
    const now = Date.now();
    let raw = null;
    try {
      raw = typeof window !== "undefined" ? window.localStorage.getItem(PROGRESS_KEY) : null;
    } catch {
      raw = null; // 隐私模式等存储不可用 → 空进度，不崩
    }
    const progress = loadProgress(raw, now);
    const merged = mergeDeckProgress(buildFullDeck(), progress, now);
    setCards(merged);
    setHistory(progress.history || {});
    setLoaded(true);
  }, []);

  // loaded/reviewed 是故意触发器：每次评分后刷新 now（streak/activity 需要新时间基准）；
  // memo 体不引用它们，规则报 unnecessary——有意保留。
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const now = useMemo(() => Date.now(), [loaded, reviewed]); // 每次评分后刷新「现在」
  const summary = useMemo(() => sessionSummary(cards, now), [cards, now]);
  const streak = useMemo(() => practiceStreak(history, now), [history, now]);
  const goal = useMemo(() => goalProgress(history, now), [history, now]);
  const activity = useMemo(() => activityWindow(history, now, 28), [history, now]);
  const currentId = queue[idx] || null;
  const current = cards.find((c) => c.id === currentId) || null;
  const cardById = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards]);

  // 簇可视化：同簇恒同色（clusterColorIndex 确定性哈希）；无簇 → 中性灰。
  const CLUSTER_PALETTE = ["bg-rose-400", "bg-amber-400", "bg-emerald-400", "bg-sky-400", "bg-violet-400", "bg-teal-400"];
  const dotCls = (card) => {
    const k = cardCluster(card);
    if (k == null) return "bg-slate-300";
    return CLUSTER_PALETTE[clusterColorIndex(k, CLUSTER_PALETTE.length)] || "bg-slate-300";
  };

  const persist = (nextCards, nextHistory) => {
    try {
      const map = {};
      for (const c of nextCards) map[c.id] = c;
      window.localStorage.setItem(PROGRESS_KEY, serializeProgress(map, nextHistory));
    } catch {
      /* 存储不可用 → 本轮进度留在内存，不崩 */
    }
  };

  const startSession = () => {
    const q = sessionQueue(cards, Date.now(), DEFAULT_SESSION_LIMIT).map((c) => c.id);
    setQueue(q);
    setIdx(0);
    setRevealed(false);
    setReviewed(0);
  };

  const grade = (quality) => {
    if (!current) return;
    const ts = Date.now();
    const { cards: next } = applyGrade(cards, current.id, quality, ts);
    const nextHistory = recordPractice(history, ts); // 每评一张 = 一次练习（streak/热力图/目标）
    setCards(next);
    setHistory(nextHistory);
    persist(next, nextHistory);
    setReviewed((n) => n + 1);
    setRevealed(false);
    // 同簇提前（interleaving）：剩余队列中与刚评卡同一工具页的卡排前面，其余保序。
    // 前缀（已评部分）不动，inSession/sessionDone 语义不变。
    const prefix = queue.slice(0, idx + 1);
    const remaining = queue.slice(idx + 1).map((id) => cards.find((c) => c.id === id)).filter(Boolean);
    const reordered = reorderAfterGrade(remaining, current);
    setQueue([...prefix, ...reordered]);
    setIdx((i) => i + 1);
  };

  const resetProgress = () => {
    if (typeof window === "undefined") return;
    if (!window.confirm(L.resetConfirm)) return;
    try {
      window.localStorage.removeItem(PROGRESS_KEY);
    } catch {
      /* ignore */
    }
    const fresh = mergeDeckProgress(buildFullDeck(), { version: 1, cards: {}, history: {} }, Date.now());
    setCards(fresh);
    setHistory({});
    setQueue([]);
    setIdx(0);
    setRevealed(false);
    setReviewed(0);
  };

  const inSession = queue.length > 0 && idx < queue.length;
  const sessionDone = queue.length > 0 && idx >= queue.length;
  const fmtDate = (ms) =>
    ms == null ? "—" : new Date(ms).toLocaleDateString(lang === "en" ? "en-US" : "zh-CN", { month: "short", day: "numeric" });

  // 评分按钮的间隔预览（SM-2 纯函数，先算后显）
  const preview = (quality) => (current ? `${scheduleCard(current, quality, Date.now()).interval}d` : "");
  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <Head>
        <title>{L.title} — Weacond</title>
        <meta name="description" content={L.subtitle} />
        <meta name="robots" content="index, follow" />
        <SeoHead title={L.title} description={L.subtitle} path="/review" />
      </Head>
      <StructuredData data={[
        howToLd(L.howToTitle, L.howTo, "/review"),
        breadcrumbLd([{ name: "Home", href: "/" }, { name: L.titleEn, href: "/review" }]),
      ]} />
      <Navbar />
      <section className="pt-24 pb-16 px-4">
        <div className="max-w-2xl mx-auto">
          <div className="flex items-center gap-2 mb-2">
            <span className="text-3xl">🔁</span>
            <h1 className="text-3xl font-bold">{L.title}</h1>
          </div>
          <p className="text-slate-500 mb-6">{L.subtitle}</p>

          {/* 统计条 */}
          <div className="bg-white rounded-xl border border-slate-200 p-4 mb-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-center">
              <div>
                <div className="text-2xl font-bold text-slate-800">{loaded ? summary.total : "—"}</div>
                <div className="text-xs text-slate-500">{L.total}</div>
              </div>
              <div>
                <div className={`text-2xl font-bold ${summary.due > 0 ? "text-amber-700" : "text-green-700"}`}>{loaded ? summary.due : "—"}</div>
                <div className="text-xs text-slate-500">{L.dueToday}</div>
              </div>
              <div>
                <div className="text-2xl font-bold text-indigo-600">{loaded ? `${Math.round(summary.score * 100)}%` : "—"}</div>
                <div className="text-xs text-slate-500">{L.mastered}</div>
              </div>
              <div>
                <div className="text-2xl font-bold text-slate-800">{loaded && summary.due === 0 ? fmtDate(summary.nextDueMs) : "—"}</div>
                <div className="text-xs text-slate-500">{L.nextDue}</div>
              </div>
            </div>
            <div className="mt-3 h-2 bg-slate-100 rounded-full overflow-hidden">
              <div className="h-full bg-indigo-500 rounded-full transition-all" style={{ width: `${Math.round(summary.score * 100)}%` }} />
            </div>
          </div>

          {/* 留存层：连续打卡 + 每日目标 + 28 天热力图（纯本地）。
              §0{www} CLS 修复：结构恒渲染（!loaded 时为确定性零值，与 SSR/hydration 一致，
              无 mismatch），mount 后只换数据不换盒高——此前「加载段落(~84px) → 留存层+待机卡
              (~330px)」的高度突变在慢速设备上致移动端 CLS 0.075（Lighthouse 两轮复现）。 */}
          <div className="bg-white rounded-xl border border-slate-200 p-4 mb-4">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <span className="text-xl">🔥</span>
                <span className="text-sm font-semibold text-slate-800">
                  {L.streak.replace("{n}", String(streak.current))}
                </span>
                {streak.longest > 0 && (
                  <span className="text-xs text-slate-400">{L.best.replace("{n}", String(streak.longest))}</span>
                )}
              </div>
              <span className={`text-xs font-semibold ${goal.reached ? "text-green-700" : "text-slate-500"}`}>
                {goal.reached ? L.goalDone : L.goalLabel.replace("{t}", String(goal.today)).replace("{g}", String(goal.goal))}
              </span>
            </div>
            {!goal.reached && (
              <div className="mb-3 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                <div className="h-full bg-amber-400 rounded-full transition-all" style={{ width: `${Math.min(100, Math.round((goal.today / goal.goal) * 100))}%` }} />
              </div>
            )}
            <div className="grid grid-cols-7 gap-1" role="img" aria-label={L.activityAria}>
              {activity.map((d) => {
                const level = d.count === 0 ? 0 : d.count < 4 ? 1 : d.count < 10 ? 2 : 3;
                const cls = ["bg-slate-100", "bg-indigo-200", "bg-indigo-400", "bg-indigo-600"][level];
                return <div key={d.day} title={`${d.day}: ${d.count}`} className={`h-3.5 rounded-sm ${cls}`} />;
              })}
            </div>
            <div className="text-[10px] text-slate-400 mt-1.5 text-right">{L.activity28}</div>
          </div>
          {/* 会话中：卡片 */}
          {loaded && inSession && current && (
            <div className="bg-white rounded-xl border border-slate-200 p-6 mb-4">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-400">{idx + 1} / {queue.length}</span>
                  {cardCluster(current) && (
                    <span className="inline-flex items-center gap-1 text-[10px] text-slate-400" title={L.clusterTip.replace("{p}", cardCluster(current))}>
                      <span className={`inline-block w-2 h-2 rounded-full ${dotCls(current)}`} />
                      {cardCluster(current)}
                    </span>
                  )}
                </div>
                {summary.due > queue.length && (
                  <span className="text-xs text-amber-700">{L.moreDue.replace("{n}", String(summary.due - queue.length))}</span>
                )}
              </div>
              {/* 队列簇预览：同色=同簇（interleaving 聚簇可视化），当前位高亮 */}
              <div className="flex items-center gap-1 mb-3 flex-wrap" role="img" aria-label={L.queueClusters}>
                {queue.map((id, i) => (
                  <span
                    key={`${id}-${i}`}
                    className={`inline-block w-1.5 h-1.5 rounded-full ${dotCls(cardById.get(id))}${i === idx ? " ring-2 ring-indigo-300" : ""}`}
                    title={cardCluster(cardById.get(id)) || ""}
                  />
                ))}
              </div>
              {current.category && (
                <span className="inline-block text-[10px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 mb-3">
                  {lang === "en" && current.categoryEn ? current.categoryEn : current.category}
                </span>
              )}
              <div className="text-xl font-bold text-slate-800 mb-4">{lang === "en" ? current.termEn : current.term}</div>
              {revealed ? (
                <>
                  <p className="text-sm text-slate-600 leading-relaxed mb-6 border-l-2 border-indigo-300 pl-3">
                    {lang === "en" ? current.defEn : current.def}
                  </p>
                  {(current.tool || cardRelated(current)) && (
                    <p className="text-sm mb-4">
                      <Link href={current.tool || cardRelated(current).href} className="text-indigo-600 hover:underline font-medium">
                        → {L.practiceTool}：{current.tool || cardRelated(current).href}
                      </Link>
                    </p>
                  )}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                    <button type="button" onClick={() => grade(1)} className="rounded-lg px-3 py-2.5 text-sm font-semibold bg-red-50 text-red-700 hover:bg-red-100 border border-red-200">
                      {L.again} · {preview(1)}
                    </button>
                    <button type="button" onClick={() => grade(3)} className="rounded-lg px-3 py-2.5 text-sm font-semibold bg-amber-50 text-amber-700 hover:bg-amber-100 border border-amber-200">
                      {L.hard} · {preview(3)}
                    </button>
                    <button type="button" onClick={() => grade(4)} className="rounded-lg px-3 py-2.5 text-sm font-semibold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200">
                      {L.good} · {preview(4)}
                    </button>
                    <button type="button" onClick={() => grade(5)} className="rounded-lg px-3 py-2.5 text-sm font-semibold bg-green-50 text-green-700 hover:bg-green-100 border border-green-200">
                      {L.easy} · {preview(5)}
                    </button>
                  </div>
                </>
              ) : (
                <button type="button" onClick={() => setRevealed(true)} className="w-full rounded-lg px-4 py-3 text-sm font-semibold bg-indigo-600 text-white hover:bg-indigo-700">
                  {L.showAnswer}
                </button>
              )}
            </div>
          )}

          {/* 本轮完成 */}
          {loaded && sessionDone && (
            <div className="rounded-xl border border-green-200 bg-green-50 p-6 mb-4 text-center">
              <div className="text-3xl mb-2">🎉</div>
              <div className="font-semibold text-green-800 mb-1">{L.sessionDone.replace("{n}", String(reviewed))}</div>
              <div className="text-sm text-green-700 mb-4">{L.masteryNow.replace("{p}", String(Math.round(summary.score * 100)))}</div>
              <div className="flex items-center justify-center gap-3">
                {summary.due > 0 ? (
                  <button type="button" onClick={startSession} className="rounded-lg px-4 py-2 text-sm font-semibold bg-indigo-600 text-white hover:bg-indigo-700">
                    {L.roundAgain}（{summary.due}）
                  </button>
                ) : (
                  <span className="text-sm text-green-700">{L.allCaughtUp.replace("{d}", fmtDate(summary.nextDueMs))}</span>
                )}
              </div>
            </div>
          )}

          {/* 待机：开始复习 / 全部完成。§0{www} CLS 修复：结构恒渲染——
              !loaded 时提示位以 min-h-10 预留两行高度 + 按钮禁用占位（E2E 点击
              auto-wait 覆盖 disabled）；mount 后数据原位填入，新用户零位移。 */}
          {!inSession && !sessionDone && (
            <div className="bg-white rounded-xl border border-slate-200 p-6 mb-4 text-center">
              {!loaded || summary.due > 0 ? (
                <>
                  <div className="text-sm text-slate-600 mb-4 min-h-10">
                    {loaded ? L.dueHint.replace("{n}", String(Math.min(summary.due, DEFAULT_SESSION_LIMIT))) : "…"}
                  </div>
                  <button type="button" disabled={!loaded} onClick={startSession} className="rounded-lg px-6 py-3 text-sm font-semibold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed">
                    {L.startReview}
                  </button>
                </>
              ) : (
                <>
                  <div className="text-3xl mb-2">🎉</div>
                  <div className="text-sm text-green-700 mb-4">{L.allCaughtUp.replace("{d}", fmtDate(summary.nextDueMs))}</div>
                </>
              )}
            </div>
          )}

          <p className="text-center text-xs text-slate-400 mt-4">
            <Link href="/glossary" className="text-indigo-500 hover:underline">→ {L.linkGlossary}</Link>
            {" · "}
            <Link href="/learning" className="text-indigo-500 hover:underline">→ {L.linkLearning}</Link>
          </p>
          <p className="text-center mt-2">
            <button type="button" onClick={resetProgress} className="text-xs text-slate-500 hover:text-red-500 underline">
              {L.reset}
            </button>
          </p>
          <p className="text-xs text-slate-400 leading-relaxed mt-4">{L.disclaimer}</p>
        </div>
      </section>
      <Footer />
    </div>
  );
}
const zh = {
  title: "间隔重复复习",
  titleEn: "Spaced Repetition Review",
  subtitle: "用 SM-2 间隔重复算法巩固每个金融概念与学习路径模块。进度只存在你的浏览器里——数据不出端。",
  total: "概念卡",
  dueToday: "今日待复习",
  mastered: "已掌握",
  nextDue: "下次到期",
  showAnswer: "显示答案",
  again: "忘记",
  hard: "困难",
  good: "良好",
  easy: "简单",
  moreDue: "还有 {n} 张到期",
  sessionDone: "本轮完成：复习了 {n} 张",
  masteryNow: "当前掌握率 {p}%",
  roundAgain: "再来一轮",
  allCaughtUp: "全部完成 🎉 下次复习：{d}",
  dueHint: "今天有 {n} 张卡到期（单轮上限 12 张，防止一次性糊脸）",
  startReview: "开始复习",
  practiceTool: "去工具页实践",
  clusterTip: "主题簇：{p}",
  queueClusters: "队列主题簇分布（同色=同簇，高亮=当前）",
  streak: "连续打卡 {n} 天",
  best: "最长 {n} 天",
  goalLabel: "今日 {t}/{g} 张",
  goalDone: "今日目标达成 🎯",
  activity28: "近 28 天复习记录",
  activityAria: "近 28 天复习热力图",
  linkGlossary: "概念词典",
  linkLearning: "学习路径",
  reset: "重置本地进度",
  resetConfirm: "确定清空所有复习进度？此操作不可撤销。",
  howToTitle: "如何用间隔重复复习",
  howTo: [
    "打开复习页，看到今日到期的概念卡",
    "先回忆定义，再点「显示答案」对照",
    "按真实回忆程度选 忘记/困难/良好/简单",
    "算法（SM-2）安排每张卡的下次复习时间",
    "进度保存在浏览器本地，换设备不漫游",
  ],
  disclaimer: "复习内容来自站内概念词典与学习路径，仅供教育参考，不构成投资建议。间隔重复算法（SM-2）为学习科学方法，不保证任何投资结果。",
};

const en = {
  title: "Spaced Repetition Review",
  titleEn: "Spaced Repetition Review",
  subtitle: "Consolidate every finance concept with the SM-2 spaced-repetition algorithm. Progress lives only in your browser — data never leaves your device.",
  total: "Concept cards",
  dueToday: "Due today",
  mastered: "Mastered",
  nextDue: "Next due",
  showAnswer: "Show answer",
  again: "Again",
  hard: "Hard",
  good: "Good",
  easy: "Easy",
  moreDue: "{n} more due",
  sessionDone: "Session complete: {n} cards reviewed",
  masteryNow: "Mastery now {p}%",
  roundAgain: "Another round",
  allCaughtUp: "All caught up 🎉 Next review: {d}",
  dueHint: "{n} cards due today (capped at 12 per round to avoid overload)",
  startReview: "Start review",
  practiceTool: "Practice in the tool",
  clusterTip: "Topic cluster: {p}",
  queueClusters: "Queue topic clusters (same color = same cluster, ring = current)",
  streak: "{n}-day streak",
  best: "Best {n} days",
  goalLabel: "Today {t}/{g} cards",
  goalDone: "Daily goal reached 🎯",
  activity28: "Reviews, last 28 days",
  activityAria: "Review activity heatmap for the last 28 days",
  linkGlossary: "Glossary",
  linkLearning: "Learning Path",
  reset: "Reset local progress",
  resetConfirm: "Clear all review progress? This cannot be undone.",
  howToTitle: "How to use spaced repetition review",
  howTo: [
    "Open the review page and see today's due concept cards",
    "Recall the definition first, then tap Show answer",
    "Grade honestly: Again / Hard / Good / Easy",
    "The SM-2 algorithm schedules each card's next review",
    "Progress is stored locally in your browser — it does not roam across devices",
  ],
  disclaimer: "Review content comes from the site glossary and learning path, for education only — not investment advice. SM-2 is a learning-science method; it guarantees no investment outcome.",
};