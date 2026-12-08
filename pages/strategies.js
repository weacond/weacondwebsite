"use client";

import { useState, useEffect, useRef } from "react";
import Navbar from "../components/Navbar";
import { useLanguage } from "../contexts/LanguageContext";
import Head from "next/head";
import SeoHead from "../components/SeoHead.js";
import Link from "next/link";
import { STRATEGY_REGISTRY } from "../lib/backtest";
import { auditStrategy, buildStrategyAuditContext, buildStrategyAuditSystemPrompt } from "../lib/strategyAuditor";
import { buildDemoLedger, LEDGER_STATUS } from "../lib/publicLedger";
import { runFullBacktest } from "../lib/marketdata";
import { useRouter } from "next/router";
import CreatorRevenue from "../components/CreatorRevenue";
import Footer from "../components/Footer";

// 演示市场配置（与 /verify DEMO_CONFIG 同构）——ledgerSpec 实算指纹用。
const DEMO_MARKET_CONFIG = { initialCapital: 100000, commission: 0.001, slippage: 0.0005, maxPositionPct: 0.25, direction: "long" };


// 注意：不再带硬编码 verified 字段——信任声明必须由指纹链实算（见 fpMap）。
// ledgerSpec 只在策略描述诚实映射到已注册引擎策略时给出（双均线 → ma_cross 10/30）；
// 其余（卖Put/动量轮动/均值回归）无对应引擎 → 诚实呈现「未验证」，绝不假装有徽章。
// i18n：名称/描述/分类/价格带 En 字段（此前纯中文，英文用户看到中文演示策略——绕过 zh/en 字典的硬编码）。
const DEMO_STRATEGIES = [
  { id: 1, name: "双均线趋势跟踪", nameEn: "Dual MA Trend", author: "quant_joe", category: "趋势", catEn: "Trend", sharpe: 1.8, maxDD: 12, trades: 45, winRate: 62, price: "免费", priceEn: "Free", ledgerSpec: { strategy: "ma_cross", params: { fast: 10, slow: 30 }, config: DEMO_MARKET_CONFIG, preset: "SPY_2023" }, desc: "10/30 日均线交叉，适合中大市值趋势行情", descEn: "10/30 moving-average crossover; suits trending large/mid-cap regimes" },
  { id: 2, name: "卖Put增强收益", nameEn: "Put-Selling Yield+", author: "option_master", category: "期权", catEn: "Options", sharpe: 2.1, maxDD: 8, trades: 120, winRate: 71, price: "$9.9/月", priceEn: "$9.9/mo", desc: "IV Rank > 50 时卖出 ATM Put，结合 Gamma 对冲", descEn: "Sell ATM puts when IV Rank > 50, hedged with gamma" },
  { id: 3, name: "动量轮动", nameEn: "Momentum Rotation", author: "momentum_lab", category: "轮动", catEn: "Rotation", sharpe: 1.5, maxDD: 15, trades: 24, winRate: 55, price: "免费", priceEn: "Free", desc: "月度再平衡，持有过去6个月表现最佳的5个行业ETF", descEn: "Monthly rebalance into the 5 best sector ETFs of the past 6 months" },
  { id: 4, name: "均值回归套利", nameEn: "Mean-Reversion Pairs", author: "stat_arb", category: "统计套利", catEn: "Stat Arb", sharpe: 1.3, maxDD: 6, trades: 380, winRate: 58, price: "$29.9/月", priceEn: "$29.9/mo", desc: "基于协整关系的配对交易，适用于高相关性ETF对", descEn: "Cointegration-based pair trading on highly correlated ETF pairs" },
];

// 红旗级别 → 全字面 Tailwind 类（JIT 不识别动态拼接，逐级写死），与 /performance 同口径。
const FLAG_CLS = {
  good: "text-emerald-700 bg-emerald-50",
  info: "text-slate-600 bg-slate-50",
  warn: "text-amber-700 bg-amber-50",
  bad: "text-red-700 bg-red-50",
};

// 策略体检 TXT 报告：裁决 + 红旗 + 建议 + LLM 接地上下文。纯本地，与 journal 导出同构。
function buildStrategyReport(audit, lang = "zh") {
  const L = lang === "en" ? en : zh;
  const a = audit || {};
  const v = a.verdict || {};
  const out = [];
  out.push(`${L.auditTitle}${a.strategy && a.strategy.name ? " — " + (lang === "en" && a.strategy.nameEn ? a.strategy.nameEn : a.strategy.name) : ""}`);
  out.push("");
  out.push(`${L.auditVerdict}: ${v.band || "n/a"}${v.trustScore != null ? ` (${v.trustScore}/100)` : ""}`);
  out.push(`  ${lang === "en" ? v.summaryEn : v.summaryZh || ""}`);
  out.push("");
  out.push(`${L.auditFlags} (${(a.flags || []).length}):`);
  (a.flags || []).forEach((f, i) => out.push(`  ${i + 1}. [${f.level}] ${lang === "en" ? f.en : f.zh}`));
  out.push("");
  out.push(`${L.auditSuggestions}:`);
  (a.suggestions || []).forEach((s) => out.push(`  - ${lang === "en" ? s.en : s.zh}`));
  out.push("");
  out.push("LLM context:");
  out.push(buildStrategyAuditContext(a, { lang }));
  return out.join("\n");
}

export default function StrategiesPage() {
  const { lang } = useLanguage();
  const L = lang === "en" ? en : zh;
  // 实时市场：DB 中已 approved 的真实策略（PII-free），优先于演示数据展示
  const [live, setLive] = useState({ status: "loading", strategies: [] });
  useEffect(() => {
    fetch("/api/strategies?sort=sales")
      .then((r) => (r.ok ? r.json() : { strategies: [] }))
      .then((d) => setLive({ status: "ok", strategies: Array.isArray(d.strategies) ? d.strategies : [] }))
      .catch(() => setLive({ status: "ok", strategies: [] }));
  }, []);
  // 策略体检：审计所选示例策略的可信度（确定性红旗 + 裁决 + 建议 + 导出，全在本地，零 PII）。
  const [selIdx, setSelIdx] = useState(0);
  const [copied, setCopied] = useState(false);
  // 指纹徽章：带 ledgerSpec 的策略客户端现场实算（同 /verify 范式——SSR 渲染 pending，避免 hydration 失配）。
  // 徽章语义 = 「该策略配置可被任何人在 /verify 重算复现」，不是「卡片指标为真」（卡片指标是演示值）。
  const [fpMap, setFpMap] = useState({});
  const router = useRouter();
  // 紧凑重验负载缓存（id → JSON 字符串）——徽章深链 ?payload= 用，与 /verify loadDemo 同构。
  // 必须 useRef：此前是普通对象，每次渲染重建，而 payload 只在首次渲染的 effect 闭包里写入一次；
  // 第二次渲染后徽章 onClick 读到的是空对象 → 「已验证」徽章点击永远静默无响应（死按钮）。
  const fpPayloads = useRef({});
  useEffect(() => {
    const specs = DEMO_STRATEGIES.filter((s) => s.ledgerSpec).map((s) => ({ id: String(s.id), title: s.name, ...s.ledgerSpec }));
    if (specs.length === 0) return;
    const ledger = buildDemoLedger(specs, (s) => {
      const r = runFullBacktest({ strategy: s.strategy, params: s.params, config: s.config, preset: s.preset });
      fpPayloads.current[String(s.id)] = JSON.stringify({
        strategy: s.strategy,
        params: s.params,
        config: r.effectiveConfig,
        candlesMeta: {
          n: r.rawCandles.length,
          start: r.rawCandles[0] ? r.rawCandles[0].date : "",
          end: r.rawCandles.length ? r.rawCandles[r.rawCandles.length - 1].date : "",
        },
        fingerprint: r.fingerprint,
      });
      return {
        fingerprint: r.fingerprint,
        spec: { strategy: s.strategy, params: s.params, config: r.effectiveConfig, candles: r.rawCandles },
      };
    });
    const next = {};
    for (const item of ledger) {
      if (item && item.valid && item.entry) next[item.entry.id] = item.status;
    }
    setFpMap(next);
  }, []);
  const audit = auditStrategy(DEMO_STRATEGIES[selIdx] || DEMO_STRATEGIES[0], { lang });
  async function copyContext() {
    if (typeof navigator === "undefined" || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(buildStrategyAuditSystemPrompt(buildStrategyAuditContext(audit, { lang }), { lang }));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* 剪贴板不可用时静默忽略 */
    }
  }
  function downloadReport() {
    if (typeof navigator === "undefined") return;
    const blob = new Blob([buildStrategyReport(audit, lang)], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `strategy-audit-${DEMO_STRATEGIES[selIdx].id}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <Head>
        <title>{L.title}</title>
        <meta name="description" content={L.subtitle} />
        <meta name="robots" content="index, follow" />
        <SeoHead title={L.title} description={L.subtitle} path="/strategies" />
      </Head>
      <Navbar />
      <section className="pt-24 pb-16 px-4">
        <div className="max-w-5xl mx-auto">
          <h1 className="text-3xl font-bold mb-2">{L.title}</h1>
          <p className="text-slate-500 mb-8">{L.subtitle}</p>

          {/* 实时市场：DB 已 approved 的真实策略，优先展示 */}
          <div className="mb-10">
            <h2 className="text-lg font-semibold mb-4">{L.liveTitle}</h2>
            {live.status === "loading" ? (
              <p className="text-sm text-slate-400">{L.loading}…</p>
            ) : live.strategies.length === 0 ? (
              <p className="text-sm text-slate-400">{L.liveEmpty}</p>
            ) : (
              <div className="grid md:grid-cols-2 gap-6">
                {live.strategies.map((s) => (
                  <Link key={s.id} href={`/strategies/${s.id}`} className="block bg-white rounded-xl p-6 shadow-sm border border-slate-100 hover:border-indigo-200 transition-colors">
                    <div className="flex items-start justify-between mb-2">
                      <h3 className="font-semibold text-lg">{s.strategy_name}</h3>
                      {s.category && <span className="text-xs bg-indigo-50 text-indigo-600 px-2 py-0.5 rounded-full">{s.category}</span>}
                    </div>
                    <div className="flex items-center justify-between mb-3 text-xs text-slate-400">
                      <span>@{s.author || "—"}</span>
                      <span>{s.risk_level} · {s.sales_count || 0} {L.sold}</span>
                    </div>
                    {s.backtest ? (
                      <div className="grid grid-cols-4 gap-2 text-center mb-3">
                        <div><div className="text-xs text-slate-400">{L.sharpe}</div><div className="font-bold text-sm">{s.backtest.sharpe ?? "—"}</div></div>
                        <div><div className="text-xs text-slate-400">{L.maxDD}</div><div className="font-bold text-sm text-red-500">{s.backtest.maxDD ?? "—"}%</div></div>
                        <div><div className="text-xs text-slate-400">{L.winRate}</div><div className="font-bold text-sm">{s.backtest.winRate ?? "—"}%</div></div>
                        <div><div className="text-xs text-slate-400">{L.trades}</div><div className="font-bold text-sm">{s.backtest.trades ?? "—"}</div></div>
                      </div>
                    ) : null}
                    {s.trust && (
                      <div className="mb-3">
                        <TrustPill trust={s.trust} L={L} lang={lang} />
                      </div>
                    )}
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-indigo-600">{!s.price_cents ? L.free : `$${(s.price_cents / 100).toFixed(2)}`}</span>
                      <span className="text-sm text-indigo-600 hover:underline">{L.view} →</span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>

          {/* 演示策略（示例，非真实数据） */}
          <div className="flex items-baseline justify-between flex-wrap gap-2 mb-1">
            <h2 className="text-lg font-semibold">{L.demoTitle}</h2>
            <Link href="/verify" className="text-xs text-indigo-600 hover:underline">{L.fpVerifyLink} →</Link>
          </div>
          <p className="text-xs text-slate-400 mb-4">{L.fpNote}</p>
          <div className="grid md:grid-cols-2 gap-6">
            {DEMO_STRATEGIES.map((s) => (
              <div key={s.id} className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 hover:border-indigo-200 transition-colors">
                <div className="flex items-start justify-between mb-3">
                  <h3 className="font-semibold text-lg">{lang === "en" ? s.nameEn : s.name}</h3>
                  {s.ledgerSpec ? (
                    fpMap[String(s.id)] === LEDGER_STATUS.VERIFIED ? (
                      <button
                        type="button"
                        title={L.fpBadgeTitle}
                        onClick={() => {
                          const payload = fpPayloads.current[String(s.id)];
                          if (!payload) return;
                          router.push({ pathname: "/verify", query: { payload } });
                        }}
                        className="text-xs bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-full hover:underline"
                      >
                        ✓ {L.fpVerified}
                      </button>
                    ) : (
                      <span className="text-xs bg-slate-100 text-slate-500 px-2 py-0.5 rounded-full" title={L.fpPendingTitle}>{L.fpPending}</span>
                    )
                  ) : (
                    <span className="text-xs bg-amber-50 text-amber-700 px-2 py-0.5 rounded-full" title={L.fpUnverifiedTitle}>{L.fpUnverified}</span>
                  )}
                </div>
                <p className="text-sm text-slate-500 mb-4">{lang === "en" ? s.descEn : s.desc}</p>
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs text-slate-400">by {s.author}</span>
                  <span className="text-xs text-slate-400">{lang === "en" ? s.catEn : s.category}</span>
                </div>
                <div className="grid grid-cols-4 gap-2 text-center mb-4">
                  <div><div className="text-xs text-slate-400">{L.sharpe}</div><div className="font-bold text-sm">{s.sharpe}</div></div>
                  <div><div className="text-xs text-slate-400">{L.maxDD}</div><div className="font-bold text-sm text-red-500">{s.maxDD}%</div></div>
                  <div><div className="text-xs text-slate-400">{L.winRate}</div><div className="font-bold text-sm">{s.winRate}%</div></div>
                  <div><div className="text-xs text-slate-400">{L.trades}</div><div className="font-bold text-sm">{s.trades}</div></div>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-bold text-indigo-600">{lang === "en" ? s.priceEn : s.price}</span>
                  <Link href="/backtest" className="text-sm text-indigo-600 hover:underline">{L.backtest} →</Link>
                </div>
              </div>
            ))}
          </div>

          {/* 策略体检：审计示例策略可信度（复用 lib/strategyAuditor，全本地确定性 + 双语 + 可导出） */}
          <div className="mt-10 bg-white rounded-xl p-6 shadow-sm border border-slate-100">
            <div className="flex items-center justify-between mb-1">
              <h2 className="text-xl font-bold">{L.auditTitle}</h2>
              {copied && <span className="text-xs text-emerald-600">{L.auditCopied}</span>}
            </div>
            <p className="text-sm text-slate-500 mb-4">{L.auditDesc}</p>
            <label htmlFor="strategy-pick" className="block text-sm font-medium mb-2">{L.auditPick}</label>
            <select
              id="strategy-pick"
              value={selIdx}
              onChange={(e) => setSelIdx(Number(e.target.value))}
              className="w-full max-w-xs mb-4 p-2 border border-slate-200 rounded-lg text-sm"
            >
              {DEMO_STRATEGIES.map((s, i) => (
                <option key={s.id} value={i}>{lang === "en" ? s.nameEn : s.name}</option>
              ))}
            </select>
            {/* 裁决 */}
            <div className="mb-4 p-3 rounded-lg bg-slate-50">
              <div className="flex items-center gap-2 mb-1">
                <span className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full border ${(TRUST_PILL_META[audit.verdict.band] || TRUST_PILL_META.insufficient).cls}`}>
                  {(TRUST_PILL_META[audit.verdict.band] || TRUST_PILL_META.insufficient).icon}
                  {L.trustTitle}
                </span>
                {audit.verdict.trustScore != null && <span className="text-sm font-bold">{audit.verdict.trustScore}/100</span>}
              </div>
              <p className="text-xs text-slate-600">{lang === "en" ? audit.verdict.summaryEn : audit.verdict.summaryZh}</p>
            </div>
            {/* 红旗 / findings */}
            <div className="mb-4">
              <h3 className="text-sm font-semibold mb-2">{L.auditFlags}</h3>
              {audit.flags.length === 0 ? (
                <p className="text-sm text-slate-400">{L.auditFlagsNone}</p>
              ) : (
                <ul className="space-y-1">
                  {audit.flags.map((f, i) => (
                    <li key={i} className={`text-xs p-2 rounded ${FLAG_CLS[f.level] || FLAG_CLS.info}`}>{lang === "en" ? f.en : f.zh}</li>
                  ))}
                </ul>
              )}
            </div>
            {/* 建议 / suggestions */}
            <div className="mb-4">
              <h3 className="text-sm font-semibold mb-2">{L.auditSuggestions}</h3>
              <ul className="space-y-1">
                {audit.suggestions.map((s, i) => (
                  <li key={i} className="text-xs text-slate-700">• {lang === "en" ? s.en : s.zh}</li>
                ))}
              </ul>
            </div>
            {/* 导出 / export */}
            <div className="flex gap-4">
              <button type="button" onClick={copyContext} className="text-sm text-indigo-600 hover:underline">{L.auditCopyCtx}</button>
              <button type="button" onClick={downloadReport} className="text-sm text-indigo-600 hover:underline">{L.auditDownload}</button>
            </div>
            <p className="mt-3 text-xs text-slate-400">{L.auditDisclaimer}</p>
          </div>

          {/* 平台内置策略（引擎 registry，单一数据源） */}
          <div className="mt-10">
            <h2 className="text-xl font-bold mb-1">{L.builtInTitle}</h2>
            <p className="text-sm text-slate-500 mb-6">{L.builtInDesc}</p>
            <div className="grid md:grid-cols-2 gap-6">
              {Object.values(STRATEGY_REGISTRY).map((s) => (
                <div key={s.name} className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 hover:border-indigo-200 transition-colors">
                  <div className="flex items-start justify-between mb-2">
                    <h3 className="font-semibold text-lg">{lang === "en" ? s.nameEn : s.name}</h3>
                    <span className="text-xs bg-indigo-50 text-indigo-600 px-2 py-0.5 rounded-full">{(L.cats && L.cats[s.category]) || s.category}</span>
                  </div>
                  <p className="text-sm text-slate-500 mb-3">{lang === "en" ? s.descriptionEn : s.description}</p>
                  <div className="text-xs text-slate-400 mb-4">
                    {L.params}: {s.params.map((p) => `${lang === "en" ? p.key : p.label} ${p.default}`).join(" / ")}
                  </div>
                  <Link href="/backtest" className="text-sm text-indigo-600 hover:underline">{L.backtest} →</Link>
                </div>
              ))}
            </div>
          </div>

          {/* 创作者入口 */}
          <div className="mt-10 bg-white rounded-xl p-6 shadow-sm border border-slate-100 text-center">
            <h3 className="font-semibold text-lg mb-2">{L.creatorTitle}</h3>
            <p className="text-sm text-slate-500 mb-4">{L.creatorDesc}</p>
            <Link href="/login" className="inline-block bg-indigo-600 text-white px-6 py-2.5 rounded-lg font-semibold hover:bg-indigo-500 transition-colors">
              {L.becomeCreator}
            </Link>
            <div className="mt-3">
              <Link href="/submit" className="text-sm text-indigo-600 hover:underline">
                {L.submitNow} →
              </Link>
            </div>
          </div>

          {/* 创作者分润透明（手册 §8：护城河可见化，让潜在创作者看清收入结构） */}
          <div className="mt-10">
            <CreatorRevenue lang={lang} />
          </div>

          <p className="mt-6 text-center text-xs text-slate-400">{L.disclaimer}</p>
        </div>
      </section>
      <Footer />
    </div>
  );
}

// 紧凑信任徽章（列表卡片用）：band 分档 → 全字面 Tailwind 类（JIT 不识别动态拼接，逐档写死）+ 图标 + 分数。
// 与详情页 TrustPanel 同视觉语言；卡片只露「一眼可扫」的 pill，详情看完整面板。
const TRUST_PILL_META = {
  high_trust: { icon: "✅", cls: "bg-emerald-50 text-emerald-700 border-emerald-200", labelKey: "trustHigh" },
  verify: { icon: "🔎", cls: "bg-amber-50 text-amber-700 border-amber-200", labelKey: "trustVerify" },
  caution: { icon: "⚠️", cls: "bg-orange-50 text-orange-700 border-orange-200", labelKey: "trustCaution" },
  reject: { icon: "⛔", cls: "bg-red-50 text-red-700 border-red-200", labelKey: "trustReject" },
  insufficient: { icon: "➖", cls: "bg-slate-50 text-slate-600 border-slate-200", labelKey: "trustInsufficient" },
};
function TrustPill({ trust, L, _lang }) {
  const meta = TRUST_PILL_META[trust.band] || TRUST_PILL_META.insufficient;
  const label = L[meta.labelKey] || trust.band;
  const score = trust.score != null ? ` ${trust.score}/100` : "";
  return (
    <span
      className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full border ${meta.cls}`}
      title={L.trustTitle}
    >
      <span>{meta.icon}</span>
      <span>{label}{score}</span>
    </span>
  );
}

const zh = {
  title: "策略市场",
  subtitle: "发现、评估、分享量化策略。创作者分润，用户零代码使用",
  fpVerified: "配置指纹已验证",
  fpPending: "验证中…",
  fpPendingTitle: "浏览器正在现场实算该策略配置的回测指纹（约 1 秒）；若浏览器不支持将显示「未验证」",
  fpUnverified: "未验证",
  fpBadgeTitle: "该策略配置可被任何人在 /verify 重算复现（演示行情、现场实算）",
  fpUnverifiedTitle: "该策略暂无可重跑的回测配置——诚实呈现，不假装已验证",
  fpNote: "✓ 徽章 = 策略配置可在 /verify 被任何人重算复现；卡片指标为演示值。未标注 = 暂无可重跑配置。",
  fpVerifyLink: "全部指纹去 /verify 重验",
  liveTitle: "实时市场",
  liveEmpty: "暂无已上架策略。成为首批贡献者，投稿你的策略。",
  demoTitle: "演示策略",
  loading: "加载中",
  sold: "人购买",
  view: "查看",
  free: "免费",
  sharpe: "夏普", maxDD: "回撤", winRate: "胜率", trades: "交易",
  backtest: "回测",
  builtInTitle: "平台内置策略",
  builtInDesc: "引擎内置、经回测验证的策略，零代码即可在 /backtest 试用。",
  params: "默认参数",
  cats: { trend: "趋势", mean_reversion: "均值回归", breakout: "突破", momentum: "动量" },
  creatorTitle: "成为策略创作者",
  creatorDesc: "上传你的策略代码，通过订阅分润赚取收入。平台审核 + 回测验证 + 风险披露。",
  becomeCreator: "开始创建",
  submitNow: "已登录？直接投稿",
  disclaimer: "策略表现基于历史回测，不代表未来收益。使用策略前请充分理解风险。",
  trustTitle: "可信度体检",
  trustHigh: "高可信",
  trustVerify: "需核实",
  trustCaution: "需谨慎",
  trustReject: "低可信",
  trustInsufficient: "数据不足",
  // 策略体检（复用 lib/strategyAuditor，全本地确定性）
  auditTitle: "策略体检",
  auditDesc: "选一个示例策略，本地即时体检其可信度：样本量 / 夏普 / 胜率 / 盈亏比 / 破产概率 / 假设披露 / 可复现 / 完整性。零 PII，全在本地。",
  auditPick: "选择示例策略",
  auditVerdict: "可信度裁决",
  auditFlags: "体检红旗",
  auditFlagsNone: "无可信度疑点",
  auditSuggestions: "建议",
  auditCopyCtx: "复制完整提示",
  auditDownload: "下载 TXT 报告",
  auditCopied: "已复制 ✓",
  auditDisclaimer: "示例策略仅供演示，非投资建议；体检基于本地确定性规则，教育用途。",
};
const en = {
  title: "Strategy Marketplace",
  subtitle: "Discover, evaluate, and share quant strategies. Creator revenue share, zero-code for users",
  fpVerified: "Fingerprint verified",
  fpPending: "Verifying…",
  fpPendingTitle: "Your browser is computing this strategy config's backtest fingerprint live (~1s); shows as Unverified if unsupported",
  fpUnverified: "Unverified",
  fpBadgeTitle: "This strategy config is reproducible by anyone at /verify (simulated data, computed live)",
  fpUnverifiedTitle: "No re-runnable backtest config yet — honest presentation, never faked as verified",
  fpNote: "✓ Badge = strategy config reproducible by anyone at /verify; card metrics are demo values. Unbadged = no re-runnable config yet.",
  fpVerifyLink: "Verify all at /verify",
  liveTitle: "Live Marketplace",
  liveEmpty: "No strategies live yet. Be the first contributor — submit yours.",
  demoTitle: "Demo Strategies",
  loading: "Loading",
  sold: "sold",
  view: "View",
  free: "Free",
  sharpe: "Sharpe", maxDD: "Max DD", winRate: "Win", trades: "Trades",
  backtest: "Backtest",
  builtInTitle: "Built-in Strategies",
  builtInDesc: "Engine-provided, backtested strategies. Try any in /backtest with zero code.",
  params: "Default params",
  cats: { trend: "Trend", mean_reversion: "Mean Reversion", breakout: "Breakout", momentum: "Momentum" },
  creatorTitle: "Become a Strategy Creator",
  creatorDesc: "Upload your strategy code and earn revenue through subscription sharing. Platform review + backtest verification + risk disclosure.",
  becomeCreator: "Start Creating",
  submitNow: "Already signed in? Submit now",
  disclaimer: "Strategy performance is based on historical backtests and does not guarantee future results. Understand risks before use.",
  trustTitle: "Trust check",
  trustHigh: "High trust",
  trustVerify: "Verify",
  trustCaution: "Caution",
  trustReject: "Low trust",
  trustInsufficient: "Insufficient data",
  // Strategy audit (reuses lib/strategyAuditor, fully local + deterministic)
  auditTitle: "Strategy Audit",
  auditDesc: "Pick a demo strategy and audit its trustworthiness on-device: sample size, Sharpe, win rate, return/risk, ruin probability, assumption disclosure, reproducibility, integrity. Zero PII, fully local.",
  auditPick: "Pick a demo strategy",
  auditVerdict: "Trust verdict",
  auditFlags: "Findings",
  auditFlagsNone: "No red flags",
  auditSuggestions: "Suggestions",
  auditCopyCtx: "Copy full prompt",
  auditDownload: "Download TXT",
  auditCopied: "Copied ✓",
  auditDisclaimer: "Demo strategies are illustrative, not advice; the audit uses local deterministic rules, educational only.",
};
