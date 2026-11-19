// pages/api/admin/settle.js — 结算后台端点（§8 分润月结 T+30；Edge，恒不 500）
//
// 守护顺序（network-free 优先）：
//   非 GET/POST → 405
//   超限流(IP)  → 429（ADMIN_SETTLE_RATE_LIMIT_PER_MIN，默认 20/min；结算动作低频但权重极高）
//   非审核员    → 401（resolveEmail 取服务端真实 email + isReviewer 白名单；fail-closed，绝不信任 query.email）
//   GET  ?cycle= → 列该周期分润台账（service_role 查 strategy_revenue_ledger）→ 200
//   POST {cycle, items?, commit?, cycleDays?} → buildSettlementRows 计算；
//         默认 dry-run（只算不写）；commit=true 且已配 service_role 才 upsert（幂等 uq_ledger_strategy_cycle）→ 200
//
// 设计取向（保守优先）：
//   · dry-run 默认，opt-in commit：绝不因误调用误结算。
//   · 守恒：每行 platform+creator+promoter 恒等于 gross（buildSettlementRows / computeSplit 余数归平台保证）。
//   · 销售额来源：本期由请求 items 提供（每策略本期毛收入美分 + 可选 salesTier）。
//     生产「销售 feed」接入为后续（见 DEPLOY.md / EXECUTION_PLAN §0q）；无 feed 时 items 可空 → 0 行。
//   · strategy_id 是 FK → strategy_submissions(id)：commit 落库要求真实 uuid（FK 由 DB 校验）；dry-run 不校验。
//
// 单一事实源：buildSettlementRows / normalizeCycle / isReviewer / resolveEmail /
//             getSupabaseServiceClient / makeLimiter / errorBody。
// 鉴权 fail-closed：ADMIN_EMAILS 空/缺失 → 无人是审核员（绝不默认开放）。
// 优雅降级：未配 SUPABASE_SERVICE_ROLE_KEY 时 GET 回空列表 + dev:true、POST 回 dry-run 结果 + dev:true + applied:false（不崩、不阻塞联调）。

export const config = { runtime: "edge" };
import { toEdge, readJsonBody } from "../../../lib/edge-res.js";
import {
  buildSettlementRows,
  buildSalesFeed,
  normalizeCycle,
  cycleStartDate,
  cycleEndDate,
} from "../../../lib/marketplace.js";
import { isReviewer } from "../../../lib/adminAuth.js";
import { getSupabaseServiceClient } from "../../../lib/supabase.js";
import { resolveEmail } from "../../../lib/resolveEmail.js";
import { makeLimiter, getClientIp, rateLimitResponse } from "../../../lib/rateLimit.js";
import { errorBody } from "../../../lib/errorEnvelope.js";
export default toEdge(handler);
// 修复 Cloudflare edge 下 res.status().json() 的 500：包一层 toEdge，业务逻辑不变。见 lib/edge-res.js。

// 惰性限流器：首次请求读 env，避免 Edge 冷启动期顶层 env 缺失。
let _limiter;
function getLimiter() {
  if (!_limiter)
    _limiter = makeLimiter(Number(process.env.ADMIN_SETTLE_RATE_LIMIT_PER_MIN) || 20);
  return _limiter;
}

// 从 strategy_sales 按周期聚合出 items（feed 收入源）。graceful：查询失败 → { ok:false, items:[] }，绝不 500。
// 周期边界用 SQL gte/lte（created_at ∈ [cycleStart, cycleEnd]）；buildSalesFeed 再做精确归期 + 退款冲销。
async function loadCycleSales(supabase, cycle, opts = {}) {
  const start = cycleStartDate(cycle);
  const end = cycleEndDate(cycle);
  try {
    let q = supabase
      .from("strategy_sales")
      .select("strategy_id, amount_cents, sale_type, created_at");
    if (start) q = q.gte("created_at", start);
    if (end) q = q.lte("created_at", end);
    q = q.limit(Number(opts.limit) || 10000);
    const { data, error } = await q;
    if (error) return { ok: false, items: [], error: error.message || "query_failed" };
    const feed = buildSalesFeed(data || [], { cycle });
    return feed.ok ? feed : { ok: false, items: [], error: feed.error || "bad_feed" };
  } catch (_e) {
    return { ok: false, items: [] }; // 诚实降级：feed 不可用 → 空 items，绝不 500
  }
}

async function handler(req, res) {
  const method = req.method;
  if (method !== "GET" && method !== "POST") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  // 限流（按 IP，per-isolate）
  const rl = getLimiter()(getClientIp(req));
  if (!rl.ok) return rateLimitResponse(res, rl);

  // 鉴权：必须是审核员（白名单，fail-closed）。生产只用 resolveEmail 的服务端真实 email。
  const email = await resolveEmail(req);
  if (!email || !isReviewer(email, process.env.ADMIN_EMAILS)) {
    return res.status(401).json(errorBody("unauthorized", "非审核员（需 ADMIN_EMAILS 白名单）"));
  }

  const supabase = getSupabaseServiceClient();

  // ── GET：列某周期分润台账（?cycle=；缺省回全部，按 created_at 倒序）──
  if (method === "GET") {
    let cycle = null;
    try {
      const url = req.url ? new URL(req.url) : new URL("http://x/");
      cycle = url.searchParams.get("cycle");
    } catch (_e) {
      cycle = null;
    }
    let rows = [];
    if (supabase) {
      try {
        // supabase 惯用链：select().eq()?().order().limit()（limit 终止）
        let q = supabase
          .from("strategy_revenue_ledger")
          .select("*");
        const normCycle = cycle ? normalizeCycle(cycle) : null;
        if (normCycle) q = q.eq("cycle", normCycle);
        q = q.order("created_at", { ascending: false }).limit(500);
        const { data } = await q;
        rows = data || [];
      } catch (_e) {
        rows = []; // 诚实降级：查询失败不回 500
      }
    }
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Robots", "noindex, nofollow");
    res.status(200).json({
      ok: true,
      count: rows.length,
      ledger: rows,
      cycle: cycle ? normalizeCycle(cycle) : null,
      dev: !supabase,
    });
    return;
  }

  // ── POST：跑/预览结算 { cycle, items?, commit?, cycleDays? } ──
  const body = await readJsonBody(req);
  const cycle = normalizeCycle(
    typeof body.cycle === "string" ? body.cycle : String(body.cycle || "")
  );
  if (!cycle) {
    // 缺 / 非法周期 → 422（绝不猜测周期）
    return res.status(422).json(errorBody("bad_cycle", "需合法 cycle（YYYY-MM）"));
  }
  // items 来源：显式传入（manual）> feed 自动派生（查 strategy_sales 聚合）> 空
  let items = Array.isArray(body.items) ? body.items : null;
  let source = "manual";
  if (items === null && supabase) {
    source = "feed";
    const feed = await loadCycleSales(supabase, cycle, body);
    items = feed.ok ? feed.items : [];
  }
  items = items || [];
  const commit = body.commit === true || body.commit === "true";
  const cycleDays =
    Number.isFinite(Number(body.cycleDays)) && Number(body.cycleDays) > 0
      ? Number(body.cycleDays)
      : undefined;

  const result = buildSettlementRows({ cycle, items, cycleDays });
  if (!result.ok) {
    return res.status(422).json(errorBody("bad_settlement", result.error || "结算计算失败"));
  }

  // 无 supabase 或 未 commit：dry-run，只算不写库（保守优先，避免误结算）
  if (!supabase || !commit) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({
      ok: true,
      dev: !supabase,
      applied: false,
      dryRun: !commit,
      cycle,
      dueAt: result.dueAt,
      source,
      count: result.rows.length,
      totals: result.totals,
      conserved: result.conserved,
      rows: result.rows,
    });
  }

  // commit=true + supabase：upsert 到 strategy_revenue_ledger（幂等：唯一索引 uq_ledger_strategy_cycle）
  const payload = result.rows.map((r) => ({
    strategy_id: r.strategy_id,
    cycle: r.cycle,
    gross_cents: r.gross_cents,
    platform_cents: r.platform_cents,
    creator_cents: r.creator_cents,
    promoter_cents: r.promoter_cents,
    settlement_status: "pending",
    settlement_due_at: r.settlement_due_at,
    created_at: new Date().toISOString(),
  }));
  try {
    if (payload.length) {
      const { error } = await supabase
        .from("strategy_revenue_ledger")
        .upsert(payload, { onConflict: "strategy_id,cycle" });
      if (error) throw error; // FK 违规 / 约束失败 → 抛 → 下面 502，绝不谎报成功
    }
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json({
      ok: true,
      applied: true,
      dryRun: false,
      cycle,
      dueAt: result.dueAt,
      source,
      count: result.rows.length,
      totals: result.totals,
      conserved: result.conserved,
      reviewer: email,
      rows: result.rows,
    });
    return;
  } catch (_e) {
    // 写失败诚实降级：不谎报成功
    return res.status(502).json(errorBody("db_error", "结算写入失败，请重试"));
  }
}