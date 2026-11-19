export const config = { runtime: "edge" };
import { toEdge } from "../../lib/edge-res.js";
export default toEdge(handler);
// 修复 Cloudflare edge 下 res.status().json() 的 500：包一层 toEdge，业务逻辑不变。见 lib/edge-res.js。

// GET /api/subscription-status — 返回当前用户的【有效订阅】列表（status ∈ active/trialing）
//
// 镜像 /api/purchases.js（安全设计同款），消费 lib/ebookStore.js 的 getUserSubscriptions
// （其内部用 isSubscriptionActive 过滤，canceled/past_due 一律排除）。
//
// 安全设计（与 /api/purchases 一致）：
//   - 优先用 cookie 里的 Supabase access token 验证得到真实 email；
//   - query.email 仅作本地调试 fallback（生产绝不信任，否则可被 ?email= 窥探）；
//   - 用 service_role 客户端查询（绕过 RLS，因 subscriptions 表已禁止 anon 直读）。
//
// 用法：浏览器 fetch("/api/subscription-status", { credentials: "include" })
// 返回：{ email, plans: ["putseller", "proquant", ...] }（仅有效订阅；无则 []）

import { getSupabaseServiceClient } from "../../lib/supabase.js";
import { resolveEmail } from "../../lib/resolveEmail.js";
import { getUserSubscriptions } from "../../lib/ebookStore.js";

// 安全设计集中在 lib/resolveEmail.js：生产用 cookie token 验真实 email，绝不信任 query.email。

async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed", plans: [] });
  }

  const supabase = getSupabaseServiceClient();
  if (!supabase) {
    // Supabase 未配置：返回空列表，前端降级到 localStorage 演示
    return res.status(200).json({ email: null, plans: [], dev: true });
  }

  const email = await resolveEmail(req);
  if (!email) {
    return res.status(401).json({ error: "Unauthorized", plans: [] });
  }

  try {
    // getUserSubscriptions 已按 isSubscriptionActive 过滤，仅返回有效订阅
    const subs = await getUserSubscriptions(email);
    const plans = [...new Set(subs.map((r) => r.plan).filter(Boolean))];
    // §8/§0g ProQuant 门控：proquant 字段即 isProQuantEntitled(email) 的输出（此处复用已取回的
    // 有效订阅计算，避免二次查询）；前端据此门控 ProQuant 付费功能/页面。无/无效 → false。
    const proquant = plans.includes("proquant");
    res.status(200).json({ email, plans, proquant, subscriptions: subs });
  } catch (e) {
    console.error("subscription-status handler error:", e);
    res.status(500).json({ error: "Internal error", plans: [] });
  }
}
