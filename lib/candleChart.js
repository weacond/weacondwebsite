// lib/candleChart.js — 纯 SVG 蜡烛图（K 线）渲染（无图表库依赖、确定性、可单测）
//
// 设计：几何与渲染分离，与 lib/indicatorChart.js 同风格、同哲学（纯函数、零外部依赖）。
//   - layoutCandles(opts) → 几何对象（x/y 缩放、蜡烛宽、图区边界、价/量轴），单一事实源；
//   - renderCandleChart(opts) → <svg> 字符串（蜡烛 + 成交量 + 叠加线 + 坐标轴 + 可选十字光标）。
// 交互（十字光标/悬停读数）由 components/CandleChart.js 承担：它调用 layoutCandles 把鼠标像素
// 映射到同一套坐标，再调 renderCandleChart({..., crosshair}) 重绘——几何不重复实现。
//
// 蜡烛：{ high, low, close, open?, volume? }。缺 open 时按「前一根收盘」约定补（仅 3 列 OHLC 时的标准做法）。
// 遇 null/NaN 在折线/柱上断开，绝不抛。
//
// opts: { candles, overlay=[], volume=false, crosshair=null, width, height, priceAxis, timeAxis, labels=[], title="" }
// crosshair: { index, y? } —— 在 x(index) 处画竖直虚线，y（像素）处画水平虚线。

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );
}

// 缺 open 的蜡烛补「前一根收盘」（首根用自身收盘）；volume 缺省 null。
export function withOpen(candles) {
  const arr = Array.isArray(candles) ? candles : [];
  let prevClose = null;
  return arr.map((c) => {
    if (!c || typeof c !== "object") return null;
    const high = num(c.high),
      low = num(c.low),
      close = num(c.close);
    const openRaw = c.open;
    const open =
      openRaw != null && Number.isFinite(Number(openRaw))
        ? Number(openRaw)
        : prevClose != null
        ? prevClose
        : close;
    const volume = c.volume != null && Number.isFinite(Number(c.volume)) ? Number(c.volume) : null;
    prevClose = close;
    return { open, high, low, close, volume };
  });
}

function num(x) {
  const n = typeof x === "number" ? x : parseFloat(String(x));
  return Number.isFinite(n) ? n : 0;
}

// 「漂亮」的价位刻度：取 5 条附近整十/整百的等距刻度。
export function priceTicks(lo, hi, n = 5) {
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) return [lo, hi];
  const span = hi - lo;
  const rawStep = span / Math.max(2, n - 1);
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  const niceStep = (norm >= 5 ? 5 : norm >= 2 ? 2 : norm >= 1 ? 1 : 0.5) * mag;
  const start = Math.ceil(lo / niceStep) * niceStep;
  const ticks = [];
  for (let v = start; v <= hi + 1e-9; v += niceStep) ticks.push(Math.round(v * 1e6) / 1e6);
  return ticks.length ? ticks : [lo, hi];
}

// 时间轴标签索引（在 count 上均匀取 ~n 个不重复的下标，含首尾）。
export function timeTicks(count, n = 5) {
  if (count <= 1) return count === 1 ? [0] : [];
  const out = new Set();
  out.add(0);
  out.add(count - 1);
  for (let k = 1; k < n - 1; k++) out.add(Math.round((k * (count - 1)) / (n - 1)));
  return [...out].sort((a, b) => a - b);
}

// 几何：所有坐标从这里出，渲染与交互共用同一套（单一事实源）。
export function layoutCandles(opts = {}) {
  const {
    candles = [],
    overlay = [],
    volume = false,
    width = 800,
    height = 300,
  } = opts;
  const padL = 46,
    padR = 12,
    padT = 10,
    padB = 22;
  const volH = volume ? Math.round(height * 0.18) : 0;
  const gap = volume ? 10 : 0;
  const plotLeft = padL;
  const plotRight = width - padR;
  const plotW = Math.max(1, plotRight - plotLeft);
  const priceTop = padT;
  const priceBottom = height - padB - volH - gap;
  const volTop = priceBottom + gap;
  const volBottom = height - padB;

  const clean = withOpen(candles).filter((c) => c && Number.isFinite(c.high) && Number.isFinite(c.low));
  const count = clean.length;

  // 价格值域：含所有蜡烛 H/L 与叠加线有效值
  let lo = Infinity,
    hi = -Infinity;
  for (const c of clean) {
    if (c.high > hi) hi = c.high;
    if (c.low < lo) lo = c.low;
  }
  for (const o of overlay) if (o && Array.isArray(o.data)) {
    for (const v of o.data) if (typeof v === "number" && Number.isFinite(v)) {
      if (v > hi) hi = v;
      if (v < lo) lo = v;
    }
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
    lo = 0;
    hi = 1;
  }
  const pad = (hi - lo) * 0.06 || 1;
  lo = lo - pad;
  hi = hi + pad;

  // 成交量值域
  let volMax = 0;
  for (const c of clean) if (c.volume != null && c.volume > volMax) volMax = c.volume;

  const step = count < 2 ? plotW : plotW / count;
  const candleW = Math.max(1, Math.min(step * 0.6, 14));
  const x = (i) => plotLeft + (i + 0.5) * step;
  const yPrice = (v) => priceTop + ((hi - v) / (hi - lo || 1)) * Math.max(1, priceBottom - priceTop);
  const yVol = (v) => volBottom - (volMax > 0 ? (v / volMax) * (volBottom - volTop) : 0);

  return {
    width,
    height,
    padL,
    padR,
    padT,
    padB,
    plotLeft,
    plotRight,
    plotW,
    priceTop,
    priceBottom,
    volTop,
    volBottom,
    volH,
    count,
    step,
    candleW,
    priceLo: lo,
    priceHi: hi,
    volMax,
    x,
    yPrice,
    yVol,
    candles: clean,
  };
}

// 渲染完整蜡烛图 SVG。
// overlays: [{ data: number[], color, label, dash }] —— 与 candles 对齐的叠加线（如 supertrend、Aroon）。
// crosshair: { index, y } —— 在 x(index) 竖直、y（像素，相对图高）水平画虚线。
export function renderCandleChart(opts = {}) {
  const {
    candles = [],
    overlays = [],
    overlay = [],
    volume = false,
    crosshair = null,
    labels = [],
    width = 800,
    height = 300,
    title = "",
  } = opts;
  // 归一 overlays：支持「单对象 {data,color,label}」「值数组 number[]」「对象数组」
  const ov = normOverlays(overlay, overlays);

  const G = layoutCandles({ candles, overlay: ov, volume, width, height });
  if (G.count < 1) {
    return `<svg viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg" class="w-full" style="height:${height}px" role="img" aria-label="${esc(
      title || "蜡烛图"
    )}"><text x="${width / 2}" y="${height / 2}" text-anchor="middle" fill="#94a3b8" font-size="12">${esc(
      "数据不足，无法绘图"
    )}</text></svg>`;
  }

  const parts = [];
  parts.push(
    `<svg viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg" class="w-full" style="height:${height}px" role="img" aria-label="${esc(
      title || "蜡烛图"
    )}" preserveAspectRatio="none">`
  );
  parts.push(`<rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff"/>`);

  // 价格网格 + 标签
  for (const t of priceTicks(G.priceLo, G.priceHi, 5)) {
    if (t < G.priceLo || t > G.priceHi) continue;
    const y = G.yPrice(t);
    parts.push(
      `<line x1="${G.plotLeft}" y1="${y.toFixed(1)}" x2="${G.plotRight}" y2="${y.toFixed(1)}" stroke="#eef2f7"/>`
    );
    parts.push(
      `<text x="${G.plotLeft - 6}" y="${(y + 3).toFixed(1)}" text-anchor="end" fill="#94a3b8" font-size="10">${fmtNum(t)}</text>`
    );
  }

  // 时间轴标签
  if (labels && labels.length) {
    for (const idx of timeTicks(G.count, 5)) {
      if (labels[idx] == null) continue;
      parts.push(
        `<text x="${G.x(idx).toFixed(1)}" y="${(G.priceBottom + 16).toFixed(1)}" text-anchor="middle" fill="#94a3b8" font-size="10">${esc(
          labels[idx]
        )}</text>`
      );
    }
  }

  // 成交量柱
  if (volume && G.volH > 0) {
    parts.push(`<line x1="${G.plotLeft}" y1="${G.volBottom}" x2="${G.plotRight}" y2="${G.volBottom}" stroke="#e2e8f0"/>`);
    for (let i = 0; i < G.count; i++) {
      const c = G.candles[i];
      if (!c || c.volume == null) continue;
      const y = G.yVol(c.volume);
      const up = c.close >= c.open;
      parts.push(
        `<rect x="${(G.x(i) - G.candleW / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${G.candleW.toFixed(1)}" height="${(
          G.volBottom - y
        ).toFixed(1)}" fill="${up ? "#86efac" : "#fca5a5"}" opacity="0.7"/>`
      );
    }
  }

  // 蜡烛（影线 + 实体）
  const upColor = "#10b981",
    downColor = "#ef4444";
  for (let i = 0; i < G.count; i++) {
    const c = G.candles[i];
    if (!c) continue;
    const color = c.close >= c.open ? upColor : downColor;
    const xc = G.x(i);
    const yHigh = G.yPrice(c.high),
      yLow = G.yPrice(c.low),
      yO = G.yPrice(c.open),
      yC = G.yPrice(c.close);
    // 影线
    parts.push(`<line x1="${xc.toFixed(1)}" y1="${yHigh.toFixed(1)}" x2="${xc.toFixed(1)}" y2="${yLow.toFixed(1)}" stroke="${color}" stroke-width="1"/>`);
    // 实体
    const top = Math.min(yO, yC);
    const hBody = Math.max(1, Math.abs(yC - yO));
    parts.push(
      `<rect x="${(xc - G.candleW / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${G.candleW.toFixed(1)}" height="${hBody.toFixed(
        1
      )}" fill="${color}"${Math.abs(yC - yO) < 0.6 ? ' stroke="' + color + '" stroke-width="1"' : ""}/>`
    );
  }

  // 叠加线
  for (const o of ov) {
    if (!o || !Array.isArray(o.data)) continue;
    const color = o.color || "#e11d48";
    const dash = ` stroke-dasharray="${o.dash || "5 3"}"`; // 叠加线默认虚线，与 K 线实体视觉区分
    let path = "";
    for (let i = 0; i < o.data.length; i++) {
      const v = o.data[i];
      if (v == null || !Number.isFinite(v)) continue;
      const X = G.x(Math.min(i, G.count - 1));
      const Y = G.yPrice(v);
      path += (path ? " L" : "M") + X.toFixed(1) + " " + Y.toFixed(1);
    }
    if (path) parts.push(`<path d="${path}" fill="none" stroke="${color}" stroke-width="1.6"${dash} opacity="0.9"/>`);
  }

  // 十字光标
  if (crosshair && crosshair.index != null && crosshair.index >= 0 && crosshair.index < G.count) {
    const xc = G.x(crosshair.index);
    parts.push(`<line x1="${xc.toFixed(1)}" y1="${G.priceTop}" x2="${xc.toFixed(1)}" y2="${G.priceBottom}" stroke="#475569" stroke-width="1" stroke-dasharray="4 3"/>`);
    if (crosshair.y != null && crosshair.y >= G.priceTop && crosshair.y <= G.priceBottom) {
      parts.push(`<line x1="${G.plotLeft}" y1="${crosshair.y.toFixed(1)}" x2="${G.plotRight}" y2="${crosshair.y.toFixed(1)}" stroke="#475569" stroke-width="1" stroke-dasharray="4 3"/>`);
    }
  }

  parts.push("</svg>");
  return parts.join("");
}

function fmtNum(v) {
  if (v == null || !Number.isFinite(v)) return "";
  const a = Math.abs(v);
  if (a >= 1000) return v.toLocaleString("en-US", { maximumFractionDigits: 0 });
  if (a >= 100) return v.toFixed(1);
  if (a >= 1) return v.toFixed(2);
  return v.toFixed(3);
}


// overlay 归一：单对象 {data,color,label,dash} → [它]；值数组 number[] → 一条默认色；对象数组 → 原样。
function normOverlays(overlay, overlays) {
  const src = overlay != null ? overlay : overlays;
  if (!src) return [];
  if (Array.isArray(src)) {
    if (!src.length) return [];
    if (typeof src[0] === "number") return [{ data: src, color: "#e11d48" }];
    return src; // 已是对象数组
  }
  return [{ data: src.data, color: src.color || "#e11d48", label: src.label, dash: src.dash }];
}

// ── 视口（viewport）数学 ──────────────────────────────────────────────────
// 组件缩放/平移交互的纯函数，单一事实源、可单测。视口 = [start, end] 闭区间下标，
// 指向完整蜡烛数组；组件只对 slice(start, end+1) 的窗口做布局/渲染，故渲染几何无需改动。
// 约定：0 ≤ start ≤ end ≤ count-1，窗口至少 minSpan 根（count<minSpan 时取全量）。

// 钳制到合法视口。
export function clampViewport(start, end, count, minSpan = 5) {
  if (count <= 0) return [0, 0];
  const maxEnd = count - 1;
  const min = Math.max(1, Math.min(minSpan, count));
  let s = Number.isFinite(start) ? Math.round(start) : 0;
  let e = Number.isFinite(end) ? Math.round(end) : maxEnd;
  s = Math.max(0, Math.min(s, maxEnd));
  e = Math.max(0, Math.min(e, maxEnd));
  if (s > e) {
    const t = s;
    s = e;
    e = t;
  }
  if (e - s + 1 < min) {
    e = Math.min(maxEnd, s + min - 1);
    s = Math.max(0, e - min + 1);
  }
  return [s, e];
}

// 围绕锚点 anchor∈[0,1]（相对图区水平位置）缩放：factor<1 放大(窗口缩小)，>1 缩小(窗口放大)。
export function zoomViewport(start, end, count, factor, anchor = 0.5, minSpan = 5) {
  if (count <= 0) return [0, 0];
  const cur = end - start + 1;
  if (cur <= 1 || !Number.isFinite(factor) || factor <= 0) return clampViewport(start, end, count, minSpan);
  const next = Math.max(minSpan, Math.round(cur * factor));
  const a = anchor < 0 ? 0 : anchor > 1 ? 1 : anchor;
  const pivot = start + a * cur;
  const s = Math.round(pivot - a * next);
  return clampViewport(s, s + next - 1, count, minSpan);
}

// 平移 delta 根（>0 右移、<0 左移），越界由 clampViewport 钳制。
export function panViewport(start, end, count, delta, minSpan = 5) {
  const d = Math.round(Number(delta) || 0);
  if (!d) return clampViewport(start, end, count, minSpan);
  return clampViewport(start + d, end + d, count, minSpan);
}

