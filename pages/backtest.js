"use client";

import { useState, useMemo, useRef, useEffect } from "react";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import FundamentalsTag from "../components/FundamentalsTag";
import { useLanguage } from "../contexts/LanguageContext";
import Head from "next/head";
import SeoHead from "../components/SeoHead.js";
import Link from "next/link";
import { useRouter } from "next/router";
import { STRATEGY_REGISTRY, histogram, rsi, macd, stochastic, supertrend, cci, roc, adx, mfi, cmf, signalConsensus, optimizeStrategy } from "../lib/backtest";
import { PRESET_MARKETS, generateMockCandles, runFullBacktest } from "../lib/marketdata";
import { riskProfileFromEquity, kellyFraction, fractionalKelly, riskBudget, probabilityOfRuin, maxDrawdownStats } from "../lib/risk.js";
import { assessWinRate } from "../lib/winRateStats.js";
import { deflatedSharpeSummary } from "../lib/deflatedSharpe.js";
import { purgedWalkForward } from "../lib/purgedWalkForward.js";
import { buildExecutableRun } from "../lib/strategyExecution.js";
import { strategyMetrics } from "../lib/marketplace.js";


// core: true 的 8 项常显（新手第一眼要看的），其余折叠进「展开全部」——
// 33 个术语一屏轰出来是 /backtest「难用」的主因之一。
const METRIC_KEYS = [
  { key: "totalReturn", label: "总收益", labelEn: "Total Return", fmt: (v) => `${v > 0 ? "+" : ""}${v.toFixed(2)}%`, good: (v) => v > 0, core: true },
  { key: "cagr", label: "年化收益", labelEn: "CAGR", fmt: (v) => `${v > 0 ? "+" : ""}${v.toFixed(1)}%`, good: (v) => v > 0, core: true },
  { key: "sharpe", label: "夏普比率", labelEn: "Sharpe", fmt: (v) => v.toFixed(2), good: (v) => v > 1, core: true },
  { key: "sortino", label: "索提诺", labelEn: "Sortino", fmt: (v) => v.toFixed(2), good: (v) => v > 1 },
  { key: "maxDrawdown", label: "最大回撤", labelEn: "Max DD", fmt: (v) => `-${v.toFixed(1)}%`, good: (v) => v < 20, core: true },
  { key: "winRate", label: "胜率", labelEn: "Win Rate", fmt: (v) => `${v.toFixed(1)}%`, good: (v) => v > 50, core: true },
  { key: "profitFactor", label: "盈亏比", labelEn: "Profit Factor", fmt: (v) => v.toFixed(2), good: (v) => v > 1, core: true },
  { key: "payoffRatio", label: "盈亏Payoff", labelEn: "Payoff", fmt: (v) => v.toFixed(2), good: (v) => v > 1 },
  { key: "numTrades", label: "交易次数", labelEn: "Trades", fmt: (v) => v.toString(), good: () => true, core: true },
  { key: "exposure", label: "持仓暴露", labelEn: "Exposure", fmt: (v) => `${v.toFixed(0)}%`, good: () => true },
  { key: "calmar", label: "卡玛比率", labelEn: "Calmar", fmt: (v) => v.toFixed(2), good: (v) => v > 1 },
  { key: "martin", label: "马丁比率", labelEn: "Martin", fmt: (v) => v.toFixed(2), good: (v) => v > 1 },
  { key: "volatility", label: "年化波动", labelEn: "Volatility", fmt: (v) => `${v.toFixed(1)}%`, good: () => true },
  { key: "ulcerIndex", label: "溃疡指数", labelEn: "Ulcer", fmt: (v) => `${(v * 100).toFixed(1)}%`, good: () => true },
  { key: "omegaRatio", label: "欧米伽", labelEn: "Omega", fmt: (v) => v.toFixed(2), good: (v) => v > 1 },
  { key: "tailRatio", label: "尾部比率", labelEn: "Tail Ratio", fmt: (v) => v.toFixed(2), good: (v) => v > 1 },
  { key: "sterlingRatio", label: "斯特林", labelEn: "Sterling", fmt: (v) => v.toFixed(2), good: (v) => v > 1 },
  { key: "maxDrawdownDuration", label: "回撤周期", labelEn: "DD Duration", fmt: (v) => `${v} 根`, fmtEn: (v) => `${v} bars`, good: () => true },
  { key: "longestUnderwater", label: "最长水下期", labelEn: "Longest UW", fmt: (v) => `${Number(v) || 0} 根`, fmtEn: (v) => `${Number(v) || 0} bars`, good: () => true },
  { key: "recoveryPeriods", label: "恢复周期", labelEn: "Recovery", fmt: (v) => (v == null ? "—" : `${v} 根`), fmtEn: (v) => (v == null ? "—" : `${v} bars`), good: () => true },
  { key: "maxLosingStreak", label: "最长连亏", labelEn: "Max Loss Streak", fmt: (v) => `${v} 笔`, fmtEn: (v) => `${v} trades`, good: (v) => v <= 3 },
  { key: "maxWinStreak", label: "最长连盈", labelEn: "Max Win Streak", fmt: (v) => `${v} 笔`, fmtEn: (v) => `${v} trades`, good: () => true },
  { key: "var95", label: "VaR(95%)", labelEn: "VaR 95%", fmt: (v) => `${(Math.abs(v) * 100).toFixed(2)}%`, good: (v) => Math.abs(v) < 0.03 },
  { key: "cvar95", label: "条件VaR(ES)", labelEn: "Expected Shortfall", fmt: (v) => `${(Math.abs(v) * 100).toFixed(2)}%`, good: (v) => Math.abs(v) < 0.03 },
  { key: "avgDrawdown", label: "平均回撤", labelEn: "Avg DD", fmt: (v) => `-${v.toFixed(1)}%`, good: () => true },
  { key: "underwaterPct", label: "水下时间", labelEn: "Underwater %", fmt: (v) => `${v.toFixed(0)}%`, good: (v) => v < 50 },
  { key: "downsideDeviation", label: "下行波动", labelEn: "Downside σ", fmt: (v) => `${(v * 100).toFixed(2)}%`, good: () => true },
  { key: "probRuin", label: "破产概率", labelEn: "Prob. Ruin", fmt: (v) => `${(v * 100).toFixed(1)}%`, good: (v) => v < 0.5 },
  { key: "informationRatio", label: "信息比率", labelEn: "Info Ratio", fmt: (v) => v.toFixed(2), good: (v) => v > 0 },
  { key: "upCapture", label: "上行捕获", labelEn: "Up Capture", fmt: (v) => `${(v * 100).toFixed(0)}%`, good: (v) => v >= 1 },
  { key: "downCapture", label: "下行捕获", labelEn: "Down Capture", fmt: (v) => `${(v * 100).toFixed(0)}%`, good: (v) => v <= 1 },
  { key: "trackingError", label: "跟踪误差", labelEn: "Tracking Err.", fmt: (v) => `${(v * 100).toFixed(2)}%`, good: () => true },
  { key: "expectancy", label: "每笔期望", labelEn: "Expectancy", fmt: (v) => `${v > 0 ? "+" : ""}${v.toFixed(0)}`, good: (v) => v > 0, core: true },
];

/** 移动端（Tailwind md 断点以下，三列堆叠）判断：运行/对比/优化后把用户滚到结果处；桌面端结果本就在视野内，不干预 */
const isNarrow = () => typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches;

// 全策略对比的排序选项标签
const SORT_LABELS = {
  zh: { sharpe: "夏普比率", cagr: "年化收益", sortino: "索提诺", martin: "马丁", maxDrawdown: "最大回撤", winRate: "胜率", profitFactor: "盈亏比", calmar: "卡玛比率", expectancy: "每笔期望" },
  en: { sharpe: "Sharpe", cagr: "CAGR", sortino: "Sortino", martin: "Martin", maxDrawdown: "Max DD", winRate: "Win Rate", profitFactor: "Profit Factor", calmar: "Calmar", expectancy: "Expectancy" },
};

export default function BacktestPage() {
  const { lang } = useLanguage();
  const L = lang === "en" ? en : zh;
  const router = useRouter();
  const symbolFromQuery = router?.query?.symbol ? String(router.query.symbol).toUpperCase() : "";
  // §8 闭环：从「我的策略/详情」跳转 ?strategy=<uuid> → 拉该投稿策略的【公开绩效】展示（非本引擎重跑）。
  // 纯加法、强守卫：不碰内置 runner；拉取失败/不存在/未登录均静默降级，绝不阻塞回测页。
  const strategyIdFromQuery = router?.query?.strategy ? String(router.query.strategy) : "";
  const [submittedStrategy, setSubmittedStrategy] = useState(null);
  useEffect(() => {
    if (!strategyIdFromQuery) return;
    let alive = true;
    fetch(`/api/strategies/${encodeURIComponent(strategyIdFromQuery)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!alive) return;
        const s = j && j.strategy;
        if (s && s.id != null) setSubmittedStrategy(s);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [strategyIdFromQuery]);
  const [strategyKey, setStrategyKey] = useState("ma_cross");
  const [preset, setPreset] = useState("SPY_2023");
  const [realSymbol, setRealSymbol] = useState(symbolFromQuery || "SPY");
  const [params, setParams] = useState({});
  const [config, setConfig] = useState({ initialCapital: 100000, commission: 0.001, slippage: 0.0005, maxPositionPct: 0.25 });
  // §8 执行模型「重跑」入口：免费策略的 backtest.executable（经 entitlement gate 暴露 + 注册表校验）
  // → 预填策略实验室，让用户在自选行情/周期上复现。付费策略无此字段（配方保密，须先购买）。
  const [reproducedMsg, setReproducedMsg] = useState("");
  // 完整性指纹的复制反馈（短暂显示"已复制"）
  const [fpCopied, setFpCopied] = useState(false);
  const [dsrCopied, setDsrCopied] = useState(false);
  const reproducibleSpec =
    submittedStrategy?.backtest?.executable ?? submittedStrategy?.executable ?? null;
  // 指标经 strategyMetrics 从嵌套投影抽取（单一事实源）——避免误读扁平路径致 banner 恒显 "—"。
  const submittedMetrics = strategyMetrics(submittedStrategy);
  function handleReproduce() {
    if (!reproducibleSpec) return;
    const r = buildExecutableRun(reproducibleSpec); // 二次校验兜底：非法规范绝不预填
    if (!r.ok) {
      setReproducedMsg("");
      return;
    }
    setStrategyKey(r.strategyKey);
    setParams(r.params);
    setPreset("SPY_2023");
    setReproducedMsg(r.strategyKey);
  }
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [showTrades, setShowTrades] = useState(false);
  const [comparison, setComparison] = useState(null);
  const [compareSort, setCompareSort] = useState("sharpe");
  const [loadingCompare, setLoadingCompare] = useState(false);
  const [compareInfo, setCompareInfo] = useState(null);
  const [optResult, setOptResult] = useState(null);
  const [optTarget, setOptTarget] = useState("sharpe");
  const [dsrTrials, setDsrTrials] = useState(1); // 多重检验校正：试过的参数/策略组合数 N（优化器跑过自动带入）
  const [pwfFolds, setPwfFolds] = useState(5);   // Purged Walk-Forward：折数（防护带固定 purge=1/embargo=1，假设中披露）
  const [runningOpt, setRunningOpt] = useState(false);
  const [includeCmf, setIncludeCmf] = useState(false);
  const [includeKeltner, setIncludeKeltner] = useState(false);
  const chartRef = useRef(null);
  const strategies = useMemo(() => Object.entries(STRATEGY_REGISTRY), []);

  // 技术指标信号（基于回测 K 线取最新值；K 线不足 26 根时返回 null）
  const techSignals = useMemo(() => {
    const c = result?.rawCandles;
    if (!c || c.length < 26) return null;
    const closes = c.map((x) => x.close);
    const r = rsi(closes, 14).pop();
    const m = macd(closes, 12, 26, 9);
    const s = stochastic(c, 14, 3);
    const st = supertrend(c, 10, 3);
    const hist = m.histogram;
    const last = c.length - 1;
    const mfiVal = mfi(c, 14)[last];
    const cmfVal = cmf(c, 20)[last];
    return {
      rsi: r,
      macdHist: hist[hist.length - 1],
      macdCrossUp: hist[hist.length - 2] <= 0 && hist[hist.length - 1] > 0,
      stochK: s.k[s.k.length - 1],
      supertrendDir: st.direction[st.direction.length - 1],
      cci: cci(c, 14)[last],
      roc: roc(closes, 10)[last],
      adx: adx(c, 14).adx[last],
      mfi: mfiVal,
      mfiState: mfiVal == null ? "na" : mfiVal >= 80 ? "overbought" : mfiVal <= 20 ? "oversold" : "neutral",
      cmf: cmfVal,
      cmfState: cmfVal == null ? "na" : cmfVal > 0.05 ? "inflow" : cmfVal < -0.05 ? "outflow" : "neutral",
      consensus: signalConsensus(c, { cmf: includeCmf, keltner: includeKeltner }),
    };
  }, [result, includeCmf, includeKeltner]);

  const handleParamChange = (key, val) => setParams((p) => ({ ...p, [key]: Number(val) }));

  const runTest = async () => {
    setLoading(true); setError(""); setResult(null);
    try {
      if (preset === "REAL") {
        const sym = (realSymbol || "SPY").toUpperCase().trim();
        if (!sym) throw new Error(lang === "en" ? "Enter a ticker first" : "请先输入股票代码");
        const res = await fetch(`/api/marketdata?symbol=${encodeURIComponent(sym)}`);
        if (!res.ok) throw new Error(`${lang === "en" ? "Market API returned" : "行情接口返回"} ${res.status}`);
        const data = await res.json();
        const candles = data.candles || [];
        if (!candles.length) throw new Error(lang === "en" ? "No K-line data returned" : "未获取到 K 线数据");
        setResult(runFullBacktest({ strategy: strategyKey, params, config, preset: "REAL", candles, dataSource: data.live ? "live" : "demo" }));
        scrollIfNarrow(metricsPanelRef);
        return;
      }
      setResult(runFullBacktest({ strategy: strategyKey, params, config, preset }));
      scrollIfNarrow(metricsPanelRef);
    } catch (e) {
      setError(e.message || "Backtest failed");
    } finally {
      setLoading(false);
    }
  };

  // 取行情：REAL 走 /api/marketdata，preset 生成模拟（只取一次，供对比复用）
  const getMarketCandles = async () => {
    if (preset === "REAL") {
      const sym = (realSymbol || "SPY").toUpperCase().trim();
      if (!sym) throw new Error(lang === "en" ? "Enter a ticker first" : "请先输入股票代码");
      const res = await fetch(`/api/marketdata?symbol=${encodeURIComponent(sym)}`);
      if (!res.ok) throw new Error(`${lang === "en" ? "Market API returned" : "行情接口返回"} ${res.status}`);
      const data = await res.json();
      const candles = data.candles || [];
      if (!candles.length) throw new Error(lang === "en" ? "No K-line data returned" : "未获取到 K 线数据");
      return { candles, dataSource: data.live ? "live" : "demo" };
    }
    const presetConfig = PRESET_MARKETS[preset]?.config || PRESET_MARKETS.SPY_2023.config;
    return { candles: generateMockCandles(presetConfig), dataSource: "demo" };
  };

  // 同一市场跑全部策略，按所选指标排行
  const runComparison = async () => {
    setLoadingCompare(true); setComparison(null); setCompareInfo(null);
    try {
      const { candles, dataSource } = await getMarketCandles();
      const rows = strategies.map(([key, def]) => {
        const p = {};
        def.params?.forEach((pp) => { p[pp.key] = pp.default; });
        const r = runFullBacktest({ strategy: key, params: p, config, candles, dataSource });
        return {
          key,
          name: lang === "en" ? def.nameEn : def.name,
          totalReturn: r.totalReturn, cagr: r.cagr, sharpe: r.sharpe, sortino: r.sortino, martin: r.martin,
          maxDrawdown: r.maxDrawdown, winRate: r.winRate, profitFactor: r.profitFactor,
          numTrades: r.numTrades, calmar: r.calmar, volatility: r.volatility,
        };
      });
      setComparison(rows);
      setCompareInfo({ dataSource, count: candles.length, label: (lang === "en" && PRESET_MARKETS[preset]?.labelEn) || PRESET_MARKETS[preset]?.label || "Real data" });
    } catch (e) {
      setError(e.message || (lang === "en" ? "Comparison failed" : "对比失败"));
    } finally {
      setLoadingCompare(false);
    }
  };

  // 参数网格优化：对当前策略在 [min,max] 上采样，按 optTarget 排名
  const runOptimization = async () => {
    setRunningOpt(true); setOptResult(null);
    try {
      const { candles } = await getMarketCandles();
      const r = optimizeStrategy(candles, strategyKey, { maxPerParam: 5, target: optTarget }, config);
      setOptResult(r);
      if (r && r.count > 1) setDsrTrials(r.count); // 优化器跑过 → N 自动带入（诚实校正选择偏差）
    } catch (e) {
      setError(e.message || (lang === "en" ? "Optimization failed" : "优化失败"));
    } finally {
      setRunningOpt(false);
    }
  };

  // 采用最优参数组合：写回参数滑杆（用户再点"运行"应用），并收起优化面板
  const applyBestParams = () => {
    if (!optResult?.best) return;
    setParams(optResult.best.params);
    setOptResult(null);
  };

  // 排行：多数指标越高越好，回撤/波动越低越好
  const sortedComparison = comparison
    ? [...comparison].sort((a, b) => {
        const higherBetter = { sharpe: 1, cagr: 1, sortino: 1, martin: 1, winRate: 1, profitFactor: 1, calmar: 1, totalReturn: 1, expectancy: 1 };
        return higherBetter[compareSort] ? b[compareSort] - a[compareSort] : a[compareSort] - b[compareSort];
      })
    : null;

  // 部署到模拟盘的目标标的：REAL 用输入 ticker，preset 取前缀（SPY_2023 → SPY）
  const deployTicker = preset === "REAL" ? (realSymbol || "SPY").toUpperCase() : (preset.split("_")[0] || "SPY");

  useEffect(() => {
    if (!result?.equityCurve || !chartRef.current) return;
    drawEquityCurve(result.equityCurve, chartRef.current, config.initialCapital, result.marketEquity, lang);
  }, [result, config.initialCapital, lang]);

  // §ux{auto-run} 首屏自动跑一次回测：落地即见结果/图表/指标，不再面对「选择策略并点击运行」的空白面板。
  // ?symbol= 进入（信号页跳转）时自动用该 ticker 跑 REAL；行情失败静默回落演示数据，保证首屏永远有结果。
  // 仅挂载执行一次（autoRanRef 守卫，StrictMode 双调用安全）；演示路径为本地确定性生成，零网络零配额。
  const autoRanRef = useRef(false);
  useEffect(() => {
    if (autoRanRef.current) return undefined;
    autoRanRef.current = true;
    const def = {};
    STRATEGY_REGISTRY[strategyKey]?.params?.forEach((p) => (def[p.key] = p.default));
    setParams(def);
    const runDemo = () => {
      try {
        setResult(runFullBacktest({ strategy: strategyKey, params: def, config, preset: "SPY_2023" }));
      } catch {
        /* 演示数据本地生成、理论不抛错；兜底保证首屏不空白 */
      }
    };
    if (!symbolFromQuery) {
      runDemo();
      return undefined;
    }
    let alive = true;
    setLoading(true);
    (async () => {
      try {
        const res = await fetch(`/api/marketdata?symbol=${encodeURIComponent(symbolFromQuery)}`);
        if (!res.ok) throw new Error(String(res.status));
        const data = await res.json();
        const candles = data.candles || [];
        if (!candles.length) throw new Error("empty");
        if (!alive) return;
        setPreset("REAL");
        setResult(runFullBacktest({ strategy: strategyKey, params: def, config, preset: "REAL", candles, dataSource: data.live ? "live" : "demo" }));
      } catch {
        if (alive) runDemo(); // 行情不可用 → 静默回落演示数据（错误面板留给用户主动操作时提示）
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // §ux{scroll-to-results} 移动端三列堆叠时，运行/对比/优化的结果在长页面下方——跑完滚到结果卡片；桌面端不干预
  const metricsPanelRef = useRef(null);
  const comparisonRef = useRef(null);
  const optPanelRef = useRef(null);
  const scrollIfNarrow = (ref) => {
    if (isNarrow() && ref?.current) ref.current.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  useEffect(() => {
    if (comparison) scrollIfNarrow(comparisonRef);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comparison]);
  useEffect(() => {
    if (optResult?.count > 0) scrollIfNarrow(optPanelRef);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [optResult]);

  // 指标卡片渲染（核心常显 + 折叠区共用，单一渲染源避免两处漂移）
  const metricCell = (m, metrics) => (
    <div key={m.key} className="bg-slate-50 rounded-lg p-3">
      <div className="text-xs text-slate-400">{lang === "en" ? m.labelEn : m.label}</div>
      <div className={`font-bold text-lg mt-0.5 ${m.good(metrics[m.key]) ? "text-green-600" : "text-red-500"}`}>
        {(lang === "en" && m.fmtEn ? m.fmtEn : m.fmt)(metrics[m.key])}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <Head><title>{L.title}</title>
        <meta name="description" content={L.subtitle} />
        <meta name="robots" content="index, follow" />
        <SeoHead title={L.title} description={L.subtitle} path="/backtest" />
</Head>
      <Navbar />
      <section className="pt-24 pb-16 px-4">
        <div className="max-w-6xl mx-auto">
          <h1 className="text-3xl font-bold mb-2">{L.title}</h1>
          <p className="text-slate-500 mb-8">{L.subtitle}</p>
          {symbolFromQuery && (
            <div className="mb-6 bg-indigo-50 border border-indigo-100 rounded-lg px-4 py-3 text-sm text-indigo-800">
              {lang === "en"
                ? <>Loaded <b>{symbolFromQuery}</b> from Signals — auto-backtest. Data source (live/demo) is disclosed in the assumptions below.</>
                : <>已从信号页带入 <b>{symbolFromQuery}</b>，自动回测中。数据来源（实时/演示）见下方「回测假设」。</>}
            </div>
          )}
          {submittedStrategy && (
            <div className="mb-6 bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 text-sm text-amber-900">
              <div className="flex items-center justify-between gap-2">
                <b>
                  {lang === "en" ? "Loaded submitted strategy " : "已加载投稿策略 "}「{submittedStrategy.name}」
                </b>
                <button onClick={() => setSubmittedStrategy(null)} className="text-xs text-amber-700 hover:underline">
                  {lang === "en" ? "dismiss" : "关闭"}
                </button>
              </div>
              <p className="mt-1 text-xs text-amber-700">
                {lang === "en"
                  ? reproducibleSpec
                    ? "Public backtest metrics as published by the creator. Click “Reproduce in Backtest” to load this strategy into the lab and run it on your own market data."
                    : "Public backtest metrics as published by the creator (not re-run in this engine). Use the strategy lab on the left to run your own."
                  : reproducibleSpec
                  ? "以下为创作者发布的公开回测绩效。点「在回测中复现」可将该策略载入左侧策略实验室，在你的自选行情/周期上重跑。"
                  : "以下为创作者发布的公开回测绩效（非本引擎实时重跑）。如需自行回测，用左侧策略实验室选择内置策略。"}
              </p>
              <dl className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div><dt className="text-amber-600">{L.sharpe}</dt><dd className="font-semibold">{submittedMetrics.sharpe != null ? submittedMetrics.sharpe : "—"}</dd></div>
                <div><dt className="text-amber-600">{L.maxDrawdown}</dt><dd className="font-semibold">{submittedMetrics.maxDD != null ? `-${submittedMetrics.maxDD}%` : "—"}</dd></div>
                <div><dt className="text-amber-600">{L.winRate}</dt><dd className="font-semibold">{submittedMetrics.winRate != null ? `${submittedMetrics.winRate}%` : "—"}</dd></div>
                <div><dt className="text-amber-600">{lang === "en" ? "Trades" : "交易数"}</dt><dd className="font-semibold">{submittedMetrics.trades != null ? submittedMetrics.trades : "—"}</dd></div>
              </dl>
              {reproducibleSpec && (
                <button
                  onClick={handleReproduce}
                  className="mt-2 inline-block bg-amber-600 text-white px-3 py-1.5 rounded-md text-xs font-semibold hover:bg-amber-700 transition-colors"
                >
                  {lang === "en" ? "Reproduce in Backtest →" : "在回测中复现 →"}
                </button>
              )}
              <a href={`/strategies/${encodeURIComponent(String(submittedStrategy.id))}`} className="mt-2 inline-block text-xs text-amber-800 hover:underline">
                {lang === "en" ? "View details & assumptions →" : "查看详情与假设 →"}
              </a>
            </div>
          )}
          <div className="grid md:grid-cols-3 gap-6 mb-8">
            {/* 策略选择 */}
            <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 md:col-span-1">
              <h3 className="font-semibold mb-4 text-sm uppercase tracking-wider text-slate-400">{L.strategy}</h3>
              {reproducedMsg && (
                <div className="mb-3 bg-green-50 border border-green-200 rounded-lg px-3 py-2 text-xs text-green-800">
                  {lang === "en"
                    ? `Loaded “${reproducedMsg}” from a submitted strategy — adjust params / market below and run.`
                    : `已从投稿策略载入「${reproducedMsg}」—— 在下方调整参数/行情后运行。`}
                </div>
              )}
              <div className="space-y-2">
                {strategies.map(([key, def]) => (
                  <button key={key} onClick={() => {
                    setStrategyKey(key);
                    const d = {};
                    def.params?.forEach((p) => (d[p.key] = p.default));
                    setParams(d);
                    // §ux 切换策略即刻用默认参数重跑（保留用户当前市场选择，不再重置回 SPY_2023），
                    // 结果即时可见、免再点一次「运行」。仅非 REAL 市场自动重跑——REAL 需重新拉行情，
                    // 保持手动触发以免静默消耗配额；失败保持旧结果，用户可手动运行。
                    if (preset !== "REAL") {
                      try {
                        setResult(runFullBacktest({ strategy: key, params: d, config, preset }));
                      } catch {
                        /* 引擎理论不抛错；保持旧结果 */
                      }
                    }
                  }}
                    className={`w-full text-left px-4 py-3 rounded-lg border transition-colors ${strategyKey === key ? "border-indigo-500 bg-indigo-50 text-indigo-700" : "border-slate-200 hover:border-indigo-200"}`}>
                    <div className="font-medium text-sm">{lang === "en" ? def.nameEn : def.name}</div>
                    <div className="text-xs text-slate-400 mt-0.5">{lang === "en" ? def.descriptionEn : def.description}</div>
                  </button>
                ))}
              </div>
            </div>
            {/* 市场+参数 */}
            <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 md:col-span-1">
              <h3 className="font-semibold mb-4 text-sm uppercase tracking-wider text-slate-400">{L.market}</h3>
              <select value={preset} onChange={(e) => setPreset(e.target.value)} aria-label={lang === "en" ? "Market preset" : "市场预设"} className="w-full px-3 py-2 border rounded-lg text-sm mb-4">
                <option value="REAL">{lang === "en" ? "Real data (Alpha Vantage)" : "真实行情（Alpha Vantage）"}</option>
                {Object.entries(PRESET_MARKETS).map(([k, v]) => (<option key={k} value={k}>{lang === "en" ? (v.labelEn || v.label) : v.label}</option>))}
              </select>
              {preset === "REAL" && (
                <div className="mb-4">
                  <label htmlFor="bt-realticker" className="text-xs text-slate-500">{lang === "en" ? "Ticker" : "股票代码"}</label>
                  <input
                    id="bt-realticker"
                    value={realSymbol}
                    onChange={(e) => setRealSymbol(e.target.value.toUpperCase())}
                    placeholder="SPY"
                    className="w-full px-3 py-2 border rounded-lg text-sm font-mono mt-1"
                  />
                  <p className="text-xs text-slate-400 mt-1">
                    {lang === "en"
                      ? "Live when API key is configured, otherwise demo data. No key = illustrative prices."
                      : "配置 API key 时为实时行情，否则为演示数据（无 key 即示意价格）。"}
                  </p>
                </div>
              )}
              {preset === "REAL" && <FundamentalsTag symbol={realSymbol} />}
              <h3 className="font-semibold mb-3 text-sm uppercase tracking-wider text-slate-400">{L.params}</h3>
              <div className="space-y-3">
                {STRATEGY_REGISTRY[strategyKey]?.params?.map((p) => (
                  <div key={p.key}>
                    <label htmlFor={`bt-param-${p.key}`} className="flex justify-between text-sm mb-1">
                      <span>{lang === "en" ? p.labelEn || p.label : p.label}</span>
                      <span className="text-indigo-600 font-mono">{params[p.key] ?? p.default}</span>
                    </label>
                    <input id={`bt-param-${p.key}`} type="range" min={p.min} max={p.max} step={p.step || 1} value={params[p.key] ?? p.default}
                      onChange={(e) => handleParamChange(p.key, e.target.value)} className="w-full accent-indigo-600" />
                  </div>
                ))}
              </div>
              <h3 className="font-semibold mt-4 mb-3 text-sm uppercase tracking-wider text-slate-400">{L.riskParams}</h3>
              <div className="grid grid-cols-2 gap-3">
                <div><label htmlFor="bt-capital" className="text-xs text-slate-500">{L.capital}</label>
                  <input id="bt-capital" type="number" value={config.initialCapital} onChange={(e) => setConfig((c) => ({ ...c, initialCapital: Number(e.target.value) }))} className="w-full px-2 py-1.5 border rounded text-sm" /></div>
                <div><label htmlFor="bt-commission" className="text-xs text-slate-500">{L.commission}</label>
                  <input id="bt-commission" type="number" step="0.0001" value={config.commission} onChange={(e) => setConfig((c) => ({ ...c, commission: Number(e.target.value) }))} className="w-full px-2 py-1.5 border rounded text-sm" /></div>
                <div><label htmlFor="bt-slippage" className="text-xs text-slate-500">{L.slippage}</label>
                  <input id="bt-slippage" type="number" step="0.0001" value={config.slippage} onChange={(e) => setConfig((c) => ({ ...c, slippage: Number(e.target.value) }))} className="w-full px-2 py-1.5 border rounded text-sm" /></div>
                <div><label htmlFor="bt-positionpct" className="text-xs text-slate-500">{L.positionPct}</label>
                  <input id="bt-positionpct" type="number" step="0.05" value={config.maxPositionPct} onChange={(e) => setConfig((c) => ({ ...c, maxPositionPct: Number(e.target.value) }))} className="w-full px-2 py-1.5 border rounded text-sm" /></div>
              </div>
              <button onClick={runTest} disabled={loading} className="mt-6 w-full bg-indigo-600 text-white font-semibold py-2.5 rounded-lg hover:bg-indigo-500 transition-colors disabled:opacity-50">
                {loading ? L.running : L.run}
              </button>
              <button onClick={runComparison} disabled={loadingCompare} className="mt-2 w-full bg-slate-100 text-slate-700 font-semibold py-2.5 rounded-lg hover:bg-slate-200 transition-colors disabled:opacity-50">
                {loadingCompare ? L.comparing : L.compareAll}
              </button>
              <button onClick={runOptimization} disabled={runningOpt} className="mt-2 w-full bg-indigo-100 text-indigo-700 font-semibold py-2.5 rounded-lg hover:bg-indigo-200 transition-colors disabled:opacity-50">
                {runningOpt ? L.optimizing : L.optimize}
              </button>
              {/* §ux 错误就近显示在按钮下方：原先只在长页面最底部渲染，REAL 行情失败时用户根本看不到 */}
              {error && (<div className="mt-3 bg-red-50 text-red-700 p-3 rounded-lg border border-red-200 text-sm">{error}</div>)}
            </div>
            {/* 指标 */}
            <div ref={metricsPanelRef} className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 md:col-span-1">
              <h3 className="font-semibold mb-4 text-sm uppercase tracking-wider text-slate-400">{L.metrics}</h3>
              {result ? (
                <div>
                  {/* §ux 核心 8 项常显；其余折叠——33 个术语一屏轰出来是新用户觉得「难用」的主因之一 */}
                  <div className="grid grid-cols-2 gap-3">
                    {METRIC_KEYS.filter((m) => m.core).map((m) => metricCell(m, result.metrics))}
                  </div>
                  <details className="mt-3">
                    <summary className="text-xs text-indigo-600 cursor-pointer hover:underline select-none">
                      {lang === "en" ? `Show all ${METRIC_KEYS.length} metrics` : `展开全部 ${METRIC_KEYS.length} 项指标`}
                    </summary>
                    <div className="grid grid-cols-2 gap-3 mt-3">
                      {METRIC_KEYS.filter((m) => !m.core).map((m) => metricCell(m, result.metrics))}
                    </div>
                  </details>
                </div>
              ) : (<p className="text-slate-400 text-sm">{loading ? L.running : L.noResult}</p>)}
            </div>
          </div>

          {/* 胜率显著性：把裸胜率升级为统计结论 */}
          {result && result.metrics && result.metrics.trades > 10 && (
            <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 mb-8">
              <h3 className="font-semibold mb-3">
                {lang === "en"
                  ? "Win-rate significance (Wilson 95% CI + binomial test)"
                  : "胜率显著性（Wilson 95% 置信区间 + 二项检验）"}
              </h3>
              {(() => {
                const total = result.metrics.trades;
                const wins = Math.round((result.metrics.winRate / 100) * total);
                const s = assessWinRate(wins, total, {
                  avgWin: result.metrics.avgWin,
                  avgLoss: result.metrics.avgLoss,
                });
                if (!s) return <p className="text-slate-400 text-sm">—</p>;
                return (
                  <div className="space-y-2 text-sm">
                    <div className="flex flex-wrap gap-x-6 gap-y-1">
                      <span>
                        {lang === "en" ? "95% CI" : "95% 区间"}:{" "}
                        <b>
                          {(s.confidenceBand[0] * 100).toFixed(1)}%–
                          {(s.confidenceBand[1] * 100).toFixed(1)}%
                        </b>
                      </span>
                      <span>
                        z = {s.z.toFixed(2)} · p ={" "}
                        {s.pValue < 0.001 ? "<0.001" : s.pValue.toFixed(3)}
                      </span>
                    </div>
                    <div
                      className={
                        s.significant
                          ? "text-green-600 font-medium"
                          : "text-amber-600 font-medium"
                      }
                    >
                      {s.significant
                        ? lang === "en"
                          ? "✅ Win rate significantly > 50% at the 5% level (in-sample edge)."
                          : "✅ 5% 水平下胜率显著高于 50%（样本内存在 edge）。"
                        : lang === "en"
                        ? "⚠️ Cannot reject 50% — sample too small to prove an edge."
                        : "⚠️ 无法拒绝 50% 零假设——样本不足以证明 edge。"}
                    </div>
                    <p className="text-xs text-slate-400">
                      {lang === "en"
                        ? "In-sample statistical significance only; not future-proof. Small samples overfit — pair with out-of-sample checks and stops."
                        : "仅样本内统计显著性，不保证未来；小样本易过拟合，请配合样本外验证与止损。"}
                    </p>
                  </div>
                );
              })()}
            </div>
          )}

          {/* 完整性指纹：防"展示 A、卖 B"——本结果可由相同 spec 重算复现 */}
          {result?.fingerprint && (
            <div className="bg-emerald-50 rounded-xl p-6 shadow-sm border border-emerald-100 mb-8">
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-semibold text-sm uppercase tracking-wider text-emerald-700">{L.integrityTitle}</h3>
                <button
                  type="button"
                  onClick={() => {
                    const fp = result?.fingerprint;
                    if (!fp || typeof navigator === "undefined" || !navigator.clipboard) return;
                    navigator.clipboard
                      .writeText(fp)
                      .then(() => {
                        setFpCopied(true);
                        setTimeout(() => setFpCopied(false), 1500);
                      })
                      .catch(() => {});
                  }}
                  className="text-xs text-emerald-700 hover:underline"
                >
                  {fpCopied ? L.integrityCopied : L.integrityCopy}
                </button>
              </div>
              <div className="text-emerald-800 text-sm font-medium mb-1">{L.integrityVerified}</div>
              <code className="block text-xs font-mono text-emerald-700 break-all bg-white/60 rounded px-2 py-1">
                {result.fingerprint}
              </code>
              <p className="mt-2 text-xs text-emerald-700/80">{L.integritySelfNote}</p>
              <p className="mt-1 text-xs text-emerald-600/70">{L.integrityHint}</p>
            </div>
          )}

          {/* 权益曲线 */}
          {result && result.equityCurve.length > 1 && (
            <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 mb-8">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-semibold">{L.equityCurve}</h3>
                <button onClick={() => setShowTrades(!showTrades)} className="text-sm text-indigo-600 hover:underline">
                  {showTrades ? L.hideTrades : L.showTrades}
                </button>
              </div>
              <svg ref={chartRef} className="w-full h-64" viewBox="0 0 800 256" preserveAspectRatio="none" />
              <div className="flex gap-6 mt-3 text-xs text-slate-400">
                <span>{L.startDate}: {result.candles.startDate}</span>
                <span>{L.endDate}: {result.candles.endDate}</span>
                <span>{L.candles}: {result.candles.count}</span>
                <span>{L.strategy}: {lang === "en" ? (result.strategyNameEn || result.strategyName) : result.strategyName}</span>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block w-3 h-0.5 bg-red-400"></span>
                  {L.drawdownOverlay}
                </span>
              </div>
            </div>
          )}
          {/* 技术指标信号 */}
          {techSignals && (
            <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 mb-8">
              <h3 className="font-semibold mb-4">{L.techSignals}</h3>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div className="text-center">
                  <div className="text-xs text-slate-400 mb-1">{L.rsi}</div>
                  <div
                    className={`text-lg font-bold ${
                      techSignals.rsi >= 70 ? "text-red-600" : techSignals.rsi <= 30 ? "text-green-600" : "text-slate-700"
                    }`}
                  >
                    {techSignals.rsi != null ? techSignals.rsi.toFixed(1) : "—"}
                  </div>
                  <div className="text-xs text-slate-400 mt-0.5">
                    {techSignals.rsi >= 70 ? L.overbought : techSignals.rsi <= 30 ? L.oversold : L.neutralSignal}
                  </div>
                </div>
                <div className="text-center">
                  <div className="text-xs text-slate-400 mb-1">MACD</div>
                  <div className={`text-lg font-bold ${techSignals.macdHist >= 0 ? "text-green-600" : "text-red-600"}`}>
                    {techSignals.macdHist != null ? techSignals.macdHist.toFixed(3) : "—"}
                  </div>
                  <div className="text-xs text-slate-400 mt-0.5">{techSignals.macdCrossUp ? L.bullishCross : "—"}</div>
                </div>
                <div className="text-center">
                  <div className="text-xs text-slate-400 mb-1">{L.stochK}</div>
                  <div className="text-lg font-bold text-slate-700">
                    {techSignals.stochK != null ? techSignals.stochK.toFixed(1) : "—"}
                  </div>
                </div>
                <div className="text-center">
                  <div className="text-xs text-slate-400 mb-1">{L.supertrend}</div>
                  <div
                    className={`text-lg font-bold ${
                      techSignals.supertrendDir === "up"
                        ? "text-green-600"
                        : techSignals.supertrendDir === "down"
                          ? "text-red-600"
                          : "text-slate-700"
                    }`}
                  >
                    {techSignals.supertrendDir === "up"
                      ? L.upSignal
                      : techSignals.supertrendDir === "down"
                        ? L.downSignal
                        : "—"}
                  </div>
                </div>
                <div className="text-center">
                  <div className="text-xs text-slate-400 mb-1">{L.cci}</div>
                  <div className={`text-lg font-bold ${techSignals.cci != null && Math.abs(techSignals.cci) >= 100 ? "text-slate-500" : "text-slate-700"}`}>
                    {techSignals.cci != null ? techSignals.cci.toFixed(1) : "—"}
                  </div>
                  <div className="text-xs text-slate-400 mt-0.5">{techSignals.cci != null && Math.abs(techSignals.cci) >= 100 ? L.cciExtreme : L.neutralSignal}</div>
                </div>
                <div className="text-center">
                  <div className="text-xs text-slate-400 mb-1">{L.roc}</div>
                  <div className={`text-lg font-bold ${techSignals.roc != null && techSignals.roc >= 0 ? "text-green-600" : "text-red-600"}`}>
                    {techSignals.roc != null ? techSignals.roc.toFixed(2) + "%" : "—"}
                  </div>
                </div>
                <div className="text-center">
                  <div className="text-xs text-slate-400 mb-1">{L.adx}</div>
                  <div className={`text-lg font-bold ${techSignals.adx != null && techSignals.adx >= 25 ? "text-slate-700" : "text-slate-400"}`}>
                    {techSignals.adx != null ? techSignals.adx.toFixed(0) : "—"}
                  </div>
                  <div className="text-xs text-slate-400 mt-0.5">{techSignals.adx != null ? (techSignals.adx >= 25 ? L.trendStrong : L.trendWeak) : "—"}</div>
                </div>
                <div className="text-center">
                  <div className="text-xs text-slate-400 mb-1">{L.mfi}</div>
                  <div className={`text-lg font-bold ${techSignals.mfi != null && (techSignals.mfi >= 80 || techSignals.mfi <= 20) ? "text-slate-500" : "text-slate-700"}`}>
                    {techSignals.mfi != null ? techSignals.mfi.toFixed(1) : "—"}
                  </div>
                  <div className="text-xs text-slate-400 mt-0.5">
                    {techSignals.mfi == null ? "—" : { overbought: L.overbought, oversold: L.oversold, neutral: L.neutralSignal }[techSignals.mfiState]}
                  </div>
                </div>
                <div className="text-center">
                  <div className="text-xs text-slate-400 mb-1">{L.cmf}</div>
                  <div className={`text-lg font-bold ${techSignals.cmf != null && techSignals.cmf > 0.05 ? "text-green-600" : techSignals.cmf != null && techSignals.cmf < -0.05 ? "text-red-600" : "text-slate-500"}`}>
                    {techSignals.cmf != null ? techSignals.cmf.toFixed(2) : "—"}
                  </div>
                  <div className="text-xs text-slate-400 mt-0.5">
                    {techSignals.cmf == null ? "—" : { inflow: L.cmfInflow, outflow: L.cmfOutflow, neutral: L.neutralSignal }[techSignals.cmfState]}
                  </div>
                </div>
              </div>
              <label className="mt-3 flex items-center justify-center gap-2 text-xs text-slate-500 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeCmf}
                  onChange={(e) => setIncludeCmf(e.target.checked)}
                  className="accent-indigo-600"
                />
                {L.cmfVote}
              </label>
              <label className="mt-1.5 flex items-center justify-center gap-2 text-xs text-slate-500 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeKeltner}
                  onChange={(e) => setIncludeKeltner(e.target.checked)}
                  className="accent-indigo-600"
                />
                {L.keltnerVote}
              </label>
              <div className="mt-4 pt-4 border-t border-slate-100 text-center">
                <div className="text-xs text-slate-400 mb-1">{L.consensus}</div>
                <div className="flex items-center justify-center gap-3">
                  <span
                    className={`text-lg font-bold ${
                      techSignals.consensus.direction === "bull"
                        ? "text-green-600"
                        : techSignals.consensus.direction === "bear"
                          ? "text-red-600"
                          : "text-slate-700"
                    }`}
                  >
                    {techSignals.consensus.direction === "bull"
                      ? L.bull
                      : techSignals.consensus.direction === "bear"
                        ? L.bear
                        : L.neutralSignal}
                  </span>
                  <span className="text-xs text-slate-400">
                    {L.agreement} {Math.round(techSignals.consensus.agreement * 100)}%
                  </span>
                </div>
                <div className="mt-1 text-xs text-slate-400">
                  {L.adxStrength}:{" "}
                  {techSignals.consensus.adx != null
                    ? Math.round(techSignals.consensus.adx) +
                      " " +
                      (techSignals.consensus.adx >= 25 ? L.trendStrong : L.trendWeak)
                    : "—"}
                </div>
                <div className="mt-1 text-xs text-slate-400">
                  {L.confidence} {Math.round((techSignals.consensus.confidence || 0) * 100)}%
                </div>
              </div>
            </div>
          )}
          {/* 对基准（买入持有） */}
          {result && result.marketEquity && result.marketEquity.length > 1 &&
            (() => {
              const m = result.metrics;
              const benchReturn =
                ((result.marketEquity[result.marketEquity.length - 1].value / config.initialCapital) - 1) * 100;
              const alpha = m.totalReturn - benchReturn;
              const cells = [
                [L.benchReturn, `${benchReturn > 0 ? "+" : ""}${benchReturn.toFixed(2)}%`, benchReturn > 0],
                [L.alpha, `${alpha > 0 ? "+" : ""}${alpha.toFixed(2)}%`, alpha > 0],
                [L.beta, m.beta.toFixed(2), null],
                [L.treynor, m.treynor.toFixed(2), m.treynor > 0],
                [L.infoRatio, m.informationRatio.toFixed(2), m.informationRatio > 0],
                [L.upCapture, `${(m.upCapture * 100).toFixed(0)}%`, m.upCapture >= 1],
                [L.downCapture, `${(m.downCapture * 100).toFixed(0)}%`, m.downCapture <= 1],
                [L.trackingError, `${(m.trackingError * 100).toFixed(2)}%`, null],
              ];
              return (
                <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 mb-8">
                  <h3 className="font-semibold mb-4">{L.vsBenchmark}</h3>
                  <p className="text-xs text-slate-400 mb-4">{L.vsBenchmarkHint}</p>
                  <div className="grid grid-cols-3 md:grid-cols-6 gap-3">
                    {cells.map(([label, value, good]) => (
                      <div key={label} className="bg-slate-50 rounded-lg p-3 text-center">
                        <div className="text-xs text-slate-400 mb-1">{label}</div>
                        <div
                          className={`font-bold text-lg tabular-nums ${good === null ? "text-slate-700" : good ? "text-green-600" : "text-red-500"}`}
                        >
                          {value}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}
          {/* 交易明细 */}
          {result && showTrades && result.trades.length > 0 && (
            <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 mb-8">
              <h3 className="font-semibold mb-4">{L.tradeLog}</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left border-b">
                    <th className="pb-2 pr-4 text-slate-400 font-medium">#</th>
                    <th className="pb-2 pr-4 text-slate-400 font-medium">{L.entryDate}</th>
                    <th className="pb-2 pr-4 text-slate-400 font-medium">{L.exitDate}</th>
                    <th className="pb-2 pr-4 text-slate-400 font-medium">{L.entryPrice}</th>
                    <th className="pb-2 pr-4 text-slate-400 font-medium">{L.exitPrice}</th>
                    <th className="pb-2 pr-4 text-slate-400 font-medium">{L.pnl}</th>
                    <th className="pb-2 pr-4 text-slate-400 font-medium">{L.holdDays}</th>
                  </tr></thead>
                  <tbody>
                    {result.trades.slice(0, 30).map((t, i) => (
                      <tr key={i} className="border-b border-slate-50 hover:bg-slate-50">
                        <td className="py-2 pr-4 text-slate-400">{i + 1}</td>
                        <td className="py-2 pr-4">{t.entryDate?.slice(0, 10)}</td>
                        <td className="py-2 pr-4">{t.exitDate?.slice(0, 10)}</td>
                        <td className="py-2 pr-4 font-mono">{t.entryPrice?.toFixed(2)}</td>
                        <td className="py-2 pr-4 font-mono">{t.exitPrice?.toFixed(2)}</td>
                        <td className={`py-2 pr-4 font-mono font-semibold ${t.pnl > 0 ? "text-green-600" : "text-red-500"}`}>
                          {t.pnl > 0 ? "+" : ""}{t.pnl.toFixed(0)}
                        </td>
                        <td className="py-2 pr-4 text-slate-500">{t.holdDays}d</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {result.trades.length > 30 && (
                  <p className="text-xs text-slate-400 mt-3">...{result.trades.length - 30} {L.moreTrades}</p>
                )}
              </div>
            </div>
          )}
          {/* 蒙特卡洛 */}
          {result?.monteCarlo &&
            (() => {
              const mc = result.monteCarlo;
              const dist = Array.isArray(mc.distribution) ? mc.distribution : [];
              const h = histogram(dist, 20);
              const W = 600;
              const H = 140;
              const pad = 4;
              const hasBars = h.bins.length > 0 && h.maxCount > 0;
              const bw = hasBars ? W / h.bins.length : 0;
              // 中位数在 x 轴上的位置（分布值小数 → 百分比，再映射到 [0,W]）
              const medianPct = (mc.median || 0);
              const rangeMin = h.min * 100;
              const rangeMax = h.max * 100;
              const medianX =
                hasBars && rangeMax > rangeMin
                  ? ((medianPct - rangeMin) / (rangeMax - rangeMin)) * W
                  : W / 2;
              return (
                <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 mb-8">
                  <h3 className="font-semibold mb-4">{L.monteCarlo}</h3>
                  <div className="grid grid-cols-5 gap-4">
                    {[[L.p5, mc.p5], [L.p1, mc.p1], [L.median, mc.median], [L.p95, mc.p95], [L.p99, mc.p99]].map(([label, value]) => (
                      <div key={label} className="text-center">
                        <div className="text-xs text-slate-400">{label}</div>
                        <div className={`font-bold text-lg ${value > 0 ? "text-green-600" : "text-red-500"}`}>
                          {value > 0 ? "+" : ""}{value}%
                        </div>
                      </div>
                    ))}
                  </div>
                  {hasBars ? (
                    <>
                      <div className="text-xs text-slate-400 mt-4 mb-1">{L.distTitle}</div>
                      <svg
                        viewBox={`0 0 ${W} ${H}`}
                        className="w-full"
                        preserveAspectRatio="none"
                        role="img"
                        aria-label="Monte Carlo distribution histogram"
                        style={{ height: H }}
                      >
                        {h.bins.map((b, i) => {
                          const bh = (b.count / h.maxCount) * (H - pad * 2);
                          const x = i * bw;
                          const y = H - pad - bh;
                          const neg = b.lo < 0;
                          return (
                            <rect
                              key={i}
                              x={x + 0.5}
                              y={y}
                              width={Math.max(0.5, bw - 1)}
                              height={bh}
                              fill={neg ? "#ef4444" : "#10b981"}
                              opacity={0.75}
                            />
                          );
                        })}
                        {/* 中位数标记线 */}
                        <line
                          x1={medianX}
                          y1={pad}
                          x2={medianX}
                          y2={H - pad}
                          stroke="#64748b"
                          strokeWidth={1}
                          strokeDasharray="4 3"
                        />
                      </svg>
                      <div className="flex justify-between text-xs text-slate-400 mt-1">
                        <span>{rangeMin.toFixed(1)}%</span>
                        <span>
                          {L.medianLine} {medianPct > 0 ? "+" : ""}{medianPct}%
                        </span>
                        <span>{rangeMax.toFixed(1)}%</span>
                      </div>
                    </>
                  ) : null}
                </div>
              );
            })()}
          {/* 风险剖面（VaR / CVaR / 最大回撤，由权益曲线日收益计算） */}
          {result?.equityCurve &&
            (() => {
              const rp = riskProfileFromEquity(result.equityCurve);
              if (!rp) return null;
              const recovery = result.metrics?.recoveryPeriods;
              const maxStreak = result.metrics?.maxLosingStreak ?? 0;
              const maxWin = result.metrics?.maxWinStreak ?? 0;
              return (
                <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 mb-8">
                  <h3 className="font-semibold mb-4">{L.riskProfile}</h3>
                  <div className="grid grid-cols-2 md:grid-cols-8 gap-4">
                    <div className="text-center">
                      <div className="text-xs text-slate-400">{L.var95}</div>
                      <div className="font-bold text-lg text-red-500">−{(rp.var * 100).toFixed(2)}%</div>
                    </div>
                    <div className="text-center">
                      <div className="text-xs text-slate-400">{L.cvar95}</div>
                      <div className="font-bold text-lg text-red-500">−{(rp.cvar * 100).toFixed(2)}%</div>
                    </div>
                    <div className="text-center">
                      <div className="text-xs text-slate-400">{L.mdd}</div>
                      <div className="font-bold text-lg text-red-500">−{(rp.mdd * 100).toFixed(2)}%</div>
                    </div>
                    <div className="text-center">
                      <div className="text-xs text-slate-400">{L.recoveryDays}</div>
                      <div className="font-bold text-lg">{recovery != null ? recovery : L.notRecovered}</div>
                    </div>
                    <div className="text-center">
                      <div className="text-xs text-slate-400">{L.streaks}</div>
                      <div className="font-bold text-lg">
                        <span className="text-green-600">{maxWin}</span>
                        <span className="text-slate-300"> / </span>
                        <span className="text-red-500">{maxStreak}</span>
                      </div>
                    </div>
                    <div className="text-center">
                      <div className="text-xs text-slate-400">{L.obsPeriods}</div>
                      <div className="font-bold text-lg">{rp.n}</div>
                    </div>
                    <div className="text-center">
                      <div className="text-xs text-slate-400">{L.kurtosis}</div>
                      <div className="font-bold text-lg">{rp.kurtosis.toFixed(2)}</div>
                    </div>
                    <div className="text-center">
                      <div className="text-xs text-slate-400">{L.skewness}</div>
                      <div className="font-bold text-lg">{rp.skewness.toFixed(2)}</div>
                    </div>
                  </div>
                  {(() => {
                    const dd = maxDrawdownStats(result.equityCurve);
                    return (
                      <div className="grid grid-cols-3 gap-4 mt-4 pt-4 border-t border-slate-100">
                        <div className="text-center">
                          <div className="text-xs text-slate-400">{L.avgDrawdown}</div>
                          <div className="font-bold text-red-500">−{(dd.avgDD * 100).toFixed(2)}%</div>
                        </div>
                        <div className="text-center">
                          <div className="text-xs text-slate-400">{L.underwaterDays}</div>
                          <div className="font-bold text-lg">{dd.longestUnderwater}</div>
                        </div>
                        <div className="text-center">
                          <div className="text-xs text-slate-400">{L.underwaterPct}</div>
                          <div className="font-bold text-lg">{dd.pctUnderwater.toFixed(1)}%</div>
                        </div>
                      </div>
                    );
                  })()}
                  <p className="text-xs text-slate-400 mt-3">{L.riskProfileHint}</p>
                </div>
              );
            })()}

          {/* 仓位建议 (Kelly 最优 / 半凯利) */}
          {result?.metrics && result.metrics.trades > 0 && result.metrics.avgWin > 0 && result.metrics.avgLoss > 0 &&
            (() => {
              const m = result.metrics;
              const full = kellyFraction(m.winRate / 100, m.avgWin, m.avgLoss);
              const half = fractionalKelly(m.winRate / 100, 0.5, m.avgWin, m.avgLoss);
              // VaR 风险预算：以组合 95% 日 VaR 作每单位 VaR，1% 日亏上限下的名义仓位
              const varBudget = m.var95 ? Math.min(1, riskBudget(Math.abs(m.var95), 0.01)) : 0;
              // 破产概率：每笔期望收益作为下注优势（占平均盈利的比例），100 笔下破产概率（有优势→趋 0，无优势→0.5，负→趋 1）
              const edge = m.avgWin > 0 ? (m.expectancy || 0) / m.avgWin : 0;
              const ruin = probabilityOfRuin(edge, 100);
              return (
                <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 mb-8">
                  <h3 className="font-semibold mb-4">{L.kellyTitle}</h3>
                  <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                    <div className="text-center">
                      <div className="text-xs text-slate-400">{L.kellyFull}</div>
                      <div className="font-bold text-lg text-indigo-600">{(full * 100).toFixed(1)}%</div>
                    </div>
                    <div className="text-center">
                      <div className="text-xs text-slate-400">{L.kellyHalf}</div>
                      <div className="font-bold text-lg text-indigo-600">{(half * 100).toFixed(1)}%</div>
                    </div>
                    <div className="text-center">
                      <div className="text-xs text-slate-400">{L.varBudget}</div>
                      <div className="font-bold text-lg text-indigo-600">{(varBudget * 100).toFixed(1)}%</div>
                    </div>
                    <div className="text-center">
                      <div className="text-xs text-slate-400">{L.winLossRatio}</div>
                      <div className="font-bold text-lg">{(m.avgWin / m.avgLoss).toFixed(2)}</div>
                    </div>
                    <div className="text-center">
                      <div className="text-xs text-slate-400">{L.probRuin}</div>
                      <div className={`font-bold text-lg ${ruin < 0.3 ? "text-green-600" : ruin > 0.5 ? "text-red-600" : "text-orange-500"}`}>{(ruin * 100).toFixed(1)}%</div>
                    </div>
                  </div>
                  <p className="text-xs text-slate-400 mt-3">{L.kellyHint}</p>
                </div>
              );
            })()}

          {/* 去幻 Sharpe（多重检验校正，Bailey/López de Prado 2014）：把「N 次试验挑最好」的选择偏差从观测 Sharpe 里扣掉 */}
          {result?.equityCurve &&
            (() => {
              const ec = result.equityCurve;
              if (!Array.isArray(ec) || ec.length < 6) return null;
              const per = [];
              for (let i = 1; i < ec.length; i++) {
                const a = ec[i - 1]?.value, b = ec[i]?.value;
                if (Number.isFinite(a) && Number.isFinite(b) && a > 0) per.push(b / a - 1);
              }
              const dsr = deflatedSharpeSummary({ returns: per, nTrials: dsrTrials }, lang);
              if (!dsr.valid) return null;
              const vColor = dsr.verdict === "significant" ? "text-green-600"
                : dsr.verdict === "marginal" ? "text-orange-500"
                : dsr.verdict === "weak" ? "text-orange-600" : "text-red-600";
              const vLabel = {
                significant: lang === "en" ? "Significant (passes 95% correction)" : "显著（通过 95% 多重检验校正）",
                marginal: lang === "en" ? "Marginal" : "边际（勉强）",
                weak: lang === "en" ? "Weak" : "弱",
                insignificant: lang === "en" ? "Not significant after correction" : "校正后不显著",
                unknown: lang === "en" ? "Unknown" : "未知",
              }[dsr.verdict] || dsr.verdict;
              return (
                <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 mb-8">
                  <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
                    <h3 className="font-semibold">{L.dsrTitle}</h3>
                    <span className="flex items-center gap-3">
                      <span className={`text-sm font-bold ${vColor}`}>{vLabel} · DSR {(dsr.dsr * 100).toFixed(1)}%</span>
                      <button
                        type="button"
                        onClick={() => {
                          if (typeof navigator === "undefined" || !navigator.clipboard) return;
                          const lines = [
                            `${L.dsrTitle} — ${vLabel} · DSR ${(dsr.dsr * 100).toFixed(1)}%`,
                            `${L.dsrObserved}: ${dsr.sr.toFixed(3)}`,
                            `${L.dsrHurdle}: ${dsr.srStar.toFixed(3)}`,
                            `${L.dsrHaircut}: ${dsr.haircut.toFixed(3)}`,
                            `${L.dsrPs}: ${(dsr.psr0 * 100).toFixed(1)}%`,
                            `${L.dsrTrials} (N): ${dsrTrials}`,
                            ...(dsr.assumptions || []),
                          ];
                          navigator.clipboard.writeText(lines.join("\n")).then(() => {
                            setDsrCopied(true);
                            setTimeout(() => setDsrCopied(false), 1500);
                          }).catch(() => {});
                        }}
                        className="text-xs text-slate-500 hover:underline"
                      >
                        {dsrCopied ? L.dsrCopied : L.dsrCopy}
                      </button>
                    </span>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <div className="text-center">
                      <div className="text-xs text-slate-400">{L.dsrObserved}</div>
                      <div className="font-bold text-lg">{dsr.sr.toFixed(2)}</div>
                    </div>
                    <div className="text-center">
                      <div className="text-xs text-slate-400">{L.dsrHurdle}</div>
                      <div className="font-bold text-lg text-orange-500">{dsr.srStar.toFixed(2)}</div>
                    </div>
                    <div className="text-center">
                      <div className="text-xs text-slate-400">{L.dsrHaircut}</div>
                      <div className={`font-bold text-lg ${dsr.haircut >= 0 ? "text-green-600" : "text-red-600"}`}>{dsr.haircut.toFixed(2)}</div>
                    </div>
                    <div className="text-center">
                      <div className="text-xs text-slate-400">{L.dsrPs}</div>
                      <div className="font-bold text-lg text-indigo-600">{(dsr.psr0 * 100).toFixed(1)}%</div>
                    </div>
                  </div>
                  <div className="mt-3 flex items-center gap-2 flex-wrap">
                    <label htmlFor="dsr-trials" className="text-xs text-slate-500">{L.dsrTrials}</label>
                    <input id="dsr-trials" type="number" min="1" step="1" value={dsrTrials}
                      onChange={(e) => setDsrTrials(Math.max(1, Math.floor(Number(e.target.value) || 1)))}
                      className="w-28 px-2 py-1 border rounded text-sm" />
                    <span className="text-xs text-slate-400">{L.dsrTrialsHint}</span>
                  </div>
                  <p className="text-xs text-slate-400 mt-3">{L.dsrHint}</p>
                  <details className="mt-2">
                    <summary className="text-xs text-slate-500 cursor-pointer">{lang === "en" ? "Assumptions & method (Bailey et al. 2014)" : "假设与方法（Bailey 等 2014）"}</summary>
                    <ul className="mt-2 space-y-1 text-xs text-slate-400 list-disc pl-4">
                      {dsr.assumptions.map((a, i) => <li key={i}>{a}</li>)}
                    </ul>
                  </details>
                </div>
              );
            })()}

          {/* Purged Walk-Forward 样本外审计（CPCV 家族：防护带防跨段泄漏，量化 IS→OOS 衰减与跨段稳定性） */}
          {result?.equityCurve &&
            (() => {
              const ec = result.equityCurve;
              if (!Array.isArray(ec) || ec.length < 26) return null; // 折宽须 ≥ minFold(5)+防护带(2)：至少 7×(5+2)≈50？保守取 26 起步、引擎再验
              const per = [];
              for (let i = 1; i < ec.length; i++) {
                const a = ec[i - 1]?.value, b = ec[i]?.value;
                if (Number.isFinite(a) && Number.isFinite(b) && a > 0) per.push(b / a - 1);
              }
              const pwf = purgedWalkForward({ returns: per, folds: pwfFolds, purge: 1, embargo: 1 }, lang);
              if (!pwf.valid) return null;
              const vColor = pwf.verdict === "consistent" ? "text-green-600"
                : pwf.verdict === "fragile" ? "text-red-600"
                : pwf.verdict === "degrading" ? "text-orange-600" : "text-slate-500";
              const vLabel = {
                consistent: lang === "en" ? "Consistent across segments" : "跨段稳定",
                fragile: lang === "en" ? "Fragile — likely overfit" : "脆弱——疑似过拟合",
                degrading: lang === "en" ? "Marked IS→OOS decay" : "样本内→外明显衰减",
                mixed: lang === "en" ? "Mixed evidence" : "证据混合",
              }[pwf.verdict] || pwf.verdict;
              const pct = (x) => `${(x * 100).toFixed(2)}%`;
              return (
                <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 mb-8">
                  <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
                    <h3 className="font-semibold">{L.pwfTitle}</h3>
                    <span className={`text-sm font-bold ${vColor}`}>{vLabel}</span>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <div className="text-center">
                      <div className="text-xs text-slate-400">{L.pwfIS}</div>
                      <div className="font-bold text-lg">{pct(pwf.is.mean)}<span className="text-xs text-slate-400 ml-1">SR {pwf.is.sharpe.toFixed(2)}</span></div>
                    </div>
                    <div className="text-center">
                      <div className="text-xs text-slate-400">{L.pwfOOS}</div>
                      <div className={`font-bold text-lg ${pwf.oos.mean >= 0 ? "text-green-600" : "text-red-600"}`}>{pct(pwf.oos.mean)}<span className="text-xs text-slate-400 ml-1">SR {pwf.oos.sharpe.toFixed(2)}</span></div>
                    </div>
                    <div className="text-center">
                      <div className="text-xs text-slate-400">{L.pwfDecay}</div>
                      <div className={`font-bold text-lg ${pwf.decay.meanDrop <= 0 ? "text-green-600" : "text-orange-500"}`}>{pct(pwf.decay.meanDrop)}</div>
                    </div>
                    <div className="text-center">
                      <div className="text-xs text-slate-400">{L.pwfPos}</div>
                      <div className="font-bold text-lg text-indigo-600">{pwf.positiveFolds}/{pwf.perFold.length}</div>
                    </div>
                  </div>
                  <div className="mt-3 flex items-center gap-2 flex-wrap">
                    <label htmlFor="pwf-folds" className="text-xs text-slate-500">{L.pwfFolds}</label>
                    <input id="pwf-folds" type="number" min="2" max="20" step="1" value={pwfFolds}
                      onChange={(e) => setPwfFolds(Math.min(20, Math.max(2, Math.floor(Number(e.target.value) || 5))))}
                      className="w-24 px-2 py-1 border rounded text-sm" />
                    <span className="text-xs text-slate-400">{L.pwfFoldsHint}</span>
                  </div>
                  <p className="text-xs text-slate-400 mt-3">{L.pwfHint}</p>
                  <details className="mt-2">
                    <summary className="text-xs text-slate-500 cursor-pointer">{lang === "en" ? "Assumptions & method (purged walk-forward)" : "假设与方法（去泄漏 walk-forward）"}</summary>
                    <ul className="mt-2 space-y-1 text-xs text-slate-400 list-disc pl-4">
                      {pwf.assumptions.map((a, i) => <li key={i}>{a}</li>)}
                    </ul>
                  </details>
                </div>
              );
            })()}

          {/* 全策略对比 */}
          {sortedComparison && (
            <div ref={comparisonRef} className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 mb-8">
              <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
                <h3 className="font-semibold">{L.comparison}</h3>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-400">{L.sortBy}</span>
                  <select value={compareSort} onChange={(e) => setCompareSort(e.target.value)} className="px-2 py-1 border rounded text-xs">
                    {["sharpe", "cagr", "sortino", "martin", "maxDrawdown", "winRate", "profitFactor", "calmar", "expectancy"].map((k) => (
                      <option key={k} value={k}>{SORT_LABELS[lang][k]}</option>
                    ))}
                  </select>
                  <span className={`text-xs px-2 py-0.5 rounded-full ${compareInfo?.dataSource === "live" ? "bg-green-100 text-green-700" : "bg-slate-100 text-slate-500"}`}>
                    {compareInfo?.dataSource === "live" ? (lang === "en" ? "Live" : "实时") : (lang === "en" ? "Demo" : "演示")} · {compareInfo?.count} {L.candles}
                  </span>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left border-b text-slate-400">
                      <th className="pb-2 pr-3 font-medium">{lang === "en" ? "# / Strategy" : "# / 策略"}</th>
                      <th className="pb-2 pr-3 font-medium">{SORT_LABELS[lang].cagr}</th>
                      <th className="pb-2 pr-3 font-medium">{SORT_LABELS[lang].sharpe}</th>
                      <th className="pb-2 pr-3 font-medium">{SORT_LABELS[lang].maxDrawdown}</th>
                      <th className="pb-2 pr-3 font-medium">{SORT_LABELS[lang].winRate}</th>
                      <th className="pb-2 pr-3 font-medium">{SORT_LABELS[lang].profitFactor}</th>
                      <th className="pb-2 pr-3 font-medium">{lang === "en" ? "Trades" : "交易"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedComparison.map((row, i) => (
                      <tr key={row.key} className={`border-b border-slate-50 ${i === 0 ? "bg-green-50 font-semibold" : "hover:bg-slate-50"}`}>
                        <td className="py-2 pr-3">{i + 1}. {row.name}{i === 0 && " 🏆"}</td>
                        <td className="py-2 pr-3 font-mono">{row.cagr > 0 ? "+" : ""}{row.cagr.toFixed(1)}%</td>
                        <td className="py-2 pr-3 font-mono">{row.sharpe.toFixed(2)}</td>
                        <td className="py-2 pr-3 font-mono text-red-500">-{row.maxDrawdown.toFixed(1)}%</td>
                        <td className="py-2 pr-3 font-mono">{row.winRate.toFixed(0)}%</td>
                        <td className="py-2 pr-3 font-mono">{row.profitFactor.toFixed(2)}</td>
                        <td className="py-2 pr-3 font-mono text-slate-500">{row.numTrades}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-slate-400 mt-3">{L.comNote}</p>
            </div>
          )}
          {/* 参数网格优化 */}
          {optResult && optResult.count > 0 && (
            (() => {
              const strat = STRATEGY_REGISTRY[strategyKey];
              const paramDefs = strat?.params || [];
              const top = optResult.results.slice(0, 12);
              const best = optResult.best;
              const vals = top.map((r) => r.targetValue);
              const vMin = Math.min(0, ...vals);
              const vMax = Math.max(0, ...vals);
              const span = vMax - vMin || 1;
              const fmtVal = (v) =>
                optTarget === "totalReturn" || optTarget === "cagr"
                  ? `${v > 0 ? "+" : ""}${v.toFixed(1)}%`
                  : v.toFixed(2);
              const paramText = (p) => paramDefs.map((d) => `${d.key}=${p[d.key]}`).join("  ·  ");
              return (
                <div ref={optPanelRef} className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 mb-8">
                  <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
                    <h3 className="font-semibold">{L.optTitle}</h3>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-400">{L.sortBy}</span>
                      <select value={optTarget} onChange={(e) => setOptTarget(e.target.value)} className="px-2 py-1 border rounded text-xs">
                        {["sharpe", "cagr", "calmar", "totalReturn", "sortino"].map((k) => (
                          <option key={k} value={k}>{SORT_LABELS[lang][k]}</option>
                        ))}
                      </select>
                      <button onClick={applyBestParams} className="text-xs font-semibold bg-indigo-600 text-white px-3 py-1 rounded-full hover:bg-indigo-500 whitespace-nowrap">
                        {L.applyBest}
                      </button>
                    </div>
                  </div>
                  {/* 最优参数高亮 */}
                  <div className="bg-gradient-to-r from-indigo-50 to-indigo-100 rounded-lg p-4 mb-4 border border-indigo-100">
                    <div className="flex items-center justify-between flex-wrap gap-3">
                      <div>
                        <div className="text-xs text-indigo-500 mb-1">🏆 {L.bestParams}</div>
                        <div className="font-mono text-sm text-indigo-800">{paramText(best.params)}</div>
                      </div>
                      <div className="flex gap-4 text-center">
                        <div><div className="text-xs text-slate-400">{SORT_LABELS[lang].sharpe}</div><div className="font-bold text-indigo-600">{best.metrics.sharpe.toFixed(2)}</div></div>
                        <div><div className="text-xs text-slate-400">{SORT_LABELS[lang].cagr}</div><div className="font-bold text-indigo-600">+{best.metrics.cagr.toFixed(1)}%</div></div>
                        <div><div className="text-xs text-slate-400">{SORT_LABELS[lang].maxDrawdown}</div><div className="font-bold text-red-500">-{best.metrics.maxDrawdown.toFixed(1)}%</div></div>
                      </div>
                    </div>
                  </div>
                  {/* 目标值横向条形图（top 12） */}
                  <div className="mb-4">
                    <div className="text-xs text-slate-400 mb-2">{L.optChart}（{top.length} / {optResult.count}）</div>
                    <div className="space-y-1.5">
                      {top.map((r, i) => {
                        const w = ((r.targetValue - vMin) / span) * 100;
                        return (
                          <div key={i} className="flex items-center gap-2">
                            <span className="w-5 text-right text-xs text-slate-400 tabular-nums">{i + 1}</span>
                            <div className="flex-1 h-4 bg-slate-100 rounded relative overflow-hidden">
                              <div className={`absolute left-0 top-0 h-full rounded ${i === 0 ? "bg-indigo-500" : "bg-indigo-300"}`} style={{ width: `${Math.max(2, w)}%` }} />
                            </div>
                            <span className={`w-14 text-right text-xs font-mono ${i === 0 ? "text-indigo-700 font-bold" : "text-slate-500"}`}>{fmtVal(r.targetValue)}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  {optResult.truncated && <p className="text-xs text-amber-600 mb-2">⚠ {L.optTruncated}</p>}
                  <p className="text-xs text-slate-400">{L.optNote}</p>
                </div>
              );
            })()
          )}
          {/* 部署到模拟盘（回测→纸面闭环） */}
          {result && (
            <div className="flex items-center justify-between flex-wrap gap-3 bg-indigo-50 rounded-xl p-4 border border-indigo-100 mb-8">
              <div className="text-sm text-indigo-800">
                {lang === "en" ? "Validate on paper first:" : "先在模拟盘验证："} <b>{deployTicker}</b> · {L.deployNote}
              </div>
              <Link href={`/paper?symbol=${encodeURIComponent(deployTicker)}`}
                className="text-sm font-semibold bg-indigo-600 text-white px-4 py-2 rounded-lg hover:bg-indigo-500 whitespace-nowrap">
                {L.deployToPaper} →
              </Link>
            </div>
          )}
          {/* 假设披露（合规） */}
          {result && (
            <div className="bg-amber-50 rounded-xl p-4 border border-amber-200 text-sm text-amber-800">
              <p className="font-semibold mb-1">{L.assumptions}</p>
              <p className="mb-1">
                <b>{result.dataSource === "live"
                  ? (lang === "en" ? "Data source: LIVE (Alpha Vantage)" : "数据来源：实时行情（Alpha Vantage）")
                  : (lang === "en" ? "Data source: DEMO / illustrative" : "数据来源：演示 / 示意数据")}</b>
                · {lang === "en" ? (result.marketLabelEn || result.marketLabel) : result.marketLabel}
              </p>
              <p>{L.commission}: {(config.commission * 100).toFixed(3)}% | {L.slippage}: {(config.slippage * 100).toFixed(3)}% | {L.capital}: ${config.initialCapital.toLocaleString()}</p>
              <p className="mt-2 text-xs text-amber-600 italic">{L.disclaimer}</p>
            </div>
          )}
        </div>
      </section>
      <Footer />
    </div>
  );
}

/** 纯 SVG 绘制权益曲线 */
function drawEquityCurve(curve, svgEl, initialCapital, marketCurve, lang = "zh") {
  if (!svgEl) return;
  const w = 800, h = 256, pad = 30;
  const values = curve.map((c) => c.value);
  const mValues = Array.isArray(marketCurve) ? marketCurve.map((c) => c.value) : [];
  const allValues = mValues.length ? values.concat(mValues) : values;
  const min = Math.min(...allValues, initialCapital);
  const max = Math.max(...allValues, initialCapital);
  const range = max - min || 1;
  const points = curve.map((c, i) => {
    const x = pad + (i / (curve.length - 1)) * (w - 2 * pad);
    const y = h - pad - ((c.value - min) / range) * (h - 2 * pad);
    return `${x},${y}`;
  });
  const baseY = h - pad - ((initialCapital - min) / range) * (h - 2 * pad);
  const linePath = points.join(" ");
  const areaPath = `${pad},${h - pad} ${linePath} ${w - pad},${h - pad}`;
  // 基准（买入持有）叠加线：与策略曲线同索引、同坐标轴；虚线置于策略线之下，附图例
  let marketLine = "";
  let legend = "";
  if (Array.isArray(marketCurve) && marketCurve.length === curve.length && curve.length > 1) {
    const mPoints = marketCurve.map((c, i) => {
      const x = pad + (i / (curve.length - 1)) * (w - 2 * pad);
      const y = h - pad - ((c.value - min) / range) * (h - 2 * pad);
      return `${x},${y}`;
    });
    marketLine = `<polyline points="${mPoints.join(" ")}" fill="none" stroke="rgb(148,163,184)" stroke-width="1.5" stroke-dasharray="5,3" stroke-linejoin="round"/>`;
    legend = `<line x1="${w - 232}" y1="14" x2="${w - 212}" y2="14" stroke="rgb(148,163,184)" stroke-width="1.5" stroke-dasharray="5,3"/><text x="${w - 208}" y="18" fill="rgb(148,163,184)" font-size="10">${lang === "en" ? "Benchmark (B&H)" : "基准(买入持有)"}</text><line x1="${w - 122}" y1="14" x2="${w - 102}" y2="14" stroke="rgb(99,102,241)" stroke-width="2"/><text x="${w - 98}" y="18" fill="rgb(99,102,241)" font-size="10">${lang === "en" ? "Strategy" : "策略"}</text>`;
  }
  // 回撤叠加：运行峰值线 + 曲线与峰值之间的"水下"红色填充
  let peak = -Infinity;
  const peakPoints = curve.map((c, i) => {
    if (c.value > peak) peak = c.value;
    const x = pad + (i / (curve.length - 1)) * (w - 2 * pad);
    const y = h - pad - ((peak - min) / range) * (h - 2 * pad);
    return `${x},${y}`;
  });
  const underwater = `${peakPoints.join(" ")} ${[...points].reverse().join(" ")}`;
  const peakLine = peakPoints.join(" ");
  svgEl.innerHTML = `<defs><linearGradient id="eqGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="rgb(99,102,241)" stop-opacity="0.3"/><stop offset="100%" stop-color="rgb(99,102,241)" stop-opacity="0.02"/></linearGradient></defs>
    <line x1="${pad}" y1="${baseY}" x2="${w - pad}" y2="${baseY}" stroke="#cbd5e1" stroke-width="1" stroke-dasharray="4,4"/>
    <text x="${pad + 4}" y="${baseY - 6}" fill="#94a3b8" font-size="10">${initialCapital.toLocaleString()}</text>
    <polygon points="${areaPath}" fill="url(#eqGrad)"/>
    <polygon points="${underwater}" fill="rgb(239,68,68)" fill-opacity="0.12"/>
    <polyline points="${peakLine}" fill="none" stroke="rgb(239,68,68)" stroke-width="1" stroke-dasharray="3,3" stroke-opacity="0.5"/>
    ${marketLine}
    <polyline points="${linePath}" fill="none" stroke="#6366f1" stroke-width="2" stroke-linejoin="round"/>
    ${legend}`;
}

const zh = {
  title: "策略回测", subtitle: "选择策略、配置参数、运行回测、查看绩效指标与权益曲线",
  strategy: "选择策略", market: "市场数据", params: "策略参数", riskParams: "风控参数",
  capital: "初始资金", commission: "佣金率", slippage: "滑点率", positionPct: "最大仓位%",
  run: "运行回测", running: "运行中...", compareAll: "对比全部策略", comparing: "对比中...",
  comparison: "全策略对比", sortBy: "排序", comNote: "按所选指标排行；🏆 为该项最优。模拟数据，仅供参考，不构成投资建议。",
  optTitle: "参数网格优化", optimize: "优化参数", optimizing: "优化中…", bestParams: "最优参数组合", applyBest: "采用最优参数", optChart: "目标值排名", optTruncated: "参数组合超过上限，已截断前 100 组", optNote: "网格搜索易过拟合，请结合样本外验证。模拟数据，仅供参考，不构成投资建议。",
  metrics: "绩效指标", noResult: "选择策略并点击「运行回测」",
  equityCurve: "权益曲线", showTrades: "查看交易明细", hideTrades: "隐藏交易明细",
  tradeLog: "交易记录", entryDate: "入场日", exitDate: "出场日", entryPrice: "入场价", exitPrice: "出场价",
  pnl: "盈亏", holdDays: "持仓天数", moreTrades: "更多交易未显示",
  monteCarlo: "蒙特卡洛模拟 (500次)", p5: "5%分位", p1: "1%分位", median: "中位数", p95: "95%分位", p99: "99%分位",
  distTitle: "收益分布直方图", medianLine: "中位",
  riskProfile: "风险剖面", var95: "95% VaR", cvar95: "95% CVaR", mdd: "最大回撤", streaks: "连盈/连亏", obsPeriods: "观测期数", kurtosis: "超额峰度", skewness: "偏度",
  avgDrawdown: "平均回撤", underwaterDays: "最长水下期", underwaterPct: "水下时间占比",
  recoveryDays: "回撤恢复(期)", notRecovered: "未恢复", drawdownOverlay: "回撤(水下)",
  vsBenchmark: "对基准（买入持有）",
  vsBenchmarkHint: "策略相对市场买入持有的超额表现：Alpha = 策略收益 − 基准收益；β = 对市场涨跌的敏感度（1=同幅，>1放大，<1缩小）；信息比率 = 年化超额 / 跟踪误差；捕获率衡量对基准上/下行的跟随程度。",
  benchReturn: "基准收益",
  alpha: "超额(Alpha)",
  beta: "β 系数",
  treynor: "特雷诺",
  infoRatio: "信息比率",
  upCapture: "上行捕获",
  downCapture: "下行捕获",
  trackingError: "跟踪误差",
  riskProfileHint: "VaR/CVaR 由权益曲线日收益的历史分位估计；CVaR 为超过 VaR 的尾部平均损失。非实时，非投资建议。",
  kellyTitle: "仓位建议 (Kelly)", kellyFull: "凯利最优", kellyHalf: "半凯利", winLossRatio: "盈亏比", varBudget: "VaR 风险预算", probRuin: "破产概率(100笔)",
  kellyHint: "基于本策略回测的胜率与盈亏比：f* = 胜率 −(1−胜率)×(亏/盈)。满凯利风险大，半凯利更稳健。破产概率：100 笔下按每笔期望优势估计，趋 0 表示有优势、趋 1 表示长期必亏。非投资建议。",
  assumptions: "回测假设", startDate: "起始", endDate: "结束", candles: "K线数",
  deployToPaper: "部署到模拟盘", deployNote: "用 0 风险先验证策略",
  techSignals: "技术指标信号", rsi: "RSI", stochK: "Stoch %K", supertrend: "超级趋势",
  overbought: "超买", oversold: "超卖", neutralSignal: "中性", bullishCross: "金叉",
  upSignal: "↑ 多头", downSignal: "↓ 空头",
  consensus: "信号共识", agreement: "共识强度", bull: "看多", bear: "看空", adxStrength: "趋势强度 (ADX)", trendStrong: "强", trendWeak: "弱", confidence: "置信度", cci: "CCI", roc: "ROC", adx: "ADX", cciExtreme: "超买/超卖", mfi: "MFI", cmf: "CMF", cmfInflow: "资金流入", cmfOutflow: "资金流出", cmfVote: "共识纳入 CMF 资金流投票（5 指标）", keltnerVote: "共识纳入 Keltner 通道投票（收盘突破上/下轨）",
  disclaimer: "回测结果不代表未来表现。模拟数据用于演示，不构成投资建议。",
  integrityTitle: "完整性指纹", integrityCopy: "复制", integrityCopied: "已复制",
  dsrCopy: "复制摘要", dsrCopied: "已复制",
  integrityVerified: "✅ 可由相同「策略+参数+配置+数据区间」重算复现",
  integritySelfNote: "本结果由当前参数/配置/数据现场生成、自洽一致。发布到策略市场时，他人可用此指纹校验你展示的回测未被篡改。",
  integrityHint: "SHA-256 摘要覆盖 策略/参数/配置/数据区间；任何改动都会改变摘要，防止「展示 A、卖 B」。",
  dsrTitle: "去幻 Sharpe（多重检验校正）", dsrObserved: "观测 Sharpe", dsrHurdle: "试验门槛 SR₀*", dsrHaircut: "扣减（观测−门槛）", dsrPs: "PSR(SR>0)",
  dsrTrials: "试验组合数 N", dsrTrialsHint: "你在同一数据上试过的参数/策略组合数（跑参数优化会自动带入）；越大门槛越高。",
  dsrHint: "试得越多，纯靠运气也能挑出漂亮 Sharpe（选择偏差）。DSR≥0.95 才算通过多重检验校正；它不替代样本外验证。",
  pwfTitle: "样本外审计（去泄漏 Walk-Forward）", pwfIS: "样本内（全段）", pwfOOS: "样本外（纯测试段）", pwfDecay: "IS→OOS 衰减", pwfPos: "正收益段",
  pwfFolds: "折数", pwfFoldsHint: "序列均分的测试段数；每段掐头去尾各 1 期作防护带（防跨段泄漏）。",
  pwfHint: "把序列分成若干测试段、段间留防护带后重算统计：样本外均值与正段占比才是「策略跨段还灵不灵」的诚实证据。注意：参数是看着全量数据挑的，本审计度量跨段稳定性、不能追溯修复选择泄漏。",
};
const en = {
  title: "Strategy Backtest", subtitle: "Select strategy, configure parameters, run backtest, view metrics",
  strategy: "Strategy", market: "Market Data", params: "Parameters", riskParams: "Risk Parameters",
  capital: "Initial Capital", commission: "Commission", slippage: "Slippage", positionPct: "Max Position %",
  run: "Run Backtest", running: "Running...", compareAll: "Compare all strategies", comparing: "Comparing...",
  comparison: "Strategy Comparison", sortBy: "Sort by", comNote: "Ranked by selected metric; 🏆 is best on that metric. Simulated data, for reference only. Not investment advice.",
  optTitle: "Parameter Grid Search", optimize: "Optimize Params", optimizing: "Optimizing…", bestParams: "Best parameter set", applyBest: "Apply best", optChart: "Target ranking", optTruncated: "Combos exceed the cap; truncated to the first 100.", optNote: "Grid search can overfit; validate out-of-sample. Simulated data, for reference only. Not investment advice.",
  metrics: "Performance", noResult: "Select strategy and click Run",
  equityCurve: "Equity Curve", showTrades: "Show Trades", hideTrades: "Hide Trades",
  tradeLog: "Trade Log", entryDate: "Entry", exitDate: "Exit", entryPrice: "Entry", exitPrice: "Exit",
  pnl: "P&L", holdDays: "Days", moreTrades: "more trades hidden",
  monteCarlo: "Monte Carlo (500 runs)", p5: "5th Pct", p1: "1st Pct", median: "Median", p95: "95th Pct", p99: "99th Pct",
  distTitle: "Return Distribution", medianLine: "Median",
  riskProfile: "Risk Profile", var95: "95% VaR", cvar95: "95% CVaR", mdd: "Max Drawdown", streaks: "Win/Loss Streak", obsPeriods: "Obs.", kurtosis: "Excess Kurtosis", skewness: "Skewness",
  avgDrawdown: "Avg Drawdown", underwaterDays: "Longest Underwater", underwaterPct: "% Underwater",
  recoveryDays: "DD Recovery", notRecovered: "not rec.", drawdownOverlay: "Drawdown",
  vsBenchmark: "vs Benchmark (Buy & Hold)",
  vsBenchmarkHint:
    "Strategy vs market buy-and-hold: Alpha = strategy − benchmark return; Beta = sensitivity to the market (1=unit, >1 amplifies, <1 dampens); Information Ratio = annualized excess / tracking error; capture ratios track up/down moves vs the benchmark.",
  benchReturn: "Bench Return",
  alpha: "Alpha",
  beta: "Beta",
  treynor: "Treynor",
  infoRatio: "Info Ratio",
  upCapture: "Up Capture",
  downCapture: "Down Capture",
  trackingError: "Tracking Err.",
  riskProfileHint: "VaR/CVaR estimated from historical daily-return percentiles of the equity curve; CVaR is the average tail loss beyond VaR. Not live, not advice.",
  kellyTitle: "Position Sizing (Kelly)", kellyFull: "Full Kelly", kellyHalf: "Half Kelly", winLossRatio: "Win/Loss", varBudget: "VaR Budget", probRuin: "Prob. of Ruin (100 trades)",
  kellyHint: "From backtest win rate & payoff ratio: f* = p − (1−p)×(loss/win). Full Kelly is aggressive; half Kelly is safer. Ruin probability estimates the chance of ruin over 100 trades by per-trade edge: →0 means an edge, →1 means long-term loss. Not advice.",
  assumptions: "Assumptions", startDate: "Start", endDate: "End", candles: "Candles",
  deployToPaper: "Deploy to Paper", deployNote: "validate the strategy with virtual funds",
  techSignals: "Technical Signals", rsi: "RSI", stochK: "Stoch %K", supertrend: "Supertrend",
  overbought: "Overbought", oversold: "Oversold", neutralSignal: "Neutral", bullishCross: "Bull Cross",
  upSignal: "↑ Bullish", downSignal: "↓ Bearish",
  consensus: "Signal Consensus", agreement: "Agreement", bull: "Bull", bear: "Bear", adxStrength: "Trend Strength (ADX)", trendStrong: "Strong", trendWeak: "Weak", confidence: "Confidence", cci: "CCI", roc: "ROC", adx: "ADX", cciExtreme: "Extreme", mfi: "MFI", cmf: "CMF", cmfInflow: "Money In", cmfOutflow: "Money Out", cmfVote: "Include CMF money-flow vote in consensus (5 indicators)", keltnerVote: "Include Keltner Channel vote in consensus (close breaking above/below bands)",
  disclaimer: "Past performance does not guarantee future results. Simulated data for demo only. Not investment advice.",
  integrityTitle: "Integrity Fingerprint", integrityCopy: "Copy", integrityCopied: "Copied",
  dsrCopy: "Copy summary", dsrCopied: "Copied",
  integrityVerified: "✅ Reproducible from the same strategy + params + config + data window",
  integritySelfNote: "This result is generated live from the current params/config/data and is self-consistent. When you publish to the strategy marketplace, others can use this fingerprint to verify your displayed backtest hasn't been tampered with.",
  integrityHint: "The SHA-256 digest covers strategy/params/config/data window; any change alters it, preventing 'show A, sell B'.",
  dsrTitle: "Deflated Sharpe (multiple-testing correction)", dsrObserved: "Observed Sharpe", dsrHurdle: "Trial hurdle SR₀*", dsrHaircut: "Haircut (obs − hurdle)", dsrPs: "PSR(SR>0)",
  dsrTrials: "Trial combinations N", dsrTrialsHint: "Param/strategy combos you tried on this data (auto-filled when you run the optimizer); the bigger N, the higher the hurdle.",
  dsrHint: "The more trials you run, the easier luck alone finds a pretty Sharpe (selection bias). DSR ≥ 0.95 means it passes the multiple-testing correction; it does not replace out-of-sample validation.",
  pwfTitle: "Out-of-sample audit (purged walk-forward)", pwfIS: "In-sample (full)", pwfOOS: "Out-of-sample (pure test folds)", pwfDecay: "IS→OOS decay", pwfPos: "Positive folds",
  pwfFolds: "Folds", pwfFoldsHint: "Number of contiguous test segments; each keeps a 1-period guard band at both ends (prevents cross-segment leakage).",
  pwfHint: "Split the series into test folds with guard bands and recompute: the OOS mean and positive-fold ratio are the honest evidence of whether the strategy holds across segments. Note: params were chosen seeing all data — this measures cross-segment stability, it cannot retroactively fix selection leakage.",
};

