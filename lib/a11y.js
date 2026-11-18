// lib/a11y.js — 无障碍纯函数助手（SSR / Edge 安全，无浏览器 API、无副作用）
//
// 职责：把「无障碍」相关决策收敛成单一事实源，供 _app 同步 <html lang>、
// SkipLink 渲染、各页 main 地标统一使用，避免散落各处不一致。
// 全部为纯函数 / 常量，可被 node --test 直接断言。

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
