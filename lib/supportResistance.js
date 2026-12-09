// lib/supportResistance.js — 支撑/阻力位 + 突破检测（纯函数、零依赖、SSR 安全）
//
// 蓝图「三引擎」之技术面：公允价值（基础面）+ S/R 突破（技术面）+ IV（波动面）。
// 流程：分形摆动点 → 价格聚类成水平位 → 触碰次数+新近度强度评分 → 收盘价突破检测。
//
// 诚实原则（继承 §5 约定）：数据不足/非法输入 → {valid:false, reason}，绝不抛；
// assumptions 全披露；notAdvice 恒 true；水平位是统计参考，不是预测保证。
// candle 形状对齐 lib/marketdata.js：{high, low, close}（open/volume 可缺省）。

export const MIN_CANDLES = 20; // 最少 K 线数（低于此分形摆动无统计意义）
export const DEFAULT_SWING_WINDOW = 2; // 分形窗口：左右各 N 根
export const DEFAULT_TOLERANCE_PCT = 0.75; // 聚类容差：价差 <= 此% 的摆动点合并为同一水平位
export const DEFAULT_BUFFER_PCT = 0.25; // 突破确认缓冲：收盘越过水平位此% 才算有效突破
export const DEFAULT_CONFIRM_BARS = 3; // 突破确认窗口：回看 N 根找「一侧→另一侧」穿越
export const DEFAULT_MAX_LEVELS = 6; // 输出水平位上限（按强度降序）

function fail(reason) {
  return { valid: false, reason };
}

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : NaN);

// 输入校验：数组、每根 high/low/close 有限且 high>=low、数量达标。
function normalizeCandles(candles, minCandles) {
  if (!Array.isArray(candles)) return { ok: false, reason: "candles must be an array" };
  if (candles.length < minCandles) return { ok: false, reason: `need >= ${minCandles} candles (got ${candles.length})` };
  const list = [];
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const high = num(c && c.high);
    const low = num(c && c.low);
    const close = num(c && c.close);
    if (!Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(close) || high < low || low <= 0) {
      return { ok: false, reason: `candle[${i}] invalid (need finite high>=low>0, close)` };
    }
    list.push({ high, low, close });
  }
  return { ok: true, list };
}

// 分形摆动点：high[i] 严格大于 ±window 内全部 high（平票/平台区不产摆动点——严格极值更干净，
// 近似水平位交给聚类容差合并）。返回 [{index, price, kind:'high'|'low'}]，按 index 升序。
export function detectSwings(candles, window = DEFAULT_SWING_WINDOW) {
  const w = Number.isInteger(window) && window >= 1 ? window : DEFAULT_SWING_WINDOW;
  const n = candles.length;
  const out = [];
  for (let i = w; i < n - w; i++) {
    let isHigh = true;
    let isLow = true;
    for (let j = i - w; j <= i + w; j++) {
      if (j === i) continue;
      if (candles[j].high >= candles[i].high) isHigh = false;
      if (candles[j].low <= candles[i].low) isLow = false;
    }
    if (isHigh) out.push({ index: i, price: candles[i].high, kind: "high" });
    else if (isLow) out.push({ index: i, price: candles[i].low, kind: "low" });
  }
  return out;
}

// 聚类：按价格升序，质心法——|p − 簇均值| <= tol% 并入当前簇。
// 返回水平位 [{price, touches, highCount, lowCount, firstTouchIndex, lastTouchIndex}]，按 price 升序。
export function clusterLevels(swings, tolerancePct = DEFAULT_TOLERANCE_PCT) {
  const tol = num(tolerancePct);
  const t = Number.isFinite(tol) && tol > 0 ? tol : DEFAULT_TOLERANCE_PCT;
  const sorted = (Array.isArray(swings) ? swings : [])
    .filter((s) => s && Number.isFinite(s.price) && s.price > 0)
    .slice()
    .sort((a, b) => a.price - b.price);
  const levels = [];
  let cluster = [];
  const flush = () => {
    if (cluster.length === 0) return;
    const mean = cluster.reduce((s, x) => s + x.price, 0) / cluster.length;
    levels.push({
      price: mean,
      touches: cluster.length,
      highCount: cluster.filter((x) => x.kind === "high").length,
      lowCount: cluster.filter((x) => x.kind === "low").length,
      firstTouchIndex: Math.min(...cluster.map((x) => x.index)),
      lastTouchIndex: Math.max(...cluster.map((x) => x.index)),
    });
    cluster = [];
  };
  for (const s of sorted) {
    if (cluster.length === 0) {
      cluster.push(s);
      continue;
    }
    const mean = cluster.reduce((acc, x) => acc + x.price, 0) / cluster.length;
    if (Math.abs(s.price - mean) / mean * 100 <= t) cluster.push(s);
    else {
      flush();
      cluster.push(s);
    }
  }
  flush();
  return levels;
}

// 强度评分 0–100：触碰分量（封顶 5 次 → 60 分）+ 新近度分量（末次触碰距结尾线性衰减 → 40 分）。
export function scoreLevel(level, totalBars) {
  const touches = Number.isFinite(level && level.touches) ? level.touches : 0;
  const n = Number.isFinite(totalBars) && totalBars > 1 ? totalBars : 2;
  const barsSince = n - 1 - (Number.isFinite(level && level.lastTouchIndex) ? level.lastTouchIndex : 0);
  const touchScore = (Math.min(touches, 5) / 5) * 60;
  const recencyScore = Math.max(0, 1 - barsSince / n) * 40;
  return Math.round(touchScore + recencyScore);
}

// 分类 + 排序：相对 lastClose 分 support/resistance/at（容差带内为 at），
// distancePct 带符号（负=在价下），强度降序取前 maxLevels。
export function classifyLevels(levels, lastClose, totalBars, maxLevels = DEFAULT_MAX_LEVELS, tolerancePct = DEFAULT_TOLERANCE_PCT) {
  const close = num(lastClose);
  if (!Number.isFinite(close) || close <= 0) return [];
  const tol = num(tolerancePct);
  const t = Number.isFinite(tol) && tol > 0 ? tol : DEFAULT_TOLERANCE_PCT;
  const cap = Number.isInteger(maxLevels) && maxLevels > 0 ? maxLevels : DEFAULT_MAX_LEVELS;
  const scored = (Array.isArray(levels) ? levels : []).map((l) => {
    const distancePct = ((l.price - close) / close) * 100;
    const kind = Math.abs(distancePct) <= t ? "at" : distancePct < 0 ? "support" : "resistance";
    return { ...l, distancePct: +distancePct.toFixed(2), kind, strength: scoreLevel(l, totalBars) };
  });
  scored.sort((a, b) => b.strength - a.strength || Math.abs(a.distancePct) - Math.abs(b.distancePct));
  return scored.slice(0, cap);
}

// 突破检测：回看 confirmBars，收盘「一侧→另一侧」且越过 buffer% → 最近一次穿越获胜。
// 返回 {state:'breakout_up'|'breakdown_down'|'inside', ...}；inside 时无 level 字段。
export function detectBreakout(candles, levels, opts = {}) {
  const o = opts && typeof opts === "object" ? opts : {};
  const buf = num(o.bufferPct);
  const bufferPct = Number.isFinite(buf) && buf >= 0 ? buf : DEFAULT_BUFFER_PCT;
  const cb = num(o.confirmBars);
  const confirmBars = Number.isInteger(cb) && cb > 0 ? Math.min(cb, candles.length - 1) : DEFAULT_CONFIRM_BARS;
  const n = candles.length;
  let best = null;
  for (const l of Array.isArray(levels) ? levels : []) {
    const price = num(l && l.price);
    if (!Number.isFinite(price) || price <= 0) continue;
    const upTh = price * (1 + bufferPct / 100);
    const downTh = price * (1 - bufferPct / 100);
    for (let j = Math.max(1, n - confirmBars); j < n; j++) {
      const prev = candles[j - 1].close;
      const cur = candles[j].close;
      if (prev <= price && cur > upTh) {
        if (!best || j > best.barIndex) best = { state: "breakout_up", levelPrice: price, direction: "up", barIndex: j, crossClose: cur, touches: l.touches || 0 };
      } else if (prev >= price && cur < downTh) {
        if (!best || j > best.barIndex) best = { state: "breakdown_down", levelPrice: price, direction: "down", barIndex: j, crossClose: cur, touches: l.touches || 0 };
      }
    }
  }
  return best || { state: "inside" };
}

/**
 * analyzeSupportResistance(candles, opts) — 编排器。
 * opts: {swingWindow, tolerancePct, bufferPct, confirmBars, maxLevels, minCandles}
 * 返回 {valid, lastClose, swingCount, levelCount, levels[], breakout, assumptions[], notAdvice:true} | {valid:false, reason}
 */
export function analyzeSupportResistance(candles, opts = {}) {
  const o = opts && typeof opts === "object" ? opts : {};
  const lang = o.lang === "en" ? "en" : "zh";
  const minCandles = Number.isInteger(o.minCandles) && o.minCandles >= 5 ? o.minCandles : MIN_CANDLES;
  const norm = normalizeCandles(candles, minCandles);
  if (!norm.ok) return fail(norm.reason);
  const list = norm.list;
  const w = Number.isInteger(o.swingWindow) && o.swingWindow >= 1 ? o.swingWindow : DEFAULT_SWING_WINDOW;
  const tol = num(o.tolerancePct);
  const tolerancePct = Number.isFinite(tol) && tol > 0 ? tol : DEFAULT_TOLERANCE_PCT;
  const buf = num(o.bufferPct);
  const bufferPct = Number.isFinite(buf) && buf >= 0 ? buf : DEFAULT_BUFFER_PCT;
  const cb = num(o.confirmBars);
  const confirmBars = Number.isFinite(cb) && cb > 0 ? Math.floor(cb) : DEFAULT_CONFIRM_BARS;
  const swings = detectSwings(list, w);
  const levels = clusterLevels(swings, tolerancePct);
  const lastClose = list[list.length - 1].close;
  const top = classifyLevels(levels, lastClose, list.length, o.maxLevels, tolerancePct);
  const breakout = detectBreakout(list, levels, { bufferPct, confirmBars });
  return {
    valid: true,
    lastClose,
    swingCount: swings.length,
    levelCount: levels.length,
    levels: top,
    breakout,
    assumptions:
      lang === "en"
        ? [
            `Swing points = fractal method: strict local extrema within ±${w} bars (no swings in flat regions)`,
            `Clustering tolerance ${tolerancePct}%: swings within this band merge into one level`,
            `Strength = touch count (capped at 5 → 60 pts) + recency (linear decay → 40 pts), 0–100`,
            `Breakout confirmation: close beyond the level by ${bufferPct}% with a cross within ${confirmBars} bars`,
            `Levels are statistical references, not predictive guarantees; demo data is deterministic local simulation`,
          ]
        : [
            `摆动点 = 分形法：±${w} 根内的严格局部极值（平台区不产摆动点）`,
            `聚类容差 ${tolerancePct}%：价差在此范围内的摆动点合并为同一水平位`,
            `强度 = 触碰次数（封顶 5 次 → 60 分）+ 新近度（线性衰减 → 40 分），0–100`,
            `突破确认：收盘越过水平位 ${bufferPct}% 且回看 ${confirmBars} 根内发生穿越`,
            `水平位是统计参考而非预测保证；演示数据为本地生成的确定性模拟`,
          ],
    notAdvice: true,
  };
}