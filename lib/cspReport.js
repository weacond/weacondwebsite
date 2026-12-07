// lib/cspReport.js — CSP 违规报告解析核心（纯函数，零依赖，SSR/Edge 安全）
//
// 背景（§0{ffff}，DEV_HANDOVER §5/§9.3 的 CSP 转正路径第一步）：
//   next.config.js 已设 Content-Security-Policy-Report-Only 基线（零破坏、只记录不拦截），
//   但此前【无报告端点】——违规只进浏览器控制台，服务端收不到，观察期无从谈起。
//   本模块为 /api/csp-report.js 提供纯核心：把浏览器上报的违规报告解析/归一化成
//   可入日志的白名单字段记录（logStructured 落 Cloudflare Logs，evt=csp_violation）。
//
// 兼容两种线上格式（端点按形态自动识别，不严格依赖 content-type）：
//   1) 传统 report-uri（application/csp-report）：{ "csp-report": { ...违规字段... } }
//      —— Chromium + WebKit(Safari) 支持 report-uri；Firefox 两种机制都不支持。
//   2) Reporting API（application/reports+json）：[{ "type":"cspl", "body":{...} }, ...]
//      —— 仅 Chromium 支持 report-to；因 report-uri 已覆盖 Chromium+WebKit，
//      next.config.js 刻意只接 report-uri（最小变更），此处宽容解析 reports+json 以防未来接入。
//
// 字段取舍（诚实 + 最小化原则，对齐 errors.js/webVitals.js 的日志哲学）：
//   - 保留：document-uri / violated-directive / blocked-uri / effective-directive /
//     original-policy / disposition —— 观察期调策略所需的最小集合
//     （original-policy 尤其关键：它告诉你触发的是哪份策略文本）。
//   - 丢弃：script-sample（可能含页面内容，体积大且对收紧 unsafe-inline 无增量信息）、
//     referrer（潜在 PII、噪音）。
//   - 所有字符串截断（防日志膨胀/超大体），单请求报告数设上限（防刷屏）。
//   - 绝不抛错：任何非法输入 → { ok:false, error }，由端点回 422（不回显请求内容）。

// 截断上限（字符）：URI 类 500、指令类 200、策略全文 2000、处置 20。
export const LIMITS = {
  uri: 500,
  directive: 200,
  policy: 2000,
  disposition: 20,
};

// 单请求最多落日志的报告数（浏览器批量上报封顶；超出计入 dropped，不静默装没收到）。
export const MAX_REPORTS_PER_REQUEST = 20;

// 传统/Reporting API 的违规字段都用连字符键名（W3C 报告规范原文）；归一化成 camelCase。
const FIELD_MAP = [
  ["document-uri", "documentURI", "uri"],
  ["violated-directive", "violatedDirective", "directive"],
  ["blocked-uri", "blockedURI", "uri"],
  ["effective-directive", "effectiveDirective", "directive"],
  ["original-policy", "originalPolicy", "policy"],
  ["disposition", "disposition", "disposition"],
];

function truncate(s, n) {
  if (typeof s !== "string") return "";
  return s.length > n ? s.slice(0, n) + "…(truncated)" : s;
}

// 归一化单条违规对象（连字符键 → camelCase + 截断）。
// 有效性判定：violated-directive / blocked-uri / document-uri 至少一个非空字符串，
// 否则视为非法条目（返回 null，由调用方计入 dropped——绝不臆造字段）。
export function normalizeCspViolation(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const rec = {};
  let hasKeyField = false;
  for (const [src, dst, kind] of FIELD_MAP) {
    const v = raw[src];
    if (typeof v === "string" && v.trim()) {
      rec[dst] = truncate(v.trim(), LIMITS[kind]);
      if (src !== "original-policy" && src !== "disposition") hasKeyField = true;
    }
  }
  if (!hasKeyField) return null;
  return rec;
}

// 解析整个请求体 → { ok:true, reports:[...], dropped:n } / { ok:false, error:"invalid_report" }。
// dropped = 收到但未落日志的条目数（超限 + 单条非法），诚实上报给端点记日志。
export function parseCspReports(body, opts = {}) {
  const max = Number.isInteger(opts.maxReports) && opts.maxReports > 0
    ? opts.maxReports
    : MAX_REPORTS_PER_REQUEST;

  // 拆出候选违规对象列表（两种线上格式 + 宽容形态）
  const candidates = [];
  if (Array.isArray(body)) {
    // Reporting API：[{type:"cspl", body:{...}}, ...]；也宽容接受裸违规对象/内嵌 csp-report
    for (const item of body) {
      if (!item || typeof item !== "object") continue;
      if (item.type === "cspl" && item.body && typeof item.body === "object") {
        candidates.push(item.body);
      } else if (item["csp-report"] && typeof item["csp-report"] === "object") {
        candidates.push(item["csp-report"]);
      } else {
        candidates.push(item);
      }
    }
  } else if (body && typeof body === "object" && body["csp-report"] && typeof body["csp-report"] === "object") {
    // 传统 report-uri：{ "csp-report": {...} }
    candidates.push(body["csp-report"]);
  }

  if (candidates.length === 0) return { ok: false, error: "invalid_report" };

  const reports = [];
  let dropped = 0;
  for (const raw of candidates) {
    if (reports.length >= max) {
      dropped++;
      continue;
    }
    const rec = normalizeCspViolation(raw);
    if (rec) reports.push(rec);
    else dropped++;
  }
  if (reports.length === 0) return { ok: false, error: "invalid_report" };
  return { ok: true, reports, dropped };
}