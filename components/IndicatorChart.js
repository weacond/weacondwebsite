"use client";

// components/IndicatorChart.js — 指标折线图（纯 SVG，无图表库依赖）。
// 渲染逻辑全在 lib/indicatorChart.js（可单测），本组件只注入 SVG 字符串。
// 数据太少 / 全 null → 渲染占位（不抛、不崩）。
import { useMemo } from "react";
import { renderIndicatorChart } from "../lib/indicatorChart.js";
import { useLanguage } from "../contexts/LanguageContext";

export default function IndicatorChart(props) {
  const {
    indicator = [],
    overlay = [],
    overlays = [],
    bars = [],
    bands = [],
    yMin,
    yMax,
    height = 240,
    title = "",
    empty,
  } = props;

  // 空态文案随 UI 语言（无 Provider 回退 zh）；调用方通常传 empty，此为防御性默认
  const { lang = "zh" } = useLanguage() || {};
  const emptyDefault = lang === "en" ? "Not enough data" : "数据不足，无法绘图";

  const hasData =
    (Array.isArray(indicator) && indicator.filter((v) => typeof v === "number").length >= 2) ||
    (Array.isArray(bars) && bars.filter((v) => typeof v === "number").length >= 1);
  const svg = useMemo(
    () => renderIndicatorChart({ indicator, overlay, overlays, bars, bands, yMin, yMax, height, title }),
    [indicator, overlay, overlays, bars, bands, yMin, yMax, height, title]
  );

  if (!hasData) {
    return (
      <div
        className="flex items-center justify-center rounded-lg border border-dashed border-stone-300 text-xs text-stone-400"
        style={{ height }}
      >
        {empty || emptyDefault}
      </div>
    );
  }

  return <div dangerouslySetInnerHTML={{ __html: svg }} className="w-full" />;
}
