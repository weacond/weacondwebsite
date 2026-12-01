// lib/maxPain.js — 期权 Max Pain（最大痛点）：使所有未平仓期权买方总内在价值最小的结算价，纯函数
//
// 概念：Max Pain 是到期结算价上「期权卖方总赔付最少 = 买方总内在价值最小」的价格，
//   常被视为到期日股价被「吸」向的磁心（卖方利益最大、买方总痛点最大处）。
//   内在价值在到期 T=0：call=max(S−K,0)、put=max(K−S,0)。
// 本工具用【合成】未平仓量(OI)剖面（钟形/均匀 + 可加偏斜 oiSkew）+ 行权价网格，
//   对结算价 S 在 spot 附近搜索 argmin 总赔付。OI 为合成假设（非真实行情）。
// 核心性质：对称 OI（oiSkew=0）→ maxPain≈spot（钟形剖面关于 spot 对称，加权中心=spot）；
//   oiSkew>0（看多 OI 偏重）→ 痛点下移（看多 OI 把价格「压」向更低结算）；oiSkew<0 → 痛点上移。
// 确定性、零外部依赖。教育性参考，非投资建议。
export const STORAGE_KEY = "weacond:maxPain:v1";

function num(x) {
  const n = typeof x === "number" ? x : parseFloat(String(x));
  return Number.isFinite(n) ? n : 0;
}

// 行权价网格：spot×(1±pct)，按 step（小数）间距等距；step<=0 时回退 pct 等距。
// @param {number} spot 现价（>0）
// @param {{pct?:number, step?:number}} [opts]
// @returns {number[]} 升序行权价
export function buildStrikes(spot, opts = {}) {
  const s = num(spot);
  const pct = Math.max(0.001, num(opts.pct) || 0.1);
  let step = num(opts.step) || 0;
  if (!(s > 0)) return [];
  const lo = s * (1 - pct);
  const hi = s * (1 + pct);
  if (!(step > 0)) step = (hi - lo) / 10;
  const strikes = [];
  for (let K = Math.ceil((lo) / step) * step; K <= hi + 1e-9; K += step) {
    strikes.push(Math.round(K * 100) / 100);
  }
  return strikes;
}

// OI 剖面：'bell' 钟形（ATM 最重，按 ((K−spot)/spread) 高斯衰减）/ 'uniform' 均匀（全 1）。
// @param {number[]} strikes 行权价
// @param {number} spot 现价
// @param {{model?:'bell'|'uniform', spread?:number}} [opts] spread 为钟形宽度（占 spot 比例，默认 0.1）
// @returns {number[]} 与 strikes 等重的 OI 权重
export function oiProfile(strikes, spot, opts = {}) {
  const s = num(spot);
  const model = opts.model === "uniform" ? "uniform" : "bell";
  const spread = Math.max(0.01, num(opts.spread) || 0.1);
  if (model === "uniform") return strikes.map(() => 1);
  const w = (spread * s) || 1;
  return strikes.map((K) => Math.exp(-Math.pow((K - s) / w, 2)));
}

// 结算价 S 处，所有期权的总内在价值（×OI×合约规模）——卖方总赔付。
// @param {number} S 候选结算价
// @param {number[]} strikes 行权价
// @param {number[]} oiCall 各 strike 看多 OI
// @param {number[]} oiPut 各 strike 看跌 OI
// @param {number} contractSize 合约规模（非法/≤0 回退 100）
export function totalIntrinsic(S, strikes, oiCall, oiPut, contractSize = 100) {
  let total = 0;
  const n = strikes.length;
  for (let i = 0; i < n; i++) {
    const K = strikes[i];
    total += (oiCall[i] || 0) * Math.max(S - K, 0) + (oiPut[i] || 0) * Math.max(K - S, 0);
  }
  const cs = num(contractSize) > 0 ? num(contractSize) : 100;
  return total * cs;
}

// 主函数：给定现价 + OI 剖面，搜索使总赔付最小的结算价（maxPain）。
// 在 spot×(1±pct) 上以细网格搜索 argmin；对称 OI→≈spot，oiSkew 倾斜痛点。
// @param {object} inputs { spot, iv?(仅上下文), r?(仅上下文), contractSize?, pct?, step?,
//   oiModel?('bell'|'uniform'), oiSpread?, oiSkew?(∈[-1,1], 看多 OI 相对看跌的偏重) }
// @returns {valid:boolean, ...} 非法(spot≤0 / 无 strike) → {valid:false, reason}
export function maxPain(inputs = {}) {
  const {
    spot,
    iv = 0.2,
    r = 0.04,
    contractSize = 100,
    pct = 0.1,
    step = 0.02,
    oiModel = "bell",
    oiSpread = 0.1,
    oiSkew = 0,
  } = inputs;
  const s = num(spot);
  if (!(s > 0)) return { valid: false, reason: "spot" };
  const strikes = buildStrikes(s, { pct, step });
  if (strikes.length === 0) return { valid: false, reason: "strikes" };
  const base = oiProfile(strikes, s, { model: oiModel, spread: oiSpread });
  // 偏斜：oiSkew>0 → 看多 OI 偏重（痛点下移），<0 → 看跌 OI 偏重（痛点上移）
  const skew = Math.max(-1, Math.min(1, num(oiSkew)));
  const oiCall = base.map((w) => w * (1 + skew));
  const oiPut = base.map((w) => w * (1 - skew));
  // 搜索网格：spot×(1±pct)，细密（约 400 点）
  const lo = s * (1 - pct);
  const hi = s * (1 + pct);
  const steps = 400;
  let best = lo;
  let bestTotal = Infinity;
  const curve = [];
  for (let i = 0; i <= steps; i++) {
    const S = lo + ((hi - lo) * i) / steps;
    const total = totalIntrinsic(S, strikes, oiCall, oiPut, contractSize);
    curve.push({ S, total });
    if (total < bestTotal) {
      bestTotal = total;
      best = S;
    }
  }
  const atSpot = totalIntrinsic(s, strikes, oiCall, oiPut, contractSize);
  // 痛点处的「赔付减少」相对 spot（卖方在痛点比在 spot 少赔多少）
  const saved = atSpot - bestTotal;
  const savedPct = atSpot > 0 ? saved / atSpot : 0;
  return {
    valid: true,
    spot: s,
    iv,
    r,
    maxPain: Math.round(best * 100) / 100,
    totalAtPain: bestTotal,
    totalAtSpot: atSpot,
    saved,
    savedPct,
    driftPct: ((best - s) / s) * 100, // 痛点相对现价的偏移 %
    strikes,
    oiSkew: skew,
    oiModel,
    contractSize,
    curve,
  };
}

// 预设：常见 Max Pain 情景。
export const MAXPAIN_PRESETS = {
  equity: {
    id: "equity",
    label: "股票(对称 OI)",
    labelEn: "Equity (symmetric OI)",
    spot: 100,
    iv: 0.2,
    pct: 0.1,
    step: 0.02,
    oiModel: "bell",
    oiSpread: 0.1,
    oiSkew: 0,
  },
  callHeavy: {
    id: "callHeavy",
    label: "看多 OI 偏重(痛点下移)",
    labelEn: "Call-heavy OI (pain ↓)",
    spot: 100,
    iv: 0.25,
    pct: 0.1,
    step: 0.02,
    oiModel: "bell",
    oiSpread: 0.08,
    oiSkew: 0.4,
  },
  putHeavy: {
    id: "putHeavy",
    label: "看跌 OI 偏重(痛点上移)",
    labelEn: "Put-heavy OI (pain ↑)",
    spot: 100,
    iv: 0.25,
    pct: 0.1,
    step: 0.02,
    oiModel: "bell",
    oiSpread: 0.08,
    oiSkew: -0.4,
  },
  crypto: {
    id: "crypto",
    label: "加密(宽 IV / 均匀 OI)",
    labelEn: "Crypto (wide IV, uniform OI)",
    spot: 60000,
    iv: 0.6,
    pct: 0.15,
    step: 0.03,
    oiModel: "uniform",
    oiSpread: 0.1,
    oiSkew: 0,
  },
};

export { num };

