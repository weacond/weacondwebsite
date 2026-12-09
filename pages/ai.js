"use client";

import { useState, useEffect } from "react";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import { useLanguage } from "../contexts/LanguageContext";
import Head from "next/head";
import { useRouter } from "next/router";
import SeoHead from "../components/SeoHead.js";
import { buildStrategyAiQuestion } from "../lib/marketplace.js";
import {
  loadLocalModel,
  localInferenceStream,
  cloudFallback,
  checkWebGPUSupport,
  getAvailableModels,
  MODEL_METADATA,
} from "../lib/ai";
import { recommendLocalModel, buildDeviceProfile, formatRecommendationBadge } from "../lib/modelRecommend.js";
import { buildGroundedSystemPrompt, appendSources, looksUncertain } from "../lib/aiRag";
import PrivacyProof from "../components/PrivacyProof";
import StructuredData from "../components/StructuredData";
import { webApplicationLd, faqLd } from "../lib/jsonLd";

// /ai 结构化数据 FAQ（本地 AI 隐私卖点；反幻觉：不夸大、不给投资建议保证）
const AI_FAQ = [
  {
    q: "本地 AI 会上传我的数据吗？",
    a: "不会。Weacond 的 AI 在浏览器 WebGPU 上本地推理，策略与数据不出设备，零云端推理成本；无 WebGPU 时才回退云端。",
  },
  {
    q: "本地 AI 需要什么硬件？",
    a: "支持 WebGPU 的浏览器 + 带 GPU 的电脑（如 Mac/Windows）；7B–14B 模型可在消费级显卡运行。",
  },
  {
    q: "本地 AI 的回答可靠吗？",
    a: "回答基于接地知识库，附参考来源与不确定警示；查不到会说「不知道」，严禁编造。仅供教育与参考，非投资建议。",
  },
];


// 模型元数据：单一数据源 lib/ai.js MODEL_METADATA（UI 简写 id 经 MODEL_MAP 解析为 web-llm 真实 id）
const MODELS = Object.entries(MODEL_METADATA).map(([id, m]) => ({
  id,
  name: m.name,
  size: m.size,
  ctx: m.context,
  best: m.best,
  bestEn: m.bestEn,
  license: m.license,
}));

const SUGGESTIONS = [
  { zh: "分析 NVDA 的卖Put策略是否合适", en: "Analyze if selling puts on NVDA is suitable" },
  { zh: "当前 VIX 水平下如何对冲尾部风险", en: "How to hedge tail risk at current VIX level" },
  { zh: "帮我解释夏普比率的计算过程", en: "Explain how Sharpe ratio is calculated" },
  { zh: "对比价值股和成长股在当前宏观环境下的表现", en: "Compare value vs growth in current macro" },
];

export default function AIPage() {
  const { lang } = useLanguage();
  const router = useRouter(); // deep-link ?strategy= 取数依赖 router.isReady/query（lint 波 codemod 误删致 /ai 整页 ReferenceError，波七修复）
  const L = lang === "en" ? en : zh;
  const [selectedModel, setSelectedModel] = useState(null);
  const [recBadge, setRecBadge] = useState(""); // 设备推荐「为何/隐私」透明说明（手动选模型时清除）
  const [engine, setEngine] = useState(null); // 已加载的 web-llm engine（本地推理用）
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState("idle"); // idle | loading | ready
  const [progress, setProgress] = useState(0); // 0-100 模型下载/加载进度
  const [errorMsg, setErrorMsg] = useState("");
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [webgpuSupported, setWebgpuSupported] = useState(null);
  // 云端聊天降级模式：无需本地模型即可进入对话（无 WebGPU / 模型加载失败的救援通道）。
  // 此前聊天 UI 只在 status==="ready"（本地模型加载成功）时出现，而 gpuNotSupported/loadFailedHint
  // 都承诺「走云端降级」——无 WebGPU 用户永远困在模型选择页（死胡同，与 /copilot 同 bug 类）。
  const [cloudChat, setCloudChat] = useState(false);
  // 更多模型：拉取 web-llm 真实模型目录（高级用户自选）
  const [extraModels, setExtraModels] = useState([]);
  const [showExtra, setShowExtra] = useState(false);
  const [loadingExtra, setLoadingExtra] = useState(false);
  // deep-link ?strategy=<id>：接地到某策略的本机审计（explain）——预填问句 + 横幅 + 注入发给模型的上下文
  const [strategyCtx, setStrategyCtx] = useState(null);
  const [strategyName, setStrategyName] = useState("");

  useEffect(() => {
    const ok = checkWebGPUSupport();
    setWebgpuSupported(ok);
    if (ok === false) setCloudChat(true); // 无 WebGPU → 直接给云端聊天入口，不再困在模型选择
  }, []);

  // 设备感知默认模型（手册「不同硬件配置的本地模型推荐，考虑 Windows/Mac」）：
  // 用户尚未手选时，按设备画像预置推荐模型；绝不覆盖手动选择；不支持 WebGPU → 保持 null 走云端兜底。
  // ultra-light 档的 DEFAULT_MODEL(0.5B) 不在 UI 简写表 MODELS → 回退 UI 最小档，保证下拉/展示能命中。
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

  // deep-link ?strategy=<id>（来自策略详情页「在本地 AI 中深入解释」）：抓该策略 explain → 预填接地问句 + 置横幅。
  // 旧静态/无审计策略 explain 缺失 → 不预填、不置横幅（graceful，默认流不变）；自定义 ?q= 优先于默认问句。
  useEffect(() => {
    if (!router.isReady) return;
    const sid = router.query.strategy;
    if (!sid) return;
    const customQ = typeof router.query.q === "string" ? router.query.q.trim() : "";
    let cancelled = false;
    fetch(`/api/strategies/${encodeURIComponent(sid)}`)
      .then((r) => (r.ok ? r.json() : {}))
      .then((d) => {
        if (cancelled) return;
        const strategy = d && d.strategy;
        const explain = strategy && strategy.explain;
        if (!explain) return; // 旧静态/无审计 → 不预填、不置横幅
        setStrategyCtx(explain);
        setStrategyName((strategy && strategy.strategy_name) || "");
        setInput(customQ || buildStrategyAiQuestion(explain, { lang }));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router.isReady, router.query.strategy]);

  // 首次展开：拉取 web-llm 真实可用模型列表（getAvailableModels，失败回退 MODEL_MAP）
  const loadMoreModels = async () => {
    if (extraModels.length) {
      setShowExtra((v) => !v);
      return;
    }
    setLoadingExtra(true);
    try {
      const list = await getAvailableModels();
      setExtraModels(
        list.filter((m) => !MODELS.some((x) => x.id === m.id || x.name === m.name)),
      );
      setShowExtra(true);
    } finally {
      setLoadingExtra(false);
    }
  };

  // 加载本地模型到 WebGPU（带进度；失败回退并提示用云端）
  const loadModel = async (uiId) => {
    setRecBadge(""); // 用户手动选择 → 清除「设备推荐」说明
    setLoading(true);
    setStatus("loading");
    setSelectedModel(uiId);
    setProgress(0);
    setErrorMsg("");
    try {
      const { engine } = await loadLocalModel(uiId, (report) => {
        setProgress(report.progressPercent || 0);
      });
      setEngine(engine);
      setStatus("ready");
    } catch (e) {
      setEngine(null);
      setStatus("idle");
      setSelectedModel(null);
      setErrorMsg((e && e.message) || "Failed to load model");
      console.error("[ai] loadModel failed:", e);
    } finally {
      setLoading(false);
    }
  };

  // 发送：有 engine 走本地流式推理；否则降级到云端 /api/ai
  const sendMessage = async () => {
    const text = input.trim();
    if (!text || loading) return;
    const userMsg = { role: "user", content: text, time: new Date().toISOString() };
    const history = [...messages, userMsg];
    setMessages((m) => [...m, userMsg]);
    setInput("");
    setLoading(true);
    // 追加一个占位 assistant 消息，随后流式填充
    setMessages((m) => [...m, { role: "assistant", content: "", time: new Date().toISOString(), streaming: true }]);

    const updateLast = (patch) =>
      setMessages((m) => {
        const copy = [...m];
        copy[copy.length - 1] = { ...copy[copy.length - 1], ...patch };
        return copy;
      });

    try {
      // 幻觉控制 + RAG 接地：检索站点知识库，构造严格系统提示 + 取来源（仅依上下文/查不到说不知道/不编造）
      const grounding = buildGroundedSystemPrompt(text, { lang });
      // deep-link 接地（续作⑤·最优）：把该策略的「审计系统提示」strategyCtx.system（已内嵌确定性
      // 审计事实 + 反幻觉指令）作为【系统提示】下发（本地+云端），问句进 user——把已确定的事实
      // 放进 system（模型视为权威约束）比拼进 user 消息更稳，且避免通用 RAG 与审计提示双重接地。
      // 来源仍来自对问句的 RAG（与 strategy 相关）。默认（无 strategyCtx）auditSystem 为空：
      // 本地 systemPrompt 为空 → 回退通用 RAG 系统提示、云端走 grounding.prompt、用户消息恒为纯问句，
      // 行为与既往完全一致（向后兼容）。
      const auditSystem =
        strategyCtx && typeof strategyCtx.system === "string" ? strategyCtx.system : "";
      if (engine) {
        const msgs = history.map((h, i) =>
          h.role === "user" && i === history.length - 1
            ? { role: "user", content: text }
            : { role: h.role, content: h.content },
        );
        let acc = "";
        for await (const token of localInferenceStream(engine, msgs, {
          maxTokens: 512,
          temperature: 0.7,
          query: text,
          lang,
          systemPrompt: auditSystem || undefined,
        })) {
          acc += token;
          updateLast({ content: acc });
        }
        const finalText = appendSources(acc || L.noOutput, grounding.sources, lang);
        updateLast({ content: finalText, streaming: false, model: "local", sources: grounding.sources, uncertain: looksUncertain(finalText) });
      } else {
        updateLast({ content: L.thinking });
        const { text: resp, simulated } = await cloudFallback(text, auditSystem || grounding.prompt);
        const finalText = appendSources(resp, grounding.sources, lang);
        updateLast({ content: finalText, streaming: false, model: simulated ? "simulated" : "cloud", sources: grounding.sources, uncertain: looksUncertain(finalText) });
      }
    } catch (e) {
      updateLast({ content: L.error + " " + ((e && e.message) || ""), streaming: false });
    } finally {
      setLoading(false);
    }
  };

  return (    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <Head>
        <title>{L.title}</title>
        <meta name="description" content={L.subtitle} />
        <meta name="robots" content="index, follow" />
        <SeoHead title={L.title} description={L.subtitle} path="/ai" />
      </Head>
      <Navbar />
      <StructuredData data={[webApplicationLd(), faqLd(AI_FAQ)]} />
      <section className="pt-24 pb-16 px-4">
        <div className="max-w-3xl mx-auto">
          <h1 className="text-3xl font-bold mb-2">{L.title}</h1>
          <p className="text-slate-500 mb-6">{L.subtitle}</p>
          <div className={`mb-6 p-4 rounded-xl border text-sm ${webgpuSupported ? "bg-green-50 border-green-200 text-green-800" : "bg-amber-50 border-amber-200 text-amber-800"}`}>
            {webgpuSupported ? L.gpuSupported : L.gpuNotSupported}
          </div>
          <PrivacyProof lang={lang} />
          {strategyCtx && (
            <div className="mb-4 flex items-center justify-between gap-2 p-3 rounded-lg border border-indigo-200 bg-indigo-50 text-sm text-indigo-800">
              <span>
                🧭 {L.analyzingStrategy}「{strategyName || "?"}」· {L.strategyScore}{" "}
                {strategyCtx.score != null ? strategyCtx.score : "—"}/100 · {L.groundedAudit}
              </span>
              <button
                type="button"
                onClick={() => {
                  setStrategyCtx(null);
                  setStrategyName("");
                }}
                className="shrink-0 text-xs text-indigo-500 hover:underline"
              >
                {L.clearStrategy}
              </button>
            </div>
          )}
          {/* 模型选择 / 本地聊天；cloudChat 降级模式无需本地模型（deep-link 预填问句在无 WebGPU 时也可见可用） */}
          {status !== "ready" && !cloudChat ? (
            <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 mb-6">
              <h3 className="font-semibold mb-4">{L.selectModel}</h3>
              {recBadge && <p className="mt-0 text-xs text-slate-500 leading-relaxed">{recBadge}</p>}
              <div className="grid md:grid-cols-2 gap-4">
                {MODELS.map((m) => (
                  <button key={m.id} onClick={() => loadModel(m.id)} disabled={loading}
                    className={`text-left p-4 rounded-lg border transition-all ${selectedModel === m.id ? "border-indigo-500 bg-indigo-50" : "border-slate-200 hover:border-indigo-200"}`}>
                    <div className="font-semibold">{m.name}</div>
                    <div className="text-xs text-slate-400 mt-1">{m.size} | {m.ctx} ctx | {lang === "en" ? (m.bestEn || m.best) : m.best} | {m.license}</div>
                    {loading && selectedModel === m.id && (
                      <div className="mt-2">
                        <div className="text-xs text-indigo-600">{L.loadingModel} {progress}%</div>
                        <div className="mt-1 h-1.5 bg-indigo-100 rounded-full overflow-hidden">
                          <div className="h-full bg-indigo-500 transition-all" style={{ width: `${progress}%` }} />
                        </div>
                      </div>
                    )}
                  </button>
                ))}
              </div>
              {/* 更多模型：高级用户拉取 web-llm 真实目录（getAvailableModels，失败回退） */}
              <button onClick={loadMoreModels} disabled={loadingExtra}
                className="mt-3 text-sm text-indigo-600 hover:text-indigo-500 disabled:opacity-50">
                {loadingExtra ? "…" : showExtra ? "− " + L.hideExtra : "+ " + L.moreModels}
              </button>
              {showExtra && extraModels.length > 0 && (
                <div className="mt-3">
                  <div className="text-xs text-slate-400 mb-2">{L.moreModelsHint}</div>
                  <div className="grid md:grid-cols-2 gap-2">
                    {extraModels.slice(0, 12).map((m) => (
                      <button key={m.id} onClick={() => loadModel(m.id)} disabled={loading}
                        className="text-left p-3 rounded-lg border border-slate-200 hover:border-indigo-200 text-xs">
                        <div className="font-medium truncate">{m.name}</div>
                        <div className="text-slate-400 mt-0.5">{m.sizeMb ? "≈" + Math.round(m.sizeMb / 1024) + "GB · " : ""}{m.context ? m.context + " ctx" : "—"}</div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {errorMsg && (
                <div className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
                  ⚠️ {errorMsg}
                  <div className="mt-2 text-xs text-slate-500">{L.loadFailedHint}</div>
                  {/* 救援入口：加载失败后直接进云端对话（此前提示说「下方用云端降级发送」但没有输入框——假承诺） */}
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
              {!webgpuSupported && (
                <p className="mt-3 text-xs text-amber-600">{L.cloudModeHint}</p>
              )}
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
                  <button onClick={() => { setStatus("idle"); setSelectedModel(null); setEngine(null); setMessages([]); setCloudChat(false); }}
                    className="text-sm text-slate-400 hover:text-slate-600">{L.switchModel}</button>
                )}
              </div>
              <div className="space-y-4 min-h-[300px] max-h-[400px] overflow-y-auto mb-4">
                {messages.length === 0 && (
                  <div className="text-center text-slate-400 py-8">
                    <p className="mb-4">{L.startConversation}</p>
                    <div className="grid grid-cols-1 gap-2">
                      {SUGGESTIONS.map((s, i) => (
                        <button key={i} onClick={() => setInput(lang === "en" ? s.en : s.zh)}
                          className="text-left text-sm px-3 py-2 bg-slate-50 rounded-lg hover:bg-indigo-50 transition-colors">
                          {lang === "en" ? s.en : s.zh}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {messages.map((m, i) => (
                  <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                    <div className={`max-w-[80%] px-4 py-3 rounded-xl text-sm whitespace-pre-wrap ${m.role === "user" ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-800"}`}>
                      {m.content}
                      {m.model === "local" && <div className="text-xs text-slate-400 mt-2">🔒 {L.processedLocally}</div>}
                      {m.model === "cloud" && <div className="text-xs text-amber-500 mt-2">☁️ {L.processedCloud}</div>}
                      {m.model === "simulated" && <div className="text-xs text-amber-600 mt-2">🤖 {L.processedSimulated}</div>}
                      {m.uncertain && <div className="text-xs text-amber-600 mt-2">⚠️ {L.uncertain}</div>}
                      {m.sources && m.sources.length > 0 && <div className="text-xs text-indigo-500 mt-1">📎 {L.sourcesLabel} {m.sources.map((s) => `[${s}]`).join(", ")}</div>}
                    </div>
                  </div>
                ))}
                {loading && messages[messages.length - 1] && messages[messages.length - 1].streaming && !messages[messages.length - 1].content && (
                  <div className="flex justify-start">
                    <div className="bg-slate-100 px-4 py-3 rounded-xl text-sm text-slate-400 animate-pulse">{L.thinking}...</div>
                  </div>
                )}
              </div>
              <div className="flex gap-2">
                <input type="text" value={input} onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && sendMessage()}
                  placeholder={L.inputPlaceholder}
                  className="flex-1 px-4 py-2.5 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500" />
                <button onClick={sendMessage} disabled={loading || !input.trim()}
                  className="px-5 py-2.5 bg-indigo-600 text-white rounded-lg font-semibold text-sm hover:bg-indigo-500 disabled:opacity-50 transition-colors">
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
  title: "本地 AI 助手",
  subtitle: "WebGPU 本地推理，交易数据永不离开你的设备",
  gpuSupported: "✓ WebGPU 可用 — 支持本地模型推理",
  gpuNotSupported: "⚠ 当前浏览器不支持 WebGPU — 将使用云端降级方案",
  selectModel: "选择模型",
  loadingModel: "加载模型",
  loadFailedHint: "模型加载失败（可能是网络或显存不足）。可改选更小模型，或用下方按钮切换到云端对话。",
  cloudModeHint: "无 WebGPU：发送消息时将自动走云端 /api/ai（数据会上行服务端）。",
  cloudChatTitle: "云端对话（降级模式）",
  cloudChatResume: "改用云端对话 →",
  localInference: "本地运行",
  switchModel: "切换模型",
  moreModels: "更多模型（来自 web-llm 目录）",
  moreModelsHint: "以下为 web-llm 实时可用模型（按显存/上下文；体积较大者需更强 GPU）",
  hideExtra: "收起更多模型",
  startConversation: "开始对话，或选择以下建议：",
  inputPlaceholder: "输入你的问题...",
  send: "发送",
  thinking: "思考中",
  noOutput: "（模型未返回内容）",
  processedLocally: "本地处理，数据未上传",
  processedCloud: "云端处理（降级）",
  processedSimulated: "模拟响应（未接云端密钥，非真实 AI 推理）",
  error: "推理出错：",
  privacyNote: "所有推理在本地完成，交易数据和策略参数不会上传到服务器",
  uncertain: "模型表示不确定或信息不足，请自行核实",
  sourcesLabel: "参考来源",
  analyzingStrategy: "正在分析策略",
  strategyScore: "可信度",
  groundedAudit: "接地于本机确定性审计",
  clearStrategy: "清除",
};
const en = {
  title: "Local AI Assistant",
  subtitle: "WebGPU local inference — your trading data never leaves your device",
  gpuSupported: "✓ WebGPU available — local model inference supported",
  gpuNotSupported: "⚠ WebGPU not supported — cloud fallback will be used",
  selectModel: "Select Model",
  loadingModel: "Loading model",
  loadFailedHint: "Model failed to load (network or insufficient VRAM). Pick a smaller model, or switch to cloud chat with the button below.",
  cloudModeHint: "No WebGPU: messages will automatically use the cloud /api/ai (data is sent to the server).",
  cloudChatTitle: "Cloud chat (fallback mode)",
  cloudChatResume: "Use cloud chat instead →",
  localInference: "Local",
  switchModel: "Switch model",
  moreModels: "More models (from web-llm catalog)",
  moreModelsHint: "Live web-llm models (by VRAM/context; larger ones need a stronger GPU)",
  hideExtra: "Hide extra models",
  startConversation: "Start a conversation, or pick a suggestion:",
  inputPlaceholder: "Type your question...",
  send: "Send",
  thinking: "Thinking",
  noOutput: "(model returned no content)",
  processedLocally: "Processed locally, no upload",
  processedCloud: "Processed in cloud (fallback)",
  processedSimulated: "Simulated response (no cloud key — not a real AI answer)",
  error: "Inference error: ",
  privacyNote: "All inference runs locally. Trading data and strategy params never leave your device.",
  uncertain: "The model is unsure or data is insufficient — please verify",
  sourcesLabel: "Sources",
  analyzingStrategy: "Analyzing strategy",
  strategyScore: "Trust",
  groundedAudit: "grounded in on-device audit",
  clearStrategy: "Clear",
};
