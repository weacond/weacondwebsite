// lib/a11y.js — 无障碍纯函数助手（SSR / Edge 安全，无浏览器 API、无副作用）

// 主内容地标的统一 id：所有页面的主内容 <section> 都应带 id="main"，
// 供 SkipLink 跳转（WCAG 2.4.1「绕过区块」）。
export const MAIN_ID = "main";

// <html lang> 取值：UI 语言 zh / en；其余（含未定义）归一到浏览器默认 en，
// 避免屏幕阅读器/SEO 拿到非法 lang。
export function htmlLangAttr(lang) {
  return lang === "zh" ? "zh" : "en";
}

// SkipLink 文案（中英）：键盘用户 Tab 首个可达元素，浮出后点击跳到 #main。
export function skipLinkLabel(lang) {
  return lang === "zh" ? "跳到主内容" : "Skip to main content";
}

// 主内容地标的统一属性：id + tabIndex=-1。
// tabIndex=-1 表示「可被程序聚焦但不在 Tab 序列里」——正是 skip-link 的目标语义：
// 跳到主内容后焦点落在此，键盘用户从主内容继续。
export function mainSectionProps() {
  return { id: MAIN_ID, tabIndex: -1 };
}

// —— WCAG 1.4.3 对比度 · 全局兜底色阶（§0{uuu} Lighthouse 终审）——
// 浅底上原 Tailwind 色阶不达 AA 正文标准（4.5:1），在 globals.css 用
// 「无 .dark 前缀」的同名工具类全局修正（140+ 文件零改动），深色模式
// 由 .dark 覆盖块接棒。数值经逐项 Lighthouse 复核。
export const CONTRAST_FIXES = [
  { cls: "text-slate-400", from: "#94a3b8", to: "#64748b", ratioOnWhite: 4.76 },
  { cls: "text-indigo-500", from: "#6366f1", to: "#4f46e5", ratioOnWhite: 6.3 },
  { cls: "text-amber-600", from: "#f59e0b", to: "#b45309", ratioOnWhite: 5.02 },
];
