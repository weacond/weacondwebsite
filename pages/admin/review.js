"use client";
// pages/admin/review.js — 审核后台：列投稿 + 状态流转（§8 护城河的人工闸门）。
// 客户端组件、SSR 安全（首帧 loading，effect 仅客户端跑，无 hydration mismatch）、双语。
// 动作按钮由 allowedTransitions(status) 决定（与 transitionReview 转移表单一事实源），
// 杜绝 UI 给出非法转移。审核员身份由 /api/admin/review 服务端白名单校验，前端只渲染。
import { useEffect, useState, useCallback } from "react";
import { useLanguage } from "../../contexts/LanguageContext";
import Head from "next/head";
import { allowedTransitions } from "../../lib/marketplace.js";

// 状态 + 动作的展示文案（中/英）
const STATUS_LABEL = {
  submitted: { zh: "待审", en: "Submitted" },
  pending: { zh: "人审中", en: "In review" },
  approved: { zh: "已上架", en: "Approved" },
  rejected: { zh: "已驳回", en: "Rejected" },
  offlined: { zh: "已下架", en: "Offlined" },
};
const ACTION_LABEL = {
  pending: { zh: "送人审", en: "To review" },
  rejected: { zh: "驳回", en: "Reject" },
  approved: { zh: "通过 / 上架", en: "Approve" },
  offlined: { zh: "下架", en: "Take down" },
  submitted: { zh: "重提", en: "Resubmit" },
};

// 审核页：把可复现性审计状态压成一行——让审核员「先审计后定夺」，闭合 续作⑧ 留的
// 「审计结果可被 review 人工流转消费」开放点。配色沿用详情页 IntegrityBadge 语义
// （reproduced 绿 / tampered 琥珀 / undetermined 灰；仅携带指纹未审→浅灰提示）。
function auditLine(bt, L) {
  const audit =
    bt && typeof bt === "object" && bt.audit && typeof bt.audit === "object" ? bt.audit : null;
  const when =
    audit && typeof audit.auditedAt === "string" ? " · " + audit.auditedAt.slice(0, 10) : "";
  if (audit) {
    if (audit.status === "reproduced")
      return <div className="text-emerald-700">✅ {L.auditReproduced}{when}</div>;
    if (audit.status === "tampered")
      return <div className="text-amber-700">⚠️ {L.auditTampered}{when}</div>;
    return <div className="text-slate-500">➖ {L.auditUndetermined}</div>;
  }
  // 仅携带完整性指纹、尚未被审核员审计（默认 / 向后兼容旧投稿）
  if (bt && typeof bt === "object" && bt.integrityFingerprint)
    return <div className="text-slate-400">{L.auditPending}</div>;
  return null;
}

export default function AdminReview() {
  const { lang } = useLanguage();
  const L = lang === "en" ? LOCALE_EN : LOCALE_ZH;
  const [items, setItems] = useState([]);
  const [status, setStatus] = useState(""); // 过滤
  const [msg, setMsg] = useState("");
  const [busyId, setBusyId] = useState("");
  const [loading, setLoading] = useState(true);
  const [auth, setAuth] = useState(null); // null=未知 / false=非审核员

  const fetchList = useCallback(async () => {
    setLoading(true);
    try {
      const url =
        "/api/admin/review" + (status ? "?status=" + encodeURIComponent(status) : "");
      const r = await fetch(url, { credentials: "include" });
      if (r.status === 401) {
        setAuth(false);
        setItems([]);
        return;
      }
      setAuth(true);
      const data = await r.json();
      setItems(Array.isArray(data.submissions) ? data.submissions : []);
    } catch (_e) {
      setMsg(L.err);
    } finally {
      setLoading(false);
    }
  }, [status, L.err]);

  useEffect(() => {
    fetchList();
    // 仅 status 变化时重拉
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  // 发起一次状态流转
  async function doTransition(it, to) {
    const note = window.prompt(L.notePrompt);
    // 取消（null）必须中止——此前 || "" 把取消当成空备注继续流转
    if (note === null) return;
    setBusyId(it.id);
    setMsg("");
    try {
      const r = await fetch("/api/admin/review", {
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
        setMsg(L.illegal + "（" + (d.message || d.error || "422") + "）");
        return;
      }
      if (!r.ok) {
        setMsg(L.err);
        return;
      }
      setMsg(L.done + " → " + STATUS_LABEL[to][lang]);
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

      {/* 过滤条 */}
      <div className="mb-4 flex items-center gap-3 text-sm">
        <label htmlFor="statusFilter">{L.filter}:</label>
        <select
          id="statusFilter"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="border rounded px-2 py-1"
        >
          <option value="">{L.all}</option>
          {["submitted", "pending", "approved", "rejected", "offlined"].map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s][lang]}
            </option>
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
          const acts = allowedTransitions(it.status);
          const stLabel = STATUS_LABEL[it.status] || STATUS_LABEL.submitted;
          return (
            <div key={it.id} className="border rounded-lg p-4 mb-3 bg-white shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-medium truncate">
                    {it.strategy_name || L.untitled}
                  </div>
                  <div className="text-xs text-slate-400 mt-0.5">
                    {it.creator_email || L.anonymous} · {it.category} · {it.risk_level}
                  </div>
                </div>
                <span
                  className="shrink-0 text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-600"
                  title={it.status}
                >
                  {stLabel[lang]}
                </span>
              </div>

              {/* 审核上下文 */}
              <div className="mt-2 text-xs text-slate-500 space-y-1">
                {Number(it.similarity_score) > 0 && (
                  <div>
                    {L.similarity}: {Math.round(Number(it.similarity_score) * 100)}%
                    {Number(it.similarity_score) >= 0.85 ? " ⚠" : ""}
                  </div>
                )}
                {it.review_note && <div>{L.note}: {it.review_note}</div>}
                {it.assumptions && it.assumptions.length > 0 && (
                  <div>{L.assumptions}: {it.assumptions.join("；")}</div>
                )}
                {it.description && <div className="line-clamp-3">{it.description}</div>}
                {auditLine(it.backtest, L)}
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
                      {(ACTION_LABEL[to] || { zh: to, en: to })[lang]}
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

const LOCALE_ZH = {
  title: "策略审核后台",
  sub: "审核创作者投稿的策略；通过 / 驳回 / 下架由你决定（平台保留仲裁权）。",
  filter: "按状态",
  all: "全部",
  refresh: "刷新",
  notReviewer: "你不是审核员。需把你的邮箱加入 ADMIN_EMAILS 白名单。",
  loading: "加载中…",
  empty: "没有待审投稿。",
  illegal: "非法转移",
  err: "操作失败，请重试。",
  done: "已更新",
  notePrompt: "审核备注（可空）：",
  untitled: "（未命名）",
  anonymous: "匿名",
  similarity: "相似度",
  note: "备注",
  assumptions: "假设",
  noAction: "该状态无可执行操作",
  auditReproduced: "已审计 · 可复现",
  auditTampered: "⚠ 指纹不符（待人审）",
  auditUndetermined: "审计无法判定",
  auditPending: "已携带可复现凭证，尚未审计",
};
const LOCALE_EN = {
  title: "Strategy Review Console",
  sub: "Review creator-submitted strategies; you decide approve / reject / takedown.",
  filter: "Filter",
  all: "All",
  refresh: "Refresh",
  notReviewer: "You are not a reviewer. Add your email to the ADMIN_EMAILS whitelist.",
  loading: "Loading…",
  empty: "No submissions to review.",
  illegal: "Illegal transition",
  err: "Action failed, please retry.",
  done: "Updated",
  notePrompt: "Review note (optional):",
  untitled: "(untitled)",
  anonymous: "anonymous",
  similarity: "Similarity",
  note: "Note",
  assumptions: "Assumptions",
  noAction: "No actions available for this state",
  auditReproduced: "Audited · Reproducible",
  auditTampered: "⚠ Fingerprint mismatch (needs review)",
  auditUndetermined: "Audit undetermined",
  auditPending: "Has reproducibility proof, not yet audited",
};

