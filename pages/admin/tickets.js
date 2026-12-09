"use client";
// pages/admin/tickets.js — 客服工单审核台（Phase 1 MVP 客服；SLA 人工闸门）。
// 客户端组件、SSR 安全（首帧 loading，effect 仅客户端跑，无 hydration mismatch）、双语。
// 动作按钮由 allowedTicketTransitions(status) 决定（与 transitionTicket 转移表单一事实源），
// 杜绝 UI 给出非法转移。审核员身份由 /api/admin/tickets 服务端白名单校验，前端只渲染。
// 文案单一事实源 lib/supportConsole.js（控制台 chrome）+ lib/supportTicket.js（类别/状态标签，
// 与用户侧共用一套译名，避免两份漂移）——本文件零 CJK。
import { useEffect, useState, useCallback } from "react";
import { useLanguage } from "../../contexts/LanguageContext";
import Head from "next/head";
import { allowedTicketTransitions, TICKET_STATUSES, supportConsoleText } from "../../lib/supportConsole.js";
import { supportTicketText, TICKET_CATEGORIES } from "../../lib/supportTicket.js";

export default function AdminTickets() {
  const { lang } = useLanguage();
  const L = supportConsoleText(lang);
  const TL = supportTicketText(lang); // 类别/状态标签（与用户侧同源）
  const [items, setItems] = useState([]);
  const [status, setStatus] = useState(""); // 状态过滤
  const [category, setCategory] = useState(""); // 类别过滤
  const [msg, setMsg] = useState("");
  const [busyId, setBusyId] = useState("");
  const [loading, setLoading] = useState(true);
  const [auth, setAuth] = useState(null); // null=未知 / false=非审核员

  const fetchList = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (status) params.set("status", status);
      if (category) params.set("category", category);
      const qs = params.toString();
      const r = await fetch("/api/admin/tickets" + (qs ? "?" + qs : ""), { credentials: "include" });
      if (r.status === 401) {
        setAuth(false);
        setItems([]);
        return;
      }
      setAuth(true);
      const data = await r.json();
      setItems(Array.isArray(data.items) ? data.items : []);
    } catch (_e) {
      setMsg(L.err);
    } finally {
      setLoading(false);
    }
  }, [status, category, L.err]);

  useEffect(() => {
    fetchList();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, category]);

  // 发起一次状态流转（open→in_progress→resolved）
  async function doTransition(it, to) {
    const note = window.prompt(L.notePrompt);
    // 取消（null）必须中止——波六教训：|| "" 把取消当成空备注继续流转
    if (note === null) return;
    setBusyId(it.id);
    setMsg("");
    try {
      const r = await fetch("/api/admin/tickets", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: it.id, to, note }),
      });
      if (r.status === 401) {
        setAuth(false);
        return;
      }
      if (r.status === 422) {
        const d = await r.json().catch(() => ({}));
        setMsg(L.illegal + "（" + (d.error || "422") + "）");
        return;
      }
      if (!r.ok) {
        setMsg(L.err);
        return;
      }
      setMsg(L.done + " → " + (TL.statusLabels[to] || to));
      await fetchList();
    } catch (_e) {
      setMsg(L.err);
    } finally {
      setBusyId("");
    }
  }
  return (
    <main className="mx-auto max-w-5xl px-4 py-10">
      <Head><title>{L.title}</title><meta name="robots" content="noindex, nofollow" /></Head>
      <h1 className="text-2xl font-bold mb-1">{L.title}</h1>
      <p className="text-sm text-slate-500 mb-6">{L.sub}</p>

      {/* 过滤条（状态 × 类别） */}
      <div className="mb-4 flex items-center gap-3 text-sm flex-wrap">
        <label htmlFor="ticketStatusFilter">{L.filter}:</label>
        <select
          id="ticketStatusFilter"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="border rounded px-2 py-1"
        >
          <option value="">{L.all}</option>
          {TICKET_STATUSES.map((s) => (
            <option key={s} value={s}>{L[s] || s}</option>
          ))}
        </select>
        <label htmlFor="ticketCategoryFilter">{L.categoryFilter}:</label>
        <select
          id="ticketCategoryFilter"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="border rounded px-2 py-1"
        >
          <option value="">{L.all}</option>
          {TICKET_CATEGORIES.map((c) => (
            <option key={c} value={c}>{TL.categories[c] || c}</option>
          ))}
        </select>
        <button onClick={fetchList} className="text-blue-600 hover:underline" disabled={loading}>
          {L.refresh}
        </button>
        {msg && <span className="text-slate-600">{msg}</span>}
      </div>

      {/* 非审核员 */}
      {auth === false && (
        <p className="text-amber-700 bg-amber-50 border border-amber-200 rounded p-4">
          {L.notReviewer}
        </p>
      )}

      {loading && auth !== false && <p className="text-slate-400">{L.loading}</p>}
      {!loading && auth !== false && items.length === 0 && (
        <p className="text-slate-400">{L.empty}</p>
      )}

      {/* 列表 */}
      {!loading &&
        auth !== false &&
        items.map((it) => {
          const acts = allowedTicketTransitions(it.status);
          return (
            <div key={it.id} className="border rounded-lg p-4 mb-3 bg-white shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-medium">{it.subject || it.id}</div>
                  <div className="text-xs text-slate-400 mt-0.5">
                    {TL.categories[it.category] || it.category} · {it.email || L.maskedEmail} · {it.source || "form"} · {it.createdAt ? String(it.createdAt).slice(0, 10) : ""}
                  </div>
                </div>
                <span
                  className="shrink-0 text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-600"
                  title={it.status}
                >
                  {TL.statusLabels[it.status] || it.status}
                </span>
              </div>

              {/* 处理上下文 */}
              <div className="mt-2 text-xs text-slate-500 space-y-1">
                {it.message && <div className="line-clamp-3">{it.message}</div>}
                {it.handledAt && <div>{L.resolvedAt}: {String(it.handledAt).slice(0, 10)}{it.handlerEmail ? " · " + L.by + " " + it.handlerEmail : ""}</div>}
                {it.resolutionNote && <div>{L.note}: {it.resolutionNote}</div>}
              </div>

              {/* 动作：仅渲染合法转移 */}
              <div className="mt-3 flex flex-wrap gap-2">
                {acts.length === 0 ? (
                  <span className="text-xs text-slate-400">{L.noAction}</span>
                ) : (
                  acts.map((to) => (
                    <button
                      key={to}
                      onClick={() => doTransition(it, to)}
                      disabled={busyId === it.id}
                      className="text-xs px-3 py-1 rounded bg-slate-800 text-white hover:bg-slate-700 disabled:opacity-50"
                    >
                      {(to === "in_progress" ? L.markInProgress : L.markResolved)}
                    </button>
                  ))
                )}
              </div>
            </div>
          );
        })}
    </main>
  );
}