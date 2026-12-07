// pages/api/cron/news-alerts.js — 突发新闻告警定时任务（无外部依赖，cron 直接触发；优雅降级绝不 500）
//
// 角色：突发新闻告警的「服务端主线」调度（平行 cron/alerts.js 价格主线）。
//   1. cronGuard：未配 secret 放行（dev/灰度）；配了则 header / Bearer / query ?token= 任一常量时间匹配。
//   2. 取「启用」的 news_alerts + push_subscriptions（getSupabaseServiceClient，best-effort，无库则空集 → 优雅跳过）。
//   3. 仅当有启用告警时 fetchHeadlines（注入式 GDELT 源；无配置/无网络则空集，绝不在无告警时触网）。
//   4. lib/newsDispatch.runNewsEvaluation：标题命中 → 为命中告警（载荷）经 makeVapidSender 广播。
//   5. markFired 更新 last_fired（NEWS_COOLDOWN_MS 节流，复用 shouldFireNow）；410 死订阅逐条清理。
//   6. 恒返回 200；无配置/无后端时 inert/preview（绝不在无配置时 500）。
//
// 隐私：仅把 alertId / ticker / 关键词 / 截断标题 推给订阅者；绝不回传/记录任何订阅明文或密钥。
// 注：与价格主线平行，不重构 runAlertEvaluation（保零回归）。

import { toEdge } from "../../../lib/edge-res.js";
import { getSupabaseServiceClient } from "../../../lib/supabase.js";
import { passesCronGuard } from "../../../lib/cronGuard.js";
import { makeVapidSender } from "../../../lib/pushSender.js";
import { fetchHeadlines } from "../../../lib/newsFeed.js";
import { runNewsEvaluation } from "../../../lib/newsDispatch.js";

// Edge 运行时声明（next-on-pages 硬性要求；缺它则本路由不进 edge 出包 → 构建失败/运行 500）。
export const config = { runtime: "edge" };

// 解析可选 JSON 字符串为对象（best-effort，绝不抛）；空/非法 → undefined
function parseJsonMaybe(v) {
  if (v == null) return undefined;
  if (typeof v === "object") return v;
  try {
    return JSON.parse(String(v));
  } catch (_e) {
    return undefined;
  }
}

// 取启用新闻告警 + 推送订阅；无后端/出错 → 空集（cron 不抛、不 500）
async function loadNewsAlertsAndSubs(client, alertsTable, subsTable) {
  if (!client) return { newsAlerts: [], subscriptions: [] };
  const rAlerts = await client.from(alertsTable).select("*").eq("active", true);
  if (!rAlerts || rAlerts.error) return { newsAlerts: [], subscriptions: [] };
  const newsAlerts = Array.isArray(rAlerts.data) ? rAlerts.data : [];
  if (newsAlerts.length === 0) return { newsAlerts, subscriptions: [] }; // 无告警 → 不必取订阅（也不触网）
  const rSubs = await client.from(subsTable).select("*");
  if (!rSubs || rSubs.error) return { newsAlerts, subscriptions: [] };
  const subscriptions = Array.isArray(rSubs.data) ? rSubs.data : [];
  return { newsAlerts, subscriptions };
}

async function handler(req, res) {
  const method = req.method || "GET";
  if (method !== "GET") {
    return res.status(405).json({ ok: false, error: "method_not_allowed" });
  }

  // cron 守卫：未配 secret 放行（dev/灰度）；配了则常量时间校验 header / Bearer / query ?token=（CF Cron 唯一通道）
  const cronSecret = process.env.NEWS_ALERTS_CRON_SECRET || process.env.ALERTS_CRON_SECRET || "";
  if (!passesCronGuard(req, cronSecret)) {
    return res.status(401).json({ ok: false, error: "unauthorized" });
  }

  const client = getSupabaseServiceClient();
  const alertsTable = process.env.NEWS_ALERTS_TABLE || "news_alerts";
  const subsTable = process.env.PUSH_SUBS_TABLE || "push_subscriptions";
  const source = process.env.NEWS_FEED_SOURCE || "gdelt";
  const apiKey = process.env.NEWS_FEED_API_KEY || "";
  const vapid = parseJsonMaybe(process.env.VAPID_PRIVATE_KEY);
  const cooldownMs = Number(process.env.NEWS_COOLDOWN_MS || process.env.ALERTS_COOLDOWN_MS || 0) > 0
    ? Number(process.env.NEWS_COOLDOWN_MS || process.env.ALERTS_COOLDOWN_MS || 0)
    : 0;

  const { newsAlerts, subscriptions } = await loadNewsAlertsAndSubs(client, alertsTable, subsTable);

  // 仅当有启用告警时才拉标题（无告警不触网；有告警但无源/无网络 → fetchHeadlines 优雅降级空集，绝不抛）
  let headlines = [];
  if (newsAlerts.length > 0) {
    headlines = await fetchHeadlines({ source, apiKey, limit: 100, fetch: globalThis.fetch });
  }
  const nowIso = new Date().toISOString();
  const nowMs = Date.parse(nowIso) || Date.now();

  const vapidInput = vapid || { privateKey: process.env.VAPID_PRIVATE_KEY, subject: process.env.VAPID_SUBJECT };
  const vapidSubject = process.env.VAPID_SUBJECT;
  const send = makeVapidSender(vapidInput, vapidSubject);
  const summary = await runNewsEvaluation({
    newsAlerts,
    headlines,
    subscriptions,
    send,
    lang: "zh",
    now: nowIso,
    nowMs,
    cooldownMs,
  });

  // 节流时间戳：对实际触发者 best-effort 写回 last_fired（与价格主线同款节流）
  if (newsAlerts.length > 0 && summary.fired > 0 && summary.dispatched > 0) {
    for (const a of newsAlerts) {
      if (summary.alerts.some((p) => p.ticker === (a.ticker || null))) {
        await markFired(client, a, alertsTable, nowIso);
      }
    }
  }

  // 410 Gone：best-effort 删除失效订阅（逐条，避免依赖 delete().in(...) 的 .in 支持）
  if (Array.isArray(summary.expiredSubscriptions) && summary.expiredSubscriptions.length > 0) {
    await deleteExpiredSubscriptions(summary.expiredSubscriptions, subsTable);
  }

  return res.status(200).json({
    ok: true,
    at: nowIso,
    live: client != null,
    summary,
    note: !cronSecret ? "未配置 NEWS_ALERTS_CRON_SECRET（或 ALERTS_CRON_SECRET）—— 本地/灰度放行；生产请配置以鉴权" : undefined,
  });
}

// 修复 Cloudflare edge 下 res.status().json() 的 500：包一层 toEdge，业务逻辑不变。见 lib/edge-res.js。
export default toEdge(handler);

// 把「本次触发」写回 last_fired（best-effort；cron 下次据此节流）
async function markFired(client, alert, alertsTable, nowIso) {
  if (!client || !alert) return;
  const id = alert.id != null ? alert.id : null;
  if (id == null) return; // 无稳定 id 则无法定位行，跳过（不写全表更新）
  const r = await client.from(alertsTable).update({ last_fired: nowIso }).eq("id", id);
  return r;
}

// 删除 410 失效订阅（best-effort；逐条，按 id 优先 / endpoint 回退）
export async function deleteExpiredSubscriptions(expired, subsTable) {
  if (!Array.isArray(expired) || expired.length === 0) return;
  const client = getSupabaseServiceClient();
  if (!client) return;
  for (const e of expired) {
    if (!e) continue;
    let r;
    if (e.id != null) r = await client.from(subsTable).delete().eq("id", e.id);
    else if (e.endpoint != null) r = await client.from(subsTable).delete().eq("endpoint", e.endpoint);
    if (!r || r.error) continue; // 单条失败不阻断其余
  }
}

// 测试用：导出 loader（便于注入 client 单测；生产恒无注入 → 走原逻辑）
export { loadNewsAlertsAndSubs };