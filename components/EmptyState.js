"use client";

// components/EmptyState.js — 空态友好组件（薄封装，文案来自 lib/emptyState.js 单一事实源）
//
// 把冷空态（"暂无持仓"）渲染成：图标 + 温暖标题 + 一句鼓励 + 单一 CTA。
// 用法：<EmptyState kind="positions" lang={lang} />
//   kind 见 lib/emptyState.js 的 EMPTY_KINDS；未知 kind 自动回退兜底文案。
//   cta={false} 可隐藏 CTA（例如已在 /paper 页内、CTA 会指回本页时）。
//   title/body 可覆盖文案但保留视觉骨架。
// 无障碍：图标 aria-hidden（纯装饰），文案为可读文本；CTA 为可聚焦的链接/按钮。

import Link from "next/link";
import { emptyState } from "../lib/emptyState";

const CTA_CLS =
  "inline-block mt-4 bg-indigo-600 text-white font-semibold py-2 px-5 rounded-lg text-sm hover:bg-indigo-500 transition-colors";

export default function EmptyState({ kind, lang = "zh", cta, title, body, className = "" }) {
  const s = emptyState(kind, { lang });
  // cta===false → 隐藏；否则用该 kind 自带 CTA（_default 无 CTA 则不渲染）。
  const showCta = cta !== false && s.cta;

  return (
    <div role="status" aria-live="polite" className={`text-center py-10 px-4 ${className}`}>
      <div aria-hidden="true" className="text-3xl mb-3 select-none">
        {s.icon}
      </div>
      <p className="font-semibold text-slate-700 text-base mb-1.5">{title || s.title}</p>
      <p className="text-sm text-slate-500 max-w-md mx-auto leading-relaxed">
        {body || s.body}
      </p>
      {showCta && (
        <Link href={s.cta.href} className={CTA_CLS} aria-label={s.cta.label}>
          {s.cta.label}
        </Link>
      )}
    </div>
  );
}
