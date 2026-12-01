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

// ── 执行模型：可选携带可执行规范（内置 strategyKey + 注册表内参数），供引擎重跑。
// 安全：仅校验/夹紧到 STRATEGY_REGISTRY 的已知 key + 界内参数，绝不接受任意代码。
import { buildExecutableRun, isAuditResult } from "./strategyExecution.js";
import { auditStrategy, buildStrategyAuditContext, buildStrategyAuditSystemPrompt } from "./strategyAuditor.js";
// 信任层：strategyAuditor 确定性裁决（质量闸 + 分档 + flag + 建议），SSR 安全、零依赖，喂 listApprovedStrategies 投影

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

// 完整性指纹净化：仅接受 64 位十六进制（SHA-256），归一到小写；否则 null。
// 供投稿落库 + 公共投影共用（单一事实源）。指纹不含数据本身，仅为防「展示 A、卖 B」的可复现凭证。
const HEX64 = /^[0-9a-f]{64}$/i;
export function normalizeIntegrityFingerprint(raw) {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  return HEX64.test(s) ? s.toLowerCase() : null;
}

// 把一次回测结果里的完整性指纹并入投稿 payload（客户端 /submit 用：提交前调 /api/backtest 取指纹后合并）。
// 单一事实源：复用 normalizeIntegrityFingerprint 校验（64 位小写十六进制）。
//  - backtestResult.fingerprint 合法 → 返回新对象 { ...payload, integrityFingerprint }（不改入参）；
//  - 缺省/非法/非对象 → 原样返回入参 payload（向后兼容：绝不夹带脏指纹、不复制）。
export function attachIntegrityFingerprint(payload, backtestResult) {
  const fp = normalizeIntegrityFingerprint(backtestResult && backtestResult.fingerprint);
  if (!fp) return payload;
  return { ...payload, integrityFingerprint: fp };
}

// 把 backtest.audit（重量档审计结果）归一为【公开投影】的精简摘要；非对象 / 非法三态 → null
// （向后兼容：旧投稿无 audit，绝不夹带脏数据）。仅透出徽章三态所需字段
// （status / ok / auditedAt / auditor / engine / preset）；不含原始重算/存储指纹——
// 原始指纹已由 integrityFingerprint 单独公开，避免公开投影冗余膨胀。
export function normalizeAuditSummary(audit) {
  if (!isAuditResult(audit)) return null;
  const out = { status: audit.status, ok: audit.ok };
  if (typeof audit.auditedAt === "string") out.auditedAt = audit.auditedAt;
  if (typeof audit.auditor === "string") out.auditor = audit.auditor;
  if (typeof audit.engine === "string") out.engine = audit.engine;
  if (typeof audit.preset === "string") out.preset = audit.preset;
  return out;
}

// 信任层裁决（§8 护城河）：用 strategyAuditor 的确定性纯函数，对【完整行】（公开脱敏之前）算 0-100 可信度
// + 分档 + flag + 建议。投影只吐精简摘要（band/score/flag 码/建议），客户端无需跑审计器。
//   · pickMetric 同时读 backtest jsonb 与顶层，故入参直接带 backtest 引用即可（无需拍平）；
//   · 从完整行取 assumptions/riskLevel——公开投影虽脱敏 assumptions，但裁决在脱敏前算，反映作者真实披露；
//   · 重量档 backtest.audit 注入 integrity：仅 reproduced/tampered 参与校验（tampered → bad「integrity_mismatch」
//     拉低分）；undetermined/缺省不评判，向后兼容旧投稿、绝不惩罚；
//   · 无可审指标（旧纯静态）→ null，不强行打分、保持投影精简；
//   · flags 按严重度（bad→warn→info→good）取前 5、建议取前 2，避免公开投影臃肿。
export function buildTrustVerdict(row) {
  if (!row || typeof row !== "object") return null;
  const bt = row.backtest && typeof row.backtest === "object" ? row.backtest : null;
  const input = {
    name: row.strategy_name ?? row.name ?? null,
    strategy_name: row.strategy_name ?? null,
    category: row.category ?? null,
    riskLevel: row.risk_level ?? row.riskLevel ?? null,
    risk_level: row.risk_level ?? row.riskLevel ?? null,
    assumptions: Array.isArray(row.assumptions)
      ? row.assumptions
      : bt && Array.isArray(bt.assumptions)
        ? bt.assumptions
        : [],
    backtest: bt, // pickMetric 读 bt 内指标；hasBacktest 成立；可执行规范从 bt.executable 检出
  };
  // 完整性：仅 reproduced/tampered 注入校验结果；undetermined/缺省不评判（向后兼容，不惩罚旧投稿）
  const stored = bt ? bt.audit : null;
  let integrity = null;
  if (stored && typeof stored === "object" && (stored.status === "reproduced" || stored.status === "tampered")) {
    integrity = { ok: stored.ok, expected: stored.expected, reported: stored.reported };
  }
  const audit = auditStrategy(input, integrity ? { integrity } : {});
  if (!audit || audit.ok !== true) return null; // 无可审指标 → 不打扰
  const v = audit.verdict || {};
  const sev = { bad: 0, warn: 1, info: 2, good: 3 };
  const flags = (Array.isArray(audit.flags) ? audit.flags : [])
    .slice()
    .sort((a, b) => (sev[a.level] ?? 9) - (sev[b.level] ?? 9))
    .slice(0, 5)
    .map((f) => ({ code: f.code, level: f.level, zh: f.zh, en: f.en }));
  const suggestions = (Array.isArray(audit.suggestions) ? audit.suggestions : []).slice(0, 2);
  return {
    available: true,
    band: typeof v.band === "string" ? v.band : "insufficient",
    score: Number.isFinite(v.trustScore) ? v.trustScore : null,
    flags,
    suggestions,
  };
}

// ── 信任层「为何可信/不可信」接地解释（§8 护城河落地）──
// 在 buildTrustVerdict 之上，再消费此前【仅被测试引用、无任何运行面消费】的
// buildStrategyAuditContext / buildStrategyAuditSystemPrompt：把确定性审计事实拼成「喂给本地 AI 的
// 接地上下文 + 反幻觉系统提示」——本函数是这两个函数的【首个运行面消费者】，护城河由此可解释。
//   · 先走 buildTrustVerdict 做 null-guard + 取 band/score/suggestions（与列表卡片【单一事实源】完全一致）；
//   · 正向依据 = good/info flags，疑点 = bad/warn flags（按严重度排序，各取前 5，防公开投影臃肿）；
//   · 与 buildTrustVerdict 同口径：同输入构造 + integrity 注入（tampered → 拉低分 + integrity_mismatch 疑点）；
//   · 纯函数、零网络、Edge 安全；输出全 PII-free（仅 name/category/risk/metrics/verdict/flags，无假设正文/邮箱）；
//   · 无可审指标（旧纯静态）→ null（与 buildTrustVerdict 同口径，不强行解释、保持精简）。
export function buildTrustExplanation(row, opts = {}) {
  const probe = buildTrustVerdict(row); // 单一事实源：null-guard + band/score/suggestions
  if (!probe) return null;
  const bt = row.backtest && typeof row.backtest === "object" ? row.backtest : null;
  const input = {
    name: row.strategy_name ?? row.name ?? null,
    strategy_name: row.strategy_name ?? null,
    category: row.category ?? null,
    riskLevel: row.risk_level ?? row.riskLevel ?? null,
    risk_level: row.risk_level ?? row.riskLevel ?? null,
    assumptions: Array.isArray(row.assumptions)
      ? row.assumptions
      : bt && Array.isArray(bt.assumptions)
        ? bt.assumptions
        : [],
    backtest: bt,
  };
  const stored = bt ? bt.audit : null;
  let integrity = null;
  if (stored && typeof stored === "object" && (stored.status === "reproduced" || stored.status === "tampered")) {
    integrity = { ok: stored.ok, expected: stored.expected, reported: stored.reported };
  }
  const audit = auditStrategy(input, integrity ? { integrity } : {});
  const v = audit.verdict || {};
  const sev = { bad: 0, warn: 1, info: 2, good: 3 };
  const sorted = (Array.isArray(audit.flags) ? audit.flags : [])
    .slice()
    .sort((a, b) => (sev[a.level] ?? 9) - (sev[b.level] ?? 9));
  const map = (f) => ({ code: f.code, level: f.level, zh: f.zh, en: f.en });
  // 全量 flags（不截断）：UI「展开全部 N 项发现」用；reasonsFor/Against 仍各截 5 条以有界喂本地 AI 问题。
  const allFlags = sorted.map(map);
  const forCount = sorted.filter((f) => f.level === "good" || f.level === "info").length;
  const againstCount = sorted.filter((f) => f.level === "bad" || f.level === "warn").length;
  const reasonsFor = sorted.filter((f) => f.level === "good" || f.level === "info").slice(0, 5).map(map);
  const reasonsAgainst = sorted.filter((f) => f.level === "bad" || f.level === "warn").slice(0, 5).map(map);
  const counts = { for: forCount, against: againstCount, total: allFlags.length, capped: forCount > 5 || againstCount > 5 };
  // 接地上下文 + 反幻觉系统提示（消费此前闲置的两个函数）；默认英文（全球优先），UI 另据双语字段渲染。
  const context = buildStrategyAuditContext(audit, opts);
  const system = buildStrategyAuditSystemPrompt(context, opts);
  return {
    available: true,
    band: probe.band,
    score: probe.score,
    summary: { zh: v.summaryZh || "", en: v.summaryEn || "" },
    reasonsFor,
    reasonsAgainst,
    allFlags,
    counts,
    suggestions: Array.isArray(probe.suggestions) ? probe.suggestions : [],
    context,
    system,
  };
}
// ── 把 buildTrustExplanation 的确定性事实拼成「问本地 AI 为何可信/不可信」的默认问题（双语）──
// 护城河可解释层落到 /ai 的 deep-link：策略详情页点「在本地 AI 中深入解释」→ /ai 抓该策略的 explain
// 并用此问题预填输入框，使本地模型【接地于本机确定性审计】作答，而非空泛回答。纯函数、PII-free
// （仅取 band/score/summary/理由 code，绝不读 creator_email/assumptions 正文）；无可审事实 → 通用兜底问句
// （不空、不报错，旧静态策略也优雅降级）。lang 缺省 zh（与全站默认一致）。
const AI_Q_BAND_LABEL = {
  high_trust: { zh: "高可信", en: "high trust" },
  verify: { zh: "需核实", en: "verify" },
  caution: { zh: "需谨慎", en: "caution" },
  reject: { zh: "低可信", en: "low trust" },
  insufficient: { zh: "数据不足", en: "insufficient data" },
};

export function buildStrategyAiQuestion(explain, opts = {}) {
  const lang = opts.lang || "zh";
  const e = explain || {};
  const band = e.band || "insufficient";
  const label = (AI_Q_BAND_LABEL[band] || AI_Q_BAND_LABEL.insufficient)[lang] || band;
  const score = typeof e.score === "number" && Number.isFinite(e.score) ? e.score : null;
  const pickB = (bilingual) => (bilingual && (bilingual[lang] || bilingual.en || bilingual.zh)) || "";
  const summary = pickB(e.summary).trim();
  const mapReasons = (arr) =>
    (Array.isArray(arr) ? arr : [])
      .map((f) => (f ? f[lang] || f.en || f.zh || f.code : ""))
      .filter((s) => s);
  const forReasons = mapReasons(e.reasonsFor);
  const againstReasons = mapReasons(e.reasonsAgainst);

  if (lang === "en") {
    const lines = [
      `Based on the audit facts below, judge why I should / should not trust this strategy (trust ${
        score === null ? "n/a" : `${score}/100`
      }, band "${label}").`,
      summary ? `Summary: ${summary}` : "",
      forReasons.length ? `In its favor: ${forReasons.join("; ")}.` : "",
      againstReasons.length ? `Proceed with caution: ${againstReasons.join("; ")}.` : "",
      "Point out the key risks and concrete improvements. Stay grounded — if a point isn't in the facts, say so.",
    ].filter(Boolean);
    return lines.join("\n");
  }
  const lines = [
    `请基于以下审计事实，判断我为什么应该 / 不应该相信这个策略（可信度 ${
      score === null ? "—" : `${score}/100`
    }，分档「${label}」）。`,
    summary ? `结论：${summary}` : "",
    forReasons.length ? `可信依据：${forReasons.join("；")}。` : "",
    againstReasons.length ? `需谨慎：${againstReasons.join("；")}。` : "",
    "请指出关键风险与具体改进。请就事论事——事实中没有的不要臆测。",
  ].filter(Boolean);
  return lines.join("\n");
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
  let backtest = cleanBacktest(b.backtest);

  // 7b) 可选执行模型：嵌套可执行规范进 backtest jsonb（免迁移）。仅校验/夹紧到注册表，
  // 不含任意代码；未提供则不附带（旧投稿向后兼容）。供 /backtest 重跑分流。
  const execSpec =
    b.executable && typeof b.executable === "object" && !Array.isArray(b.executable)
      ? b.executable
      : b.strategyKey
      ? { strategyKey: b.strategyKey, params: b.params ?? {} }
      : null;
  const exec = execSpec ? buildExecutableRun(execSpec) : { ok: false };
  if (exec.ok && exec.strategyKey) backtest.executable = { strategyKey: exec.strategyKey, params: exec.params };

  // 7c) 可选完整性指纹：作者端跑完回测算好的 64 位 SHA-256，嵌套进 backtest jsonb（免迁移）。
  // 仅校验格式（指纹不含数据本身）；非法/缺省 → 不附带（旧投稿向后兼容）。
  const integrityFingerprint = normalizeIntegrityFingerprint(b.integrityFingerprint);
  if (integrityFingerprint) {
    if (!backtest || typeof backtest !== "object") backtest = {};
    backtest.integrityFingerprint = integrityFingerprint;
  }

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
  return { ok: true, record, status, gaps: [], plagiarism: pg, executable: exec.ok ? exec.strategyKey : null, integrityFingerprint };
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

// ── 公共目录视图（§8 用户侧：已上架策略的公开浏览/选购）──
// 与 listMySubmissions(私有) / listSubmissionsForReview(admin 特权) 不同：
//   · 只展示 status=approved（submitted/pending/rejected/offlined 一律不上架）；
//   · 绝不回传 PII / 私有重文本——creator_email / description / assumptions 一概不出现，
//     只给公众可见字段：名称 / 分类 / 风险 / 回测摘要数字 / 价格 / 销量 / 作者 handle；
//   · price_cents 可选（schema 演进：上架定价由 admin 设；缺省 null = 免费/未定价）；
//   · 默认按销量降序（最受欢迎在前），opts.sort="recency" 改按新近。
export function listApprovedStrategies(rows, opts = {}) {
  const rawLimit = opts.limit;
  const limit = Number.isFinite(rawLimit) ? Math.max(0, Math.floor(rawLimit)) : 20;
  const capped = Math.min(limit, 100);
  const valid = (Array.isArray(rows) ? rows : []).filter(
    (r) => r && typeof r === "object" && !Array.isArray(r)
  );
  // 仅 approved 上架
  const approved = valid.filter((r) => (r.status || "submitted") === "approved");
  const byRecency = opts.sort === "recency";
  const sorted = approved
    .slice()
    .sort((a, b) =>
      byRecency
        ? String((b && b.approved_at) || (b && b.submitted_at) || "").localeCompare(
            String((a && a.approved_at) || (a && a.submitted_at) || "")
          )
        : Number(b && b.sales_count || 0) - Number(a && a.sales_count || 0)
    );
  const strategies = sorted.slice(0, capped).map((row) => {
    // 回测摘要：只暴露数字指标，绝不带 assumptions / description 重文本
    const bt = row.backtest && typeof row.backtest === "object" ? row.backtest : null;
    const priceRaw = row.price_cents ?? row.priceCents;
    const priceCents =
      Number.isFinite(Number(priceRaw)) ? Math.max(0, Math.trunc(Number(priceRaw))) : null;
    // 执行模型 entitlement gate：仅【免费策略】暴露可执行规范，且经 buildExecutableRun 二次校验
    // （只放注册表内 key + 界内参数，剔除杂项）。免费 = price null（未定价）或 0（零价）；
    // 付费策略的「配方」保密——须先购买（所有权由 purchase/webhook 落库，购买后另有取配方路径）。
    const isFree = !priceCents; // null 或 0 均视为免费/可复现；>0 为付费（保密）
    const exec = isFree && bt && bt.executable ? buildExecutableRun(bt.executable) : null;
    // 完整性指纹：与 executable 不同，指纹只是 64 位哈希（不泄露配方），故免费/付费均透出；
    // 仅当合法（64 位十六进制）时附带，缺省/非法 → 省略（旧投影向后兼容，既有测试保持绿）。
    const fpOut = bt ? normalizeIntegrityFingerprint(bt.integrityFingerprint) : null;
    // 重量档审计摘要（仅当存在且合法时透出，供徽章三态；缺省/非法 → 省略，旧投影向后兼容）
    const auditOut = bt ? normalizeAuditSummary(bt.audit) : null;
    // 信任层裁决（完整行、脱敏前算；无可审指标 → null 保持精简；与 backtest.audit 协同：tampered 拉低分）
    const trustOut = buildTrustVerdict(row);
    return {
      id: row.id ?? null,
      strategy_name: row.strategy_name || null,
      category: row.category || null,
      risk_level: row.risk_level || null,
      author: row.author_handle || null, // 公开作者 handle（非 email，脱敏）
      sales_count: Number(row.sales_count || 0),
      price_cents: priceCents, // null = 免费/未定价
      ...(trustOut ? { trust: trustOut } : {}),
      backtest: bt
        ? {
            sharpe: bt.sharpe ?? null,
            maxDD: bt.maxDD ?? bt.max_dd ?? null,
            winRate: bt.winRate ?? bt.win_rate ?? null,
            trades: bt.trades ?? null,
            ...(exec && exec.ok ? { executable: { strategyKey: exec.strategyKey, params: exec.params } } : {}),
            ...(fpOut ? { integrityFingerprint: fpOut } : {}),
            ...(auditOut ? { audit: auditOut } : {}),
          }
        : null,
    };
  });
  return { count: strategies.length, total: approved.length, strategies };
}

// 从 listApprovedStrategies 的【嵌套】投影抽取扁平指标，供 UI 直接渲染（单一事实源）。
// 防御式：缺 backtest / 缺字段 → null。key 名与投影对齐：sharpe/maxDD/winRate/trades。
// 收口于此，避免各消费方各写读路径——曾致 /backtest banner 误读扁平路径（恒显 "—"）。
export function strategyMetrics(strategy) {
  const bt =
    strategy && strategy.backtest && typeof strategy.backtest === "object"
      ? strategy.backtest
      : null;
  if (!bt) return { sharpe: null, maxDD: null, winRate: null, trades: null };
  return {
    sharpe: bt.sharpe ?? null,
    maxDD: bt.maxDD ?? null,
    winRate: bt.winRate ?? null,
    trades: bt.trades ?? null,
  };
}

// 某状态可合法流转到的目标集合（供 UI 渲染「可点的动作」）。
export function allowedTransitions(from) {
  const cur = REVIEW_STATES.includes(from) ? from : "submitted";
  return REVIEW_STATES.filter((to) => to !== cur && canTransition(cur, to));
}

// ── 周期结算（月结 T+30；产 strategy_revenue_ledger 行，幂等：每策略每周期一行）──
// 守恒不变量：每行 platform+creator+promoter 恒等于 gross（computeSplit 余数归平台保证）。
// 销售额来源由调用方提供（本期毛收入美分 + 累计销售档）；数据接入/落库由调用方决定，可 dry-run。
// 设计取向：先 dry-run 计算、opt-in 落库（避免误结算）；守恒可被单测守护。

// 归一化结算周期 → 'YYYY-MM'。接受 'YYYY-MM' / 'YYYYMM' / 'YYYY/MM' / 'YYYY-MM-DD...' / Date / 时间戳。
export function normalizeCycle(cycle) {
  if (cycle instanceof Date || typeof cycle === "number") {
    const d = new Date(cycle);
    if (Number.isNaN(d.getTime())) return null;
    return d.toISOString().slice(0, 7); // 'YYYY-MM'
  }
  if (typeof cycle !== "string") return null;
  const m = cycle.trim().match(/^(\d{4})[-/]?(\d{1,2})(?:[-/].*)?$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  if (!Number.isFinite(y) || !Number.isFinite(mo) || mo < 1 || mo > 12) return null;
  return `${y}-${String(mo).padStart(2, "0")}`;
}

// 周期末日（该月最后一刻，UTC ISO）。'2026-11' → 2026-11-30T23:59:59.999Z。
export function cycleEndDate(cycle) {
  const c = normalizeCycle(cycle);
  if (!c) return null;
  const [y, mo] = c.split("-").map(Number);
  // Date.UTC 月份 0-based：mo(1-based) 即「下月 1 号 00:00」；−1ms = 本月最后一刻
  const end = new Date(Date.UTC(y, mo, 1) - 1);
  if (Number.isNaN(end.getTime())) return null;
  return end.toISOString();
}

// 周期结算到期 = 周期末 + T+cycleDays（默认 30）的 ISO。
export function cycleSettlementDueAt(cycle, opts = {}) {
  const end = cycleEndDate(cycle);
  if (!end) return null;
  const days =
    Number.isFinite(opts.cycleDays) && opts.cycleDays > 0
      ? Number(opts.cycleDays)
      : SETTLEMENT_CYCLE_DAYS;
  return new Date(new Date(end).getTime() + days * 86400000).toISOString();
}

// 某周期此刻是否到期可结算（周期末 + T+cycleDays ≤ now）。
export function isCycleDue(cycle, now = Date.now(), opts = {}) {
  const due = cycleSettlementDueAt(cycle, opts);
  if (!due) return false;
  // now 可为 number 时间戳 / 日期字符串 / Date；统一用 new Date().getTime()（Number() 解析 ISO 串得 NaN）
  const nowMs = new Date(now).getTime();
  if (Number.isNaN(nowMs)) return false;
  return new Date(due).getTime() <= nowMs;
}

// 给定 { cycle, items:[{ strategyId, grossCents, salesTier? }] } → ledger 行（pending）。
// 幂等：同 strategy_id + 周期去重（取最后出现）；跳过无归属 / 非法负金额 / 非对象项。
export function buildSettlementRows(opts = {}) {
  const cycle = normalizeCycle(opts.cycle);
  if (!cycle) return { ok: false, error: "bad_cycle", cycle: null, dueAt: null, rows: [] };
  const items = Array.isArray(opts.items) ? opts.items : [];
  const dueAt = cycleSettlementDueAt(cycle, opts);
  const byStrategy = new Map();
  for (const it of items) {
    if (!it || typeof it !== "object" || Array.isArray(it)) continue;
    const strategyId = it.strategyId ?? it.strategy_id ?? null;
    if (!strategyId) continue; // 无归属，跳过
    const gross = Math.trunc(Number(it.grossCents ?? it.gross_cents ?? 0));
    if (!Number.isFinite(gross) || gross < 0) continue; // 非法 / 负，跳过
    const split = computeSplit(gross, { salesTier: it.salesTier ?? it.sales_tier });
    if (!split) continue;
    byStrategy.set(String(strategyId), {
      strategy_id: strategyId,
      cycle,
      gross_cents: gross,
      platform_cents: split.platformCents,
      creator_cents: split.creatorCents,
      promoter_cents: split.promoterCents,
      settlement_status: "pending",
      settlement_due_at: dueAt,
      tier: split.tier,
    });
  }
  const rows = [...byStrategy.values()];
  const totals = rows.reduce(
    (acc, r) => {
      acc.gross += r.gross_cents;
      acc.platform += r.platform_cents;
      acc.creator += r.creator_cents;
      acc.promoter += r.promoter_cents;
      return acc;
    },
    { gross: 0, platform: 0, creator: 0, promoter: 0 }
  );
  // 守恒不变量：每行三者之和恒等于 gross
  const conserved = rows.every(
    (r) => r.gross_cents === r.platform_cents + r.creator_cents + r.promoter_cents
  );
  return { ok: true, cycle, dueAt, rows, totals, conserved };
}

// 周期首日（该月第一刻，UTC ISO）。'2026-11' → 2026-11-01T00:00:00.000Z。
// 与 cycleEndDate 成对：[cycleStartDate, cycleEndDate] 即该周期闭区间。
export function cycleStartDate(cycle) {
  const c = normalizeCycle(cycle);
  if (!c) return null;
  const [y, mo] = c.split("-").map(Number);
  const start = new Date(Date.UTC(y, mo - 1, 1)); // 下月 1 号 00:00 的「上一个月 1 号」
  if (Number.isNaN(start.getTime())) return null;
  return start.toISOString();
}

// 原始销售事件 → buildSettlementRows 用的 items（每策略一行：毛收入 + 笔数=salesTier）。
// rows: [{ strategyId, amountCents, createdAt, saleType? }]（snake/camel 皆可）。
//   · 周期归属：createdAt ∈ [cycleStartDate, cycleEndDate] 才计入本周期。
//   · 退款冲销：saleType='refund' 或金额为负 → 计负数。
//   · 净收入 ≤ 0 的策略剔除（纯退款/对冲，不产生结算行）。
//   · 幂等/去重：调用方负责（表上 uq_strategy_sales_stripe 保证同 stripe_payment_id 不重复）。
// 守恒与定档仍由 buildSettlementRows + computeSplit 负责，这里只产出「毛收入 + 笔数」。
export function buildSalesFeed(rows, opts = {}) {
  const cycle = normalizeCycle(opts.cycle);
  if (!cycle) return { ok: false, error: "bad_cycle", cycle: null, items: [] };
  const startMs = new Date(cycleStartDate(cycle) || "1970-01-01").getTime();
  const endMs = new Date(cycleEndDate(cycle) || "2100-01-01").getTime();
  const byStrategy = new Map();
  for (const s of Array.isArray(rows) ? rows : []) {
    if (!s || typeof s !== "object" || Array.isArray(s)) continue;
    const strategyId = s.strategyId ?? s.strategy_id ?? null;
    if (!strategyId) continue; // 无归属，跳过
    const at = s.createdAt ?? s.created_at ?? null;
    if (!at) continue; // 无时间戳无法归期，跳过
    const atMs = new Date(at).getTime();
    if (Number.isNaN(atMs) || atMs < startMs || atMs > endMs) continue; // 不在本周期
    let cents = Math.trunc(Number(s.amountCents ?? s.amount_cents ?? 0));
    if (!Number.isFinite(cents)) continue;
    const isRefund = (s.saleType ?? s.sale_type) === "refund";
    if (isRefund && cents > 0) cents = -cents; // 退款冲销
    const key = String(strategyId);
    const cur = byStrategy.get(key) || { strategyId: key, grossCents: 0, count: 0 };
    cur.grossCents += cents;
    cur.count += 1;
    byStrategy.set(key, cur);
  }
  const items = [...byStrategy.values()]
    .filter((x) => x.grossCents > 0) // 净收入 ≤ 0 不结算
    .map((x) => ({ strategyId: x.strategyId, grossCents: x.grossCents, salesTier: x.count }));
  const totals = items.reduce(
    (acc, it) => {
      acc.gross += it.grossCents;
      return acc;
    },
    { gross: 0 }
  );
  return { ok: true, cycle, items, count: items.length, grossCents: totals.gross };
}

// ── 所有权 / 购买（§8 权益；复用 strategy_sales，零新增表，零收钱假设）──
// 所有权定义：某 email 对某 strategy 存在「非退款」的 sales 行（one_time/subscription）。
// 纯函数、SSR/Edge 安全、可单测；PII 安全：只在调用方已取到（service_role 端）的行上运算，绝不回传 email。
// 邮件大小写不敏感；sale_type 默认 one_time（向前兼容列名 saleType）。
export const OWNED_SALE_TYPES = ["one_time", "subscription"];

function normEmail(email) {
  return String(email || "").trim().toLowerCase();
}

// 该 email 是否拥有某策略：存在非退款购买行（one_time/subscription）且【无】该策略的退款行。
// 语义：退款撤销该 (email, strategy) 的访问（他人购买/其余策略不受影响）。
export function isStrategyOwned(email, strategyId, salesRows) {
  const e = normEmail(email);
  const id = strategyId != null ? String(strategyId) : null;
  if (!e || !id) return false;
  const rows = Array.isArray(salesRows) ? salesRows : [];
  let purchased = false;
  let refunded = false;
  for (const r of rows) {
    if (!r || typeof r !== "object" || Array.isArray(r)) continue;
    if (normEmail(r.email) !== e) continue;
    if (String(r.strategy_id ?? r.strategyId ?? "") !== id) continue;
    const st = r.sale_type ?? r.saleType ?? "one_time";
    if (st === "refund") refunded = true;
    else if (OWNED_SALE_TYPES.includes(st)) purchased = true;
  }
  return purchased && !refunded;
}

// 对【已按 email 限定】的一组 strategy_sales 行做退款撤销 + 去重，回 strategy_id 列表——单一事实源。
// 假设 rows 已属同一用户（端点经 SQL .eq('email') 预筛），故不再按 email 重筛。
export function ownedStrategyIds(rows) {
  const byStrategy = new Map(); // strategyId → { purchased, refunded }
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r || typeof r !== "object" || Array.isArray(r)) continue;
    const id = r.strategy_id ?? r.strategyId;
    if (id == null) continue;
    const st = r.sale_type ?? r.saleType ?? "one_time";
    const cur = byStrategy.get(String(id)) || { purchased: false, refunded: false };
    if (st === "refund") cur.refunded = true;
    else if (OWNED_SALE_TYPES.includes(st)) cur.purchased = true;
    byStrategy.set(String(id), cur);
  }
  return [...byStrategy.entries()].filter(([, v]) => v.purchased && !v.refunded).map(([id]) => id);
}

// 在【全部行】中筛出某 email 的已购 id（先按 email 过滤，再委托 ownedStrategyIds）。
// 邮件大小写不敏感；退款撤销该 (email, strategy) 的访问。
export function listOwnedStrategyIds(email, salesRows) {
  const e = normEmail(email);
  if (!e) return [];
  const scoped = Array.isArray(salesRows)
    ? salesRows.filter((r) => r && typeof r === "object" && !Array.isArray(r) && normEmail(r.email) === e)
    : [];
  return ownedStrategyIds(scoped);
}

// 该 email 拥有的【去重】策略数 = listOwnedStrategyIds 的长度（派生，保证三者恒一致）。
export function countStrategiesOwned(email, salesRows) {
  return listOwnedStrategyIds(email, salesRows).length;
}

// 构建一条 strategy_sales 行（供调用方 upsert）。
// 校验：strategy_id + email 必填；sale_type ∈ {one_time,subscription,refund}（默认 one_time）；
// amount_cents 为整数美分（购买/订阅非负，退款统一记负）。幂等键 stripe_payment_id（可空，
// 唯一约束在 DB 端 uq_strategy_sales_stripe，重放/对账不重复计）。
// PII 安全：email 仅在行内，调用方【不得】将其回传任何公共/用户面响应。
export function recordStrategySale(input = {}) {
  const strategyId = input.strategyId ?? input.strategy_id;
  const email = normEmail(input.email);
  if (!strategyId) return { ok: false, error: "missing_strategy_id", row: null };
  if (!email) return { ok: false, error: "missing_email", row: null };
  const saleType = input.sale_type ?? input.saleType ?? "one_time";
  if (!["one_time", "subscription", "refund"].includes(saleType)) {
    return { ok: false, error: "bad_sale_type", row: null };
  }
  let amountCents = Math.trunc(Number(input.amountCents ?? input.amount_cents ?? 0));
  if (!Number.isFinite(amountCents)) return { ok: false, error: "bad_amount", row: null };
  if (saleType !== "refund" && amountCents < 0) return { ok: false, error: "negative_amount", row: null };
  if (saleType === "refund" && amountCents > 0) amountCents = -Math.abs(amountCents); // 退款统一记负
  const stripePaymentId = input.stripe_payment_id ?? input.stripePaymentId ?? null;
  const row = {
    strategy_id: String(strategyId),
    email,
    amount_cents: amountCents,
    sale_type: saleType,
    stripe_payment_id: stripePaymentId ? String(stripePaymentId) : null,
  };
  return { ok: true, row, idempotencyKey: row.stripe_payment_id };
}

// 价格显示（PII 安全，无收钱逻辑）：null/0/非有限 → null（免费/未定价）；负数钳 0。
export function formatCents(cents) {
  const c = Math.trunc(Number(cents));
  if (!Number.isFinite(c) || c <= 0) return null;
  return `$${(c / 100).toFixed(2)}`;
}
