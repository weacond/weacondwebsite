// lib/macroBriefingData.js — 宏观简报服务端数据采集：FRED + Alpha Vantage → indicators/trends/asOf
// （诚实 null，绝不臆造；与 lib/macroBriefing.js「内容层」分离——同 newsFeed/newsAlerts 分工）
//
// 数据契约（对齐 /macro 页卡片；唯 inflation 语义对齐 assessMacroState 引擎阈值）：
//   rates         = DFF 最新值 (%)
//   inflation     = CPIAUCSL 同比 %（需 ≥13 个点位。页面展示指数水平，但引擎阈值语义是
//                   YoY %（缺省 3.2、门槛 >4）——若把指数 ~315 直接喂引擎会恒判「高通胀」，
//                   采集层负责换算，杜绝该语义错位）
//   employment    = UNRATE 最新值 (%)
//   credit_spread = BAMLC0A0CM 最新值 (%)
//   vix           = Alpha Vantage VIX 日线最后一根收盘（fetchRealCandlesStrict 升序数组）
// trends = 最新 vs ~3 月前方向（镜像 /macro fredCard 的 3 月变化）；asOf = 各因子数据日期。
// 诚实契约（§0{gggg} 同口径）：无 key → 该源**完全不触网**（省配额 + 测试 hermetic）；
//   单系列/上游失败 → 该因子 null，绝不臆造；fredLive 按实际返回内容判定；本模块绝不抛。

import { fetchFredSeries, fetchRealCandlesStrict } from "./marketdata_real.js";

export const FRED_MACRO_IDS = ["DFF", "CPIAUCSL", "UNRATE", "BAMLC0A0CM"];

const FACTOR_KEYS = ["rates", "inflation", "vix", "credit_spread", "employment"];

function emptyFactors() {
  return { rates: null, inflation: null, vix: null, credit_spread: null, employment: null };
}

function lastValue(series) {
  if (!Array.isArray(series) || series.length === 0) return null;
  const v = Number(series[series.length - 1].value);
  return Number.isFinite(v) ? v : null;
}

function lastDate(series) {
  if (!Array.isArray(series) || series.length === 0) return null;
  const d = series[series.length - 1] ? series[series.length - 1].date : null;
  return typeof d === "string" && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10) : null;
}

// 近 3 月趋势（镜像 /macro fredCard：last vs s[len-4]，不足取首项）；无法判定 → null
function trend3m(series) {
  if (!Array.isArray(series) || series.length < 2) return null;
  const last = Number(series[series.length - 1].value);
  const prev = Number(series[Math.max(0, series.length - 4)].value);
  if (!Number.isFinite(last) || !Number.isFinite(prev) || prev === 0) return null;
  return ((last - prev) / Math.abs(prev)) * 100 >= 0 ? "up" : "down";
}

// CPIAUCSL 指数 → 同比 %（引擎阈值语义）；需 ≥13 个点位，否则 null（诚实：不拿 12 月内数据硬算）
function cpiYoY(series) {
  if (!Array.isArray(series) || series.length < 13) return null;
  const last = Number(series[series.length - 1].value);
  const yearAgo = Number(series[series.length - 13].value);
  if (!Number.isFinite(last) || !Number.isFinite(yearAgo) || yearAgo === 0) return null;
  return ((last - yearAgo) / yearAgo) * 100;
}

/**
 * 采集宏观指标（绝不抛；无 key 的源不触网）。
 * @param {object} opts
 * @param {string} [opts.fredKey]  FREDSERIESKEY（或回退 ALPHA_VANTAGE_API_KEY）；空 → 跳过 FRED
 * @param {string} [opts.alphaKey] ALPHA_VANTAGE_API_KEY；空 → 跳过 VIX
 * @returns {Promise<object>} { indicators, trends, asOf, liveCount, fredLive, vixLive }
 *   indicators/trends/asOf 均为五因子字典（值 null = 缺失）；liveCount = 有限数字因子数（0-5）
 */
export async function collectMacroIndicators(opts = {}) {
  const fredKey = typeof opts.fredKey === "string" ? opts.fredKey : "";
  const alphaKey = typeof opts.alphaKey === "string" ? opts.alphaKey : "";
  const indicators = emptyFactors();
  const trends = emptyFactors();
  const asOf = emptyFactors();
  let fredLive = false;
  let vixLive = false;

  if (fredKey) {
    // fetchFredSeries 逐项静默失败（防注入 + 单项失败不中断）；整体异常兜底为全 null
    try {
      const series = await fetchFredSeries(FRED_MACRO_IDS, fredKey);
      fredLive = Object.keys(series).length > 0; // 诚实 live：按实际返回内容判定（§0{gggg}）
      if (series.DFF) {
        indicators.rates = lastValue(series.DFF);
        asOf.rates = lastDate(series.DFF);
        trends.rates = trend3m(series.DFF);
      }
      const yoy = cpiYoY(series.CPIAUCSL);
      if (yoy != null) {
        indicators.inflation = Math.round(yoy * 100) / 100;
        asOf.inflation = lastDate(series.CPIAUCSL);
        trends.inflation = trend3m(series.CPIAUCSL);
      }
      if (series.UNRATE) {
        indicators.employment = lastValue(series.UNRATE);
        asOf.employment = lastDate(series.UNRATE);
        trends.employment = trend3m(series.UNRATE);
      }
      if (series.BAMLC0A0CM) {
        indicators.credit_spread = lastValue(series.BAMLC0A0CM);
        asOf.credit_spread = lastDate(series.BAMLC0A0CM);
        trends.credit_spread = trend3m(series.BAMLC0A0CM);
      }
    } catch (_e) {
      /* 整体失败 → 全 null（诚实），绝不抛 */
    }
  }

  if (alphaKey) {
    // fetchRealCandlesStrict：缺 key/限流信封/HTTP 错/无有效 K 线 → 抛 → catch 归 null（绝不臆造）
    try {
      const candles = await fetchRealCandlesStrict({ symbol: "VIX", apiKey: alphaKey, interval: "daily" });
      const arr = Array.isArray(candles) ? candles : [];
      const last = arr.length > 0 ? arr[arr.length - 1] : null;
      const close = last ? Number(last.close) : NaN;
      if (last && Number.isFinite(close)) {
        indicators.vix = Math.round(close * 100) / 100;
        vixLive = true;
        asOf.vix = typeof last.date === "string" ? last.date.slice(0, 10) : null;
      }
    } catch (_e) {
      /* 限流/上游错误 → vix null，绝不臆造 */
    }
  }

  const liveCount = FACTOR_KEYS.filter((k) => {
    const v = indicators[k];
    return typeof v === "number" && Number.isFinite(v);
  }).length;

  return { indicators, trends, asOf, liveCount, fredLive, vixLive };
}