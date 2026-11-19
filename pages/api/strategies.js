// pages/api/strategies.js — 公共策略目录端点（Edge，恒不 500，graceful 降级）
//
// 手册 §8 用户侧：创作者投稿进审核队列后，**已 approved 的策略**上架供公众浏览/选购。
// 本端点 = 公共目录数据层：GET 仅，匿名可读（无需登录），可缓存（SEO + 性能）。
//   非 GET  → 405
//   超限流   → 429（默认 60/min，公开读路径）
//   GET      → listApprovedStrategies 映射（仅 approved + 零 PII + 回测只露数字）→ 200
//
// 与 pages/api/marketplace.js（创作者投稿/查询「我的」，需登录）区分：
//   · 本端点【匿名】读【全部 approved】，绝不回 PII（creator_email/description/assumptions 由 listApprovedStrategies 脱去）；
//   · 可缓存（catalog 变动慢，public + s-maxage），区别于「我的投稿」的 no-store。
//
// 单一事实源：listApprovedStrategies / getSupabaseServiceClient / rateLimit / edge-res。
// 优雅降级：未配 SUPABASE_SERVICE_ROLE_KEY 时查不到库，仍 200 + 空目录 + dev:true（不崩、不阻塞联调）。
// query：?category=趋势&sort=recency&limit=20（category 过滤、sort=sales|recency、limit 默认 20 上限 100）。

export const config = { runtime: "edge" };
import { toEdge } from "../../lib/edge-res.js";
import { listApprovedStrategies } from "../../lib/marketplace.js";
import { getSupabaseServiceClient } from "../../lib/supabase.js";
import { makeLimiter, getClientIp, rateLimitResponse } from "../../lib/rateLimit.js";
import { logStructured } from "../../lib/errorEnvelope.js";
export default toEdge(handler);
// 修复 Cloudflare edge 下 res.status().json() 的 500：包一层 toEdge，业务逻辑不变。见 lib/edge-res.js。

// 惰性限流器：首次请求读 env，避免 Edge 冷启动期顶层 env 缺失。公开读路径，默认 60/min。
let _limiter;
function getLimiter() {
  if (!_limiter) _limiter = makeLimiter(Number(process.env.STRATEGIES_RATE_LIMIT_PER_MIN) || 60);
  return _limiter;
}

// 解析 query 参数（仅取白名单字段；非法值回退默认，绝不回传错误体）
function parseCatalogQuery(query = {}) {
  const rawLimit = query.limit;
  const limit = Number.isFinite(Number(rawLimit)) ? Math.max(0, Math.floor(Number(rawLimit))) : 20;
  const sort = query.sort === "recency" ? "recency" : "sales"; // 默认销量
  const category =
    typeof query.category === "string" && query.category.trim()
      ? query.category.trim().slice(0, 64)
      : null;
  return { limit, sort, category };
}

async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  // 限流（按客户端 IP，per-isolate）：公开读路径，挡刷 / 爬虫洪峰
  const rl = getLimiter()(getClientIp(req));
  if (!rl.ok) return rateLimitResponse(res, rl);

  const { limit, sort, category } = parseCatalogQuery(req.query);

  const supabase = getSupabaseServiceClient();
  let rows = [];
  if (supabase) {
    try {
      // 只 select 公共可见列（status=approved 由 SQL 过滤；mapper 再做一遍双保险）
      let q = supabase
        .from("strategy_submissions")
        .select(
          "id, strategy_name, category, risk_level, backtest, sales_count, price_cents, author_handle, status, submitted_at, approved_at"
        )
        .eq("status", "approved");
      if (category) q = q.eq("category", category);
      const { data, error } = await q;
      rows = data || [];
      if (error) console.error("strategies catalog error:", error.message);
    } catch (_e) {
      rows = []; // 诚实降级：查询失败不回 500，回空目录
    }
  }

  const view = listApprovedStrategies(rows, { limit, sort });

  // PII-free 结构化日志：只记机器可聚合字段
  logStructured("strategies_catalog", {
    count: view.count,
    category: category || "all",
    sort,
    dev: !supabase,
  });

  // 公共目录：可缓存（catalog 变动慢，public + s-maxage 提升 SEO + 性能）；区别于「我的投稿」no-store
  res.setHeader("Cache-Control", "public, max-age=30, s-maxage=300, stale-while-revalidate=600");
  res.setHeader("Robots", "index, follow");
  // 200：仅 approved + PII-free 的目录元数据（listApprovedStrategies 已脱去私有重文本 + PII）
  res.status(200).json({
    ok: true,
    count: view.count,
    total: view.total,
    strategies: view.strategies,
    dev: !supabase,
  });
}