// pages/api/news-alerts.js — 突发新闻告警落库（POST 创建/删除 → Supabase news_alerts；GET 列本用户告警）
//
// 镜像 pages/api/alerts.js（价格告警落库），区别：
//   - 创建/删除键为 signature（= ticker + 排序关键词），支持「仅关键词」告警（无 ticker）。
//   - 规范化经 lib/newsAlerts.createNewsAlert / newsSignature（单一事实源，避免重复逻辑）。
//
// 设计（镜像 /api/alerts.js、/api/push 范式）：
//   - 405 非 GET/POST；422 非法入参；绝不 500（缺表/缺密钥/无 Supabase → 优雅返回，best-effort 不阻断）。
//   - 隐私：GET 只列「本用户」告警；无身份 → 空列表（绝不向匿名泄露他人告警）。
//   - 用户身份：body.email / body.userId 或 x-user-email / x-user-id header（前端按 session 解析后传入）。
import { getSupabaseServiceClient } from "../../lib/supabase.js";
import { createNewsAlert, newsSignature } from "../../lib/newsAlerts.js";
import { makeLimiter, getClientIp, rateLimitResponse } from "../../lib/rateLimit.js";
import { toEdge, readJsonBody, getHeader } from "../../lib/edge-res.js";

// Edge 运行时声明（next-on-pages 硬性要求；旧写法 export const runtime 不被识别，见 lib/edge-res.js 头注）。
export const config = { runtime: "edge" };

// 限流：镜像 /api/alerts.js 范式，写路由（POST 落库 news_alerts）与读共用单桶。
// 限额可经 NEWS_ALERTS_RATE_LIMIT_PER_MIN 覆写，默认 30/min。惰性初始化（沿用 /api/auth 约定）。
let _newsAlertsLimiter;
function getNewsAlertsLimiter() {
  if (!_newsAlertsLimiter) _newsAlertsLimiter = makeLimiter(Number(process.env.NEWS_ALERTS_RATE_LIMIT_PER_MIN) || 30);
  return _newsAlertsLimiter;
}

// 轻量服务端用户解析（镜像 /api/alerts.js resolveUser）。
function resolveUser(body, req) {
  const fromBody = (body && (body.userId || body.email)) || null;
  if (fromBody) return String(fromBody).trim() || null;
  const hdr = (req && req.headers) ? (getHeader(req.headers, "x-user-email") || getHeader(req.headers, "x-user-id")) : null;
  return hdr ? String(hdr).trim() || null : null;
}

async function handler(req, res) {
  const TABLE = process.env.NEWS_ALERTS_TABLE || "news_alerts";
  const { method } = req;
  if (method !== "GET" && method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ ok: false, error: "method_not_allowed" });
  }

  // 限流：写路由优先拦截突发滥用，置于落库/查询之前。
  const rl = getNewsAlertsLimiter()(getClientIp(req));
  if (!rl.ok) return rateLimitResponse(res, rl);

  // GET：列本用户告警（无身份 → 空，绝不泄露他人）。
  if (method === "GET") {
    const user = resolveUser({}, req);
    if (!user) return res.status(200).json({ ok: true, alerts: [], user: false });
    try {
      const client = getSupabaseServiceClient();
      if (!client) return res.status(200).json({ ok: true, alerts: [], dev: true });
      const { data } = await client.from(TABLE).select("*").eq("user_id", user).eq("active", true);
      return res.status(200).json({ ok: true, alerts: Array.isArray(data) ? data : [], user: true });
    } catch (_e) {
      return res.status(200).json({ ok: true, alerts: [], dev: true });
    }
  }

  // POST：创建 / 删除。
  // Edge 兼容：Cloudflare 下 req.body 是 ReadableStream，不能 JSON.parse(req.body)；
  // readJsonBody 统一解析（非法 JSON → {} → 落入下方 action 校验 → 422，语义不变）。
  const body = await readJsonBody(req);
  const action = String((body && body.action) || "").toLowerCase();
  if (action !== "create" && action !== "delete") {
    return res.status(422).json({ ok: false, error: "action_must_be_create_or_delete" });
  }

  const user = resolveUser(body, req);

  if (action === "create") {
    const alert = createNewsAlert(body.alert || body);
    if (!alert) return res.status(422).json({ ok: false, error: "invalid_alert" });
    const signature = newsSignature(alert);
    try {
      const client = getSupabaseServiceClient();
      if (!client) return res.status(200).json({ ok: true, stored: false, alert, signature, dev: true });
      const { error } = await client
        .from(TABLE)
        .upsert({ ...alert, user_id: user, signature }, { onConflict: "user_id,signature" });
      if (error) console.error("[news-alerts-api] upsert 失败：", error.message);
      return res.status(200).json({ ok: true, stored: !error, alert, signature });
    } catch (_e) {
      return res.status(200).json({ ok: true, stored: false, alert, signature, dev: true });
    }
  }

  // 删除：优先按 id 定位；否则按 signature（+ user_id，若有）定位。
  try {
    const client = getSupabaseServiceClient();
    if (!client) return res.status(200).json({ ok: true, removed: false, dev: true });
    const q = client.from(TABLE);
    const id = body.id != null ? String(body.id) : null;
    if (id) q.eq("id", id);
    else {
      const signature = newsSignature(body.alert || body);
      if (signature) q.eq("signature", signature);
      if (user) q.eq("user_id", user);
    }
    const { error } = await q.delete();
    if (error) console.error("[news-alerts-api] delete 失败：", error.message);
    return res.status(200).json({ ok: true, removed: !error });
  } catch (_e) {
    return res.status(200).json({ ok: true, removed: false, dev: true });
  }
}

// 修复 Cloudflare edge 下 res.status().json() 的 500：包一层 toEdge，业务逻辑不变（镜像 push.js 范式）。
export default toEdge(handler);