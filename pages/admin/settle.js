"use client";
// pages/admin/settle.js — 结算后台：跑/预览分润月结 + 查台账（§8 分润的落库闸门）。
// 客户端组件、SSR 安全（首帧 loading，effect 仅客户端跑，无 hydration mismatch）、双语。
// 设计：dry-run 默认（预览不写库），opt-in commit（确认后才落 strategy_revenue_ledger）；
//       守恒（平台+创作者+推广者 = 毛收入）由后端 buildSettlementRows 保证，前端只展示。
// 审核员身份由 /api/admin/settle 服务端白名单校验，前端只渲染。
import { useEffect, useState, useCallback } from "react";
import { useLanguage } from "../../contexts/LanguageContext";
import Head from "next/head";

// 台账结算状态展示文案
const STATUS_LABEL = {
  pending: { zh: "待结算", en: "Pending" },
  paid: { zh: "已结算", en: "Paid" },
  disputed: { zh: "有争议", en: "Disputed" },
  reversed: { zh: "已冲正", en: "Reversed" },
};

function currentMonth() {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export default function AdminSettle() {
  const { lang } = useLanguage();
  const L = lang === "en" ? LOCALE_EN : LOCALE_ZH;
  const [cycle, setCycle] = useState(currentMonth());
  const [itemsText, setItemsText] = useState("");
  const [ledger, setLedger] = useState([]);
  const [preview, setPreview] = useState(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(""); // "" | "ledger" | "preview" | "commit"
  const [loading, setLoading] = useState(true);
  const [auth, setAuth] = useState(null); // null=未知 / false=非审核员

  const loadLedger = useCallback(async () => {
    setBusy("ledger");
    setMsg("");
    try {
      const r = await fetch("/api/admin/settle?cycle=" + encodeURIComponent(cycle), {
        credentials: "include",
      });
      if (r.status === 401) {
        setAuth(false);
        setLedger([]);
        return;
      }
      setAuth(true);
      const data = await r.json();
      setLedger(Array.isArray(data.ledger) ? data.ledger : []);
    } catch (_e) {
      setMsg(L.err);
    } finally {
      setBusy("");
      setLoading(false);
    }
  }, [cycle, L.err]);

  useEffect(() => {
    loadLedger();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cycle]);

  // 解析 items 文本（JSON 数组）；空 → []，非法 → 提示
  function parseItems() {
    const text = itemsText.trim();
    if (!text) return { items: [], error: "" };
    try {
      const v = JSON.parse(text);
      if (!Array.isArray(v)) return { items: [], error: L.itemsMustBeArray };
      return { items: v, error: "" };
    } catch (_e) {
      return { items: [], error: L.itemsJsonInvalid };
    }
  }

  async function post(body, kind) {
    setBusy(kind);
    setMsg("");
    try {
      const r = await fetch("/api/admin/settle", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (r.status === 401) {
        setAuth(false);
        return;
      }
      if (r.status === 422) {
        const d = await r.json().catch(() => ({}));
        setMsg(L.badCycle + "（" + (d.message || d.error || "422") + "）");
        return;
      }
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        setMsg(L.err + "（" + (d.error || r.status) + "）");
        return;
      }
      return r.json();
    } catch (_e) {
      setMsg(L.err);
      return null;
    } finally {
      setBusy("");
    }
  }

  async function runPreview() {
    const { items, error } = parseItems();
    if (error) {
      setMsg(error);
      return;
    }
    // 空 items → 省略该键，让后端自动从 strategy_sales feed 聚合；非空 → manual 覆盖
    const body = { cycle, commit: false };
    if (items.length) body.items = items;
    const data = await post(body, "preview");
    if (data) {
      setPreview(data);
      setMsg(L.previewed + " · " + data.count + (L.rowsWord) + " · " + L.conserved + (data.source === "feed" ? " · feed" : ""));
    }
  }

  async function commitSettlement() {
    const { items, error } = parseItems();
    if (error) {
      setMsg(error);
      return;
    }
    if (!window.confirm(L.confirmCommit + " " + cycle)) return;
    const body = { cycle, commit: true };
    if (items.length) body.items = items;
    const data = await post(body, "commit");
    if (data) {
      setPreview(data);
      setMsg(L.committed + " · " + data.count + L.rowsWord + (data.source === "feed" ? " · feed" : ""));
      await loadLedger();
    }
  }

  return (
    <main className="mx-auto max-w-5xl px-4 py-10">
      <Head><title>{L.title}</title><meta name="robots" content="noindex, nofollow" /></Head>
      <h1 className="text-2xl font-bold mb-1">{L.title}</h1>
      <p className="text-sm text-slate-500 mb-6">{L.sub}</p>
      {auth === false && (
        <div className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg p-4 mb-6">
          {L.notReviewer}
        </div>
      )}

      {auth !== false && (
        <>
          {/* 结算输入区 */}
          <div className="border rounded-lg p-4 mb-4 bg-white shadow-sm space-y-3">
            <div className="flex items-center gap-3 text-sm">
              <label htmlFor="cycle">{L.cycle}:</label>
              <input
                id="cycle"
                type="text"
                placeholder="YYYY-MM"
                value={cycle}
                onChange={(e) => setCycle(e.target.value)}
                className="border rounded px-2 py-1 w-32"
              />
              <button
                onClick={loadLedger}
                disabled={busy === "ledger"}
                className="text-xs px-3 py-1 rounded bg-slate-100 text-slate-700 hover:bg-slate-200 disabled:opacity-50"
              >
                {L.loadLedger}
              </button>
            </div>

            <div>
              <label htmlFor="items" className="text-xs text-slate-500 block mb-1">
                {L.itemsLabel}
              </label>
              <textarea
                id="items"
                value={itemsText}
                onChange={(e) => setItemsText(e.target.value)}
                rows={6}
                placeholder={L.itemsPlaceholder}
                className="w-full font-mono text-xs border rounded px-2 py-1"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                onClick={runPreview}
                disabled={busy === "preview"}
                className="text-xs px-3 py-1 rounded bg-slate-100 text-slate-700 hover:bg-slate-200 disabled:opacity-50"
              >
                {busy === "preview" ? L.busy : L.preview}
              </button>
              <button
                onClick={commitSettlement}
                disabled={busy === "commit"}
                className="text-xs px-3 py-1 rounded bg-amber-600 text-white hover:bg-amber-500 disabled:opacity-50"
              >
                {busy === "commit" ? L.busy : L.commit}
              </button>
            </div>
            {msg && <div className="text-xs text-slate-600">{msg}</div>}
          </div>

          {/* 预览结果 */}
          {preview && preview.count > 0 && (
            <div className="border rounded-lg p-4 mb-4 bg-white shadow-sm">
              <div className="text-sm font-medium mb-2">
                {L.previewTitle} · {preview.cycle} · {L.dueAt}: {preview.dueAt}
              </div>
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-slate-400 border-b">
                    <th className="py-1 pr-2">{L.strategyId}</th>
                    <th className="py-1 pr-2 text-right">{L.gross}</th>
                    <th className="py-1 pr-2 text-right">{L.platform}</th>
                    <th className="py-1 pr-2 text-right">{L.creator}</th>
                    <th className="py-1 pr-2 text-right">{L.promoter}</th>
                    <th className="py-1 pr-2">{L.tier}</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.map((row, i) => (
                    <tr key={row.strategy_id || i} className="border-b">
                      <td className="py-1 pr-2 font-mono">{row.strategy_id}</td>
                      <td className="py-1 pr-2 text-right">{row.gross_cents}</td>
                      <td className="py-1 pr-2 text-right">{row.platform_cents}</td>
                      <td className="py-1 pr-2 text-right">{row.creator_cents}</td>
                      <td className="py-1 pr-2 text-right">{row.promoter_cents}</td>
                      <td className="py-1 pr-2">{row.tier}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="mt-2 text-xs text-slate-500">
                {L.totalGross}: {preview.totals.gross} · {L.conserved}:{" "}
                {preview.conserved ? "✓" : "✗"}
              </div>
            </div>
          )}
          {/* 台账 */}
          <div>
            <div className="text-sm font-medium mb-2">{L.ledgerTitle} · {cycle}</div>
            {loading ? (
              <div className="text-xs text-slate-400">{L.loading}</div>
            ) : ledger.length === 0 ? (
              <div className="text-xs text-slate-400">{L.empty}</div>
            ) : (
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-slate-400 border-b">
                    <th className="py-1 pr-2">{L.strategyId}</th>
                    <th className="py-1 pr-2">{L.cycle}</th>
                    <th className="py-1 pr-2 text-right">{L.gross}</th>
                    <th className="py-1 pr-2">{L.status}</th>
                    <th className="py-1 pr-2">{L.dueAt}</th>
                  </tr>
                </thead>
                <tbody>
                  {ledger.map((row, i) => {
                    const stLabel = STATUS_LABEL[row.settlement_status] || {
                      zh: row.settlement_status,
                      en: row.settlement_status,
                    };
                    return (
                      <tr key={row.id || i} className="border-b">
                        <td className="py-1 pr-2 font-mono">{row.strategy_id}</td>
                        <td className="py-1 pr-2">{row.cycle}</td>
                        <td className="py-1 pr-2 text-right">{row.gross_cents}</td>
                        <td className="py-1 pr-2">{stLabel[lang]}</td>
                        <td className="py-1 pr-2 text-slate-400">{row.settlement_due_at}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </main>
  );
}

const LOCALE_ZH = {
  title: "分润结算后台",
  sub: "按月结算分润并落 strategy_revenue_ledger。预览（不写库）→ 确认结算（写库）；平台保留仲裁权。",
  cycle: "结算周期",
  itemsLabel: "本期销售额（JSON 数组，可空；元素 { strategyId, grossCents, salesTier? }；留空 = 自动从销售 feed 聚合）",
  itemsPlaceholder: "[\n  { \"strategyId\": \"uuid-1\", \"grossCents\": 10000 },\n  { \"strategyId\": \"uuid-2\", \"grossCents\": 3000, \"salesTier\": 200 }\n]",
  loadLedger: "查台账",
  preview: "预览分润（不写库）",
  commit: "确认结算（写库）",
  busy: "处理中…",
  previewTitle: "预览",
  ledgerTitle: "台账",
  dueAt: "到期",
  status: "状态",
  strategyId: "策略",
  gross: "毛收入",
  platform: "平台",
  creator: "创作者",
  promoter: "推广者",
  tier: "档",
  totalGross: "总毛收入",
  conserved: "守恒",
  rowsWord: " 条",
  previewed: "已预览",
  committed: "已结算",
  confirmCommit: "确认结算周期",
  notReviewer: "你不是审核员。需把你的邮箱加入 ADMIN_EMAILS 白名单。",
  loading: "加载中…",
  empty: "该周期暂无台账。",
  err: "操作失败，请重试。",
  badCycle: "非法周期",
  itemsMustBeArray: "销售额须为 JSON 数组。",
  itemsJsonInvalid: "销售额 JSON 解析失败。",
};
const LOCALE_EN = {
  title: "Revenue Settlement Console",
  sub: "Settle splits by cycle and write strategy_revenue_ledger. Preview (no write) → confirm (write). Platform keeps arbitration.",
  cycle: "Cycle",
  itemsLabel: "Cycle sales (JSON array, optional; items { strategyId, grossCents, salesTier? }; empty = auto from sales feed)",
  itemsPlaceholder: "[\n  { \"strategyId\": \"uuid-1\", \"grossCents\": 10000 },\n  { \"strategyId\": \"uuid-2\", \"grossCents\": 3000, \"salesTier\": 200 }\n]",
  loadLedger: "Load ledger",
  preview: "Preview split (no write)",
  commit: "Commit settlement (write)",
  busy: "Working…",
  previewTitle: "Preview",
  ledgerTitle: "Ledger",
  dueAt: "Due",
  status: "Status",
  strategyId: "Strategy",
  gross: "Gross",
  platform: "Platform",
  creator: "Creator",
  promoter: "Promoter",
  tier: "Tier",
  totalGross: "Total gross",
  conserved: "Conserved",
  rowsWord: " rows",
  previewed: "Previewed",
  committed: "Settled",
  confirmCommit: "Confirm settlement cycle",
  notReviewer: "You are not a reviewer. Add your email to the ADMIN_EMAILS whitelist.",
  loading: "Loading…",
  empty: "No ledger entries for this cycle.",
  err: "Action failed, please retry.",
  badCycle: "Bad cycle",
  itemsMustBeArray: "Sales must be a JSON array.",
  itemsJsonInvalid: "Failed to parse sales JSON.",
};