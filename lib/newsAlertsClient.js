// lib/newsAlertsClient.js — 把前端突发新闻告警 best-effort 同步到 /api/news-alerts（落 Supabase news_alerts）
//
// 镜像 lib/alertsClient.js（价格告警同步）范式：取用户邮箱（登录态 Supabase session → localStorage weacond_user → null），
// POST /api/news-alerts。失败不阻断本地（localStorage）告警；SSR / 无 window → no-op。
// 这是把「仅 localStorage 的新闻告警」补到「服务端可被 cron 评估」的关键桥。
// 区别：news 告警形为 { ticker?, keywords?, severity?, active }（可仅关键词，无 ticker）。
import { getSupabaseClient } from "./supabase.js";

async function resolveUserEmail() {
  if (typeof window === "undefined") return null;
  // 1. 登录态：Supabase session
  try {
    const client = getSupabaseClient();
    if (client) {
      const { data } = await client.auth.getSession();
      if (data?.session?.user?.email) return String(data.session.user.email).trim().toLowerCase();
    }
  } catch {
    /* ignore */
  }
  // 2. 本地：localStorage weacond_user
  try {
    const raw = localStorage.getItem("weacond_user");
    if (raw) {
      const u = JSON.parse(raw);
      if (u?.email) return String(u.email).trim().toLowerCase();
    }
  } catch {
    /* ignore */
  }
  return null;
}

/**
 * best-effort 同步一条突发新闻告警到服务端。
 * @param {object} alert { ticker?, keywords?, severity?, active }
 * @param {"create"|"delete"} [action]
 * @returns {Promise<boolean>} 是否成功发起同步（失败/无 window → false，绝不抛）
 */
export async function syncNewsAlertToServer(alert, action = "create") {
  if (typeof window === "undefined") return false; // SSR / 无浏览器
  if (!alert || typeof alert !== "object") return false;
  const email = await resolveUserEmail();
  try {
    await fetch("/api/news-alerts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action,
        alert: { ...alert, active: action === "create" ? true : alert.active },
        email,
      }),
      credentials: "include",
    });
    return true;
  } catch {
    return false;
  }
}

// 测试用：导出邮箱解析（可注入 window/localStorage 单测其降级逻辑）。
export const __test = { resolveUserEmail };