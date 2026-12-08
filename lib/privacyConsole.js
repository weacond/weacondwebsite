// lib/privacyConsole.js — 数据主体请求（DSR）审核台纯核心（可单测，零 I/O）
//
// 背景：lib/privacyRequest.js 负责用户侧 DSR 的校验/归一化；本模块负责**后台处理侧**——
// 把落库的 dsr_requests 行映射为审核视图、驱动 open→in_progress→resolved 状态机。
// 设计对齐 lib/marketplace.js：纯函数核心 + 薄路由封装，保证单一事实源、可确定性单测。
//
// 不变量：
//   - 状态机 fail-closed：非法转移绝不静默改状态，回 { ok:false, error:"illegal_transition" }；
//   - 脱敏可选：listDsrRequests 可脱敏 email（maskEmail），默认脱敏（console 列表默认只示部分邮箱），
//     处理动作（mark handled）才需完整 email，故 markDsr 不脱敏；
//   - 绝不抛：任何非法输入归一为安全返回。

// 与 lib/privacyRequest.js DSR_TYPES 一致的请求类型（单一事实源：从这里 re-export 避免漂移）
export { DSR_TYPES } from "./privacyRequest.js";
import { DSR_TYPES } from "./privacyRequest.js";

// DSR 处理状态机（人工闸门：开放→处理中→已解决）
export const DSR_STATUSES = ["open", "in_progress", "resolved"];

// 转移表：open→in_progress/resolved；in_progress→resolved；resolved 为终态（无出边）。
// 单向、无自环、resolved 终态——杜绝「已解决又回退 open」这类状态回潮。
const TRANSITIONS = {
  open: ["in_progress", "resolved"],
  in_progress: ["resolved"],
  resolved: [],
};

// 归一化为合法状态；非字符串/空/未知 → null（fail-closed，绝不猜测）
export function normalizeDsrStatus(s) {
  const t = String(s == null ? "" : s).trim().toLowerCase();
  return DSR_STATUSES.includes(t) ? t : null;
}

// 是否合法 DSR 状态
export function isDsrStatus(s) {
  return normalizeDsrStatus(s) !== null;
}

// 某状态允许的目标集合（UI 据此渲染动作按钮，杜绝给出非法转移）
export function allowedDsrTransitions(current) {
  const cur = normalizeDsrStatus(current) || "open";
  return TRANSITIONS[cur] || [];
}

// 校验一次状态转移合法（纯校验，不落库）。返回 { ok, from?, to?, error? }
export function transitionDsr(current, to) {
  const from = normalizeDsrStatus(current) || "open";
  const target = normalizeDsrStatus(to);
  if (!target) return { ok: false, error: "invalid_status", to: to == null ? "" : String(to) };
  if (!allowedDsrTransitions(from).includes(target)) {
    return { ok: false, error: "illegal_transition", from, to: target };
  }
  return { ok: true, from, to: target };
}

// email 脱敏：a***@example.com（保留域名，便于审核员辨识归属，不暴露本地部分）
// 空/非法 → "" ；绝不抛。
export function maskEmail(email) {
  const e = String(email == null ? "" : email).trim();
  const at = e.indexOf("@");
  if (at <= 0) return e.length ? "*" : "";
  const local = e.slice(0, at);
  const domain = e.slice(at + 1);
  const head = local.slice(0, 1);
  return head + "***@" + domain;
}

// 把一批 dsr_requests 行映射为审核视图。
// 纯函数、绝不抛、确定性（无 Date/network）。opts:
//   status?:  按状态过滤（'open' 默认；传 'all' 不过滤）
//   limit?:   截断条数
//   mask?:    是否脱敏 email（默认 true；列表默认脱敏，处理动作另走 markDsr 用完整 email）
//   types?:   按 DSR 类型过滤
// 返回 { ok, items, total, filtered, masked, status }
export function listDsrRequests(rows, opts = {}) {
  const raw = Array.isArray(rows) ? rows : [];
  const statusFilter = opts.status === "all" ? null : normalizeDsrStatus(opts.status) || "open";
  const typeFilter = opts.type ? String(opts.type).trim().toLowerCase() : null;
  const mask = opts.mask !== false; // 默认脱敏
  const limit = Number.isFinite(opts.limit) ? Math.max(0, Math.floor(opts.limit)) : 500;

  let items = raw
    .filter((r) => r && typeof r === "object")
    .map((r) => ({
      id: String(r.id || "").trim(),
      type: String(r.type || "").trim().toLowerCase(),
      email: mask ? maskEmail(r.email) : String(r.email == null ? "" : r.email).trim(),
      message: r.message ? String(r.message) : "",
      status: normalizeDsrStatus(r.status) || "open", // 旧行/异常状态归一为 open
      source: r.source ? String(r.source) : "form",
      handledAt: r.handled_at || r.handledAt || null,
      handlerEmail: r.handler_email || r.handlerEmail || null,
      resolutionNote: r.resolution_note || r.resolutionNote || null,
      createdAt: r.created_at || r.createdAt || null,
    }));

  const _beforeStatus = items.length;
  if (statusFilter) items = items.filter((i) => i.status === statusFilter);
  if (typeFilter && DSR_TYPES.includes(typeFilter)) items = items.filter((i) => i.type === typeFilter);
  // 稳定排序：最新在前（createdAt 缺失的排后）
  items.sort((a, b) => (b.createdAt ? String(b.createdAt) : "").localeCompare(a.createdAt ? String(a.createdAt) : ""));
  const filtered = items.length;
  if (limit >= 0 && items.length > limit) items = items.slice(0, limit);

  return {
    ok: true,
    items,
    total: raw.length,
    filtered,
    masked: mask,
    status: statusFilter || "all",
  };
}

// 后台控制台 i18n（zh/en）——单一事实源，组件与测试共用。
export const PRIVACY_CONSOLE_I18N = {
  zh: {
    title: "数据主体请求（DSR）",
    sub: "GDPR/CCPA：用户行使访问/更正/删除/导出/撤回同意。30 天内处理。",
    filter: "按状态",
    all: "全部",
    open: "待处理",
    in_progress: "处理中",
    resolved: "已解决",
    refresh: "刷新",
    notReviewer: "你不是审核员。需把你的邮箱加入 ADMIN_EMAILS 白名单。",
    loading: "加载中…",
    empty: "没有待处理的 DSR。",
    err: "操作失败，请重试。",
    done: "已更新",
    illegal: "非法转移",
    notePrompt: "处理备注（可空）：",
    markResolved: "标记已解决",
    markInProgress: "标记处理中",
    received: "收到",
    resolvedAt: "解决于",
    by: "处理人",
    note: "备注",
    noAction: "该状态无可执行操作",
    maskedEmail: "（已脱敏邮箱；处理时按完整邮箱定位）",
  },
  en: {
    title: "Data Subject Requests (DSR)",
    sub: "GDPR/CCPA: users exercise access / correct / delete / export / withdraw. Act within 30 days.",
    filter: "Filter",
    all: "All",
    open: "Open",
    in_progress: "In progress",
    resolved: "Resolved",
    refresh: "Refresh",
    notReviewer: "You are not a reviewer. Add your email to the ADMIN_EMAILS whitelist.",
    loading: "Loading…",
    empty: "No open DSRs.",
    err: "Action failed, please retry.",
    done: "Updated",
    illegal: "Illegal transition",
    notePrompt: "Resolution note (optional):",
    markResolved: "Mark resolved",
    markInProgress: "Mark in progress",
    received: "Received",
    resolvedAt: "Resolved at",
    by: "Handler",
    note: "Note",
    noAction: "No actions available for this state",
    maskedEmail: "(email masked; locate by full email when acting)",
  },
};

// 取某语言文案，未知语言回退 zh（与全站 i18n 一致）。
export function privacyConsoleText(lang) {
  return PRIVACY_CONSOLE_I18N[lang === "en" ? "en" : "zh"];
}