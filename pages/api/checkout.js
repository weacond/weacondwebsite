export const config = { runtime: "edge" };
import { toEdge, readJsonBody } from "../../lib/edge-res.js";
export default toEdge(handler);
// 修复 Cloudflare edge 下 res.status().json() 的 500：包一层 toEdge，业务逻辑不变。见 lib/edge-res.js。

// Stripe Checkout 创建接口
// POST /api/checkout  { bookSlug: "equity-pricing" | "bundle-all", email: "user@example.com" }
// 返回 Stripe Checkout Session URL
//
// 动态定价：价格直接来自 lib/stripe.js 的 BOOK_CATALOG / BUNDLE，
// 不需要在 Stripe 后台预先创建 22 个产品。

import { createCheckoutSession } from "../../lib/stripe.js";
import { makeLimiter, getClientIp, rateLimitResponse } from "../../lib/rateLimit.js";

// 惰性限流器：首次请求时读 env，避免 Edge 冷启动期顶层 env 缺失。
// 支付创建是滥用 / 欺诈探测重灾区，默认 10/min（远低于 MCP 的 120），可经 env 调整。
let _limiter;
function getLimiter() {
  if (!_limiter) _limiter = makeLimiter(Number(process.env.CHECKOUT_RATE_LIMIT_PER_MIN) || 10);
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
  const { bookSlug, email } = body;
  if (!bookSlug || !email) {
    return res.status(400).json({ error: "Missing bookSlug or email" });
  }

  try {
    const session = await createCheckoutSession(bookSlug, email);
    res.status(200).json({ url: session.url });
  } catch (err) {
    const detail = err && err.message ? err.message : String(err);
    console.error("Stripe checkout error:", detail);
    res.status(500).json({ error: "Checkout failed", detail });
  }
}