// pages/api/push.js — Web Push 订阅管理（Edge，恒不 500，graceful 降级）
//
// 留存层：客户端订阅后 POST 本端点登记订阅；服务端（Cloudflare Cron / Worker）
// 之后用 VAPID 私钥向这些 endpoint 推送「价格告警 / 信号触发」通知。
//
// 流程（守护顺序，network-free 优先，镜像 /api/nps.js）：
//   非 POST     → 405
//   超限流(IP)  → 429（默认 30/min，挡刷）
//   action 非法 → 422（invalid_action，不回传请求内容）
//   合法        → 登记/注销 → 200（响应仅回 { ok, action }，不含订阅明文）
//
// 优雅降级：本端点零外部依赖即工作（订阅记入 Cloudflare Logs 台账）；如需持久化
// 到 Supabase 表，可在 isSupabaseConfigured() 为真时补 best-effort upsert。
// 单一事实源：lib/edge-res.js / lib/rateLimit.js / lib/errorEnvelope.js。

export const config = { runtime: "edge" };
import { toEdge, readJsonBody } from "../../lib/edge-res.js";
import { makeLimiter, getClientIp, rateLimitResponse } from "../../lib/rateLimit.js";
import { errorBody, logStructured } from "../../lib/errorEnvelope.js";
export default toEdge(handler);
// 修复 Cloudflare edge 下 res.status().json() 的 500：包一层 toEdge，业务逻辑不变。

// 惰性限流器：首次请求读 env，避免 Edge 冷启动期顶层 env 缺失。订阅/注销低频，默认 30/min。
let _limiter;
function getLimiter() {
  if (!_limiter) _limiter = makeLimiter(Number(process.env.PUSH_RATE_LIMIT_PER_MIN) || 30);
  return _limiter;
}

async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  // 限流（按客户端 IP，per-isolate）：挡刷订阅 / 对推送通道的 DoS
  const rl = getLimiter()(getClientIp(req));
  if (!rl.ok) return rateLimitResponse(res, rl);

  const body = await readJsonBody(req);
  const action = String((body && body.action) || "").toLowerCase();
  if (action !== "subscribe" && action !== "unsubscribe") {
    // 422：action 非法——不回传任何请求内容
    return res.status(422).json(errorBody("invalid_action"));
  }

  // 仅记录订阅端点 + 是否含 p256 密钥；PII（email 等）不入此通道
  const sub = body && body.subscription;
  logStructured(action === "subscribe" ? "push_subscribe" : "push_unsubscribe", {
    action,
    hasEndpoint: !!(sub && sub.endpoint),
    hasP256: !!(sub && sub.keys && sub.keys.p256),
  });

  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Robots", "noindex, nofollow");
  // 200：仅回状态，不含订阅明文
  res.status(200).json({ ok: true, action });
}