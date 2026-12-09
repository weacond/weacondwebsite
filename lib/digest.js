// lib/digest.js — 每日信号简报生成器（纯函数，SSR/Edge 安全，可单元测试）
//
// 把「今天的信号 + 市场状态」浓缩成一份结构化、诚实的简报，同一份内容供
// 页面渲染与未来邮件复用（单一事实源）。手册 §4「邮件自动化」/ 留存漏斗。
// 复用 lib/signalApi.js（按胜率排序的三引擎信号）。

import {
  buildSignalApi,
  buildSignalApiLive,
  enrichWithLiveTechnicals,
  DEFAULT_UNIVERSE,
} from "./signalApi.js";

// 生成每日简报对象（同步版，演示分，dataMode 默认 estimated）。opts 可注入
// date/universe/weights/dataMode/headline/cta。真实行情重算见 buildDailyDigestLive。
export function buildDailyDigest(opts = {}) {
  const generatedAt = opts.generatedAt || new Date().toISOString();
  const signals = buildSignalApi(opts.universe, opts.weights, {
    generatedAt,
    dataMode: opts.dataMode || "estimated",
  });
  return buildDigestFromSignals(signals, { ...opts, generatedAt });
}

// async live 版（§0{hhhh} 延伸到简报）：技术面用真实 K 线重算（三态 dataMode）。
// 契约与 enrichWithLiveTechnicals 相同：
//   - 注入 opts.enrich 可完全隔离网络（测试用）；
//   - enrich 失败 → 优雅回退到同步演示版（dataMode:estimated），简报端点绝不因行情失败而挂；
//   - 无 ALPHA_VANTAGE_API_KEY → 零触网，直接 estimated。
export async function buildDailyDigestLive(opts = {}) {
  const generatedAt = opts.generatedAt || new Date().toISOString();
  const universe = opts.universe ?? DEFAULT_UNIVERSE; // ?? 而非 ||：显式空池 [] 保持空池语义
  try {
    // enrich 契约：返回 { universe, total }（镜像 enrichWithLiveTechnicals）。
    // 注入 opts.enrich 可完全隔离网络（测试用）；默认走严格取数器（无 key → 全 live:false）。
    const result = opts.enrich
      ? await opts.enrich(universe)
      : await enrichWithLiveTechnicals(universe, {
          apiKey: process.env.ALPHA_VANTAGE_API_KEY,
        });
    const _date = opts.date || new Date().toISOString().slice(0, 10);
    const signals = await buildSignalApiLive(universe, opts.weights, {
      generatedAt,
      enrich: () => result,
      dataMode: opts.dataMode, // 未注入时由 buildSignalApiLive 按 liveCount/total 三态判定
    });
    return buildDigestFromSignals(signals, { ...opts, generatedAt });
  } catch {
    return buildDailyDigest({ ...opts, generatedAt, dataMode: "estimated" });
  }
}

// 从 signals 对象组装简报（buildDailyDigest / buildDailyDigestLive / 客户端 enrich 共用，
// 避免漂移）。入参为 buildSignalApi（或 Live 版）的完整响应——含 signals/dataMode/disclaimer。
export function buildDigestFromSignals(signals, opts = {}) {
  const date = opts.date || new Date().toISOString().slice(0, 10);
  const top = signals.signals.slice(0, opts.topN ?? 3);
  const risk = signals.signals
    .slice()
    .sort((a, b) => b.ivRank - a.ivRank)[0] || null;
  return {
    date,
    engine: signals.engine,
    dataMode: signals.dataMode,
    headline: opts.headline || (opts.lang === "en" ? "Today's Signal Brief" : "今日信号简报"),
    top,
    topSignal: top[0] || null,
    riskOfTheDay: risk
      ? { ticker: risk.ticker, ivRank: risk.ivRank, riskLevel: risk.riskLevel }
      : null,
    disclaimer: signals.disclaimer,
    disclaimerEn: signals.disclaimerEn, // EN 渲染用（wave7：页面按 lang 选择，测试断言 disclaimer 中文不破坏）
    cta: opts.cta || (opts.lang === "en" ? "View full signals → /signals" : "查看完整信号 → /signals"),
  };
}

// 纯文本版（供邮件/通知；不含 HTML）。
export function formatDigestText(d = {}, lang = "zh") {
  if (!d || !d.date) return "";
  const L = lang === "en" ? enText : zhText;
  const lines = [d.headline || L.headline, L.date.replace("{d}", d.date), ""];
  // 诚实标注（§0{hhhh}）：简报技术面是真实重算还是估算——邮件读者与页面读者同一契约。
  if (d.dataMode) {
    const dm = L.dataModes[d.dataMode] || d.dataMode;
    lines.push(L.dataMode.replace("{m}", dm));
  }
  if (d.topSignal) {
    lines.push(L.top.replace("{t}", d.topSignal.ticker).replace("{p}", Math.round(d.topSignal.probOfProfit * 100) + "%"));
  }
  (d.top || []).forEach((s, i) => {
    lines.push(`${i + 1}. ${s.ticker} — P(+)≈${Math.round(s.probOfProfit * 100)}% [95% ${Math.round(s.confidenceBand[0] * 100)}–${Math.round(s.confidenceBand[1] * 100)}%]`);
  });
  if (d.riskOfTheDay) {
    lines.push("", L.risk.replace("{t}", d.riskOfTheDay.ticker).replace("{iv}", d.riskOfTheDay.ivRank));
  }
  lines.push("", d.disclaimer || L.disclaimer);
  return lines.join("\n");
}

const zhText = {
  headline: "今日信号简报",
  date: "日期：{d}",
  top: "今日最高盈利概率：{t}（≈ 需看区间）",
  risk: "今日波动焦点：{t}（IV Rank {iv}）",
  disclaimer: "教育性参考，非投资建议。盈利概率为正态近似，真实肥尾下实际更低。",
  dataMode: "数据模式：{m}（仅技术面；基本面/期权恒为估算）",
  dataModes: { live: "实时行情", partial: "部分实时行情", estimated: "估算（演示数据）" },
};
const enText = {
  headline: "Today's Signal Brief",
  date: "Date: {d}",
  top: "Top win probability: {t}",
  risk: "Volatility focus: {t} (IV Rank {iv})",
  disclaimer: "Educational only, not investment advice. Probabilities are normal approximations; fat tails are worse.",
  dataMode: "Data mode: {m} (technical side only; fundamentals/options are always estimated)",
  dataModes: { live: "live quotes", partial: "partially live quotes", estimated: "estimated (demo data)" },
};

export default buildDailyDigest;
