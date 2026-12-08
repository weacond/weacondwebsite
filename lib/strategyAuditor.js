// lib/strategyAuditor.js — 本地隐私 AI「策略审计师」(strategy auditor brain)
//
// 设计目标（期权收益工厂「信任层」的核心增量）：
//   给定一个投稿 / 上架策略（回测指标 + 假设 + 风险等级 + 可选可执行规范），
//   用确定性纯函数算出「过拟合 / 可信度」结构化诊断（样本量 / 指标合理性 /
//   收益-风险匹配 / 假设披露 / 风险等级一致性 / 可复现性 / 破产概率），
//   再产出一段「接地上下文」喂给本地 LLM —— 让 LLM 只解读确定性事实、绝不编造。
//   架构 = 「确定性计算(JS) + LLM 只负责解释」，与 lib/copilot.js 完全同构：
//   可靠、可审计、反幻觉、零外部数据。
//
// 为什么要审计：散户最大陷阱是「看不懂一个 1000% 年化 / 夏普 5 的策略是不是过拟合 /
// 前视偏差 / 幸存者偏差」。本审计器把这套「可信度体检」做成确定性 + 可解释 + 本地化，
// 是 Weacond 区别于「裸策略市场」的信任壁垒。
//
// 隐私：全部在本地 / 服务端纯计算，不联网、不传策略数据；与 lib/ai.js 本地 WebGPU 路径一致。
// 全部为纯函数，可单元测试；SSR 安全（无网络 / 浏览器依赖）。
//
// 解耦：本模块自成一体，不依赖 lib/marketplace.js（避免把 DB 邻接逻辑带进纯大脑）；
//   只接受市场侧产出的策略形态（见 normalizeStrategyInput 的注释）。
//
// 全球优先：上下文与系统提示默认英文（lang 可切 "zh"），呼应「不定位中国市场」的全球化定位。
// 非投资建议：所有结论均为教育性解释，不给个性化买卖 / 择时建议。

// ─────────────────────────────────────────────────────────────────────────────
// 阈值（可解释、可调；缺省即产品默认）
//   量纲约定：sharpe / calmar 为原始值；winRate / maxDD / cagr / probRuin 归一为 0-1 分数
//   （输入若 >1.5 视为百分数自动 /100，兼容 backtest.js 的百分数口径与 0-1 分数口径）。
// ─────────────────────────────────────────────────────────────────────────────
export const THRESHOLDS = {
  minTradesGood: 50, // 样本 ≥ 50 笔 → 统计较可靠
  minTradesWarn: 30, // 样本 < 30 笔 → 警示（显著性不足）
  minTradesBad: 10, // 样本 < 10 笔 → 高风险（几乎无统计意义）
  maxPlausibleSharpe: 3.0, // 夏普 > 3 → 异常（长期样本上几乎不现实）
  moderateSharpeLo: 1.0, // 夏普 1-2 → 风险调整收益「合理良好」
  moderateSharpeHi: 2.0,
  maxPlausibleWinRate: 0.9, // 胜率 > 90% → 异常
  highReturnThreshold: 0.3, // 年化(CAGR) > 30%
  tinyMaxDDThreshold: 0.05, // 但最大回撤 < 5% → 可疑
  maxDDForLowRisk: 0.2, // 标 "low" 风险但最大回撤 > 20% → 矛盾
  lowProbRuin: 0.1, // < 10% → 可接受
  highProbRuin: 0.3, // > 30% → 警示
  penaltyBad: 30,
  penaltyWarn: 12,
  penaltyInfo: 4,
  trustHigh: 80, // ≥80 high_trust
  trustVerify: 50, // 50-79 verify
  trustCaution: 20, // 20-49 caution；<20 reject
};

// 数值清洗：非数 → 0（与 lib/copilot.js num 同口径）
function num(x) {
  const n = typeof x === "number" ? x : parseFloat(String(x));
  return Number.isFinite(n) ? n : 0;
}

// 四舍五入到 dp 位（缺省 2）；非有限 → 0；−0 规范化为 0（与 lib/copilot.js 同口径）
function round(n, dp = 2) {
  const v = typeof n === "number" && Number.isFinite(n) ? n : 0;
  const f = Math.pow(10, dp);
  const r = Math.round(v * f) / f;
  return r === 0 ? 0 : r;
}

// 百分比字符串，如 0.3 → "30.0%"（固定 1 位小数；round 兜底 −0 / 非有限）
function pct(x) {
  return `${round(num(x) * 100, 1).toFixed(1)}%`;
}

// 比率型指标归一为 0-1 分数：非有限 / 缺失 → null；>1.5（绝对值）视为百分数 /100。
// 兼容 backtest.js 的百分数口径（如 80）与 0-1 分数口径（如 0.8）两种输入。
function asFraction(v) {
  if (v == null) return null;
  let n = Number(v);
  if (!Number.isFinite(n)) return null;
  if (Math.abs(n) > 1.5) n = n / 100;
  return n;
}

// ─────────────────────────────────────────────────────────────────────────────
// 指标抽取：在 strategy.backtest 与 strategy 顶层两处、多套字段名中取首个有限数。
//   兼容 camelCase / snake_case（市场侧两种命名并存）；非数 / 字符串数字皆可解析。
//   取不到 → null。
// ─────────────────────────────────────────────────────────────────────────────
function pickMetric(strategy, candidates) {
  const srcs = [];
  const bt = strategy && strategy.backtest;
  if (bt && typeof bt === "object") srcs.push(bt);
  if (strategy && typeof strategy === "object") srcs.push(strategy);
  for (const src of srcs) {
    for (const key of candidates) {
      if (!Object.prototype.hasOwnProperty.call(src, key)) continue;
      const v = src[key];
      if (typeof v === "number" && Number.isFinite(v)) return v;
      if (v != null && v !== "" && Number.isFinite(Number(v))) return Number(v);
    }
  }
  return null;
}

// 该策略是否携带可执行规范（可被引擎重跑 → 可信度加分）。
// 兼容 lib/strategyExecution.js 的三种位置：executable / run / 顶层 strategyKey，
// 以及市场侧把 executable 嵌在 backtest jsonb 内的存法。轻量判断，不依赖 registry。
function hasExecutableSpec(strategy) {
  if (!strategy || typeof strategy !== "object") return false;
  const at = (o) =>
    o &&
    typeof o === "object" &&
    typeof (o.strategyKey ?? o.strategy_key) === "string" &&
    (o.strategyKey || o.strategy_key);
  const bt = strategy.backtest;
  return Boolean(
    at(strategy.executable) ||
      at(strategy.run) ||
      at(bt && bt.executable) ||
      at(bt && bt.run) ||
      at(strategy),
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 1) 输入归一：把任意形态的策略归一为审计用规范形。
//    接受：市场侧「公开策略」/ 完整投稿 / 裸指标对象三种形态；
//    风险等级须 ∈ RISK_LEVELS（与 lib/marketplace.js 同口径）；assumptions 归一为非空串数组。
// ─────────────────────────────────────────────────────────────────────────────
export const RISK_LEVELS = ["low", "medium", "high", "very-high"];

function normalizeAssumptions(v) {
  if (!Array.isArray(v)) return [];
  return v
    .map((x) => (typeof x === "string" ? x.trim() : ""))
    .filter(Boolean);
}

export function normalizeStrategyInput(strategy) {
  const s = strategy && typeof strategy === "object" ? strategy : {};
  const bt = s.backtest && typeof s.backtest === "object" ? s.backtest : null;

  const name =
    (typeof s.name === "string" && s.name.trim()) ||
    (typeof s.strategy_name === "string" && s.strategy_name.trim()) ||
    null;
  const category =
    (typeof s.category === "string" && s.category.trim()) ||
    (typeof s.strategy_category === "string" && s.strategy_category.trim()) ||
    null;

  const rawRisk = s.riskLevel ?? s.risk_level;
  const riskLevel = RISK_LEVELS.includes(rawRisk) ? rawRisk : null;
  const assumptions = normalizeAssumptions(s.assumptions);

  const sharpeRaw = pickMetric(s, ["sharpe", "sharpeRatio", "sharpe_ratio"]);
  const calmarRaw = pickMetric(s, ["calmar", "calmarRatio", "calmar_ratio"]);
  const cagrRaw = pickMetric(s, ["cagr", "CAGR", "cagrPct", "annualReturn"]);
  const probRuinRaw = pickMetric(s, ["probRuin", "prob_ruin", "probabilityOfRuin"]);
  const tradesRaw = pickMetric(s, [
    "trades",
    "numTrades",
    "num_trades",
    "tradeCount",
    "trade_count",
    "numTradesCount",
  ]);

  // 比率型字段归一为 0-1 分数（兼容百分数 / 分数双口径）
  const maxDD = asFraction(pickMetric(s, ["maxDD", "max_dd", "maxDrawdown", "max_drawdown"]));
  const winRate = asFraction(pickMetric(s, ["winRate", "win_rate", "winrate"]));

  const metrics = {
    sharpe: sharpeRaw != null ? round(sharpeRaw, 4) : null,
    maxDD,
    winRate,
    cagr: asFraction(cagrRaw),
    probRuin: asFraction(probRuinRaw),
    calmar: calmarRaw != null ? round(calmarRaw, 4) : null,
    trades: tradesRaw != null ? Math.trunc(tradesRaw) : null,
  };

  // 至少有一个核心指标（sharpe / maxDD / winRate / trades）→ 可审计
  const available =
    metrics.sharpe != null ||
    metrics.maxDD != null ||
    metrics.winRate != null ||
    metrics.trades != null;

  return {
    name,
    category,
    riskLevel,
    assumptions,
    hasExecutable: hasExecutableSpec(s),
    hasBacktest: !!bt,
    metrics,
    available,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 2) 各维度审计（确定性规则 → 结构化 flag { level, code, zh, en, detail }）
//    level ∈ { good, warn, bad, info }；每个 flag 自带双语文案 + 数值依据 detail。
// ─────────────────────────────────────────────────────────────────────────────

// 2.1 样本量
export function auditSampleSize(metrics, thresholds = THRESHOLDS) {
  const t = metrics && metrics.trades;
  if (t == null) {
    return [
      {
        level: "info",
        code: "no_sample",
        detail: null,
        zh: "未提供回测样本量（交易笔数）：无法评估统计显著性。",
        en: "No backtest sample size (number of trades) provided: statistical significance cannot be assessed.",
      },
    ];
  }
  if (t < thresholds.minTradesBad) {
    return [
      {
        level: "bad",
        code: "thin_sample_critical",
        detail: t,
        zh: `样本仅 ${t} 笔（<${thresholds.minTradesBad}）：统计上几乎无意义，回测结果可能是偶然。`,
        en: `Only ${t} trades (<${thresholds.minTradesBad}): statistically near-meaningless; results may be noise.`,
      },
    ];
  }
  if (t < thresholds.minTradesWarn) {
    return [
      {
        level: "warn",
        code: "thin_sample",
        detail: t,
        zh: `样本 ${t} 笔（<${thresholds.minTradesWarn}）：统计显著性不足，结论需更多样本支撑。`,
        en: `${t} trades (<${thresholds.minTradesWarn}): low statistical significance; conclusions need more data.`,
      },
    ];
  }
  return [
    {
      level: "good",
      code: "sufficient_sample",
      detail: t,
      zh: `样本 ${t} 笔（≥${thresholds.minTradesGood}）：统计上较可靠。`,
      en: `${t} trades (≥${thresholds.minTradesGood}): reasonably reliable on sample size.`,
    },
  ];
}

// 2.2 夏普合理性
export function auditSharpe(metrics, thresholds = THRESHOLDS) {
  const s = metrics && metrics.sharpe;
  if (s == null) return [];
  if (s > thresholds.maxPlausibleSharpe) {
    return [
      {
        level: "bad",
        code: "implausible_sharpe",
        detail: round(s, 2),
        zh: `夏普比率 ${round(s, 2)}（>${thresholds.maxPlausibleSharpe}）：异常高，常见于过拟合 / 前视偏差 / 幸存者偏差。`,
        en: `Sharpe ${round(s, 2)} (>${thresholds.maxPlausibleSharpe}): implausibly high — typical of overfitting, look-ahead, or survivorship bias.`,
      },
    ];
  }
  if (s >= thresholds.moderateSharpeLo && s <= thresholds.moderateSharpeHi) {
    return [
      {
        level: "good",
        code: "moderate_sharpe",
        detail: round(s, 2),
        zh: `夏普比率 ${round(s, 2)}：风险调整收益合理良好。`,
        en: `Sharpe ${round(s, 2)}: a healthy, realistic risk-adjusted return.`,
      },
    ];
  }
  return [];
}

// 2.3 胜率合理性
export function auditWinRate(metrics, thresholds = THRESHOLDS) {
  const w = metrics && metrics.winRate;
  if (w == null) return [];
  if (w > thresholds.maxPlausibleWinRate) {
    return [
      {
        level: "bad",
        code: "implausible_winrate",
        detail: round(w, 4),
        zh: `胜率 ${pct(w)}（>${pct(thresholds.maxPlausibleWinRate)}）：异常高，警惕幸存者偏差或参数过拟合。`,
        en: `Win rate ${pct(w)} (>${pct(thresholds.maxPlausibleWinRate)}): implausibly high — watch for survivorship bias or overfitting.`,
      },
    ];
  }
  return [];
}

// 2.4 收益-风险匹配：年化极高却回撤极小 → 可疑
export function auditReturnRiskMismatch(metrics, thresholds = THRESHOLDS) {
  const cagr = metrics && metrics.cagr;
  const mdd = metrics && metrics.maxDD;
  if (cagr == null || mdd == null) return [];
  if (cagr > thresholds.highReturnThreshold && mdd < thresholds.tinyMaxDDThreshold) {
    return [
      {
        level: "warn",
        code: "return_risk_mismatch",
        detail: { cagr: round(cagr, 4), maxDD: round(mdd, 4) },
        zh: `年化 ${pct(cagr)} 却最大回撤仅 ${pct(mdd)}：好得不真实，多为理想化假设或忽略滑点 / 费用。`,
        en: `CAGR ${pct(cagr)} yet max drawdown only ${pct(mdd)}: too good to be true — likely idealized assumptions or ignored slippage/fees.`,
      },
    ];
  }
  return [];
}

// 2.5 假设披露（反「裸策略」核心闸门）
export function auditAssumptions(normalized, _thresholds = THRESHOLDS) {
  const has = normalized && Array.isArray(normalized.assumptions) && normalized.assumptions.length > 0;
  if (has) {
    return [
      {
        level: "good",
        code: "assumptions_disclosed",
        detail: normalized.assumptions.length,
        zh: `已披露 ${normalized.assumptions.length} 条回测假设：可复核、较透明。`,
        en: `${normalized.assumptions.length} backtest assumption(s) disclosed: transparent and reviewable.`,
      },
    ];
  }
  return [
    {
      level: "warn",
      code: "missing_assumptions",
      detail: null,
      zh: "未声明回测假设：无法判断结果依赖哪些前提，裸策略可信度低。",
      en: "No backtest assumptions stated: cannot judge which premises the results depend on — a naked strategy, low trust.",
    },
  ];
}

// 2.6 风险等级一致性：自称 low 但回撤很深 → 矛盾
export function auditRiskLevelConsistency(normalized, thresholds = THRESHOLDS) {
  const riskLevel = normalized && normalized.riskLevel;
  const mdd = normalized && normalized.metrics && normalized.metrics.maxDD;
  if (riskLevel !== "low" || mdd == null) return [];
  if (mdd > thresholds.maxDDForLowRisk) {
    return [
      {
        level: "warn",
        code: "risk_level_mismatch",
        detail: { riskLevel, maxDD: round(mdd, 4) },
        zh: `风险等级标 low 但最大回撤 ${pct(mdd)}（>${pct(thresholds.maxDDForLowRisk)}）：与等级矛盾。`,
        en: `Labeled low risk but max drawdown ${pct(mdd)} (>${pct(thresholds.maxDDForLowRisk)}): inconsistent with the label.`,
      },
    ];
  }
  return [];
}

// 2.7 可复现性：携带可执行规范 → 可重跑（信任加分）
export function auditReproducibility(normalized, _thresholds = THRESHOLDS) {
  if (normalized && normalized.hasExecutable) {
    return [
      {
        level: "good",
        code: "reproducible",
        detail: null,
        zh: "携带可执行规范：可用引擎重跑，结果可独立复现。",
        en: "Carries an executable spec: the backtest can be re-run and independently reproduced.",
      },
    ];
  }
  return [
    {
      level: "info",
      code: "not_reproducible",
      detail: null,
      zh: "仅静态指标、无可执行规范：无法独立复现，建议谨慎。",
      en: "Static metrics only, no executable spec: cannot be independently reproduced — proceed with caution.",
    },
  ];
}

// 2.8 破产概率（仅当提供）
export function auditProbRuin(metrics, thresholds = THRESHOLDS) {
  const p = metrics && metrics.probRuin;
  if (p == null) return [];
  if (p > thresholds.highProbRuin) {
    return [
      {
        level: "warn",
        code: "high_prob_ruin",
        detail: round(p, 4),
        zh: `破产概率 ${pct(p)}（>${pct(thresholds.highProbRuin)}）：长期持有的本金归零风险偏高。`,
        en: `Probability of ruin ${pct(p)} (>${pct(thresholds.highProbRuin)}): elevated long-run capital-ruin risk.`,
      },
    ];
  }
  if (p < thresholds.lowProbRuin) {
    return [
      {
        level: "good",
        code: "low_prob_ruin",
        detail: round(p, 4),
        zh: `破产概率 ${pct(p)}（<${pct(thresholds.lowProbRuin)}）：本金归零风险较低。`,
        en: `Probability of ruin ${pct(p)} (<${pct(thresholds.lowProbRuin)}): low capital-ruin risk.`,
      },
    ];
  }
  return [];
}

// ─────────────────────────────────────────────────────────────────────────────
// 2.9 完整性指纹校验（反"展示 A、卖 B"核心闸门）。
//    消费预计算的 verifyFingerprint 结果 { ok, expected, reported, mismatch }（由 lib/backtest.js 产出），
//    本模块不依赖回测引擎，保持纯/解耦：调用方把校验结果注入即可。
//    - 无 integrity 入参 → 不产生 flag（向后兼容，不惩罚旧策略）；
//    - 匹配 → good "integrity_verified"；不匹配 → bad "integrity_mismatch"。
// ─────────────────────────────────────────────────────────────────────────────
function shortHash(h) {
  const s = String(h || "");
  return s.length > 16 ? `${s.slice(0, 8)}…${s.slice(-6)}` : s;
}

export function auditIntegrity(integrity, _thresholds = THRESHOLDS) {
  // 未提供校验结果：不评判（向后兼容）
  if (!integrity || typeof integrity !== "object") return [];
  if (integrity.ok) {
    return [
      {
        level: "good",
        code: "integrity_verified",
        detail: shortHash(integrity.expected),
        zh: `完整性指纹已校验：本结果可由相同「策略+参数+配置+数据区间」重算复现（${shortHash(integrity.expected)}）。`,
        en: `Integrity fingerprint verified: this result is reproducible from the same strategy+params+config+data window (${shortHash(integrity.expected)}).`,
      },
    ];
  }
  return [
    {
      level: "bad",
      code: "integrity_mismatch",
      detail: { expected: shortHash(integrity.expected), reported: shortHash(integrity.reported) },
      zh: `完整性指纹不匹配：上报指纹（${shortHash(integrity.reported)}）与重算值（${shortHash(integrity.expected)}）不符——可能被篡改或参数/数据已变。`,
      en: `Integrity fingerprint mismatch: reported (${shortHash(integrity.reported)}) does not match recomputed (${shortHash(integrity.expected)}) — possibly tampered or inputs changed.`,
    },
  ];
}

// ─────────────────────────────────────────────────────────────────────────────
// 3) 汇总全部 flag（顺序：good → info → warn → bad，便于阅读）。空输入 → []。
// ─────────────────────────────────────────────────────────────────────────────
export function runStrategyFlags(strategy, thresholds = THRESHOLDS, opts = {}) {
  const n = normalizeStrategyInput(strategy);
  const m = n.metrics;
  const collected = [
    ...auditSampleSize(m, thresholds),
    ...auditSharpe(m, thresholds),
    ...auditWinRate(m, thresholds),
    ...auditReturnRiskMismatch(m, thresholds),
    ...auditProbRuin(m, thresholds),
    ...auditAssumptions(n, thresholds),
    ...auditRiskLevelConsistency(n, thresholds),
    ...auditReproducibility(n, thresholds),
    ...auditIntegrity(opts.integrity, thresholds),
  ];
  const rank = { good: 0, info: 1, warn: 2, bad: 3 };
  return collected.sort((a, b) => (rank[a.level] ?? 9) - (rank[b.level] ?? 9));
}

// ─────────────────────────────────────────────────────────────────────────────
// 4) 由 flags 派生教育性建议；无任何关注点 → 持续监控兜底（非投资建议）。
// ─────────────────────────────────────────────────────────────────────────────
export function buildStrategySuggestions(flags, _thresholds = THRESHOLDS) {
  const s = [];
  const has = (code) => flags.some((f) => f.code === code);
  if (has("thin_sample") || has("thin_sample_critical")) {
    s.push({
      zh: "样本偏少：扩样或做样本外 / 走查回测后再下结论。",
      en: "Small sample: widen it or run out-of-sample / walk-forward before trusting.",
    });
  }
  if (has("implausible_sharpe") || has("implausible_winrate") || has("return_risk_mismatch")) {
    s.push({
      zh: "指标异常：先排查过拟合 / 前视 / 幸存者偏差，并补全交易成本与滑点假设。",
      en: "Implausible metrics: check for overfitting / look-ahead / survivorship, and include costs & slippage.",
    });
  }
  if (has("missing_assumptions")) {
    s.push({
      zh: "披露回测假设（数据源 / 区间 / 成本 / 再平衡频率）以提升可信度。",
      en: "Disclose assumptions (data source, period, costs, rebalance) to raise trust.",
    });
  }
  if (has("risk_level_mismatch")) {
    s.push({
      zh: "校准风险等级，使其与最大回撤 / 波动一致。",
      en: "Re-calibrate the risk level so it matches max drawdown / volatility.",
    });
  }
  if (has("not_reproducible")) {
    s.push({
      zh: "提供可执行规范（基于内置策略 + 参数），让他人能独立重跑。",
      en: "Provide an executable spec (a built-in strategy + params) so others can re-run it.",
    });
  }
  if (has("high_prob_ruin")) {
    s.push({
      zh: "降低单注规模或加止损，把破产概率压到可接受区间。",
      en: "Cut position size or add stops to bring ruin probability into an acceptable range.",
    });
  }
  if (has("integrity_mismatch")) {
    s.push({
      zh: "完整性指纹不匹配：核对上报指纹与重算值，排查参数/配置/数据是否被改动，或结果被篡改。",
      en: "Integrity mismatch: reconcile the reported vs recomputed fingerprint — check for tampered params/config/data or a manipulated result.",
    });
  }
  if (s.length === 0) {
    s.push({
      zh: "无可信度疑点；仍建议持续监控样本与指标随时间的变化。此为教育性解释，非投资建议。",
      en: "No trust red flags; keep monitoring sample & metrics over time. Educational only, not investment advice.",
    });
  }
  return s;
}

// ─────────────────────────────────────────────────────────────────────────────
// 5) 可信度裁决：从 flags 扣分算出 0-100 分 + 分档 + 双语摘要。
//    无核心指标 → band "insufficient"，trustScore null（无法评估）。
// ─────────────────────────────────────────────────────────────────────────────
const VERDICT_SUMMARY = {
  high_trust: {
    zh: "样本充分、指标可信、假设已披露——回测结果较可信。仅供参考，非投资建议。",
    en: "Sufficient sample, plausible metrics, assumptions disclosed — reasonably trustworthy. Educational only, not advice.",
  },
  verify: {
    zh: "存在若干需核实的疑点——建议结合样本量与假设自行复核。",
    en: "Several items need verification — check sample size and assumptions before trusting.",
  },
  caution: {
    zh: "指标异常或假设缺失——请谨慎对待此回测。",
    en: "Metrics look implausible or assumptions are missing — treat this backtest with caution.",
  },
  reject: {
    zh: "多项严重问题（如样本过少 + 指标异常）——可信度低。",
    en: "Multiple severe issues (e.g. tiny sample + implausible metrics) — low trust.",
  },
  insufficient: {
    zh: "缺少回测数据，无法评估可信度。",
    en: "No backtest data available to assess trustworthiness.",
  },
};

export function computeVerdict(flags, available, thresholds = THRESHOLDS) {
  if (!available) {
    return {
      band: "insufficient",
      trustScore: null,
      summaryZh: VERDICT_SUMMARY.insufficient.zh,
      summaryEn: VERDICT_SUMMARY.insufficient.en,
    };
  }
  let score = 100;
  for (const f of flags || []) {
    if (f.level === "bad") score -= thresholds.penaltyBad;
    else if (f.level === "warn") score -= thresholds.penaltyWarn;
    else if (f.level === "info") score -= thresholds.penaltyInfo;
    // good 不扣分
  }
  score = Math.max(0, Math.min(100, score));
  let band;
  if (score >= thresholds.trustHigh) band = "high_trust";
  else if (score >= thresholds.trustVerify) band = "verify";
  else if (score >= thresholds.trustCaution) band = "caution";
  else band = "reject";
  return {
    band,
    trustScore: score,
    summaryZh: VERDICT_SUMMARY[band].zh,
    summaryEn: VERDICT_SUMMARY[band].en,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 6) 顶层：策略输入 → 完整审计（strategy / metrics / flags / suggestions / verdict）。
// ─────────────────────────────────────────────────────────────────────────────
export function auditStrategy(strategy, opts = {}) {
  const thresholds = opts.thresholds || THRESHOLDS;
  const n = normalizeStrategyInput(strategy);
  const flags = runStrategyFlags(strategy, thresholds, { integrity: opts.integrity });
  const suggestions = buildStrategySuggestions(flags, thresholds);
  const verdict = computeVerdict(flags, n.available, thresholds);
  return {
    ok: n.available, // 是否可审计（有核心指标）
    strategy: {
      name: n.name,
      category: n.category,
      riskLevel: n.riskLevel,
      assumptions: n.assumptions,
      hasExecutable: n.hasExecutable,
    },
    metrics: n.metrics,
    flags,
    suggestions,
    verdict,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 7) LLM 接地：把审计事实拼成「可注入文本」+ 反幻觉系统提示（默认英文，全球优先）。
//    确定性事实由 JS 算好；LLM 只被允许引用这些事实，不得编造数字 / 指标 / 结论。
//    与 lib/copilot.js 的 buildCoPilotContext / buildCoPilotSystemPrompt 完全同构。
// ─────────────────────────────────────────────────────────────────────────────
export function buildStrategyAuditContext(audit, opts = {}) {
  const a = audit || auditStrategy({});
  const lang = opts.lang || "en"; // 全球优先：默认英文
  const m = a.metrics || {};
  const lines = [];
  lines.push("STRATEGY AUDIT (computed locally on the user's device; deterministic, no external data):");
  const name = a.strategy && a.strategy.name;
  const cat = a.strategy && a.strategy.category;
  const risk = a.strategy && a.strategy.riskLevel;
  lines.push(`- Strategy: ${name || "unnamed"}${cat ? ` (${cat})` : ""}, risk level: ${risk || "unspecified"}.`);
  const parts = [];
  if (m.sharpe != null) parts.push(`sharpe ${round(m.sharpe, 2)}`);
  if (m.maxDD != null) parts.push(`max drawdown ${pct(m.maxDD)}`);
  if (m.winRate != null) parts.push(`win rate ${pct(m.winRate)}`);
  if (m.cagr != null) parts.push(`CAGR ${pct(m.cagr)}`);
  if (m.probRuin != null) parts.push(`prob. of ruin ${pct(m.probRuin)}`);
  if (m.trades != null) parts.push(`${m.trades} trades`);
  if (m.calmar != null) parts.push(`calmar ${round(m.calmar, 2)}`);
  lines.push(`- Reported backtest: ${parts.length ? parts.join(", ") : "no metrics available"}.`);
  const v = a.verdict || {};
  lines.push(
    `- Audit verdict: ${v.band || "unknown"}${v.trustScore != null ? ` (trust score ${v.trustScore}/100)` : ""}.`,
  );
  if (Array.isArray(a.flags) && a.flags.length) {
    lines.push("- Findings: " + a.flags.map((f) => (lang === "zh" ? f.zh : f.en)).join(" "));
  }
  lines.push(
    `- Reproducibility: ${
      a.strategy && a.strategy.hasExecutable ? "reproducible (executable spec present)" : "static metrics only"
    }.`,
  );
  return lines.join("\n");
}

export function buildStrategyAuditSystemPrompt(context = "", opts = {}) {
  const lang = opts.lang || "en"; // 全球优先：默认英文
  const base =
    "You are Weacond's LOCAL strategy auditor. You run entirely on the user's device; " +
    "no strategy data, holdings, or messages ever leave it. " +
    "Hard rules:\n" +
    "1. Answer ONLY from the [Strategy audit] facts and sound, widely-accepted quantitative concepts; " +
    "if something is not there, say 'I'm not sure / more data is needed' — never fabricate.\n" +
    "2. Never give personalized buy/sell/timing advice; explain the strategy, its risks, and the audit findings. " +
    "Always note this is educational and not investment advice.\n" +
    "3. Every number you state must come from the audit block; cite which fact you used.\n" +
    "4. Be concise and step-by-step.";
  const langNote =
    lang === "zh" ? "5. 用用户语言（默认中文）回答。" : "5. Reply in the user's language (default English).";
  const out = base + "\n" + langNote;
  return context ? out + "\n\n[Strategy audit]\n" + context : out;
}

// 便捷一步：策略 → { audit, context, system }（UI 直接拿 system 喂本地 LLM）
export function buildStrategyAuditPrompt(strategy, opts = {}) {
  const audit = auditStrategy(strategy, opts);
  const context = buildStrategyAuditContext(audit, opts);
  const system = buildStrategyAuditSystemPrompt(context, opts);
  return { audit, context, system };
}