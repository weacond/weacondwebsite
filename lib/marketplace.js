// lib/marketplace.js — 策略市场 / 创作者生态 纯逻辑（手册 §8 创作者生态与分成）
//
// 纯函数、SSR/Edge 安全、可单测；无网络、无 Supabase（数据接入由调用方决定，可 graceful 降级）。
// 单一事实源：分润比例、审核状态机、结算周期、抄袭阈值、上架准入都集中在此，
// 便于产品后台 A/B 调整并写进合规说明。
//
// 设计取向：
//   · 分润用「整数美分 + 余数归平台」，保证 平台+创作者+推广者 之和恒等于总额，分不丢钱。
//   · 审核状态机白名单转移，违规/投诉可下线、整改可重提（平台保留仲裁权）。
//   · 上架准入：必须带风险等级 + 回测假设清单 + 回测样本数（反「裸策略」上架）。

// ── 分润（默认 平台/创作者/推广者 = 50/30/20；阶梯激励锁创作者留存）──
export const REVENUE_SPLIT = { platform: 0.5, creator: 0.3, promoter: 0.2 };

// 阶梯：创作者累计销售越多，分成越高。按 minSales 升序。
export const CREATOR_TIERS = [
  { minSales: 0, platform: 0.5, creator: 0.3, promoter: 0.2, label: "starter" },
  { minSales: 50, platform: 0.45, creator: 0.35, promoter: 0.2, label: "growing" },
  { minSales: 200, platform: 0.4, creator: 0.4, promoter: 0.2, label: "top" },
];

// 取某累计销售档对应的分润比例（取满足 minSales 的最高档）。
export function splitForTier(salesTier = 0) {
  const n = Math.trunc(Number(salesTier)) || 0;
  const t =
    [...CREATOR_TIERS]
      .filter((x) => n >= Number(x.minSales))
      .sort((a, b) => a.minSales - b.minSales)
      .pop() || CREATOR_TIERS[0];
  return { platform: t.platform, creator: t.creator, promoter: t.promoter, label: t.label };
}

// 计算分润金额（整数美分）。amountCents 为整数分；非法/负 → null。
// 余数归平台，保证三者之和恒等于总额。
export function computeSplit(amountCents, opts = {}) {
  const cents = Math.trunc(Number(amountCents));
  if (!Number.isFinite(cents) || cents < 0) return null;
  const s = splitForTier(opts.salesTier);
  const creatorCents = Math.round(cents * s.creator);
  const promoterCents = Math.round(cents * s.promoter);
  const platformCents = cents - creatorCents - promoterCents; // 余数归平台
  return {
    totalCents: cents,
    platformCents,
    creatorCents,
    promoterCents,
    tier: s.label,
    ratios: { platform: s.platform, creator: s.creator, promoter: s.promoter },
  };
}

// ── 审核状态机（上架 / 审核 / 分润结算前的合规闸门）──
export const REVIEW_STATES = ["submitted", "pending", "approved", "rejected", "offlined"];

const REVIEW_TRANSITIONS = {
  submitted: ["pending", "rejected"],
  pending: ["approved", "rejected", "offlined"],
  approved: ["offlined"], // 违规/投诉可下线（平台保留仲裁权）
  rejected: ["submitted"], // 整改后重提
  offlined: ["submitted"], // 整改后重提
};

export function canTransition(from, to) {
  return Array.isArray(REVIEW_TRANSITIONS[from]) && REVIEW_TRANSITIONS[from].includes(to);
}

export function transitionReview(state, to) {
  const cur = REVIEW_STATES.includes(state) ? state : "submitted";
  if (cur === to) return { ok: true, state: cur, changed: false };
  if (canTransition(cur, to)) return { ok: true, state: to, changed: true };
  return { ok: false, state: cur, reason: `illegal_transition:${cur}->${to}` };
}

// ── 结算（月结 T+30）──
export const SETTLEMENT_CYCLE_DAYS = 30;

export function settlementDueAt(submittedAt, cycleDays = SETTLEMENT_CYCLE_DAYS) {
  const t = new Date(submittedAt);
  if (Number.isNaN(t.getTime())) return null;
  return new Date(t.getTime() + Number(cycleDays) * 86400000).toISOString();
}

// ── 抄袭 / 质量闸门 ──
// 相似度 ≥ 阈值 → 标记（high 进人审仲裁；review 待人审）；不自动拒，保留人工仲裁权。
export const PLAGIARISM_THRESHOLD = 0.85;
export const PLAGIARISM_REVIEW = 0.6;

export function plagiarismFlag(similarity) {
  const s = Number(similarity);
  if (!Number.isFinite(s)) return { flagged: false, level: "unknown" };
  if (s >= PLAGIARISM_THRESHOLD) return { flagged: true, level: "high" };
  if (s >= PLAGIARISM_REVIEW) return { flagged: true, level: "review" };
  return { flagged: false, level: "ok" };
}

// ── 上架准入：必须带风险等级 + 回测假设清单 + 回测样本数 ──
export const RISK_LEVELS = ["low", "medium", "high", "very-high"];

function listingGaps(meta) {
  const gaps = [];
  if (!RISK_LEVELS.includes(meta.riskLevel)) gaps.push("missing_riskLevel");
  if (!(Array.isArray(meta.assumptions) && meta.assumptions.length > 0)) gaps.push("missing_assumptions");
  if (!(Number(meta.trades) > 0)) gaps.push("missing_backtest_sample");
  return gaps;
}

// 上架准入判定；{ eligible, gaps }。gaps 非空 = 不可上架。
export function isEligibleForListing(meta = {}) {
  const gaps = listingGaps(meta || {});
  return { eligible: gaps.length === 0, gaps };
}
