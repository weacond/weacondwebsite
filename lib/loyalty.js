// lib/loyalty.js — 漏斗后留存邮件（手册 §7 第 7 天「回访 + NPS + 忠诚奖励」/ §10 NPS·CSAT）
//
// 背景：lib/onboarding.js 的 7 日漏斗止于 Day6「转化/订阅」；手册 7 天序列的最后一环
//   是 Day7「回访：NPS 调查 + 感谢 + 忠诚奖励」。这是漏斗*之后*的留存动作，故独立成模块、
//   不改动既有 7 日漏斗（避免破坏 onboarding 既有断言）。
//
// 设计：纯函数、双语、SSR/Edge 安全、可单测。复用 lib/email.js 的 htmlEscape（单一转义源）。
// 心理学：感谢（关系感）→ NPS 邀请（参与感/被听见）→ 忠诚奖励（确定性回报，锁留存）。

import { htmlEscape } from "./email.js";

// 默认忠诚奖励（双语）：续订 2 个月免费 / 折扣码。可经 opts.reward 覆盖。
export const LOYALTY_REWARD = {
  zh: "为感谢本周同行，续订任意付费档即享「2 个月免费」（结账时自动应用）。",
  en: "Thanks for the week — renewing any paid plan now gets you 2 months free (auto-applied at checkout).",
};

// ── NPS 评分（§10 KPI：NPS / CSAT）──
// 经典 NPS：9–10=推荐者(promoter)、7–8=被动(passive)、0–6=贬损(detractor)。
export function classifyNps(score) {
  const n = Math.trunc(Number(score));
  if (!Number.isFinite(n) || n < 0 || n > 10) return "invalid";
  if (n >= 9) return "promoter";
  if (n >= 7) return "passive";
  return "detractor";
}

// 由一组 0–10 打分算 NPS 值：(推荐者% − 贬损者%)，范围 [−100, 100]。
export function npsScore(scores = []) {
  const list = Array.isArray(scores) ? scores : [];
  const valid = list
    .map((s) => Math.trunc(Number(s)))
    .filter((n) => Number.isFinite(n) && n >= 0 && n <= 10);
  if (valid.length === 0) return null;
  const promoters = valid.filter((n) => n >= 9).length;
  const detractors = valid.filter((n) => n <= 6).length;
  return Math.round(((promoters - detractors) / valid.length) * 100);
}

// ── 漏斗后留存邮件 ──
// 契约：buildLoyaltyEmail({name, plan, lang, reward, npsUrl}) →
//   { subject, text, html, contentType, template:"loyalty", reward }
const zhMeta = {
  hi: "你好！",
  hiName: "你好，{n}！",
  title: "谢谢你陪 Weacond 走了一周",
  planFree: "（当前：免费档）",
  planOther: "（当前：{p} 档）",
  body: [
    "这一周你用 Weacond 看了信号、跑了回测、读了风险——这本身就是好投资人的习惯。",
    "",
    "想请你做一件小事（10 秒）：",
    "· 给 Weacond 打个 0–10 分：你有多大可能把它推荐给同行？",
    "· 你的回答会直接决定我们接下来做什么（不是问卷走过场）。",
    "",
    "作为感谢：{reward}",
  ],
  npsCta: "打分（10 秒）→ {url}",
  npsCtaDefault: "打分（10 秒）→ /nps",
  disclaimer: "教育性参考，非投资建议；所有数字为示意。",
};
const enMeta = {
  hi: "Hi!",
  hiName: "Hi {n}!",
  title: "Thanks for a week with Weacond",
  planFree: "(current: Free plan)",
  planOther: "(current: {p} plan)",
  body: [
    "This week you read signals, ran backtests, and checked risk — that's already how good investors think.",
    "",
    "One small ask (10 seconds):",
    "· Rate Weacond 0–10: how likely are you to recommend it to a peer?",
    "· Your answer shapes what we build next (not a box-ticking survey).",
    "",
    "In return: {reward}",
  ],
  npsCta: "Rate us (10s) → {url}",
  npsCtaDefault: "Rate us (10s) → /nps",
  disclaimer: "Educational only, not investment advice; all figures illustrative.",
};

function simpleHtml(text) {
  return `<div style="font-family:-apple-system,sans-serif;white-space:pre-line">${htmlEscape(text)}</div>`;
}

export function buildLoyaltyEmail(opts = {}) {
  const lang = opts.lang === "en" ? "en" : "zh";
  const L = lang === "en" ? enMeta : zhMeta;
  const name = typeof opts.name === "string" ? opts.name.trim() : "";
  const plan = typeof opts.plan === "string" ? opts.plan.trim() : "free";
  const reward =
    typeof opts.reward === "string" && opts.reward.trim()
      ? opts.reward.trim()
      : LOYALTY_REWARD[lang];
  const npsUrl =
    typeof opts.npsUrl === "string" && opts.npsUrl.trim()
      ? opts.npsUrl.trim()
      : lang === "en"
      ? "/nps"
      : "/nps";

  const who = name ? L.hiName.replace("{n}", name) : L.hi;
  const planTag =
    plan && plan.toLowerCase() !== "free" ? L.planOther.replace("{p}", plan) : L.planFree;

  const body = L.body.map((line) => (line.includes("{reward}") ? line.replace("{reward}", reward) : line));
  const cta = L.npsCta.includes("{url}") ? L.npsCta.replace("{url}", npsUrl) : L.npsCtaDefault;

  const text = [
    who + " " + planTag,
    "",
    ...body,
    "",
    cta,
    L.disclaimer,
  ].join("\n");

  return {
    subject: L.title,
    text,
    html: simpleHtml(text),
    contentType: "text/plain",
    template: "loyalty",
    reward,
  };
}

// NPS 提交记录构造（端点用，纯函数 + 可单测）：校验 score 为 0–10 整数，归一化 + 截断，绝不抛错。
// 只接受「数字或纯数字字符串」；null/undefined/空串/非数/非整数/越界 → invalid_score（null 不强转为 0）。
// 返回 { ok, error?, record? }；record 只含脱敏字段（score/classification/lang/reason/at/source）。
export function buildNpsRecord(body = {}, opts = {}) {
  const rawScore = body && body.score;
  let raw;
  if (typeof rawScore === "number") raw = rawScore;
  else if (typeof rawScore === "string" && rawScore.trim() !== "" && Number.isFinite(Number(rawScore))) raw = Number(rawScore);
  else return { ok: false, error: "invalid_score" };
  if (!Number.isInteger(raw) || raw < 0 || raw > 10) return { ok: false, error: "invalid_score" };
  const lang = body.lang === "en" ? "en" : "zh";
  const reason =
    typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";
  const record = {
    type: "nps",
    score: raw,
    classification: classifyNps(raw),
    lang,
    reason,
    at: typeof opts.now === "function" ? opts.now() : new Date().toISOString(),
    source: opts.source || "api",
  };
  return { ok: true, record };
}

export default buildLoyaltyEmail;
