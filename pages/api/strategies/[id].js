// pages/api/strategies/[id].js — 公共策略详情端点（Edge，恒不 500，graceful 降级）
//
// 手册 §8 用户侧：单个已 approved 策略的详情页数据。GET 仅，匿名可读，可缓存。
// 复用 listApprovedStrategies 做【同一套 PII-free 投影】（绝不新写映射，单一事实源）：
//   · 仅 approved（SQL 过滤 status=approved + mapper 双保险）→ 否则 404；
//   · 零 PII（creator_email/description/assumptions 由 listApprovedStrategies 脱去）。
//
// 与 catalog 同口径；区别仅在「取单条 + 404 语义」。query.id 来自动态段。

export const config = { runtime: "edge" };
import { toEdge } from "../../../lib/edge-res.js";
import { listApprovedStrategies, buildTrustExplanation } from "../../../lib/marketplace.js";
import { getSupabaseServiceClient } from "../../../lib/supabase.js";
import { makeLimiter, getClientIp, rateLimitResponse } from "../../../lib/rateLimit.js";
import { logStructured } from "../../../lib/errorEnvelope.js";
export default toEdge(handler);

// 惰性限流器：默认 60/min（公开读路径）
let _limiter;
function getLimiter() {
  if (!_limiter) _limiter = makeLimiter(Number(process.env.STRATEGIES_RATE_LIMIT_PER_MIN) || 60);
  return _limiter;
}

async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  const rl = getLimiter()(getClientIp(req));
  if (!rl.ok) return rateLimitResponse(res, rl);

  // 取动态段 id（query.id）；策略 id 是 DB 生成的 UUID（gen_random_uuid），按【不透明字符串】处理——
  // 绝不 Number()（否则真实 UUID → NaN → 误判 400）。空/纯空白 → 400。
  const id = ((req.query && (req.query.id ?? req.query.strategyId)) || "").toString().trim();
  if (!id) {
    return res.status(400).json({ error: "invalid_id" });
  }

  const supabase = getSupabaseServiceClient();
  if (!supabase) {
    // 诚实降级：无凭证 → 查不到 → 404 + dev:true（不崩、不阻塞联调）
    res.setHeader("Cache-Control", "no-store");
    return res.status(404).json({ ok: false, error: "not_found", dev: true });
  }

  let row = null;
  try {
    const { data, error } = await supabase
      .from("strategy_submissions")
      .select(
        "id, strategy_name, category, risk_level, backtest, sales_count, price_cents, author_handle, status, submitted_at, approved_at"
      )
      .eq("status", "approved")
      .eq("id", id)
      .maybeSingle();
    if (error) console.error("strategies detail error:", error.message);
    row = data || null;
  } catch (_e) {
    row = null; // 查询失败 → 404，绝不 500
  }

  if (!row) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(404).json({ ok: false, error: "not_found" });
  }

  // 复用 catalog 的 PII-free 投影（单一事实源）：单条 + 仅 approved
  const view = listApprovedStrategies([row], { limit: 1 });
  const strategy = view.strategies[0] || null;
  if (!strategy) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(404).json({ ok: false, error: "not_found" });
  }

  // 信任层「为何可信/不可信」接地解释（详情页专属）：PII-free，无可审指标 → null 不附带（向后兼容旧静态策略）
  const explain = buildTrustExplanation(row);
  if (explain) strategy.explain = explain;

  logStructured("strategies_detail", { strategy_id: String(id), dev: false });

  res.setHeader("Cache-Control", "public, max-age=30, s-maxage=300, stale-while-revalidate=600");
  res.setHeader("Robots", "index, follow");
  res.status(200).json({ ok: true, strategy });
}