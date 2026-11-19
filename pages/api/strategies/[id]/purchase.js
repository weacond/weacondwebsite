// pages/api/strategies/[id]/purchase.js — 策略购买/认领端点（Edge，鉴权，PII-free，幂等）
//
// 手册 §8 用户侧：用户在详情页点击「获取」→ 本端点落一条 strategy_sales 行 = 该用户拥有该策略。
//   · 模型与 schema 一致：sale_type 默认 one_time（一次性）；price_cents null/0 = 免费。
//   · 免费策略（price_cents null/0）+ 未拥有 → 记录 amount=0 的 one_time 认领 → 201。
//   · 已拥有（ownedStrategyIds 命中）→ 200 alreadyOwned（幂等，不重复落库）。
//   · 付费策略（price_cents>0）+ 未拥有 → 已配 Stripe 则建 checkout session → 200 { status:"pending", checkout_url }（所有权由 webhook 落库）；未配 Stripe → 前向兼容 202 { status:"requires_checkout" }（不阻塞无密钥环境）。
//   · 策略不存在 / 非 approved → 404 / 403。
//   · 非 POST → 405；未认证 → 401（经 resolveEmail，绝不信任 ?email=）；未配库 → 200 dev:true（诚实降级）。
//
// PII 安全：响应【绝不】回 email；insert 的 row 仅含 strategy_id/email/amount/sale_type（service_role 内）。
// 单一事实源：recordStrategySale / ownedStrategyIds / resolveEmail / getSupabaseServiceClient / rateLimit / toEdge。
// 嵌套路由：POST /api/strategies/:id/purchase → req.query.id；深度 4 → ../../../../lib/。

export const config = { runtime: "edge" };
import { toEdge } from "../../../../lib/edge-res.js";
import { recordStrategySale, ownedStrategyIds } from "../../../../lib/marketplace.js";
import { getSupabaseServiceClient } from "../../../../lib/supabase.js";
import { resolveEmail } from "../../../../lib/resolveEmail.js";
import { createStrategyCheckoutSession } from "../../../../lib/stripe.js";
import { makeLimiter, getClientIp, rateLimitResponse } from "../../../../lib/rateLimit.js";
import { logStructured } from "../../../../lib/errorEnvelope.js";
export default toEdge(handler);
// 修复 Cloudflare edge 下 res.status().json() 的 500：包一层 toEdge，业务逻辑不变。见 lib/edge-res.js。

// 惰性限流器：写路径，默认 20/min（比读路径更严）。
let _limiter;
function getLimiter() {
  if (!_limiter) _limiter = makeLimiter(Number(process.env.PURCHASE_RATE_LIMIT_PER_MIN) || 20);
  return _limiter;
}

async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  const rl = getLimiter()(getClientIp(req));
  if (!rl.ok) return rateLimitResponse(res, rl);

  // 鉴权：服务端真实 email（token 优先；生产绝不信任 ?email=）。未认证 → 401
  const email = await resolveEmail(req);
  if (!email) return res.status(401).json({ error: "Unauthorized", message: "请先登录后获取策略" });

  const supabase = getSupabaseServiceClient();
  if (!supabase) {
    // 诚实降级：未配库 → 不崩、不阻塞联调
    logStructured("strategy_purchase_degrade", { id: req.query.id });
    return res.status(200).json({
      ok: true,
      dev: true,
      claimed: false,
      alreadyOwned: false,
      message: "数据库未配置，暂无法认领",
    });
  }

  // 策略 id 是 DB 生成的 UUID，按不透明字符串处理（绝不 Number()，否则真实 UUID→NaN→误判 400）。空/纯空白 → 400。
  const id = ((req.query && (req.query.id ?? req.query.strategyId)) || "").toString().trim();
  if (!id) return res.status(400).json({ error: "invalid_id" });

  // 1) 策略必须存在 + 已批准（仅 approved 可购买，下架策略不可购买）
  let strategy = null;
  try {
    const { data, error } = await supabase
      .from("strategy_submissions")
      .select("id, name, status, price_cents")
      .eq("id", id)
      .maybeSingle();
    if (error) console.error("strategy purchase lookup error:", error.message);
    strategy = data;
  } catch (_e) {
    strategy = null; // 诚实降级
  }
  if (!strategy) return res.status(404).json({ error: "not_found" });
  if (strategy.status !== "approved") return res.status(403).json({ error: "not_approved" });

  // 2) 幂等：已拥有 → 200 alreadyOwned（不重复落库）。行已 per-user 限定，用 ownedStrategyIds（退款撤销）
  let ownedRows = [];
  try {
    const { data, error } = await supabase
      .from("strategy_sales")
      .select("strategy_id, amount_cents, sale_type")
      .eq("email", email);
    ownedRows = data || [];
    if (error) console.error("strategy purchase owned-check error:", error.message);
  } catch (_e) {
    ownedRows = [];
  }
  if (ownedStrategyIds(ownedRows).includes(String(id))) {
    logStructured("strategy_already_owned", { strategy_id: String(id) });
    return res.status(200).json({ ok: true, alreadyOwned: true, claimed: false });
  }

  // 3) 定价 + 路径
  const priceCents =
    strategy.price_cents == null ? 0 : Math.max(0, Math.trunc(Number(strategy.price_cents)));
  if (priceCents > 0) {
    // 付费策略 → 一次性买断。已配 STRIPE_SECRET_KEY → 真建 checkout session（webhook 验签后落 strategy_sales + 结算分润）；
    // 未配 → 前向兼容 202 requires_checkout（不阻塞无密钥环境；模型与 schema 一致：one_time，分润在结算环节应用）。
    if (!process.env.STRIPE_SECRET_KEY) {
      return res.status(202).json({ ok: true, status: "requires_checkout", price_cents: priceCents, claimed: false });
    }
    try {
      const session = await createStrategyCheckoutSession(id, {
        priceCents,
        strategyName: strategy.name,
        email,
      });
      logStructured("strategy_checkout_created", { strategy_id: String(id) });
      // 收款后所有权由 webhook（checkout.session.completed + metadata.strategy_id）落库，故此处 claimed:false。
      return res.status(200).json({
        ok: true,
        status: "pending",
        checkout_url: session.url,
        price_cents: priceCents,
        claimed: false,
      });
    } catch (err) {
      logStructured("strategy_checkout_failed", { strategy_id: String(id) });
      // 安全：不回传 Stripe 内部细节，仅通用消息（与 /api/checkout 一致）
      return res.status(500).json({ error: "Checkout failed" });
    }
  }

  // 4) 免费策略 → 记录 amount=0 的 one_time 认领
  const built = recordStrategySale({ strategy_id: String(id), email, amount_cents: 0, sale_type: "one_time" });
  if (!built.ok) return res.status(422).json({ error: built.error });

  try {
    const { error } = await supabase.from("strategy_sales").insert(built.row);
    if (error) {
      console.error("strategy purchase insert error:", error.message);
      return res.status(500).json({ error: "persist_failed" });
    }
  } catch (_e) {
    return res.status(500).json({ error: "persist_failed" });
  }

  logStructured("strategy_claimed", { strategy_id: String(id) });
  return res.status(201).json({ ok: true, claimed: true, alreadyOwned: false, price_cents: 0 });
}