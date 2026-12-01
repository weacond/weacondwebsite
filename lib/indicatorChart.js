// lib/indicatorChart.js — 纯 SVG 指标图渲染（无依赖、确定性、可单测），与 backtest.drawEquityCurve 同风格
//
// 单面板：主指标线 + 可选叠加线(如 %D/+DI) + 水平参考带(超买/超卖)。
// 值空间 = 指标空间(如 %R∈[−100,0]、CCI 无界)；价格不在此图(避免双轴混淆)。
// 入参 { indicator, overlay, bands, yMin, yMax, width, height } → 返回 <svg> 字符串。
// 遇 null/NaN 在折线上断开(分段)，绝不抛。
//
// bands: [{ value, color?, label? }] 水平参考线。

function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

export function renderIndicatorChart(opts = {}) {
  const {
    indicator = [],
    overlay = [],
    overlays = [],
    bars = [],
    bands = [],
    yMin,
    yMax,
    width = 800,
    height = 240,
    pad = 32,
    title = "",
  } = opts;

  const nums = indicator.filter((v) => typeof v === "number" && Number.isFinite(v));
  // 数据太少 → 返回空 svg（不抛）
  if (nums.length < 2) {
    return `<svg viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg" role="img"${title ? ` aria-label="${esc(title)}"` : ""}></svg>`;
  }

  // 值域：含 bands、overlays、bars 与显式 yMin/yMax（保证所有序列都落在图区内）
  let lo = yMin != null ? yMin : Math.min(...nums);
  let hi = yMax != null ? yMax : Math.max(...nums);
  for (const b of bands) if (b && typeof b.value === "number") {
    lo = Math.min(lo, b.value);
    hi = Math.max(hi, b.value);
  }
  const allSeries = [];
  for (const o of overlays) if (o && Array.isArray(o.data)) allSeries.push(...o.data);
  if (Array.isArray(overlay) && overlay.length) allSeries.push(...overlay);
  if (Array.isArray(bars)) allSeries.push(...bars);
  for (const v of allSeries) if (typeof v === "number" && Number.isFinite(v)) {
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  const range = hi - lo || 1;
  const X = (i, n) => pad + (n < 2 ? 0 : (i / (n - 1)) * (width - 2 * pad));
  const Y = (v) => height - pad - ((v - lo) / range) * (height - 2 * pad);

  // 折线：遇 null/NaN 断开（用 M 起新段）
  const line = (arr, color, dash) => {
    let d = "";
    let started = false;
    arr.forEach((v, i) => {
      if (typeof v !== "number" || !Number.isFinite(v)) {
        started = false;
        return;
      }
      const p = `${X(i, arr.length).toFixed(1)},${Y(v).toFixed(1)}`;
      d += (started ? " L " : " M ") + p;
      started = true;
    });
    if (!d) return "";
    const dashAttr = dash ? ` stroke-dasharray="${dash}"` : "";
    return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${dash ? "1.5" : "2"}"${dashAttr} stroke-linejoin="round" stroke-linecap="round"/>`;
  };

  // 参考带
  let bandsSvg = "";
  for (const b of bands) {
    if (!b || typeof b.value !== "number") continue;
    const yy = Y(b.value).toFixed(1);
    bandsSvg += `<line x1="${pad}" y1="${yy}" x2="${width - pad}" y2="${yy}" stroke="${b.color || "#cbd5e1"}" stroke-width="1" stroke-dasharray="4,4"/>`;
    if (b.label) bandsSvg += `<text x="${width - pad - 2}" y="${(Y(b.value) - 3).toFixed(1)}" fill="${b.color || "#94a3b8"}" font-size="10" text-anchor="end">${esc(b.label)}</text>`;
  }

  // 叠加线：单 overlay（虚线灰）+ overlays 数组（各自颜色/图例）
  const overlayList = [];
  if (Array.isArray(overlay) && overlay.length) overlayList.push({ data: overlay, color: "#94a3b8", dash: "4,3" });
  for (const o of overlays) {
    if (o && Array.isArray(o.data)) overlayList.push(o);
  }

  // 柱状图：从 0 轴到值的竖条（正绿负红）；0 轴落在值域外时夹到图区。置于折线下层。
  let barsSvg = "";
  if (Array.isArray(bars) && bars.length) {
    const n = bars.length;
    const bw = n < 2 ? 2 : Math.max(1, ((width - 2 * pad) / n) * 0.6);
    const y0 = Math.max(pad, Math.min(height - pad, Y(0)));
    bars.forEach((v, i) => {
      if (typeof v !== "number" || !Number.isFinite(v)) return;
      const yy = Y(v);
      const top = Math.min(yy, y0);
      const h = Math.abs(yy - y0);
      const color = v > 0 ? "#10b981" : v < 0 ? "#ef4444" : "#94a3b8";
      // 柱 x 夹到 SVG 边界内，避免首/尾柱(柱宽较大时)越界为负
      const xRaw = X(i, n) - bw / 2;
      const xLeft = Math.max(0, Math.min(xRaw, width - bw));
      barsSvg += `<rect x="${xLeft.toFixed(1)}" y="${top.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0.5, h).toFixed(1)}" fill="${color}" opacity="0.55"/>`;
    });
  }

  const inner =
    `<title>${esc(title || "indicator chart")}</title>` +
    bandsSvg +
    barsSvg +
    overlayList
      .map((o) =>
        line(
          o.data,
          o.color || "#94a3b8",
          o.dash != null ? o.dash : "4,3"
        )
      )
      .join("") +
    line(indicator, "#6366f1");
  return `<svg viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(title || "indicator chart")}">${inner}</svg>`;
}

// 取末段连续非 null 值（图表只画预热期之后的部分，避免前导 null 拉高/拉低值域）
export function trimLeadingNulls(arr) {
  const out = Array.isArray(arr) ? arr.slice() : [];
  let i = 0;
  while (i < out.length && (typeof out[i] !== "number" || !Number.isFinite(out[i]))) i++;
  return out.slice(i);
}

// 多序列共同有效起点：返回「最后一个序列首个有效值」的索引，
// 使所有序列从同一 x 起始对齐（如 %K 与 %D 预热期不同，对齐到 %D 起点）
export function commonValidStart(arrays) {
  let start = 0;
  for (const arr of arrays) {
    if (!Array.isArray(arr)) continue;
    let i = 0;
    while (i < arr.length) {
      const v = arr[i];
      if (typeof v === "number" && Number.isFinite(v)) break;
      i++;
    }
    start = Math.max(start, i);
  }
  return start;
}

// 把 "high,low,close\n..." 序列「前置」nPre 根同向引导 K 线，使图表有足够数据点。
// 引导线沿原序列收盘斜率向后外推，首根振幅复用——**尾窗逐字不变**，故末值分类不变
// （分类守卫仍通过）；仅延长预热段。纯函数、确定性。
// nPre ≤ 0 或无有效行 → 原样返回。
export function extendPreset(series, nPre) {
  if (typeof series !== "string") return series || "";
  const lines = series.split("\n").map((l) => l.trim()).filter(Boolean);
  if (!lines.length || nPre <= 0) return series;
  const parsed = lines.map((l) => l.split(",").map((x) => parseFloat(x)));
  const first = parsed[0];
  if (!first || first.length < 3 || first.some((x) => !Number.isFinite(x))) return series;
  const amp = Math.max(first[0] - first[1], 1); // 首根振幅
  const last = parsed[parsed.length - 1];
  const slope =
    parsed.length > 1 ? (last[2] - first[2]) / (parsed.length - 1) : 1; // 趋势斜率
  const r2 = (v) => Math.round(v * 100) / 100;
  const pre = [];
  for (let k = nPre; k >= 1; k--) {
    const c = r2(first[2] - slope * k);
    pre.push([r2(c + amp), r2(c - amp), c].join(","));
  }
  return [...pre, ...lines].join("\n");
}

export { esc };
