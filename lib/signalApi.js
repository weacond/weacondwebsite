// lib/signalApi.js — 信号 API 数据层（纯函数，Edge 安全，可单元测试）
//
// 三引擎评分 → 可解释评分 + 胜率(盈利概率) + 置信区间 + 假设清单，按胜率排序。
// 供 /api/signals.js（对外 JSON，无密钥、always 200）与未来邮件简报/外部消费者复用。
// 手册：§1「卖确定性的概率」、§5 API 层、Phase 4「信号 API」。
//
// 注意：computeSignalScore 的 score 是 0-100；winProbability 的 edge 是 0-1，故 /100 归一。

import { computeSignalScore } from "./signals.js";
import { signalConsensus } from "./backtest.js";
import { fetchRealCandlesStrict } from "./marketdata_real.js";
import { winProbability } from "./winProbability.js";

// 默认标的池（镜像 /signals 演示；技术面在 API 侧用估算分，待接真实行情源）
export const DEFAULT_UNIVERSE = [
  { ticker: "NVDA", name: "NVIDIA", fairValueScore: 0.82, technicalScore: 0.85, ivRank: 78, thetaScore: 0.7 },
  { ticker: "MSFT", name: "Microsoft", fairValueScore: 0.78, technicalScore: 0.68, ivRank: 55, thetaScore: 0.65 },
  { ticker: "SPY", name: "S&P 500 ETF", fairValueScore: 0.72, technicalScore: 0.7, ivRank: 40, thetaScore: 0.6 },
  { ticker: "AAPL", name: "Apple", fairValueScore: 0.65, technicalScore: 0.6, ivRank: 45, thetaScore: 0.6 },
  { ticker: "AMD", name: "AMD", fairValueScore: 0.55, technicalScore: 0.5, ivRank: 70, thetaScore: 0.75 },
  { ticker: "TSLA", name: "Tesla", fairValueScore: 0.4, technicalScore: 0.35, ivRank: 82, thetaScore: 0.85 },
];

// 默认取数并发上限（§0{hhhh}）：AV 免费档 5 req/min，6 标的并发请求时按序排队；
// 失败标的立即落入演示分降级（诚实 dataMode），不阻塞其余标的。
export const TECH_FETCH_CONCURRENCY = 3;

// 技术面分 = signalConsensus 共识分线性映射到 0-1（/signals 页面与 /api/signals 共用，防漂移）。
// cs.score ∈ [-1,1] = (看多票−看空票)/指标数，即「共识方向符号 × 同意度」；
// neutral 或数据不足（<26 根）→ score 0 → 0.5。全多共识 → 1，全空共识 → 0。
// 历史 bug（§0{hhhh} 修复）：页面旧内联公式 `cs.direction / 4` 把 direction（字符串
// "bull"/"bear"/"neutral"）当数值除 → 恒 NaN，技术面重算结果一直是 NaN 分。
export function technicalScoreFromCandles(candles) {
  const cs = signalConsensus(candles);
  return Math.max(0, Math.min(1, 0.5 + cs.score * 0.5));
}

// 有界并发 map：limit 个 worker 共享队列，结果与输入同序；任务异常按 Promise.all 语义
// 向调用方传播（enrichWithLiveTechnicals 内部已逐标的 catch，不会走到这里）。
export async function mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  return results;
}

// 真实行情技术面重算（§0{hhhh}）：对 universe 逐标的严格取真实 K 线 → technicalScoreFromCandles。
// 契约（镜像 §0{gggg} 诚信原则）：
//   - 取数失败（无 key / 限流 / HTTP 错 / K 线不足）→ 该标的 live:false，technicalScore
//     【保留】universe 里的演示分（调用方无需降级——computeSignalScore 照常用演示分算）；
//   - 成功 → technicalScore 覆盖为真实重算分 + live:true；
//   - liveCount/total 供调用方判 dataMode（live / partial / estimated）。
// 注：绝不 import generateMockCandlesFallback——本函数只做真实取数，演示分来自 universe 本身。
export async function enrichWithLiveTechnicals(universe = DEFAULT_UNIVERSE, opts = {}) {
  const apiKey = opts.apiKey ?? process.env.ALPHA_VANTAGE_API_KEY;
  const source = opts.source || "alphaVantage";
  const limit = opts.concurrency ?? TECH_FETCH_CONCURRENCY;

  const raw = await mapWithConcurrency(universe, limit, async (u) => {
    try {
      const candles = await fetchRealCandlesStrict({ symbol: u.ticker, source, apiKey });
      if (!Array.isArray(candles) || candles.length < 30) {
        return { ticker: u.ticker, technicalScore: null, live: false };
      }
      return { ticker: u.ticker, technicalScore: technicalScoreFromCandles(candles), live: true };
    } catch {
      // 上游失败/无 key/限流信封 → 诚实 null（调用方用演示分）
      return { ticker: u.ticker, technicalScore: null, live: false };
    }
  });

  // 失败标的【保留】演示 technicalScore（computeSignalScore 解构默认值只挡 undefined，
  // null 会穿透成 NaN——绝不允许）；成功标的才覆盖为真实重算分。live 逐标的诚实标注。
  const enriched = universe.map((u, i) => {
    const r = raw[i] || {};
    return r.technicalScore != null
      ? { ...u, technicalScore: r.technicalScore, live: true }
      : { ...u, live: false };
  });
  const liveCount = enriched.filter((u) => u.live).length;
  return { universe: enriched, liveCount, total: enriched.length };
}

export const DEFAULT_WEIGHTS = { fundamental: 0.35, technical: 0.3, volatility: 0.35 };

// 组装信号 API 响应：每个标的含评分 + 胜率 + 95% 置信区间 + 假设 + 可解释 rationale。
// 同步纯函数（向后兼容）——10 个既有调用方不感知 async。真实行情 enrich 见下方
// buildSignalApiLive（async 包装，§0{hhhh}）。
export function buildSignalApi(universe = DEFAULT_UNIVERSE, weights = DEFAULT_WEIGHTS, opts = {}) {
  const highThreshold = opts.highThreshold ?? 0.6;
  const lang = opts.lang ?? "zh"; // rationale/disclaimer 语言（默认 zh=向后兼容；页面侧显式传 lang）
  const horizon = opts.horizon ?? 21;
  const round2 = (n) => Math.round(n * 100) / 100;

  const signals = universe.map((u) => {
    const s = computeSignalScore(weights, u, lang);
    const sigmaPer = 0.01 + (Number(u.ivRank) / 100) * 0.03;
    const wp = winProbability({
      score: s.score / 100, // 0-100 综合分 → winProbability 的 0-1 edge 代理
      sigmaPer,
      horizon,
      gain: 1.5,
      highThreshold,
    });
    return {
      ticker: u.ticker,
      name: u.name,
      ivRank: u.ivRank,
      score: s.score, // 0-100
      direction: s.direction,
      riskLevel: s.riskLevel,
      rationale: s.rationale, // 可解释性
      probOfProfit: round2(wp.probOfProfit), // 0-1
      confidenceBand: [round2(wp.confidenceBand[0]), round2(wp.confidenceBand[1])], // 95% 区间
      highWin: wp.highWin,
      assumptions: wp.assumptions,
      // 诚实到字段级（§0{hhhh}）：该标的是否用真实行情重算了技术面。
      // 基本面/期权仍为估算——「live」仅指技术面，页面/消费者据此如实标注。
      live: u.live === true,
      dataMode: u.live === true ? "live" : "estimated",
    };
  });

  // 按胜率降序
  signals.sort((a, b) => b.probOfProfit - a.probOfProfit);

  const avg = signals.length
    ? signals.reduce((x, y) => x + y.probOfProfit, 0) / signals.length
    : 0;

  return {
    engine: "Weacond Engine v0.1",
    generatedAt: opts.generatedAt || new Date().toISOString(),
    dataMode: opts.dataMode || "estimated", // estimated | live | partial
    // 诚实汇总（§0{hhhh}）：技术面用真实行情重算的标的数。0=全估算；count=全实时；
    // 介于其间=partial（部分标的取数失败降级演示分）。基本面/期权恒为估算，不在此计数。
    liveCount: signals.filter((s) => s.live).length,
    highThreshold,
    count: signals.length,
    topWin: signals[0]
      ? { ticker: signals[0].ticker, probOfProfit: signals[0].probOfProfit }
      : null,
    avgProbOfProfit: round2(avg),
    signals,
    disclaimer:
      lang === "en"
        ? "Educational only, not investment advice. Probabilities are normal approximations; real fat tails are worse. Pair with stop-loss/hedging."
        : "教育性参考，非投资建议。盈利概率为正态近似，真实肥尾下实际更低；请配合止损/对冲。",
    disclaimerEn:
      "Educational only, not investment advice. Probabilities are normal approximations; real fat tails are worse. Pair with stop-loss/hedging.",
  };
}

// async 包装（§0{hhhh}）：先对 universe 做真实行情技术面重算（opts.enrich 注入，
// 如 enrichWithLiveTechnicals），再走同步 buildSignalApi。逐标的 live 字段透传到
// signals[].live/dataMode；顶层 dataMode 按 liveCount/total 三态判定（partial 诚实）。
// 未注入 enrich 时等价于 buildSignalApi（dataMode 用 opts.dataMode 或 estimated）。
export async function buildSignalApiLive(universe = DEFAULT_UNIVERSE, weights = DEFAULT_WEIGHTS, opts = {}) {
  let liveUniverse = universe;
  let total = universe.length;
  if (typeof opts.enrich === "function") {
    const enriched = await opts.enrich(universe);
    liveUniverse = enriched.universe;
    total = enriched.total ?? universe.length;
  }
  const liveCount = liveUniverse.filter((u) => u.live).length;
  // 三态：全量 live / 部分 live / 全估算。opts.dataMode 显式覆盖（向后兼容）。
  const dataMode = opts.dataMode || (liveCount === total && total > 0 ? "live" : liveCount > 0 ? "partial" : "estimated");
  return buildSignalApi(liveUniverse, weights, { ...opts, dataMode });
}

// 单标的落地页数据（SEO 落地页 /signals/[ticker]）：给定 ticker 返回其完整信号 + 排名。
// 纯函数，getStaticProps 复用；找不到返回 null（页面据此 notFound）。
// 注意（§0{hhhh}）：落地页是 SSG（构建期），**不**做真实行情重算——dataMode 恒为
// estimated，这是诚实标注而非遗漏：页面展示的「数据 estimated」即构建时事实。
// 实时技术面在 /signals 客户端重算（enrichWithLiveTechnicals）与 /api/signals（Edge）。
export function buildTickerLanding(ticker, universe = DEFAULT_UNIVERSE) {
  const t = String(ticker || "").toUpperCase();
  if (!t) return null;
  const api = buildSignalApi(universe, DEFAULT_WEIGHTS, {
    generatedAt: "static",
    dataMode: "estimated",
  });
  const signal = api.signals.find((s) => s.ticker === t);
  if (!signal) return null;
  // EN 文案（SSG 构建期烘焙）：rationaleEn 供落地页 EN 模式渲染；disclaimerEn 取自 API 顶层。
  const apiEn = buildSignalApi(universe, DEFAULT_WEIGHTS, {
    generatedAt: "static",
    dataMode: "estimated",
    lang: "en",
  });
  const signalEn = apiEn.signals.find((s) => s.ticker === t);
  const rank = api.signals.findIndex((s) => s.ticker === t) + 1;
  return {
    ...signal,
    rationaleEn: signalEn ? signalEn.rationale : signal.rationale,
    rank,
    total: api.signals.length,
    engine: api.engine,
    dataMode: api.dataMode,
    disclaimer: api.disclaimer,
    disclaimerEn: api.disclaimerEn || api.disclaimer,
  };
}

export default buildSignalApi;
