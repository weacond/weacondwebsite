// lib/cspWheel.js — 卖Put/CSP 收益与 Wheel 策略分析引擎（纯函数、零依赖、SSR 安全）。
//
// 市场调查（2026-12）结论驱动：零售卖权工具的三大被验证缺口——
//   ① 年化收益/资金效率排序（daystoexpiry/frenzycap 都以 annualized expected return 排序；
//      我们 buildPutScreener 只有 0-100 评分，缺「每美元押金赚多少」这个散户最直观的数）；
//   ② Put/Call 权利金不对称（Wheel Rank 概念——Reddit r/options 实测最高赞差异点：
//      「most scanners ignore that asymmetry entirely」；call 权利金太薄 → 被行权后 wheel 断裂）；
//   ③ Roll 时机（ARI 概念——「anything that helps with roll timing is underserved in
//      retail tools」；剩余外在价值 vs 每日 theta 衰减跑道，避免 roll 太早/太晚）。
//
// 诚实原则（继承 §5 约定）：输入非法 → {valid:false, reason}，绝不 NaN/抛错；
//   概率是模型口径（风险中性 N(∓d2)），assumptions 全披露；notAdvice 恒 true。

import { probITM } from "./options.js";

const CONTRACT_MULT = 100; // 美股期权合约乘数

function fail(reason) {
  return { valid: false, reason };
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * CSP（cash-secured put）收益分析：押金、年化、被行权口径收益。
 * @param {object} input { spot, strike, premium, dte, iv?, r? }
 *   premium = 每股权利金（美元）；dte = 距到期天数。
 * @returns {{valid:true, capital, yieldOnCapital, annualizedReturn, returnIfAssigned,
 *   breakeven, discountToSpot, assignmentProb, assumptions[]} | {valid:false, reason}}
 */
export function cspYield(input, lang = "zh") {
  if (!input || typeof input !== "object") return fail("input must be an object");
  const spot = num(input.spot);
  const strike = num(input.strike);
  const premium = num(input.premium);
  const dte = num(input.dte);
  const r = num(input.r) ?? 0.04;
  if (spot == null || spot <= 0) return fail("spot must be a positive number");
  if (strike == null || strike <= 0) return fail("strike must be a positive number");
  if (premium == null || premium < 0) return fail("premium must be a non-negative number");
  if (dte == null || dte <= 0) return fail("dte must be a positive number");

  const capital = strike * CONTRACT_MULT; // cash-secured 押金（被行权则按 strike 接货）
  const yieldOnCapital = (premium * CONTRACT_MULT) / capital;
  const annualizedReturn = yieldOnCapital * (365 / dte);
  const breakeven = strike - premium;
  // 被行权口径：以 strike 接货 vs 当前 spot 的浮亏 + 权利金缓冲 → 有效成本收益率。
  // spot < strike（已低于行权价被行权）时为负缓冲，诚实呈现不粉饰。
  const returnIfAssigned = (premium - Math.max(0, spot - strike)) / spot;
  const discountToSpot = (spot - strike) / spot;
  const iv = num(input.iv);
  let assignmentProb = null;
  if (iv != null && iv > 0) {
    const t = dte / 365;
    assignmentProb = probITM("put", spot, strike, { r, t, iv });
  }
  return {
    valid: true,
    capital,
    yieldOnCapital,
    annualizedReturn,
    returnIfAssigned,
    breakeven,
    discountToSpot,
    assignmentProb,
    assumptions:
      lang === "en"
        ? [
            "capital = strike × 100 (cash-secured, full collateral basis)",
            "annualized = per-period yield × 365/dte (simple annualization, not compounded)",
            "returnIfAssigned assumes assignment at strike with the premium credited; excludes subsequent disposal costs",
            assignmentProb != null
              ? "assignmentProb = risk-neutral N(−d2) (model measure, not a real-world probability)"
              : "assignmentProb requires iv > 0",
            "Not investment advice",
          ]
        : [
            "capital = strike × 100（cash-secured 全额押金口径）",
            "annualized = 单期收益率 × 365/dte（简单年化，非复利）",
            "returnIfAssigned 假设被行权后以 strike 接货，权利金抵扣；不含后续处置成本",
            assignmentProb != null ? "assignmentProb = 风险中性 N(−d2)（模型口径，非真实世界概率）" : "assignmentProb 需 iv>0 才计算",
            "不构成投资建议",
          ],
    notAdvice: true,
  };
}

/**
 * Wheel 不对称分析：被行权后 call 侧能不能接上（wheel 断裂检测）。
 * putPremium/callPremium 同口径（每股权利金）；两侧 dte 可不同。
 * @returns {{valid:true, putAnnualized, callAnnualized, ratio, balance,
 *   wheelBreaks, severity, rationale} | {valid:false, reason}}
 */
export function wheelAsymmetry(input, lang = "zh") {
  if (!input || typeof input !== "object") return fail("input must be an object");
  const putPremium = num(input.putPremium);
  const callPremium = num(input.callPremium);
  const putDte = num(input.putDte) ?? num(input.dte);
  const callDte = num(input.callDte) ?? num(input.dte);
  const spot = num(input.spot);
  if (putPremium == null || putPremium <= 0) return fail("putPremium must be a positive number");
  if (callPremium == null || callPremium < 0) return fail("callPremium must be a non-negative number");
  if (putDte == null || putDte <= 0) return fail("putDte must be a positive number");
  if (callDte == null || callDte <= 0) return fail("callDte must be a positive number");
  if (spot == null || spot <= 0) return fail("spot must be a positive number");

  const putStrike = num(input.putStrike) ?? spot;
  const callStrike = num(input.callStrike) ?? spot;
  const putAnnualized = (putPremium / putStrike) * (365 / putDte);
  const callAnnualized = (callPremium / callStrike) * (365 / callDte);
  const ratio = callAnnualized / putAnnualized; // <1 → call 侧收入撑不起下一轮
  const balance = Math.max(0, Math.min(1, 1 - Math.abs(1 - ratio)));
  // 断裂判定：call 年化 < put 年化的 60% → 被行权后 wheel 的经济性显著劣化。
  const wheelBreaks = ratio < 0.6;
  const severity = ratio < 0.35 ? "severe" : ratio < 0.6 ? "moderate" : ratio < 0.85 ? "mild" : "none";
  const rationale =
    lang === "en"
      ? severity === "none"
        ? "Call-side annualized yield is close to the put side — the wheel is economically balanced on both legs"
        : severity === "mild"
          ? "Call-side annualized yield is slightly below the put side — acceptable, but watch for shifts in the IV environment"
          : severity === "moderate"
            ? "Call premium is thin — next-leg income drops materially after assignment; consider rolling strikes up or waiting for IV to recover"
            : "Call premium is severely insufficient — the wheel breaks economically after assignment; better not to sell puts in this direction for now"
      : severity === "none"
        ? "call 侧年化与 put 侧接近，wheel 两侧经济性均衡"
        : severity === "mild"
          ? "call 侧年化略低于 put 侧，可接受但注意 IV 环境变化"
          : severity === "moderate"
            ? "call 侧权利金偏薄——被行权后下一轮收入显著下降，考虑上移行权价或等待 IV 回升"
            : "call 侧权利金严重不足——被行权后 wheel 经济性断裂，建议先不要卖这个方向的 put";
  return {
    valid: true,
    putAnnualized,
    callAnnualized,
    ratio,
    balance,
    wheelBreaks,
    severity,
    rationale,
    assumptions:
      lang === "en"
        ? [
            "Both legs annualize as (premium/strike) × 365/dte (simple, not compounded)",
            "Break threshold ratio<0.6 (empirical); severe<0.35 / moderate<0.6 / mild<0.85",
            "Assumes similar DTE on both legs; re-evaluate against the IV environment at rotation time",
            "Not investment advice",
          ]
        : [
            "两侧年化各自按 (premium/strike) × 365/dte 简单年化",
            "断裂阈值 ratio<0.6（经验值）；severe<0.35 / moderate<0.6 / mild<0.85",
            "假设两轮 dte 相近；实际轮动需按当时 IV 环境重估",
            "不构成投资建议",
          ],
    notAdvice: true,
  };
}

/**
 * Roll 时机（ARI 家族）：剩余外在价值还能撑几天衰减，避免 roll 太早/太晚。
 * @param {object} input { premium, intrinsic?, dte, thetaPerDay?, origPremium? }
 *   intrinsic = max(0, strike−spot)（put）；thetaPerDay 缺省用外在价值/dte 线性近似。
 * @returns {{valid:true, extrinsic, decayRunwayDays, remainingPct, rollWindow,
 *   rollNow, rationale} | {valid:false, reason}}
 */
export function rollTiming(input, lang = "zh") {
  if (!input || typeof input !== "object") return fail("input must be an object");
  const premium = num(input.premium);
  const intrinsicRaw = num(input.intrinsic) ?? 0;
  const dte = num(input.dte);
  if (premium == null || premium <= 0) return fail("premium must be a positive number");
  if (intrinsicRaw < 0) return fail("intrinsic must be >= 0");
  if (dte == null || dte <= 0) return fail("dte must be a positive number");
  const intrinsic = Math.min(intrinsicRaw, premium); // 极端数据防御：intrinsic 不超过 premium
  const extrinsic = premium - intrinsic;
  // theta 缺省：线性衰减近似（保守；真实 theta 前慢后快）。
  const thetaPerDay = num(input.thetaPerDay) ?? (extrinsic > 0 ? extrinsic / dte : 0);
  const decayRunwayDays = thetaPerDay > 0 ? extrinsic / thetaPerDay : dte;
  // roll 窗口经验值：外在价值 <10% → 收益耗尽，立即平仓让出资金效率；
  // <25% 且 dte ≤10 → gamma 风险上升，建议 roll 或平仓。
  const origPremium = num(input.origPremium) ?? premium;
  const remainingPct = origPremium > 0 ? extrinsic / origPremium : 1;
  const rollNow = remainingPct < 0.1 || (remainingPct < 0.25 && dte <= 10);
  const inWindow = remainingPct < 0.4 && dte <= 14;
  const rollWindow = rollNow ? "now" : inWindow ? "watch" : "hold";
  const rationale =
    lang === "en"
      ? rollWindow === "now"
        ? remainingPct < 0.1
          ? "Extrinsic value is exhausted (<10%) — holding only ties up capital; close or roll to free up capital efficiency"
          : "Extrinsic value <25% and near expiry (≤10 days) — gamma risk is rising; consider rolling or closing"
        : rollWindow === "watch"
          ? "More than half the extrinsic value is consumed and expiry is near — start watching and prepare to roll"
          : "Extrinsic value is still sufficient and expiry is distant — hold as planned"
      : rollWindow === "now"
        ? remainingPct < 0.1
          ? "外在价值已耗尽（<10%）——继续持有只占用资金，平仓/roll 让出资金效率"
          : "外在价值 <25% 且临近到期（≤10 天）——gamma 风险上升，建议 roll 或平仓"
        : rollWindow === "watch"
          ? "外在价值消耗过半且到期临近——开始盯盘，准备 roll"
          : "外在价值尚足、到期尚远——按原计划持有";
  return {
    valid: true,
    extrinsic,
    decayRunwayDays,
    remainingPct,
    rollWindow,
    rollNow,
    rationale,
    assumptions:
      lang === "en"
        ? [
            "Default theta = extrinsic/dte linear approximation (real theta decays slowly then fast, accelerating near expiry)",
            "Roll thresholds: extrinsic <10% → act now; <25% with dte≤10 → recommended (empirical, not a rule)",
            "origPremium defaults to the current premium (roll decisions should pass the original premium)",
            "Not investment advice",
          ]
        : [
            "theta 缺省 = 外在价值/dte 线性近似（真实 theta 前慢后快，临期衰减更快）",
            "roll 阈值：外在价值 <10% 立即；<25% 且 dte≤10 建议（经验值，非规则）",
            "origPremium 缺省 = 当前 premium（roll 决策应传初始权利金）",
            "不构成投资建议",
          ],
    notAdvice: true,
  };
}

const moduleDefault = { cspYield, wheelAsymmetry, rollTiming };

export default moduleDefault;
