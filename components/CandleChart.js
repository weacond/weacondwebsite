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
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  layoutCandles,
  renderCandleChart,
  withOpen,
  clampViewport,
  zoomViewport,
  panViewport,
} from "../lib/candleChart.js";
import { useLanguage } from "../contexts/LanguageContext";

const MIN_SPAN = 5; // 视口最少蜡烛数（再小就没意义）

// 控件/提示文案 i18n（zh 默认）；箭头 ←/→ 为通用符号，仅 aria-label 译
const CTRL_ZH = {
  empty: "悬停查看 K 线 OHLC",
  emptyInteractive: "，滚轮缩放、拖动平移",
  overlayFallback: "指标",
  zoomIn: "放大",
  zoomOut: "缩小",
  panLeft: "向左平移",
  panRight: "向右平移",
  reset: "复位",
  showVolume: "显示成交量",
};
const CTRL_EN = {
  empty: "Hover for candle OHLC",
  emptyInteractive: ", scroll to zoom, drag to pan",
  overlayFallback: "Indicator",
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
  panLeft: "Pan left",
  panRight: "Pan right",
  reset: "Reset",
  showVolume: "Show volume",
};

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
    interactive = true,
  } = props;

  // 控件/提示文案随 UI 语言切换（无 Provider 时回退 zh）
  const { lang = "zh" } = useLanguage() || {};
  const C = lang === "en" ? CTRL_EN : CTRL_ZH;

  // 归一叠加线为数组：单条 overlay { data, color, label } → [overlay]
  const ov = useMemo(() => {
    if (Array.isArray(overlay) && overlay.length) return overlay;
    if (overlay && overlay.data) return [overlay];
    if (Array.isArray(overlays) && overlays.length) return overlays;
    return [];
  }, [overlay, overlays]);

  const clean = useMemo(() => withOpen(candles), [candles]);
  const n = clean.length;
  const hasData = n >= 2;

  // 视口 [start, end]：默认全量；数据量变化时复位
  const [viewport, setViewport] = useState(() => [0, Math.max(0, n - 1)]);
  useEffect(() => {
    setViewport([0, Math.max(0, n - 1)]);
  }, [n]);
  const [vpStart, vpEnd] = viewport;
  const [start, end] = useMemo(() => clampViewport(vpStart, vpEnd, n, MIN_SPAN), [vpStart, vpEnd, n]);
  const isZoomed = start > 0 || end < n - 1;

  // 成交量直方图开关：数据含 volume 时出现「显示成交量」勾选；初始取 volume prop（缺省关，零回归）
  const hasVol = clean.some((c) => c && c.volume != null);
  const [showVol, setShowVol] = useState(!!volume);

  // 仅对窗口做布局/渲染；全量窗口时 winCandles === clean，默认渲染与旧版一致
  const winCandles = useMemo(() => clean.slice(start, end + 1), [clean, start, end]);
  const winLabels = useMemo(() => (labels && labels.length ? labels.slice(start, end + 1) : []), [labels, start, end]);

  const G = useMemo(
    () => layoutCandles({ candles: winCandles, overlay: ov, volume: showVol, width, height }),
    [winCandles, ov, showVol, width, height]
  );

  const [hover, setHover] = useState(null); // { index, y } —— index 指向窗口内下标
  const ref = useRef(null);
  const drag = useRef(null); // 平移中：{ startX, startStart, startEnd }

  const svg = useMemo(
    () =>
      renderCandleChart({
        candles: winCandles,
        overlays: ov,
        volume: showVol,
        crosshair: hover,
        labels: winLabels,
        width,
        height,
        title,
      }),
    [winCandles, ov, showVol, hover, winLabels, width, height, title]
  );

  // 把图区水平像素映射到窗口内下标
  const indexAtX = useCallback(
    (rx) => {
      if (G.count < 1) return 0;
      const idx = Math.round((rx - G.plotLeft) / G.step - 0.5);
      return Math.max(0, Math.min(G.count - 1, idx));
    },
    [G]
  );

  // 滚轮缩放：用原生非 passive 监听以允许 preventDefault（避免整页滚动）
  useEffect(() => {
    if (!interactive || !hasData) return;
    const el = ref.current;
    if (!el) return;
    function onWheel(e) {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      if (!rect.width) return;
      const rx = ((e.clientX - rect.left) / rect.width) * width;
      const anchor = (rx - G.plotLeft) / Math.max(1, G.plotW);
      const factor = e.deltaY > 0 ? 1.25 : 1 / 1.25;
      setViewport((vp) => zoomViewport(vp[0], vp[1], n, factor, anchor, MIN_SPAN));
    }
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [interactive, hasData, n, width, G.plotLeft, G.plotW]);

  function onMove(e) {
    if (!ref.current || G.count < 1 || !hasData) return;
    const rect = ref.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    // 平移中：按总位移从按下起点重算窗口（避免漂移）
    if (interactive && drag.current) {
      const d = drag.current;
      const dpx = e.clientX - d.startX;
      const stepPx = (G.plotW / Math.max(1, G.count)) * (rect.width / width);
      if (stepPx > 0) setViewport(panViewport(d.startStart, d.startEnd, n, Math.round(-dpx / stepPx), MIN_SPAN));
      return;
    }
    const rx = ((e.clientX - rect.left) / rect.width) * width;
    const ry = ((e.clientY - rect.top) / rect.height) * height;
    setHover({ index: indexAtX(rx), y: ry });
  }

  function onDown(e) {
    if (!interactive || !hasData) return;
    drag.current = { startX: e.clientX, startStart: start, startEnd: end };
    setHover(null);
  }
  function onUp() {
    drag.current = null;
  }

  if (!hasData) {
    return (
      <div
        className="flex items-center justify-center rounded-lg border border-dashed border-slate-300 text-xs text-slate-400"
        style={{ height }}
      >
        {empty || (lang === "en" ? "Not enough data to plot" : "数据不足，无法绘图")}
      </div>
    );
  }

  const c = hover ? G.candles[hover.index] : null;
  const cUp = c ? c.close >= c.open : false;
  const showControls = interactive && (isZoomed || n > MIN_SPAN);
  const panStep = Math.max(1, Math.round((end - start + 1) * 0.3));
  const btnCls = "px-2 py-0.5 rounded border border-slate-200 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed";

  return (
    <div className="w-full">
      {/* OHLC 读数浮层：悬停时显示当前 K 线数据，左上角不挡图 */}
      <div
        className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-mono text-slate-600 mb-2 px-1 min-h-[16px]"
        aria-live="polite"
      >
        {c ? (
          <>
            <span>{winLabels[hover.index] != null ? winLabels[hover.index] : `#${start + hover.index + 1}`}</span>
            <span>O {fmt(c.open)}</span>
            <span>H {fmt(c.high)}</span>
            <span>L {fmt(c.low)}</span>
            <span className={cUp ? "text-emerald-600" : "text-rose-600"}>C {fmt(c.close)}</span>
            {c.volume != null && <span>V {fmtVol(c.volume, lang)}</span>}
          </>
        ) : (
          <span className="text-slate-400">{C.empty}{interactive ? C.emptyInteractive : ""}</span>
        )}
        {ov.map((o, i) => (
          <span key={i} className="text-slate-500">
            <span
              className="inline-block w-2 h-2 rounded-sm align-middle mr-1"
              style={{ background: o.color || "#e11d48" }}
            />
            {o.label || C.overlayFallback}
          </span>
        ))}
      </div>

      {/* 缩放/平移控件 */}
      {showControls && (
        <div className="flex items-center gap-1 text-xs text-slate-500 mb-2 px-1">
          <button type="button" className={btnCls} onClick={() => setViewport((vp) => zoomViewport(vp[0], vp[1], n, 1 / 1.5, 0.5, MIN_SPAN))}>
            {C.zoomIn}
          </button>
          <button type="button" className={btnCls} onClick={() => setViewport((vp) => zoomViewport(vp[0], vp[1], n, 1.5, 0.5, MIN_SPAN))}>
            {C.zoomOut}
          </button>
          <button type="button" className={btnCls} onClick={() => setViewport((vp) => panViewport(vp[0], vp[1], n, -panStep, MIN_SPAN))} disabled={start === 0} aria-label={C.panLeft}>
            ←
          </button>
          <button type="button" className={btnCls} onClick={() => setViewport((vp) => panViewport(vp[0], vp[1], n, panStep, MIN_SPAN))} disabled={end === n - 1} aria-label={C.panRight}>
            →
          </button>
          {isZoomed && (
            <button type="button" className={btnCls} onClick={() => setViewport([0, n - 1])}>
              {C.reset}
            </button>
          )}
          <span className="ml-auto font-mono">
            {start + 1}–{end + 1} / {n}
          </span>
        </div>
      )}

      {/* 成交量直方图开关：数据含成交量时出现，默认关（不影响旧行为） */}
      {hasVol && (
        <label
          className="flex items-center gap-1.5 text-xs text-slate-500 mb-2 px-1 cursor-pointer select-none"
        >
          <input
            type="checkbox"
            checked={showVol}
            onChange={(e) => setShowVol(e.target.checked)}
            aria-label={C.showVolume}
          />
          {C.showVolume}
        </label>
      )}

      <div
        ref={ref}
        className="relative rounded-lg border border-slate-200 bg-white cursor-crosshair select-none"
        onMouseMove={onMove}
        onMouseDown={onDown}
        onMouseUp={onUp}
        onMouseLeave={() => {
          onUp();
          setHover(null);
        }}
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

function fmtVol(v, lang) {
  if (v == null || !Number.isFinite(v)) return "—";
  if (lang === "en") {
    if (v >= 1e9) return (v / 1e9).toFixed(2) + "B";
    if (v >= 1e6) return (v / 1e6).toFixed(2) + "M";
    if (v >= 1e3) return (v / 1e3).toFixed(1) + "K";
    return String(Math.round(v));
  }
  if (v >= 1e8) return (v / 1e8).toFixed(2) + "亿";
  if (v >= 1e4) return (v / 1e4).toFixed(1) + "万";
  return String(Math.round(v));
}
