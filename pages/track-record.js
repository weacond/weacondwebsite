"use client";

// /track-record — 公开账本页（Phase C：公开可验证的信号账本，含亏损诚实呈现）
//
// 数据面：GET /api/public/ledger（anon RLS 公开读；未配 Supabase → dev:true 冷启动降级）。
// 防篡改叙事三层（全部上页，绝不夸大）：
//   ① 链头锚点展示——buildChain 的 head（64-hex）+ 最新已发布锚点（channel/anchoredAt/ref）。
//   ② 浏览器独立重验——本页用 lib/ledgerChain 纯函数从 entries **重算** head 再与锚点比对
//      （不信任 API 响应；verifyChain 三态 verified/mismatch/undetermined 诚实呈现）。
//   ③ 指纹验证入口——每条 fingerprint 截断展示，链接 /verify 粘贴重验（本地重算复现）。
// 诚实边界：账本为空 = 「账本年龄 0 天」冷启动叙事；demo 条目标注；亏损照常列出；
// undetermined ≠ verified——无锚点时绝不谎称已验证。
import { useState, useEffect, useCallback } from "react";
import Head from "next/head";
import Link from "next/link";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import SeoHead from "../components/SeoHead";
import { useLanguage } from "../contexts/LanguageContext";
import { buildChain, verifyChain } from "../lib/ledgerChain";
import { LEDGER_STATUS } from "../lib/publicLedger";

const L = {
  zh: {
    title: "公开账本",
    subtitle: "每一条信号发行公开、可验证、含亏损——哈希链锚定，任何人可独立重验。",
    coldStartTitle: "账本年龄 0 天",
    coldStartBody:
      "账本尚未有真实发行记录。冷启动本身就是叙事：我们不展示编造的业绩，只展示可验证的真实。第一条发行入账后，这里会列出全部历史（含亏损）与链头锚点。",
    loadError: "账本数据加载失败。这不影响你验证任何已发布条目——你仍可打开验证页粘贴重验。",
    devNote: "开发模式：Supabase 未配置，下方为空账本（诚实降级，非数据故障）。",
    ledgerAge: "账本年龄",
    days: "天",
    entriesTitle: "发行记录（按发行序号）",
    entriesHint: "含亏损条目；结算状态由结算管道按 EOD 行情判定，绝不回填粉饰。",
    chainTitle: "哈希链与锚点",
    chainHint: "链头承诺整本账的完整性：任何插入/删除/重排/修改都会从该点起链式崩断。",
    chainHead: "链头（本页实时重算）",
    anchorHead: "已发布锚点",
    noAnchor: "暂无对外锚点（undetermined——无锚点无法证明整本账未被整体替换；诚实呈现）",
    reverifyTitle: "浏览器独立重验",
    reverifyHint: "本页不信任 API 响应——用 lib/ledgerChain 纯函数从下方条目重算链头再比对。",
    verifyLink: "打开验证页（粘贴单条重验）→",
    invalidRows: "坏行（已计数，不入链）",
    demoBadge: "DEMO",
    colSymbol: "标的",
    colSide: "方向",
    colIssued: "发行日",
    colExpiry: "到期",
    colStatus: "结算",
    colR: "R 倍数",
    colRet: "收益率",
    colFp: "指纹",
    statusOpen: "未结算",
    statusWon: "达标 ✓",
    statusLost: "止损 ✗",
    statusEven: "持平",
    statusUnresolved: "未判定",
    vVerified: "已验证 ✓",
    vMismatch: "不匹配 ✗",
    vUndetermined: "无法判定",
  },
  en: {
    title: "Public Ledger",
    subtitle: "Every signal issued publicly, verifiable, losses included — hash-chain anchored, independently re-verifiable.",
    coldStartTitle: "Ledger age: 0 days",
    coldStartBody:
      "No real issuances yet. A cold start is itself the story: we show no fabricated performance, only verifiable reality. Once the first issuance lands, the full history (losses included) and the chain head anchor appear here.",
    loadError: "Failed to load ledger data. This does not affect verification of any published entry — you can still paste-and-verify on the verify page.",
    devNote: "Dev mode: Supabase not configured — empty ledger below (honest degradation, not a failure).",
    ledgerAge: "Ledger age",
    days: "d",
    entriesTitle: "Issuances (by seq)",
    entriesHint: "Losses included; settlement is graded by the pipeline on EOD quotes — never back-filled or whitewashed.",
    chainTitle: "Hash chain & anchor",
    chainHint: "The chain head commits the whole ledger: any insert/delete/reorder/edit breaks the chain from that point.",
    chainHead: "Chain head (recomputed live)",
    anchorHead: "Published anchor",
    noAnchor: "No external anchor yet (undetermined — without an anchor we cannot prove the whole ledger was not replaced; shown honestly)",
    reverifyTitle: "Independent in-browser re-verification",
    reverifyHint: "This page does not trust the API response — it recomputes the chain head from the entries below with lib/ledgerChain and compares.",
    verifyLink: "Open the verify page (paste & re-verify one entry) →",
    invalidRows: "Invalid rows (counted, not chained)",
    demoBadge: "DEMO",
    colSymbol: "Symbol",
    colSide: "Side",
    colIssued: "Issued",
    colExpiry: "Expiry",
    colStatus: "Settlement",
    colR: "R mult.",
    colRet: "Return",
    colFp: "Fingerprint",
    statusOpen: "Open",
    statusWon: "Target ✓",
    statusLost: "Stop ✗",
    statusEven: "Even",
    statusUnresolved: "Unresolved",
    vVerified: "Verified ✓",
    vMismatch: "Mismatch ✗",
    vUndetermined: "Undetermined",
  },
};

function fmtNum(v) {
  if (v == null || !Number.isFinite(Number(v))) return "—";
  const n = Number(v);
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}
function fmtPct(v) {
  if (v == null || !Number.isFinite(Number(v))) return "—";
  // gradeSignal.returnPct 已是百分数口径（PnL/entry×100，见 lib/signalLedger.js）——不再二次缩放。
  return `${Number(v).toFixed(2)}%`;
}

export default function TrackRecordPage() {
  const { lang } = useLanguage();
  const t = L[lang === "en" ? "en" : "zh"];
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const r = await fetch("/api/public/ledger");
      if (!r.ok) throw new Error(`ledger http ${r.status}`);
      const j = await r.json();
      setData(j);
    } catch {
      setError(true); // 无 console（clientConsole 守卫）——错误态上屏即诚实
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // 浏览器独立重验：不信任 API 的 chain/verification——本地重算再比对（三态诚实）。
  const local = data
    ? (() => {
        const chain = buildChain(data.entries || []);
        const reportedHead = data.anchor && data.anchor.head ? data.anchor.head : null;
        const verification = verifyChain(data.entries || [], reportedHead);
        return { chain, verification, reportedHead };
      })()
    : null;

  const entries = data && Array.isArray(data.entries) ? data.entries : [];
  const summary = (data && data.summary) || null;
  // 账本年龄 = now − 最早发行日（首条按 seq 升序即最早）。空账本 = 0 天（冷启动叙事）。
  const ledgerAgeDays = (() => {
    if (!entries.length) return 0;
    const ts = Date.parse(entries[0].issuedAt);
    if (!Number.isFinite(ts)) return 0;
    return Math.max(0, Math.floor((Date.now() - ts) / 86400000));
  })();

  const statusChip = (status) => {
    if (status === LEDGER_STATUS.VERIFIED) return <span className="text-green-700 font-medium">{t.vVerified}</span>;
    if (status === LEDGER_STATUS.MISMATCH) return <span className="text-red-700 font-medium">{t.vMismatch}</span>;
    return <span className="text-slate-500 font-medium">{t.vUndetermined}</span>;
  };
  const gradeText = (g) => {
    if (!g) return "—";
    if (g.status === "won") return t.statusWon;
    if (g.status === "lost") return t.statusLost;
    if (g.status === "even") return t.statusEven;
    if (g.status === "unresolved") return t.statusUnresolved;
    return t.statusOpen;
  };

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <Head>
        <title>{t.title} — Weacond</title>
        <meta name="description" content={t.subtitle} />
        <SeoHead title={t.title} description={t.subtitle} path="/track-record" />
      </Head>
      <Navbar />
      <section className="pt-24 pb-16 px-4">
        <div className="max-w-4xl mx-auto">
          <div className="flex items-center gap-2 mb-2">
            <span className="text-3xl">📒</span>
            <h1 className="text-3xl font-bold">{t.title}</h1>
          </div>
          <p className="text-slate-500 mb-4">{t.subtitle}</p>
          {data && (
            <p className="text-sm text-slate-600 mb-8">
              {t.ledgerAge}: <span className="font-semibold">{ledgerAgeDays}</span> {t.days}
              {summary && summary.total > 0 && (
                <span className="text-slate-400">
                  {" · "}{summary.total} {lang === "en" ? "entries" : "条"}
                  {summary.demoCount > 0 && ` (${summary.demoCount} demo)`}
                </span>
              )}
            </p>
          )}

          {data && data.dev && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-sm text-amber-800 mb-8">
              {t.devNote}
            </div>
          )}
          {error && (
            <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-800 mb-8">
              {t.loadError}{" "}
              <Link href="/verify" className="underline font-medium">{t.verifyLink}</Link>
            </div>
          )}
          {loading && !data && (
            <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 mb-8 text-sm text-slate-400">
              {lang === "en" ? "Loading…" : "加载中…"}
            </div>
          )}

          {/* 冷启动诚实叙事（账本为空 = 账本年龄 0 天本身就是叙事） */}
          {!loading && !error && entries.length === 0 && (
            <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 mb-8">
              <h2 className="font-semibold mb-2">{t.coldStartTitle}</h2>
              <p className="text-sm text-slate-600">{t.coldStartBody}</p>
            </div>
          )}

          {/* 发行记录（含亏损；demo 标注；指纹截断 + /verify 重验入口） */}
          {entries.length > 0 && (
            <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 mb-8 overflow-x-auto">
              <h2 className="font-semibold mb-1">{t.entriesTitle}</h2>
              <p className="text-xs text-slate-400 mb-4">{t.entriesHint}</p>
              {data.invalidRows > 0 && (
                <p className="text-xs text-amber-700 mb-2">{t.invalidRows}: {data.invalidRows}</p>
              )}
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-slate-400 border-b border-slate-100">
                    <th className="py-2 pr-3">{t.colSymbol}</th>
                    <th className="py-2 pr-3">{t.colSide}</th>
                    <th className="py-2 pr-3">{t.colIssued}</th>
                    <th className="py-2 pr-3">{t.colExpiry}</th>
                    <th className="py-2 pr-3">{t.colStatus}</th>
                    <th className="py-2 pr-3">{t.colR}</th>
                    <th className="py-2 pr-3">{t.colRet}</th>
                    <th className="py-2">{t.colFp}</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((e, i) => (
                    <tr key={e.id || i} className="border-b border-slate-50">
                      <td className="py-2 pr-3 font-medium">
                        {e.symbol}
                        {e.demo && (
                          <span className="ml-1 text-[10px] bg-amber-100 text-amber-800 px-1 rounded">{t.demoBadge}</span>
                        )}
                      </td>
                      <td className="py-2 pr-3">{e.side}</td>
                      <td className="py-2 pr-3 text-slate-500">{(e.issuedAt || "").slice(0, 10)}</td>
                      <td className="py-2 pr-3 text-slate-500">{e.expiry || "—"}</td>
                      <td className="py-2 pr-3">{gradeText(e.grade)}</td>
                      <td className="py-2 pr-3">{e.grade ? fmtNum(e.grade.rMultiple) : "—"}</td>
                      <td className="py-2 pr-3">{e.grade ? fmtPct(e.grade.returnPct) : "—"}</td>
                      <td className="py-2 font-mono text-xs text-slate-400" title={e.fingerprint || ""}>
                        {e.fingerprint ? `${e.fingerprint.slice(0, 12)}…` : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* 哈希链与锚点 + 浏览器独立重验（三层防篡改叙事的 ①②） */}
          {local && (
            <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 mb-8">
              <h2 className="font-semibold mb-1">{t.chainTitle}</h2>
              <p className="text-xs text-slate-400 mb-4">{t.chainHint}</p>
              <div className="space-y-2 text-sm">
                <p className="break-all">
                  <span className="text-slate-400 text-xs mr-2">{t.chainHead}</span>
                  <code className="font-mono text-xs">{local.chain.head || "—"}</code>
                </p>
                {local.reportedHead ? (
                  <p className="break-all">
                    <span className="text-slate-400 text-xs mr-2">{t.anchorHead}</span>
                    <code className="font-mono text-xs">{local.reportedHead}</code>
                    {data.anchor && data.anchor.channel && (
                      <span className="text-slate-400 text-xs ml-2">
                        ({data.anchor.channel}
                        {data.anchor.anchoredAt ? ` · ${(data.anchor.anchoredAt || "").slice(0, 10)}` : ""})
                      </span>
                    )}
                  </p>
                ) : (
                  <p className="text-slate-500 text-xs">{t.noAnchor}</p>
                )}
                <p className="pt-2">
                  <span className="text-slate-400 text-xs mr-2">{t.reverifyTitle}</span>
                  {statusChip(local.verification.status)}
                </p>
                <p className="text-xs text-slate-400">{t.reverifyHint}</p>
                <p>
                  <Link href="/verify" className="text-blue-700 underline text-sm font-medium">{t.verifyLink}</Link>
                </p>
              </div>
            </div>
          )}
        </div>
      </section>
      <Footer />
    </div>
  );
}