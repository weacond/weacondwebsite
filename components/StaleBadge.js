"use client";
import { describeStaleness } from "../lib/pwa";

// 离线/回退缓存徽章：当行情来自 Service Worker 缓存（SW 回写 x-sw-stale 头）时显示，
// 让「离线也能看」这件事在 UI 上可感知、不误导。复用 lib/pwa.describeStaleness
// （单一事实源，已单测），各行情消费点共用，避免各自重复实现。
// 用法：<StaleBadge stale={res.headers.get("x-sw-stale") === "1"} at={Date.now()} lang={lang} />
export default function StaleBadge({ stale, at, lang }) {
  if (!stale) return null;
  const s = describeStaleness({ stale, fetchedAt: at, now: Date.now(), i18n: lang });
  if (!s.stale) return null;
  return (
    <span
      className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-amber-100 text-amber-700"
      title={s.title}
      aria-label={s.label}
    >
      {s.label}
    </span>
  );
}