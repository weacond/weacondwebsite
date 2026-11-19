// lib/webVitals.js — 核心网页指标(CWV)观测核心（纯函数，可单测，SSR/Edge 安全）
//
// 背景：此前 Weacond 无任何性能可观测——LCP/CLS/INP 是盲区（盲修，§10 KPI 的「性能」维度无数据）。
//   本模块提供纯核心，供 /api/web-vitals.js 端点校验/归一化浏览器上报的指标；
//   浏览器侧薄封装见 lib/webVitals.client.js（用原生 PerformanceObserver + sendBeacon）。
// 设计：纯函数、零依赖、可注入时钟；rating 阈值对齐 web.dev / W3C Web Vitals 官方标准。
// 隐私：仅记录 metric/value/rating/导航类型/UA/路径，不含 PII；端点侧再脱敏 + 限流。

// 允许的指标：3 项核心 Web Vitals（LCP/CLS/INP）+ 2 项常用二级（FCP/TTFB）。
export const ALLOWED_METRICS = new Set(["LCP", "CLS", "INP", "FCP", "TTFB"]);

export function isAllowedMetric(metric) {
  return ALLOWED_METRICS.has(metric);
}

// 官方阈值（LCP/CLS/INP/FCP/TTFB）：good / needs-improvement(ni) / poor。
// 单位：LCP/INP/FCP/TTFB 为毫秒(ms)；CLS 为无量纲分数（累积 layout shift）。
// 来源：web.dev / W3C Web Performance Working Group（2024 标准阈值，INP 取代 FID）。
const THRESHOLDS = {
  LCP: { good: 2500, ni: 4000 },
  CLS: { good: 0.1, ni: 0.25 },
  INP: { good: 200, ni: 500 },
  FCP: { good: 1800, ni: 3000 },
  TTFB: { good: 800, ni: 1800 },
};

// 按官方阈值给指标评分：good / needs-improvement / poor；非白名单/非有限值 → unknown。
export function rateWebVital(metric, value) {
  const t = THRESHOLDS[metric];
  if (!t) return "unknown";
  const v = Number(value);
  if (!Number.isFinite(v)) return "unknown";
  if (v <= t.good) return "good";
  if (v <= t.ni) return "needs-improvement";
  return "poor";
}

// 校验 + 归一化一条 CWV 上报（端点用，纯函数 + 可单测，绝不抛错）：
//   - metric 必须在 ALLOWED_METRICS（非白名单 → invalid_metric）；
//   - value 必须有限数（数字或纯数字字符串；非数/null/空 → invalid_value）；
//   - 可选 navigationType / didTransition / ua / path（截断防滥用 + 防超大体）。
// 返回 { ok:true, record } / { ok:false, error }；record 只含脱敏可聚合字段。
export function buildWebVitalsRecord(body = {}, opts = {}) {
  const metric = body && body.metric;
  if (typeof metric !== "string" || !ALLOWED_METRICS.has(metric)) {
    return { ok: false, error: "invalid_metric" };
  }
  const rawValue = body.value;
  let value;
  if (typeof rawValue === "number") value = rawValue;
  else if (typeof rawValue === "string" && rawValue.trim() !== "" && Number.isFinite(Number(rawValue))) {
    value = Number(rawValue);
  } else {
    return { ok: false, error: "invalid_value" };
  }
  if (!Number.isFinite(value)) return { ok: false, error: "invalid_value" };

  const navType =
    typeof body.navigationType === "string" ? body.navigationType.slice(0, 40) : "";
  const ua = typeof body.ua === "string" ? body.ua.slice(0, 400) : "";
  const path = typeof body.path === "string" ? body.path.slice(0, 200) : "";
  const record = {
    type: "web_vital",
    metric,
    value,
    rating: rateWebVital(metric, value),
    navigationType: navType,
    didTransition: body.didTransition === true,
    ua,
    path,
    at: typeof opts.now === "function" ? opts.now() : new Date().toISOString(),
    source: opts.source || "api",
  };
  return { ok: true, record };
}

export default buildWebVitalsRecord;