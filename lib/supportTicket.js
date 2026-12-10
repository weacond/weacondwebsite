// lib/supportTicket.js — 客服工单纯核心（可单测，零 I/O）。
//
// Phase 1 MVP「客服工单」用户侧：本模块只做【校验 + 归一化 + i18n】，
// 真正的落库由路由 pages/api/support.js 完成（单一事实源，避免漂移）。
// 设计对齐 lib/privacyRequest.js：纯函数核心 + 可注入（meta.id/ts）以便确定性测试。
//
// 类别对齐 /contact 页问题类型（product/billing/data/bug/partnership/other）；
// 状态机与 DSR 同构（open→in_progress→resolved，见 lib/supportConsole.js）。

export const TICKET_CATEGORIES = ["product", "billing", "data", "bug", "partnership", "other"];

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const MAX_SUBJECT = 200; // 主题上限，防超大负载
export const MAX_MESSAGE = 4000; // 详情上限

// 校验 + 归一化一条工单输入。返回 { ok, category?, email?, subject?, message?, error? }。
// 绝不抛：任何非法输入都归一为 { ok:false, error }。
export function normalizeSupportTicket(input) {
  const raw = input && typeof input === "object" ? input : {};
  const category = String(raw.category || "").trim().toLowerCase();
  if (!TICKET_CATEGORIES.includes(category)) return { ok: false, error: "invalid_category" };
  const email = String(raw.email || "").trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return { ok: false, error: "invalid_email" };
  const subject = String(raw.subject || "").trim();
  if (!subject) return { ok: false, error: "invalid_subject" };
  const message = String(raw.message || "").trim().slice(0, MAX_MESSAGE);
  return { ok: true, category, email, subject: subject.slice(0, MAX_SUBJECT), message };
}

// 构造一条结构化工单记录（用于日志 / 关联；只含必要字段）。
// meta.id / meta.ts 可注入（测试确定性）；缺省用现值。
export function buildSupportTicket(input, meta = {}) {
  const n = normalizeSupportTicket(input);
  if (!n.ok) return n;
  return {
    ok: true,
    id: meta.id || "tkt-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
    category: n.category,
    email: n.email,
    subject: n.subject,
    message: n.message || "",
    ts: meta.ts || new Date().toISOString(),
    source: meta.source || "form",
  };
}

// 是否合法工单类别（供 UI 校验）
export function isTicketCategory(c) {
  return TICKET_CATEGORIES.includes(String(c || "").trim().toLowerCase());
}

// 表单 i18n（zh/en）——单一事实源，页面与测试共用。
// 注意：本文件在 lib/（scripts/auditHardcodedCjk.mjs 只扫 pages/+components/），
// 字典集中于此 = 页面文件零 CJK，EN 模式泄漏由 i18nEn.spec 双重兜底。
export const SUPPORT_TICKET_I18N = {
  zh: {
    title: "客服工单",
    subtitle:
      "联系 Weacond 客服：产品问题、支付账单、数据错误、Bug 报告。SLA：ProQuant ≤5 分钟，普通 ≤2 小时，退款 ≤24 小时。",
    intro: "提交工单获得编号；登录后可随时回来查看处理进度。",
    categoryLabel: "问题类型",
    categoryPrompt: "请选择…",
    emailLabel: "联系邮箱",
    emailPlaceholder: "you@example.com",
    subjectLabel: "主题",
    subjectPlaceholder: "一句话描述你的问题",
    messageLabel: "详情",
    messagePlaceholder: "尽可能具体地描述问题（页面、操作步骤、期望结果…），便于我们快速定位。",
    categories: {
      product: "产品问题",
      billing: "支付/账单",
      data: "数据错误",
      bug: "Bug 报告",
      partnership: "合作/企业",
      other: "其他",
    },
    submit: "提交工单",
    submitting: "提交中…",
    success: "已收到你的工单，编号 {id}——我们会按 SLA 尽快处理。",
    successDemo:
      "演示模式：工单未写入工单系统（仅记录服务端日志台账）。紧急问题请直接邮件 weacond@gmail.com。",
    another: "再提交一个",
    errors: {
      invalid_category: "请选择问题类型。",
      invalid_email: "请输入有效的邮箱地址。",
      invalid_subject: "请填写主题。",
      rate_limited: "提交过于频繁，请 1 分钟后再试。",
      generic: "提交失败，请稍后重试，或改用邮箱与我们联系。",
    },
    myTickets: "我的工单",
    loading: "加载中…",
    refresh: "刷新",
    loginRequired: "登录后查看你的工单与处理进度。",
    loginLink: "去登录",
    empty: "还没有工单。",
    devNote: "演示模式：未配置 Supabase，工单列表暂不可用（提交仍会记录日志台账）。",
    statusLabels: { open: "待处理", in_progress: "处理中", resolved: "已解决" },
    ticketNo: "编号",
    resolutionNote: "处理备注",
  },
  en: {
    title: "Support Tickets",
    subtitle:
      "Contact Weacond support: product issues, billing, data errors, bug reports. SLA: ProQuant first response ≤5 min, standard ≤2 h, refunds ≤24 h.",
    intro: "Open a ticket to get a reference number; sign in anytime to check progress.",
    categoryLabel: "Issue type",
    categoryPrompt: "Select…",
    emailLabel: "Contact email",
    emailPlaceholder: "you@example.com",
    subjectLabel: "Subject",
    subjectPlaceholder: "Describe your issue in one sentence",
    messageLabel: "Details",
    messagePlaceholder:
      "Describe the issue as specifically as possible (page, steps, expected result…) so we can locate it faster.",
    categories: {
      product: "Product issue",
      billing: "Payment / Billing",
      data: "Data error",
      bug: "Bug report",
      partnership: "Partnership / Enterprise",
      other: "Other",
    },
    submit: "Submit ticket",
    submitting: "Submitting…",
    success: "We received your ticket ({id}) — we will handle it per our SLA.",
    successDemo:
      "Demo mode: the ticket was not persisted to the ticket system (logged server-side only). For urgent issues email weacond@gmail.com directly.",
    another: "Submit another",
    errors: {
      invalid_category: "Please select an issue type.",
      invalid_email: "Please enter a valid email address.",
      invalid_subject: "Please enter a subject.",
      rate_limited: "Too many submissions — please try again in 1 minute.",
      generic: "Submission failed. Please try again or email us instead.",
    },
    myTickets: "My tickets",
    loading: "Loading…",
    refresh: "Refresh",
    loginRequired: "Sign in to view your tickets and progress.",
    loginLink: "Sign in",
    empty: "No tickets yet.",
    devNote:
      "Demo mode: Supabase is not configured — the ticket list is unavailable (submissions are still logged server-side).",
    statusLabels: { open: "Open", in_progress: "In progress", resolved: "Resolved" },
    ticketNo: "Ref",
    resolutionNote: "Resolution note",
  },
};

// 取某语言文案，未知语言回退 zh（与全站 i18n 一致）。
export function supportTicketText(lang) {
  return SUPPORT_TICKET_I18N[lang === "en" ? "en" : "zh"];
}