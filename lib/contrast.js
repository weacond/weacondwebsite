// lib/contrast.js — WCAG 对比度纯函数 + 设计令牌色对注册表（波十一 · 设计系统）
//
// 背景：全站视觉升级引入 brand/signal 语义色阶与 wc- 组件类。金融 UI 的对比度不是
// 审美问题而是合规问题（WCAG 1.4.3 AA：正文 ≥ 4.5:1，大字/UI 组件 ≥ 3:1）——
// 免责声明、数据口径徽章、风险警示若对比度不足，等于没展示。
//
// 本模块是【纯函数 + 纯数据】：不依赖 DOM / React / Tailwind，可被 node:test 直接驱动。
// tests/designCompliance.guard.test.mjs 遍历 DESIGN_TOKEN_PAIRS 逐对实算对比度，
// 任何一对低于其声明的最低档即让守卫 fail——令牌色对不许悄悄退化。
//
// 算法：WCAG 2.x 相对亮度（sRGB 线性化 + 0.2126R + 0.7152G + 0.0722B），
// 对比度 = (L_lighter + 0.05) / (L_darker + 0.05)。

export const WCAG = {
  AA_NORMAL: 4.5, // 正文文本（< 18pt / < 14pt bold）
  AA_LARGE: 3.0, // 大字（≥ 18pt 或 ≥ 14pt bold）与 UI 组件（边框/图标/焦点环）
  AAA_NORMAL: 7.0,
  AAA_LARGE: 4.5,
};

/** #RGB / #RRGGBB → {r,g,b}（0-255）。非法输入抛错（fail loud，绝不静默兜底）。 */
export function hexToRgb(hex) {
  const m = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(String(hex).trim());
  if (!m) throw new Error(`contrast.hexToRgb: 非法十六进制颜色 "${hex}"`);
  let h = m[1];
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
  };
}

/** sRGB 通道（0-255）→ 线性光（WCAG 定义）。 */
function srgbToLinear(channel8) {
  const c = channel8 / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** 十六进制颜色 → WCAG 相对亮度（0 黑 ~ 1 白）。 */
export function relativeLuminance(hex) {
  const { r, g, b } = hexToRgb(hex);
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

/** 两色对比度（1:1 ~ 21:1），与方向无关。 */
export function contrastRatio(hexA, hexB) {
  const la = relativeLuminance(hexA);
  const lb = relativeLuminance(hexB);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

/** 对比度是否达标。large=true 用 AA_LARGE(3:1)，否则 AA_NORMAL(4.5:1)。 */
export function meetsAA(ratio, { large = false } = {}) {
  return ratio >= (large ? WCAG.AA_LARGE : WCAG.AA_NORMAL);
}
// ── 设计令牌色对注册表（守卫的事实源）──────────────────────────────────────
// 每对声明 fg/bg 十六进制 + 最低档 min（WCAG.AA_NORMAL=4.5 正文 / AA_LARGE=3.0 UI）。
// 这些值必须与 tailwind.config.js 的 brand/signal 色阶及 globals.css 的 wc- 类一致；
// 改色阶而不改本表（或反之）都会让 designCompliance 守卫抓出来。
//
// 色阶来源：brand = Tailwind indigo（#4F46E5 为 600，与既有主题/焦点环一致）；
// signal 四态对齐 /api/signals 的 dataMode（live/partial/demo）+ estimated/stale；
// 浅底 amber 文本用 #B45309（globals.css Lighthouse 实测：#D97706 仅 3.2:1 不够）。
export const SURFACES = {
  white: "#FFFFFF",
  pageLight: "#F8FAFC", // 浅色页面底（globals.css --bg）
  surfaceLight: "#FFFFFF", // 浅色卡片面
  surfaceDark: "#0F172A", // 深色卡片面（globals.css .dark --surface）
  pageDark: "#0B1120", // 深色页面底（globals.css .dark --bg）
};

export const DESIGN_TOKEN_PAIRS = [
  // ── 浅色模式 · 品牌 ──
  { id: "brand600/white", fg: "#4F46E5", bg: SURFACES.white, min: WCAG.AA_NORMAL, surface: "light", note: "主按钮文字底/链接" },
  { id: "brand700/white", fg: "#4338CA", bg: SURFACES.white, min: WCAG.AA_NORMAL, surface: "light", note: "hover 加深/强调文本" },
  { id: "white/brand600", fg: "#FFFFFF", bg: "#4F46E5", min: WCAG.AA_NORMAL, surface: "light", note: "主按钮（白字实底）" },
  { id: "brand600/brand50", fg: "#4F46E5", bg: "#EEF2FF", min: WCAG.AA_NORMAL, surface: "light", note: "brand-50 芯片上的品牌色文本" },
  { id: "focus-ring/white", fg: "#4F46E5", bg: SURFACES.white, min: WCAG.AA_LARGE, surface: "light", note: "焦点环（UI 组件 3:1）" },
  // ── 浅色模式 · 正文 ──
  { id: "slate900/white", fg: "#0F172A", bg: SURFACES.white, min: WCAG.AA_NORMAL, surface: "light", note: "标题正文" },
  { id: "slate600/white", fg: "#475569", bg: SURFACES.white, min: WCAG.AA_NORMAL, surface: "light", note: "次要正文" },
  { id: "slate500/white", fg: "#64748B", bg: SURFACES.white, min: WCAG.AA_NORMAL, surface: "light", note: "辅助文本（globals.css 实测 4.76:1）" },
  // ── 浅色模式 · signal 四态（徽章/数据口径：文本色 on 各自 50 底）──
  { id: "live700/live50", fg: "#15803D", bg: "#F0FDF4", min: WCAG.AA_NORMAL, surface: "light", note: "live 徽章/口径" },
  { id: "partial700/partial50", fg: "#1D4ED8", bg: "#EFF6FF", min: WCAG.AA_NORMAL, surface: "light", note: "partial 徽章/口径" },
  { id: "demo700/demo50", fg: "#B45309", bg: "#FFFBEB", min: WCAG.AA_NORMAL, surface: "light", note: "demo/估算 徽章/口径" },
  { id: "danger700/danger50", fg: "#B91C1C", bg: "#FEF2F2", min: WCAG.AA_NORMAL, surface: "light", note: "风险/错误 警示" },
  // ── 浅色模式 · 实底徽章（白字 on 700 色）──
  { id: "white/live700", fg: "#FFFFFF", bg: "#15803D", min: WCAG.AA_NORMAL, surface: "light", note: "实底 live 徽章" },
  { id: "white/partial700", fg: "#FFFFFF", bg: "#1D4ED8", min: WCAG.AA_NORMAL, surface: "light", note: "实底 partial 徽章" },
  { id: "white/demo700", fg: "#FFFFFF", bg: "#B45309", min: WCAG.AA_NORMAL, surface: "light", note: "实底 demo 徽章" },
  { id: "white/danger700", fg: "#FFFFFF", bg: "#B91C1C", min: WCAG.AA_NORMAL, surface: "light", note: "实底 danger 徽章" },
  // ── 深色模式 · 正文与品牌（面 = surfaceDark #0F172A）──
  { id: "dark/slate100/surface", fg: "#F1F5F9", bg: SURFACES.surfaceDark, min: WCAG.AA_NORMAL, surface: "dark", note: "深色标题正文" },
  { id: "dark/slate300/surface", fg: "#CBD5E1", bg: SURFACES.surfaceDark, min: WCAG.AA_NORMAL, surface: "dark", note: "深色次要正文" },
  { id: "dark/slate400/surface", fg: "#94A3B8", bg: SURFACES.surfaceDark, min: WCAG.AA_NORMAL, surface: "dark", note: "深色辅助文本（globals.css 实测 7.0:1）" },
  { id: "dark/brand300/surface", fg: "#A5B4FC", bg: SURFACES.surfaceDark, min: WCAG.AA_NORMAL, surface: "dark", note: "深色品牌文本/链接" },
  { id: "dark/brand400/surface", fg: "#818CF8", bg: SURFACES.surfaceDark, min: WCAG.AA_NORMAL, surface: "dark", note: "深色强调（globals.css 既有值）" },
  { id: "dark/live300/surface", fg: "#86EFAC", bg: SURFACES.surfaceDark, min: WCAG.AA_NORMAL, surface: "dark", note: "深色 live" },
  { id: "dark/partial300/surface", fg: "#93C5FD", bg: SURFACES.surfaceDark, min: WCAG.AA_NORMAL, surface: "dark", note: "深色 partial" },
  { id: "dark/demo300/surface", fg: "#FCD34D", bg: SURFACES.surfaceDark, min: WCAG.AA_NORMAL, surface: "dark", note: "深色 demo" },
  { id: "dark/demo400/surface", fg: "#FBBF24", bg: SURFACES.surfaceDark, min: WCAG.AA_NORMAL, surface: "dark", note: "深色 amber 文本（globals.css 既有值）" },
  { id: "dark/danger300/surface", fg: "#FCA5A5", bg: SURFACES.surfaceDark, min: WCAG.AA_NORMAL, surface: "dark", note: "深色 danger" },
  { id: "dark/danger400/surface", fg: "#F87171", bg: SURFACES.surfaceDark, min: WCAG.AA_NORMAL, surface: "dark", note: "深色错误文本" },
];

// ── 色板单一事实源（tailwind.config.js 从这里 import，不许另抄一份）────────
// 实测约束（本文件注册表 + 下列已验证值）：
//  - 600 档实底配白字【不达标】（brand-500 4.47:1、amber-600 3.19:1 < 4.5）——
//    主按钮/实底徽章一律用 700 档；600 档只用于实底上的大号白字（≥18pt，3:1 即可）
//    或作为点/图标色（UI 组件 3:1）。
//  - 浅底文本一律 700 档；深底文本一律 300/400 档。
export const PALETTES = {
  brand: {
    50: "#EEF2FF",
    100: "#E0E7FF",
    200: "#C7D2FE",
    300: "#A5B4FC",
    400: "#818CF8",
    500: "#6366F1",
    600: "#4F46E5",
    700: "#4338CA",
    800: "#3730A3",
    900: "#312E81",
  },
  signal: {
    live: "#16A34A", // green-600（点/图标/实底大字）
    "live-dark": "#15803D", // green-700（浅底文本/实底徽章白字底）
    "live-light": "#86EFAC", // green-300（深底文本）
    partial: "#3B82F6", // blue-500
    "partial-dark": "#1D4ED8", // blue-700
    "partial-light": "#93C5FD", // blue-300
    demo: "#D97706", // amber-600（点/图标；白字不达标——见上）
    "demo-dark": "#B45309", // amber-700（浅底文本/实底徽章白字底）
    "demo-light": "#FCD34D", // amber-300（深底文本）
    danger: "#DC2626", // red-600（白字 4.83:1 达标，但统一用 700 档保持纪律）
    "danger-dark": "#B91C1C", // red-700
    "danger-light": "#F87171", // red-400（深底文本）
  },
  slate: {
    50: "#F8FAFC",
    100: "#F1F5F9",
    200: "#E2E8F0",
    300: "#CBD5E1",
    400: "#94A3B8",
    500: "#64748B",
    600: "#475569",
    700: "#334155",
    800: "#1E293B",
    900: "#0F172A",
  },
  // 中性与徽章底色（注册表 DESIGN_TOKEN_PAIRS 用到的全部色值必须在本 PALETTES 有声明，
  // designCompliance 守卫 (c) 断言此同源关系——私藏色值会被抓）。
  neutral: {
    white: "#FFFFFF",
  },
  badge: {
    "live-50": "#F0FDF4", // green-50（live 徽章浅底）
    "partial-50": "#EFF6FF", // blue-50（partial 徽章浅底）
    "demo-50": "#FFFBEB", // amber-50（demo/估算 徽章浅底）
    "danger-50": "#FEF2F2", // red-50（danger 警示浅底）
    "demo-400": "#FBBF24", // amber-400（深底文本档，globals.css 既有值）
    "danger-300": "#FCA5A5", // red-300（深底文本档）
  },
};

// 徽章/按钮语义映射：四态 → { solid: 实底徽章/按钮底, onLight: 浅底文本, onDark: 深底文本 }
// 全部 700 档（实底）/ 700（浅底文本）/ 300（深底文本），与 DESIGN_TOKEN_PAIRS 同源。
export const SIGNAL_MAP = {
  live: { solid: PALETTES.signal["live-dark"], onLight: PALETTES.signal["live-dark"], onDark: PALETTES.signal["live-light"] },
  partial: { solid: PALETTES.signal["partial-dark"], onLight: PALETTES.signal["partial-dark"], onDark: PALETTES.signal["partial-light"] },
  demo: { solid: PALETTES.signal["demo-dark"], onLight: PALETTES.signal["demo-dark"], onDark: PALETTES.signal["demo-light"] },
  danger: { solid: PALETTES.signal["danger-dark"], onLight: PALETTES.signal["danger-dark"], onDark: PALETTES.signal["danger-light"] },
};

// 注：tailwind.config.js（CJS）通过读源码求值 PALETTES 字面量获得同一份色板，
// 不经过本函数；designCompliance 守卫断言两者一致。