"use client";

import { useState, useEffect } from "react";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import { useLanguage } from "../contexts/LanguageContext";
import Head from "next/head";
import SeoHead from "../components/SeoHead.js";
import {
  loadLocalModel,
  localInferenceStream,
  cloudFallback,
  checkWebGPUSupport,
  getAvailableModels,
  MODEL_METADATA,
} from "../lib/ai";
import { recommendLocalModel, buildDeviceProfile, formatRecommendationBadge } from "../lib/modelRecommend.js";
import { parsePortfolioText, parsePortfolioCSV, analyzePortfolio, buildCoPilotPrompt, buildRebalancePlan } from "../lib/copilot";
import StructuredData from "../components/StructuredData";
import { webApplicationLd, faqLd, breadcrumbLd } from "../lib/jsonLd";

// /copilot 结构化数据 FAQ（本地隐私副驾驶；反幻觉 + 非投资建议）
const COPILLOT_FAQ = [
  {
    q: "Does my portfolio data leave my device?",
    a: "No. Weacond's co-pilot computes the diagnosis in your browser and runs the model on-device via WebGPU. Holdings and messages stay on your machine; only the model binary is downloaded. If your browser lacks WebGPU, it falls back to the cloud /api/ai.",
  },
  {
    q: "How does the co-pilot avoid making things up?",
    a: "All numbers come from a deterministic diagnosis computed in JavaScript (concentration, effective holdings, beta exposure, risk flags). The model is instructed to cite only those facts and to say 'not sure' instead of fabricating. It gives educational explanations, not personalized investment advice.",
  },
  {
    q: "How do I enter my holdings?",
    a: "Paste one holding per line as 'TICKER WEIGHT' (e.g. 'AAPL 30', optional third column is beta), or paste a JSON array. You can also load a small local model and ask questions about your book.",
  },
];


const MODELS = Object.entries(MODEL_METADATA).map(([id, m]) => ({
  id,
  name: m.name,
  size: m.size,
  ctx: m.context,
  best: m.best,
  license: m.license,
}));

const SUGGESTIONS = [
  { zh: "我的组合是否过于集中？", en: "Is my portfolio too concentrated?" },
  { zh: "解释一下等效资产数意味着什么", en: "Explain what effective number of holdings means" },
  { zh: "如何降低单一持仓风险", en: "How can I reduce single-name risk?" },
  { zh: "β 偏高说明什么", en: "What does a high beta exposure mean?" },
];

const EXAMPLE = "AAPL 30\nMSFT 25\nGLD 20\nBND 15\nQQQ 10";

export default function CopilotPage() {
  const { lang } = useLanguage();
  const L = lang === "en" ? en : zh;
  const [portfolioText, setPortfolioText] = useState("");
  const [diagnosis, setDiagnosis] = useState(null);
  const [selectedModel, setSelectedModel] = useState(null);
  const [recBadge, setRecBadge] = useState(""); // 设备推荐「为何/隐私」透明说明（手动选模型时清除）
  const [engine, setEngine] = useState(null);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState("idle");
  const [_progress, setProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState("");
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [webgpuSupported, setWebgpuSupported] = useState(null);
  // 云端聊天降级模式：无需本地模型即可进入对话（无 WebGPU / 模型加载失败的救援通道）。
  // 此前聊天 UI 只在 status==="ready"（本地模型加载成功）时出现，而文案承诺「无 WebGPU 自动走云端」——
  // 无 WebGPU 的用户永远困在模型选择页（死胡同），loadFailedHint 说的「下方云端降级」也并不存在。
  const [cloudChat, setCloudChat] = useState(false);
  const [extraModels, setExtraModels] = useState([]);
  const [showExtra, setShowExtra] = useState(false);
  const [loadingExtra, setLoadingExtra] = useState(false);

  useEffect(() => {
    const ok = checkWebGPUSupport();
    setWebgpuSupported(ok);
    if (ok === false) setCloudChat(true); // 无 WebGPU → 直接给云端聊天入口，不再困在模型选择
  }, []);

  // 设备感知默认模型（镜像 /ai，手册「不同硬件配置的本地模型推荐」）：用户未手选时按设备画像预置；
  // 绝不覆盖手选；不支持 WebGPU → 保持 null 走云端；ultra-light 的 0.5B 不在 UI 简写表 → 回退最小档。
  useEffect(() => {
    const profile = buildDeviceProfile(typeof navigator !== "undefined" ? navigator : {});
    const rec = recommendLocalModel(profile);
    // wave7：徽章随 lang 切换必须刷新——早退曾在 selectedModel 已预置时把徽章冻结在旧语言（EN 模式 CJK 泄漏根因）
    setRecBadge(formatRecommendationBadge(rec, lang));
    if (selectedModel) return; // 已手选 → 不覆盖模型预置
    if (rec.mode !== "local" || !rec.modelId) return; // 不支持本地 → 仅展示说明，不预置模型
    if (MODELS.some((m) => m.id === rec.modelId)) {
      setSelectedModel(rec.modelId);
    } else {
      setSelectedModel(MODELS[0] ? MODELS[0].id : null);
    }
  }, [selectedModel, lang]);

  const loadMoreModels = async () => {
    if (extraModels.length) {
      setShowExtra((v) => !v);
      return;
    }
    setLoadingExtra(true);
    try {
      const list = await getAvailableModels();
      setExtraModels(list.filter((m) => !MODELS.some((x) => x.id === m.id || x.name === m.name)));
      setShowExtra(true);
    } finally {
      setLoadingExtra(false);
    }
  };

  const loadModel = async (uiId) => {
    setRecBadge(""); // 用户手动选择 → 清除「设备推荐」说明
    setLoading(true);
    setStatus("loading");
    setSelectedModel(uiId);
    setProgress(0);
    setErrorMsg("");
    try {
      const { engine } = await loadLocalModel(uiId, (report) => setProgress(report.progressPercent || 0));
      setEngine(engine);
      setStatus("ready");
    } catch (e) {
      setEngine(null);
      setStatus("idle");
      setSelectedModel(null);
      setErrorMsg((e && e.message) || "Failed to load model");
      console.error("[copilot] loadModel failed:", e);
    } finally {
      setLoading(false);
    }
  };
  // 跑本地诊断（纯函数，瞬时、不联网）
  const runDiagnosis = () => {
    const holdings = parsePortfolioText(portfolioText);
    setDiagnosis(analyzePortfolio(holdings));
  };

  // 从本地收藏（watchlist）导入 ticker（等权；键 weacond_watchlist，与 /watchlist 同源）
  const loadFromWatchlist = () => {
    if (typeof window === "undefined") return;
    let tickers = [];
    try {
      const raw = window.localStorage.getItem("weacond_watchlist");
      const arr = raw ? JSON.parse(raw) : [];
      tickers = Array.isArray(arr) ? arr.map((x) => String(x).toUpperCase().trim()).filter(Boolean) : [];
    } catch {
      tickers = [];
    }
    if (!tickers.length) {
      setErrorMsg(L.noWatchlist);
      return;
    }
    setErrorMsg("");
    setStatus("idle");
    setPortfolioText(tickers.join("\n"));
  };

  // 从 CSV/JSON 文件导入：JSON 直入 textarea；CSV 转「TICKER 权重 [β]」行
  const onImportFile = async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const content = await file.text();
      const trimmed = content.trim();
      if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
        setPortfolioText(content); // JSON 数组/对象：parsePortfolioText 直接支持
      } else {
        const items = parsePortfolioCSV(content);
        if (!items.length) {
          setErrorMsg(L.importFailed);
          e.target.value = "";
          return;
        }
        const lines = items
          .map((it) =>
            [it.ticker, it.weight != null ? String(it.weight) : "", it.beta != null ? String(it.beta) : ""]
              .filter((x) => x !== "")
              .join(" "),
          )
          .join("\n");
        setPortfolioText(lines);
      }
      setErrorMsg("");
      setStatus("idle");
    } catch {
      setErrorMsg(L.importFailed);
    } finally {
      e.target.value = ""; // 允许重复导入同名文件
    }
  };

  // 发送：以当前持仓的诊断事实接地；有 engine 走本地流式，否则降级云端
  const sendMessage = async () => {
    const text = input.trim();
    if (!text || loading) return;
    const userMsg = { role: "user", content: text, time: new Date().toISOString() };
    const history = [...messages, userMsg];
    setMessages((m) => [...m, userMsg]);
    setInput("");
    setLoading(true);
    setMessages((m) => [...m, { role: "assistant", content: "", time: new Date().toISOString(), streaming: true }]);

    const updateLast = (patch) =>
      setMessages((m) => {
        const copy = [...m];
        copy[copy.length - 1] = { ...copy[copy.length - 1], ...patch };
        return copy;
      });

    try {
      // 接地：把诊断事实 + 反幻觉规则作为系统提示（grounded:false 避免 RAG 覆盖）
      const holdings = parsePortfolioText(portfolioText);
      const { system } = buildCoPilotPrompt(holdings, { lang });
      if (engine) {
        const msgs = [
          { role: "system", content: system },
          ...history.map((h) => ({ role: h.role, content: h.content })),
        ];
        let acc = "";
        for await (const token of localInferenceStream(engine, msgs, {
          maxTokens: 640,
          temperature: 0.7,
          grounded: false,
        })) {
          acc += token;
          updateLast({ content: acc });
        }
        updateLast({ content: acc || L.noOutput, streaming: false, model: "local" });
      } else {
        updateLast({ content: L.thinking });
        const { text: resp, simulated } = await cloudFallback(text, system);
        updateLast({ content: resp || L.noOutput, streaming: false, model: simulated ? "simulated" : "cloud" });
      }
    } catch (e) {
      updateLast({ content: L.error + " " + ((e && e.message) || ""), streaming: false });
    } finally {
      setLoading(false);
    }
  };

  const flagColor = (lvl) =>
    lvl === "good" ? "bg-green-50 border-green-200 text-green-800" : lvl === "warn" ? "bg-amber-50 border-amber-200 text-amber-800" : "bg-slate-50 border-slate-200 text-slate-700";
  // 续作⑥：把诊断的集中度转成可执行的「等权再平衡交易清单」（纯本地、PII-free、教育性）
  const rebalancePlan = diagnosis ? buildRebalancePlan(diagnosis) : null;

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <Head>
        <title>{L.title}</title>
        <meta name="description" content={L.subtitle} />
        <meta name="robots" content="index, follow" />
        <SeoHead title={L.title} description={L.subtitle} path="/copilot" />
      </Head>
      <Navbar />
      <StructuredData
        data={[
          webApplicationLd(),
          faqLd(COPILLOT_FAQ),
          breadcrumbLd([{ name: "Home", href: "/" }, { name: "Co-pilot", href: "/copilot" }]),
        ]}
      />
      <section className="pt-24 pb-16 px-4">
        <div className="max-w-3xl mx-auto">
          <h1 className="text-3xl font-bold mb-2">{L.title}</h1>
          <p className="text-slate-500 mb-6">{L.subtitle}</p>

          {/* 隐私 banner（核心卖点） */}
          <div className="mb-6 p-4 rounded-xl border bg-green-50 border-green-200 text-green-800 text-sm">
            🔒 {L.privacyHero}
          </div>

          {/* 持仓输入 */}
          <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 mb-6">
            <h3 className="font-semibold mb-3">{L.portfolioInput}</h3>
            <textarea
              value={portfolioText}
              onChange={(e) => setPortfolioText(e.target.value)}
              rows={6}
              spellCheck={false}
              placeholder={L.placeholder}
              aria-label={L.portfolioInput}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
            />
            <div className="flex flex-wrap gap-2 mt-3">
              <button
                onClick={runDiagnosis}
                className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-semibold hover:bg-indigo-500 transition-colors"
              >
                {L.runDiagnosis}
              </button>
              <button
                onClick={() => setPortfolioText(EXAMPLE)}
                className="px-3 py-2 text-sm text-indigo-600 hover:text-indigo-800"
              >
                {L.loadExample}
              </button>
              <button
                onClick={() => {
                  setPortfolioText("");
                  setDiagnosis(null);
                }}
                className="px-3 py-2 text-sm text-slate-400 hover:text-slate-600"
              >
                {L.clear}
              </button>
              <button onClick={loadFromWatchlist} className="px-3 py-2 text-sm text-emerald-600 hover:text-emerald-800">
                {L.loadWatchlist}
              </button>
              <label className="px-3 py-2 text-sm text-slate-600 hover:text-slate-800 cursor-pointer">
                {L.importFile}
                <input type="file" accept=".csv,.json,.txt,text/csv,application/json" onChange={onImportFile} className="hidden" />
              </label>
            </div>
            <p className="text-xs text-slate-400 mt-2">{L.formatHint}</p>
          </div>

          {/* 诊断结果（纯函数、本地、瞬时） */}
          {diagnosis && (
            <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 mb-6">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-semibold">{L.diagnosis}</h3>
                <span className="text-xs text-green-600 bg-green-50 px-2 py-0.5 rounded-full">
                  🔒 {L.computedLocally}
                </span>
              </div>
              {!diagnosis.ok ? (
                <p className="text-sm text-slate-400">{L.noHoldings}</p>
              ) : (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4 text-sm">
                    <div>
                      <div className="text-slate-400 text-xs">{L.holdings}</div>
                      <div className="font-semibold">{diagnosis.input.count}</div>
                    </div>
                    <div>
                      <div className="text-slate-400 text-xs">{L.effectiveAssets}</div>
                      <div className="font-semibold">≈ {diagnosis.concentration.effectiveAssets}</div>
                    </div>
                    <div>
                      <div className="text-slate-400 text-xs">{L.topHolding}</div>
                      <div className="font-semibold">{(diagnosis.concentration.topHoldingShare * 100).toFixed(1)}%</div>
                    </div>
                    <div>
                      <div className="text-slate-400 text-xs">{L.top3}</div>
                      <div className="font-semibold">{(diagnosis.concentration.top3Share * 100).toFixed(1)}%</div>
                    </div>
                  </div>
                  {diagnosis.exposure.available && (
                    <div className="text-sm mb-4">
                      <span className="text-slate-400">{L.betaExposure}: </span>
                      <span className="font-semibold">
                        β = {diagnosis.exposure.beta.toFixed(2)} ({diagnosis.exposure.band})
                      </span>
                    </div>
                  )}
                  {diagnosis.risk && diagnosis.risk.available && (
                    <div className="mb-4 p-3 rounded-lg bg-slate-50 border border-slate-200">
                      <div className="text-xs font-semibold text-slate-500 mb-2">{L.forwardRisk}</div>
                      <div className="grid grid-cols-3 gap-2 text-center">
                        <div>
                          <div className="text-slate-400 text-xs">1D 95% VaR</div>
                          <div className="font-semibold text-rose-600">{(diagnosis.risk.var95 * 100).toFixed(2)}%</div>
                        </div>
                        <div>
                          <div className="text-slate-400 text-xs">1D 95% CVaR</div>
                          <div className="font-semibold text-rose-600">{(diagnosis.risk.cvar95 * 100).toFixed(2)}%</div>
                        </div>
                        <div>
                          <div className="text-slate-400 text-xs">{L.fwdMdd}</div>
                          <div className="font-semibold text-rose-600">{(diagnosis.risk.mdd95 * 100).toFixed(1)}%</div>
                        </div>
                      </div>
                      <p className="text-[10px] text-slate-400 mt-2 leading-relaxed">{L.forwardRiskNote}</p>
                    </div>
                  )}
                  {diagnosis.flags.length > 0 && (
                    <div className="mb-4 space-y-2">
                      <div className="text-xs font-semibold text-slate-500">{L.flags}</div>
                      {diagnosis.flags.map((f, i) => (
                        <div key={i} className={`text-sm px-3 py-2 rounded-lg border ${flagColor(f.level)}`}>
                          {f[lang] || f.en}
                        </div>
                      ))}
                    </div>
                  )}
                  {diagnosis.suggestions.length > 0 && (
                    <div className="mb-4">
                      <div className="text-xs font-semibold text-slate-500 mb-1">{L.suggestions}</div>
                      <ul className="list-disc list-inside text-sm text-slate-600 space-y-1">
                        {diagnosis.suggestions.map((s, i) => (
                          <li key={i}>{s[lang] || s.en}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {rebalancePlan && rebalancePlan.available && (
                    <div className="mb-4">
                      <div className="flex items-center justify-between mb-2">
                        <div className="text-xs font-semibold text-slate-500">{L.rebalanceTitle}</div>
                        <span className="text-[10px] text-slate-400">
                          {L.rebalanceEffBefore} {rebalancePlan.concentrationBefore} → {rebalancePlan.concentrationAfter} · {L.rebalanceTurnover} {((rebalancePlan.turnover || 0) * 100).toFixed(1)}%
                        </span>
                      </div>
                      {rebalancePlan.activeTrades.length === 0 ? (
                        <p className="text-sm text-slate-500">{L.rebalanceNone}</p>
                      ) : (
                        <>
                          <div className="space-y-1">
                            {rebalancePlan.activeTrades.map((t, i) => (
                              <div
                                key={i}
                                className={`flex items-center justify-between text-sm px-3 py-1.5 rounded-lg border ${
                                  t.action === "buy" ? "bg-green-50 border-green-200 text-green-800" : "bg-rose-50 border-rose-200 text-rose-800"
                                }`}
                              >
                                <span className="font-medium">
                                  {t.action === "buy" ? L.rebalanceBuy : L.rebalanceSell} · {t.ticker}
                                </span>
                                <span className="font-mono text-xs">
                                  {(t.from * 100).toFixed(1)}% → {(t.to * 100).toFixed(1)}% ({t.delta > 0 ? "+" : ""}
                                  {(t.delta * 100).toFixed(1)}%)
                                </span>
                              </div>
                            ))}
                          </div>
                          <p className="text-[10px] text-slate-400 mt-2 leading-relaxed">{L.rebalanceNote}</p>
                        </>
                      )}
                    </div>
                  )}
                  <p className="text-[11px] text-amber-300/80 leading-relaxed">{L.disclaimer}</p>
                </>
              )}
            </div>
          )}

          {/* 本地 AI 聊天（接地于诊断事实）；cloudChat 降级模式无需本地模型 */}
          {status !== "ready" && !cloudChat ? (
            <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 mb-6">
              <h3 className="font-semibold mb-4">{L.selectModel}</h3>
              {recBadge && <p className="mt-0 text-xs text-slate-500 leading-relaxed">{recBadge}</p>}
              <div className="grid md:grid-cols-2 gap-4">
                {MODELS.map((m) => (
                  <button
                    key={m.id}
                    onClick={() => loadModel(m.id)}
                    disabled={loading}
                    className={`text-left p-4 rounded-lg border transition-all ${
                      selectedModel === m.id ? "border-indigo-500 bg-indigo-50" : "border-slate-200 hover:border-indigo-200"
                    }`}
                  >
                    <div className="font-semibold">{m.name}</div>
                    <div className="text-xs text-slate-400 mt-1">
                      {m.size} | {m.ctx} ctx | {m.license}
                    </div>
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={loadMoreModels}
                className="mt-3 text-sm text-indigo-600 hover:text-indigo-500 disabled:opacity-50"
              >
                {loadingExtra ? "…" : showExtra ? "− " + L.hideExtra : "+ " + L.moreModels}
              </button>
              {showExtra && extraModels.length > 0 && (
                <div className="mt-3">
                  <div className="text-xs text-slate-400 mb-2">{L.moreModelsHint}</div>
                  <div className="grid md:grid-cols-2 gap-2">
                    {extraModels.slice(0, 12).map((m) => (
                      <button
                        key={m.id}
                        onClick={() => loadModel(m.id)}
                        disabled={loading}
                        className="text-left p-3 rounded-lg border border-slate-200 hover:border-indigo-200 text-xs"
                      >
                        <div className="font-medium truncate">{m.name}</div>
                        <div className="text-slate-400 mt-0.5">
                          {m.sizeMb ? "≈" + Math.round(m.sizeMb / 1024) + "GB · " : ""}
                          {m.context ? m.context + " ctx" : "—"}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {errorMsg && (
                <div className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
                  ⚠️ {errorMsg}
                  <div className="mt-2 text-xs text-slate-500">{L.loadFailedHint}</div>
                  {/* 救援入口：加载失败后直接进云端对话（此前提示说「用云端降级发送」但没有输入框——假承诺） */}
                  <button
                    type="button"
                    onClick={() => {
                      setCloudChat(true);
                      setStatus("idle");
                      setEngine(null);
                      setMessages([]);
                    }}
                    className="mt-2 text-xs font-medium text-indigo-600 hover:underline"
                  >
                    {L.cloudChatResume}
                  </button>
                </div>
              )}
              {!webgpuSupported && <p className="mt-3 text-xs text-amber-600">{L.cloudModeHint}</p>}
            </div>
          ) : (

            <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100">
              <div className="flex items-center justify-between mb-4 pb-4 border-b">
                <div>
                  {cloudChat && !engine ? (
                    <>
                      <span className="font-semibold">☁️ {L.cloudChatTitle}</span>
                      <span className="ml-2 text-xs text-amber-600 bg-amber-50 px-2 py-0.5 rounded-full">{L.processedCloud}</span>
                    </>
                  ) : (
                    <>
                      <span className="font-semibold">{MODELS.find((m) => m.id === selectedModel)?.name}</span>
                      <span className="ml-2 text-xs text-green-600 bg-green-50 px-2 py-0.5 rounded-full">{L.localInference}</span>
                    </>
                  )}
                </div>
                {/* 纯云端且无 WebGPU：没有可切的本地模型，隐藏入口；其余情况可回模型选择 */}
                {!(cloudChat && !engine && webgpuSupported === false) && (
                  <button
                    onClick={() => {
                      setStatus("idle");
                      setSelectedModel(null);
                      setEngine(null);
                      setMessages([]);
                      setCloudChat(false);
                    }}
                    className="text-sm text-slate-400 hover:text-slate-600"
                  >
                    {L.switchModel}
                  </button>
                )}
              </div>
              <div className="space-y-4 min-h-[300px] max-h-[400px] overflow-y-auto mb-4">
                {messages.length === 0 && (
                  <div className="text-center text-slate-400 py-8">
                    <p className="mb-4">{L.askPrompt}</p>
                    <div className="grid grid-cols-1 gap-2">
                      {SUGGESTIONS.map((s, i) => (
                        <button
                          key={i}
                          onClick={() => setInput(lang === "en" ? s.en : s.zh)}
                          className="text-left text-sm px-3 py-2 bg-slate-50 rounded-lg hover:bg-indigo-50 transition-colors"
                        >
                          {lang === "en" ? s.en : s.zh}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {messages.map((m, i) => (
                  <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                    <div
                      className={`max-w-[80%] px-4 py-3 rounded-xl text-sm whitespace-pre-wrap ${
                        m.role === "user" ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-800"
                      }`}
                    >
                      {m.content}
                      {m.model === "local" && <div className="text-xs text-slate-400 mt-2">🔒 {L.processedLocally}</div>}
                      {m.model === "cloud" && <div className="text-xs text-amber-500 mt-2">☁️ {L.processedCloud}</div>}
                      {m.model === "simulated" && <div className="text-xs text-amber-600 mt-2">🤖 {L.processedSimulated}</div>}
                    </div>
                  </div>
                ))}
                {loading &&
                  messages[messages.length - 1] &&
                  messages[messages.length - 1].streaming &&
                  !messages[messages.length - 1].content && (
                    <div className="flex justify-start">
                      <div className="bg-slate-100 px-4 py-3 rounded-xl text-sm text-slate-400 animate-pulse">
                        {L.thinking}...
                      </div>
                    </div>
                  )}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && sendMessage()}
                  placeholder={L.inputPlaceholder}
                  className="flex-1 px-4 py-2.5 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
                />
                <button
                  onClick={sendMessage}
                  disabled={loading || !input.trim()}
                  className="px-5 py-2.5 bg-indigo-600 text-white rounded-lg font-semibold text-sm hover:bg-indigo-500 disabled:opacity-50 transition-colors"
                >
                  {L.send}
                </button>
              </div>
              <p className="text-xs text-slate-400 mt-2 text-center">
                {cloudChat && !engine ? "☁️ " + L.cloudModeHint : "🔒 " + L.privacyNote}
              </p>
            </div>
          )}
        </div>
      </section>
      <Footer />
    </div>
  );
}

const zh = {
  title: "本地持仓副驾驶",
  subtitle: "在浏览器本地跑风险诊断 + 接地的本地 LLM。你的持仓永不离开设备。教育用途，非投资建议。",
  privacyHero: "你的持仓、消息与诊断全部在本机计算，不上传服务器。仅模型二进制经 HTTPS 下载；无 WebGPU 时降级云端。",
  portfolioInput: "输入你的持仓（粘贴一行一只）",
  placeholder: "每行一只：TICKER 权重 [β]\n例如：\nAAPL 30\nMSFT 25\nGLD 20",
  runDiagnosis: "本地诊断",
  loadExample: "加载示例",
  clear: "清空",
  loadWatchlist: "从收藏导入",
  importFile: "导入 CSV/JSON",
  noWatchlist: "本地收藏为空，请先在 /watchlist 添加标的。",
  importFailed: "无法解析该文件，请用「ticker,权重[,β]」CSV 或持仓 JSON。",
  formatHint: "格式：每行「TICKER 权重」，第三列可选 β；也可直接粘贴 JSON 数组。权重不必为 100，会自动归一。",
  diagnosis: "诊断结果",
  computedLocally: "本地计算，未上传",
  noHoldings: "未识别到有效持仓，请检查格式。",
  holdings: "持仓数",
  effectiveAssets: "等效资产",
  topHolding: "最大单票",
  top3: "前三占比",
  betaExposure: "市场敞口",
  flags: "风险标记",
  suggestions: "可执行建议（教育性）",
  forwardRisk: "前向风险（σ 基模拟）",
  fwdMdd: "前向 95% MDD",
  forwardRiskNote: "基于组合 β 敞口 + 集中度估 σ 的前向模拟（教育性、非建议；非历史值）。",
  disclaimer: "以上为确定性计算的教育性解读，非个性化投资建议；结果因参数而异。",
  selectModel: "选择本地模型",
  moreModels: "更多模型（来自 web-llm 目录）",
  hideExtra: "收起更多模型",
  moreModelsHint: "以下为 web-llm 实时可用模型（按显存/上下文；体积较大者需更强 GPU）",
  loadFailedHint: "模型加载失败（可能是网络或显存不足）。可改选更小模型，或用下方按钮切换到云端对话。",
  cloudModeHint: "无 WebGPU：发送消息时将自动走云端 /api/ai（数据会上行服务端）。",
  cloudChatTitle: "云端对话（降级模式）",
  cloudChatResume: "改用云端对话 →",
  localInference: "本地运行",
  switchModel: "切换模型",
  askPrompt: "就你的组合提问，或选择以下建议：",
  inputPlaceholder: "输入你的问题...",
  send: "发送",
  thinking: "思考中",
  noOutput: "（模型未返回内容）",
  processedLocally: "本地处理，数据未上传",
  processedCloud: "云端处理（降级）",
  processedSimulated: "模拟响应（未接云端密钥，非真实 AI 推理）",
  error: "推理出错：",
  privacyNote: "所有推理在本地完成，持仓与策略参数不会上传到服务器",
  rebalanceTitle: "再平衡计划（等权目标）",
  rebalanceEffBefore: "等效资产(前→后)",
  rebalanceTurnover: "单边换手",
  rebalanceNone: "已接近等权，无需调仓。",
  rebalanceBuy: "加仓",
  rebalanceSell: "减仓",
  rebalanceNote: "等权是分散的起点而非最优解；教育性解读、非个性化投资建议。",
};
const en = {
  title: "Local Portfolio Co-pilot",
  subtitle:
    "On-device risk diagnosis + a grounded local LLM. Your holdings never leave your device. Educational, not investment advice.",
  privacyHero:
    "Your holdings, messages and diagnosis are computed on your machine and never uploaded. Only the model binary is downloaded over HTTPS; without WebGPU it falls back to the cloud.",
  portfolioInput: "Enter your holdings (one per line)",
  placeholder: "One holding per line: TICKER weight [β]\nFor example:\nAAPL 30\nMSFT 25\nGLD 20",
  runDiagnosis: "Diagnose locally",
  loadExample: "Load example",
  clear: "Clear",
  loadWatchlist: "Load watchlist",
  importFile: "Import CSV/JSON",
  noWatchlist: "Your local watchlist is empty — add tickers at /watchlist first.",
  importFailed: "Couldn't parse the file — use 'ticker,weight[,beta]' CSV or a holdings JSON.",
  formatHint:
    "Format: one 'TICKER weight' per line, optional β as the third column; or paste a JSON array. Weights need not sum to 100 — they are normalized.",
  diagnosis: "Diagnosis",
  computedLocally: "Computed locally, not uploaded",
  noHoldings: "No valid holdings detected — please check the format.",
  holdings: "Holdings",
  effectiveAssets: "Eff. assets",
  topHolding: "Top name",
  top3: "Top-3",
  betaExposure: "Market exposure",
  flags: "Risk flags",
  suggestions: "Actionable notes (educational)",
  forwardRisk: "Forward risk (σ-based simulation)",
  fwdMdd: "Fwd 95% MDD",
  forwardRiskNote: "Forward simulation from portfolio β + concentration; educational, not historical, not advice.",
  disclaimer:
    "The above is a deterministic, educational interpretation — not personalized investment advice. Results vary with inputs.",
  selectModel: "Select a local model",
  moreModels: "More models (from web-llm catalog)",
  hideExtra: "Hide extra models",
  moreModelsHint: "Live web-llm models (by VRAM/context; larger ones need a stronger GPU)",
  loadFailedHint:
    "Model failed to load (network or insufficient VRAM). Pick a smaller model, or switch to cloud chat with the button below.",
  cloudModeHint: "No WebGPU: messages will automatically use the cloud /api/ai (data is sent to the server).",
  cloudChatTitle: "Cloud chat (fallback mode)",
  cloudChatResume: "Use cloud chat instead →",
  localInference: "Local",
  switchModel: "Switch model",
  askPrompt: "Ask about your portfolio, or pick a suggestion:",
  inputPlaceholder: "Type your question...",
  send: "Send",
  thinking: "Thinking",
  noOutput: "(model returned no content)",
  processedLocally: "Processed locally, no upload",
  processedCloud: "Processed in cloud (fallback)",
  processedSimulated: "Simulated response (no cloud key — not a real AI answer)",
  error: "Inference error: ",
  privacyNote: "All inference runs locally. Holdings and strategy params never leave your device.",
  rebalanceTitle: "Rebalance plan (equal-weight target)",
  rebalanceEffBefore: "Eff. assets (before→after)",
  rebalanceTurnover: "Turnover (one-way)",
  rebalanceNone: "Already near equal weight — no trades needed.",
  rebalanceBuy: "Add",
  rebalanceSell: "Trim",
  rebalanceNote: "Equal weight is a diversification starting point, not an optimum; educational, not personalized advice.",
};

