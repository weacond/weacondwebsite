// lib/alerts.js — 价格告警（price alerts / Web Push 触发条件）
// 纯前端、零密钥：用 localStorage 持久化用户对标的设的「突破/跌破」告警。
// 镜像 lib/watchlist.js 范式：useSyncExternalStore 响应式 + SSR 安全（服务端 []）。
//
// 设计：纯逻辑（normalizeAlert / createAlert / evaluateAlert / matchesAny）不依赖
// React/DOM，供 tests/alerts.test.mjs 单测；响应式钩子 useAlerts 复用同一套纯函数。
// 这是 Web Push 的「触发条件层」——服务/Worker 端（Cloudflare Cron 轮询行情 + 用
// VAPID 私钥推送）比对 evaluateAlert，命中即推送；本文件只定义「什么算触发」。

import React from "react";

import { syncAlertToServer } from "./alertsClient.js";

const KEY = "weacond_alerts";
const listeners = new Set();
let cache = null;

const DIRECTIONS = ["above", "below"];

/** 规范化一条告警；非法（非对象 / ticker 非字母数字 / price 非正数 / direction 非法）返回 null。 */
export function normalizeAlert(a) {
  if (!a || typeof a !== "object") return null;
  const ticker = String(a.ticker || "").toUpperCase().replace(/[^A-Z0-9.\-]/g, "").trim();
  if (!ticker) return null;
  const price = Number(a.price);
  if (!Number.isFinite(price) || price <= 0) return null;
  const direction = String(a.direction || "").toLowerCase();
  if (!DIRECTIONS.includes(direction)) return null;
  const active = a.active !== false; // 默认开启
  return {
    id: String(a.id || `${ticker}-${direction}-${Math.round(price)}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`),
    ticker,
    direction,
    price,
    active,
    createdAt: a.createdAt || new Date().toISOString(),
  };
}

/** 由输入创建一条告警（生成 id + createdAt）；非法输入返回 null。 */
export function createAlert(input) {
  return normalizeAlert({ ...input, id: undefined, createdAt: undefined });
}

/**
 * 单条告警是否触发：above → 现价 ≥ 阈值；below → 现价 ≤ 阈值；仅 active 告警参与。
 * @returns {boolean}
 */
export function evaluateAlert(alert, price) {
  const a = normalizeAlert(alert);
  if (!a || a.active === false) return false;
  const p = Number(price);
  if (!Number.isFinite(p)) return false;
  return a.direction === "above" ? p >= a.price : p <= a.price;
}

/** 给定现价，返回其中触发的告警数组（空数组 = 无一触发）。 */
export function matchesAny(alerts, price) {
  const p = Number(price);
  if (!Number.isFinite(p)) return [];
  const arr = Array.isArray(alerts) ? alerts : [];
  return arr.filter((a) => evaluateAlert(a, p));
}

// ── 存储（localStorage，SSR 安全；镜像 watchlist.js）────────────────────────────
function read() {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.map(normalizeAlert).filter(Boolean) : [];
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

// 同一 (ticker, direction) 只保留最新一条：新增时覆盖旧的同向告警
function add(input) {
  const a = createAlert(input);
  if (!a) return getSnapshot();
  const next = [
    ...getSnapshot().filter((x) => !(x.ticker === a.ticker && x.direction === a.direction)),
    a,
  ];
  write(next);
  // best-effort 落库（fire-and-forget，不阻断 localStorage；SSR/无 window 时内部 no-op）。
  if (typeof window !== "undefined") syncAlertToServer(a, "create");
  return next;
}

function remove(id) {
  const removed = getSnapshot().find((x) => x.id === id);
  const next = getSnapshot().filter((x) => x.id !== id);
  write(next);
  // 删除时 best-effort 通知服务端（带上被删告警的 ticker/direction 供定位）。
  if (removed && typeof window !== "undefined") syncAlertToServer(removed, "delete");
  return next;
}

/**
 * 响应式告警钩子
 * @returns {{ list: object[], count: number, has: (t:string)=>boolean, add: (i:object)=>void,
 *             remove: (id:string)=>void, matches: (price:number)=>object[] }}
 */
export function useAlerts() {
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
    matches: (p) => matchesAny(list, p),
  };
}