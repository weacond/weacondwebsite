// lib/analytics.client.js — 客户端漏斗事件薄封装(隐私优先,§0t)
//
// 把 lib/analytics.js 的纯核心(track/白名单/shouldTrack/normalizeEvent)+ lib/cookieConsent.js
// 的同意判定,封装成「一行 trackEvent(type, props)」,让决策点(§0p 选档 / §0q 路由 / §0r 引导意图)
// 不必各自重复 consent/DNT 计算——单一事实源,防漂移。
//
// 隐私不变量(与 _app.js page_view 同口径):
//   · analytics 默认 opt-in 关;须 Cookie 同意 + 未开 DNT 才上报(shouldTrack/ effectiveConsent)。
//   · PII-free:props 只允许事件元数据(plan / intent / tool id 等),绝不传邮箱/持仓/用户标识。
//   · SSR 安全:window 未定义时直接返回 null(不触任何浏览器 API)。
// 上报口径与 _app.js 一致:push 到 window.dataLayer(若存在)+ dev console;无采集器时静默(与 page_view 同源)。
import { track, isAllowedEvent } from "./analytics.js";
import { readConsent, effectiveConsent, isDnt } from "./cookieConsent.js";

// DNT 探测(navigator.doNotTrack "1"|"yes" → 真);SSR/无 navigator → false。
// 可选注入 nav(测试用);生产不传,读真实全局 navigator。
export function dntActive(nav) {
  const n = nav !== undefined ? nav : (typeof navigator !== "undefined" ? navigator : undefined);
  if (typeof n === "undefined") return false;
  return isDnt(n && n.doNotTrack);
}

/**
 * 客户端一行埋点:自动叠加 consent + DNT 上下文(隐私优先)。
 * @param {string} type 事件类型(须在 ALLOWED_EVENTS 白名单,否则静默丢弃,防垃圾/误埋点)
 * @param {object} [props] PII-free 业务字段(如 { plan } / { intent } / { tool }),绝不传用户标识
 * @param {object} [ctx] 可选依赖注入(便于测试;生产不传,默认读真实全局):
 *   { window?, navigator?, readConsent?(storage), dnt?:boolean, url?, now?(), endpoint?, fetch?, dataLayer? }
 * @returns {object|null} 归一化 payload(若 window.dataLayer 存在则已 push;consent 后已 fire-and-forget 落 /api/events)
 * @throws 永不抛(交付失败静默,绝不影响 UX)
 */
export function trackEvent(type, props = {}, ctx = {}) {
  const win = ctx.window !== undefined ? ctx.window : globalThis.window;
  if (typeof win === "undefined") return null; // SSR 安全(不触浏览器 API)
  if (!isAllowedEvent(type)) return null; // 白名单守卫
  const dnt = ctx.dnt !== undefined ? ctx.dnt : dntActive(ctx.navigator);
  const readConsentFn = ctx.readConsent || readConsent;
  const consent = effectiveConsent(readConsentFn(ctx.storage), { dnt });
  const url = ctx.url !== undefined ? ctx.url : ((win.location && win.location.pathname) || "");
  const payload = track(type, props, {
    dnt,
    disabled: !consent.analytics, // analytics 未同意 / DNT → disabled → 不上报
    url,
    now: ctx.now || (() => Date.now()),
  });
  if (payload) {
    const dl = ctx.dataLayer !== undefined ? ctx.dataLayer : win.dataLayer;
    if (dl) dl.push(payload);
    if (ctx.debug) console.debug("[analytics]", payload.event && payload.event.type);
    // 落到服务端台账/可选 sink(隐私优先:仅 consent 后、PII-free payload)。fire-and-forget,绝不阻塞/抛。
    deliver(payload, ctx);
  }
  return payload;
}

// 服务端落点:默认 /api/events(§0u,无需凭据即写日志);可用 NEXT_PUBLIC_ANALYTICS_ENDPOINT 覆盖/置空禁用。
export const ANALYTICS_ENDPOINT =
  (typeof process !== "undefined" && process.env && process.env.NEXT_PUBLIC_ANALYTICS_ENDPOINT) ||
  "/api/events";

// fire-and-forget 交付:POST 到 endpoint(fetch 可注入,便于测试;绝不抛)。
function deliver(payload, ctx) {
  const endpoint = ctx.endpoint !== undefined ? ctx.endpoint : ANALYTICS_ENDPOINT;
  if (!endpoint) return; // 显式禁用(置空)
  const send = ctx.fetch || (typeof fetch !== "undefined" ? fetch : undefined);
  if (!send) return;
  try {
    const p = send(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      keepalive: true,
    });
    if (p && typeof p.catch === "function") p.catch(() => {}); // 吞掉拒绝,绝不影响 UX
  } catch (_e) {
    /* 静默:埋点绝不影响主流程 */
  }
}

export default trackEvent;