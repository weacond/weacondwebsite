"use client";

// components/FirstRunWelcome.js — 新手引导卡（手册 §7「完美的引导新手的系统」）
// 可跳过、可访问、双语；localStorage 门控「首访展示一次」；服务端 + 首帧渲染 null 以避免 hydration 失配。
// 文案单一事实源 = lib/firstRun.js；本组件只做展示 + 跳过 + 意图选择。
//
// §0r 体验增强（人体工程学 + 行为心理学）：在 3 步之上加「你为何而来?」意图选择——
//   默认仍展示通用 3 步（零回归）；一旦选意图，把 3 步【坍缩】为单个【个性化】价值动作
//   （选架构/助推 + 承诺一致性 + 降认知负荷）。价值优先：默认入口给【价值】（信号）而非【销售】（定价）。
import { useState, useEffect } from "react";
import Link from "next/link";
import { useLanguage } from "../contexts/LanguageContext";
import {
  getOrientation,
  getIntentTargets,
  matchIntent,
  isOrientationSeen,
  markOrientationSeen,
} from "../lib/firstRun";
import { trackEvent } from "../lib/analytics.client";

export default function FirstRunWelcome() {
  const { lang } = useLanguage();
  const [visible, setVisible] = useState(false); // 服务端 + 首帧 null，避免 hydration 失配
  const [intent, setIntent] = useState(null); // 选中的意图 id；null = 展示通用 3 步

  useEffect(() => {
    // 仅首访展示：已看过则不显示；storage 异常按「未看过」处理（首次体验）。
    setVisible(!isOrientationSeen(typeof window !== "undefined" ? window.localStorage : undefined));
  }, []);

  if (!visible) return null;

  const v = getOrientation(lang);
  const L = lang === "en" ? en : zh;
  const intents = getIntentTargets(lang);
  const match = intent ? matchIntent(intent, lang) : null;
  // match.title / match.why 已按 lang 本地化（matchIntent 对齐 planMatch/toolRouter 约定）
  const matchTitle = match ? match.title : "";
  const matchWhy = match ? match.why : "";

  const dismiss = () => {
    if (typeof window !== "undefined") markOrientationSeen(window.localStorage);
    setVisible(false);
  };

  return (
    <section
      aria-label={v.title}
      className="mt-12 bg-white rounded-2xl border border-slate-100 shadow-sm p-6 md:p-8"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">{v.title}</h2>
          <p className="mt-1 text-sm text-slate-500">{v.subtitle}</p>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label={v.dismiss}
          className="shrink-0 rounded-lg px-2 py-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
        >
          <span aria-hidden="true" className="text-lg leading-none">×</span>
        </button>
      </div>

      {/* §0r 意图选择：把「不知从哪开始」收敛为「选一个意图 → 直达价值动作」。 */}
      <div className="mt-5">
        <p className="text-xs font-medium text-slate-600 mb-2">{L.intentPrompt}</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label={L.intentPrompt}>
          {intents.map((it) => (
            <button
              key={it.id}
              type="button"
              onClick={() => {
                setIntent(it.id);
                trackEvent("onboarding_intent", { intent: it.id }); // §0t 漏斗(PII-free:仅意图 id)
              }}
              aria-pressed={intent === it.id}
              className={
                "inline-flex items-center gap-1.5 text-xs rounded-full px-3 py-1.5 transition-all border " +
                (intent === it.id
                  ? "bg-indigo-600 text-white border-indigo-600 shadow-sm"
                  : "bg-slate-50 text-slate-700 border-slate-200 hover:border-indigo-300 hover:bg-white")
              }
            >
              <span aria-hidden="true">{it.icon}</span>
              {it.label}
            </button>
          ))}
        </div>
      </div>

      {/* 选了意图 → 坍缩为单个【个性化】价值动作；未选 → 展示通用 3 步路径（零回归）。 */}
      {match ? (
        <div className="mt-5 rounded-xl border-2 border-indigo-200 bg-indigo-50/60 p-5" role="status" aria-live="polite">
          <p className="text-xs font-semibold text-indigo-600 mb-1.5">{L.intentPersonal}</p>
          <p className="text-base font-bold text-slate-900 flex items-center gap-2">
            <span aria-hidden="true" className="text-xl">{matchIcon(match.href)}</span>
            {matchTitle}
          </p>
          <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">{matchWhy}</p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Link
              href={match.href}
              className="inline-block rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 transition-colors"
            >
              {L.intentGo}
            </Link>
            <button
              type="button"
              onClick={() => setIntent(null)}
              className="text-xs text-slate-500 hover:text-slate-700 underline underline-offset-2"
            >
              {L.intentReset}
            </button>
          </div>
        </div>
      ) : (
        <ol className="mt-5 grid grid-cols-1 md:grid-cols-3 gap-4">
          {v.steps.map((s, i) => (
            <li key={s.href} className="rounded-xl border border-slate-100 bg-slate-50 p-4">
              <div className="flex items-center gap-2">
                <span aria-hidden="true" className="text-xl">{s.icon}</span>
                <span className="text-xs font-medium text-indigo-600">
                  {lang === "en" ? `Step ${i + 1}` : `第 ${i + 1} 步`}
                </span>
              </div>
              <h3 className="mt-2 text-sm font-semibold text-slate-900">{s.title}</h3>
              <p className="mt-1 text-xs text-slate-500 leading-relaxed">{s.body}</p>
              <Link
                href={s.href}
                className="mt-3 inline-block text-xs font-medium text-indigo-600 hover:text-indigo-500"
              >
                {lang === "en" ? "Go →" : "前往 →"}
              </Link>
            </li>
          ))}
        </ol>
      )}

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-400">{v.reassurance}</p>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={dismiss}
            className="text-xs text-slate-400 hover:text-slate-600 underline underline-offset-2"
          >
            {v.dismiss}
          </button>
          {!match && (
            <Link
              href={v.primaryCta.href}
              className="inline-block rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500 transition-colors"
            >
              {v.primaryCta.label}
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}

// 按意图目标 href 选 icon（与 lib/firstRun ONBOARDING_INTENTS 的 icon 对齐，纯函数、SSR 安全）。
function matchIcon(href) {
  const map = { "/learning": "🎓", "/signals": "📊", "/backtest": "🧪", "/copilot": "🤖", "/pricing": "🏢" };
  return map[href] || "🎯";
}

// 意图 UI 文案（本地承载，对齐 PlanFinder/ToolRouter；意图数据 = lib/firstRun.js 单一事实源）。
const zh = {
  intentPrompt: "你为何而来？选一个，直接到对的地方",
  intentPersonal: "为你 · 从这里开始",
  intentGo: "去 →",
  intentReset: "换别的意图 / 看完整 3 步",
};
const en = {
  intentPrompt: "Why are you here? Pick one — we route you",
  intentPersonal: "For you · start here",
  intentGo: "Go →",
  intentReset: "Different intent / see all 3 steps",
};
