// lib/useNewsAlerts.js — 突发新闻告警 React 钩子（localStorage 持久化 + best-effort 落库）
//
// 镜像 lib/alerts.js 的 useAlerts，区别：
//   - news 告警可「仅关键词」（无 ticker）；去重用 newsSignature（与 /api/news-alerts 的
//     onConflict "user_id,signature" 一致：同 signature 只保留最新一条）。
//   - 触发判定在「服务端 cron」（lib/newsDispatch + pages/api/cron/news-alerts：拉标题 → 命中 → VAPID 推送），
//     故本钩子只负责「存储 + 同步」，不提供客户端 matches（价格告警才有 matchesAny）。
//   - 落库走 lib/newsAlertsClient.syncNewsAlertToServer（best-effort，SSR/无 window 内部 no-op）。
//
// 纯逻辑（normalizeNewsAlert / newsSignature）在 lib/newsAlerts.js（单一事实源，供 tests 单测）；
// 本文件只在其上包一层 useSyncExternalStore 响应式 + SSR 安全（服务端 []），范式同 useAlerts。
import React from "react";
import { normalizeNewsAlert, newsSignature } from "./newsAlerts.js";
import { syncNewsAlertToServer } from "./newsAlertsClient.js";

const KEY = "weacond_news_alerts";
const listeners = new Set();
let cache = null;

function read() {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.map(normalizeNewsAlert).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function write(list) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* 忽略存储异常（隐私模式等） */
  }
  cache = list;
  listeners.forEach((l) => l());
}

function getSnapshot() {
  if (typeof window === "undefined") {
    cache = [];
    return cache;
  }
  if (cache === null) cache = read();
  return cache;
}

function subscribe(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

// 同一 signature 只保留最新一条（与 /api/news-alerts upsert onConflict 幂等语义一致）
function add(input) {
  const a = normalizeNewsAlert({ ...input, id: undefined, createdAt: undefined });
  if (!a) return getSnapshot();
  const sig = newsSignature(a);
  const next = [
    ...getSnapshot().filter((x) => newsSignature(x) !== sig),
    a,
  ];
  write(next);
  // best-effort 落库（fire-and-forget，不阻断 localStorage；SSR/无 window 时内部 no-op）
  if (typeof window !== "undefined") syncNewsAlertToServer(a, "create");
  return next;
}

function remove(id) {
  const removed = getSnapshot().find((x) => x.id === id);
  const next = getSnapshot().filter((x) => x.id !== id);
  write(next);
  // 删除时 best-effort 通知服务端（带被删告警的 ticker/keywords 供按 signature 定位）
  if (removed && typeof window !== "undefined") syncNewsAlertToServer(removed, "delete");
  return next;
}

/**
 * 响应式突发新闻告警钩子。
 * @returns {{ list: object[], count: number, has: (t:string)=>boolean,
 *             add: (i:object)=>void, remove: (id:string)=>void }}
 */
export function useNewsAlerts() {
  const list = React.useSyncExternalStore(subscribe, getSnapshot, () => []);
  return {
    list,
    count: list.length,
    has: (t) => {
      const tk = String(t || "").toUpperCase().trim();
      return list.some((a) => a.ticker === tk);
    },
    add,
    remove,
  };
}