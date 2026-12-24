// pages/api/cron/alerts.js — 价格告警「定时评估 + 推送」触发端点（Edge，恒 200，graceful）
//
// 角色：价格告警主线的「调度入口」。Cloudflare Cron Trigger（或任意外部 cron）周期 GET 本端点，
// 它负责：① 取订阅 + 告警 → ② 取各 ticker 现价 → ③ 评估触发 → ④ 经 VAPID 推送命中者。
// 复用纯逻辑单一事实源：lib/priceResolver.resolvePrices（取价）+ lib/alertDispatch.runAlertEvaluation（评估+分发）。
//
// 设计（镜像项目「未配置即 inert」范式，如 /api/send-digest.js）：
//   - 全程优雅降级：缺 Supabase / 缺价格源 / 缺 VAPID → 返回 preview 汇总，绝不抛、绝不 500。
//   - 安全：本端点为内部触发，配 ALERTS_CRON_SECRET 时任一来源匹配即放行——header（x-cron-secret /
//     Authorization: Bearer，外部 cron 可设）或 query（?token= / ?x-cron-secret=，Cloudflare Cron 唯一通道）；
//     未配 secret 则放行（便于本地/灰度），但打 warn 日志——生产务必配置（守卫见 lib/cronGuard.js）。
//   - 隐私：响应只含汇总计数 + 触发标的，绝不含订阅明文 / 用户 PII / 密钥。
//
// 上线三要件（缺一不可，缺则本端点恒 preview）：
//   1) Supabase 表存「订阅 + 告警」（PUSH_SUBS_TABLE / ALERTS_TABLE，schema 见下，best-effort 读取）；
//   2) 价格源：ALPHA_VANTAGE_API_KEY（否则 resolvePrices 走 mock，live=false）；
//   3) VAPID：VAPID_PRIVATE_KEY + VAPID_SUBJECT（否则 send 退化为 inert 预览）。
//      已接 lib/pushSender.js（VAPID + ECDH-ES + A256GCM 自门控发送器）；密钥形态 PEM 或 JWK 串皆可。
//      注：crypto 路径已实现 + 自门控，但端到端送达需在 staging 用真实订阅端点验证后再放量。
//   4) 节流（可选）：ALERTS_COOLDOWN_MS（同一告警两次推送最小间隔 ms；缺省 0 = 不节流，行为不变）。
//      有实际分发时 cron best-effort 回写 last_fired，使下一轮在窗口内被 shouldFireNow 跳过（防轰炸）。
//   5) 死订阅清理：sendWebPush 对 410 Gone（订阅过期/被取消）标记 skipped；runAlertEvaluation 收集进
//      summary.expiredSubscriptions，cron best-effort 删除，避免每轮重试同一死端点（缺 Supabase 则跳过）。
//
// 守护顺序（network-free 优先）：
//   非 GET        → 405
//   有 secret 不符 → 401
//   合法          → 加载 + 取价 + 评估 + 分发 → 200 { ok, summary }

export const config = { runtime: "edge" };
import { toEdge, readJsonBody } from "../../../lib/edge-res.js";
import { getSupabaseServiceClient } from "../../../lib/supabase.js";
import { resolvePrices } from "../../../lib/priceResolver.js";
import { runAlertEvaluation } from "../../../lib/alertDispatch.js";
import { makeVapidSender } from "../../../lib/pushSender.js";
// 内部触发守卫（header + query-token，单一事实源；Cloudflare Cron 只能走 query，见 lib/cronGuard.js）。
import { passesCronGuard } from "../../../lib/cronGuard.js";
export default toEdge(handler);
// 修复 Cloudflare edge 下 res.status().json() 的 500：包一层 toEdge，业务逻辑不变。见 lib/edge-res.js。

// VAPID 私钥形态归一：JWK 串 → 解析为对象（pushSender 的 JWK 路径）；PEM 串 → 原样透传（PEM 路径）；
// 缺失 → ""（sendWebPush 的 no_vapid 降级）。镜像 news-alerts.js / macro-briefing.js 的同名本地 helper。
function parseJsonMaybe(v) {
  if (v == null) return undefined;
  if (typeof v === "object") return v;
  try {
    return JSON.parse(String(v));
  } catch (_e) {
    return undefined;
  }
}

// 惰性读 env（避免 edge 冷启动期顶层 env 缺失）。
function env() {
  return {
    cronSecret: process.env.ALERTS_CRON_SECRET || "",
    subsTable: process.env.PUSH_SUBS_TABLE || "push_subscriptions",
    alertsTable: process.env.ALERTS_TABLE || "price_alerts",
    vapidPrivateKey: parseJsonMaybe(process.env.VAPID_PRIVATE_KEY) || process.env.VAPID_PRIVATE_KEY || "",
    vapidSubject: process.env.VAPID_SUBJECT || "",
    alphaKey: process.env.ALPHA_VANTAGE_API_KEY || "",
    // 节流：同一告警两次推送最小间隔 ms；<=0（默认）= 不节流（行为不变）。建议 1800000(30min) 防轰炸。
    cooldownMs: Number(process.env.ALERTS_COOLDOWN_MS) > 0 ? Number(process.env.ALERTS_COOLDOWN_MS) : 0,
  };
}

// 内部触发守卫：见 lib/cronGuard.js（header + query-token 三来源；单一事实源，与健康端点共用）。
// Cloudflare Cron Trigger 不能设 header，配了 ALERTS_CRON_SECRET 时定时触发须用
// ?token=<secret> 或 ?x-cron-secret=<secret> 携带（见 lib/cronGuard.js）。

// best-effort 从 Supabase 读订阅 + 告警；未配置 / 出错 / 表不存在 → 空数组（绝不抛）。
async function loadAlertsAndSubs() {
  const client = getSupabaseServiceClient();
  if (!client) return { alerts: [], subscriptions: [] };
  const cfg = env();
  try {
    const [alertsRes, subsRes] = await Promise.all([
      client.from(cfg.alertsTable).select("*").limit(5000),
      client.from(cfg.subsTable).select("*").limit(5000),
    ]);
    const alerts = (alertsRes && alertsRes.data) || [];
    const subscriptions = (subsRes && subsRes.data) || [];
    return { alerts: Array.isArray(alerts) ? alerts : [], subscriptions: Array.isArray(subscriptions) ? subscriptions : [] };
  } catch (_e) {
    // 表不存在 / schema 不符 / 网络 → 优雅降级为空（graceful，绝不 500）
    console.warn("[alerts-cron] load failed, using empty sets", _e && _e.message);
    return { alerts: [], subscriptions: [] };
  }
}

// VAPID 推送器：VAPID 已配则走 lib/pushSender.js 真实自门控发送器（规范 crypto，绝不发半成品）；
// 未配 → 返回 null（runAlertEvaluation 自动退化为 preview）。密钥形态：PEM 直传；JSON 串解析为 JWK。
function makeSender() {
  const cfg = env();
  if (!cfg.vapidPrivateKey || !cfg.vapidSubject) return null;
  let keyInput = cfg.vapidPrivateKey;
  const trimmed = String(cfg.vapidPrivateKey).trim();
  if (!trimmed.startsWith("-----")) {
    try {
      keyInput = JSON.parse(trimmed); // JWK 串
    } catch (_e) {
      keyInput = cfg.vapidPrivateKey; // 非 PEM 非合法 JSON，原样传（importVapidPrivateKey 会判 null）
    }
  }
  return makeVapidSender(keyInput, cfg.vapidSubject);
}

// 节流回写：把本轮触发标的的 last_fired 更新为 nowIso（best-effort，绝不抛、绝不阻断 cron）。
// 逐条 (ticker, direction) 更新匹配行；缺 client / 写入失败 → 静默跳过（graceful，镜像全局「绝不 500」）。
async function markFired(firedEntries, nowIso, alertsTable) {
  const client = getSupabaseServiceClient();
  if (!client) return;
  for (const f of firedEntries || []) {
    if (!f || !f.ticker || !f.direction) continue;
    try {
      await client
        .from(alertsTable)
        .update({ last_fired: nowIso })
        .eq("ticker", String(f.ticker).toUpperCase())
        .eq("direction", String(f.direction));
    } catch (_e) {
      /* best-effort：回写失败不影响本轮已成功的推送，也不影响 cron 200 */
    }
  }
}

// 清理 410 死订阅：best-effort 逐条删（优先按 id，回退按 endpoint），缺 client / 单条失败 → 静默跳过。
// 入参为 summary.expiredSubscriptions（仅 { id?, endpoint }，绝不含订阅 keys 会话密钥）。
// 镜像 markFired 的 graceful 范式：绝不阻断 cron 200、绝不 500。导出供 tests/cronAlerts 直测。
export async function deleteExpiredSubscriptions(expired, subsTable) {
  const client = getSupabaseServiceClient();
  if (!client) return;
  for (const e of expired || []) {
    if (!e) continue;
    const id = e.id != null ? e.id : null;
    const endpoint = e.endpoint != null ? e.endpoint : null;
    if (id == null && endpoint == null) continue; // 既无 id 又无 endpoint → 无从定位，跳过
    try {
      let q = client.from(subsTable).delete();
      if (id != null) q = q.eq("id", String(id));
      else q = q.eq("endpoint", String(endpoint));
      await q;
    } catch (_e) {
      /* best-effort：单条删除失败不影响其余死订阅的清理，也不影响 cron 200 */
    }
  }
}

async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }
  // 兼容 body 携带（部分 cron 用 POST）：读但不强依赖
  await readJsonBody(req).catch(() => ({}));

  const cfg = env();
  if (cfg.cronSecret && !passesCronGuard(req, cfg.cronSecret)) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Robots", "noindex, nofollow");
    return res.status(401).json({ error: "unauthorized" });
  }
  if (cfg.cronSecret) {
    // 配了 secret 才走「校验通过」分支；未配则放行（dev/灰度），打 warn 提示生产须配
    console.warn("[alerts-cron] ALERTS_CRON_SECRET not set — endpoint is open (dev/preview only)");
  }

  try {
    const { alerts, subscriptions } = await loadAlertsAndSubs();
    // 取价：仅对告警涉及的 ticker
    const tickers = Array.from(
      new Set(
        (Array.isArray(alerts) ? alerts : [])
          .map((a) => (a && a.ticker ? String(a.ticker).toUpperCase() : ""))
          .filter(Boolean),
      ),
    );
    const { prices, live } =
      tickers.length > 0
        ? await resolvePrices(tickers, {
            source: "alphaVantage",
            apiKey: cfg.alphaKey || undefined,
            concurrency: 5,
          })
        : { prices: {}, live: false };

    // 同一时刻一致地喂给评估（节流需要 nowMs 与 nowIso 同源）
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    const summary = await runAlertEvaluation({
      alerts,
      prices,
      subscriptions,
      send: makeSender(),
      now: nowIso,
      nowMs,
      cooldownMs: cfg.cooldownMs, // <=0（默认）= 不节流，行为不变
    });

    // 节流回写：本轮有实际分发时，best-effort 把触发标的的 last_fired 更新为 nowIso，
    // 使下一轮在 cooldownMs 窗口内被 shouldFireNow 跳过（复用 schema 的 last_fired 列，防轰炸）。
    // 缺 Supabase / 写入失败 → .catch 静默跳过（绝不阻断 cron、绝不 500）。
    if (summary.dispatched > 0 && cfg.cooldownMs > 0) {
      await markFired(summary.alerts, nowIso, cfg.alertsTable).catch(() => {});
    }

    // 清理 410 死订阅：厂商回 410 Gone（订阅过期/被取消）时，best-effort 删掉死订阅，避免下轮 cron
    // 反复重试同一过期端点。缺 Supabase / 删除失败 → 静默跳过（绝不阻断 cron 200）。
    if (summary.expiredSubscriptions && summary.expiredSubscriptions.length > 0) {
      await deleteExpiredSubscriptions(summary.expiredSubscriptions, cfg.subsTable).catch(() => {});
    }

    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Robots", "noindex, nofollow");
    return res.status(200).json({ ok: true, live, summary });
  } catch (_e) {
    // 任何意外都降级为 200 + preview，绝不让 cron 报 500
    console.warn("[alerts-cron] evaluation failed", _e && _e.message);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Robots", "noindex, nofollow");
    return res.status(200).json({
      ok: false,
      summary: {
        evaluated: 0,
        fired: 0,
        subscribers: 0,
        dispatched: 0,
        preview: true,
        reason: "internal_error",
        alerts: [],
      },
    });
  }
}
