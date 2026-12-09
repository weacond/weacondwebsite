// lib/signalLedger.js — 信号绩效账本纯函本地基（FUTURE_DIRECTION Phase A）
//
// 用途：把「荐势」变成「记录」——信号发行时归一落账、按结果结算、汇总出
// 含亏损的统计。这是公开荐势账本（支柱①）的纯函数地基，供 Phase B 数据管道
// 与 Phase C 公开页复用：
//   normalizeSignalEntry   — 条目归一+校验（坏形状 → { valid:false, reason }，永不抛）
//   signalSpecFromEntry    — 条目 → backtestFingerprint 兼容 spec（指纹复用 lib/backtest.js，单一事实源）
//   fingerprintSignalEntry — 发行时计算防篡改指纹（覆盖发行快照；outcome 后补不影响指纹）
//   verifySignalEntry      — 指纹三态 verified/mismatch/undetermined（复用 LEDGER_STATUS）
//   gradeSignal            — 按 outcome 结算：won/lost/even/open/unresolved + R 倍数
//   summarizeSignalLedger  — 汇总：胜率/累计R/最大回撤/置信度校准（含亏损；默认剔除 demo 但单独计数）
//
// 诚实不变量（对齐仓库「永不假成功」文化，测试逐条守卫）：
//   1. demo 条目强制 demo:true 标注——真实统计默认剔除 demo，但 demoCount 永远单独上报；
//   2. 未结算信号保持 open——绝不计为胜或负；
//   3. 无风险基准（缺 stop 或 stop==entry）→ rMultiple=null，只报收益率——绝不编造 R 倍数；
//   4. 坏输入永不抛——返回诚实的 invalid/open/零值；
//   5. summarize 没有剔除亏损的开关——唯一选项是 includeDemo，亏损永远计入。
//
// R 倍数约定（每股口径、方向显式；仓位级 R 需数量/合约数，属 Phase B 数据层）：
//   direction "long"：PnL = exit − entry；"short"：PnL = entry − exit
//   risk = |entry − stop|（每股）；rMultiple = PnL / risk
//   returnPct = PnL / entry × 100（同为每股口径）。
//
// 与邻近模块的分工：
//   lib/signalHistory.js — LCG 演示时间线（/signals 页用，自标 demo）；本模块是真实账本地基；
//   lib/publicLedger.js  — 回测指纹账本引擎（/verify 页用）；本模块复用其 LEDGER_STATUS 与指纹范式。

import { backtestFingerprint, verifyFingerprint } from "./backtest.js";
import { LEDGER_STATUS } from "./publicLedger.js";

/** 允许的信号方向（side）。 */
export const LEDGER_SIDES = ["CSP", "CC", "PUT", "CALL", "SPREAD"];
/** 结算方式分类（对齐 QL/Axion 口径：怎么结束的必须说清楚）。 */
export const RESOLVED_BY = ["target", "stop", "horizon", "manual"];
/** 置信度校准桶（左闭右开；末桶含 100）。 */
export const CONFIDENCE_BUCKETS = [
  { lo: 0, hi: 20 },
  { lo: 20, hi: 40 },
  { lo: 40, hi: 60 },
  { lo: 60, hi: 80 },
  { lo: 80, hi: 101 },
];

const FP_RE = /^[0-9a-f]{64}$/i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?)?/;

// 正数防护：非有限数/≤0 → null（绝不填默认值冒充数据）
function posNum(v) {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;
}

function round4(x) {
  return typeof x === "number" && Number.isFinite(x) ? Math.round(x * 10000) / 10000 : null;
}

// outcome 归一：无有效 exitPrice → null（视作未结算，诚实 open，不猜）
function normalizeOutcome(o) {
  if (!o || typeof o !== "object" || Array.isArray(o)) return null;
  const exitPrice = posNum(o.exitPrice);
  if (exitPrice === null) return null;
  const resolvedBy = RESOLVED_BY.includes(o.resolvedBy) ? o.resolvedBy : "manual";
  return {
    exitPrice,
    resolvedBy,
    resolvedAt: typeof o.resolvedAt === "string" && o.resolvedAt !== "" ? o.resolvedAt : null,
  };
}

/**
 * 信号条目归一 + 校验。
 * 输入 { id?, symbol, side, issuedAt, direction?, strike?, expiry?, entryPrice?,
 *        targetPrice?, stopPrice?, horizonDays?, confidence?, dataSource?, demo?,
 *        note?, fingerprint?, outcome? }
 * 输出 { valid, entry?|reason }。缺省字段一律 null/""（不编造）；
 * confidence 越界、horizonDays ≤0、fingerprint 形状错 → valid:false。
 */
export function normalizeSignalEntry(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { valid: false, reason: "entry must be an object" };
  }
  const symbol = typeof input.symbol === "string" ? input.symbol.trim().toUpperCase() : "";
  if (symbol === "") return { valid: false, reason: "symbol (non-empty string) is required" };
  const side = typeof input.side === "string" ? input.side.trim().toUpperCase() : "";
  if (!LEDGER_SIDES.includes(side)) {
    return { valid: false, reason: `side must be one of ${LEDGER_SIDES.join("/")}` };
  }
  const issuedAt = typeof input.issuedAt === "string" ? input.issuedAt.trim() : "";
  if (!ISO_DATE_RE.test(issuedAt)) {
    return { valid: false, reason: "issuedAt must be an ISO date string (YYYY-MM-DD…)" };
  }
  // 方向：只认显式 "short"，其余一律 long（缺省不猜意图，按多头基准计价）
  const direction = input.direction === "short" ? "short" : "long";
  let confidence = null;
  if (input.confidence != null) {
    const c = Number(input.confidence);
    if (!Number.isFinite(c) || c < 0 || c > 100) {
      return { valid: false, reason: "confidence must be a number in [0,100] or absent" };
    }
    confidence = c;
  }
  let horizonDays = null;
  if (input.horizonDays != null) {
    const h = Number(input.horizonDays);
    if (!Number.isFinite(h) || h <= 0) {
      return { valid: false, reason: "horizonDays must be > 0 or absent" };
    }
    horizonDays = Math.floor(h);
  }
  let fingerprint = null;
  if (input.fingerprint != null) {
    if (typeof input.fingerprint !== "string") return { valid: false, reason: "fingerprint must be a string or absent" };
    fingerprint = input.fingerprint.trim().toLowerCase();
    if (fingerprint === "") fingerprint = null;
    else if (!FP_RE.test(fingerprint)) return { valid: false, reason: "fingerprint must be 64-char hex" };
  }
  const outcome = normalizeOutcome(input.outcome);
  return {
    valid: true,
    entry: {
      id: typeof input.id === "string" && input.id !== "" ? input.id : null,
      symbol,
      side,
      direction,
      issuedAt,
      strike: posNum(input.strike),
      expiry: typeof input.expiry === "string" && input.expiry !== "" ? input.expiry : null,
      entryPrice: posNum(input.entryPrice),
      targetPrice: posNum(input.targetPrice),
      stopPrice: posNum(input.stopPrice),
      horizonDays,
      confidence,
      dataSource: typeof input.dataSource === "string" && input.dataSource !== "" ? input.dataSource : "unknown",
      demo: input.demo === true, // 诚实不变量 1：demo 只认显式 true
      note: typeof input.note === "string" ? input.note : "",
      outcome, // null = 未结算
      // 有 outcome 但形状坏（如无有效 exitPrice）→ 标记，汇总层单独计数（数据质量可见）。
      // 保留已归一条目的标记：normalize 必须幂等（summarize 会对已归一条目再归一）。
      outcomeInvalid: input.outcomeInvalid === true || (input.outcome != null && outcome === null),
      fingerprint,
    },
  };
}

// ── 指纹（复用 lib/backtest.js，单一事实源）──

/**
 * 条目 → backtestFingerprint 兼容 spec。
 * 只覆盖**发行快照**（symbol/side/价格/期限/置信度等）——outcome 是事后结算，
 * 不参与指纹：发行记录不可变，结算结果后补。无效条目 → null。
 */
export function signalSpecFromEntry(entry) {
  if (!entry || typeof entry !== "object" || !entry.symbol) return null;
  return {
    strategy: "signal",
    params: {
      symbol: entry.symbol,
      side: entry.side,
      direction: entry.direction,
      issuedAt: entry.issuedAt,
      strike: entry.strike ?? null,
      expiry: entry.expiry ?? null,
      entryPrice: entry.entryPrice ?? null,
      targetPrice: entry.targetPrice ?? null,
      stopPrice: entry.stopPrice ?? null,
      horizonDays: entry.horizonDays ?? null,
      confidence: entry.confidence ?? null,
    },
    config: {},
    candles: [], // 信号指纹无行情数据窗口（与回测指纹的语义区别，见头注）
  };
}

/** 发行时计算防篡改指纹。无效条目 → null（诚实，不硬凑）。 */
export function fingerprintSignalEntry(entry) {
  const spec = signalSpecFromEntry(entry);
  if (!spec) return null;
  return backtestFingerprint(spec);
}

/**
 * 指纹三态验证（复用 publicLedger 的 LEDGER_STATUS 口径）。
 * 输出 { status, ok, mismatch, expected?, reported?, reason? }——永不抛。
 */
export function verifySignalEntry(entry) {
  if (!entry || typeof entry !== "object") {
    return { status: LEDGER_STATUS.UNDETERMINED, ok: false, mismatch: false, reason: "no_entry" };
  }
  if (!entry.fingerprint) {
    return { status: LEDGER_STATUS.UNDETERMINED, ok: false, mismatch: false, reason: "no_fingerprint" };
  }
  const spec = signalSpecFromEntry(entry);
  if (!spec) {
    return { status: LEDGER_STATUS.UNDETERMINED, ok: false, mismatch: false, reason: "invalid_entry" };
  }
  const v = verifyFingerprint(spec, entry.fingerprint);
  return {
    status: v.ok ? LEDGER_STATUS.VERIFIED : LEDGER_STATUS.MISMATCH,
    ok: v.ok,
    mismatch: v.mismatch,
    expected: v.expected,
    reported: v.reported,
  };
}

// ── 结算 ──

/**
 * 按 outcome 结算单条信号。outcome 缺省（undefined）时读 entry.outcome。
 * 输出 { status, rMultiple, returnPct, resolvedBy, reason? }：
 *   won/lost/even — 已结算（盈亏以每股 PnL 判定，方向显式）；
 *   open          — 无有效 outcome（诚实不变量 2：绝不计为胜/负）；
 *   unresolved    — 有 outcome 但缺 entryPrice 等无法结算（诚实呈现，不猜）。
 * 诚实不变量 3：无风险基准（缺 stop / stop==entry / stop≤0）→ rMultiple=null。
 */
export function gradeSignal(entry, outcome) {
  if (!entry || typeof entry !== "object") {
    return { status: "unresolved", rMultiple: null, returnPct: null, resolvedBy: null, reason: "entry_required" };
  }
  const o = outcome === undefined ? entry.outcome : normalizeOutcome(outcome);
  if (!o) return { status: "open", rMultiple: null, returnPct: null, resolvedBy: null };
  const entryPrice = posNum(entry.entryPrice);
  if (entryPrice === null) {
    return { status: "unresolved", rMultiple: null, returnPct: null, resolvedBy: o.resolvedBy, reason: "no_entry_price" };
  }
  const dir = entry.direction === "short" ? -1 : 1;
  const pnlPerShare = dir * (o.exitPrice - entryPrice);
  const returnPct = (pnlPerShare / entryPrice) * 100;
  const stop = entry.stopPrice;
  const hasRiskBasis = typeof stop === "number" && Number.isFinite(stop) && stop > 0 && stop !== entryPrice;
  const risk = hasRiskBasis ? Math.abs(entryPrice - stop) : 0;
  const rMultiple = risk > 0 ? pnlPerShare / risk : null; // 诚实不变量 3：绝不编造 R
  const status = pnlPerShare > 0 ? "won" : pnlPerShare < 0 ? "lost" : "even";
  return { status, rMultiple, returnPct, resolvedBy: o.resolvedBy };
}

// ── 汇总 ──

/**
 * 账本汇总（诚实不变量 5：无剔除亏损的开关；唯一选项 includeDemo）。
 * 输入：裸条目数组（混 demo/真实/坏形状均可，永不抛）。输出字段：
 *   total/invalid/demoCount/outcomeInvalid/counted — 数据质量与 demo 隔离（demoCount 永远上报）；
 *   closed/open/unresolved/wins/losses/even/winRate — 结算面（winRate 无 closed 时为 null）；
 *   cumulativeR/avgR/bestR/worstR/maxDrawdownR — R 面（仅含风险基准的已结算条目；
 *     回撤 = 按 issuedAt 时间序累计 R 曲线的峰谷差）；
 *   calibration — 置信度桶 → 实际胜率（even 计为非胜；桶内无样本 → actualWinRate null）；
 *   fingerprint — { verified, mismatch, undetermined } 三态计数（诚实单独呈现，不阻塞统计）。
 */
export function summarizeSignalLedger(entries = [], opts = {}) {
  const includeDemo = opts && opts.includeDemo === true;
  const out = {
    total: 0,
    invalid: 0,
    demoCount: 0,
    outcomeInvalid: 0,
    counted: 0,
    closed: 0,
    open: 0,
    unresolved: 0,
    wins: 0,
    losses: 0,
    even: 0,
    winRate: null,
    cumulativeR: null,
    avgR: null,
    bestR: null,
    worstR: null,
    maxDrawdownR: 0,
    calibration: [],
    fingerprint: { verified: 0, mismatch: 0, undetermined: 0 },
  };
  const rows = []; // { entry, grade, closed }
  for (const raw of Array.isArray(entries) ? entries : []) {
    out.total++;
    const norm = normalizeSignalEntry(raw);
    if (!norm.valid) {
      out.invalid++;
      continue;
    }
    const e = norm.entry;
    if (e.outcomeInvalid) out.outcomeInvalid++; // 数据质量计数在 demo 过滤之前（问题不因 demo 消失）
    if (e.demo) {
      out.demoCount++;
      if (!includeDemo) continue; // 诚实不变量 1：真实统计默认剔除 demo
    }
    out.counted++;
    const v = verifySignalEntry(e);
    out.fingerprint[v.status] = (out.fingerprint[v.status] || 0) + 1;
    const g = gradeSignal(e);
    if (g.status === "open") {
      out.open++;
      rows.push({ entry: e, grade: g, closed: false });
      continue;
    }
    if (g.status === "unresolved") {
      out.unresolved++;
      rows.push({ entry: e, grade: g, closed: false });
      continue;
    }
    out.closed++;
    if (g.status === "won") out.wins++;
    else if (g.status === "lost") out.losses++;
    else out.even++;
    rows.push({ entry: e, grade: g, closed: true });
  }
  if (out.closed > 0) out.winRate = out.wins / out.closed;
  // R 统计：只含有风险基准（rMultiple 为数值）的已结算条目
  const rRows = rows.filter((r) => r.closed && typeof r.grade.rMultiple === "number");
  if (rRows.length > 0) {
    let sum = 0;
    let best = -Infinity;
    let worst = Infinity;
    for (const r of rRows) {
      sum += r.grade.rMultiple;
      if (r.grade.rMultiple > best) best = r.grade.rMultiple;
      if (r.grade.rMultiple < worst) worst = r.grade.rMultiple;
    }
    out.cumulativeR = round4(sum);
    out.avgR = round4(sum / rRows.length);
    out.bestR = round4(best);
    out.worstR = round4(worst);
    // 最大回撤：按发行时间序（旧→新）累计 R 曲线（Node sort 稳定，同日期保持输入序）
    const chrono = [...rRows].sort((a, b) => (a.entry.issuedAt < b.entry.issuedAt ? -1 : a.entry.issuedAt > b.entry.issuedAt ? 1 : 0));
    let cum = 0;
    let peak = 0;
    let dd = 0;
    for (const r of chrono) {
      cum += r.grade.rMultiple;
      if (cum > peak) peak = cum;
      if (peak - cum > dd) dd = peak - cum;
    }
    out.maxDrawdownR = round4(dd);
  }
  // 置信度校准：桶 → 实际胜率（QL Signal Truth 第一级验证思想：说 70% 把握时实际赢多少）
  out.calibration = CONFIDENCE_BUCKETS.map((b) => {
    const hiLabel = Math.min(b.hi, 100);
    const members = rows.filter(
      (r) => r.closed && typeof r.entry.confidence === "number" && r.entry.confidence >= b.lo && r.entry.confidence < b.hi,
    );
    const wins = members.filter((r) => r.grade.status === "won").length;
    return {
      bucket: [b.lo, hiLabel],
      promisedMid: (b.lo + hiLabel) / 2,
      n: members.length,
      actualWinRate: members.length > 0 ? wins / members.length : null,
    };
  });
  return out;
}

export default summarizeSignalLedger;