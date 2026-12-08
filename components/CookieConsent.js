// components/CookieConsent.js — Cookie 同意横幅（GDPR/CCPA）
// 纯决策在 lib/cookieConsent.js（可测）；本组件只做「读存储 → 展示 → 写存储」的 UI 薄封装。
// env 门控：NEXT_PUBLIC_COOKIE_BANNER_ENABLED=true 才展示；未配则优雅降级为不展示。
// 隐私优先：默认 analytics 关闭；DNT 开启则即便「接受全部」也强制 opt-out。
// 决定后派发 window 'weacond:consent' 事件，供埋点/第三方采集器按需 opt-in。
import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useLanguage } from "../contexts/LanguageContext";
import {
  shouldShowBanner,
  readConsent,
  applyConsent,
  resolveChoice,
  effectiveConsent,
} from "../lib/cookieConsent";

const EVENT = "weacond:consent";

const COPY = {
  zh: {
    title: "我们如何使用 Cookie",
    body: "我们使用必要的会话 Cookie 保障站点运行；分析 Cookie 用于匿名统计。你可随时在浏览器中管理 Cookie 设置。",
    acceptAll: "接受全部",
    essentialOnly: "仅必要",
    reject: "拒绝全部",
    privacy: "查看隐私政策",
  },
  en: {
    title: "How we use cookies",
    body: "We use necessary session cookies to run the site and optional analytics cookies for anonymous metrics. You can manage cookies in your browser at any time.",
    acceptAll: "Accept all",
    essentialOnly: "Essential only",
    reject: "Reject all",
    privacy: "View privacy policy",
  },
};

export default function CookieConsent() {
  const ctx = useLanguage();
  const lang = ctx && ctx.lang === "en" ? "en" : "zh";
  const t = COPY[lang];
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const enabled = process.env.NEXT_PUBLIC_COOKIE_BANNER_ENABLED === "true";
    const consent = readConsent();
    if (!shouldShowBanner({ enabled, consent })) return;
    setShow(true);
    // 仅展示不视为同意；只有用户点按钮才经 resolveChoice 持久化。
  }, []);

  const onChoice = useCallback((choice) => {
    const consent = resolveChoice(choice);
    if (!consent) return;
    const dnt =
      typeof navigator !== "undefined" &&
      (navigator.doNotTrack === "1" || navigator.doNotTrack === "yes");
    applyConsent(consent);
    setShow(false);
    try {
      window.dispatchEvent(
        new CustomEvent(EVENT, { detail: effectiveConsent(consent, { dnt }) })
      );
    } catch (_e) {
      /* 旧浏览器不支持 CustomEvent：忽略，仅本地持久化 */
    }
  }, []);

  if (!show) return null;

  return (
    <div
      role="dialog"
      aria-label={t.title}
      aria-live="polite"
      className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-3xl rounded-2xl border border-white/10 bg-neutral-900/95 p-4 text-sm text-neutral-100 shadow-2xl backdrop-blur sm:inset-x-auto sm:bottom-6 sm:right-6 sm:max-w-md"
    >
      <p className="font-semibold">{t.title}</p>
      <p className="mt-1 text-neutral-300">{t.body}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => onChoice("acceptAll")}
          className="rounded-lg bg-indigo-600 px-3 py-1.5 font-medium text-white hover:bg-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-400"
        >
          {t.acceptAll}
        </button>
        <button
          type="button"
          onClick={() => onChoice("essentialOnly")}
          className="rounded-lg bg-neutral-700 px-3 py-1.5 font-medium text-neutral-100 hover:bg-neutral-600 focus:outline-none focus:ring-2 focus:ring-neutral-400"
        >
          {t.essentialOnly}
        </button>
        <button
          type="button"
          onClick={() => onChoice("rejectAll")}
          className="rounded-lg px-3 py-1.5 font-medium text-neutral-300 hover:text-white hover:underline focus:outline-none focus:ring-2 focus:ring-neutral-400"
        >
          {t.reject}
        </button>
        <Link
          href="/privacy"
          className="ml-auto self-center text-neutral-400 underline-offset-2 hover:text-white hover:underline"
        >
          {t.privacy}
        </Link>
      </div>
    </div>
  );
}
