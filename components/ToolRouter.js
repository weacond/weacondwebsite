"use client";

// components/ToolRouter.js — 计算工具「我想 ___」意图路由器(决策辅助 UI)
// 把 95 工具的选择过载收敛为「选一个意图 → 直达对的工具」;数据来自 lib/toolRouter.js(纯函数、双语、SSR 安全)。
// 与 /calculators 的搜索框互补:搜索=已知词过滤;路由=未知需求引导。
import { useState } from "react";
import Link from "next/link";
import { useLanguage } from "../contexts/LanguageContext";
import { getRoutes, routeToIntent } from "../lib/toolRouter.js";
import { trackEvent } from "../lib/analytics.client";

export default function ToolRouter() {
  const { lang } = useLanguage();
  const L = lang === "en" ? en : zh;
  const routes = getRoutes(lang);
  const [goalId, setGoalId] = useState(null);

  const match = goalId ? routeToIntent(goalId, lang) : null;
  const toolTitle = match
    ? (lang === "en" ? match.toolTitleEn : match.toolTitle)
    : "";

  return (
    <section className="rounded-2xl bg-white border border-slate-200 p-6 sm:p-8 mt-8" aria-labelledby="toolRouterHeading">
      <div className="text-center mb-5">
        <h2 id="toolRouterHeading" className="text-lg font-bold text-slate-900 mb-1">
          {L.heading}
        </h2>
        <p className="text-xs text-slate-500">{L.choose}</p>
      </div>

      <div className="flex flex-wrap justify-center gap-2.5" role="group" aria-label={L.choose}>
        {routes.map((r) => (
          <button
            key={r.id}
            type="button"
            onClick={() => setGoalId(r.id)}
            aria-pressed={goalId === r.id}
            className={
              "inline-flex items-center gap-1.5 text-sm rounded-full px-3.5 py-2 transition-all border " +
              (goalId === r.id
                ? "bg-indigo-600 text-white border-indigo-600 shadow-sm"
                : "bg-slate-50 text-slate-700 border-slate-200 hover:border-indigo-300 hover:bg-white")
            }
          >
            <span aria-hidden="true">{r.icon}</span>
            {r.label}
          </button>
        ))}
      </div>

      {match ? (
        <div
          className="mt-6 rounded-xl border-2 border-indigo-200 bg-indigo-50/60 p-5 text-center"
          role="status"
          aria-live="polite"
        >
          <p className="text-xs text-indigo-600 mb-1.5 font-semibold">{L.matchLabel}</p>
          <p className="text-base font-bold text-slate-900">
            {match.icon || "🔧"} {toolTitle}
          </p>
          <p className="text-xs text-slate-600 mt-2 leading-relaxed">{match.why}</p>
          <Link
            href={match.toolHref}
            onClick={() => trackEvent("tool_open", { tool: match.toolId })}
            className="inline-block mt-4 rounded-lg bg-indigo-600 text-white text-sm font-medium px-5 py-2.5 shadow-sm hover:bg-indigo-700 transition-colors"
          >
            {L.cta}
          </Link>
        </div>
      ) : (
        <p className="mt-6 text-center text-xs text-slate-400">{L.hint}</p>
      )}
    </section>
  );
}

// 文案纯数据;why/label 来自 lib/toolRouter.js(双语、单一事实源)。本组件只承载通用 UI 文案。
const zh = {
  heading: "🎯 不知道用哪个工具?选一个意图,直达对的",
  choose: "点一个你现在的状态,我们直接把你带到对的工具",
  matchLabel: "为你匹配",
  cta: "去用这个工具 →",
  hint: "选一个意图,直接跳到最合适的工具(下方搜索框用于已知关键词过滤)。",
};
const en = {
  heading: "🎯 Not sure which tool? Pick an intent, we route you",
  choose: "Pick your situation — we route you straight to the right tool",
  matchLabel: "Your match",
  cta: "Open this tool →",
  hint: "Pick an intent to jump to the right tool (the search box below filters by keyword you already know).",
};