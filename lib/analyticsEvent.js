// lib/analyticsEvent.js — 漏斗事件校验/归一化核心(纯函数,§0u,SSR/Edge 安全)
//
// 供 /api/events.js 校验浏览器上报的漏斗事件;单一事实源 = lib/analytics.js 的 ALLOWED_EVENTS。
// 设计:纯函数、零依赖、可注入时钟、绝不抛错(返回 { ok, record } / { ok:false, error })。
// 隐私(防御纵深,客户端本就不该传 PII,但服务端再验一层):
//   ① 白名单:type 必须在 ALLOWED_EVENTS(非白名单 → invalid_event_type)。
//   ② 形状:事件字段须为原始值(拒绝嵌套对象/数组/函数 → invalid_shape,防藏 PII + 防超大体)。
//   ③ PII denylist:键名命中(email/phone/token…)或任意字符串值像邮箱 → contains_pii。
// 归一化:服务端重打时间戳(客户端 ts 不可信),url 截断防滥用;record 只含脱敏可聚合字段。
import { isAllowedEvent } from "./analytics.js";

// PII 键名 denylist(小写子串匹配,防御纵深)。
const PII_KEY_RE = /email|phone|passport|ssn|password|passwd|secret|token|credit|bank|address|geoloc|birth/i;
// 邮箱样值(防御纵深:任何字符串字段命中即拒)。
const EMAIL_VALUE_RE = /[^\s@]+@[^\s@]+\.[^\s@]+/;

// 递归 PII 检测:键名命中 denylist,或任意字符串值像邮箱 → false。
export function isPiiFree(value) {
  if (value === null || typeof value === "number" || typeof value === "boolean") return true;
  if (typeof value === "string") return !EMAIL_VALUE_RE.test(value);
  if (Array.isArray(value)) return value.every((x) => isPiiFree(x));
  if (typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (PII_KEY_RE.test(k)) return false;
      if (!isPiiFree(v)) return false;
    }
    return true;
  }
  return false; // function/symbol/bigint/undefined 等非原始 → 视为不可聚合
}

/**
 * 校验 + 归一化一条漏斗事件(端点用,纯函数 + 可单测,绝不抛错)。
 * @param {object} [body] 客户端上报 { event:{ type, ...props }, url?, ua?, ts? }
 * @param {object} [opts] { source?, now?:()=>number }
 * @returns {{ok:true,record:object}|{ok:false,error:string}}
 */
export function buildAnalyticsEvent(body = {}, opts = {}) {
  if (!body || typeof body !== "object") return { ok: false, error: "invalid_body" };
  const ev = body.event;
  if (!ev || typeof ev !== "object") return { ok: false, error: "invalid_event" };
  const type = ev.type;
  if (typeof type !== "string" || !isAllowedEvent(type)) {
    return { ok: false, error: "invalid_event_type" };
  }
  // 形状:事件字段须为原始值(拒绝嵌套/函数,防藏 PII + 防滥用)
  for (const [k, v] of Object.entries(ev)) {
    if (k === "type") continue;
    if (v === null) continue;
    if (typeof v !== "string" && typeof v !== "number" && typeof v !== "boolean") {
      return { ok: false, error: "invalid_shape" };
    }
  }
  // PII 防御(键名 denylist + 邮箱样值)
  if (!isPiiFree(ev)) return { ok: false, error: "contains_pii" };

  const ts = typeof opts.now === "function" ? opts.now() : Date.now();
  const url = typeof body.url === "string" ? body.url.slice(0, 512) : "";
  const record = {
    type,
    ts,
    url,
    source: typeof opts.source === "string" ? opts.source : "api",
  };
  // 携带原始 props(已 PII-free + 已形状校验);跳过 type/ts/locale(ts 由服务端重打)
  for (const [k, v] of Object.entries(ev)) {
    if (k === "type" || k === "ts" || k === "locale") continue;
    record[k] = v;
  }
  return { ok: true, record };
}