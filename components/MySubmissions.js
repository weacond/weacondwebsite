"use client";

// components/MySubmissions.js — 「我的投稿」列表（手册 §8 闭环：投完能查状态）
//
// 纯客户端：mount 时 GET /api/marketplace（credentials: include 带 cookie 归属）。
// SSR 安全：初始态恒为常量（loading），服务端/客户端首帧一致 → 无 hydration mismatch；
// effect 仅客户端跑，按 trigger 变化（每次成功投稿 +1）重新拉取。
// 隐私：端点只回本人投稿元数据 + 状态（listMySubmissions 已脱重文本 + 他人 PII）。
import { useEffect, useState } from "react";
import Link from "next/link";

// 状态徽章：颜色 + 文案
const STATUS = {
  submitted: { zh: "待审", en: "Queued", cls: "bg-indigo-50 text-indigo-700" },
  pending: { zh: "人审中", en: "In review", cls: "bg-amber-50 text-amber-700" },
  approved: { zh: "已上架", en: "Live", cls: "bg-emerald-50 text-emerald-700" },
  rejected: { zh: "已驳回", en: "Rejected", cls: "bg-red-50 text-red-700" },
  offlined: { zh: "已下架", en: "Offlined", cls: "bg-slate-100 text-slate-500" },
};

const LO = {
  zh: {
    title: "我的投稿",
    loading: "加载中…",
    empty: "还没有投稿。提交后，审核状态会显示在这里。",
    err: "暂时无法加载，请稍后刷新。",
    auth: "登录后即可查看你的投稿状态。",
    goLogin: "去登录",
    submitted: "提交于",
    reviewed: "审核于",
    similarity: "相似度",
  },
  en: {
    title: "My submissions",
    loading: "Loading…",
    empty: "No submissions yet. Once you submit, review status appears here.",
    err: "Couldn't load right now. Please refresh later.",
    auth: "Sign in to view your submission status.",
    goLogin: "Sign in",
    submitted: "Submitted",
    reviewed: "Reviewed",
    similarity: "Similarity",
  },
};

function fmtDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString();
}

// state: "loading" | "ok" | "auth" | "err"
export default function MySubmissions({ lang = "zh", trigger = 0 }) {
  const L = LO[lang] || LO.zh;
  const [state, setState] = useState("loading");
  const [items, setItems] = useState([]);

  useEffect(() => {
    let alive = true;
    setState("loading");
    fetch("/api/marketplace", {
      method: "GET",
      credentials: "include",
      headers: { accept: "application/json" },
    })
      .then((r) => {
        if (!alive) return;
        if (r.status === 401) {
          setState("auth");
          return;
        }
        if (r.status === 429 || !r.ok) {
          setState("err");
          return;
        }
        return r.json().catch(() => ({ submissions: [] }));
      })
      .then((data) => {
        if (!alive || !data) return;
        setItems(Array.isArray(data.submissions) ? data.submissions : []);
        setState("ok");
      })
      .catch(() => {
        if (alive) setState("err");
      });
    return () => {
      alive = false;
    };
  }, [trigger]);

  return (
    <div className="mt-8 border-t border-slate-100 pt-6">
      <h2 className="text-sm font-semibold text-slate-700 mb-3">{L.title}</h2>

      {state === "loading" && <p className="text-sm text-slate-400">{L.loading}</p>}

      {state === "auth" && (
        <div className="rounded-lg p-3 bg-amber-50 text-amber-700 text-sm">
          <div>{L.auth}</div>
          <Link href="/login" className="inline-block mt-2 font-semibold underline">
            {L.goLogin} →
          </Link>
        </div>
      )}

      {state === "err" && <p className="text-sm text-slate-400">{L.err}</p>}

      {state === "ok" &&
        (items.length === 0 ? (
          <p className="text-sm text-slate-400">{L.empty}</p>
        ) : (
          <ul className="space-y-2">
            {items.map((it, i) => {
              const s = STATUS[it.status] || STATUS.submitted;
              const showNote =
                (it.status === "rejected" || it.status === "offlined") && it.review_note;
              return (
                <li
                  key={(it.id || i) + "-" + it.strategy_name}
                  className="rounded-lg border border-slate-100 p-3 text-sm"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-800">{it.strategy_name || "—"}</span>
                    <span className={`text-xs px-2 py-0.5 rounded-full ${s.cls}`}>
                      {lang === "en" ? s.en : s.zh}
                    </span>
                  </div>
                  {showNote && (
                    <p className="mt-1 text-xs text-slate-500">
                      {it.review_note}
                    </p>
                  )}
                  <div className="mt-1 text-xs text-slate-400 flex flex-wrap gap-x-3">
                    <span>
                      {it.reviewed_at ? L.reviewed : L.submitted}{" "}
                      {fmtDate(it.reviewed_at || it.submitted_at)}
                    </span>
                    {Number(it.similarity_score) > 0 && (
                      <span>
                        {L.similarity} {Math.round(Number(it.similarity_score) * 100)}%
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        ))}
    </div>
  );
}
