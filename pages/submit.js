"use client";

// pages/submit.js — 创作者策略投稿表单（手册 §8 创作者生态：把"投稿"从口述变可执行）
//
// 纯客户端表单：收集 名称/分类/风险等级/假设清单/回测摘要/描述 → POST /api/marketplace。
// 服务端经 resolveEmail 归属（cookie 里的 Supabase token）；未登录 → 401 → 引导登录。
// SSR 安全：useState 初始值恒为常量（空串/0），服务端/客户端一致 → 无 hydration mismatch；
// 校验逻辑在 lib/marketplace.js（buildStrategySubmission，已单测），本组件只负责采集与展示。
import { useState } from "react";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import { useLanguage } from "../contexts/LanguageContext";
import Head from "next/head";
import SeoHead from "../components/SeoHead.js";
import Link from "next/link";
import { RISK_LEVELS, attachIntegrityFingerprint } from "../lib/marketplace.js";
import { STRATEGY_REGISTRY } from "../lib/backtest.js";
import MySubmissions from "../components/MySubmissions";

// 422 机器码 → 人类文案（与 lib/marketplace.js buildStrategySubmission 的 error 对齐）
const ERR_MSG = {
  zh: {
    missing_name: "请填写策略名称",
    name_too_long: "名称过长（≤ 120 字）",
    missing_category: "请填写分类",
    category_too_long: "分类过长（≤ 40 字）",
    invalid_riskLevel: "请选择风险等级",
    missing_assumptions: "请至少列出 1 条回测假设（佣金/滑点/流动性等）",
    missing_backtest_sample: "请填写回测样本数（≥ 1 笔）",
    unauthorized: "请先登录后再投稿（策略需归属你的账号）",
  },
  en: {
    missing_name: "Please provide a strategy name",
    name_too_long: "Name too long (≤ 120 chars)",
    missing_category: "Please provide a category",
    category_too_long: "Category too long (≤ 40 chars)",
    invalid_riskLevel: "Please select a risk level",
    missing_assumptions: "List at least one backtest assumption (commission/slippage/liquidity)",
    missing_backtest_sample: "Provide backtest sample size (≥ 1 trade)",
    unauthorized: "Please sign in first (a strategy must be attributed to your account)",
  },
};

export default function SubmitPage() {
  const { lang } = useLanguage();
  const L = lang === "en" ? en : zh;

  // 常量初值（SSR/客户端一致）
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [riskLevel, setRiskLevel] = useState("medium");
  const [assumptionsText, setAssumptionsText] = useState("");
  const [sharpe, setSharpe] = useState("");
  const [maxDD, setMaxDD] = useState("");
  const [winRate, setWinRate] = useState("");
  const [trades, setTrades] = useState("");
  const [description, setDescription] = useState("");

  // §8 可选执行模型：基于内置策略 + 参数（让投稿可被 /backtest 重跑）。"" = 纯文本投稿（向后兼容）。
  const [baseStrategy, setBaseStrategy] = useState("");
  const [baseParams, setBaseParams] = useState({});

  const [status, setStatus] = useState("idle"); // idle | submitting | ok | err | auth
  const [msg, setMsg] = useState("");
  const [refresh, setRefresh] = useState(0); // 每次成功投稿 +1 → 触发「我的投稿」重新拉取

  async function onSubmit(e) {
    e.preventDefault();
    setStatus("submitting");
    setMsg("");

    // 假设清单：按行拆分、去空白
    const assumptions = assumptionsText
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);

    // 回测摘要：仅带有限数字
    const num = (v) => (v === "" ? null : Number(v));
    const backtest = {};
    for (const [k, v] of [["sharpe", sharpe], ["maxDD", maxDD], ["winRate", winRate], ["trades", trades]]) {
      const n = num(v);
      if (n !== null && Number.isFinite(n)) backtest[k] = n;
    }

    let payload = {
      name,
      category,
      riskLevel,
      assumptions,
      backtest,
      description: description.trim(),
    };
    // 可选执行模型：选了「基于内置策略」→ 附可执行规范（服务端 buildStrategySubmission 校验/夹紧到注册表）
    if (baseStrategy) payload.executable = { strategyKey: baseStrategy, params: baseParams };

    // §8 完整性指纹：选了内置策略 → 提交前跑一次 /api/backtest 取权威 SHA-256，并入 payload
    // （防「展示 A、卖 B」篡改；审计器可用同一 executable 重算比对）。best-effort：取指纹失败
    // （限流/网络）不阻断投稿；attachIntegrityFingerprint 仅在指纹合法时并入（单一事实源，绝不夹带脏指纹）。
    if (baseStrategy) {
      try {
        const btRes = await fetch("/api/backtest", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ strategy: baseStrategy, params: baseParams }),
        });
        payload = attachIntegrityFingerprint(payload, await btRes.json().catch(() => ({})));
      } catch (_e) {
        /* 取指纹失败 → 仍投稿，仅不带指纹 */
      }
    }

    try {
      const r = await fetch("/api/marketplace", {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "include", // 带 cookie → 服务端 resolveEmail 取真实归属
        body: JSON.stringify(payload),
      });
      const data = await r.json().catch(() => ({}));

      if (r.status === 202) {
        setStatus("ok");
        setMsg(data.status === "pending" ? L.pending : L.ok);
        // 成功清空表单
        setName("");
        setCategory("");
        setAssumptionsText("");
        setSharpe("");
        setMaxDD("");
        setWinRate("");
        setTrades("");
        setDescription("");
        setBaseStrategy("");
        setBaseParams({});
        setRefresh((n) => n + 1); // 投稿成功 → 刷新「我的投稿」
        return;
      }

      if (r.status === 401) {
        setStatus("auth");
        setMsg(L.auth);
        return;
      }
      if (r.status === 429) {
        setStatus("err");
        setMsg(L.tooFast);
        return;
      }
      // 422 等：按机器码给人类文案
      setStatus("err");
      setMsg((ERR_MSG[lang] && ERR_MSG[lang][data.error]) || L.genericErr);
    } catch (_e) {
      setStatus("err");
      setMsg(L.networkErr);
    }
  }

  const inputCls =
    "w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200";
  const labelCls = "block text-xs font-medium text-slate-500 mb-1";

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <Head>
        <title>{L.title}</title>
        <meta name="description" content={L.subtitle} />
        <meta name="robots" content="index, follow" />
        <SeoHead title={L.title} description={L.subtitle} path="/submit" />

      </Head>
      <Navbar />
      <section className="pt-24 pb-16 px-4">
        <div className="max-w-2xl mx-auto">
          <h1 className="text-3xl font-bold mb-2">{L.title}</h1>
          <p className="text-slate-500 mb-8">{L.subtitle}</p>

          <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100">
            <form onSubmit={onSubmit} className="space-y-4">
              <div>
                <label className={labelCls} htmlFor="sub-name">{L.name}</label>
                <input id="sub-name" className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder={L.namePh} />
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className={labelCls} htmlFor="sub-category">{L.category}</label>
                  <input id="sub-category" className={inputCls} value={category} onChange={(e) => setCategory(e.target.value)} placeholder={L.categoryPh} />
                </div>
                <div>
                  <label className={labelCls} htmlFor="sub-risk">{L.riskLevel}</label>
                  <select id="sub-risk" className={inputCls} value={riskLevel} onChange={(e) => setRiskLevel(e.target.value)}>
                    {RISK_LEVELS.map((lv) => (
                      <option key={lv} value={lv}>{L.riskLabels[lv] || lv}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className={labelCls} htmlFor="sub-assumptions">{L.assumptions}</label>
                <textarea
                  id="sub-assumptions"
                  className={inputCls}
                  rows={3}
                  value={assumptionsText}
                  onChange={(e) => setAssumptionsText(e.target.value)}
                  placeholder={L.assumptionsPh}
                />
              </div>

              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-2">{L.backtestTitle}</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className={labelCls} htmlFor="sub-sharpe">{L.sharpe}</label>
                    <input id="sub-sharpe" type="number" step="0.01" className={inputCls} value={sharpe} onChange={(e) => setSharpe(e.target.value)} />
                  </div>
                  <div>
                    <label className={labelCls} htmlFor="sub-maxdd">{L.maxDD}</label>
                    <input id="sub-maxdd" type="number" step="0.1" className={inputCls} value={maxDD} onChange={(e) => setMaxDD(e.target.value)} />
                  </div>
                  <div>
                    <label className={labelCls} htmlFor="sub-winrate">{L.winRate}</label>
                    <input id="sub-winrate" type="number" step="0.1" className={inputCls} value={winRate} onChange={(e) => setWinRate(e.target.value)} />
                  </div>
                  <div>
                    <label className={labelCls} htmlFor="sub-trades">{L.trades}</label>
                    <input id="sub-trades" type="number" min="1" className={inputCls} value={trades} onChange={(e) => setTrades(e.target.value)} />
                  </div>
                </div>
              </div>

              {/* §8 可选执行模型：基于内置策略 + 参数（让投稿可被 /backtest 重跑）；不选则纯文本投稿（向后兼容） */}
              <div className="border-t border-slate-100 pt-4">
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-2">{L.baseTitle}</div>
                <select
                  id="sub-base"
                  aria-label={L.baseTitle}
                  className={inputCls}
                  value={baseStrategy}
                  onChange={(e) => {
                    const key = e.target.value;
                    setBaseStrategy(key);
                    // 选内置策略 → 参数默认填该策略注册表默认值（空选 → 清空）
                    const def = {};
                    if (key && STRATEGY_REGISTRY[key]?.params) {
                      STRATEGY_REGISTRY[key].params.forEach((p) => (def[p.key] = p.default));
                    }
                    setBaseParams(def);
                  }}
                >
                  <option value="">{L.baseNone}</option>
                  {Object.entries(STRATEGY_REGISTRY).map(([key, def]) => (
                    <option key={key} value={key}>{lang === "en" ? def.nameEn : def.name}</option>
                  ))}
                </select>
                {baseStrategy && STRATEGY_REGISTRY[baseStrategy]?.params?.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-3">
                    {STRATEGY_REGISTRY[baseStrategy].params.map((p) => (
                      <div key={p.key}>
                        <label className={labelCls} htmlFor={`sub-base-${p.key}`}>{lang === "en" ? p.labelEn : p.label}</label>
                        <input
                          id={`sub-base-${p.key}`}
                          type="number"
                          min={p.min}
                          max={p.max}
                          step={p.step || 1}
                          className={inputCls}
                          value={baseParams[p.key] ?? p.default}
                          onChange={(e) => setBaseParams((prev) => ({ ...prev, [p.key]: Number(e.target.value) }))}
                        />
                      </div>
                    ))}
                  </div>
                )}
                <p className="text-xs text-slate-400 mt-2">{L.baseHint}</p>
                {baseStrategy && (
                  <p className="text-xs text-emerald-600/80 mt-1">🔒 {L.fpNote}</p>
                )}
              </div>

              <div>
                <label className={labelCls} htmlFor="sub-desc">{L.description}</label>
                <textarea id="sub-desc" className={inputCls} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder={L.descPh} />
              </div>

              <button
                type="submit"
                disabled={status === "submitting"}
                className="w-full bg-indigo-600 text-white px-6 py-2.5 rounded-lg font-semibold hover:bg-indigo-500 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {status === "submitting" ? L.submitting : L.submit}
              </button>

              {status !== "idle" && status !== "submitting" && (
                <div
                  className={`rounded-lg p-3 text-sm ${
                    status === "ok"
                      ? "bg-emerald-50 text-emerald-700"
                      : status === "auth"
                      ? "bg-amber-50 text-amber-700"
                      : "bg-red-50 text-red-700"
                  }`}
                >
                  <div>{msg}</div>
                  {status === "auth" && (
                    <Link href="/login" className="inline-block mt-2 font-semibold underline">{L.goLogin} →</Link>
                  )}
                </div>
              )}
            </form>

            <p className="mt-4 text-xs text-slate-400">{L.disclaimer}</p>

            <MySubmissions lang={lang} trigger={refresh} />
          </div>
        </div>
      </section>
      <Footer />
    </div>
  );
}

const zh = {
  title: "投稿策略",
  subtitle: "把你的量化策略提交审核。通过后在策略市场分发，按订阅分润。平台审核 + 回测验证 + 风险披露。",
  name: "策略名称",
  namePh: "例如：双均线趋势跟踪",
  category: "分类",
  categoryPh: "例如：趋势 / 期权 / 轮动",
  riskLevel: "风险等级",
  riskLabels: { low: "低", medium: "中", high: "高", "very-high": "极高" },
  assumptions: "回测假设（每行一条）",
  assumptionsPh: "佣金 $1/手\n滑点 0.1%\n样本区间 2018-01 至 2024-12",
  backtestTitle: "回测摘要",
  sharpe: "夏普",
  maxDD: "最大回撤 %",
  winRate: "胜率 %",
  trades: "交易笔数",
  description: "描述（可选）",
  descPh: "策略思路、适用行情、注意事项…",
  baseTitle: "基于内置策略（可选）",
  baseNone: "不基于内置策略（纯文本投稿）",
  baseHint: "选内置策略并调参，审核通过后可在回测页一键复现；不选则为纯文本投稿。",
  fpNote: "提交时自动生成可复现指纹，防「展示 A、卖 B」篡改。",
  submit: "提交审核",
  submitting: "提交中…",
  ok: "已收到！你的策略已进入审核队列，通过后会上架。",
  pending: "已收到！相似度较高，将进入人工复核，通过后上架。",
  auth: "需先登录（策略须归属你的账号）。",
  goLogin: "去登录",
  tooFast: "提交太频繁，请稍候再试。",
  genericErr: "提交失败，请检查表单后重试。",
  networkErr: "网络错误，请检查连接后重试。",
  disclaimer: "策略表现基于历史回测，不代表未来收益。投稿即表示你同意平台的审核与分润规则。",
};
const en = {
  title: "Submit a Strategy",
  subtitle: "Submit your quant strategy for review. Once approved, it's distributed in the marketplace with revenue share.",
  name: "Strategy name",
  namePh: "e.g. Dual-Moving-Average Trend Following",
  category: "Category",
  categoryPh: "e.g. Trend / Options / Rotation",
  riskLevel: "Risk level",
  riskLabels: { low: "Low", medium: "Medium", high: "High", "very-high": "Very high" },
  assumptions: "Backtest assumptions (one per line)",
  assumptionsPh: "Commission $1/lot\nSlippage 0.1%\nSample 2018-01 to 2024-12",
  backtestTitle: "Backtest summary",
  sharpe: "Sharpe",
  maxDD: "Max DD %",
  winRate: "Win %",
  trades: "Trades",
  description: "Description (optional)",
  descPh: "Idea, suitable markets, caveats…",
  baseTitle: "Base on a built-in strategy (optional)",
  baseNone: "None (text-only submission)",
  baseHint: "Pick a built-in strategy and tune params so it can be reproduced in the backtest lab after approval. Skip for a text-only submission.",
  fpNote: "A reproducibility fingerprint is auto-generated on submit (guards against 'show A, sell B' tampering).",
  submit: "Submit for review",
  submitting: "Submitting…",
  ok: "Received! Your strategy is in the review queue and will be listed once approved.",
  pending: "Received! High similarity detected; it will go to human review before listing.",
  auth: "Please sign in first (a strategy must be attributed to your account).",
  goLogin: "Sign in",
  tooFast: "Submitting too fast, please try again shortly.",
  genericErr: "Submission failed. Please check the form and retry.",
  networkErr: "Network error. Please check your connection and retry.",
  disclaimer: "Strategy performance is based on historical backtests and does not guarantee future results. By submitting you agree to the platform's review and revenue-share rules.",
};
