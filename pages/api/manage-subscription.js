export const config = { runtime: "edge" };
import { toEdge } from "../../lib/edge-res.js";
export default toEdge(handler);
// 修复 Cloudflare edge 下 res.status().json() 的 500：包一层 toEdge，业务逻辑不变。见 lib/edge-res.js。

// POST /api/manage-subscription — 为当前用户创建 Stripe Billing Portal 会话（管理/取消/升级订阅）。
//
// 流程：cookie 解析 email（同 /api/purchases）→ getUserSubscriptions 取【有效订阅】的
//       customer_id → createBillingPortalSession → 返回 { url } 供前端 window.location 跳转。
//
// 降级（绝不泄漏、绝不 500 给空壳）：
//   - 非 POST → 405；
//   - 未配 STRIPE_SECRET_KEY → 503（前端降级为「暂未开放」）；
//   - 未登录/无法解析 email → 401；
//   - 无有效订阅 → 409（没有可管理的对象，前端引导去定价页订阅）。

import { resolveEmail } from "../../lib/resolveEmail.js";
import { getUserSubscriptions } from "../../lib/ebookStore.js";
import { createBillingPortalSession } from "../../lib/stripe.js";
import { makeLimiter, getClientIp, rateLimitResponse } from "../../lib/rateLimit.js";

// 限流：Billing Portal 会话创建为高成本/罕见操作，单 IP 突发即滥用。
// 限额可经 MANAGE_SUBSCRIPTION_RATE_LIMIT_PER_MIN 覆写，默认 10/min。惰性初始化（沿用 /api/auth 约定）。
let _manageSubLimiter;
function getManageSubLimiter() {
  if (!_manageSubLimiter) _manageSubLimiter = makeLimiter(Number(process.env.MANAGE_SUBSCRIPTION_RATE_LIMIT_PER_MIN) || 10);
  return _manageSubLimiter;
}

// 安全设计集中在 lib/resolveEmail.js：生产用 cookie token 验真实 email，绝不信任 query.email。

async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed", url: null });
  }

  // 限流：拦截单 IP 突发，置于昂贵的 Supabase/Stripe 调用之前。
  const rl = getManageSubLimiter()(getClientIp(req));
  if (!rl.ok) return rateLimitResponse(res, rl);

  if (!process.env.STRIPE_SECRET_KEY) {
    return res.status(503).json({ error: "Stripe not configured", url: null });
  }

  const email = await resolveEmail(req);
  if (!email) {
    return res.status(401).json({ error: "Unauthorized", url: null });
  }

  // 取用户【有效订阅】的 customer_id（§0e 落库；列名是 stripe_customer_id，见 buildSubscriptionRow /
  // subscriptions 表；无有效订阅或无 customer id → 无可管理对象）
  const subs = await getUserSubscriptions(email);
  const customerId = subs.find((s) => s && s.stripe_customer_id)?.stripe_customer_id;
  if (!customerId) {
    return res.status(409).json({ error: "No active subscription to manage", url: null });
  }

  try {
    const portal = await createBillingPortalSession(customerId);
    if (!portal || !portal.url) {
      return res.status(500).json({ error: "Portal session failed", url: null });
    }
    res.status(200).json({ url: portal.url, email });
  } catch (e) {
    console.error("manage-subscription handler error:", e);
    res.status(500).json({ error: "Internal error", url: null });
  }
}
