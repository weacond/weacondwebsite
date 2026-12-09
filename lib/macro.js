// 宏观分析模块
// 分析宏观因子对投资组合的影响
// 支持: 利率、通胀、就业、VIX、信用利差

/**
 * 宏观因子定义
 */
export const MACRO_FACTORS = {
  rates: {
    name: "利率",
    nameEn: "Interest Rates",
    impact: "影响折现率，对成长股影响最大",
    impactEn: "Affects discount rates, biggest impact on growth stocks",
    sensitivity: {
      growth: -0.8,   // 成长股对利率最敏感
      value: 0.2,
      bonds: -1.0,    // 债券价格与利率反向
      cash: 0.0,
    },
  },
  inflation: {
    name: "通胀",
    nameEn: "Inflation",
    impact: "侵蚀购买力，利好价值股和商品",
    impactEn: "Erodes purchasing power, benefits value and commodities",
    sensitivity: {
      growth: -0.3,
      value: 0.5,
      bonds: -0.6,
      cash: -0.4,
    },
  },
  employment: {
    name: "就业",
    nameEn: "Employment",
    impact: "经济强弱指示器，影响消费和盈利",
    impactEn: "Economic strength indicator, affects consumption and earnings",
    sensitivity: {
      growth: 0.4,
      value: 0.5,
      bonds: 0.1,
      cash: 0.0,
    },
  },
  vix: {
    name: "VIX恐慌指数",
    nameEn: "VIX",
    impact: "波动率代理，高VIX利好对冲策略",
    impactEn: "Volatility proxy, high VIX benefits hedging",
    sensitivity: {
      growth: -0.7,
      value: -0.3,
      bonds: 0.2,
      cash: 0.5,
    },
  },
  credit_spread: {
    name: "信用利差",
    nameEn: "Credit Spread",
    impact: "企业信用风险，扩张时衰退概率上升",
    impactEn: "Corporate credit risk, widening indicates recession risk",
    sensitivity: {
      growth: -0.6,
      value: -0.4,
      bonds: 0.3,
      cash: 0.4,
    },
  },
};

/**
 * 宏观状态评估
 * @param {Object} indicators - { rates, inflation, employment, vix, credit_spread }
 * @returns {Object} 宏观状态和建议
 */
export function assessMacroState(indicators = {}) {
  const {
    _rates = 4.5,        // 联邦基金利率
    _inflation = 3.2,    // CPI YoY
    _employment = 100,   // 就业指数（100为基准）
    _vix = 18,           // VIX
    _credit_spread = 1.2, // 信用利差
  } = indicators;

  const riskScore = calculateRiskScore(indicators);
  const regime = getMarketRegime(indicators);
  const suggestions = getAllocationSuggestions(regime, riskScore);

  return {
    riskScore,
    regime,
    suggestions,
    indicators,
    timestamp: new Date().toISOString(),
  };
}

/**
 * 计算风险评分 (0-100)
 */
function calculateRiskScore({ vix = 18, credit_spread = 1.2, rates = 4.5, inflation = 3.2 }) {
  let score = 50; // 基准

  // VIX 越高越危险
  if (vix > 30) score += 20;
  else if (vix > 20) score += 10;
  else if (vix < 15) score -= 10;

  // 信用利差越宽越危险
  if (credit_spread > 2.5) score += 20;
  else if (credit_spread > 1.5) score += 10;

  // 高通胀+高利率组合更危险
  if (inflation > 4 && rates > 5) score += 15;

  return Math.min(100, Math.max(0, score));
}

/**
 * 识别市场状态
 */
function getMarketRegime({ rates = 4.5, inflation = 3.2, vix = 18, credit_spread = 1.2 }) {
  if (vix > 30 || credit_spread > 3) return "crisis";       // 危机
  if (inflation > 4 && rates > 5) return "stagflation";       // 滞胀
  if (inflation < 2 && rates < 2) return "liquidity_blow";    // 流动性宽松
  if (vix < 15 && credit_spread < 1) return "bull";           // 牛市
  return "neutral";                                            // 中性
}

/**
 * 根据宏观状态给配置建议
 */
function getAllocationSuggestions(regime, riskScore) {
  const baseSuggestions = {
    crisis: [
      { asset: "现金/短债", assetEn: "Cash / short-term bonds", allocation: "40%", reason: "流动性优先", reasonEn: "Liquidity first" },
      { asset: "TLT (长债)", assetEn: "TLT (long-term Treasuries)", allocation: "20%", reason: "避险", reasonEn: "Safe haven" },
      { asset: "黄金", assetEn: "Gold", allocation: "15%", reason: "尾部对冲", reasonEn: "Tail hedge" },
      { asset: "SPY Put 期权", assetEn: "SPY put options", allocation: "5%", reason: "下行保护", reasonEn: "Downside protection" },
    ],
    stagflation: [
      { asset: "价值股 (VTV)", assetEn: "Value stocks (VTV)", allocation: "30%", reason: "抗通胀", reasonEn: "Inflation hedge" },
      { asset: "商品 (GLD/COMT)", assetEn: "Commodities (GLD/COMT)", allocation: "25%", reason: "通胀对冲", reasonEn: "Inflation hedge" },
      { asset: "现金", assetEn: "Cash", allocation: "20%", reason: "等待机会", reasonEn: "Wait for opportunity" },
      { asset: "TLT", assetEn: "TLT", allocation: "15%", reason: "分散", reasonEn: "Diversification" },
    ],
    liquidity_blow: [
      { asset: "成长股 (QQQ)", assetEn: "Growth stocks (QQQ)", allocation: "40%", reason: "低利率利好", reasonEn: "Low-rate tailwind" },
      { asset: "SPY", assetEn: "SPY", allocation: "30%", reason: "Beta", reasonEn: "Beta" },
      { asset: "公司债 (LQD)", assetEn: "Corporate bonds (LQD)", allocation: "20%", reason: "收益", reasonEn: "Income" },
      { asset: "现金", assetEn: "Cash", allocation: "10%", reason: "机动", reasonEn: "Dry powder" },
    ],
    bull: [
      { asset: "SPY", assetEn: "SPY", allocation: "40%", reason: "Beta", reasonEn: "Beta" },
      { asset: "QQQ", assetEn: "QQQ", allocation: "30%", reason: "成长", reasonEn: "Growth" },
      { asset: "VIG (股息)", assetEn: "VIG (dividends)", allocation: "15%", reason: "分散", reasonEn: "Diversification" },
      { asset: "现金", assetEn: "Cash", allocation: "15%", reason: "机动", reasonEn: "Dry powder" },
    ],
    neutral: [
      { asset: "SPY", assetEn: "SPY", allocation: "35%", reason: "核心", reasonEn: "Core" },
      { asset: "QQQ", assetEn: "QQQ", allocation: "25%", reason: "成长", reasonEn: "Growth" },
      { asset: "VTV (价值)", assetEn: "VTV (value)", allocation: "15%", reason: "分散", reasonEn: "Diversification" },
      { asset: "TLT", assetEn: "TLT", allocation: "15%", reason: "债券", reasonEn: "Bonds" },
      { asset: "现金", assetEn: "Cash", allocation: "10%", reason: "机动", reasonEn: "Dry powder" },
    ],
  };

  // 根据风险评分调整
  const suggestions = baseSuggestions[regime] || baseSuggestions.neutral;

  if (riskScore > 70) {
    suggestions[0].allocation = "50%"; // 增加现金
    suggestions.push({ asset: "SPY Put", assetEn: "SPY put", allocation: "10%", reason: "额外保护", reasonEn: "Extra protection" });
  }

  return suggestions;
}

/**
 * 宏观因子敏感度分析
 * @param {string} factor - MACRO_FACTORS 的 key
 * @returns {Object} 各资产类的敏感度
 */
export function getFactorSensitivity(factor) {
  const macroFactor = MACRO_FACTORS[factor];
  if (!macroFactor) return null;

  return {
    factor,
    sensitivity: macroFactor.sensitivity,
    interpretation: interpretSensitivity(macroFactor.sensitivity),
  };
}

/**
 * 解读敏感度
 */
function interpretSensitivity(sensitivity) {
  const entries = Object.entries(sensitivity);
  const positive = entries.filter(([, v]) => v > 0.3).map(([k]) => k);
  const negative = entries.filter(([, v]) => v < -0.3).map(([k]) => k);

  return {
    benefits: positive,
    harms: negative,
    summary: `该因子利好: ${positive.join(", ") || "无"}, 利空: ${negative.join(", ") || "无"}`,
  };
}

/* ========== 相关性分析 ========== */

// 清洗为有限数值数组
function cleanNums(input) {
  return (Array.isArray(input) ? input : []).filter((x) => typeof x === "number" && Number.isFinite(x));
}

/**
 * Pearson 相关系数 r∈[-1,1]。
 * 少于 2 点、或任一方差为 0（常数序列）→ NaN（无意义的相关）。
 * 线性变换不变：corr(a·x+b, x) ≡ ±1。
 */
export function pearsonCorrelation(x, y) {
  const xs = cleanNums(x);
  const ys = cleanNums(y);
  const n = Math.min(xs.length, ys.length);
  if (n < 2) return NaN;
  const ax = xs.slice(0, n);
  const by = ys.slice(0, n);
  const meanX = ax.reduce((s, v) => s + v, 0) / n;
  const meanY = by.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let varX = 0;
  let varY = 0;
  for (let i = 0; i < n; i++) {
    const dx = ax[i] - meanX;
    const dy = by[i] - meanY;
    num += dx * dy;
    varX += dx * dx;
    varY += dy * dy;
  }
  const denom = Math.sqrt(varX * varY);
  if (denom === 0) return NaN;
  return num / denom;
}

/**
 * 相关性矩阵。series = { name: [values] }。
 * 返回 { names, matrix (N×N), strongest: {i,j,a,b,r} }。
 * 对角线恒为 1；矩阵对称。
 */
export function correlationMatrix(series) {
  const entries = Object.entries(series || {});
  const names = entries.map(([k]) => k);
  const cleaned = entries.map(([, v]) => cleanNums(v));
  const n = names.length;
  const matrix = [];
  let strongest = { i: 0, j: 1, a: names[0], b: names[1], r: NaN };
  for (let i = 0; i < n; i++) {
    matrix[i] = [];
    for (let j = 0; j < n; j++) {
      if (i === j) {
        matrix[i][j] = 1;
        continue;
      }
      const r = pearsonCorrelation(cleaned[i], cleaned[j]);
      matrix[i][j] = r;
      if (j > i && Number.isFinite(r) && Math.abs(r) > Math.abs(strongest.r)) {
        strongest = { i, j, a: names[i], b: names[j], r };
      }
    }
  }
  return { names, matrix, strongest };
}

/**
 * 相关性强度分级：|r|≥0.7 强、≥0.4 中、否则弱；并给出方向。
 */
export function classifyCorrelation(r) {
  if (Number.isNaN(r)) return { magnitude: "n/a", direction: "none", abs: NaN };
  const a = Math.abs(r);
  const magnitude = a >= 0.7 ? "strong" : a >= 0.4 ? "moderate" : "weak";
  const direction = r > 0 ? "positive" : r < 0 ? "negative" : "none";
  return { magnitude, direction, abs: a };
}

// 演示用宏观序列（确定性、非实时）：利率↑与信用利差↑正相关，VIX↑与股市↓负相关。
export const SAMPLE_MACRO_SERIES = {
  利率: [2.5, 3.0, 3.5, 4.0, 4.5, 5.0, 5.3, 5.1, 4.8, 4.5],
  信用利差: [0.8, 0.9, 1.1, 1.3, 1.6, 2.1, 2.4, 2.2, 1.9, 1.6],
  VIX: [15, 14, 16, 18, 20, 25, 30, 28, 24, 22],
  股市: [4500, 4550, 4500, 4450, 4400, 4200, 3900, 4050, 4300, 4400],
};

/**
 * 市场状态分类（regime）：由近期收益率 + 可选 VIX 判定 bull / bear / range / crisis。
 * 确定性、纯函数，供策略切换/仓位调整参考。
 *   - trend = 年化趋势 ≈ 样本均值 × periods
 *   - vol   = 年化波动率 ≈ 样本标准差 × √periods
 *   - 判定（按优先级）：
 *       crisis : vix ≥ crisisVix(默认 30) 或 年化 vol ≥ highVolPct(默认 0.40)
 *       bull   : 非 crisis 且 trend ≥ upThreshold(默认 0.05)
 *       bear   : 非 crisis 且 trend ≤ −upThreshold
 *       range  : 其余（震荡）
 * @param {number[]} returns 近期期收益（小数，如 0.01=1%）
 * @param {object} [opts]
 * @param {number} [opts.vix] 当前 VIX 水平（可选；缺省则不参与 crisis 判定）
 * @param {number} [opts.periods=252] 年化期数
 * @param {number} [opts.crisisVix=30] VIX 危机阈值
 * @param {number} [opts.highVolPct=0.4] 高波动年化阈值
 * @param {number} [opts.upThreshold=0.05] 上行/下行趋势阈值（年化）
 * @returns {{regime:("bull"|"bear"|"range"|"crisis"|null), trend:number, vol:number, vix:(number|null)}}
 *   样本 < 2 → regime=null（数据不足）
 */
export function marketRegime(returns, opts = {}) {
  const arr = Array.isArray(returns) ? returns.filter((x) => typeof x === "number" && Number.isFinite(x)) : [];
  const periods = typeof opts.periods === "number" && opts.periods > 0 ? opts.periods : 252;
  const crisisVix = typeof opts.crisisVix === "number" ? opts.crisisVix : 30;
  const highVolPct = typeof opts.highVolPct === "number" ? opts.highVolPct : 0.4;
  const upThreshold = typeof opts.upThreshold === "number" ? opts.upThreshold : 0.05;
  const vix = typeof opts.vix === "number" && Number.isFinite(opts.vix) ? opts.vix : null;

  if (arr.length < 2) return { regime: null, trend: 0, vol: 0, vix };

  const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
  const variance = arr.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (arr.length - 1);
  const vol = Math.sqrt(variance * periods);
  const trend = mean * periods;

  let regime;
  if ((vix != null && vix >= crisisVix) || vol >= highVolPct) regime = "crisis";
  else if (trend >= upThreshold) regime = "bull";
  else if (trend <= -upThreshold) regime = "bear";
  else regime = "range";

  return { regime, trend, vol, vix };
}

