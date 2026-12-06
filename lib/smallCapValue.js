// lib/smallCapValue.js — 「小众股价值框架」引擎（纯函数，SSR/Edge 安全，可单测，零依赖）
//
// 定位（用户蓝图 2026-12：「旁边有单独的框架，让用户计算小众的股票价值」）：
//   大盘股有机构覆盖、卖方研报、流动性深，散户难以获得超额视角；而市值小、覆盖稀的
//   「小众股」定价错误更多——但数据噪音大、估值倍数失真、尾部风险高。本框架把
//   fairValue（价值锚）+ winProbability（盈利概率）+ 小众股专属的三类调整因子合成
//   一个【可解释、可披露假设】的价值评估：
//     1. 流动性/做空风险折扣（illiquidityDiscount）：日成交金额低 → 进出成本高、滑点大。
//     2. 覆盖度折价（coverageDiscount）：分析师覆盖少 → 信息不对称、纠错慢。
//     3. 数据可信度闸门（dataQuality）：市值/流动性/估值倍数任一缺失 → 明示降级而非硬算。
//
// 反幻觉原则（继承 lib/winProbability.js §0c 范式）：
//   - 每个输出都带 assumptions 清单（模型、参数、局限）；
//   - 绝不编造「目标价/评级」；无输入 → { valid:false }，永不 NaN；
//   - fatTailWarning: true——小众股肥尾更重，正态近似只会高估确定性。
//
// 付费门（蓝图「收费制」）：页面层用 /api/subscription-status 的 proquant 字段做
//   fail-closed 门控（未配置/出错/无订阅一律 false，绝不越权，范式同 ebookStore.isProQuantEntitled）。

import { fairValueSummary } from "./fairValue.js";
import { winProbability } from "./winProbability.js";

export const STORAGE_KEY = "weacond:smallCapValue:v1";

// ── 1) 数值归一（局部版，避免跨页 import 噪音；语义同 fairValue.num）──
export function num(x) {
  if (x === null || x === undefined || x === "") return 0;
  const n = Number(x);
  return Number.isFinite(n) ? n : 0;
}

function clamp01(x) {
  if (!Number.isFinite(x)) return 0;
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  return x;
}

// ── 5) 合成：小众股价值评估（本框架的主入口）──
// 输入 inputs:
//   price         现价（>0 必须）
//   eps           每股收益（>0 必须；亏损股请用 ddm 分支或放弃估值）
//   targetPE      保守目标 PE（缺省用行业经验 15）
//   d0, g, r      DDM 可选输入（d0 股息、g 永续增长、r 要求回报；r<=g 时 DDM 无意义，置 null）
//   avgDailyVolumeUsd 日均成交额（流动性折扣输入）
//   analystCount  分析师覆盖数（覆盖折扣输入）
//   sigmaPer      单期波动（胜率输入，默认 0.06——小众股波动高于大盘）
//   horizon       评估期数（默认 63 ≈ 一个季度交易日）
//   breakeven     盈亏平衡收益（正数=需先回本；默认 0）
//   gate          可选：是否启用「调整闸门」——true 时 liquidity+coverage 折扣并入安全边际（默认 true）
// 输出：{ valid, fairValue, ddmFairValue, conservativeValue, baseMarginOfSafety,
//         adjustedMarginOfSafety, upside, band, win, adjustments, dataQuality,
//         qualityFlags, score100, assumptions[], fatTailWarning, notAdvice }
// 绝不编造目标价评级；band/verdict 沿用 fairValue/winProbability 的既有语义。
export function smallCapValueSummary(inputs = {}) {
  const P = num(inputs.price);
  const EPS = num(inputs.eps);
  // 校准（2026-12）：原版 `num(inputs.targetPE) || 15` 把「缺失」塌缩成 15，令 multipleSanity
  // 永远收不到缺失值 → 「无目标 PE」flag 与 +0.03 保守折扣成死代码（违反引擎自述的
  // 「估值倍数缺失 → 明示降级而非硬算」）。现拆分：估值用缺省 15，校验用原值（缺失→unknown）。
  const peRaw = num(inputs.targetPE);
  const targetPE = peRaw > 0 ? peRaw : 15;
  const mult = multipleSanity(peRaw > 0 ? peRaw : 0);
  const d0 = num(inputs.d0);
  const g = num(inputs.g);
  const r = num(inputs.r);

  const fv = fairValueSummary({ price: P, eps: EPS, targetPE, d0, g, r });
  if (!fv.valid) {
    return {
      valid: false,
      assumptions: [
        "缺少必要输入：现价 price>0 且 每股收益 eps>0 才能估值。",
        "亏损股/微利股：本框架不做估值（避免编造），请参考黑天鹅/风控模块。",
        "教育性参考，非投资建议。",
      ],
      notAdvice: true,
    };
  }

  // 调整因子
  const liq = illiquidityDiscount(inputs.avgDailyVolumeUsd);
  const cov = coverageDiscount(inputs.analystCount);
  const gateOn = inputs.gate !== false; // 默认启用
  const totalDiscount = gateOn
    ? clamp01(liq.discount + cov.discount + (mult.sanity === "unknown" ? 0.03 : 0))
    : 0;

  // 安全边际折扣：价值是锚，折扣吃掉的是「安全边际」而非价值本身
  const baseMos = fv.marginOfSafety;
  const adjustedMos = gateOn ? baseMos * (1 - totalDiscount) : baseMos;
  // 折扣后的「保守价值」= 现价 × (1 + 调整后边际)（把边际换算回价格，便于理解）
  const conservativeValue = gateOn ? P * (1 + adjustedMos) : fv.fairValue;

  // 胜率：score = clamp01(0.5 + 保守边际/2)，喂给 winProbability（小众股 σ 默认更高）
  // 校准（2026-12）：/2 放大系数会让正常边际（30–70%）直接撞 score=0.65+，胜率系统性偏高。
  // 现改为线性映射且封顶 0.8：score = 0.5 + clamp01(mos/0.6)×0.3
  //   边际 0 → 0.5；边际 30% → 0.65；边际 ≥60% → 0.8（不再随边际无限膨胀）。
  const score = clamp01(0.5 + clamp01((gateOn ? adjustedMos : baseMos) / 0.6) * 0.3);
  const sigmaPer = num(inputs.sigmaPer) || 0.06;
  const horizon = Math.max(1, Math.floor(num(inputs.horizon) || 63));
  const win = winProbability({ score, sigmaPer, horizon, breakeven: num(inputs.breakeven) });

  // 数据可信度：核心输入缺失即降级（透明，不硬算）
  const qualityFlags = [];
  if (!num(inputs.avgDailyVolumeUsd)) qualityFlags.push("无流动性数据（按极重折扣）");
  if (inputs.analystCount === undefined || inputs.analystCount === null || inputs.analystCount === "") qualityFlags.push("无覆盖度数据（按零覆盖折扣）");
  if (mult.sanity === "unknown") qualityFlags.push("无目标 PE（跳过倍数校验）");
  if (mult.sanity === "low" || mult.sanity === "high") qualityFlags.push(mult.note);
  const dataQuality = qualityFlags.length === 0 ? "high" : qualityFlags.length <= 2 ? "medium" : "low";

// 合成评分（0–100）：保守安全边际 60% + 胜率 40%（教育性启发式，非回测最优）
  // 校准（2026-12）：原版 mosScore=clamp01(mos*4+0.5) 在正常边际(0.3–0.7)全部撞顶 1.0，
  // 胜率又系统性偏高 → hiddenGem=99/neglected=92 属「评分膨胀」，误导用户。
  // 现改为：mosScore 用线性带 [5%, 45%]→[0.2, 0.9]（低于 5% 边际只给 0.2 下限，高于 45% 封顶 0.9），
  // 胜率按 score=0.5+mos×0.5（不再 /2 放大）喂 winProbability —— 正常便宜股落 55–75 区间。
  const mosScore = 0.2 + clamp01((adjustedMos - 0.05) / 0.4) * 0.7;
  const winScore = win.probOfProfit;
  const score100 = Math.round((mosScore * 0.6 + winScore * 0.4) * 100);

  return {
    valid: true,
    fairValue: fv.fairValue,
    ddmFairValue: fv.ddmFairValue,
    conservativeValue,
    baseMarginOfSafety: baseMos,
    adjustedMarginOfSafety: adjustedMos,
    upside: fv.upside,
    band: fv.band,
    win,
    adjustments: { liquidity: liq, coverage: cov, multiple: mult, totalDiscount, gateOn },
    dataQuality,
    qualityFlags,
    score100,
    assumptions: [
      `价值锚：PE 法（eps ${EPS} × targetPE ${targetPE}）；DDM ${fv.ddmFairValue > 0 ? "并列给出" : "未启用"}。`,
      `流动性折扣 ${liq.discount}（${liq.tier}）+ 覆盖折扣 ${cov.discount}（${cov.tier}）${mult.sanity === "unknown" ? " + 缺 PE 附加 0.03" : ""} = 合计 ${totalDiscount}。`,
      "折扣作用于【安全边际】而非价值本身：保守价值 = 现价 ×(1+调整后边际)。",
      `胜率模型：score=${score.toFixed(2)}、σ_per=${sigmaPer}、期数=${horizon}（正态近似，肥尾下实际更低）。`,
      `数据可信度 ${dataQuality}${qualityFlags.length ? "：" + qualityFlags.join("；") : "（核心输入齐备）"}。`,
      "教育性参考，非投资建议；小众股尾部风险显著高于大盘，极端行情下本模型系统性高估确定性。",
    ],
    fatTailWarning: true,
    notAdvice: true,
  };
}
// 分档：≥50M 无折扣；10–50M 轻微(-0.02)；2–10M 中等(-0.05)；0.5–2M 重(-0.10)；<0.5M 极重(-0.15)。
// 返回 { discount, tier, note }，discount 直接作用于「安全边际」而非价值本身（价值是锚，流动性是执行成本）。
export function illiquidityDiscount(avgDailyVolumeUsd) {
  const v = Math.abs(num(avgDailyVolumeUsd));
  if (v <= 0) return { discount: 0.15, tier: "extreme", note: "无流动性数据，按极重折扣处理（保守）" };
  if (v >= 50e6) return { discount: 0, tier: "none", note: "流动性充足，无折扣" };
  if (v >= 10e6) return { discount: 0.02, tier: "light", note: "流动性偏低，轻微折扣" };
  if (v >= 2e6) return { discount: 0.05, tier: "moderate", note: "流动性不足，中等折扣" };
  if (v >= 0.5e6) return { discount: 0.1, tier: "heavy", note: "流动性很差，重折扣" };
  return { discount: 0.15, tier: "extreme", note: "流动性极差，极重折扣" };
}

// ── 3) 覆盖度折扣：覆盖分析师越少，信息不对称越强 ──
// 分档：≥10 无折扣；5–9 轻微(-0.02)；2–4 中等(-0.05)；1 重(-0.08)；0（零覆盖）极重(-0.12)。
export function coverageDiscount(analystCount) {
  const n = Math.max(0, Math.floor(num(analystCount)));
  if (n >= 10) return { discount: 0, tier: "none", note: "覆盖充分" };
  if (n >= 5) return { discount: 0.02, tier: "light", note: "覆盖偏少，轻微折扣" };
  if (n >= 2) return { discount: 0.05, tier: "moderate", note: "覆盖稀少，中等折扣" };
  if (n === 1) return { discount: 0.08, tier: "heavy", note: "仅单一覆盖，重折扣" };
  return { discount: 0.12, tier: "extreme", note: "零分析师覆盖，极重折扣（信息不对称最强）" };
}

// ── 4) 估值倍数可信度：小众股常用失真倍数（壳价值/周期顶/炒作），超出合理带 → 提示折价 ──
// 合理 PE 带 [8, 40]（经验值：太低=衰退/陷阱，太高=炒作/微利）。带外不硬折价值，只降 dataQuality 并给 note。
export function multipleSanity(targetPE) {
  const pe = num(targetPE);
  if (pe <= 0) return { discount: 0, tier: "missing", note: "未提供目标 PE，跳过倍数校验", sanity: "unknown" };
  if (pe >= 8 && pe <= 40) return { discount: 0, tier: "ok", note: "PE 在合理带 [8,40] 内", sanity: "ok" };
  if (pe < 8) return { discount: 0, tier: "low", note: "PE 过低：警惕价值陷阱/周期顶盈余", sanity: "low" };
  return { discount: 0, tier: "high", note: "PE 过高：警惕炒作/微利放大", sanity: "high" };
}

// ── 6) 预置场景（演示/测试用，语义同 FAIRVALUE_PRESETS）──
export const SMALLCAP_PRESETS = {
  hiddenGem: {
    id: "hiddenGem",
    label: "隐藏价值（流动性差但覆盖稀少）",
    price: 12,
    eps: 1.6,
    targetPE: 12,
    d0: 0.3,
    g: 0.02,
    r: 0.1,
    avgDailyVolumeUsd: 3e6,
    analystCount: 1,
    sigmaPer: 0.07,
    horizon: 63,
  },
  overhyped: {
    id: "overhyped",
    label: "炒作高价（高 PE + 覆盖扎堆）",
    price: 45,
    eps: 0.5,
    targetPE: 55,
    d0: 0,
    g: 0,
    r: 0,
    avgDailyVolumeUsd: 40e6,
    analystCount: 8,
    sigmaPer: 0.09,
    horizon: 63,
  },
  neglected: {
    id: "neglected",
    label: "零覆盖冷门（基本面尚可但无人问津）",
    price: 8,
    eps: 1.0,
    targetPE: 10,
    d0: 0.2,
    g: 0.01,
    r: 0.09,
    avgDailyVolumeUsd: 0.4e6,
    analystCount: 0,
    sigmaPer: 0.06,
    horizon: 63,
  },
};

export default smallCapValueSummary;