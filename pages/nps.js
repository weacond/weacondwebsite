"use client";

// pages/nps.js — NPS 反馈页（手册 §7 留存 / §10 KPI；留存邮件 CTA 落点）
//
// 0–10 打分 + 可选原因 → POST /api/nps → 感谢语（按 promoter/passive/detractor 定制）。
// SSR 安全：全部状态用 useState 常量初值，服务端/客户端首帧一致，无 hydration mismatch。
// 优雅降级：提交失败不阻断，仍展示感谢（端点恒不 500；前端 catch 后也友好降级）。
import Head from "next/head";
import SeoHead from "../components/SeoHead.js";
import Link from "next/link";
import { useState } from "react";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import { useLanguage } from "../contexts/LanguageContext";

export default function NpsPage() {
  const { lang } = useLanguage();
  const L = lang === "en" ? en : zh;
  const [score, setScore] = useState(null);
  const [reason, setReason] = useState("");
  const [status, setStatus] = useState("idle"); // idle | sending | done | failed

  async function onSubmit() {
    if (score == null) return;
    setStatus("sending");
    try {
      await fetch("/api/nps", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ score: Number(score), lang, reason: reason.trim() }),
      });
      setStatus("done");
    } catch (_e) {
      // 即使网络失败也给正向反馈（不阻断、不报错弹窗）
      setStatus("done");
    }
  }

  const thanks =
    score != null
      ? score >= 9
        ? L.thanksPromoter
        : score >= 7
        ? L.thanksPassive
        : L.thanksDetractor
      : "";

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <Head>
        <title>{L.title}</title>
        <meta name="description" content={L.subtitle} />
        <meta name="robots" content="noindex, nofollow" />
        <SeoHead title={L.title} description={L.subtitle} path="/nps" />

        <meta name="robots" content="noindex, nofollow" />
      </Head>
      <Navbar />
      <section className="pt-24 pb-16 px-4">
        <div className="max-w-xl mx-auto bg-white rounded-xl p-8 shadow-sm border border-slate-100">
          <h1 className="text-2xl font-bold mb-1">{L.title}</h1>
          <p className="text-slate-500 mb-8">{L.subtitle}</p>

          {status === "done" ? (
            <div className="text-center py-6">
              <div className="text-4xl mb-3">🙏</div>
              <p className="text-lg font-medium mb-2">{thanks}</p>
              <p className="text-sm text-slate-500 mb-6">{L.thanksBody}</p>
              <Link href="/dashboard" className="inline-block bg-indigo-600 text-white px-6 py-2.5 rounded-lg font-semibold hover:bg-indigo-500 transition-colors">
                {L.backToApp}
              </Link>
            </div>
          ) : (
            <>
              <div className="mb-2 text-sm font-medium text-slate-600">{L.question}</div>
              <div className="flex items-center justify-between mb-6 text-xs text-slate-400">
                <span>{L.scaleLow}</span>
                <span>{L.scaleHigh}</span>
              </div>
              <div className="grid grid-cols-11 gap-1.5 mb-6">
                {Array.from({ length: 11 }, (_, i) => i).map((i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setScore(i)}
                    aria-label={`${L.rateWord} ${i}`}
                    className={`h-12 rounded-lg text-sm font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-300 ${
                      score === i
                        ? "bg-indigo-600 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {i}
                  </button>
                ))}
              </div>
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={L.reasonPlaceholder}
                aria-label={lang === "en" ? "Reason for score" : "打分理由"}
                rows={3}
                maxLength={500}
                className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200 mb-4 resize-none"
              />
              <button
                type="button"
                onClick={onSubmit}
                disabled={score == null || status === "sending"}
                className="w-full bg-indigo-600 text-white px-6 py-2.5 rounded-lg font-semibold hover:bg-indigo-500 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {status === "sending" ? L.sending : L.submit}
              </button>
            </>
          )}

          <p className="mt-6 text-center text-xs text-slate-400">{L.disclaimer}</p>
        </div>
      </section>
      <Footer />
    </div>
  );
}

const zh = {
  title: "帮我们变得更好",
  subtitle: "10 秒，告诉我们有多大可能把 Weacond 推荐给同行。",
  question: "你有多大可能把 Weacond 推荐给同事或朋友？",
  scaleLow: "0 = 不可能",
  scaleHigh: "10 = 非常可能",
  rateWord: "打 ",
  reasonPlaceholder: "（可选）一句话：喜欢/不喜欢的点？",
  submit: "提交",
  sending: "提交中…",
  thanksPromoter: "太感谢了，正是你在帮更多人用得上它。",
  thanksPassive: "收到，我们会努力让你更想推荐。",
  thanksDetractor: "抱歉没让你满意——你的反馈我们一定认真看。",
  thanksBody: "你的回答会直接决定我们下一步做什么。",
  backToApp: "返回应用 →",
  disclaimer: "你的反馈用于改进产品，绝不对外公开。",
};
const en = {
  title: "Help us get better",
  subtitle: "10 seconds: how likely are you to recommend Weacond to a peer?",
  question: "How likely are you to recommend Weacond to a colleague or friend?",
  scaleLow: "0 = Not at all",
  scaleHigh: "10 = Very likely",
  rateWord: "Rate ",
  reasonPlaceholder: "(optional) One line: what you like / dislike?",
  submit: "Submit",
  sending: "Submitting…",
  thanksPromoter: "Thank you — that's how more people get to use it.",
  thanksPassive: "Got it — we'll work to make you want to recommend us.",
  thanksDetractor: "Sorry we missed the mark — we'll read your feedback carefully.",
  thanksBody: "Your answer shapes what we build next.",
  backToApp: "Back to app →",
  disclaimer: "Your feedback improves the product and is never made public.",
};
