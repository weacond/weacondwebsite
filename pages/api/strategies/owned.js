// pages/api/strategies/owned.js — 当前用户「已购策略」端点（Edge，鉴权，PII-free）
//
// 手册 §8：用户侧「我的策略」视图数据源。与 /api/purchases（已购书籍）平行的「已购策略」端点。
//   非 GET   → 405
//   未配库   → 200 { owned: [], count: 0, dev: true }（诚实降级，dev 无需登录即可联调）
//   已配库但未认证 → 401（经 resolveEmail 取服务端真实 email；生产绝不信任 ?email=，防窥探/伪造他人）
//   GET      → service_role 查 strategy_sales（绕过 RLS）→ listOwnedStrategyIds 聚合（退款撤销）→ 200
//
// PII 安全：响应【绝不】回 email / amount（仅回 strategy_id 列表 + 计数），比 /api/purchases 更严。
// 缓存：no-store（per-user 动态，区别于公共目录 /api/strategies 的 public 缓存）。
// 单一事实源：ownedStrategyIds / resolveEmail / getSupabaseServiceClient / rateLimit / toEdge。

export const config = { runtime: "edge" };
import { toEdge } from "../../../lib/edge-res.js";
import { ownedStrategyIds } from "../../../lib/marketplace.js";
import { getSupabaseServiceClient } from "../../../lib/supabase.js";
import { resolveEmail } from "../../../lib/resolveEmail.js";
import { makeLimiter, getClientIp, rateLimitResponse } from "../../../lib/rateLimit.js";
import { logStructured } from "../../../lib/errorEnvelope.js";
export default toEdge(handler);
// 修复 Cloudflare edge 下 res.status().json() 的 500：包一层 toEdge，业务逻辑不变。见 lib/edge-res.js。

// 惰性限流器：「我的」路径，默认 30/min。
let _limiter;
function getLimiter() {
  if (!_limiter) _limiter = makeLimiter(Number(process.env.OWNED_RATE_LIMIT_PER_MIN) || 30);
  return _limiter;
}

async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method Not Allowed", owned: [] });
  }

  // 限流（per-user「我的」路径）
  const rl = getLimiter()(getClientIp(req));
  if (!rl.ok) return rateLimitResponse(res, rl);

  const supabase = getSupabaseServiceClient();
  if (!supabase) {
    // 诚实降级：未配库 → 空列表（不崩、不阻塞联调，dev 无需登录）
    logStructured("strategies_owned_degrade", {});
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({ ok: true, owned: [], count: 0, dev: true });
  }

  // 鉴权：服务端真实 email（token 优先；生产绝不信任 ?email=）。未认证 → 401
  const email = await resolveEmail(req);
  if (!email) return res.status(401).json({ error: "Unauthorized", message: "请先登录后查看已购策略" });

  let rows = [];
  try {
    // 只取 PII-safe 列（绝不 select email）；service_role 绕过 RLS
    const { data, error } = await supabase
      .from("strategy_sales")
      .select("strategy_id, amount_cents, sale_type")
      .eq("email", email);
    rows = data || [];
    if (error) console.error("strategies owned error:", error.message);
  } catch (_e) {
    rows = []; // 诚实降级：查询失败不回 500
  }

  // 行已 per-user 限定（SQL .eq('email')），故用 ownedStrategyIds（退款撤销 + 去重，单一事实源）
  const owned = ownedStrategyIds(rows);

  logStructured("strategies_owned", { count: owned.length });

  // no-store：per-user 动态（区别于公共目录 /api/strategies 的 public 缓存）
  res.setHeader("Cache-Control", "no-store");
  res.status(200).json({ ok: true, owned, count: owned.length, dev: false });
}