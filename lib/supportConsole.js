// lib/supportConsole.js — 客服工单审核台纯核心（可单测，零 I/O）
//
// 背景：lib/supportTicket.js 负责用户侧工单的校验/归一化；本模块负责**后台处理侧**——
// 把落库的 support_tickets 行映射为审核视图、驱动 open→in_progress→resolved 状态机。
// 设计对齐 lib/privacyConsole.js：纯函数核心 + 薄路由封装，保证单一事实源、可确定性单测。
//
// 不变量：
//   - 状态机 fail-closed：非法转移绝不静默改状态，回 { ok:false, error:"illegal_transition" }；
//   - 脱敏默认开：列表默认 maskEmail（复用 lib/privacyConsole.js，不重复实现），处理动作才需完整 email；
//   - 绝不抛：任何非法输入归一为安全返回。

// 与 lib/supportTicket.js TICKET_CATEGORIES 一致的类别（单一事实源：re-export 避免漂移）
export { TICKET_CATEGORIES } from "./supportTicket.js";
import { TICKET_CATEGORIES } from "./supportTicket.js";
// email 脱敏复用 DSR 审核台的实现（a***@example.com），避免两份漂移
import { maskEmail } from "./privacyConsole.js";
export { maskEmail };

// 工单处理状态机（与 DSR 同构：开放→处理中→已解决；人工闸门）
export const TICKET_STATUSES = ["open", "in_progress", "resolved"];

// 转移表：open→in_progress/resolved；in_progress→resolved；resolved 为终态（无出边）。
// 单向、无自环、resolved 终态——杜绝「已解决又回退 open」这类状态回潮。
const TRANSITIONS = {
  open: ["in_progress", "resolved"],
  in_progress: ["resolved"],
  resolved: [],
};

// 归一化为合法状态；非字符串/空/未知 → null（fail-closed，绝不猜测）
export function normalizeTicketStatus(s) {
  const t = String(s == null ? "" : s).trim().toLowerCase();
  return TICKET_STATUSES.includes(t) ? t : null;
}

// 是否合法工单状态
export function isTicketStatus(s) {
  return normalizeTicketStatus(s) !== null;
}

// 某状态允许的目标集合（UI 据此渲染动作按钮，杜绝给出非法转移）
export function allowedTicketTransitions(current) {
  const cur = normalizeTicketStatus(current) || "open";
  return TRANSITIONS[cur] || [];
}

// 校验一次状态转移合法（纯校验，不落库）。返回 { ok, from?, to?, error? }
export function transitionTicket(current, to) {
  const from = normalizeTicketStatus(current) || "open";
  const target = normalizeTicketStatus(to);
  if (!target) return { ok: false, error: "invalid_status", to: to == null ? "" : String(to) };
  if (!allowedTicketTransitions(from).includes(target)) {
    return { ok: false, error: "illegal_transition", from, to: target };
  }
  return { ok: true, from, to: target };
}

// 把一批 support_tickets 行映射为审核视图。
// 纯函数、绝不抛、确定性（无 Date/network）。opts:
//   status?:   按状态过滤（'open' 默认；传 'all' 不过滤）
//   category?: 按类别过滤（非法类别忽略过滤）
//   limit?:    截断条数（默认 500）
//   mask?:     是否脱敏 email（默认 true；处理动作另走 transition 用完整 email）
// 返回 { ok, items, total, filtered, masked, status, category }
export function listSupportTickets(rows, opts = {}) {
  const raw = Array.isArray(rows) ? rows : [];
  const statusFilter = opts.status === "all" ? null : normalizeTicketStatus(opts.status) || "open";
  const categoryFilter = opts.category
    ? String(opts.category).trim().toLowerCase()
    : null;
  const mask = opts.mask !== false; // 默认脱敏
  const limit = Number.isFinite(opts.limit) ? Math.max(0, Math.floor(opts.limit)) : 500;

  let items = raw
    .filter((r) => r && typeof r === "object")
    .map((r) => ({
      id: String(r.id || "").trim(),
      category: String(r.category || "").trim().toLowerCase(),
      email: mask ? maskEmail(r.email) : String(r.email == null ? "" : r.email).trim(),
      subject: r.subject ? String(r.subject) : "",
      message: r.message ? String(r.message) : "",
      status: normalizeTicketStatus(r.status) || "open", // 旧行/异常状态归一为 open
      source: r.source ? String(r.source) : "form",
      handledAt: r.handled_at || r.handledAt || null,
      handlerEmail: r.handler_email || r.handlerEmail || null,
      resolutionNote: r.resolution_note || r.resolutionNote || null,
      createdAt: r.created_at || r.createdAt || null,
    }));

  if (statusFilter) items = items.filter((i) => i.status === statusFilter);
  if (categoryFilter && TICKET_CATEGORIES.includes(categoryFilter)) {
    items = items.filter((i) => i.category === categoryFilter);
  }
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
    category: categoryFilter || "all",
  };
}

// 后台控制台 i18n（zh/en）——单一事实源，组件与测试共用。
export const SUPPORT_CONSOLE_I18N = {
  zh: {
    title: "客服工单",
    sub: "用户提交的产品/账单/数据/Bug 工单。SLA：ProQuant ≤5 分钟，普通 ≤2 小时，退款 ≤24 小时。",
    filter: "按状态",
    categoryFilter: "按类别",
    all: "全部",
    open: "待处理",
    in_progress: "处理中",
    resolved: "已解决",
    refresh: "刷新",
    notReviewer: "你不是审核员。需把你的邮箱加入 ADMIN_EMAILS 白名单。",
    loading: "加载中…",
    empty: "没有匹配的工单。",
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
    title: "Support Tickets",
    sub: "User-submitted product / billing / data / bug tickets. SLA: ProQuant ≤5 min, standard ≤2 h, refunds ≤24 h.",
    filter: "Filter",
    categoryFilter: "Category",
    all: "All",
    open: "Open",
    in_progress: "In progress",
    resolved: "Resolved",
    refresh: "Refresh",
    notReviewer: "You are not a reviewer. Add your email to the ADMIN_EMAILS whitelist.",
    loading: "Loading…",
    empty: "No matching tickets.",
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
export function supportConsoleText(lang) {
  return SUPPORT_CONSOLE_I18N[lang === "en" ? "en" : "zh"];
}