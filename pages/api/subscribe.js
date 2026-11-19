export const config = { runtime: "edge" };
import { toEdge, readJsonBody } from "../../lib/edge-res.js";
export default toEdge(handler);
// 修复 Cloudflare edge 下 res.status().json() 的 500：包一层 toEdge，业务逻辑不变。见 lib/edge-res.js。

// Stripe 订阅 Checkout 创建接口
// POST /api/subscribe  { plan: "basic" | "putseller" | "proquant", interval: "month" | "year", email: "..." }
// 返回 Stripe Checkout Session URL。动态定价来自 lib/stripe.js 的 PLAN_CATALOG，无需后台建产品。
//
// 守护顺序（与 /api/checkout 一致，network-free）：
//   非 POST        → 405
//   未配 Stripe    → 503 "Stripe not configured"
//   超限流(IP)     → 429 "Too many requests"（默认 10/min，防刷单 / 欺诈）
//   缺 plan/email  → 400 "Missing plan or email"
//   方案不可订阅   → 400 "Invalid plan"（free / enterprise / 未知 —— 绝不发起支付）

import { createSubscriptionSession, isSubscribable, isValidEmail } from "../../lib/stripe.js";
import { makeLimiter, getClientIp, rateLimitResponse } from "../../lib/rateLimit.js";

// 惰性限流器：首次请求时读 env，避免 Edge 冷启动期顶层 env 缺失。
// 订阅创建同样是滥用重灾区，默认 10/min，可经 env 调整。
let _limiter;
function getLimiter() {
  if (!_limiter) _limiter = makeLimiter(Number(process.env.SUBSCRIBE_RATE_LIMIT_PER_MIN) || 10);
  return _limiter;
}

async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  if (!process.env.STRIPE_SECRET_KEY) {
    return res.status(503).json({ error: "Stripe not configured" });
  }

  // 限流（按客户端 IP，per-isolate）：防刷单 / 欺诈探测
  const rl = getLimiter()(getClientIp(req));
  if (!rl.ok) return rateLimitResponse(res, rl);

  const body = await readJsonBody(req);
  const { plan, interval, email } = body;
  if (!plan || !email) {
    return res.status(400).json({ error: "Missing plan or email" });
  }
  if (!isSubscribable(plan)) {
    return res.status(400).json({ error: "Invalid plan" });
  }
  // 拒绝非法 email（防垃圾 email / 注入；细节只进日志，绝不回传客户端）
  if (!isValidEmail(email)) {
    return res.status(400).json({ error: "Invalid email" });
  }

  const iv = interval === "year" ? "year" : "month";
  try {
    const session = await createSubscriptionSession(plan, email, iv);
    res.status(200).json({ url: session.url });
  } catch (err) {
    console.error("Stripe subscription error:", err && err.message ? err.message : String(err));
    // 安全：不回传内部错误细节（避免泄漏 Stripe/服务信息），仅给通用消息
    res.status(500).json({ error: "Subscription failed" });
  }
}
