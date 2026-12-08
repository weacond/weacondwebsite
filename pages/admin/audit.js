"use client";
// pages/admin/audit.js — 可复现性审计后台（§8「反"展示 A、卖 B"」闸门的可操作入口）。
// 镜像 pages/admin/review.js：客户端组件、SSR 安全、双语本地 i18n。
//   · 取投稿列表复用 /api/admin/review（与审核后台同源）；
//   · 「审计/重审」POST /api/admin/audit：重算 SHA-256 指纹并与存储逐字比对 →
//     reproduced / tampered / undetermined。
// 设计取向（与后端一致）：审计【只记录】（落 backtest.audit，供市场徽章三态透出），
// 【不自动改 status】——是否据此下架/通过仍由 /admin/review 决定（保留人工仲裁权）；
// 重算用默认 preset、无网络、确定性（与 /submit 取指纹同路径）。
// 鉴权：审核员白名单由服务端校验（resolveEmail + isReviewer），前端只渲染；收到 401 即标记非审核员。
import { useEffect, useState, useCallback } from "react";
import { useLanguage } from "../../contexts/LanguageContext";
import Head from "next/head";

// 三态配色（全字面 Tailwind 类，JIT 不识别动态拼接 → 逐态写死）
const AUDIT_META = {
  reproduced: { icon: "✅", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  tampered: { icon: "⚠️", cls: "bg-rose-50 text-rose-700 border-rose-200" },
  undetermined: { icon: "➖", cls: "bg-slate-50 text-slate-600 border-slate-200" },
};

// 64 位指纹只显示首/尾片段（完整值留后端，UI 只需可辨认）
function shortFp(fp) {
  if (!fp || typeof fp !== "string") return "—";
  if (fp.length <= 20) return fp;
  return fp.slice(0, 10) + "…" + fp.slice(-8);
}

export default function AdminAudit() {
  const { lang } = useLanguage();
  const L = lang === "en" ? LOCALE_EN : LOCALE_ZH;
  const [items, setItems] = useState([]);
  const [status, setStatus] = useState(""); // 过滤
  const [msg, setMsg] = useState("");
  const [busyId, setBusyId] = useState("");
  const [loading, setLoading] = useState(true);
  const [auth, setAuth] = useState(null); // null=未知 / false=非审核员
  const [results, setResults] = useState({}); // id -> 最新 auditRecord（本次会话重算结果）

  const fetchList = useCallback(async () => {
    setLoading(true);
    try {
      const url = "/api/admin/review" + (status ? "?status=" + encodeURIComponent(status) : "");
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

  // 触发一次可复现性审计（POST /api/admin/audit，服务端重算 + 落 backtest.audit）
  async function doAudit(it) {
    setBusyId(it.id);
    setMsg("");
    try {
      const r = await fetch("/api/admin/audit", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: it.id }),
      });
      if (r.status === 401) {
        setAuth(false);
        return;
      }
      if (r.status === 404) {
        // 字典值带未闭合的左括号（中英各一），这里补上对应的右括号
        setMsg(L.notFound + " " + it.id + (lang === "en" ? ")" : "）"));
        return;
      }
      if (r.status === 502) {
        setMsg(L.dbErr);
        return;
      }
      if (!r.ok) {
        setMsg(L.err);
        return;
      }
      const d = await r.json();
      const rec = d.auditRecord || d.audit || null;
      if (rec) setResults((prev) => ({ ...prev, [it.id]: rec }));
      setMsg(L.done + "（" + (rec ? (AUDIT_META[rec.status]?.icon || "") + " " + rec.status : "?") + "）");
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
      <p className="text-sm text-slate-500 mb-4">{L.sub}</p>
      <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded p-3 mb-6">{L.note}</p>

      {/* 过滤条 */}
      <div className="mb-4 flex items-center gap-3 text-sm">
        <label htmlFor="auditStatusFilter">{L.filter}:</label>
        <select
          id="auditStatusFilter"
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
        <p className="text-amber-700 bg-amber-50 border border-amber-200 rounded p-4">{L.notReviewer}</p>
      )}

      {loading && auth !== false && <p className="text-slate-400">{L.loading}</p>}
      {!loading && auth !== false && items.length === 0 && <p className="text-slate-400">{L.empty}</p>}

      {/* 列表：每行可触发审计 + 展示最新审计结果 */}
      {!loading &&
        auth !== false &&
        items.map((it) => {
          const stLabel = STATUS_LABEL[it.status] || STATUS_LABEL.submitted;
          // 优先本次会话重算结果；否则回退到投稿里已存的 backtest.audit（若有）
          const storedAudit =
            it.backtest && typeof it.backtest === "object" && it.backtest.audit
              ? it.backtest.audit
              : null;
          const rec = results[it.id] || storedAudit || null;
          const meta = rec ? AUDIT_META[rec.status] || AUDIT_META.undetermined : null;
          return (
            <div key={it.id} className="border rounded-lg p-4 mb-3 bg-white shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-medium truncate">{it.strategy_name || L.untitled}</div>
                  <div className="text-xs text-slate-400 mt-0.5">
                    {it.category} · {it.risk_level}
                  </div>
                </div>
                <span
                  className="shrink-0 text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-600"
                  title={it.status}
                >
                  {stLabel[lang]}
                </span>
              </div>

              {/* 审计结果 */}
              {rec ? (
                <div className="mt-3">
                  <span
                    className={"inline-block text-xs px-2 py-0.5 rounded-full border " + meta.cls}
                  >
                    {meta.icon}{" "}
                    {AUDIT_LABEL[rec.status] ? AUDIT_LABEL[rec.status][lang] : rec.status}
                  </span>
                  <div className="mt-2 text-xs text-slate-500 space-y-0.5 font-mono">
                    <div>
                      {L.expected}: {shortFp(rec.expected)}
                    </div>
                    <div>
                      {L.reported}: {shortFp(rec.reported)}
                    </div>
                    {rec.reason && (
                      <div className="text-slate-400">
                        {L.reason}: {rec.reason}
                      </div>
                    )}
                    <div className="text-slate-400 not-italic">
                      {L.engine}: {rec.engine || "—"} · {L.preset}: {rec.preset || "—"} ·{" "}
                      {L.auditor}: {rec.auditor || "—"} ·{" "}
                      {rec.auditedAt ? new Date(rec.auditedAt).toLocaleString() : "—"}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="mt-3 text-xs text-slate-400">{L.noAudit}</div>
              )}

              {/* 动作：审计/重审 */}
              <div className="mt-3">
                <button
                  onClick={() => doAudit(it)}
                  disabled={busyId === it.id}
                  className="text-xs px-3 py-1 rounded bg-slate-800 text-white hover:bg-slate-700 disabled:opacity-50"
                >
                  {rec ? L.reaudit : L.audit}
                </button>
              </div>
            </div>
          );
        })}
    </main>
  );
}

const STATUS_LABEL = {
  submitted: { zh: "待审", en: "Submitted" },
  pending: { zh: "人审中", en: "In review" },
  approved: { zh: "已上架", en: "Approved" },
  rejected: { zh: "已驳回", en: "Rejected" },
  offlined: { zh: "已下架", en: "Offlined" },
};

const AUDIT_LABEL = {
  reproduced: { zh: "可复现", en: "Reproduced" },
  tampered: { zh: "疑似篡改", en: "Tampered" },
  undetermined: { zh: "无法判定", en: "Undetermined" },
};

const LOCALE_ZH = {
  title: "策略可复现性审计",
  sub: "对投稿重算 SHA-256 指纹并与存储逐字比对，验证「展示的绩效与配方一致」——§8 反『展示 A、卖 B』的护城河闸门。",
  note: "审计只「记录」（落 backtest.audit，供市场徽章三态透出），不自动改状态；是否据此下架/通过仍由审核后台（/admin/review）决定，平台保留仲裁权。重算用默认 preset、无网络、确定性。",
  filter: "按状态",
  all: "全部",
  refresh: "刷新",
  notReviewer: "你不是审核员。需把你的邮箱加入 ADMIN_EMAILS 白名单。",
  loading: "加载中…",
  empty: "没有可审计的投稿。",
  notFound: "投稿/回测不存在（id:",
  dbErr: "审计写入失败，请重试。",
  err: "操作失败，请重试。",
  done: "已审计",
  audit: "审计",
  reaudit: "重新审计",
  expected: "重算指纹",
  reported: "存储指纹",
  reason: "原因",
  engine: "引擎",
  preset: "preset",
  auditor: "审计员",
  noAudit: "尚无审计记录",
  untitled: "（未命名）",
};
const LOCALE_EN = {
  title: "Strategy Reproducibility Audit",
  sub: "Recompute each submission's SHA-256 fingerprint and compare it byte-for-byte against the stored one — the §8 moat gate against 'show A, sell B'.",
  note: "Auditing only records (into backtest.audit, surfaced as the market badge's three states); it never changes status automatically. Whether to take down / approve stays with the review console (/admin/review) — the platform keeps arbitration. Recompute is offline, deterministic.",
  filter: "Filter",
  all: "All",
  refresh: "Refresh",
  notReviewer: "You are not a reviewer. Add your email to the ADMIN_EMAILS whitelist.",
  loading: "Loading…",
  empty: "No submissions to audit.",
  notFound: "Submission/backtest not found (id:",
  dbErr: "Audit write failed, please retry.",
  err: "Action failed, please retry.",
  done: "Audited",
  audit: "Audit",
  reaudit: "Re-audit",
  expected: "Recomputed",
  reported: "Stored",
  reason: "Reason",
  engine: "Engine",
  preset: "Preset",
  auditor: "Auditor",
  noAudit: "No audit record yet",
  untitled: "(untitled)",
};


