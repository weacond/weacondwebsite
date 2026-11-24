// lib/pwa.js — PWA 安装性 / 清单校验 / 缓存计划 纯逻辑（可单测，SSR/Edge 安全）
//
// 单一事实源：把「是否可安装 / 清单是否合法 / 缓存哪些路由」从散落的 public/sw.js、
// public/manifest.json、pages/_app.js 抽出为可测试的纯函数，避免
// 「图标是占位符但 PWA 却声称可安装」这类静默故障（正是本次升级要堵的洞）。
// 纯函数、无浏览器 API、无网络。

// 主题/背景色（与 manifest.json、pages/_app.js 的 <meta theme-color> 一致；
// 测试会跨文件比对，防止三处口径漂移）。
export const THEME_COLOR = "#4f46e5";
export const BACKGROUND_COLOR = "#f8fafc";

// 应用外壳：首屏关键路由（SW install 时预缓存；stale-while-revalidate 刷新）。
export const APP_SHELL = ["/", "/ebooks", "/pricing", "/about", "/terms", "/privacy"];

// SW 缓存名（升级时换版本号即整体失效旧缓存）。
export const CACHE_NAME = "weacond-v1";

// PWA 可安装性要求的最小图标尺寸。
export const REQUIRED_ICON_SIZES = [192, 512];

// 校验清单是否满足 PWA 基本字段（不含图标实际存在性，那是 installabilityCheck 的事）。
export function validateManifest(manifest) {
  const m = manifest || {};
  const errors = [];
  if (typeof m !== "object" || m === null || Array.isArray(m)) {
    return { ok: false, errors: ["manifest 不是对象"] };
  }
  for (const f of ["name", "short_name", "start_url", "display"]) {
    if (m[f] == null || m[f] === "") errors.push(`缺少字段 ${f}`);
  }
  if (m.display && !["standalone", "minimal-ui", "browser"].includes(m.display)) {
    errors.push(`display 非法: ${m.display}`);
  }
  if (!Array.isArray(m.icons) || m.icons.length === 0) {
    errors.push("缺少 icons（或不是数组）");
  }
  return { ok: errors.length === 0, errors };
}

// 给定 manifest + 实际存在的图标尺寸集合 + 是否有 SW，判定是否可安装 + 还缺什么。
// fail-closed：任一要件缺失即不可安装，并把缺口列明。
export function installabilityCheck({ manifest, iconSizes = [], hasServiceWorker = false } = {}) {
  const missing = [];
  const mf = manifest || {};
  const base = validateManifest(mf);
  if (!base.ok) missing.push(...base.errors);

  if (!mf.theme_color) missing.push("theme_color");
  if (!mf.background_color) missing.push("background_color");

  const sizes = new Set((Array.isArray(iconSizes) ? iconSizes : []).map(Number).filter(Number.isFinite));
  for (const req of REQUIRED_ICON_SIZES) {
    if (!sizes.has(req)) missing.push(`icon-${req}`);
  }

  const hasMaskable =
    Array.isArray(mf.icons) &&
    mf.icons.some((i) => i && i.purpose && String(i.purpose).includes("maskable"));

  const installable = missing.length === 0 && hasServiceWorker === true;
  return {
    installable,
    missing, // 空数组即可安装（且已有 SW）
    hasMaskable,
    hasServiceWorker,
  };
}

// 缓存计划：哪些路由 + 什么策略（与 public/sw.js 一致；纯数据，便于测试/共享）。
export function cachePlan() {
  return {
    cacheName: CACHE_NAME,
    strategy: "stale-while-revalidate",
    routes: APP_SHELL.slice(),
    cacheApi: false, // API / 非 GET 不缓存
  };
}
