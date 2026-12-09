"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/router";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import { useLanguage } from "../contexts/LanguageContext";
import Head from "next/head";
import SeoHead from "../components/SeoHead";
import FaqLd from "../components/FaqLd";
import FaqSection from "../components/FaqSection";
import StructuredData from "../components/StructuredData";
import { howToLd, breadcrumbLd } from "../lib/jsonLd";
import Link from "next/link";
import {
  buildDemoLedger,
  normalizeLedgerEntry,
  verifyLedgerEntry,
  summarizeLedger,
  specFromCandlesMeta,
  LEDGER_STATUS,
} from "../lib/publicLedger";
import { runFullBacktest } from "../lib/marketdata";

// /verify — 公开验证台账：指纹链的「不可证伪权威」出口。
// 蓝图原话：「建立『不可证伪』的权威：尽早自动化积累公开的实盘/回测记录。」
// ① 演示台账 — buildDemoLedger + runFullBacktest 现场实算（确定性种子模拟数据），
//    每条强制 demo:true，绝不伪装真实业绩；指纹可被任何人本地重算复现。
// ② 粘贴重验 — 粘贴 {spec, fingerprint} 全量或紧凑窗口元数据，三态验证，无需后端。
// ③ 诚实边界 — 指纹覆盖 策略/参数/归一配置/数据窗口身份{n,start,end}；
//    不覆盖窗口内中间 K 线数值。披露全部上页，绝不夸大。

const DEMO_CONFIG = { initialCapital: 100000, commission: 0.001, slippage: 0.0005, maxPositionPct: 0.25, direction: "long" };

// 4 个已注册策略 × 4 个确定性预设（种子 LCG，可复现）。
const DEMO_SPECS = [
  { id: "ma-spy", title: "MA Cross · SPY 2023", strategy: "ma_cross", params: { fast: 10, slow: 30 }, config: DEMO_CONFIG, preset: "SPY_2023" },
  { id: "rsi-btc", title: "RSI · BTC 2022", strategy: "rsi", params: { period: 14, oversold: 30, overbought: 70 }, config: DEMO_CONFIG, preset: "BTC_2022" },
  { id: "macd-ndx", title: "MACD Cross · NDX 2021", strategy: "macd_cross", params: { fast: 12, slow: 26, signalPeriod: 9 }, config: DEMO_CONFIG, preset: "NDX_2021" },
  { id: "breakout-vix", title: "Breakout · VIX 2020", strategy: "breakout", params: { period: 20 }, config: DEMO_CONFIG, preset: "VIX_2020" },
];

// runner：生产 seam——注入 runFullBacktest。spec.config 必须用 effectiveConfig
// （指纹实际覆盖的归一后配置），spec.candles 用 rawCandles（同一引用→重验一致）。
function demoRunner(s) {
  const r = runFullBacktest({ strategy: s.strategy, params: s.params, config: s.config, preset: s.preset });
  return {
    fingerprint: r.fingerprint,
    metrics: r.metrics,
    spec: { strategy: s.strategy, params: s.params, config: r.effectiveConfig, candles: r.rawCandles },
  };
}

function badge(status, L) {
  if (status === LEDGER_STATUS.VERIFIED) return { text: L.statusVerified, cls: "bg-green-100 text-green-800" };
  if (status === LEDGER_STATUS.MISMATCH) return { text: L.statusMismatch, cls: "bg-red-100 text-red-800" };
  if (status === LEDGER_STATUS.UNDETERMINED) return { text: L.statusUndetermined, cls: "bg-amber-100 text-amber-800" };
  return { text: L.statusInvalid, cls: "bg-slate-200 text-slate-700" };
}

function fmtPct(v) { return Number.isFinite(v) ? `${v > 0 ? "+" : ""}${v.toFixed(2)}%` : "—"; }
function fmtNum(v) { return Number.isFinite(v) ? v.toFixed(2) : "—"; }
export default function VerifyPage() {
  const { lang } = useLanguage();
  const L = lang === "en" ? en : zh;

  const [ledger, setLedger] = useState(null);
  const [summary, setSummary] = useState(null);
  const [pasteText, setPasteText] = useState("");
  const [result, setResult] = useState(null);
  const [copiedId, setCopiedId] = useState(null);
  const [deepLinkFresh, setDeepLinkFresh] = useState(false);
  const router = useRouter();

  // 演示台账客户端现场实算（SSR 渲染 loading 占位，避免 hydration 成本/失配）。
  useEffect(() => {
    const lg = buildDemoLedger(DEMO_SPECS, demoRunner);
    setLedger(lg);
    setSummary(summarizeLedger(lg));
  }, []);

  // 深链入口：/verify?payload=<紧凑负载> —— 市场徽章点击直达。
  // isReady 门避免 Next router 查询参数 hydration 前竞态；坏负载走 invalid 三态（不抛）；
  // 紧凑负载无 spec → 先 specFromCandlesMeta 展开（与 handleVerify 同构），再自动重验 + 高亮。
  useEffect(() => {
    if (!router.isReady) return;
    const payload = router.query && router.query.payload;
    if (typeof payload !== "string" || !payload.trim()) return;
    let parsed;
    try { parsed = JSON.parse(payload); } catch { setResult({ status: "invalid", reason: L.reasonJson }); return; }
    let entry = parsed;
    if (parsed && typeof parsed === "object" && !parsed.spec && typeof parsed.strategy === "string" && parsed.candlesMeta && typeof parsed.candlesMeta === "object") {
      const cm = parsed.candlesMeta;
      entry = {
        spec: specFromCandlesMeta({ strategy: parsed.strategy, params: parsed.params, config: parsed.config, n: cm.n, start: cm.start, end: cm.end }),
        fingerprint: parsed.fingerprint,
      };
    }
    const norm = normalizeLedgerEntry(entry);
    if (!norm.valid) { setResult({ status: "invalid", reason: norm.reason }); return; }
    setResult(verifyLedgerEntry(norm.entry));
    setDeepLinkFresh(true);
  // 深链校验只以实际消费的 router.query.payload 为键；加整个 router.query
  // 会因身份不稳在 effect 链里重复校验；L 文案语言切换无需重校验。
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router.isReady, router.query.payload]);

  const handleVerify = () => {
    const text = pasteText.trim();
    if (!text) { setResult({ status: "invalid", reason: L.reasonEmpty }); return; }
    let parsed;
    try { parsed = JSON.parse(text); } catch { setResult({ status: "invalid", reason: L.reasonJson }); return; }
    let entry = parsed;
    // 紧凑模式：{strategy, params?, config?, candlesMeta:{n,start,end}, fingerprint}
    // 指纹只覆盖数据窗口身份{n,start,end}，无需粘贴全量 K 线。
    if (parsed && typeof parsed === "object" && !parsed.spec && typeof parsed.strategy === "string" && parsed.candlesMeta && typeof parsed.candlesMeta === "object") {
      const cm = parsed.candlesMeta;
      entry = {
        spec: specFromCandlesMeta({ strategy: parsed.strategy, params: parsed.params, config: parsed.config, n: cm.n, start: cm.start, end: cm.end }),
        fingerprint: parsed.fingerprint,
      };
    }
    const norm = normalizeLedgerEntry(entry);
    if (!norm.valid) { setResult({ status: "invalid", reason: norm.reason }); return; }
    setResult(verifyLedgerEntry(norm.entry));
  };

  // 把演示条目压成紧凑重验负载（窗口元数据）填入粘贴框——演示完整闭环。
  const loadDemo = (item) => {
    if (!item || item.valid === false || !item.entry) return;
    const e = item.entry;
    const candles = Array.isArray(e.spec && e.spec.candles) ? e.spec.candles : [];
    setPasteText(JSON.stringify({
      strategy: e.spec.strategy,
      params: e.spec.params,
      config: e.spec.config,
      candlesMeta: { n: candles.length, start: candles.length ? candles[0].date : "", end: candles.length ? candles[candles.length - 1].date : "" },
      fingerprint: e.fingerprint,
    }, null, 2));
    setResult(null);
  };

  const copyFp = async (text, id) => {
    if (typeof navigator === "undefined" || !navigator.clipboard) return;
    try { await navigator.clipboard.writeText(text); setCopiedId(id); setTimeout(() => setCopiedId(null), 1500); } catch { /* 剪贴板不可用→静默降级 */ }
  };

  // 分享卡：把台账条目压成可粘贴到社群/Twitter/笔记的 Markdown 验证凭证。
  // 诚实设计：demo 条目必带演示声明；mismatch 条目分享的是「不匹配」事实（不掩盖）；
  // 链接用相对路径 /verify（SSR 安全，贴到任何平台都能解析）。
  const buildShareCard = (item, lang, L) => {
    if (!item || item.valid === false || !item.entry) return "";
    const e = item.entry;
    const m = e.metrics || {};
    const b = badge(item.status, L);
    const lines = [];
    lines.push(`### ${b.text} — ${e.title || e.spec.strategy}`);
    lines.push("");
    lines.push(lang === "en"
      ? `- Strategy: \`${e.spec.strategy}\` · Params: \`${JSON.stringify(e.spec.params || {})}\``
      : `- 策略: \`${e.spec.strategy}\` · 参数: \`${JSON.stringify(e.spec.params || {})}\``);
    if (Number.isFinite(m.totalReturn)) lines.push(lang === "en"
      ? `- Total return: ${fmtPct(m.totalReturn)} · Sharpe: ${fmtNum(m.sharpe)} · Max DD: −${fmtPct(Math.abs(m.maxDrawdown || 0))} · Win rate: ${fmtPct(m.winRate)}`
      : `- 总收益: ${fmtPct(m.totalReturn)} · Sharpe: ${fmtNum(m.sharpe)} · 最大回撤: −${fmtPct(Math.abs(m.maxDrawdown || 0))} · 胜率: ${fmtPct(m.winRate)}`);
    lines.push(lang === "en"
      ? `- Fingerprint: \`${(e.fingerprint || "").slice(0, 16)}…\` (64-char SHA-256, truncated)`
      : `- 指纹: \`${(e.fingerprint || "").slice(0, 16)}…\`（64 位 SHA-256，截断显示）`);
    lines.push(lang === "en"
      ? `- Re-verify: open /verify and paste the payload below to recompute locally`
      : `- 重验: 打开 /verify 粘贴下方负载即可本地重算`);
    if (e.demo) lines.push(lang === "en"
      ? `- ⚠️ ${L.demoBadge} — ${L.shareDemoNote}`
      : `- ⚠️ ${L.demoBadge} — ${L.shareDemoNote}`);
    lines.push("");
    lines.push("```json");
    lines.push(JSON.stringify({
      strategy: e.spec.strategy,
      params: e.spec.params,
      config: e.spec.config,
      candlesMeta: {
        n: Array.isArray(e.spec.candles) ? e.spec.candles.length : 0,
        start: e.spec.candles && e.spec.candles[0] ? e.spec.candles[0].date : "",
        end: e.spec.candles && e.spec.candles.length ? e.spec.candles[e.spec.candles.length - 1].date : "",
      },
      fingerprint: e.fingerprint,
    }, null, 2));
    lines.push("```");
    return lines.join("\n");
  };
  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <Head>
        <title>{L.title} — Weacond</title>
        <meta name="description" content={L.subtitle} />
        <SeoHead title={L.title} description={L.subtitle} path="/verify" />
      </Head>
      <FaqLd questions={L.faqs} />
      <StructuredData data={[
        howToLd(L.howToTitle, L.howTo, "/verify"),
        breadcrumbLd([{ name: "Home", href: "/" }, { name: L.title, href: "/verify" }]),
      ]} />
      <Navbar />
      <section className="pt-24 pb-16 px-4">
        <div className="max-w-3xl mx-auto">
          <div className="flex items-center gap-2 mb-2">
            <span className="text-3xl">🔐</span>
            <h1 className="text-3xl font-bold">{L.title}</h1>
          </div>
          <p className="text-slate-500 mb-8">{L.subtitle}</p>

          {/* 工作原理（与 HowTo JSON-LD 同源） */}
          <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 mb-8">
            <h2 className="font-semibold mb-3">{L.howToTitle}</h2>
            <ol className="list-decimal pl-5 space-y-1.5 text-sm text-slate-600">
              {L.howTo.map((s, i) => <li key={i}>{s}</li>)}
            </ol>
          </div>

          {/* ① 演示台账 */}
          <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 mb-8">
            <div className="flex items-center justify-between mb-1 flex-wrap gap-2">
              <h2 className="font-semibold">{L.ledgerTitle}</h2>
              {summary && (
                <span className="text-xs text-slate-500">
                  {L.ledgerSummary}: {summary.total} · <span className="text-green-700">{summary.verified} ✓</span>
                  {summary.mismatch > 0 && <> · <span className="text-red-700">{summary.mismatch} ✗</span></>}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 mb-4">{L.ledgerHint}</p>
            {!ledger ? (
              <p className="text-sm text-slate-400">{L.loading}</p>
            ) : (
              <ul className="space-y-3">
                {ledger.map((item, i) => {
                  if (!item || item.valid === false) {
                    return (
                      <li key={i} className="rounded-lg border border-slate-200 p-3 text-xs text-slate-500">
                        {L.invalidEntry}: {item && item.reason ? item.reason : "—"}
                      </li>
                    );
                  }
                  const e = item.entry;
                  const b = badge(item.status, L);
                  const m = e.metrics || {};
                  return (
                    <li key={e.id || i} className="rounded-lg border border-slate-200 p-4">
                      <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
                        <div className="font-medium text-sm">{e.title || e.spec.strategy}</div>
                        <div className="flex items-center gap-2">
                          <span className={`text-xs px-2 py-0.5 rounded-full ${b.cls}`}>{b.text}</span>
                          <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">{L.demoBadge}</span>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs mb-2">
                        <div><span className="text-slate-400">{L.metricReturn}</span> <span className={m.totalReturn > 0 ? "text-green-700" : "text-red-700"}>{fmtPct(m.totalReturn)}</span></div>
                        <div><span className="text-slate-400">{L.metricSharpe}</span> {fmtNum(m.sharpe)}</div>
                        <div><span className="text-slate-400">{L.metricMaxDD}</span> <span className="text-red-700">−{fmtPct(Math.abs(m.maxDrawdown || 0))}</span></div>
                        <div><span className="text-slate-400">{L.metricWinRate}</span> {fmtPct(m.winRate)}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <code className="flex-1 text-[10px] font-mono text-slate-500 break-all bg-slate-50 rounded px-2 py-1">{e.fingerprint}</code>
                        <button type="button" onClick={() => copyFp(e.fingerprint, e.id || i)} className="shrink-0 text-xs px-2 py-1 rounded border border-slate-200 hover:border-indigo-300 text-slate-600">
                          {copiedId === (e.id || i) ? L.copied : L.copy}
                        </button>
                        <button type="button" onClick={() => loadDemo(item)} className="shrink-0 text-xs px-2 py-1 rounded border border-slate-200 hover:border-indigo-300 text-slate-600">
                          {L.tryVerify}
                        </button>
                        <button type="button" onClick={() => copyFp(buildShareCard(item, lang, L), `share-${e.id || i}`)} className="shrink-0 text-xs px-2 py-1 rounded border border-slate-200 hover:border-indigo-300 text-slate-600">
                          {copiedId === `share-${e.id || i}` ? L.shareCopied : L.shareBtn}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* ② 粘贴重验 */}
          <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 mb-8">
            <h2 className="font-semibold mb-1">{L.verifyTitle}</h2>
            <p className="text-xs text-slate-400 mb-3">{L.verifyHint}</p>
            <label htmlFor="verify-paste" className="block text-sm text-slate-600 mb-1">{L.pasteLabel}</label>
            <textarea
              id="verify-paste"
              value={pasteText}
              onChange={(ev) => setPasteText(ev.target.value)}
              rows={8}
              spellCheck={false}
              className="w-full font-mono text-xs border border-slate-200 rounded-lg p-3 bg-slate-50 focus:outline-none focus:border-indigo-300"
              placeholder={L.pastePlaceholder}
            />
            <div className="flex items-center gap-2 mt-3">
              <button type="button" onClick={handleVerify} className="text-sm px-4 py-2 rounded-lg bg-indigo-600 text-white hover:bg-indigo-700">
                {L.verifyBtn}
              </button>
              {pasteText && (
                <button type="button" onClick={() => { setPasteText(""); setResult(null); }} className="text-sm px-3 py-2 rounded-lg border border-slate-200 text-slate-600 hover:border-slate-300">
                  {L.clearBtn}
                </button>
              )}
            </div>
            {result && (() => {
              const b = badge(result.status, L);
              return (
                <div className={`mt-4 rounded-lg border p-4 text-sm ${result.status === LEDGER_STATUS.VERIFIED ? "border-green-200 bg-green-50" : result.status === LEDGER_STATUS.MISMATCH ? "border-red-200 bg-red-50" : "border-slate-200 bg-slate-50"} ${deepLinkFresh ? "ring-2 ring-indigo-300" : ""}`}>
                  {deepLinkFresh && <p className="text-xs text-indigo-600 mb-2">{L.deepLinkNote}</p>}
                  <div className="flex items-center gap-2 mb-2">
                    <span className={`text-xs px-2 py-0.5 rounded-full ${b.cls}`}>{b.text}</span>
                  </div>
                  {result.reason && <p className="text-xs text-slate-500 mb-2">{result.reason}</p>}
                  {result.expected && (
                    <div className="text-xs space-y-1">
                      <div><span className="text-slate-400">{L.expectedFp}</span> <code className="font-mono break-all">{result.expected}</code></div>
                      {result.reported && result.reported !== result.expected && (
                        <div><span className="text-slate-400">{L.reportedFp}</span> <code className="font-mono break-all text-red-700">{result.reported}</code></div>
                      )}
                    </div>
                  )}
                  {result.status === LEDGER_STATUS.VERIFIED && <p className="text-xs text-green-700 mt-2">{L.verifiedNote}</p>}
                  {result.status === LEDGER_STATUS.MISMATCH && <p className="text-xs text-red-700 mt-2">{L.mismatchNote}</p>}
                </div>
              );
            })()}
          </div>

          {/* ③ 诚实边界（指纹覆盖什么 / 不覆盖什么） */}
          <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 mb-8">
            <h2 className="font-semibold mb-3">{L.scopeTitle}</h2>
            <ul className="space-y-2 text-sm text-slate-600">
              <li>✅ {L.scopeCovers1}</li>
              <li>✅ {L.scopeCovers2}</li>
              <li>✅ {L.scopeCovers3}</li>
              <li>⚠️ {L.scopeLimits1}</li>
              <li>⚠️ {L.scopeLimits2}</li>
            </ul>
            <p className="text-xs text-slate-400 mt-4">{L.disclaimer}</p>
          </div>

          {/* FAQ（与 FaqLd JSON-LD 同源） */}
          <FaqSection faqs={L.faqs} title={L.faqTitle} />

          {/* 交叉链接 */}
          <div className="mt-8 flex flex-wrap gap-2 text-sm">
            <Link href="/backtest" className="px-3 py-1.5 rounded-full bg-white border border-slate-200 hover:border-indigo-300 text-slate-700 hover:text-indigo-600">← {L.linkBacktest}</Link>
            <Link href="/strategies" className="px-3 py-1.5 rounded-full bg-white border border-slate-200 hover:border-indigo-300 text-slate-700 hover:text-indigo-600">← {L.linkStrategies}</Link>
            <Link href="/contract" className="px-3 py-1.5 rounded-full bg-white border border-slate-200 hover:border-indigo-300 text-slate-700 hover:text-indigo-600">← {L.linkContract}</Link>
          </div>
        </div>
      </section>
      <Footer />
    </div>
  );
}

const zh = {
  title: "公开验证台账",
  subtitle: "每条回测记录都带 SHA-256 指纹——任何人可以在本地重算复现，无需信任平台。",
  howToTitle: "工作原理",
  howTo: [
    "每条记录包含策略规格(spec)与结果指纹(SHA-256)。",
    "指纹覆盖：策略名、参数、归一后配置、数据窗口身份（根数 + 起止日期）。",
    "在「粘贴重验」里粘贴 {spec, fingerprint} 全量 JSON，或紧凑格式 {strategy, params, config, candlesMeta:{n,start,end}, fingerprint}。",
    "一致 = 已验证；不一致 = 被篡改或口径不同；缺指纹或坏形状 = 无法判定（诚实呈现，不猜）。",
  ],
  ledgerTitle: "演示台账（现场实算）",
  ledgerSummary: "汇总",
  ledgerHint: "以下 4 条为演示条目：确定性种子生成的模拟行情 + 强制 demo 标记，绝不伪装真实业绩。指纹的价值在于「可复现」——同一条记录任何人重算都得到同一摘要。",
  loading: "正在本地实算演示台账…",
  invalidEntry: "无效条目",
  demoBadge: "演示数据",
  metricReturn: "总收益",
  metricSharpe: "Sharpe",
  metricMaxDD: "最大回撤",
  metricWinRate: "胜率",
  copy: "复制指纹",
  copied: "已复制 ✓",
  tryVerify: "试重验",
  shareBtn: "分享卡",
  shareCopied: "已复制",
  shareDemoNote: "演示条目——展示验证机制，非真实业绩。任何人可在 /verify 重算同一指纹。",
  verifyTitle: "粘贴重验",
  verifyHint: "粘贴台账条目 JSON，点「重算并比对」。全部在你的浏览器本地完成，数据不出端。",
  pasteLabel: "台账条目 JSON",
  pastePlaceholder: '{ "strategy": "ma_cross", "params": { "fast": 10, "slow": 30 }, "config": { ... }, "candlesMeta": { "n": 252, "start": "2023-01-03", "end": "2023-12-29" }, "fingerprint": "<64 位十六进制>" }',
  verifyBtn: "重算并比对",
  clearBtn: "清空",
  deepLinkNote: "来自策略市场的指纹——已自动重算比对。你也可以修改上方参数后重算。",
  expectedFp: "重算指纹：",
  reportedFp: "上报指纹：",
  verifiedNote: "✓ 重算与上报一致：该记录在指纹覆盖范围内未被篡改。",
  mismatchNote: "✗ 重算与上报不一致：数据被改动过，或口径不同（策略/参数/配置/窗口任一不同都会导致不一致）。",
  scopeTitle: "诚实边界：指纹覆盖什么、不覆盖什么",
  scopeCovers1: "覆盖：策略名、参数、归一后配置、数据窗口身份（根数 + 起止日期）——「展示 A、卖 B」的替换会立刻暴露。",
  scopeCovers2: "覆盖：任何人可在浏览器本地重算比对，无需信任平台。",
  scopeCovers3: "覆盖：紧凑格式只需窗口三元组（n/start/end），无需粘贴全量 K 线。",
  scopeLimits1: "不覆盖：窗口内的中间 K 线数值——同样的 {n,start,end} 配不同中间值不会改变指纹。",
  scopeLimits2: "不覆盖：指纹验证的是「记录一致性」，不是「策略有效性」。verified ≠ 好策略。",
  disclaimer: "本平台为教育与参考用途，不构成投资建议。演示数据为模拟行情，不代表任何真实市场表现。",
  faqTitle: "常见问题",
  faqs: [
    { q: "为什么要做「公开验证台账」？", a: "金融圈只看数据，不看营销文案。指纹链让每一条回测记录都可被任何人独立复现——可验证的权威只能靠公开记录积累，而不是自我声明。" },
    { q: "指纹是怎么算出来的？", a: "对 {策略名, 参数, 归一后配置, 数据窗口身份 {n, start, end}} 做 SHA-256。任何一项改动都会得到完全不同的 64 位摘要。" },
    { q: "为什么粘贴窗口三元组就能重验？", a: "指纹只覆盖数据窗口身份（根数 + 起止日期），不覆盖窗口内中间 K 线数值。给出 n/start/end 即可展开占位 K 线重算——这既是紧凑格式的由来，也是「不覆盖中间值」这条诚实边界的技术原因。" },
    { q: "verified 等于这个策略赚钱吗？", a: "不等于。指纹验证的只是「这条记录自洽、未被篡改」。策略是否有效由回测指标与样本外审计（Deflated Sharpe、Purged Walk-Forward）回答——它们是不同的问题，本页绝不混同。" },
    { q: "演示数据可信吗？", a: "演示条目使用确定性种子生成的模拟行情、现场实算，你可以逐条复算指纹。它们强制带 demo 标记——绝不伪装真实业绩。" },
  ],
  linkBacktest: "回测引擎",
  linkStrategies: "策略市场",
  linkContract: "诚实契约",
  statusVerified: "已验证 ✓",
  statusMismatch: "不一致 ✗",
  statusUndetermined: "无法判定",
  statusInvalid: "无效条目",
  reasonEmpty: "粘贴内容为空",
  reasonJson: "JSON 解析失败——请粘贴完整 JSON",
};

const en = {
  title: "Public Verification Ledger",
  subtitle: "Every backtest record carries a SHA-256 fingerprint — anyone can recompute it locally. No trust required.",
  howToTitle: "How it works",
  howTo: [
    "Each record holds a strategy spec and a result fingerprint (SHA-256).",
    "The fingerprint covers: strategy, params, normalized config, and data-window identity (bar count + start/end dates).",
    "Paste either the full {spec, fingerprint} JSON, or the compact {strategy, params, config, candlesMeta:{n,start,end}, fingerprint} form.",
    "Match = verified; no match = tampered or different scope; missing fingerprint / bad shape = undetermined (honest, never guessed).",
  ],
  ledgerTitle: "Demo Ledger (computed live)",
  ledgerSummary: "Summary",
  ledgerHint: "These 4 entries are demos: deterministic seeded simulated data with a forced demo badge — never posing as real performance. The value of a fingerprint is reproducibility: anyone recomputing the same record gets the same digest.",
  loading: "Computing the demo ledger locally…",
  invalidEntry: "Invalid entry",
  demoBadge: "Demo data",
  metricReturn: "Total return",
  metricSharpe: "Sharpe",
  metricMaxDD: "Max drawdown",
  metricWinRate: "Win rate",
  copy: "Copy fingerprint",
  copied: "Copied ✓",
  tryVerify: "Try verify",
  shareBtn: "Share card",
  shareCopied: "Copied",
  shareDemoNote: "Demo entry — showcases the verification mechanism, not real performance. Anyone can recompute the same fingerprint at /verify.",
  verifyTitle: "Paste & re-verify",
  verifyHint: "Paste a ledger entry JSON and hit recompute. Everything runs in your browser — data never leaves your device.",
  pasteLabel: "Ledger entry JSON",
  pastePlaceholder: '{ "strategy": "ma_cross", "params": { "fast": 10, "slow": 30 }, "config": { ... }, "candlesMeta": { "n": 252, "start": "2023-01-03", "end": "2023-12-29" }, "fingerprint": "<64-hex>" }',
  verifyBtn: "Recompute & compare",
  clearBtn: "Clear",
  deepLinkNote: "Fingerprint from the strategy marketplace — recomputed & compared automatically. You can also edit the params above and re-verify.",
  expectedFp: "Recomputed:",
  reportedFp: "Reported:",
  verifiedNote: "✓ Recomputation matches the reported fingerprint: this record is untampered within fingerprint coverage.",
  mismatchNote: "✗ Recomputation differs: data was altered, or the scope differs (strategy/params/config/window — any one of them changes the digest).",
  scopeTitle: "Honest boundaries: what the fingerprint does and does not cover",
  scopeCovers1: "Covers: strategy, params, normalized config, data-window identity (count + start/end) — \"show A, sell B\" swaps are exposed instantly.",
  scopeCovers2: "Covers: anyone can recompute and compare in their own browser — no trust required.",
  scopeCovers3: "Covers: the compact form needs only the window triple (n/start/end) — no full candle series required.",
  scopeLimits1: "Does not cover: intermediate candle values — the same {n,start,end} with different middle values yields the same fingerprint.",
  scopeLimits2: "Does not cover: a fingerprint proves record consistency, not strategy quality. Verified ≠ good strategy.",
  disclaimer: "For education and reference only — not investment advice. Demo data is simulated and does not represent any real market performance.",
  faqTitle: "FAQ",
  faqs: [
    { q: "Why build a public verification ledger?", a: "Finance runs on data, not marketing copy. The fingerprint chain makes every backtest record independently reproducible — verifiable authority accumulates from public records, not self-declaration." },
    { q: "How is the fingerprint computed?", a: "SHA-256 over {strategy, params, normalized config, data-window identity {n, start, end}}. Changing any item produces a completely different 64-character digest." },
    { q: "Why does the window triple allow re-verification?", a: "The fingerprint covers only window identity (count + dates), not intermediate candle values. Given n/start/end the tool expands placeholder candles and recomputes — that is both the reason the compact form works and the technical basis of the \"does not cover intermediate values\" boundary." },
    { q: "Does verified mean the strategy makes money?", a: "No. A fingerprint proves the record is self-consistent and untampered. Whether a strategy works is answered by backtest metrics and out-of-sample audits (Deflated Sharpe, Purged Walk-Forward) — different questions, never conflated here." },
    { q: "Is the demo data trustworthy?", a: "Demo entries use deterministic seeded simulated data computed live — you can recompute every fingerprint yourself. They carry a forced demo badge and never pose as real performance." },
  ],
  linkBacktest: "Backtest engine",
  linkStrategies: "Strategy market",
  linkContract: "Honesty Contract",
  statusVerified: "Verified ✓",
  statusMismatch: "Mismatch ✗",
  statusUndetermined: "Undetermined",
  statusInvalid: "Invalid entry",
  reasonEmpty: "Pasted content is empty",
  reasonJson: "JSON parse failed — paste complete JSON",
};