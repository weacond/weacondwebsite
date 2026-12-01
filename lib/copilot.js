// lib/copilot.js — 本地隐私 AI 副驾驶「大脑」(co-pilot brain)
//
// 设计目标（本地隐私 AI 投资副驾驶的核心增量）：
//   给定用户的持仓，用确定性纯函数算出结构化诊断（集中度 / 等效资产 / 市场敞口 / 风控 flags），
//   再产出一段「接地上下文」喂给本地 LLM —— 让 LLM 只解读确定性事实、绝不编造。
//   架构 = 「确定性计算(JS) + LLM 只负责解释」：可靠、可审计、反幻觉、零外部数据。
//
// 隐私：全部在本地 / 服务端纯计算，不联网、不传用户数据；与 lib/ai.js 本地 WebGPU 路径一致。
// 全部为纯函数，可单元测试；SSR 安全（无网络 / 浏览器依赖）。
//
// 全球优先：上下文与系统提示默认英文（lang 可切 "zh"），呼应「不定位中国市场」的全球化定位。
// 非投资建议：所有结论均为教育性解释，不给个性化买卖 / 择时建议。

import { herfindahlIndex, effectiveNumAssets } from "./portfolio.js";
import { weightedBeta, betaBand } from "./portfolioBeta.js";
import { valueAtRisk, expectedShortfall, monteCarloDrawdown } from "./risk.js";

// ─────────────────────────────────────────────────────────────────────────────
// 阈值（可解释、可调；缺省即产品默认）
// ─────────────────────────────────────────────────────────────────────────────
export const THRESHOLDS = {
  topHoldingWarn: 0.3, // 单票 ≥ 30% → 集中警示
  top3Warn: 0.7, // 前三 ≥ 70% → 集中
  effectiveLow: 4, // 等效资产 < 4 → 分散不足
  effectiveGood: 8, // 等效资产 ≥ 8 → 分散良好
  minHoldings: 10, // 标的数 < 10 → 提示分散（启发式）
};

// 数值清洗：非数 → 0（与 lib/portfolioBeta.js num 同口径）
function num(x) {
  const n = typeof x === "number" ? x : parseFloat(String(x));
  return Number.isFinite(n) ? n : 0;
}

// 四舍五入到 dp 位（缺省 2）；非有限 → 0；−0 规范化为 0（与 lib/portfolio.js 同口径）
function round(n, dp = 2) {
  const v = typeof n === "number" && Number.isFinite(n) ? n : 0;
  const f = Math.pow(10, dp);
  const r = Math.round(v * f) / f;
  return r === 0 ? 0 : r;
}

// 百分比字符串，如 0.3 → "30.0%"（固定 1 位小数，显示一致；round 仍兜底 −0/非有限）
function pct(x) {
  return `${round(num(x) * 100, 1).toFixed(1)}%`;
}

// ─────────────────────────────────────────────────────────────────────────────
// 1) 输入归一：把任意持仓输入归为 [{ ticker, weight, beta|null }]，weight 归一到和=1。
//    支持：数字数组（权重）/ 对象数组（ticker|name|symbol + weight|value|cost|position|shares+price + beta）
//    / { holdings|positions|assets: [...] } 包装。非有限 / 负权重置 0；全 0 时等权兜底；空 → []。
// ─────────────────────────────────────────────────────────────────────────────
export function normalizePortfolio(input) {
  let arr;
  if (input && typeof input === "object" && !Array.isArray(input)) {
    arr = input.holdings || input.positions || input.assets || [];
  } else {
    arr = Array.isArray(input) ? input : [];
  }

  const raw = arr
    .map((it, i) => {
      if (typeof it === "number") {
        return { ticker: `A${i + 1}`, weight: it > 0 ? it : 0, beta: null };
      }
      if (it && typeof it === "object") {
        const ticker = String(it.ticker || it.name || it.symbol || `A${i + 1}`);
        let weight;
        if (it.weight != null) weight = num(it.weight);
        else if (it.value != null || it.cost != null || it.position != null)
          weight = num(it.value != null ? it.value : it.cost != null ? it.cost : it.position);
        else if (it.shares != null || it.price != null) weight = num(it.shares) * num(it.price);
        else weight = 0;
        const beta = it.beta != null ? num(it.beta) : null;
        return { ticker, weight: weight > 0 ? weight : 0, beta };
      }
      return null;
    })
    .filter(Boolean);

  const n = raw.length;
  const sum = raw.reduce((s, it) => s + it.weight, 0);
  let weights;
  if (n === 0) {
    weights = raw.map(() => 0);
  } else if (sum > 0) {
    weights = raw.map((it) => it.weight / sum);
  } else {
    weights = raw.map(() => 1 / n); // 全 0 → 等权兜底
  }

  const items = raw.map((it, i) => ({ ticker: it.ticker, weight: weights[i], beta: it.beta }));
  return { items, count: n };
}

// ─────────────────────────────────────────────────────────────────────────────
// 2) 集中度诊断：HHI / 等效资产 / 最大单票 / 前三占比 / 分级。空 → band "none"。
// ─────────────────────────────────────────────────────────────────────────────
export function diagnoseConcentration(weights, thresholds = THRESHOLDS) {
  const w = (Array.isArray(weights) ? weights : []).filter(
    (x) => typeof x === "number" && Number.isFinite(x),
  );
  const n = w.length;
  if (n === 0) {
    return { n: 0, hhi: 0, effectiveAssets: 0, topHoldingShare: 0, top3Share: 0, band: "none" };
  }
  const hhi = herfindahlIndex(w);
  const eff = effectiveNumAssets(w);
  // 占比基于归一化权重（输入未必和=1；herfindahlIndex/effectiveNumAssets 内部已归一，此处对齐口径）
  const sum = w.reduce((a, b) => a + b, 0);
  const norm = sum > 0 ? w.map((x) => x / sum) : w.map(() => 1 / n);
  const sorted = [...norm].sort((a, b) => b - a);
  const topHoldingShare = sorted[0] || 0;
  const top3Share = sorted.slice(0, 3).reduce((a, b) => a + b, 0);
  let band = "concentrated";
  if (eff >= thresholds.effectiveGood) band = "diversified";
  else if (eff >= thresholds.effectiveLow) band = "moderate";
  return { n, hhi, effectiveAssets: eff, topHoldingShare, top3Share, band };
}

// ─────────────────────────────────────────────────────────────────────────────
// 3) 市场敞口诊断：组合 β = Σwᵢβᵢ + 分级（defensive/low/market/aggressive）。
//    无权重、或权重与 beta 长度不匹配、或未提供任何 beta → available:false。
// ─────────────────────────────────────────────────────────────────────────────
export function diagnoseExposure(weights, betas) {
  const w = Array.isArray(weights) ? weights : [];
  const n = w.length;
  const b = Array.isArray(betas) ? betas : [];
  if (n === 0 || b.length !== n) return { beta: 0, band: "unknown", available: false };
  const hasAnyBeta = b.some((x) => x != null);
  if (!hasAnyBeta) return { beta: 0, band: "unknown", available: false };
  const beta = weightedBeta(w, b.map((x) => (x == null ? 0 : num(x))));
  return { beta, band: betaBand(beta), available: true };
}

// ─────────────────────────────────────────────────────────────────────────────
// 4.5) 前向风险：用 lib/risk.js 的 VaR / CVaR / 前向 MDD 深化诊断。
//      on-device 无逐只收益率 → 用确定性 σ 估计（|β|×市场波动 + 集中度溢价）
//      生成 seeded 正态样本序列喂给 risk.js；结果是 σ 基模拟估计（教育性、非建议）。
// ─────────────────────────────────────────────────────────────────────────────
// 选项取数：非数 → 缺省；再夹到 [lo,hi]
function optNum(opts, key, def, lo, hi) {
  const raw = opts[key] != null ? num(opts[key]) : def;
  return Math.min(hi, Math.max(lo, raw));
}
// 确定性 seeded RNG（mulberry32）
function mulberry32(seed) {
  let a = Math.floor(seed) | 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// Box–Muller 生成 N 个 ~N(0, dailyVol²) 的确定性收益率样本
function normalSeries(dailyVol, n, seed = 1) {
  const rng = mulberry32(seed || 1);
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    let u1 = rng();
    const u2 = rng();
    if (u1 < 1e-12) u1 = 1e-12;
    out[i] = dailyVol * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  }
  return out;
}

// 前向风险估计：从诊断（β 敞口 + 集中度）推 σ，喂 risk.js 的 VaR/CVaR/前向 MDD。
// opts: { marketVol=0.15(年), annualDrift=0.08, horizon=252(交易日), nPaths=1000, seed=1 }
export function diagnosePortfolioRisk(diagnosis, opts = {}) {
  const d = diagnosis || {};
  const c = d.concentration || {};
  if (!c || !c.n) return null; // 无持仓 → 无前向风险
  const beta = d.exposure ? num(d.exposure.beta) : 0;
  const marketVol = optNum(opts, "marketVol", 0.15, 0, 1);
  const horizon = Math.floor(optNum(opts, "horizon", 252, 1, 504));
  const nPaths = Math.floor(optNum(opts, "nPaths", 1000, 1, 100000));
  const seed = Math.floor(optNum(opts, "seed", 1, 1, 1e9));
  // 集中度溢价：单票 > 30% → 尾部风险上升
  const topShare = c.topHoldingShare || 0;
  const concentrationUplift = topShare > 0.3 ? (topShare - 0.3) * 0.5 : 0;
  const annualVol = Math.abs(beta) * marketVol + concentrationUplift;
  const dailyVol = annualVol / Math.sqrt(252);
  // 1 日 95% VaR / CVaR（损失为正）
  const daySeries = normalSeries(dailyVol, 252, seed);
  const var95 = valueAtRisk(daySeries, 0.95);
  const cvar95 = expectedShortfall(daySeries, 0.95);
  // 前向 MDD 分位（蒙特卡洛）
  const mc = monteCarloDrawdown(daySeries, { nPaths, horizon, seed });
  const pick = (label) => {
    const x = (mc.maxDrawdown || []).find((r) => r.label === label);
    return x ? x.value : 0;
  };
  return {
    available: true,
    basis: "σ-based forward simulation on-device; educational, not advice",
    marketVol,
    annualVol,
    dailyVol,
    var95, // 1 日 95% VaR（损失为正）
    cvar95, // 1 日 95% CVaR
    mdd50: pick("50%"),
    mdd95: pick("95%"),
    horizon,
    nPaths,
    seed,
  };
}


// ─────────────────────────────────────────────────────────────────────────────
// 4) 风控 flag 引擎：确定性规则 → 结构化 flag（level/code + zh/en 文案）。空组合 → []。
// ─────────────────────────────────────────────────────────────────────────────
export function runFlagRules(diag, thresholds = THRESHOLDS) {
  const flags = [];
  const c = diag.concentration || { n: 0, band: "none" };
  const e = diag.exposure;
  const count = diag.count || c.n;
  if (!c.n) return flags;

  if (c.band === "diversified" && c.topHoldingShare < 0.15) {
    flags.push({
      level: "good",
      code: "well_diversified",
      zh: `组合分散良好：等效约 ${round(c.effectiveAssets)} 个标的，最大单票 ${pct(c.topHoldingShare)}。`,
      en: `Well diversified: ~${round(c.effectiveAssets)} effective holdings, largest single name ${pct(
        c.topHoldingShare,
      )}.`,
    });
  }
  if (c.topHoldingShare >= thresholds.topHoldingWarn) {
    flags.push({
      level: "warn",
      code: "single_name_concentration",
      zh: `单票占比 ${pct(c.topHoldingShare)}（≥30%）：非系统性风险偏高。`,
      en: `A single name is ${pct(c.topHoldingShare)} of the portfolio (≥30%): idiosyncratic risk is elevated.`,
    });
  }
  if (c.top3Share >= thresholds.top3Warn) {
    flags.push({
      level: "warn",
      code: "top3_concentration",
      zh: `前三大持仓占比 ${pct(c.top3Share)}（≥70%）：集中度高。`,
      en: `Top-3 names are ${pct(c.top3Share)} (≥70%): the book is concentrated.`,
    });
  }
  if (c.band === "concentrated") {
    flags.push({
      level: "warn",
      code: "under_diversified",
      zh: `等效资产约 ${round(c.effectiveAssets)} 个（<4）：分散不足。`,
      en: `Effective diversification ≈ ${round(c.effectiveAssets)} (<4): under-diversified.`,
    });
  }
  if (count > 0 && count < thresholds.minHoldings && c.band !== "diversified") {
    flags.push({
      level: "info",
      code: "few_holdings",
      zh: `仅 ${count} 个标的：通常 10+ 才接近充分分散。`,
      en: `Only ${count} holdings: 10+ is typically needed for broad diversification.`,
    });
  }
  if (e && e.available) {
    if (e.band === "aggressive") {
      flags.push({
        level: "warn",
        code: "aggressive_beta",
        zh: `市场敞口 β=${round(e.beta)}（激进）：对大盘更敏感。`,
        en: `Market exposure β=${round(e.beta)} (aggressive): more sensitive to market moves.`,
      });
    } else if (e.band === "defensive") {
      flags.push({
        level: "info",
        code: "defensive_beta",
        zh: `市场敞口 β=${round(e.beta)}（防御）：对大盘不敏感。`,
        en: `Market exposure β=${round(e.beta)} (defensive): less sensitive to market moves.`,
      });
    }
  }
  return flags;
}

// 由 flags 派生可执行（教育性）建议；无风险点则给「持续监控」兜底。
export function buildSuggestions(flags, _thresholds = THRESHOLDS) {
  const s = [];
  const has = (code) => flags.some((f) => f.code === code);
  if (has("single_name_concentration") || has("top3_concentration")) {
    s.push({
      zh: "考虑降低单一持仓权重，或加入低相关资产以降低非系统性风险。",
      en: "Consider reducing single-name weight or adding low-correlation assets to cut idiosyncratic risk.",
    });
  }
  if (has("under_diversified") || has("few_holdings")) {
    s.push({
      zh: "可用宽基 / 风险平价等配权提升等效资产数（见 /portfolio 组合优化器）。",
      en: "Broaden via index / risk-parity weights to raise effective holdings (see /portfolio).",
    });
  }
  if (has("aggressive_beta")) {
    s.push({
      zh: "可用低 β 资产或对冲把市场敞口降到目标区间。",
      en: "Dial exposure toward your target using low-β assets or hedging.",
    });
  }
  if (s.length === 0) {
    s.push({
      zh: "结构无明显风险点；持续监控集中度的变化。",
      en: "No structural red flags; keep monitoring concentration over time.",
    });
  }
  return s;
}

// ─────────────────────────────────────────────────────────────────────────────
// 5) 顶层：持仓输入 → 完整诊断（ok / holdings / concentration / exposure / flags / suggestions）。
// ─────────────────────────────────────────────────────────────────────────────
export function analyzePortfolio(input, opts = {}) {
  const thresholds = opts.thresholds || THRESHOLDS;
  const { items, count } = normalizePortfolio(input);
  const weights = items.map((it) => it.weight);
  const betas = items.map((it) => it.beta);
  const concentration = diagnoseConcentration(weights, thresholds);
  const exposure = diagnoseExposure(weights, betas);
  const flags = runFlagRules({ concentration, exposure, count }, thresholds);
  const suggestions = buildSuggestions(flags, thresholds);
  const risk = diagnosePortfolioRisk({ concentration, exposure }, opts);
  return {
    ok: count > 0,
    input: { count, hasBetas: items.some((it) => it.beta != null) },
    holdings: items.map((it) => ({
      ticker: it.ticker,
      weight: round(it.weight, 4),
      beta: it.beta,
    })),
    concentration,
    exposure,
    risk,
    flags,
    suggestions,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 8) 再平衡交易清单（续作⑥）：把诊断的「集中度」转成**可执行**动作。
//    给定当前权重 → 等权目标（1/n，纯本地、无需 per-asset 波动率/相关矩阵，
//    故不破坏「零外部数据」铁律；现有 riskParity/maxSharpe 优化器需 vol+corr，
//    on-device 无逐只收益率，不可跑）→ 逐标的 现/目标/Δ + buy/sell/hold。
//    再平衡是再分配：ΣΔ 理论=0（买=卖），turnover = Σ|Δ|（单边换手）。
//    PII-free：仅含 ticker + 数值权重，绝不夹带 creator_email / 假设 / 自由文本。教育性、非建议。
//    opts: { eps=1e-4（交易阈值，过滤 <eps 的噪音） }
// ─────────────────────────────────────────────────────────────────────────────
export function buildRebalancePlan(diagnosis, opts = {}) {
  const d = diagnosis || {};
  // 优先用诊断里的 holdings（已归一、已 round 4 位，是 analyzePortfolio 的规范输出）；
  // 缺失则回退原始 input 经 normalizePortfolio 归一。
  let items;
  if (Array.isArray(d.holdings) && d.holdings.length) {
    items = d.holdings.map((h) => ({
      ticker: String(h.ticker || h.name || h.symbol || "?"),
      weight: num(h.weight),
    }));
  } else {
    items = normalizePortfolio(d.input).items.map((it) => ({ ticker: it.ticker, weight: it.weight }));
  }
  const n = items.length;
  const eps = opts.eps != null ? num(opts.eps) : 1e-4;
  if (n < 1) {
    return { available: false, target: "equal", trades: [], activeTrades: [], turnover: 0, netFlow: 0 };
  }
  const targetWeight = 1 / n; // 等权目标
  const before = diagnoseConcentration(items.map((it) => it.weight));
  const after = diagnoseConcentration(items.map(() => targetWeight));
  const trades = items.map((it) => {
    const delta = targetWeight - it.weight;
    let action = "hold";
    if (delta > eps) action = "buy";
    else if (delta < -eps) action = "sell";
    return { ticker: it.ticker, from: round(it.weight, 4), to: round(targetWeight, 4), delta: round(delta, 4), action };
  });
  // 可执行清单：仅 buy/sell，按 |Δ| 降序（先做最大的调仓）
  const activeTrades = trades
    .filter((t) => t.action !== "hold")
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  const turnover = round(activeTrades.reduce((s, t) => s + Math.abs(t.delta), 0), 4);
  const netFlow = round(activeTrades.reduce((s, t) => s + t.delta, 0), 6); // 再分配守恒 → ≈0
  return {
    available: true,
    target: "equal",
    basis: "Equal-weight target from current holdings; deterministic, on-device, educational, not advice",
    n,
    targetWeight: round(targetWeight, 4),
    concentrationBefore: round(before.effectiveAssets, 2),
    concentrationAfter: round(after.effectiveAssets, 2),
    trades, // 完整清单（含 hold，输入序）
    activeTrades, // 仅 buy/sell，按 |Δ| 降序
    turnover,
    netFlow,
  };
}


// ─────────────────────────────────────────────────────────────────────────────
// 6) LLM 接地：把诊断事实拼成「可注入文本」+ 反幻觉系统提示（默认英文，全球优先）。
//    确定性事实由 JS 算好；LLM 只被允许引用这些事实，不得编造数字 / 价格 / 持仓。
// ─────────────────────────────────────────────────────────────────────────────
export function buildCoPilotContext(diagnosis, opts = {}) {
  const d = diagnosis || {};
  const c = d.concentration || {};
  if (!c.n) return ""; // 无持仓 → 无事实块（通用模式）
  const e = d.exposure || {};
  const lang = opts.lang || "en"; // 全球优先：默认英文
  const lines = [];
  lines.push(
    "PORTFOLIO DIAGNOSIS (computed locally on the user's device; deterministic, no external data):",
  );
  lines.push(`- Holdings: ${c.n ?? 0} (effective diversification ≈ ${round(c.effectiveAssets ?? 0)}).`);
  lines.push(
    `- Concentration: HHI ${round(c.hhi ?? 0, 4)}, largest single name ${pct(c.topHoldingShare ?? 0)}, top-3 ${pct(
      c.top3Share ?? 0,
    )} → ${c.band || "n/a"}.`,
  );
  if (e && e.available) {
    lines.push(`- Market exposure: beta ${round(e.beta ?? 0)} (${e.band}).`);
  }
  if (Array.isArray(d.flags) && d.flags.length) {
    lines.push("- Flags: " + d.flags.map((f) => f[lang] || f.en || f.zh).join(" "));
  }
  if (d.risk && d.risk.available) {
    lines.push(
      `- Forward risk (σ-based on-device estimate): 1-day 95% VaR ${pct(d.risk.var95)}, 95% CVaR ${pct(
        d.risk.cvar95,
      )}, forward 95% max drawdown ${pct(d.risk.mdd95)} over ${d.risk.horizon} trading days.`,
    );
  }
  return lines.join("\n");
}

export function buildCoPilotSystemPrompt(context = "", opts = {}) {
  const lang = opts.lang || "en"; // 全球优先：默认英文
  const base =
    "You are Weacond's LOCAL portfolio co-pilot. You run entirely on the user's device; " +
    "no data, holdings, or messages ever leave it. " +
    "Hard rules:\n" +
    "1. Answer ONLY from the [Portfolio diagnosis] facts and sound, widely-accepted investing concepts; " +
    "if something is not there, say 'I'm not sure / more data is needed' — never fabricate.\n" +
    "2. Never give personalized buy/sell/timing advice; explain concepts, risk, and diversification. " +
    "Always note this is educational and not investment advice.\n" +
    "3. Every number you state must come from the diagnosis block; cite which fact you used.\n" +
    "4. Be concise and step-by-step.";
  const langNote =
    lang === "zh" ? "5. 用用户语言（默认中文）回答。" : "5. Reply in the user's language (default English).";
  const out = base + "\n" + langNote;
  return context ? out + "\n\n[Portfolio diagnosis]\n" + context : out;
}

// 便捷一步：持仓 → { diagnosis, context, system }（UI 直接拿 system 喂本地 LLM）
export function buildCoPilotPrompt(input, opts = {}) {
  const diagnosis = analyzePortfolio(input, opts);
  const context = buildCoPilotContext(diagnosis, opts);
  const system = buildCoPilotSystemPrompt(context, opts);
  return { diagnosis, context, system };
}


// ─────────────────────────────────────────────────────────────────────────────
// 7) 文本解析：把用户粘贴的持仓文本解析成 normalizePortfolio 可吃的数组。
//    支持两种输入：
//      a) JSON：以 [ 或 { 开头 → JSON.parse（数组，或含 holdings|positions|assets 的对象）。
//      b) 逐行：每行 "TICKER [weight] [beta]"；只有 TICKER 则等权；# ; // 开头为注释。
//    纯函数、SSR 安全；JSON 解析失败则回退逐行；无内容 → []。
// ─────────────────────────────────────────────────────────────────────────────
export function parsePortfolioText(text) {
  let s = String(text || "").trim();
  if (!s) return [];
  const first = s[0];
  // a) JSON 分支
  if (first === "[" || first === "{") {
    try {
      const parsed = JSON.parse(s);
      if (Array.isArray(parsed)) return parsed;
      if (parsed && typeof parsed === "object") {
        const arr = parsed.holdings || parsed.positions || parsed.assets;
        if (Array.isArray(arr)) return arr;
      }
    } catch (e) {
      // 非法 JSON：剥掉首尾的括号/引号，回退逐行解析
      s = s.replace(/^[\[{"]+/, "").replace(/[\]}"]+$/, "").trim();
      if (!s) return [];
    }
  }
  // b) 逐行分支
  const out = [];
  for (const rawLine of s.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const c0 = line[0];
    if (c0 === "#" || c0 === ";" || c0 === "/") continue; // 注释
    const tokens = line.split(/\s+/);
    const ticker = tokens[0];
    if (!/[a-zA-Z0-9]/.test(ticker)) continue; // 必须含字母/数字
    const item = { ticker: ticker.toUpperCase() };
    if (tokens[1] != null && Number.isFinite(Number(tokens[1]))) item.weight = Number(tokens[1]);
    if (tokens[2] != null && Number.isFinite(Number(tokens[2]))) item.beta = Number(tokens[2]);
    out.push(item);
  }
  return out;
}


// ─────────────────────────────────────────────────────────────────────────────
// 9) CSV 导入：把「ticker,weight[,beta]」CSV（可带表头/注释/制表符）转成
//    parsePortfolioText 的「TICKER 权重 [β]」行再委托解析，复用同一套 ticker
//    归一 + 校验。JSON 数组由 parsePortfolioText 直接支持。
// ─────────────────────────────────────────────────────────────────────────────
export function parsePortfolioCSV(text) {
  if (!text || !String(text).trim()) return [];
  const rows = String(text)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const converted = [];
  for (const row of rows) {
    const c0 = row.charAt(0);
    if (c0 === "#" || c0 === ";" || c0 === "/") continue; // 注释
    const lower = row.toLowerCase();
    if (
      lower.startsWith("ticker,") ||
      lower.startsWith("symbol,") ||
      lower.startsWith("ticker\t") ||
      lower.startsWith("symbol\t")
    )
      continue; // 表头
    const cols = row.split(/[,\t]/).map((c) => c.trim());
    if (!cols[0] || !/[a-zA-Z0-9]/.test(cols[0])) continue; // 首列须含字母/数字
    const parts = [cols[0]];
    if (cols[1] !== undefined && cols[1] !== "") parts.push(cols[1]);
    if (cols[2] !== undefined && cols[2] !== "") parts.push(cols[2]);
    converted.push(parts.join(" "));
  }
  return parsePortfolioText(converted.join("\n"));
}
