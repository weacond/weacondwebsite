// lib/push.js — 客户端 Web Push 订阅
// 前端零密钥；VAPID 公钥来自 NEXT_PUBLIC_VAPID_PUBLIC_KEY（env）。
// 镜像 watchlist/alerts 风格：纯函数 urlBase64ToUint8Array 可单测；其余为浏览器 API 封装。
// SSR 安全：服务端 isPushSupported() 返回 false。

/**
 * 纯函数：URL-safe base64（VAPID 公钥形式）→ Uint8Array。
 * 先清洗只留合法 base64url 字符（容忍空白/换行），再补 padding 还原标准 base64。
 * atob 在浏览器 / Cloudflare Workers / Node 均为全局；非法输入 try/catch 返回空。
 */
export function urlBase64ToUint8Array(base64String) {
  const s = String(base64String || "").replace(/[^A-Za-z0-9\-_]/g, "");
  if (!s) return new Uint8Array(0);
  const padded = (s + "=".repeat((4 - (s.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  let raw;
  try {
    raw = atob(padded);
  } catch {
    return new Uint8Array(0);
  }
  const arr = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
  return arr;
}

/** 浏览器是否支持 Web Push（SSR 安全）。 */
export function isPushSupported() {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

/** 请求通知权限，返回 'granted'|'denied'|'prompt'|'unsupported'。 */
export async function requestPermission() {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  if (Notification.permission === "granted") return "granted";
  if (Notification.permission === "denied") return "denied";
  try {
    return await Notification.requestPermission();
  } catch {
    return "denied";
  }
}

/** 注册 / 获取 service worker。 */
export async function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) throw new Error("SW unsupported");
  return navigator.serviceWorker.register("/sw.js");
}

/** 当前推送订阅（JSON），无则 null。 */
export async function getCurrentSubscription() {
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return null;
    const sub = await reg.pushManager.getSubscription();
    return sub ? sub.toJSON() : null;
  } catch {
    return null;
  }
}

/**
 * 订阅 Web Push：请求权限 → 注册 SW → 用 VAPID 公钥 subscribe → 同步到 /api/push。
 * @returns {Promise<object>} 订阅 JSON
 */
export async function subscribeToPush(vapidPublicKey) {
  if (!isPushSupported()) throw new Error("push unsupported");
  const perm = await requestPermission();
  if (perm !== "granted") throw new Error(`permission:${perm}`);
  if (!vapidPublicKey) throw new Error("missing vapid key");
  const reg = await registerServiceWorker();
  const applicationServerKey = urlBase64ToUint8Array(vapidPublicKey);
  const sub = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey,
  });
  const json = sub.toJSON();
  // best-effort 同步到后端（失败不阻断本地订阅）
  try {
    await fetch("/api/push", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "subscribe", subscription: json }),
    });
  } catch {
    /* 网络/后端不可用时本地订阅仍有效 */
  }
  return json;
}

/**
 * 纯函数：推送订阅失败原因 → 诚实 UI 文案（zh/en）。
 * 错误源为本文件 subscribeToPush 抛出的三类（permission:* / missing vapid key / push unsupported）；
 * 未知错误统一兜底。无副作用、可单测（tests/pushError.test.mjs）。
 * 背景：watchlist 旧版 catch 静默回落 off，用户点「开启」后毫无反馈（违反本站诚实口径）。
 */
export function describePushError(err, lang = "zh") {
  const msg = String((err && err.message) || "");
  const en = lang === "en";
  if (msg === "permission:denied")
    return en
      ? "Notifications are blocked by the browser — allow them in site settings."
      : "通知被浏览器拦截——请在站点权限设置中允许通知。";
  if (msg.startsWith("permission:"))
    return en ? "Notification permission was not granted." : "尚未获得通知权限。";
  if (msg.includes("missing vapid key"))
    return en
      ? "Push is not configured yet (operator VAPID key missing)."
      : "推送服务尚未配置（运营 VAPID 密钥缺失）。";
  if (msg.includes("unsupported"))
    return en ? "This browser does not support Web Push." : "当前浏览器不支持网页推送。";
  return en ? "Subscription failed. Please try again." : "订阅失败，请重试。";
}

/** 取消订阅并同步到后端；无订阅则返回 false。 */
export async function unsubscribePush() {
  const sub = await getCurrentSubscription();
  if (!sub) return false;
  try {
    await sub.unsubscribe();
  } catch {
    /* ignore */
  }
  try {
    await fetch("/api/push", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "unsubscribe" }),
    });
  } catch {
    /* best-effort */
  }
  return true;
}