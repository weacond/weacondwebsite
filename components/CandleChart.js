"use client";

// components/CandleChart.js — 交互式蜡烛图（纯 SVG，无图表库依赖）。
//
// 渲染几何全在 lib/candleChart.js（确定性、可单测）。本组件只负责：
//   1. 把鼠标像素映射到「同一套几何」（layoutCandles），算出悬停的下标与价位；
//   2. 调 renderCandleChart({..., crosshair}) 重绘，得到带十字光标的 SVG；
//   3. 渲染 OHLC 读数浮层；数据不足时渲染占位（不抛、不崩）。
//
// 用法：
//   <CandleChart candles={c} overlay={{ data: c.supertrend, color: "#e11d48", label: "Supertrend" }} volume labels={dates} />
// candle 形状：{ open?, high, low, close, volume? }（缺 open 时按「前一根收盘」补）。
import { useMemo, useRef, useState } from "react";
import { layoutCandles, renderCandleChart, withOpen } from "../lib/candleChart.js";

export default function CandleChart(props) {
  const {
    candles = [],
    overlay = null,
    overlays = [],
    volume = false,
    labels = [],
    height = 320,
    title = "蜡烛图",
    empty,
    width = 800,
  } = props;

  // 归一叠加线为数组：单条 overlay { data, color, label } → [overlay]
  const ov = useMemo(() => {
    if (Array.isArray(overlay) && overlay.length) return overlay;
    if (overlay && overlay.data) return [overlay];
    if (Array.isArray(overlays) && overlays.length) return overlays;
    return [];
  }, [overlay, overlays]);

  const clean = useMemo(() => withOpen(candles), [candles]);
  const hasData = clean.length >= 2;

  const G = useMemo(
    () => layoutCandles({ candles, overlay: ov, volume, width, height }),
    [candles, ov, volume, width, height]
  );

  const [hover, setHover] = useState(null); // { index, y }
  const ref = useRef(null);

  const svg = useMemo(
    () => renderCandleChart({ candles, overlays: ov, volume, crosshair: hover, labels, width, height, title }),
    [candles, ov, volume, hover, labels, width, height, title]
  );

  function onMove(e) {
    if (!hasData || !ref.current || G.count < 1) return;
    const rect = ref.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const rx = ((e.clientX - rect.left) / rect.width) * width;
    const ry = ((e.clientY - rect.top) / rect.height) * height;
    let idx = Math.round((rx - G.plotLeft) / G.step - 0.5);
    idx = Math.max(0, Math.min(G.count - 1, idx));
    setHover({ index: idx, y: ry });
  }

  if (!hasData) {
    return (
      <div
        className="flex items-center justify-center rounded-lg border border-dashed border-slate-300 text-xs text-slate-400"
        style={{ height }}
      >
        {empty || "数据不足，无法绘图"}
      </div>
    );
  }

  const c = hover ? G.candles[hover.index] : null;
  const cUp = c ? c.close >= c.open : false;

  return (
    <div className="w-full">
      {/* OHLC 读数浮层：悬停时显示当前 K 线数据，左上角不挡图 */}
      <div
        className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-mono text-slate-600 mb-2 px-1 min-h-[16px]"
        aria-live="polite"
      >
        {c ? (
          <>
            <span>{labels[hover.index] != null ? labels[hover.index] : `#${hover.index + 1}`}</span>
            <span>O {fmt(c.open)}</span>
            <span>H {fmt(c.high)}</span>
            <span>L {fmt(c.low)}</span>
            <span className={cUp ? "text-emerald-600" : "text-rose-600"}>C {fmt(c.close)}</span>
            {c.volume != null && <span>V {fmtVol(c.volume)}</span>}
          </>
        ) : (
          <span className="text-slate-400">悬停查看 K 线 OHLC</span>
        )}
        {ov.map((o, i) => (
          <span key={i} className="text-slate-500">
            <span
              className="inline-block w-2 h-2 rounded-sm align-middle mr-1"
              style={{ background: o.color || "#e11d48" }}
            />
            {o.label || "指标"}
          </span>
        ))}
      </div>
      <div
        ref={ref}
        className="relative rounded-lg border border-slate-200 bg-white cursor-crosshair select-none"
        onMouseMove={onMove}
        onMouseLeave={() => setHover(null)}
        role="img"
        aria-label={title}
      >
        <div dangerouslySetInnerHTML={{ __html: svg }} className="w-full" />
      </div>
    </div>
  );
}

function fmt(v) {
  if (v == null || !Number.isFinite(v)) return "—";
  const a = Math.abs(v);
  if (a >= 1000) return v.toLocaleString("en-US", { maximumFractionDigits: 0 });
  if (a >= 100) return v.toFixed(1);
  if (a >= 1) return v.toFixed(2);
  return v.toFixed(3);
}

function fmtVol(v) {
  if (v == null || !Number.isFinite(v)) return "—";
  if (v >= 1e8) return (v / 1e8).toFixed(2) + "亿";
  if (v >= 1e4) return (v / 1e4).toFixed(1) + "万";
  return String(Math.round(v));
}
