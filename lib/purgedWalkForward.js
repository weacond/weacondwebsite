// lib/purgedWalkForward.js — Purged Walk-Forward 样本外审计（CPCV 家族成员，防跨段信息泄漏）
//
// 方法（López de Prado, Advances in Financial ML 2018 的确定性 walk-forward 成员）：
// 把逐期收益序列均分为 nFolds 个连续测试段，每段带防护带——
//   purge   ：段起点之前丢弃 purge 期（防回看型统计向后泄漏进本段）；
//   embargo ：段终点之后丢弃 embargo 期（防相邻段信息向前污染本段）。
// 只有每折的「纯测试段」参与统计；pooled 样本外(OOS)指标对比全样本(IS)指标，
// 量化「样本内→样本外」的衰减幅度与跨段稳定性（正收益段占比）。
//
// 诚实边界（assumptions[] 全披露）：
//   - 本审计不能追溯修复「参数选择泄漏」——参数是看着全量数据挑的；
//     它度量的是跨段稳定性，不是真 OOS。真 OOS 需只在训练段重优化（后续候选）。
//   - 判定用逐期均值（对 std=0 稳健）；Sharpe 为样本口径（n−1，rf=0），仅列示参考。
//
// 纯函数、零依赖、SSR/Edge 安全；graceful：永不抛、永不 NaN、输入不改动。

const MIN_FOLD = 5;     // 每折最少观测（防护带扣完后仍不足 → 该折跳过）
const MAX_FOLDS = 20;   // 折数上限（防 UI 误输入产生海量小折）

// 样本 mean/std（n−1 分母，与 risk.js/sharpe.js 口径一致）；n<2 → std=NaN
function meanStd(arr) {
  const n = arr.length;
  if (n < 2) return { mean: n === 1 ? arr[0] : NaN, std: NaN };
  const mean = arr.reduce((a, b) => a + b, 0) / n;
  let ss = 0;
  for (const x of arr) ss += (x - mean) * (x - mean);
  return { mean, std: Math.sqrt(ss / (n - 1)) };
}

// 周期 Sharpe = mean/std（样本口径）；std≤0 或 NaN → 0（明示退化，不编造）。
// 阈值 1e-12：常数序列的浮点累加噪声（std~1e-17 级）视为数值上的 0——
// 真实收益数据的逐期 std 至少 1e-4 量级，此阈值不会误伤合法输入。
function periodSharpe(arr) {
  const { mean, std } = meanStd(arr);
  if (!Number.isFinite(std) || std <= 1e-12) return 0;
  return mean / std;
}

function hitRate(arr) {
  if (arr.length === 0) return 0;
  return arr.filter((x) => x > 0).length / arr.length;
}

// ── 判定分档（阈值全披露，见 assumptions[3]）──
// fragile：正收益段占比 < 50%（跨段不稳定 → 疑似过拟合/单边市依赖）
// consistent：正段占比 ≥ 60% 且 OOS 均值 ≥ IS 均值的一半（衰减可控）
// degrading：IS>0 但 OOS 均值 < IS 的一半（明显衰减）
// mixed：其余（信息不足以归类，诚实呈现）
export function cvVerdict({ issMean, oosMean, positiveRatio }) {
  if (!Number.isFinite(issMean) || !Number.isFinite(oosMean) || !Number.isFinite(positiveRatio)) return "mixed";
  if (positiveRatio < 0.5) return "fragile";
  if (issMean > 0 && oosMean >= 0.5 * issMean && positiveRatio >= 0.6) return "consistent";
  if (issMean > 0 && oosMean < 0.5 * issMean) return "degrading";
  return "mixed";
}

// ── 主入口 ──
// 输入 { returns: number[]（逐期收益小数）, folds: k(2..20, 默认5), purge: number(默认0), embargo: number(默认0) }
// 输出 { valid, n, folds, purge, embargo, perFold[], oos{}, is{}, decay{}, positiveFolds,
//         positiveRatio, verdict, assumptions[], notAdvice } 或 { valid:false, reason, assumptions[], notAdvice }
export function purgedWalkForward(input, lang = "zh") {
  // 默认参数只兜 undefined，null 会直穿——引擎哲学「永不抛」，可选链自兜（同 deflatedSharpe 教训）
  const raw = Array.isArray(input?.returns) ? input.returns : [];
  const returns = raw.filter((x) => Number.isFinite(x));
  const n = returns.length;

  const kRaw = Math.floor(Number(input?.folds));
  const folds = Math.min(MAX_FOLDS, Math.max(2, Number.isFinite(kRaw) ? kRaw : 5));
  const gRaw = Math.floor(Number(input?.purge));
  const purge = Math.max(0, Number.isFinite(gRaw) ? gRaw : 0);
  const eRaw = Math.floor(Number(input?.embargo));
  const embargo = Math.max(0, Number.isFinite(eRaw) ? eRaw : 0);

  const assumptions =
    lang === "en"
      ? [
          "Continuous walk-forward splits: the series is divided into k equal segments; each segment is trimmed by a purge window at the head (prevents lookback-indicator leakage across segments) and an embargo window at the tail (prevents information bleeding into the next segment); trimmed parts are excluded from that segment's statistics.",
          "Non-retraining CPCV: strategy parameters are given (you already chose them); this audit measures cross-segment stability of the same parameters and cannot retroactively fix parameter-selection leakage. True OOS requires re-optimizing on training segments only (future candidate).",
          "Verdict uses per-period mean and positive-segment ratio; Sharpe is sample-based (n−1, rf=0), shown for reference only.",
          "Educational reference, not investment advice.",
        ]
      : [
          "连续 walk-forward 分折：序列均分 k 段；每段掐头 purge 期（防回看指标跨段泄漏）、掐尾 embargo 期（防下一段信息前渗），掐掉的部分不参与该段统计。",
          "非重训练式 CPCV：策略参数是给定的（你已选定），本审计度量『同一参数跨段稳定性』，不能追溯修复参数选择泄漏；真 OOS 需只在训练段重优化（后续候选）。",
          "判定用逐期均值与正收益段占比；Sharpe 为样本口径（n−1，rf=0），仅列示参考。",
          "教育性参考，非投资建议。",
        ];

  if (n < folds) {
    return { valid: false, reason: `need at least ${folds} returns to split into ${folds} folds (got ${n})`, assumptions, notAdvice: true };
  }
  const foldWidth = Math.floor(n / folds);
  if (foldWidth - purge - embargo < MIN_FOLD) {
    return { valid: false, reason: `fold width ${foldWidth} − purge ${purge} − embargo ${embargo} < minFold ${MIN_FOLD} — guards too wide for this sample`, assumptions, notAdvice: true };
  }

  const perFold = [];
  const oosAll = [];
  for (let i = 0; i < folds; i++) {
    // 均分：前 folds−1 段各 foldWidth 点，末段吃掉余数（保证全覆盖、不重不漏）
    const start = i * foldWidth;
    const end = i === folds - 1 ? n : start + foldWidth;
    const seg = returns.slice(start + purge, end - embargo);
    if (seg.length < MIN_FOLD) continue; // 防护带吃掉过多 → 诚实跳过（不硬凑）
    const { mean, std } = meanStd(seg);
    perFold.push({
      index: i,
      start: start + purge,
      end: end - embargo,
      n: seg.length,
      mean,
      std,
      sharpe: periodSharpe(seg),
      hitRate: hitRate(seg),
    });
    oosAll.push(...seg);
  }
  if (perFold.length === 0) {
    return { valid: false, reason: "no fold survived purge/embargo guards", assumptions, notAdvice: true };
  }

  const isStats = meanStd(returns);
  const oosStats = meanStd(oosAll);
  const positiveFolds = perFold.filter((f) => f.mean > 0).length;
  const positiveRatio = positiveFolds / perFold.length;

  return {
    valid: true,
    n,
    folds,
    purge,
    embargo,
    perFold,
    oos: { n: oosAll.length, mean: oosStats.mean, std: oosStats.std, sharpe: periodSharpe(oosAll), hitRate: hitRate(oosAll) },
    is: { n, mean: isStats.mean, std: isStats.std, sharpe: periodSharpe(returns), hitRate: hitRate(returns) },
    decay: {
      meanDrop: isStats.mean - oosStats.mean,
      // 注意：meanStd 只返回 {mean,std}——sharpe 必须显式调 periodSharpe（曾误写 isStats.sharpe → undefined → NaN）
      sharpeDrop: periodSharpe(returns) - periodSharpe(oosAll),
    },
    positiveFolds,
    positiveRatio,
    verdict: cvVerdict({ issMean: isStats.mean, oosMean: oosStats.mean, positiveRatio }),
    assumptions,
    notAdvice: true,
  };
}

export default purgedWalkForward;