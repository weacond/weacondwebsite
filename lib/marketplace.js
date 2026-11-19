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

// ── 投稿构建（POST /api/marketplace 用）：内容校验 + 准入闸门 + 抄袭路由 → 完整记录 ──
// 纯函数：只校验内容、构造记录；creator_email 由端点经 resolveEmail 后并入（归属/安全分离，
// 本层绝不接触 cookie/token，可纯内存单测）。设计：
//   · 反「裸策略」：名称/分类/风险等级/假设清单/回测样本 缺一即拒（422，告知缺口）。
//   · 抄袭路由：相似度 ≥ PLAGIARISM_THRESHOLD(0.85) → status="pending"（进人审），否则 "submitted"。
//   · 记录列与 supabase/marketplace.sql 的 strategy_submissions 一一对应（除 creator_email/id/时间戳）。
export const SUBMISSION_NAME_MAX = 120;
export const SUBMISSION_CATEGORY_MAX = 40;
export const SUBMISSION_DESC_MAX = 2000;

// 取首个非空字符串（trim 后非空），否则 null
function asNonEmptyString(v) {
  if (typeof v !== "string") return null;
  const s = v.trim();
  return s.length ? s : null;
}

// 把任意 assumptions 输入归一为「非空字符串数组」（过滤空白/非字符串项）
function normalizeAssumptions(v) {
  if (!Array.isArray(v)) return [];
  return v
    .map((x) => (typeof x === "string" ? x.trim() : ""))
    .filter(Boolean);
}

// 回测样本数：优先 backtest.trades，回退 top-level trades；非有限数 → 0
function backtestTrades(body) {
  const bt = body && body.backtest;
  const raw = (bt && Number(bt.trades)) || Number(body.trades);
  const n = Math.trunc(raw);
  return Number.isFinite(n) ? n : 0;
}

// 回测指标 jsonb 净化：仅留有限数字 + 短字符串，避免存入超大/非序列化内容
function cleanBacktest(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
    else if (typeof v === "string" && v.trim() && v.length <= 200) out[k] = v.trim();
  }
  return out;
}

// 构造投稿记录；{ ok, record, status, gaps, plagiarism }；非法 → { ok:false, error }。
// 兼容 camelCase / snake_case 字段（表单与 API 皆可）。绝不抛（非对象输入安全返回 missing_*）。
export function buildStrategySubmission(body = {}) {
  const b = body && typeof body === "object" ? body : {};

  // 1) 名称
  const name = asNonEmptyString(b.name ?? b.strategy_name);
  if (!name) return { ok: false, error: "missing_name" };
  if (name.length > SUBMISSION_NAME_MAX) return { ok: false, error: "name_too_long" };

  // 2) 分类
  const category = asNonEmptyString(b.category ?? b.strategy_category);
  if (!category) return { ok: false, error: "missing_category" };
  if (category.length > SUBMISSION_CATEGORY_MAX) return { ok: false, error: "category_too_long" };

  // 3) 风险等级（须合法；反裸策略：必须显式标注）
  const riskLevel = asNonEmptyString(b.riskLevel ?? b.risk_level);
  if (!RISK_LEVELS.includes(riskLevel)) return { ok: false, error: "invalid_riskLevel" };

  // 4) 回测假设清单（非空；反「裸策略」核心闸门）
  const assumptions = normalizeAssumptions(b.assumptions);
  if (assumptions.length === 0) return { ok: false, error: "missing_assumptions" };

  // 5) 回测样本数（≥ 1 笔）
  const trades = backtestTrades(b);
  if (!(trades > 0)) return { ok: false, error: "missing_backtest_sample" };

  // 6) 描述（可选，截断到 SUBMISSION_DESC_MAX）
  const descRaw = asNonEmptyString(b.description ?? b.desc);
  const description = descRaw
    ? descRaw.length > SUBMISSION_DESC_MAX
      ? descRaw.slice(0, SUBMISSION_DESC_MAX)
      : descRaw
    : "";

  // 7) 回测指标（jsonb 净化）
  const backtest = cleanBacktest(b.backtest);

  // 8) 抄袭检测 → 状态路由：high 进人审(pending)，其余 submitted；未提供相似度 → unknown，仍 submitted
  const pg =
    "similarity" in b ? plagiarismFlag(b.similarity) : { flagged: false, level: "unknown" };
  const status = pg.level === "high" ? "pending" : "submitted";
  const similarity_score = pg.level === "unknown" ? null : Number(b.similarity);

  // 记录列 = strategy_submissions（除 creator_email/id/时间戳，由端点/DB 负责）
  const record = {
    strategy_name: name,
    category,
    risk_level: riskLevel,
    description,
    assumptions,
    backtest,
    similarity_score,
    status,
  };
  return { ok: true, record, status, gaps: [], plagiarism: pg };
}

/**
 * 我的投稿列表（GET /api/marketplace 的纯映射层；network-free，可单测）。
 *
 * 列与 supabase/marketplace.sql 的 strategy_submissions 表对齐
 * （id / strategy_name / category / risk_level / status / review_note /
 *  similarity_score / submitted_at / reviewed_at）——只映射真实存在的列。
 *
 * 输入 rows（DB 行数组）→ 输出 { count, submissions }：
 *   - 非数组 / 非对象行 → 安全空（不抛）
 *   - 按 submitted_at 倒序（最新在前；缺失视为最旧，localeCompare 稳定）
 *   - 截断到 limit（默认 20，硬上限 100）
 *   - 每行映射为「展示安全形」：仅列 状态/审核备注/相似度/时间戳，
 *     不含 description / assumptions / backtest 等重文本（列表视图不需全文）
 * 隐私：这是「创作者自己的数据」，故可回自己的字段；本层不夹带他人 PII。
 */
export function listMySubmissions(rows, opts = {}) {
  if (!Array.isArray(rows)) return { count: 0, submissions: [] };
  const rawLimit = opts.limit;
  const limit = Number.isFinite(rawLimit) ? Math.max(0, Math.floor(rawLimit)) : 20;
  const capped = Math.min(limit, 100);
  // 仅保留对象行（DB 行应为对象；null/标量等畸形行丢弃，不静默产脏数据）
  const valid = rows.filter((r) => r && typeof r === "object" && !Array.isArray(r));
  const sorted = valid
    .slice()
    .sort((a, b) => String((b && b.submitted_at) || "").localeCompare(String((a && a.submitted_at) || "")));
  const submissions = sorted.slice(0, capped).map((row) => ({
    id: row.id || null,
    strategy_name: row.strategy_name || null,
    category: row.category || null,
    risk_level: row.risk_level || null,
    status: row.status || "submitted",
    review_note: row.review_note || null,
    similarity_score: Number.isFinite(row.similarity_score) ? row.similarity_score : null,
    submitted_at: row.submitted_at || null,
    reviewed_at: row.reviewed_at || null,
  }));
  return { count: submissions.length, submissions };
}

// ── 审核后台视图（§8 状态流转；admin 经 service_role 查 → 映射为可展示形）──
// 与 listMySubmissions 不同：admin 特权，需见 creator_email + 审核字段 + 审核上下文
// （backtest / assumptions / description）才能做 通过/驳回/下架 的决定。
export function listSubmissionsForReview(rows, opts = {}) {
  const rawLimit = opts.limit;
  const limit = Number.isFinite(rawLimit) ? Math.max(0, Math.floor(rawLimit)) : 100;
  const capped = Math.min(limit, 500); // 后台允许一次看更多，但仍设上限
  const rowsArr = Array.isArray(rows) ? rows : [];
  const valid = rowsArr.filter((r) => r && typeof r === "object" && !Array.isArray(r));
  let out = valid;
  // 可选按状态过滤（admin 常只看某状态，如 pending）
  if (opts.status && REVIEW_STATES.includes(opts.status)) {
    out = out.filter((r) => (r.status || "submitted") === opts.status);
  }
  const sorted = out
    .slice()
    .sort(
      (a, b) =>
        String((b && b.submitted_at) || "").localeCompare(
          String((a && a.submitted_at) || "")
        )
    );
  const submissions = sorted.slice(0, capped).map((row) => ({
    id: row.id || null,
    strategy_name: row.strategy_name || null,
    category: row.category || "other",
    risk_level: row.risk_level || "medium",
    creator_email: row.creator_email || null, // admin 特权：见归属
    similarity_score: Number.isFinite(row.similarity_score)
      ? Number(row.similarity_score)
      : null,
    status: REVIEW_STATES.includes(row.status) ? row.status : "submitted",
    review_note: typeof row.review_note === "string" ? row.review_note : "",
    reviewer_email: typeof row.reviewer_email === "string" ? row.reviewer_email : null,
    submitted_at: row.submitted_at || null,
    reviewed_at: typeof row.reviewed_at === "string" ? row.reviewed_at : null,
    // 审核上下文：admin 据此判断
    backtest: row.backtest && typeof row.backtest === "object" ? row.backtest : {},
    assumptions: Array.isArray(row.assumptions) ? row.assumptions : [],
    description:
      typeof row.description === "string" ? row.description.slice(0, 2000) : "",
  }));
  return { count: submissions.length, submissions };
}

// 某状态可合法流转到的目标集合（供 UI 渲染「可点的动作」）。
export function allowedTransitions(from) {
  const cur = REVIEW_STATES.includes(from) ? from : "submitted";
  return REVIEW_STATES.filter((to) => to !== cur && canTransition(cur, to));
}
