// lib/tradeJournal.js — 行为交易日记 / 偏误与纪律审计器（Behavioural Trading Journal & Bias Auditor）
//
// 市场驱动（For Traders 2026 横评：行为类 AI「最被低估、且最贴近通过 prop 评估的一类」）：
//   散户 / 备考 prop 评估者最大痛点不是「哪个策略好」，而是「我为什么亏」——
//   报复性交易（revenge trading）、亏损后加仓（over-sizing / tilting）、偏离计划（plan drift）、
//   过度交易（churn）。本模块把交易日记（trades）做确定性体检，产出可解释的双语 flag + 纪律分 +
//   裁决，再接 LLM 只解读、绝不编造（与 lib/strategyAuditor.js 完全同构）。
//
// 设计：纯函数、确定性、可注入阈值（THRESHOLDS 可整组覆盖）、不依赖回测引擎（只吃已结算的交易流水）；
//   优雅降级（空 / 非数组 / 缺时间戳 / 缺风险字段 → 不抛、不 NaN，相应检测自动跳过）；隐私（只含
//   交易数字与行为标签，绝不外传、绝不联网，与 lib/ai.js 本地路径一致）；SSR / Edge 安全。
//   非投资建议：所有结论均为教育性行为反馈，不给个性化买卖 / 择时。
//
// 量纲约定：单笔风险以「账户占比分数」表示（plan.riskPct / pnlPct 若 >1.5 视为百分数自动 /100，
//   与 lib/strategyAuditor.js 的 asFraction 同口径）；时间用 ms 时间戳（入参可为 ms 数 / ISO 字符串）。
//
// flag 形态与 lib/strategyAuditor.js 一致：{ level, code, zh, en, detail }，level ∈ { good, info, warn, bad }。

// ─────────────────────────────────────────────────────────────────────────────
// 阈值（可解释、可调；缺省即产品默认；可由 runJournal(trades, thresholds) 整组覆盖）
// ─────────────────────────────────────────────────────────────────────────────
export const THRESHOLDS = {
  revengeWindowMs: 3600000, // 亏损平仓后 1 小时内再开仓 = 报复性交易窗口
  maxRiskPerTradePct: 0.02, // 单笔风险 > 账户 2% = 过度下注（绝对口径，风控红线）
  oversizeMultiple: 2, // 单笔风险 > 中位风险 × 2 = 加仓（相对口径，捕捉 tilting）
  churnTradesPerDay: 5, // 单日成交 > 5 笔 = 过度交易（churn）
  lossStreakWarn: 3, // 连亏 ≥ 3 笔 → 警示（情绪风险区）
  minTradesForStats: 5, // < 5 笔不足以做行为统计 → 裁决 "insufficient"
  // 纪律分惩罚（100 起扣，clamp [0,100]）
  penaltyBad: 18,
  penaltyWarn: 8,
  penaltyInfo: 3,
  // 分档（纪律分 ≥）
  excellentMin: 85,
  healthyMin: 65,
  needsWorkMin: 40,
  // 停止滞后判定：实际亏损超出计划风险的倍数（移动止损 / 扛单 / 没按纪律止损）
  stopSlippageMultiple: 1.5,
};

// ─────────────────────────────────────────────────────────────────────────────
// 数值 / 时间辅助（与 lib/strategyAuditor.js 的 num/round/asFraction 同口径）
// ─────────────────────────────────────────────────────────────────────────────

// 数值清洗：非数 → 0（与 strategyAuditor num 同口径）
function num(x) {
  const n = typeof x === "number" ? x : parseFloat(String(x));
  return Number.isFinite(n) ? n : 0;
}

// 四舍五入到 dp 位（缺省 4）；非有限 → 0；−0 规范化为 0
function round(n, dp = 4) {
  const v = typeof n === "number" && Number.isFinite(n) ? n : 0;
  const f = Math.pow(10, dp);
  const r = Math.round(v * f) / f;
  return r === 0 ? 0 : r;
}

// 时间戳归一为 ms：数 → 直接当 ms；ISO / 日期串 → Date.parse；非法 / 缺 → null（该笔不参与时间窗口检测）
function asMs(v) {
  if (v == null || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string") {
    if (/^-?\d+$/.test(v)) return Number(v); // 纯数字串（如 "1700000000000"）
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : t;
  }
  return null;
}

// 比率归一为 [0,1] 分数：|值|>1.5 视为百分数 /100；非有限 / 缺 → null（与 strategyAuditor asFraction 同口径）。
function asFrac(v) {
  if (v == null) return null;
  let n = Number(v);
  if (!Number.isFinite(n)) return null;
  n = Math.abs(n);
  if (n > 1.5) n = n / 100;
  return n;
}

// 计划风险（账户占比分数，[0,1]）：来自 plan.riskPct（或 risk_pct）；无计划 / 无风险 → null。
function plannedRiskOfTrade(t) {
  if (!t || typeof t !== "object") return null;
  const plan = t.plan && typeof t.plan === "object" ? t.plan : null;
  if (!plan) return null;
  return asFrac(plan.riskPct != null ? plan.riskPct : plan.risk_pct);
}

// 实际风险（账户占比分数，[0,1]）：来自 pnlPct（或 pnl_pct）→ |pnl|/accountBefore；不含 plan。
function realizedRiskOfTrade(t) {
  if (!t || typeof t !== "object") return null;
  const p = asFrac(t.pnlPct != null ? t.pnlPct : t.pnl_pct);
  if (p != null) return p;
  if (t.accountBefore != null && t.pnl != null && Number(t.accountBefore) > 0) {
    return Math.abs(Number(t.pnl)) / Number(t.accountBefore);
  }
  return null;
}

// 规范化一笔交易（缺失 / 非法字段 → 默认；绝不抛）。时间戳优先取 entryTime/entryDate，
// 平仓时间取 exitTime/exitDate；都缺则该笔不参与时间窗口检测。
// 计划风险与 actual 风险分源：plannedRisk 来自 plan.riskPct，realizedRisk 来自 pnlPct / |pnl| / account。
export function normalizeTrade(t) {
  const c = t && typeof t === "object" ? t : {};
  const sideRaw = c.side != null ? String(c.side).toLowerCase() : null;
  const side = sideRaw === "long" || sideRaw === "short" ? sideRaw : null;
  const plan = c.plan && typeof c.plan === "object" ? c.plan : null;
  const planned = plannedRiskOfTrade(c);
  const realized = realizedRiskOfTrade(c);
  return {
    id: c.id != null ? String(c.id) : null,
    side,
    entryMs: asMs(c.entryTime != null ? c.entryTime : c.entryDate != null ? c.entryDate : c.time),
    exitMs: asMs(c.exitTime != null ? c.exitTime : c.exitDate),
    pnl: Number.isFinite(Number(c.pnl)) ? Number(c.pnl) : 0,
    pnlPct: Number.isFinite(Number(c.pnlPct != null ? c.pnlPct : c.pnl_pct))
      ? Number(c.pnlPct != null ? c.pnlPct : c.pnl_pct)
      : null,
    accountBefore: Number.isFinite(Number(c.accountBefore)) ? Number(c.accountBefore) : null,
    size: Number.isFinite(Number(c.size)) ? Number(c.size) : null,
    tags: Array.isArray(c.tags) ? c.tags.map((x) => String(x)).filter(Boolean) : [],
    hasPlan: !!(plan && (plan.stop != null || plan.target != null || planned != null)),
    plannedRisk: planned, // 计划风险分数（[0,1]）或 null
    realizedRisk: realized, // 实际风险分数（[0,1]）或 null
    isLoss: c.pnl != null ? Number(c.pnl) < 0 : c.pnlPct != null ? Number(c.pnlPct) < 0 : false,
  };
}

// 排序副本（按 entryMs 升序；无时间戳的排在末尾、按原序稳定）。
function timeOrdered(normalized) {
  return normalized
    .map((t, i) => ({ t, i }))
    .sort((a, b) => {
      if (a.t.entryMs == null && b.t.entryMs == null) return a.i - b.i;
      if (a.t.entryMs == null) return 1;
      if (b.t.entryMs == null) return -1;
      return a.t.entryMs - b.t.entryMs;
    })
    .map((x) => x.t);
}

// 中位数（空 → null）
function median(arr) {
  const nums = (arr || []).filter((x) => Number.isFinite(x));
  if (nums.length === 0) return null;
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}
// ─────────────────────────────────────────────────────────────────────────────
// 2) 各行为检测器（确定性规则 → flag { level, code, zh, en, detail }）
//    每个检测器拆成「计数 helper + flag 包装」两层：计数 helper 供 runJournal 的 stats 复用，
//    flag 包装供单独单测；与 lib/strategyAuditor.js 的「维度审计」同构。
// ─────────────────────────────────────────────────────────────────────────────

const DAY_MS = 86400000;

// 百分比字符串，如 0.3 → "30.0%"（1 位小数；非有限 → "0.0%"）
function pct(x) {
  const r = round(num(x) * 100, 1);
  return `${r.toFixed(1)}%`;
}

// flag 工厂（统一形态）
function flag(level, code, zh, en, detail) {
  return { level, code, zh, en, detail };
}

// 2.1 报复性交易：亏损平仓后 revengeWindowMs 内再次开仓。
export function revengeCount(normalized, thresholds = THRESHOLDS) {
  const t = timeOrdered(normalized);
  let lastLossExit = null;
  let count = 0;
  for (const trade of t) {
    if (trade.entryMs != null && lastLossExit != null) {
      const gap = trade.entryMs - lastLossExit;
      if (gap >= 0 && gap <= thresholds.revengeWindowMs) count += 1;
    }
    if (trade.isLoss && trade.exitMs != null) lastLossExit = trade.exitMs;
  }
  return count;
}

// 2.2 亏损后加仓（tilting）：报复窗口内、且单笔风险 > 中位风险 × oversizeMultiple。
export function tiltingCount(normalized, thresholds = THRESHOLDS) {
  const t = timeOrdered(normalized);
  const medianR = median(t.map((x) => x.realizedRisk));
  if (medianR == null) return 0;
  let lastLossExit = null;
  let count = 0;
  for (const trade of t) {
    if (trade.entryMs != null && lastLossExit != null && trade.realizedRisk != null) {
      const gap = trade.entryMs - lastLossExit;
      if (gap >= 0 && gap <= thresholds.revengeWindowMs && trade.realizedRisk > medianR * thresholds.oversizeMultiple) {
        count += 1;
      }
    }
    if (trade.isLoss && trade.exitMs != null) lastLossExit = trade.exitMs;
  }
  return count;
}

// 2.3 绝对过度下注：单笔风险 > maxRiskPerTradePct。
export function oversizedCount(normalized, thresholds = THRESHOLDS) {
  const risks = normalized.map((x) => x.realizedRisk).filter((x) => x != null);
  return risks.filter((r) => r > thresholds.maxRiskPerTradePct).length;
}

// 2.4 无计划交易：hasPlan === false。
export function unplannedCount(normalized, _thresholds = THRESHOLDS) {
  return normalized.filter((x) => !x.hasPlan).length;
}

// 2.5 停止滞后 / 扛单：实际亏损风险 > 计划风险 × stopSlippageMultiple（同时有计划与实际风险）。
export function stoppedOutLateCount(normalized, thresholds = THRESHOLDS) {
  let count = 0;
  for (const trade of normalized) {
    if (
      trade.plannedRisk != null &&
      trade.realizedRisk != null &&
      trade.isLoss &&
      trade.realizedRisk > trade.plannedRisk * thresholds.stopSlippageMultiple
    ) {
      count += 1;
    }
  }
  return count;
}

// 2.6 过度交易日：单日成交 > churnTradesPerDay（无时间戳的笔不计入）。
export function churnDayCount(normalized, thresholds = THRESHOLDS) {
  const byDay = new Map();
  for (const trade of normalized) {
    if (trade.entryMs == null) continue;
    const day = Math.floor(trade.entryMs / DAY_MS);
    byDay.set(day, (byDay.get(day) || 0) + 1);
  }
  return [...byDay.values()].filter((n) => n > thresholds.churnTradesPerDay).length;
}

// 2.7 连亏 / 连胜（按时间序）
function streaks(normalized) {
  const t = timeOrdered(normalized);
  let maxLoss = 0;
  let maxWin = 0;
  let curLoss = 0;
  let curWin = 0;
  for (const trade of t) {
    const win = trade.pnl > 0 || (trade.pnlPct != null && trade.pnlPct > 0);
    if (trade.isLoss) {
      curLoss += 1;
      curWin = 0;
      if (curLoss > maxLoss) maxLoss = curLoss;
    } else if (win) {
      curWin += 1;
      curLoss = 0;
      if (curWin > maxWin) maxWin = curWin;
    } else {
      curLoss = 0;
      curWin = 0;
    }
  }
  return { maxLoss, maxWin };
}

// 把「计数 + 等级策略」映射为 flag 列表（计数为 0 → 无 flag；≥3 → bad；1-2 → warn）
function countFlag(count, code, zhTemplate, enTemplate) {
  if (count === 0) return [];
  const level = count >= 3 ? "bad" : "warn";
  return [flag(level, code, zhTemplate(count), enTemplate(count), count)];
}
export function detectRevenge(normalized, thresholds = THRESHOLDS) {
  const c = revengeCount(normalized, thresholds);
  if (c === 0) return [];
  const h = Math.max(1, Math.round((thresholds.revengeWindowMs / 3600000) * 10) / 10);
  return countFlag(c, "revenge_trading",
    (n) => `检测到 ${n} 笔报复性交易（亏损平仓后 ${h} 小时内重新开仓）。`,
    (n) => `${n} revenge trade(s): re-entered within ${h}h of a losing close.`);
}

export function detectOversizedAfterLoss(normalized, thresholds = THRESHOLDS) {
  const c = tiltingCount(normalized, thresholds);
  if (c === 0) return [];
  return countFlag(c, "oversized_after_loss",
    (n) => `检测到 ${n} 笔「亏损后加仓」(tilting)：风险超中位 ${thresholds.oversizeMultiple} 倍。`,
    (n) => `${n} over-sized-after-loss trade(s) (tilting): >${thresholds.oversizeMultiple}× median risk.`);
}

export function detectOversizedAbsolute(normalized, thresholds = THRESHOLDS) {
  const risks = normalized.map((x) => x.realizedRisk).filter((x) => x != null);
  if (risks.length === 0) return [];
  const c = risks.filter((r) => r > thresholds.maxRiskPerTradePct).length;
  if (c === 0) {
    return [flag("good", "sized_well",
      `全部 ${risks.length} 笔风险 ≤ 账户 ${pct(thresholds.maxRiskPerTradePct)}（风控达标）。`,
      `All ${risks.length} trades within the ${pct(thresholds.maxRiskPerTradePct)} per-trade risk budget.`,
      risks.length)];
  }
  const level = c >= 3 ? "bad" : "warn";
  return [flag(level, "oversized_absolute",
    `${c}/${risks.length} 笔风险 > 账户 ${pct(thresholds.maxRiskPerTradePct)}（突破单注风控红线）。`,
    `${c}/${risks.length} trades exceed the ${pct(thresholds.maxRiskPerTradePct)} per-trade risk budget.`,
    c)];
}

export function detectUnplanned(normalized, thresholds = THRESHOLDS) {
  const total = normalized.length;
  if (total === 0) return [];
  const c = unplannedCount(normalized, thresholds);
  if (c === 0) {
    return [flag("good", "planned_trades",
      `全部 ${total} 笔均带交易计划（止损 / 目标 / 风险）。`,
      `All ${total} trades had a plan (stop/target/risk).`,
      total)];
  }
  const ratio = c / total;
  const level = ratio >= 0.5 ? "bad" : "warn";
  return [flag(level, "unplanned_trades",
    `${c}/${total} 笔无交易计划（无止损 / 目标）——纪律缺口。`,
    `${c}/${total} trades had no plan (no stop/target) — a discipline gap.`,
    { unplanned: c, total, ratio: round(ratio, 2) })];
}

export function detectStoppedOutLate(normalized, thresholds = THRESHOLDS) {
  const c = stoppedOutLateCount(normalized, thresholds);
  if (c === 0) return [];
  return [flag("warn", "stopped_out_late",
    `${c} 笔实际亏损超计划风险 ${thresholds.stopSlippageMultiple} 倍（疑似移动止损 / 扛单 / 未按纪律止损）。`,
    `${c} trade(s) lost > ${thresholds.stopSlippageMultiple}× planned risk (likely moved stop / ran it).`,
    c)];
}

export function detectChurn(normalized, thresholds = THRESHOLDS) {
  const c = churnDayCount(normalized, thresholds);
  if (c === 0) return [];
  return [flag("warn", "churn_days",
    `${c} 个交易日单日成交 > ${thresholds.churnTradesPerDay} 笔（过度交易 / 手续费与情绪损耗）。`,
    `${c} day(s) with > ${thresholds.churnTradesPerDay} trades (over-trading / churn).`,
    c)];
}

export function detectLossStreak(normalized, thresholds = THRESHOLDS) {
  const { maxLoss } = streaks(normalized);
  if (maxLoss < thresholds.lossStreakWarn) return [];
  return [flag("warn", "long_loss_streak",
    `出现 ${maxLoss} 笔连续亏损（≥${thresholds.lossStreakWarn}）——情绪风险区，警惕报复性交易。`,
    `${maxLoss}-trade losing streak (≥${thresholds.lossStreakWarn}) — emotional-risk zone; watch for revenge.`,
    maxLoss)];
}
// ─────────────────────────────────────────────────────────────────────────────
// 3) 汇总统计 + 纪律分 + 裁决（与 lib/strategyAuditor.js 的 verdict 同构）
// ─────────────────────────────────────────────────────────────────────────────

function buildStats(normalized, thresholds = THRESHOLDS) {
  const total = normalized.length;
  let wins = 0;
  let losses = 0;
  let be = 0;
  let sumWin = 0;
  let sumLoss = 0;
  for (const tr of normalized) {
    const w = tr.pnl > 0 || (tr.pnlPct != null && tr.pnlPct > 0);
    if (tr.isLoss) {
      losses += 1;
      sumLoss += Math.abs(tr.pnl);
    } else if (w) {
      wins += 1;
      sumWin += tr.pnl;
    } else be += 1;
  }
  const avgWin = wins ? sumWin / wins : 0;
  const avgLoss = losses ? sumLoss / losses : 0;
  const { maxLoss, maxWin } = streaks(normalized);
  return {
    totalTrades: total,
    wins,
    losses,
    breakEven: be,
    winRate: total ? round(wins / total, 4) : 0,
    avgWin: round(avgWin, 2),
    avgLoss: round(avgLoss, 2),
    payoff: avgLoss ? round(avgWin / avgLoss, 2) : 0,
    maxLossStreak: maxLoss,
    maxWinStreak: maxWin,
    revengeCount: revengeCount(normalized, thresholds),
    tiltingCount: tiltingCount(normalized, thresholds),
    oversizedCount: oversizedCount(normalized, thresholds),
    unplannedCount: unplannedCount(normalized, thresholds),
    churnDayCount: churnDayCount(normalized, thresholds),
    stoppedOutLateCount: stoppedOutLateCount(normalized, thresholds),
  };
}

// 纪律分：100 起，按 flag 等级扣分（bad/warn/info），good 不扣；clamp [0,100]。
export function disciplineScore(flags, thresholds = THRESHOLDS) {
  let score = 100;
  for (const f of flags || []) {
    if (f.level === "bad") score -= thresholds.penaltyBad;
    else if (f.level === "warn") score -= thresholds.penaltyWarn;
    else if (f.level === "info") score -= thresholds.penaltyInfo;
  }
  return Math.max(0, Math.min(100, score));
}

const VERDICT_SUMMARY = {
  excellent: {
    zh: "行为纪律优秀：无报复 / 加仓 / 偏离计划等红旗。仅供参考，非投资建议。",
    en: "Excellent discipline: no revenge / over-sizing / plan-drift red flags. Educational only, not advice.",
  },
  healthy: {
    zh: "行为纪律健康：存在个别可改进点，整体可控。",
    en: "Healthy discipline: minor items to improve, overall in control.",
  },
  needs_work: {
    zh: "存在明显行为红旗（如报复 / 加仓 / 无计划）——建议加强纪律。",
    en: "Notable behavioural red flags (e.g. revenge / over-sizing / no plan) — tighten discipline.",
  },
  chaotic: {
    zh: "多项严重行为红旗——交易纪律失控，建议暂停并复盘。",
    en: "Multiple severe behavioural red flags — discipline out of control; pause and review.",
  },
  insufficient: {
    zh: "交易样本过少（< 5 笔），无法评估行为纪律。",
    en: "Too few trades (<5) to assess behavioural discipline.",
  },
};

export function computeVerdict(score, ok, thresholds = THRESHOLDS) {
  if (!ok || score == null) {
    return {
      band: "insufficient",
      disciplineScore: null,
      summaryZh: VERDICT_SUMMARY.insufficient.zh,
      summaryEn: VERDICT_SUMMARY.insufficient.en,
    };
  }
  let band;
  if (score >= thresholds.excellentMin) band = "excellent";
  else if (score >= thresholds.healthyMin) band = "healthy";
  else if (score >= thresholds.needsWorkMin) band = "needs_work";
  else band = "chaotic";
  return {
    band,
    disciplineScore: score,
    summaryZh: VERDICT_SUMMARY[band].zh,
    summaryEn: VERDICT_SUMMARY[band].en,
  };
}
// ─────────────────────────────────────────────────────────────────────────────
// 4) 教育性建议（由 flags 派生；无关注点 → 保持纪律兜底；非投资建议）
// ─────────────────────────────────────────────────────────────────────────────

export function buildJournalSuggestions(flags) {
  const s = [];
  const has = (code) => flags.some((f) => f.code === code);
  if (has("revenge_trading")) {
    s.push({
      zh: "出现报复性交易：设「亏损后强制冷却期」，或连亏 N 笔即停手，避免情绪单。",
      en: "Revenge trades present: impose a mandatory cool-down after a loss, or stop after N losses — avoid emotional re-entry.",
    });
  }
  if (has("oversized_after_loss")) {
    s.push({
      zh: "亏损后加仓（tilting）：把单笔风险锁死在账户固定比例，亏损后绝不加仓。",
      en: "Tilting after losses: lock per-trade risk to a fixed account fraction; never add after a loss.",
    });
  }
  if (has("oversized_absolute")) {
    s.push({
      zh: "存在超风控红线的单注：把单笔风险压到 ≤ 2% 并严格执行。",
      en: "Some trades breach the risk budget: cap per-trade risk at ≤2% and enforce it.",
    });
  }
  if (has("unplanned_trades")) {
    s.push({
      zh: "部分交易无计划：开仓前写下入场 / 止损 / 目标 / 风险，无计划不开仓。",
      en: "Some trades had no plan: write entry/stop/target/risk before entry; no plan, no trade.",
    });
  }
  if (has("stopped_out_late")) {
    s.push({
      zh: "存在移动止损 / 扛单：预设止损即纪律，到价就走，别「再等等」。",
      en: "Stopped-out-late trades: a preset stop is discipline — hit it and exit, don't wait.",
    });
  }
  if (has("churn_days")) {
    s.push({
      zh: "存在过度交易日：减少日内频繁操作，手续费与滑点会侵蚀小 edge。",
      en: "Over-trading days: cut intraday frequency — fees and slippage erode small edges.",
    });
  }
  if (has("long_loss_streak")) {
    s.push({
      zh: "出现较长连亏：连亏后降仓 / 暂停，避免情绪放大。",
      en: "Long losing streaks: reduce size or pause after a streak to avoid an emotional blow-up.",
    });
  }
  if (s.length === 0) {
    s.push({
      zh: "暂无行为红旗：继续保持「有计划、按风险下注、不报复」的纪律。此为教育性反馈，非投资建议。",
      en: "No behavioural red flags: keep planning, sizing to risk, and avoiding revenge. Educational feedback, not advice.",
    });
  }
  return s;
}

// ─────────────────────────────────────────────────────────────────────────────
// 5) 顶层：交易日记 → 完整审计（ok / flags / stats / 纪律分 / 裁决 / 建议）
//    镜像 runJournal 主线：纯逻辑、graceful（非数组 → 空、不抛）。
// ─────────────────────────────────────────────────────────────────────────────

export function runJournal(trades, thresholds = THRESHOLDS) {
  const t = thresholds || THRESHOLDS;
  const normalized = (Array.isArray(trades) ? trades : []).map(normalizeTrade);
  const flags = [
    ...detectRevenge(normalized, t),
    ...detectOversizedAfterLoss(normalized, t),
    ...detectOversizedAbsolute(normalized, t),
    ...detectUnplanned(normalized, t),
    ...detectStoppedOutLate(normalized, t),
    ...detectChurn(normalized, t),
    ...detectLossStreak(normalized, t),
  ];
  const hasNeg = flags.some((f) => f.level === "bad" || f.level === "warn");
  if (!hasNeg && normalized.length >= t.minTradesForStats) {
    flags.push(
      flag(
        "good",
        "disciplined_trading",
        `无行为红旗（${normalized.length} 笔）——交易纪律良好。`,
        `No behavioural red flags (${normalized.length} trades) — disciplined.`,
        null,
      ),
    );
  }
  const rank = { good: 0, info: 1, warn: 2, bad: 3 };
  flags.sort((a, b) => (rank[a.level] ?? 9) - (rank[b.level] ?? 9));
  const stats = buildStats(normalized, t);
  const ok = normalized.length >= t.minTradesForStats;
  const score = ok ? disciplineScore(flags, t) : null;
  const verdict = computeVerdict(score, ok, t);
  const suggestions = buildJournalSuggestions(flags);
  return {
    ok,
    trades: normalized.length,
    flags,
    stats,
    disciplineScore: score,
    verdict,
    suggestions,
  };
}
// ─────────────────────────────────────────────────────────────────────────────
// 6) LLM 接地：把审计事实拼成「可注入文本」+ 反幻觉系统提示（默认英文，全球优先）。
//    确定性事实由 JS 算好；LLM 只被允许引用这些事实，不得编造数字 / 交易 / 结论。
//    与 lib/strategyAuditor.js 的 buildStrategyAuditContext/SystemPrompt 完全同构。
// ─────────────────────────────────────────────────────────────────────────────

export function buildJournalContext(audit, opts = {}) {
  const a = audit || runJournal([]);
  const lang = opts.lang || "en";
  const s = a.stats || {};
  const lines = [];
  lines.push("TRADING JOURNAL BEHAVIOUR AUDIT (computed locally on the user's device; deterministic, no external data):");
  lines.push(`- Trades: ${s.totalTrades || 0} (wins ${s.wins || 0}, losses ${s.losses || 0}, break-even ${s.breakEven || 0}).`);
  lines.push(`- Win rate ${pct(s.winRate || 0)}, payoff ${s.payoff ?? 0}, max loss streak ${s.maxLossStreak || 0}.`);
  const v = a.verdict || {};
  lines.push(
    `- Discipline verdict: ${v.band || "unknown"}${v.disciplineScore != null ? ` (score ${v.disciplineScore}/100)` : ""}.`,
  );
  lines.push(
    `- Behavioural counts: revenge ${s.revengeCount || 0}, over-sized-after-loss ${s.tiltingCount || 0}, ` +
      `over-sized ${s.oversizedCount || 0}, unplanned ${s.unplannedCount || 0}, churn days ${s.churnDayCount || 0}, ` +
      `stopped-out-late ${s.stoppedOutLateCount || 0}.`,
  );
  if (Array.isArray(a.flags) && a.flags.length) {
    lines.push("- Findings: " + a.flags.map((f) => (lang === "zh" ? f.zh : f.en)).join(" "));
  }
  return lines.join("\n");
}

export function buildJournalSystemPrompt(context = "", opts = {}) {
  const lang = opts.lang || "en";
  const base =
    "You are Weacond's LOCAL trading-journal behaviour coach. You run entirely on the user's device; " +
    "no trades, balances, or messages ever leave it. " +
    "Hard rules:\n" +
    "1. Answer ONLY from the [Trading journal] facts and widely-accepted behavioural-finance concepts; " +
    "if something is not there, say 'I'm not sure / more data is needed' — never fabricate numbers or trades.\n" +
    "2. Never give personalized buy/sell/timing advice; explain the behavioural findings and how to improve discipline. " +
    "Always note this is educational and not investment advice.\n" +
    "3. Every number you state must come from the journal block; cite which fact you used.\n" +
    "4. Be concise, empathetic, and action-oriented.";
  const langNote = lang === "zh" ? "5. 用用户语言（默认中文）回答。" : "5. Reply in the user's language (default English).";
  const out = base + "\n" + langNote;
  return context ? out + "\n\n[Trading journal]\n" + context : out;
}

// 便捷一步：交易日记 → { audit, context, system }（UI 直接拿 system 喂本地 LLM）
export function buildJournalPrompt(trades, opts = {}) {
  const audit = runJournal(trades, opts.thresholds);
  const context = buildJournalContext(audit, opts);
  const system = buildJournalSystemPrompt(context, opts);
  return { audit, context, system };
}

// 测试用：导出内部原语（便于锚定行为检测与纪律分）
export const __test = {
  THRESHOLDS,
  pct,
  asMs,
  asFrac,
  plannedRiskOfTrade,
  realizedRiskOfTrade,
  median,
  streaks,
  timeOrdered,
  buildStats,
  flag,
};