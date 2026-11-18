// lib/cookieConsent.js — Cookie 同意（GDPR/CCPA）纯决策核心 + 浏览器薄封装
//
// 与 lib/analytics.js 同构：核心纯函数可测、给定输入结果唯一；浏览器只做「读写存储」薄封装。
// 模型：essential（会话/安全必需，恒开）+ analytics（可选，默认 opt-in 关闭）。
// DNT（Do-Not-Track）：开启时 analytics 强制 opt-out（尊重隐私），即便用户点了「接受全部」。
// 纯函数不触任何浏览器 API；readConsent/applyConsent 才读 localStorage（已守卫，SSR 安全）。

// 存储键 + 版本。升版时旧记录失效 → 重新征询同意。
export const STORAGE_KEY = "weacond.cookie-consent";
export const VERSION = 1;

// 同意类别。essential 恒 true（不可关）；analytics 需用户显式同意。
export const CATEGORIES = Object.freeze(["essential", "analytics"]);

// 默认：无任何同意 → analytics 关。essential 恒 true。
export const DEFAULT_CONSENT = Object.freeze({
  version: VERSION,
  essential: true,
  analytics: false,
});

// 归一化：essential 恒 true（会话/安全必需，不可关）；只接受 analytics 的用户布尔；强制 version。
export function normalizeConsent(stored) {
  const out = { version: VERSION, essential: true, analytics: false };
  if (stored && typeof stored === "object" && typeof stored.analytics === "boolean") {
    out.analytics = stored.analytics;
  }
  return out;
}

// 是否尊重 DNT（doNotTrack = "1" | "yes" | true）。
export function isDnt(signal) {
  return signal === "1" || signal === "yes" || signal === true;
}

// 是否应展示横幅：显式启用 + 尚无「本版」同意记录。
// DNT 不阻止横幅（仍需告知用户），只影响默认同意（见 effectiveConsent）。
export function shouldShowBanner(ctx = {}) {
  if (!ctx.enabled) return false; // 未显式启用 → 不展示（优雅降级）
  const c = ctx.consent;
  if (c && c.version === VERSION) return false; // 已记录过本版同意 → 不展示
  return true;
}

// 有效同意：在记录之上叠加 DNT——DNT 时 analytics 强制 opt-out（即便点了接受全部）。
export function effectiveConsent(consent, ctx = {}) {
  const c = normalizeConsent(consent);
  if (isDnt(ctx.dnt) && c.analytics) c.analytics = false;
  return c;
}

// 横幅三个动作 → 记录同意。未知动作返回 null（调用方忽略，不持久化）。
export function resolveChoice(choice) {
  switch (choice) {
    case "acceptAll":
      return { ...DEFAULT_CONSENT, essential: true, analytics: true };
    case "rejectAll":
    case "essentialOnly":
      return { ...DEFAULT_CONSENT, essential: true, analytics: false };
    default:
      return null;
  }
}

// —— 浏览器薄封装（SSR 安全：window/localStorage 缺失时回退默认，绝不抛）——

// 读取存储中的同意记录；无 / 损坏 / 隐私模式 → DEFAULT_CONSENT。
export function readConsent(storage) {
  const s = storage || (typeof window !== "undefined" ? window.localStorage : null);
  if (!s) return { ...DEFAULT_CONSENT };
  try {
    const raw = s.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CONSENT };
    return normalizeConsent(JSON.parse(raw));
  } catch (_e) {
    return { ...DEFAULT_CONSENT };
  }
}

// 记录同意到存储；存储不可用（隐私模式/配额满）→ 静默不抛。
export function applyConsent(consent, storage) {
  const s = storage || (typeof window !== "undefined" ? window.localStorage : null);
  if (!s) return;
  try {
    s.setItem(STORAGE_KEY, JSON.stringify(normalizeConsent(consent)));
  } catch (_e) {
    /* 忽略：横幅仍可见，仅不持久化 */
  }
}
