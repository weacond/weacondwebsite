"use client";

// components/SkipLink.js — 无障碍「跳过导航」链接（WCAG 2.4.1 Bypass Blocks）。
// 平时 sr-only 视觉隐藏；键盘 Tab 聚焦到它时才浮出，回车跳到 #main（主内容地标）。
// 必须是页面首个可聚焦元素，故在 _app 里于 <Navbar/> 之前渲染。
import { useLanguage } from "../contexts/LanguageContext";
import { skipLinkLabel, MAIN_ID } from "../lib/a11y.js";

export default function SkipLink() {
  const { lang } = useLanguage();
  return (
    <a
      href={`#${MAIN_ID}`}
      className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:bg-white focus:text-indigo-700 focus:px-4 focus:py-2 focus:rounded-lg focus:shadow-lg focus:border focus:border-indigo-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
    >
      {skipLinkLabel(lang)}
    </a>
  );
}
