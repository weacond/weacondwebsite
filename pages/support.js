import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import Head from "next/head";
import SeoHead from "../components/SeoHead.js";
import Link from "next/link";
import { useState, useEffect, useCallback } from "react";
import { useLanguage } from "../contexts/LanguageContext";
import { supportTicketText, TICKET_CATEGORIES, MAX_SUBJECT, MAX_MESSAGE } from "../lib/supportTicket.js";

// pages/support.js — 客服工单（Phase 1 MVP；/contact 是 mailto 通道，本页是工单通道）。
// 客户端组件、SSR 安全（首帧 = 表单 + 加载中，effect 仅客户端跑，无 hydration mismatch）、双语。
// 文案单一事实源 lib/supportTicket.js（本文件零 CJK，EN 模式泄漏由静态审计 + i18nEn.spec 双兜底）。
// 诚实降级：API 回 persisted:false（未配 Supabase）时成功面板必附「演示模式」披露；
// 未登录时「我的工单」显示登录引导，绝不静默显示空列表。
export default function SupportPage() {
  const { lang } = useLanguage();
  const L = supportTicketText(lang);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(null); // { id, persisted }
  const [error, setError] = useState("");
  const [tickets, setTickets] = useState(null); // null = 加载中
  const [authed, setAuthed] = useState(true);
  const [devMode, setDevMode] = useState(false);

  const fetchMine = useCallback(async () => {
    setTickets(null);
    try {
      const r = await fetch("/api/support", { credentials: "include" });
      if (r.status === 401) {
        setAuthed(false);
        setTickets([]);
        return;
      }
      setAuthed(true);
      const d = await r.json();
      setDevMode(Boolean(d && d.dev));
      setTickets(Array.isArray(d && d.items) ? d.items : []);
    } catch (_e) {
      setTickets([]);
    }
  }, []);

  useEffect(() => {
    fetchMine();
  }, [fetchMine]);

  async function handleSubmit(e) {
    e.preventDefault();
    setSending(true);
    setError("");
    const data = new FormData(e.currentTarget);
    try {
      const r = await fetch("/api/support", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: String(data.get("category") || ""),
          email: String(data.get("email") || ""),
          subject: String(data.get("subject") || ""),
          message: String(data.get("message") || ""),
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.status === 429) {
        setError(L.errors.rate_limited);
        return;
      }
      if (r.status === 202 && d && d.ok) {
        setSent({ id: String(d.id || ""), persisted: d.persisted === true });
        fetchMine(); // 已登录用户提交后刷新「我的工单」
        return;
      }
      setError(L.errors[d && d.error] || L.errors.generic);
    } catch (_e) {
      setError(L.errors.generic);
    } finally {
      setSending(false);
    }
  }
  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <Head>
        <title>{L.title} — Weacond</title>
        <meta name="description" content={L.subtitle} />
        <meta name="robots" content="index, follow" />
        <SeoHead title={L.title} description={L.subtitle} path="/support" />
      </Head>
      <Navbar />
      <section className="pt-28 pb-16 px-4">
        <div className="max-w-3xl mx-auto">
          <h1 className="text-3xl font-bold mb-4">{L.title}</h1>
          <p className="text-slate-600 mb-8">{L.intro}</p>

          <div className="grid md:grid-cols-2 gap-8 items-start">
            {/* 左栏：提交表单 / 成功面板 */}
            {sent ? (
              <div className="bg-emerald-50 text-emerald-800 p-6 rounded-xl border border-emerald-200 space-y-3">
                <p role="status">{L.success.replace("{id}", sent.id)}</p>
                {!sent.persisted && (
                  <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded p-3">
                    {L.successDemo}
                  </p>
                )}
                <button type="button" onClick={() => setSent(null)} className="text-sm underline hover:no-underline">
                  {L.another}
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="bg-white rounded-2xl p-8 shadow-sm border border-slate-100 space-y-4">
                <div>
                  <label htmlFor="support-category" className="block text-sm font-medium mb-1">{L.categoryLabel}</label>
                  <select id="support-category" name="category" required className="w-full px-4 py-2.5 border rounded-lg text-sm">
                    <option value="">{L.categoryPrompt}</option>
                    {TICKET_CATEGORIES.map((c) => (
                      <option key={c} value={c}>{L.categories[c]}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="support-email" className="block text-sm font-medium mb-1">{L.emailLabel}</label>
                  <input id="support-email" name="email" type="email" required placeholder={L.emailPlaceholder}
                    className="w-full px-4 py-2.5 border rounded-lg focus:ring-2 focus:ring-indigo-500 text-sm" />
                </div>
                <div>
                  <label htmlFor="support-subject" className="block text-sm font-medium mb-1">{L.subjectLabel}</label>
                  <input id="support-subject" name="subject" required maxLength={MAX_SUBJECT} placeholder={L.subjectPlaceholder}
                    className="w-full px-4 py-2.5 border rounded-lg focus:ring-2 focus:ring-indigo-500 text-sm" />
                </div>
                <div>
                  <label htmlFor="support-message" className="block text-sm font-medium mb-1">{L.messageLabel}</label>
                  <textarea id="support-message" name="message" rows={5} maxLength={MAX_MESSAGE} placeholder={L.messagePlaceholder}
                    className="w-full px-4 py-2.5 border rounded-lg focus:ring-2 focus:ring-indigo-500 text-sm resize-none" />
                </div>
                {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
                <button type="submit" disabled={sending}
                  className="w-full bg-indigo-600 text-white font-semibold py-2.5 rounded-lg hover:bg-indigo-500 transition-colors disabled:opacity-50">
                  {sending ? L.submitting : L.submit}
                </button>
              </form>
            )}

            {/* 右栏：我的工单（登录可见；诚实降级三分支：未登录 / dev / 空） */}
            <div>
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-xl font-bold">{L.myTickets}</h2>
                <button type="button" onClick={fetchMine} disabled={tickets === null}
                  className="text-sm text-blue-600 hover:underline disabled:opacity-50">
                  {L.refresh}
                </button>
              </div>
              {tickets === null ? (
                <p className="text-slate-400 text-sm">{L.loading}</p>
              ) : !authed ? (
                <p className="text-sm text-slate-500 bg-white border border-slate-100 rounded-xl p-4">
                  {L.loginRequired}{" "}
                  <Link href="/login" className="underline hover:no-underline text-indigo-600">{L.loginLink}</Link>
                </p>
              ) : devMode ? (
                <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-4">{L.devNote}</p>
              ) : tickets.length === 0 ? (
                <p className="text-slate-400 text-sm">{L.empty}</p>
              ) : (
                <ul className="space-y-3">
                  {tickets.map((t) => (
                    <li key={t.id} className="bg-white border border-slate-100 rounded-xl p-4 shadow-sm">
                      <div className="font-medium text-sm">{t.subject}</div>
                      <div className="text-xs text-slate-400 mt-1">
                        {L.statusLabels[t.status] || t.status} · {L.categories[t.category] || t.category} · {String(t.createdAt || "").slice(0, 10)}
                      </div>
                      {t.resolutionNote && (
                        <div className="text-xs text-slate-500 mt-2">{L.resolutionNote}: {t.resolutionNote}</div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      </section>
      <Footer />
    </div>
  );
}