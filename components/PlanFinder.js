"use client";

// components/PlanFinder.js — 定价页「找到适合你的计划」决策辅助
// 心理学/人体工程学：把 5 档「平铺」重构为「答一个问题→匹配 1 档」，降低选择过载与认知负荷。
// 纯展示 + 调用 lib/planMatch.js 的纯函数；无网络、SSR 安全、可访问(aria)、双语。
// 诚实：推荐理由取自该档真实特性(lib/planMatch rationale)，绝不编造数字/社会证明。
import { useState } from "react";
import Link from "next/link";
import { useLanguage } from "../contexts/LanguageContext";
import { getMatchQuestions, recommendPlan } from "../lib/planMatch";
import { trackEvent } from "../lib/analytics.client";

export default function PlanFinder({ plans = [] }) {
  const { lang } = useLanguage();
  const L = lang === "en" ? en : zh;
  const questions = getMatchQuestions(lang);
  const [picked, setPicked] = useState(null);

  const rec = picked ? recommendPlan(picked, lang) : null;
  const plan = rec ? plans.find((p) => p.key === rec.planKey) : null;
  // 与 PlanCta 一致：contact→/contact(企业联系报价，不发起支付)；其余→/login(登录后订阅)。
  const href = plan
    ? plan.type === "contact"
      ? "/contact"
      : "/login"
    : "/pricing";

  return (
    <section
      aria-label={L.title}
      className="mt-16 max-w-3xl mx-auto bg-white rounded-2xl border border-indigo-100 p-6 md:p-8"
    >
      <h3 className="text-xl font-bold mb-1">{L.title}</h3>
      <p className="text-sm text-slate-500 mb-5">{L.subtitle}</p>

      <div className="flex flex-wrap gap-2" role="group" aria-label={L.title}>
        {questions.map((q) => (
          <button
            key={q.id}
            type="button"
            onClick={() => setPicked(q.id)}
            aria-pressed={picked === q.id}
            className={`rounded-full px-3 py-1.5 text-sm transition-colors ${
              picked === q.id
                ? "bg-indigo-600 text-white"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            <span aria-hidden="true" className="mr-1">
              {q.icon}
            </span>
            {q.label}
          </button>
        ))}
      </div>

      {rec && plan ? (
        <div className="mt-5 rounded-xl bg-indigo-50 border border-indigo-100 p-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs text-indigo-600 font-medium mb-1">
                {L.recommendFor}
              </p>
              <p className="text-base font-bold text-slate-900">{plan.name}</p>
              <p className="mt-1 text-sm text-slate-600 leading-relaxed">
                {rec.rationale}
              </p>
            </div>
            <Link
              href={href}
              onClick={() => trackEvent("plan_matched", { plan: plan.key })}
              className="shrink-0 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500 transition-colors"
            >
              {L.choose}
            </Link>
          </div>
        </div>
      ) : (
        <p className="mt-4 text-xs text-slate-400">{L.hint}</p>
      )}
    </section>
  );
}

const zh = {
  title: "找到适合你的计划",
  subtitle: "不确定选哪档？回答一个问题，我们按你的目标推荐——降低选择负担。",
  recommendFor: "为你推荐",
  choose: "选这档 →",
  hint: "点一个最贴近你的目标，下方会给出推荐档与理由。",
};

const en = {
  title: "Find your plan",
  subtitle: "Not sure which one? Answer one question and we'll match it to your goal.",
  recommendFor: "Recommended for you",
  choose: "Choose this →",
  hint: "Pick the goal closest to yours; we'll show the matching plan with a reason.",
};