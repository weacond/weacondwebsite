// pages/api/alerts.js — 价格告警落库（POST 创建/删除 → Supabase price_alerts；GET 列本用户告警）
//
// 角色：把「用户在前端设的告警」持久化到 Supabase，使 cron 的 loadAlertsAndSubs 有数据可评估。
// 这是把告警从「仅 localStorage」补到「服务端可评估」的关键一环。镜像 /api/push、/api/subscribe 范式：
//   - 405 非 GET/POST；422 非法入参；绝不 500（缺表/缺密钥/无 Supabase → 优雅返回，best-effort 不阻断）。
//   - 隐私：GET 只列「本用户」（按 email/user）的告警；无身份 → 空列表（绝不向匿名泄露他人告警）。
//   - 用户身份：body.email 或 x-user-email / x-user-id header（由前端按 session→localStorage→prompt 解析后传入）。
import { getSupabaseServiceClient } from "../../lib/supabase.js";
import { makeLimiter, getClientIp, rateLimitResponse } from "../../lib/rateLimit.js";
import { toEdge, readJsonBody, getHeader } from "../../lib/edge-res.js";

// Edge 运行时声明（next-on-pages 硬性要求；旧写法 export const runtime 不被识别，见 lib/edge-res.js 头注）。
export const config = { runtime: "edge" };

const DIRECTIONS = ["above", "below"];

// 限流：写路由（POST 落库 Supabase）与读共用单桶，防单 IP / 匿名突发滥用。
// 限额可经 ALERTS_RATE_LIMIT_PER_MIN 覆写，默认 30/min（用户建/删告警的频率远低于此，不影响正常使用）。
// 惰性初始化：首次调用时读 env，故测试可在调用前注入限额（沿用 /api/auth、/api/subscribe 约定）。
let _alertsLimiter;
function getAlertsLimiter() {
  if (!_alertsLimiter) _alertsLimiter = makeLimiter(Number(process.env.ALERTS_RATE_LIMIT_PER_MIN) || 30);
  return _alertsLimiter;
}

// 轻量服务端校验（镜像 lib/alerts.js normalizeAlert，但不引入 React）：合法告警返回规范化对象，否则 null。
function normalizeAlertInput(a) {
  if (!a || typeof a !== "object") return null;
  const ticker = String(a.ticker || "").toUpperCase().replace(/[^A-Z0-9.\-]/g, "").trim();
  if (!ticker) return null;
  const price = Number(a.price);
  if (!Number.isFinite(price) || price <= 0) return null;
  const direction = String(a.direction || "").toLowerCase();
  if (!DIRECTIONS.includes(direction)) return null;
  const active = a.active === undefined ? true : a.active !== false;
  return { ticker, direction, price, active };
}

function resolveUser(body, req) {
  const fromBody = (body && (body.userId || body.email)) || null;
  if (fromBody) return String(fromBody).trim() || null;
  const hdr = getHeader(req.headers, "x-user-email") || getHeader(req.headers, "x-user-id");
  return hdr ? String(hdr).trim() || null : null;
}

async function handler(req, res) {
  const { method } = req;
  if (method !== "GET" && method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ ok: false, error: "method_not_allowed" });
  }

  // 限流：写路由优先拦截突发滥用，置于落库/查询之前。
  const rl = getAlertsLimiter()(getClientIp(req));
  if (!rl.ok) return rateLimitResponse(res, rl);

  // GET：列本用户告警（无身份 → 空，绝不泄露他人）。
  if (method === "GET") {
    const user = resolveUser({}, req);
    if (!user) return res.status(200).json({ ok: true, alerts: [], user: false });
    try {
      const client = getSupabaseServiceClient();
      if (!client) return res.status(200).json({ ok: true, alerts: [], dev: true });
      const { data } = await client.from("price_alerts").select("*").eq("user_id", user).eq("active", true);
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
  // 创建需合法告警；删除允许用 ticker/direction/id 定位（无完整告警也行）。
  if (action === "create") {
    const alert = normalizeAlertInput(body.alert || body);
    if (!alert) return res.status(422).json({ ok: false, error: "invalid_alert" });
    try {
      const client = getSupabaseServiceClient();
      if (!client) return res.status(200).json({ ok: true, stored: false, alert, dev: true });
      const { error } = await client
        .from("price_alerts")
        .upsert({ ...alert, user_id: user }, { onConflict: "ticker,direction,user_id" });
      if (error) console.error("[alerts-api] upsert 失败：", error.message);
      return res.status(200).json({ ok: true, stored: !error, alert });
    } catch (_e) {
      return res.status(200).json({ ok: true, stored: false, alert, dev: true });
    }
  }

  // 删除：按 ticker(+direction, +user_id) 定位（允许部分信息）。
  try {
    const client = getSupabaseServiceClient();
    if (!client) return res.status(200).json({ ok: true, removed: false, dev: true });
    const q = client.from("price_alerts");
    const delTicker = String((body.alert && body.alert.ticker) || "")
      .toUpperCase()
      .replace(/[^A-Z0-9.\-]/g, "")
      .trim();
    if (delTicker) q.eq("ticker", delTicker);
    const dir = String((body.alert && body.alert.direction) || "").toLowerCase();
    if (DIRECTIONS.includes(dir)) q.eq("direction", dir);
    if (user) q.eq("user_id", user);
    const { error } = await q.delete();
    if (error) console.error("[alerts-api] delete 失败：", error.message);
    return res.status(200).json({ ok: true, removed: !error });
  } catch (_e) {
    return res.status(200).json({ ok: true, removed: false, dev: true });
  }
}

// 修复 Cloudflare edge 下 res.status().json() 的 500：包一层 toEdge，业务逻辑不变（镜像 push.js 范式）。
export default toEdge(handler);
