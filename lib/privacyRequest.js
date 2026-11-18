// lib/privacyRequest.js — 数据主体请求（DSR）纯核心（可单测，零 I/O）。
//
// GDPR/CCPA：用户可请求 访问/更正/删除/导出/撤回同意。本模块只做【校验 + 归一化 + i18n】，
// 真正的落库 / 转发由路由 pages/api/privacy-request.js 完成（单一事实源，避免漂移）。
// 设计对齐 lib/cookieConsent.js：纯函数核心 + 薄封装 + 可注入（meta.id/ts）以便确定性测试。

// 与 lib/legalContent.js「6. 用户权利」一致的五类数据主体请求
export const DSR_TYPES = ["access", "correct", "delete", "export", "withdraw"];

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const MAX_MESSAGE = 2000; // 补充说明上限，防超大负载

// 校验 + 归一化一条 DSR 输入。返回 { ok, type?, email?, message?, error? }。
// 绝不抛：任何非法输入都归一为 { ok:false, error }。
export function normalizePrivacyRequest(input) {
  const raw = input && typeof input === "object" ? input : {};
  const type = String(raw.type || "").trim().toLowerCase();
  if (!DSR_TYPES.includes(type)) return { ok: false, error: "invalid_type" };
  const email = String(raw.email || "").trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return { ok: false, error: "invalid_email" };
  const message = String(raw.message || "").trim().slice(0, MAX_MESSAGE);
  return { ok: true, type, email, message };
}

// 构造一条结构化 DSR 记录（用于日志 / 转发；只含必要字段，无额外 PII）。
// meta.id / meta.ts 可注入（测试确定性）；缺省用现值。
export function buildPrivacyRequest(input, meta = {}) {
  const n = normalizePrivacyRequest(input);
  if (!n.ok) return n;
  return {
    ok: true,
    id: meta.id || "dsr-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
    type: n.type,
    email: n.email,
    message: n.message || "",
    ts: meta.ts || new Date().toISOString(),
    source: meta.source || "form",
  };
}

// 是否合法 DSR 类型（供 UI 校验）
export function isDsrType(type) {
  return DSR_TYPES.includes(String(type || "").trim().toLowerCase());
}

// 表单 i18n（zh/en）——单一事实源，组件与测试共用。
export const DSR_I18N = {
  zh: {
    title: "行使您的数据权利",
    intro:
      "您可请求访问、更正、删除或导出您的个人数据，或撤回此前同意。提交后我们将在 30 天内处理；亦可发送邮件至联系邮箱。",
    typeLabel: "请求类型",
    types: {
      access: "访问我的数据",
      correct: "更正我的数据",
      delete: "删除我的数据",
      export: "导出我的数据",
      withdraw: "撤回我的同意",
    },
    emailLabel: "联系邮箱",
    emailPlaceholder: "you@example.com",
    messageLabel: "补充说明（可选）",
    messagePlaceholder: "简要说明您的请求，便于我们定位与处理…",
    submit: "提交请求",
    submitting: "提交中…",
    success: "已收到您的请求，我们将在 30 天内处理。",
    error: "提交失败，请稍后重试，或改用邮箱与我们联系。",
  },
  en: {
    title: "Exercise Your Data Rights",
    intro:
      "You may request access, correction, deletion, or export of your personal data, or withdraw a prior consent. We act within 30 days; you may also email us.",
    typeLabel: "Request type",
    types: {
      access: "Access my data",
      correct: "Correct my data",
      delete: "Delete my data",
      export: "Export my data",
      withdraw: "Withdraw my consent",
    },
    emailLabel: "Contact email",
    emailPlaceholder: "you@example.com",
    messageLabel: "Additional details (optional)",
    messagePlaceholder: "Briefly describe your request so we can locate and act on it…",
    submit: "Submit request",
    submitting: "Submitting…",
    success: "We received your request and will act within 30 days.",
    error: "Submission failed. Please try again or email us instead.",
  },
};

// 取某语言文案，未知语言回退 zh（与全站 i18n 一致）。
export function dsrText(lang) {
  return DSR_I18N[lang === "en" ? "en" : "zh"];
}
