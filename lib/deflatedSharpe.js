// lib/deflatedSharpe.js — Deflated Sharpe Ratio（去幻 Sharpe，多重检验校正）
//
// 学术来源：Bailey, Borwein, López de Prado & Zhu (2014) "The Deflated Sharpe Ratio:
// Correcting for Selection Bias, Backtest Overfitting and Non-Normality"。
// 为什么需要：你试了 N 组参数/策略后挑出最好的那个——即使全部无技能，N 次独立试验的
// 最大 Sharpe 期望也 > 0（selection bias）。DSR 把「hurdle（期望最大 Sharpe）」从观测
// Sharpe 里扣掉，再算「真实 Sharpe 超过 hurdle 的概率」。DSR ≥ 0.95 才算过多重检验校正。
//
// 公式（全部按【周期】单位，内部自洽；年化只影响展示不影响 DSR）：
//   SR      = mean(r)/std(r)            周期 Sharpe（样本 std，n−1；rf=0）
//   σ̂(SR)  = sqrt((1 − γ₃·SR + ((γ₄−1)/4)·SR²)/(n−1))   Lo(2002) 标准误，含偏度/峰度校正
//            γ₃=偏度, γ₄=原始峰度（正态=3；本引擎用 risk.js 超额峰度 +3 还原）
//   SR₀*(N) = σ̂(SR)·[(1−γ)·Φ⁻¹(1−1/N) + γ·Φ⁻¹(1−1/(N·e))]  N 次零技能试验的期望最大 Sharpe
//            γ=Euler–Mascheroni≈0.5772；N=1 时退化为 0（无选择偏差 → DSR=PSR(SR>0)）
//   DSR     = Φ((SR − SR₀*)/σ̂(SR))
//
// 反幻觉原则（继承本项目引擎范式）：
//   - 绝不编造：n<4 / 零方差 / 退化矩校正 → { valid:false, reason }，永不 NaN、永不抛；
//   - 假设全部披露（assumptions[]）：N 的语义、相关试验的保守性、矩估计口径；
//   - notAdvice:true——DSR 只校正「在 N 次试验里挑最好」的选择偏差，不校正数据窥探本身。
//
// 复用（单一事实源）：normalCdf ← winProbability.js；skewness/excessKurtosis ← risk.js。
// probit（逆正态 CDF）全仓没有 → 本文件实现 Acklam 近似 + 一次 Halley 精化。
// 精度上限 = normalCdf 的 erf 近似（A&S 7.1.26，~1.5e-7）：对 DSR 无实质影响
// （hurdle 中的 z 误差被 Φ 平滑，方向性/单调性/零技能校准由测试锁定）。

import { normalCdf } from "./winProbability.js";
import { skewness, excessKurtosis } from "./risk.js";

export const STORAGE_KEY = "weacond:deflatedSharpe:v1";

const EULER_MASCHERONI = 0.5772156649015329;
const MIN_N = 4;          // 少于 4 个观测：峰度无意义，拒绝硬算
const MAX_TRIALS = 1e12;  // 上限防浮点塌缩（1−1/(N·e) 在 double 里仍可分辨）

// ── 1) probit：标准正态逆 CDF Φ⁻¹（Acklam 有理近似 + Halley 精化）──
// p ∉ (0,1) 或非有限 → NaN（调用方负责守卫；引擎内只在 (0,1) 调用）。
const ACKLAM_A = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.38357751867269e+02, -3.066479080240931e+01, 2.506628277459239e+00];
const ACKLAM_B = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01];
const ACKLAM_C = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
const ACKLAM_D = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00];

export function probit(p) {
  if (!Number.isFinite(p) || p <= 0 || p >= 1) return NaN;
  const P_LOW = 0.02425;
  let x;
  if (p < P_LOW) {
    const q = Math.sqrt(-2 * Math.log(p));
    x = (((((ACKLAM_C[0] * q + ACKLAM_C[1]) * q + ACKLAM_C[2]) * q + ACKLAM_C[3]) * q + ACKLAM_C[4]) * q + ACKLAM_C[5]) /
        ((((ACKLAM_D[0] * q + ACKLAM_D[1]) * q + ACKLAM_D[2]) * q + ACKLAM_D[3]) * q + 1);
  } else if (p <= 1 - P_LOW) {
    const q = p - 0.5;
    const r = q * q;
    x = (((((ACKLAM_A[0] * r + ACKLAM_A[1]) * r + ACKLAM_A[2]) * r + ACKLAM_A[3]) * r + ACKLAM_A[4]) * r + ACKLAM_A[5]) * q /
        (((((ACKLAM_B[0] * r + ACKLAM_B[1]) * r + ACKLAM_B[2]) * r + ACKLAM_B[3]) * r + ACKLAM_B[4]) * r + 1);
  } else {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    x = -(((((ACKLAM_C[0] * q + ACKLAM_C[1]) * q + ACKLAM_C[2]) * q + ACKLAM_C[3]) * q + ACKLAM_C[4]) * q + ACKLAM_C[5]) /
         ((((ACKLAM_D[0] * q + ACKLAM_D[1]) * q + ACKLAM_D[2]) * q + ACKLAM_D[3]) * q + 1);
  }
  // Halley 精化（用 erf 基 normalCdf）：e=Φ(x)−p；u=e·√(2π)·e^{x²/2}；x ← x − u/(1+x·u/2)
  const e = normalCdf(x) - p;
  if (Number.isFinite(e)) {
    const u = (e * Math.sqrt(2 * Math.PI) * Math.exp((x * x) / 2));
    if (Number.isFinite(u)) x = x - u / (1 + (x * u) / 2);
  }
  return x;
}

// ── 2) DSR 判定分档（论文惯例 0.95 为「显著」门槛）──
export function dsrVerdict(dsr) {
  if (!Number.isFinite(dsr)) return "unknown";
  if (dsr >= 0.95) return "significant";
  if (dsr >= 0.8) return "marginal";
  if (dsr >= 0.5) return "weak";
  return "insignificant";
}

// ── 3) 主入口 ──
// 输入 { returns: number[]（周期收益小数）, nTrials: number（你试过的独立组合数） }
// 输出 { valid, n, nTrials, sr, srStar, sigmaSR, dsr, psr0, haircut, skew, kurt,
//         verdict, assumptions[], notAdvice } 或 { valid:false, reason, assumptions[], notAdvice }
export function deflatedSharpeSummary(input, lang = "zh") {
  // 注意：默认参数只兜 undefined，null 会直穿——引擎哲学是「永不抛」，故用可选链自兜
  const raw = Array.isArray(input?.returns) ? input.returns : [];
  const returns = raw.filter((x) => Number.isFinite(x));
  const n = returns.length;
  const tRaw = Number(input?.nTrials);
  const nTrials = Math.min(MAX_TRIALS, Math.max(1, Math.floor(Number.isFinite(tRaw) ? tRaw : 1)));

  const baseAssumptions =
    lang === "en"
      ? [
          "SR is per-period (mean/std, sample std n−1, rf=0); DSR is dimensionless — annualization does not change it.",
          `N = number of independent parameter/strategy combinations tried (currently ${nTrials}). Correlated trials (same data, different params) overstate N — the correction is conservative by design.`,
          "Skewness/excess kurtosis use population moments (lib/risk.js convention); for n<4 kurtosis falls back to normal (0).",
          "SR₀* uses the Euler–Mascheroni approximation of expected maximum Sharpe; with N=1 it degenerates to PSR(SR>0) — no selection-bias correction.",
          "DSR corrects only the 'pick the best of N trials' selection bias, not data snooping/overfitting itself; educational reference, not investment advice.",
        ]
      : [
          "SR 为周期口径（mean/std，样本 std n−1，rf=0）；DSR 无量纲，年化与否不影响结果。",
          `N = 你试过的独立参数/策略组合数（当前 ${nTrials}）。相关试验（同一数据不同参数）会高估 N——校正偏保守，方向诚实。`,
          "偏度/超额峰度用总体矩（lib/risk.js 口径）；n<4 时峰度按正态(0)处理。",
          "SR₀* 用 Euler–Mascheroni 近似期望最大 Sharpe；N=1 时退化为 PSR(SR>0)，无选择偏差校正。",
          "DSR 只校正「N 次试验挑最好」的选择偏差，不校正数据窥探/过拟合本身；教育性参考，非投资建议。",
        ];

  if (n < MIN_N) {
    return { valid: false, reason: `need at least ${MIN_N} returns (got ${n})`, assumptions: baseAssumptions, notAdvice: true };
  }
  const mean = returns.reduce((a, b) => a + b, 0) / n;
  let ss = 0;
  for (const r of returns) ss += (r - mean) * (r - mean);
  const varPer = ss / (n - 1);
  if (!(varPer > 0)) {
    return { valid: false, reason: "zero variance — Sharpe undefined", assumptions: baseAssumptions, notAdvice: true };
  }
  const std = Math.sqrt(varPer);
  const sr = mean / std;

  const skew = skewness(returns);              // n<3 → 0（risk.js 口径）
  const kurtRaw = excessKurtosis(returns) + 3; // 原始峰度（正态=3）；n<4 → 3
  const denomVar = 1 - skew * sr + ((kurtRaw - 1) / 4) * sr * sr;
  if (!(denomVar > 0)) {
    return { valid: false, reason: "degenerate higher-moment correction (denominator ≤ 0)", assumptions: baseAssumptions, notAdvice: true };
  }
  const sigmaSR = Math.sqrt(denomVar / (n - 1));

  // hurdle：N 次零技能试验的期望最大 Sharpe（N=1 → 0）
  let srStar = 0;
  if (nTrials >= 2) {
    const z1 = probit(1 - 1 / nTrials);
    const z2 = probit(1 - 1 / (nTrials * Math.E));
    if (Number.isFinite(z1) && Number.isFinite(z2)) {
      srStar = sigmaSR * ((1 - EULER_MASCHERONI) * z1 + EULER_MASCHERONI * z2);
    }
  }

  const z = (sr - srStar) / sigmaSR;
  const dsr = normalCdf(z);
  const psr0 = normalCdf(sr / sigmaSR); // N=1 退化形态：真实 SR > 0 的概率

  return {
    valid: true,
    n,
    nTrials,
    sr,
    srStar,
    sigmaSR,
    dsr,
    psr0,
    haircut: sr - srStar,
    skew,
    kurt: kurtRaw,
    verdict: dsrVerdict(dsr),
    assumptions: baseAssumptions,
    notAdvice: true,
  };
}

export default deflatedSharpeSummary;