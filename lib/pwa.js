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

// ── 智能离线缓存决策（public/sw.js 内联等价实现；本层为可测的单一事实源）──
// SW 运行在独立 scope，无法直接 import ESM，故 sw.js 内联同一套判定；
// 本层负责被测试保证「sw.js 内联逻辑」与「期望口径」一致，避免两处漂移。

export const CACHE_STRATEGY = {
  NETWORK_FIRST_TTL: "network-first-ttl", // 行情/信号：在线优先取新，离线/失败回退最后已知值
  STALE_WHILE_REVALIDATE: "stale-while-revalidate", // app-shell/页面：先回旧、后台刷新
  NO_CACHE: "no-cache", // 非 GET / 不应缓存
};

// 行情/信号接口路径（断网也要有「最后已知值」而非报错）
export const MARKET_DATA_PATHS = ["/api/marketdata", "/api/signals"];

// 行情缓存 TTL（短：信号要新；60s 足够，断网时回退到 TTL 内的最后值）
export const SIGNAL_TTL_MS = 60 * 1000;

// 是否行情/信号类请求
export function isMarketData(url) {
  const u = typeof url === "string" ? url : "";
  return MARKET_DATA_PATHS.some((p) => u.includes(p));
}

// 某请求该用哪种缓存策略
export function cacheStrategyFor(url, method = "GET") {
  if (method !== "GET") return CACHE_STRATEGY.NO_CACHE;
  if (isMarketData(url)) return CACHE_STRATEGY.NETWORK_FIRST_TTL;
  return CACHE_STRATEGY.STALE_WHILE_REVALIDATE;
}

// 给定一次请求的执行结果，决定「立即 serve 哪个来源」：
//  - "network"：在线且取到 → 用网络（调用方并写入缓存）
//  - "cache"  ：取不到/离线但有缓存 → 回退缓存（标记 stale）
//  - "error"  ：取不到且无缓存 → 无可用来源
export function resolveSource({
  strategy = CACHE_STRATEGY.STALE_WHILE_REVALIDATE,
  online = true,
  fetchOk = false,
  hasCache = false,
} = {}) {
  if (strategy === CACHE_STRATEGY.NO_CACHE) {
    return online && fetchOk ? "network" : "error";
  }
  if (strategy === CACHE_STRATEGY.NETWORK_FIRST_TTL) {
    if (online && fetchOk) return "network"; // 在线永远优先取新（保证信号够新）
    return hasCache ? "cache" : "error"; // 离线/失败 → 回退最后已知值
  }
  // stale-while-revalidate：有缓存立即回（并后台刷新）；无缓存则等网络/报无源
  if (hasCache) return "cache";
  return online ? "network" : "error";
}

// 缓存条目是否仍在 TTL 内（新鲜）；entry.t 为写入时的 now。
export function isFresh(entry, { ttlMs = SIGNAL_TTL_MS, now } = {}) {
  if (!entry || entry.t == null) return false;
  const t = typeof now === "number" ? now : Date.now();
  return t - entry.t < ttlMs;
}

// 给响应打 stale 标记 + 已过期时长(ms)，供 UI 显示「最后已知，X 秒前」。
export function staleMeta(entry, { ttlMs = SIGNAL_TTL_MS, now } = {}) {
  if (!entry || entry.t == null) return { stale: true, ageMs: null, ttlMs };
  const t = typeof now === "number" ? now : Date.now();
  const ageMs = Math.max(0, t - entry.t);
  return { stale: ageMs >= ttlMs, ageMs, ttlMs };
}

// ── 把「新鲜度」映射成 UI 文案（纯函数，单一事实源；PriceTag 等组件复用）──
//  - stale=true：SW 回退到缓存值（响应带 x-sw-stale），UI 明确标「离线·缓存值」。
//  - 否则：实时/网络值，可按 fetchedAt 给相对文案（「刚刚 / X 秒前」）。
const ZH_STALE = {
  cacheLabel: "离线·缓存值",
  cacheTitle: "离线：显示上次已知值",
  liveLabel: "实时",
  liveTitle: "实时行情",
  justNow: "刚刚",
  secAgo: (n) => `${n} 秒前`,
};
const EN_STALE = {
  cacheLabel: "offline · cached",
  cacheTitle: "Offline: showing last known value",
  liveLabel: "live",
  liveTitle: "Live data",
  justNow: "just now",
  secAgo: (n) => `${n}s ago`,
};

// @param {object} opts - stale:boolean; fetchedAt:number?(ms); now:number?; i18n:'zh'|'en'
// @returns {{source:string, stale:boolean, label:string, title:string}}
export function describeStaleness({ stale = false, fetchedAt, now = Date.now(), i18n = "zh" } = {}) {
  const L = i18n === "en" ? EN_STALE : ZH_STALE;
  if (stale) return { source: "cache", stale: true, label: L.cacheLabel, title: L.cacheTitle };
  if (fetchedAt == null) return { source: "live", stale: false, label: L.liveLabel, title: L.liveTitle };
  const ageSec = Math.round(Math.max(0, now - fetchedAt) / 1000);
  const label = ageSec < 3 ? L.justNow : L.secAgo(ageSec);
  return { source: "live", stale: false, label, title: L.liveTitle };
}


