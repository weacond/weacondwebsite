// pages/api/cron/macro-briefing.js — 宏观简报定时推送（波九；镜像 cron/news-alerts.js 范式；优雅降级绝不 500）
//
// 角色：宏观简报（PLAN §3.2「突发消息/宏观简报」）的服务端主线调度。
//   1. cronGuard：MACRO_BRIEFING_CRON_SECRET || ALERTS_CRON_SECRET；未配放行（dev/灰度）+ note。
//   2. 取 push_subscriptions（getSupabaseServiceClient best-effort；无库 → 空集 → inert，**不触网**）。
//   3. collectMacroIndicators：无 FRED/AV key → 对应源完全不触网；单源失败 → 诚实 null。
//   4. buildMacroBriefing（lib/macroBriefing 纯组合，恒含免责声明）→ makeVapidSender 广播。
//   5. 诚实闸门：liveCount < MACRO_BRIEFING_MIN_LIVE_FACTORS（默认 3）→ inert insufficient_live_data，
//      **绝不用演示默认值冒充实时简报**（§0{gggg} 同口径）。
//   6. 410 死订阅 best-effort 逐条清理（与 news-alerts 同语义）。
//   7. 恒返回 200 {ok, at, live, lang, briefing(投影), summary}；无配置/无后端时 inert，绝不 500。
//
// 隐私：响应/日志只含聚合事实（计数/固定 reason 键/死订阅 {id,endpoint}），零 PII、零订阅密钥。
// 幂等：payload.tag = macro-briefing-<date>，同日重复触发在浏览器/OS 层覆盖（不刷屏）。

import { toEdge } from "../../../lib/edge-res.js";
import { getSupabaseServiceClient } from "../../../lib/supabase.js";
import { passesCronGuard } from "../../../lib/cronGuard.js";
import { makeVapidSender } from "../../../lib/pushSender.js";
import { collectMacroIndicators } from "../../../lib/macroBriefingData.js";
import { buildMacroBriefing, runMacroBriefingDispatch } from "../../../lib/macroBriefing.js";

// Edge 运行时声明（next-on-pages 硬性要求；缺它则本路由不进 edge 出包 → 构建失败/运行 500）。
export const config = { runtime: "edge" };

// 解析可选 JSON 字符串为对象（best-effort，绝不抛）；空/非法 → undefined（与 cron/news-alerts.js 同款）
function parseJsonMaybe(v) {
  if (v == null) return undefined;
  if (typeof v === "object") return v;
  try {
    return JSON.parse(String(v));
  } catch (_e) {
    return undefined;
  }
}

// 取推送订阅；无后端/出错 → 空集（cron 不抛、不 500）
export async function loadPushSubscriptions(client, subsTable) {
  if (!client) return [];
  const r = await client.from(subsTable).select("*");
  if (!r || r.error) return [];
  return Array.isArray(r.data) ? r.data : [];
}

// 删除 410 失效订阅（best-effort；逐条，按 id 优先 / endpoint 回退；
// 与 cron/news-alerts.js deleteExpiredSubscriptions 同形——跨路由不互相 import，保各自零回归）
export async function deleteExpiredPushSubscriptions(expired, subsTable) {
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

async function handler(req, res) {
  const method = req.method || "GET";
  if (method !== "GET") {
    return res.status(405).json({ ok: false, error: "method_not_allowed" });
  }

  // cron 守卫：未配 secret 放行（dev/灰度）；配了则常量时间校验 header / Bearer / query ?token=（CF Cron 唯一通道）
  const cronSecret = process.env.MACRO_BRIEFING_CRON_SECRET || process.env.ALERTS_CRON_SECRET || "";
  if (!passesCronGuard(req, cronSecret)) {
    return res.status(401).json({ ok: false, error: "unauthorized" });
  }

  const client = getSupabaseServiceClient();
  const subsTable = process.env.PUSH_SUBS_TABLE || "push_subscriptions";
  const lang = process.env.MACRO_BRIEFING_LANG === "en" ? "en" : "zh";
  const minLiveRaw = Number(process.env.MACRO_BRIEFING_MIN_LIVE_FACTORS);
  const minLive = Number.isFinite(minLiveRaw) && minLiveRaw > 0 ? minLiveRaw : 3;
  const nowIso = new Date().toISOString();
  const note = !cronSecret
    ? "未配置 MACRO_BRIEFING_CRON_SECRET（或 ALERTS_CRON_SECRET）—— 本地/灰度放行；生产请配置以鉴权"
    : undefined;

  // 无订阅者 → inert，**不触网**（没人在听就没必要采数；省 FRED/AV 配额）
  const subscriptions = await loadPushSubscriptions(client, subsTable);
  if (subscriptions.length === 0) {
    return res.status(200).json({
      ok: true,
      at: nowIso,
      live: client != null,
      lang,
      briefing: null,
      summary: {
        subscribers: 0,
        delivered: 0,
        skipped: 0,
        failed: 0,
        skipReasons: {},
        expiredSubscriptions: [],
        preview: true,
        reason: "no_subscribers",
      },
      note,
    });
  }

  // 数据采集（无 key → 不触网；单源失败 → 诚实 null）→ 组合简报 → 广播
  const collected = await collectMacroIndicators({
    fredKey: process.env.FREDSERIESKEY || process.env.ALPHA_VANTAGE_API_KEY || "",
    alphaKey: process.env.ALPHA_VANTAGE_API_KEY || "",
  });
  const briefing = buildMacroBriefing({
    indicators: collected.indicators,
    trends: collected.trends,
    asOf: collected.asOf,
    lang,
    nowIso,
  });

  const vapid = parseJsonMaybe(process.env.VAPID_PRIVATE_KEY);
  const vapidInput = vapid || { privateKey: process.env.VAPID_PRIVATE_KEY, subject: process.env.VAPID_SUBJECT };
  const send = makeVapidSender(vapidInput, process.env.VAPID_SUBJECT);
  const summary = await runMacroBriefingDispatch({ briefing, subscriptions, send, now: nowIso, minLive });

  // 410 Gone：best-effort 清理死订阅（避免每次 cron 都对失效端点白打一发）
  if (Array.isArray(summary.expiredSubscriptions) && summary.expiredSubscriptions.length > 0) {
    await deleteExpiredPushSubscriptions(summary.expiredSubscriptions, subsTable);
  }

  // 投影：响应只含聚合事实（零 PII：无订阅内容/密钥/用户数据）
  const projection = briefing
    ? {
        date: briefing.date,
        regime: briefing.regime,
        riskScore: briefing.riskScore,
        dataStatus: briefing.dataStatus,
        liveCount: briefing.liveCount,
      }
    : null;

  return res.status(200).json({
    ok: true,
    at: nowIso,
    live: client != null,
    lang,
    briefing: projection,
    summary,
    note,
  });
}

// 修复 Cloudflare edge 下 res.status().json() 的 500：包一层 toEdge，业务逻辑不变。见 lib/edge-res.js。
export default toEdge(handler);