"use client";

// components/AccessibilityShell.js — 无障碍外壳：在 LanguageProvider 内、Navbar 之前渲染。
// 用「一处兜底、零逐页改动」让全站统一获得两项无障碍能力：
//   1) 同步 <html lang>：屏幕阅读器按正确语言朗读 + SEO 的 lang 正确；随 UI 语言即时更新。
//   2) 主内容地标：给页面首个 <section> 补 id="main" + tabIndex=-1，使 SkipLink 在「任意页面」
//      都有有效目标（Navbar 是 <header>、Footer 不是 <section>，故首个 section 即主内容，
//      无需逐页改 80+ 个文件）。
//   3) 渲染 SkipLink：键盘用户 Tab 的「首个可达元素」，回车跳到 #main（WCAG 2.4.1 绕过区块）。
// 纯展示 + 一次 useEffect（document 守卫，SSR 安全）。
import { useEffect } from "react";
import { useLanguage } from "../contexts/LanguageContext";
import SkipLink from "./SkipLink.js";
import { htmlLangAttr, MAIN_ID } from "../lib/a11y.js";

export default function AccessibilityShell() {
  const { lang } = useLanguage();
  useEffect(() => {
    if (typeof document === "undefined") return;
    // (1) 同步 <html lang>
    document.documentElement.lang = htmlLangAttr(lang);
    // (2) 给首个 <section> 补 #main 地标，供 SkipLink 跳转（幂等，语言切换时重跑无副作用）
    const main = document.querySelector("section");
    if (main) {
      main.id = MAIN_ID;
      main.tabIndex = -1;
      // 语义地标兜底：给容器 <section> 显式补 role="main"（WAI-ARIA 1.2 允许，
      // 无嵌套冲突时安全），使 Lighthouse landmark-one-main / axe 无需改 80+ 页面
      // 的 <section>→<main> 即识别主地标；页面若自带 <main> 元素则跳过。
      if (!document.querySelector("main") && !main.hasAttribute("role")) {
        main.setAttribute("role", "main");
      }
    }
  }, [lang]);
  return <SkipLink />;
}
