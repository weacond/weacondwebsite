// pages/api/cron/alerts/health.js — 告警管线「健康检查」端点（运维可观测；恒 200，绝不含 PII/密钥）
//
// 角色：与主触发端点 /api/cron/alerts（pages/api/cron/alerts.js）并存的运维探针。
// 背景：本管线已两次「静默失效」（schema↔代码契约漂移；Web Push crypto 密钥上下文 bug），
//   都靠人工在 staging 跑通才暴露。本端点让运维在「放量前」一眼看清管线是否真正配好、是否在册，
//   把「静默不投递」从「事后发现」变「事前可查」。
//
// 设计（镜像项目「未配置即 inert + 绝不 500 + 隐私」范式）：
//   - 恒 200：任何异常都降级为诚实 health（绝不 500，镜像主端点 catch→200）。
//   - 隐私：响应只含布尔检查 + 计数 + 缺失项 + 人读告警；绝不含 VAPID 密钥 / 订阅 endpoint / 用户 PII。
//   - 守卫：与主端点同款（见 lib/cronGuard.js）——配了 ALERTS_CRON_SECRET 则需匹配 header 或 query token，
//     未配则放行（dev/灰度）。健康数据低敏（仅布尔 + 计数），但保持同款守卫以求一致。
//
// 检查项：
//   critical（缺任一 → ok=false，管线无法真正投递）：supabase / vapid / priceSource
//   warn（缺仅告警，dev 可放行）：cronSecret
//   - supabase     : getSupabaseServiceClient() 可用（否则读不到订阅/告警）
//   - vapid        : VAPID_PRIVATE_KEY + VAPID_SUBJECT 皆非空（否则推送退化为 inert 预览）
//   - priceSource  : ALPHA_VANTAGE_API_KEY 非空（否则取价降级 mock，告警基于演示数据触发）
//   - cronSecret   : ALERTS_CRON_SECRET 非空（否则 /api/cron/alerts 处于开放）
//
// 路由：GET /api/cron/alerts/health（与 /api/cron/alerts 同级共存，互不干扰）
// 复用：lib/edge-res.js 的 toEdge（修复 Cloudflare edge res.status().json() 的 500）；lib/supabase.js 的 service client。
export const config = { runtime: "edge" };
import { toEdge } from "../../../../lib/edge-res.js";
import { getSupabaseServiceClient } from "../../../../lib/supabase.js";
// 内部触发守卫（header + query-token，单一事实源；与 cron/alerts.js 共用 lib/cronGuard.js）。
import { passesCronGuard } from "../../../../lib/cronGuard.js";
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
    // 节流：同一告警两次推送最小间隔 ms；<=0（默认）= 不节流。建议 1800000(30min) 防轰炸
    // （仍触发的告警每轮重复推送）。仅进 advisory 检查（warn，不置 ok:false；0 是合法默认）。
    cooldownMs: Number(process.env.ALERTS_COOLDOWN_MS) > 0 ? Number(process.env.ALERTS_COOLDOWN_MS) : 0,
  };
}

// 内部触发守卫：见 lib/cronGuard.js（header + query-token 三来源；单一事实源，与主端点共用）。
// 探针低敏（仅布尔 + 计数），但保持同款守卫以求一致；Cloudflare Cron 走 query token。

// 纯：由各检查输入算健康对象（无 IO、无 PII，可单测）。
// critical = [supabase, vapid, priceSource]：缺任一 → ok=false（管线无法真正投递）。
// cronSecret 缺失仅进 warnings（dev/灰度可放行开放端点，不算 critical）。
export function computeAlertsHealth(input) {
  const c = input || {};
  const checks = {
    supabase: !!c.supabase,
    vapid: !!(c.vapidPrivateKey && c.vapidSubject),
    priceSource: !!c.priceSource,
    cronSecret: !!c.cronSecret,
    // 节流 advisory（同 cronSecret：warn 不置 ok:false）：cooldownMs>0 才视为开启；缺省 0=不节流。
    cooldown: Number(c.cooldownMs) > 0,
  };
  const missing = ["supabase", "vapid", "priceSource"].filter((k) => !checks[k]);
  const warnings = [];
  if (!checks.supabase) warnings.push("supabase: service client 不可用，读不到订阅/告警");
  if (!checks.vapid) warnings.push("vapid: 缺 VAPID_PRIVATE_KEY 或 VAPID_SUBJECT，推送退化为 inert 预览");
  if (!checks.priceSource)
    warnings.push("priceSource: 无 ALPHA_VANTAGE_API_KEY，取价降级 mock（告警将基于演示数据触发）");
  if (!checks.cronSecret)
    warnings.push("cronSecret: ALERTS_CRON_SECRET 未配置，/api/cron/alerts 处于开放（仅 dev/灰度可接受）");
  if (!checks.cooldown)
    warnings.push("cooldown: ALERTS_COOLDOWN_MS 未配置(=0)，仍触发的告警每轮重复推送（轰炸风险；建议 1800000=30min）");
  const toInt = (v) => (Number(v) > 0 ? Math.floor(Number(v)) : 0);
  return {
    ok: missing.length === 0,
    service: "alerts-cron",
    checks,
    missing,
    warnings,
    counts: {
      alerts: toInt(c.alertsCount),
      subscriptions: toInt(c.subscriptionsCount),
    },
  };
}

// best-effort 计数：缺 client / 出错 / 表不存在 → 0（绝不抛，镜像主端点 loadAlertsAndSubs 的 graceful）。
async function loadCounts(subsTable, alertsTable) {
  const client = getSupabaseServiceClient();
  if (!client) return { alerts: 0, subscriptions: 0 };
  try {
    const [a, s] = await Promise.all([
      client.from(alertsTable).select("*").limit(10000),
      client.from(subsTable).select("*").limit(10000),
    ]);
    return {
      alerts: Array.isArray(a && a.data) ? a.data.length : 0,
      subscriptions: Array.isArray(s && s.data) ? s.data.length : 0,
    };
  } catch (_e) {
    /* 表不存在 / schema 不符 / 网络 → 0（graceful，绝不 500） */
    return { alerts: 0, subscriptions: 0 };
  }
}

async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  const cfg = env();
  // 与主端点同款守卫：配了 secret 则需匹配，否则放行（dev/灰度）。
  if (cfg.cronSecret && !passesCronGuard(req, cfg.cronSecret)) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Robots", "noindex, nofollow");
    return res.status(401).json({ error: "unauthorized" });
  }
  try {
    const client = getSupabaseServiceClient();
    const counts = client
      ? await loadCounts(cfg.subsTable, cfg.alertsTable)
      : { alerts: 0, subscriptions: 0 };
    const health = computeAlertsHealth({
      supabase: !!client,
      vapidPrivateKey: cfg.vapidPrivateKey,
      vapidSubject: cfg.vapidSubject,
      priceSource: cfg.alphaKey,
      cronSecret: cfg.cronSecret,
      cooldownMs: cfg.cooldownMs,
      alertsCount: counts.alerts,
      subscriptionsCount: counts.subscriptions,
    });
    health.time = new Date().toISOString();
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Robots", "noindex, nofollow");
    return res.status(200).json(health);
  } catch (_e) {
    // 任何意外都降级为 200 + 诚实 health（绝不 500，镜像主端点）
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Robots", "noindex, nofollow");
    return res.status(200).json({
      ok: false,
      service: "alerts-cron",
      checks: { supabase: false, vapid: false, priceSource: false, cronSecret: false, cooldown: false },
      missing: ["supabase", "vapid", "priceSource"],
      warnings: ["internal_error"],
      counts: { alerts: 0, subscriptions: 0 },
      time: new Date().toISOString(),
    });
  }
}
