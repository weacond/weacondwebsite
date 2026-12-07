"use client";

// pages/strategies/[id].js — 单条已上架策略详情（手册 §8 用户侧）
// 拉 /api/strategies/[id]（PII-free），展示完整回测 + 风险 + 作者 + 价格。
// 「获取」：免费 → POST /api/strategies/[id]/purchase 落认领；付费已配 Stripe → 200 pending + checkout_url（跳收款，所有权由 /api/checkout/webhook 落库）；
// 未配 Stripe → 202 requires_checkout 前向兼容降级。「在回测中试用」→ /backtest?strategy=<id>（展示本策略公开绩效，非引擎重跑）。
import { useState, useEffect } from "react";
import Navbar from "../../components/Navbar";
import Footer from "../../components/Footer";
import { useLanguage } from "../../contexts/LanguageContext";
import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { strategyMetrics } from "../../lib/marketplace.js";

export default function StrategyDetail() {
  const { lang } = useLanguage();
  const router = useRouter();
  const L = lang === "en" ? en : zh;
  const [state, setState] = useState({ status: "loading" });

  useEffect(() => {
    if (!router.isReady) return;
    const id = router.query.id;
    if (!id) {
      setState({ status: "notfound" });
      return;
    }
    setState({ status: "loading" });
    fetch(`/api/strategies/${encodeURIComponent(id)}`)
      .then((r) => (r.ok ? r.json() : { error: "not_found" }))
      .then((d) => {
        if (d.error || !d.strategy) setState({ status: "notfound" });
        else setState({ status: "ok", strategy: d.strategy });
      })
      .catch(() => setState({ status: "notfound" }));
  }, [router.isReady, router.query.id]);

  // 「我的策略」：登录后拉已拥有列表（PII-free，仅 id 列表），判断当前策略是否已获取
  const [owned, setOwned] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [claimMsg, setClaimMsg] = useState("");
  const id = router.query.id ? String(router.query.id) : "";

  useEffect(() => {
    if (state.status !== "ok" || !id) return;
    fetch("/api/strategies/owned", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : { owned: [] }))
      .then((d) => setOwned(Array.isArray(d.owned) && d.owned.map(String).includes(id)))
      .catch(() => setOwned(false));
  }, [state.status, id]);

  // 「获取」：免费 → 落一条认领（201 / 200 claimed）；付费已配 Stripe → 200 {status:"pending",checkout_url}（跳收款，所有权由 webhook 落库）；
  // 付费未配 Stripe → 202 requires_checkout（前向兼容降级）；401 → 提示登录。
  async function handleClaim() {
    if (!id || owned || claiming) return;
    setClaiming(true);
    setClaimMsg("");
    try {
      const r = await fetch(`/api/strategies/${encodeURIComponent(id)}/purchase`, {
        method: "POST",
        credentials: "include",
      });
      const d = await r.json().catch(() => ({}));
      // 付费已配 Stripe：200 pending → 跳 Stripe 收款页（不直接置 owned；所有权由 webhook 落库后下次进入刷新）
      if (r.status === 200 && d.status === "pending" && d.checkout_url) {
        setClaimMsg(L.checkoutRedirect);
        window.location.assign(d.checkout_url);
        return;
      }
      if (r.status === 201 || (r.status === 200 && d.status !== "pending")) {
        setOwned(true);
        setClaimMsg(d.alreadyOwned ? L.alreadyOwned : L.claimed);
      } else if (r.status === 202) {
        setClaimMsg(L.checkoutComing);
      } else if (r.status === 401) {
        setClaimMsg(L.loginToClaim);
      } else {
        setClaimMsg(L.claimFailed);
      }
    } catch (_e) {
      setClaimMsg(L.claimFailed);
    } finally {
      setClaiming(false);
    }
  }

  const s = state.strategy;
  // 指标经 strategyMetrics 从嵌套投影抽取（单一事实源，与 /backtest banner 同源）
  const metrics = strategyMetrics(s);
  // §0{oo}：<title> 与 og:title 同源（单一事实源，防口径漂移）
  const pageTitle = s ? `${s.strategy_name} — ${L.title}` : L.title;

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <Head>
        <title>{pageTitle}</title>
        {/* §0{oo}：社交爬虫不执行 JS——canonical/robots 须静态正确；OG 取 hydration 后的值（未加载时通用兜底，绝不 "undefined"） */}
        <meta name="robots" content="index, follow" />
        {id ? (
          <link rel="canonical" href={`https://weacond.com/strategies/${encodeURIComponent(id)}`} />
        ) : null}
        <meta property="og:title" content={pageTitle} />
        <meta property="og:description" content={L.metaDesc} />
        <meta property="og:type" content="website" />
        <meta name="twitter:card" content="summary" />
      </Head>
      <Navbar />
      <section className="pt-24 pb-16 px-4">
        <div className="max-w-3xl mx-auto">
          <Link href="/strategies" className="text-sm text-slate-500 hover:text-indigo-600">
            ← {L.back}
          </Link>

          {state.status === "loading" && (
            <p className="text-slate-500 mt-8">{L.loading}…</p>
          )}

          {state.status === "notfound" && (
            <div className="text-center py-16">
              <div className="text-5xl mb-4">🔍</div>
              <p className="text-slate-500 text-lg">{L.notfound}</p>
              <Link href="/strategies" className="inline-block mt-4 text-indigo-600 hover:underline">
                {L.back} →
              </Link>
            </div>
          )}

          {state.status === "ok" && s && (
            <div className="mt-6 bg-white rounded-xl p-8 shadow-sm border border-slate-100">
              <div className="flex items-start justify-between mb-2">
                <h1 className="text-2xl font-bold">{s.strategy_name || L.untitled}</h1>
                {s.price_cents && s.price_cents > 0 ? (
                  <span className="font-bold text-indigo-600">${(s.price_cents / 100).toFixed(2)}</span>
                ) : (
                  <span className="font-medium text-green-600">{L.free}</span>
                )}
              </div>
              <div className="flex gap-3 text-xs text-slate-500 mb-6">
                {s.category && <span className="px-2 py-0.5 rounded bg-slate-100">{s.category}</span>}
                {s.risk_level && <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-700">{L.risk}: {L.riskLabels[s.risk_level] || s.risk_level}</span>}
                {s.author && <span>@{s.author}</span>}
                <span>{s.sales_count || 0} {L.sold}</span>
              </div>

              {s.backtest ? (
                <div className="grid grid-cols-4 gap-2 text-center mb-6">
                  <Stat label={L.sharpe} value={metrics.sharpe} />
                  <Stat label={L.maxDD} value={metrics.maxDD} suffix="%" tone="red" />
                  <Stat label={L.winRate} value={metrics.winRate} suffix="%" />
                  <Stat label={L.trades} value={metrics.trades} />
                </div>
              ) : (
                <p className="text-sm text-slate-400 mb-6">{L.noBacktest}</p>
              )}

              {s.backtest?.integrityFingerprint && (
                <IntegrityBadge audit={s.backtest.audit} fp={s.backtest.integrityFingerprint} L={L} />
              )}

              {s.trust && <TrustPanel trust={s.trust} L={L} lang={lang} />}

              {s.explain && <TrustWhy explain={s.explain} L={L} lang={lang} id={id} />}

              <div className="mt-6 pt-6 border-t border-slate-100">
                <p className="text-xs text-slate-400 max-w-md mb-4">{L.disclaimer}</p>
                <div className="flex flex-wrap items-center gap-3">
                  {owned ? (
                    <Link
                      href="/strategies/owned"
                      className="inline-block bg-green-50 text-green-700 px-6 py-2.5 rounded-lg font-semibold hover:bg-green-100 transition-colors"
                    >
                      ✓ {L.owned}
                    </Link>
                  ) : s.price_cents && s.price_cents > 0 ? (
                    <button
                      onClick={handleClaim}
                      disabled={claiming}
                      className="inline-block bg-indigo-600 text-white px-6 py-2.5 rounded-lg font-semibold hover:bg-indigo-500 transition-colors disabled:opacity-50"
                    >
                      {claiming ? L.claiming : `${L.get} · $${(s.price_cents / 100).toFixed(2)}`}
                    </button>
                  ) : (
                    <button
                      onClick={handleClaim}
                      disabled={claiming}
                      className="inline-block bg-indigo-600 text-white px-6 py-2.5 rounded-lg font-semibold hover:bg-indigo-500 transition-colors disabled:opacity-50"
                    >
                      {claiming ? L.claiming : L.getFree}
                    </button>
                  )}
                  <Link
                    href={`/backtest?strategy=${encodeURIComponent(id)}`}
                    className="inline-block bg-slate-100 text-slate-700 px-6 py-2.5 rounded-lg font-semibold hover:bg-slate-200 transition-colors"
                  >
                    {L.tryInBacktest}
                  </Link>
                </div>
                {claimMsg && <p className="text-xs text-slate-500 mt-2">{claimMsg}</p>}
              </div>
            </div>
          )}
        </div>
      </section>
      <Footer />
    </div>
  );
}

function Stat({ label, value, suffix, tone }) {
  // 0 是合法指标值（如 Sharpe=0、winRate=0%），仅缺失值显示「—」——此前 0 也被吞成「—」，属误导
  const shown = value === null || value === undefined ? "—" : `${value}${suffix || ""}`;
  return (
    <div>
      <div className="text-xs text-slate-400">{label}</div>
      <div className={`font-bold text-sm ${tone === "red" ? "text-red-500" : "text-slate-800"}`}>{shown}</div>
    </div>
  );
}

// 完整性指纹展示：64 位哈希截为 前8…后6，便于一眼辨识（不损其可复现性）
function shortFp(h) {
  const s = String(h || "");
  return s.length > 16 ? `${s.slice(0, 8)}…${s.slice(-6)}` : s;
}

// 重量档三态完整性徽章：
//  - reproduced（审核员已重算且指纹一致）→ 绿「已审计 · 可复现」
//  - tampered（重算与存储指纹不符，标记待人审，非硬卡）→ 琥珀「⚠ 指纹不符」
//  - 无审计（仅携带指纹）→ 绿「可复现凭证」（默认，向后兼容旧策略）
function IntegrityBadge({ audit, fp, L }) {
  const status = audit && typeof audit === "object" ? audit.status : null;
  const tampered = status === "tampered";
  const reproduced = status === "reproduced";
  const box = tampered ? "bg-amber-50 border-amber-200" : "bg-emerald-50 border-emerald-100";
  const fg = tampered ? "text-amber-700" : "text-emerald-700";
  const title = reproduced ? L.integrityReproducedTitle : tampered ? L.integrityTamperedTitle : L.integrityTitle;
  const note = reproduced ? L.integrityReproduced : tampered ? L.integrityTampered : L.integrityNote;
  const icon = tampered ? "⚠️" : reproduced ? "✅" : "🔒";
  return (
    <div className={`mt-2 mb-6 rounded-lg p-3 border ${box}`}>
      <div className={`flex items-center gap-1.5 text-xs font-semibold ${fg} mb-1`}>
        <span>{icon}</span>
        <span>{title}</span>
      </div>
      <code className={`block text-xs font-mono ${fg} break-all`}>{L.integrityLabel}: {shortFp(fp)}</code>
      <p className={`mt-1 text-xs ${tampered ? "text-amber-600/80" : "text-emerald-600/80"}`}>{note}</p>
      {reproduced && typeof audit.auditor === "string" && audit.auditor ? (
        <p className="mt-0.5 text-xs text-emerald-600/60">{L.auditedBy} {audit.auditor}</p>
      ) : null}
    </div>
  );
}

// 信任层裁决展示（§8 护城河）：服务端 buildTrustVerdict 算好 band/score/flags/建议，
// 本组件只渲染——确定性结论 + 双语 flag/建议，客户端无需跑审计器。
// band → 全字面 Tailwind 类（JIT 不识别动态拼接，故逐档写死）：
//  high_trust=绿 / verify=琥珀 / caution=橙 / reject=红 / insufficient=灰。
const TRUST_BAND_META = {
  high_trust: { icon: "✅", box: "bg-emerald-50 border-emerald-200", fg: "text-emerald-700", sub: "text-emerald-600/80", labelKey: "trustHigh" },
  verify: { icon: "🔎", box: "bg-amber-50 border-amber-200", fg: "text-amber-700", sub: "text-amber-600/80", labelKey: "trustVerify" },
  caution: { icon: "⚠️", box: "bg-orange-50 border-orange-200", fg: "text-orange-700", sub: "text-orange-600/80", labelKey: "trustCaution" },
  reject: { icon: "⛔", box: "bg-red-50 border-red-200", fg: "text-red-700", sub: "text-red-600/80", labelKey: "trustReject" },
  insufficient: { icon: "➖", box: "bg-slate-50 border-slate-200", fg: "text-slate-600", sub: "text-slate-500/80", labelKey: "trustInsufficient" },
};
const FLAG_ICON = { bad: "⛔", warn: "⚠️", good: "✓", info: "ℹ️" };
const FLAG_TONE = { bad: "text-red-600", warn: "text-amber-600", good: "text-emerald-600", info: "text-slate-500" };

function TrustPanel({ trust, L, lang }) {
  const meta = TRUST_BAND_META[trust.band] || TRUST_BAND_META.insufficient;
  const flags = Array.isArray(trust.flags) ? trust.flags : [];
  const suggestions = Array.isArray(trust.suggestions) ? trust.suggestions : [];
  const pick = (bilingual) => (bilingual && (bilingual[lang] || bilingual.en || bilingual.zh)) || "";
  return (
    <div className={`mt-2 mb-6 rounded-lg p-4 border ${meta.box}`}>
      <div className={`flex items-center justify-between mb-2`}>
        <div className={`flex items-center gap-1.5 text-sm font-semibold ${meta.fg}`}>
          <span>{meta.icon}</span>
          <span>{L.trustTitle}</span>
          <span className="rounded px-1.5 py-0.5 text-xs bg-white/60">{L[meta.labelKey] || trust.band}</span>
        </div>
        {trust.score !== null && trust.score !== undefined && (
          <span className={`text-xs font-mono ${meta.fg}`}>{trust.score}/100 {L.trustScoreLabel}</span>
        )}
      </div>
      {flags.length > 0 && (
        <ul className={`space-y-1 mb-2`}>
          {flags.map((f, i) => (
            <li key={`${f.code}-${i}`} className={`flex items-start gap-1.5 text-xs ${FLAG_TONE[f.level] || "text-slate-500"}`}>
              <span className="shrink-0">{FLAG_ICON[f.level] || "•"}</span>
              <span>{pick(f) || f.code}</span>
            </li>
          ))}
        </ul>
      )}
      {suggestions.length > 0 && (
        <div className="border-t border-white/40 pt-2 mt-2">
          <p className={`text-xs font-semibold ${meta.fg} mb-1`}>{L.trustSuggestions}</p>
          <ul className="space-y-1">
            {suggestions.map((sug, i) => (
              <li key={i} className={`text-xs ${meta.sub}`}>· {pick(sug)}</li>
            ))}
          </ul>
        </div>
      )}
      <p className="mt-2 text-[11px] text-slate-400">{L.trustDisclaimer}</p>
    </div>
  );
}

// 信任层「为何可信/不可信」接地解释（§8 护城河可解释层）：渲染服务端 buildTrustExplanation 的
// 正向依据 / 疑点 + 喂给本地 AI 的接地上下文（可折叠）+ 跳 /ai 深入。纯展示，确定性结论来自服务端。
// deep-link：CTA 携 ?strategy=<id> 跳 /ai，/ai 抓该策略 explain 并用 buildStrategyAiQuestion 预填
// 接地问题——把护城河的「为何可信/不可信」真正交给本地模型作答（而非裸跳 /ai）。
// 全字面 Tailwind 类（JIT 不识别动态拼接）；无内容 → 不渲染（保持精简，与 trust 同口径）。
function TrustWhy({ explain, L, lang, id }) {
  const [open, setOpen] = useState(false);
  const [allOpen, setAllOpen] = useState(false);
  const pick = (bilingual) =>
    (bilingual && (bilingual[lang] || bilingual.en || bilingual.zh)) || "";
  const forFlags = Array.isArray(explain.reasonsFor) ? explain.reasonsFor : [];
  const againstFlags = Array.isArray(explain.reasonsAgainst) ? explain.reasonsAgainst : [];
  const summary = explain.summary ? pick(explain.summary) : "";
  // 续作⑦：全量发现明细（不截断）+ 等级配色（全字面 Tailwind，JIT 安全）
  const allFlags = Array.isArray(explain.allFlags) ? explain.allFlags : [];
  const counts = explain.counts && typeof explain.counts === "object" ? explain.counts : null;
  const capped = !!(counts && counts.capped);
  const flagColor = (level) =>
    level === "bad" ? "text-rose-700" : level === "warn" ? "text-amber-700" : level === "info" ? "text-slate-600" : "text-emerald-700";
  if (forFlags.length === 0 && againstFlags.length === 0 && !summary) return null;
  return (
    <div className="mt-2 mb-6 rounded-lg p-4 border border-slate-200 bg-white">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-700">
          <span>🧭</span>
          <span>{L.trustWhy}</span>
        </div>
        {explain.score !== null && explain.score !== undefined && (
          <span className="text-xs font-mono text-slate-500">{explain.score}/100</span>
        )}
      </div>
      {summary && <p className="text-xs text-slate-600 mb-2">{summary}</p>}
      {forFlags.length > 0 && (
        <div className="mb-2">
          <p className="text-xs font-semibold text-emerald-600 mb-1">✓ {L.trustFor}</p>
          <ul className="space-y-1">
            {forFlags.map((f, i) => (
              <li key={f.code + "-" + i} className="text-xs text-emerald-700">
                · {pick(f) || f.code}
              </li>
            ))}
          </ul>
        </div>
      )}
      {againstFlags.length > 0 && (
        <div className="mb-2">
          <p className="text-xs font-semibold text-amber-600 mb-1">⚠ {L.trustAgainst}</p>
          <ul className="space-y-1">
            {againstFlags.map((f, i) => (
              <li key={f.code + "-" + i} className="text-xs text-amber-700">
                · {pick(f) || f.code}
              </li>
            ))}
          </ul>
        </div>
      )}
      {/* 改进/观望建议：buildStrategySuggestions 恒 ≥1 条（含兜底「持续监控」），补全「为何可信→该观望什么」 */}
      {Array.isArray(explain.suggestions) && explain.suggestions.length > 0 && (
        <div className="mb-2">
          <p className="text-xs font-semibold text-slate-600 mb-1">🧩 {L.trustSuggestions}</p>
          <ul className="space-y-1">
            {explain.suggestions.map((s, i) => (
              <li key={i} className="text-xs text-slate-600">
                · {pick(s)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {capped && allFlags.length > 0 && (
        <div className="mb-2">
          <button type="button" onClick={() => setAllOpen(!allOpen)} className="text-xs text-slate-500 hover:text-slate-700">
            {allOpen ? "▾" : "▸"} {L.trustAllFindings} ({allFlags.length})
          </button>
          {allOpen && (
            <ul className="space-y-1 mt-1">
              {allFlags.map((f, i) => (
                <li key={f.code + "-" + i} className={`text-xs ${flagColor(f.level)}`}>
                  · {pick(f) || f.code}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {explain.context ? (
        <div className="mt-2 border-t border-slate-100 pt-2">
          <button
            type="button"
            onClick={() => setOpen(!open)}
            className="text-xs text-slate-500 hover:text-slate-700"
          >
            {open ? "▾" : "▸"} {L.trustFacts}
          </button>
          {open && (
            <pre className="mt-1 text-[11px] leading-relaxed text-slate-500 whitespace-pre-wrap bg-slate-50 p-2 rounded max-h-40 overflow-auto">
              {explain.context}
            </pre>
          )}
        </div>
      ) : null}
      <Link
        href={id ? `/ai?strategy=${encodeURIComponent(id)}` : "/ai"}
        className="inline-block mt-2 text-xs text-indigo-600 hover:underline"
      >
        {L.trustToAi} →
      </Link>
      <p className="mt-2 text-[11px] text-slate-400">{L.trustDisclaimer}</p>
    </div>
  );
}

const zh = {
  title: "策略详情",
  metaDesc: "策略详情：回测摘要、完整性审计、信任面板与获取方式。教育性参考，非投资建议。",
  back: "返回策略市场",
  loading: "加载",
  notfound: "未找到该策略（可能已下架或不存在）",
  untitled: "未命名策略",
  free: "免费",
  risk: "风险",
  riskLabels: { low: "低", medium: "中", high: "高", "very-high": "极高" },
  sold: "人购买",
  sharpe: "夏普",
  maxDD: "最大回撤",
  winRate: "胜率",
  trades: "交易笔数",
  noBacktest: "暂无回测数据",
  integrityTitle: "完整性指纹",
  integrityLabel: "SHA-256",
  integrityNote: "本策略回测携带此指纹；相同规范重算可复现同一指纹，防『展示 A、卖 B』。",
  integrityReproducedTitle: "已审计 · 可复现",
  integrityTamperedTitle: "指纹不符",
  integrityReproduced: "审核员已用相同规范重算，指纹一致——展示即配方，可复现。",
  integrityTampered: "审核员重算的指纹与存储值不符——已标记待人审，请谨慎。",
  auditedBy: "审计：",
  trustTitle: "可信度体检",
  trustScoreLabel: "分",
  trustSuggestions: "改进建议",
  trustDisclaimer: "本机确定性体检，教育性参考，非投资建议。",
  trustHigh: "高可信",
  trustVerify: "需核实",
  trustCaution: "需谨慎",
  trustReject: "低可信",
  trustInsufficient: "数据不足",
  trustWhy: "为什么可信/不可信",
  trustFor: "可信依据",
  trustAgainst: "需谨慎之处",
  trustFacts: "喂给本地 AI 的接地事实（点开）",
  trustAllFindings: "全部发现明细",
  trustToAi: "在本地 AI 中深入解释",
  disclaimer: "策略表现基于历史回测，不代表未来收益。使用前请充分理解风险。",
  tryInBacktest: "在回测中试用 →",
  owned: "已获取",
  get: "获取",
  getFree: "免费获取",
  claiming: "获取中…",
  claimed: "已获取该策略 ✓",
  alreadyOwned: "你已拥有该策略",
  checkoutComing: "支付功能即将上线，可先在回测中试用",
  checkoutRedirect: "正在跳转收款…",
  loginToClaim: "请先登录后获取",
  claimFailed: "获取失败，请重试",
};
const en = {
  title: "Strategy Detail",
  metaDesc: "Strategy details: backtest summary, integrity audit, trust panel and how to get it. Educational reference — not investment advice.",
  back: "Back to Marketplace",
  loading: "Loading",
  notfound: "Strategy not found (may be offlined or nonexistent)",
  untitled: "Untitled Strategy",
  free: "Free",
  risk: "Risk",
  riskLabels: { low: "Low", medium: "Medium", high: "High", "very-high": "Very high" },
  sold: "sold",
  sharpe: "Sharpe",
  maxDD: "Max DD",
  winRate: "Win",
  trades: "Trades",
  noBacktest: "No backtest data",
  integrityTitle: "Integrity fingerprint",
  integrityLabel: "SHA-256",
  integrityNote: "This strategy's backtest carries this fingerprint; the same spec reproduces it, guarding against 'show A, sell B'.",
  integrityReproducedTitle: "Audited · Reproducible",
  integrityTamperedTitle: "Fingerprint mismatch",
  integrityReproduced: "An auditor recomputed the same spec; fingerprints match — what's shown is the recipe, reproducible.",
  integrityTampered: "An auditor's recomputed fingerprint differs from the stored one — flagged for human review, use with caution.",
  auditedBy: "Audited by:",
  trustTitle: "Trust check",
  trustScoreLabel: "pts",
  trustSuggestions: "Suggestions",
  trustDisclaimer: "Local deterministic check; educational only, not investment advice.",
  trustHigh: "High trust",
  trustVerify: "Verify",
  trustCaution: "Caution",
  trustReject: "Low trust",
  trustInsufficient: "Insufficient data",
  trustWhy: "Why trust it / why not",
  trustFor: "In its favor",
  trustAgainst: "Proceed with caution",
  trustFacts: "Grounded facts we feed the local AI (toggle)",
  trustAllFindings: "All findings (full detail)",
  trustToAi: "Explain in depth on the local AI",
  disclaimer: "Strategy performance is based on historical backtests and does not guarantee future results. Understand risks before use.",
  tryInBacktest: "Try in Backtest →",
  owned: "Owned",
  get: "Get",
  getFree: "Get for Free",
  claiming: "Getting…",
  claimed: "You now own this strategy ✓",
  alreadyOwned: "You already own this strategy",
  checkoutComing: "Payment coming soon — try it in backtest first",
  checkoutRedirect: "Redirecting to payment…",
  loginToClaim: "Please sign in to get this strategy",
  claimFailed: "Could not get — please retry",
};