// lib/webVitals.client.js — 核心网页指标(CWV)浏览器薄封装（非纯函数，仅浏览器；核心逻辑在 lib/webVitals.js）
//
// 设计：用原生 PerformanceObserver 采集 LCP/CLS/INP，经 /api/web-vitals.js 上报。
//   采集用 navigator.sendBeacon（页面卸载时可靠送达，CWV 标准做法），不可用时 fetch keepalive 兜底。
// 隐私/同意：本函数只构造 payload + 尽力发送；DNT + Cookie 同意由 _app.js 调用方把关
//   （与 page_view 埋点同一套 consent 口径，默认关，尊重隐私优先定位）。
// SSR 安全：startWebVitals 在 typeof window==="undefined" 时直接 no-op（构建期/SSR 不跑）。

import { rateWebVital, ALLOWED_METRICS } from "./webVitals.js";

// 构造 CWV payload（纯函数核心 rating 复用 lib/webVitals.js，单一事实源）。
function buildReport(metric, value, meta = {}) {
  if (!ALLOWED_METRICS.has(metric) || !Number.isFinite(value)) return null;
  return {
    metric,
    value,
    rating: rateWebVital(metric, value),
    navigationType: meta.navigationType || "",
    didTransition: meta.didTransition === true,
    ua: navigator.userAgent,
    path: location.pathname,
  };
}

// 尽力上报：sendBeacon 优先（卸载可靠），失败回退 fetch keepalive；全程静默（观测不该影响体验）。
function report(metric, value, meta) {
  const payload = buildReport(metric, value, meta);
  if (!payload) return;
  const body = JSON.stringify(payload);
  try {
    if (typeof navigator.sendBeacon === "function") {
      navigator.sendBeacon("/api/web-vitals", body);
      return;
    }
  } catch (_e) {
    /* 落到 fetch 兜底 */
  }
  try {
    fetch("/api/web-vitals", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
      keepalive: true,
    }).catch(() => {});
  } catch (_e2) {
    /* 静默：观测失败绝不影响用户 */
  }
}

// LCP：取最大内容绘制。
function observeLcp() {
  if (!("PerformanceObserver" in window)) return;
  try {
    const po = new PerformanceObserver((list) => {
      const entries = list.getEntries();
      const last = entries[entries.length - 1];
      if (last) report("LCP", last.startTime, { navigationType: last.name });
    });
    po.observe({ type: "largest-contentful-paint", buffered: true });
  } catch (_e) {
    /* 老浏览器无 LCP 观测 → 静默 */
  }
}

// CLS：累积布局偏移（排除有用户输入后的瞬移），页面隐藏/完成时报最终值。
function observeCls() {
  if (!("PerformanceObserver" in window)) return;
  let cls = 0;
  try {
    const po = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (!e.hadRecentInput) cls += e.value;
      }
    });
    po.observe({ type: "layout-shift", buffered: true });
    window.addEventListener("visibilitychange", () => {
      const v = document.visibilityState;
      if (v === "hidden" || v === "complete") report("CLS", cls, {});
    });
  } catch (_e) {
    /* 静默 */
  }
}

// INP：交互延迟，取最大单次；页面隐藏时上报最终值。
function observeInp() {
  if (!("PerformanceObserver" in window)) return;
  let max = 0;
  try {
    const po = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) max = Math.max(max, e.duration);
    });
    po.observe({ type: "event", buffered: true, durationThreshold: 0 });
    window.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden" && max > 0) report("INP", max, {});
    });
  } catch (_e) {
    /* 静默 */
  }
}

// 挂载入口（_app.js 在 mount 时调用一次；SSR / 无 window / 无 PerformanceObserver → 安全 no-op）。
export function startWebVitals() {
  if (typeof window === "undefined") return;
  observeLcp();
  observeCls();
  observeInp();
}

export default startWebVitals;