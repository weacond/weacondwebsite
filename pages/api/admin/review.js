// pages/api/admin/review.js — 审核后台端点（§8 状态流转；Edge，恒不 500）
//
// 守护顺序（network-free 优先）：
//   非 GET/POST → 405
//   超限流(IP)  → 429（ADMIN_REVIEW_RATE_LIMIT_PER_MIN，默认 20/min；审核动作低频但权重高）
//   非审核员    → 401（resolveEmail 取服务端真实 email + isReviewer 白名单；
//                 生产绝不信任 query.email，防越权 / 伪造审核员身份改他人投稿）
//   GET         → 列投稿（service_role 查 strategy_submissions + listSubmissionsForReview 映射，可 ?status= 过滤）→ 200
//   POST 非法转移 → 422（{ error:"illegal_transition", from, to }；绝不静默改状态）
//   POST 合法   → 写 status + review_note + reviewer_email + reviewed_at（service_role 绕过 RLS）→ 200
//
// 单一事实源：listSubmissionsForReview / transitionReview / isReviewer / resolveEmail /
//             getSupabaseServiceClient / rateLimit / errorEnvelope。
// 鉴权 fail-closed：ADMIN_EMAILS 空/缺失 → 无人是审核员（绝不默认开放）。
// 优雅降级：未配 SUPABASE_SERVICE_ROLE_KEY 时 GET 回空列表 + dev:true、POST 回 200 + dev:true + applied:false（不崩、不阻塞联调）。

export const config = { runtime: "edge" };
import { toEdge, readJsonBody } from "../../../lib/edge-res.js";
import {
  listSubmissionsForReview,
  transitionReview,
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
    _limiter = makeLimiter(Number(process.env.ADMIN_REVIEW_RATE_LIMIT_PER_MIN) || 20);
  return _limiter;
}

async function handler(req, res) {
  const method = req.method;
  if (method !== "GET" && method !== "POST") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  // 限流（按 IP，per-isolate）
  const rl = getLimiter()(getClientIp(req));
  if (!rl.ok) return rateLimitResponse(res, rl);

  // 鉴权：必须是审核员（白名单，fail-closed）。生产只用 resolveEmail 的服务端真实 email，绝不信任 query.email。
  const email = await resolveEmail(req);
  if (!email || !isReviewer(email, process.env.ADMIN_EMAILS)) {
    return res.status(401).json(errorBody("unauthorized", "非审核员（需 ADMIN_EMAILS 白名单）"));
  }

  const supabase = getSupabaseServiceClient();

  // ── GET：列投稿（可 ?status= 过滤、?limit= 截断）──
  if (method === "GET") {
    // 容错：Edge 下 req.url 恒有；合成/异常 req 无 url 时退化为「无过滤」，绝不抛
    let status = null;
    let limitRaw = null;
    try {
      const url = req.url ? new URL(req.url) : new URL("http://x/");
      status = url.searchParams.get("status");
      limitRaw = url.searchParams.get("limit");
    } catch (_e) {
      status = null;
      limitRaw = null;
    }
    let rows = [];
    if (supabase) {
      try {
        const { data } = await supabase
          .from("strategy_submissions")
          .select("*")
          .order("submitted_at", { ascending: false })
          .limit(500);
        rows = data || [];
      } catch (_e) {
        rows = []; // 诚实降级：查询失败不回 500
      }
    }
    const view = listSubmissionsForReview(rows, {
      status: status || undefined,
      limit: limitRaw !== null ? Number(limitRaw) : undefined,
    });
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Robots", "noindex, nofollow");
    res.status(200).json({
      ok: true,
      count: view.count,
      submissions: view.submissions,
      dev: !supabase,
    });
    return;
  }

  // ── POST：状态流转 { id, to, note } ──
  const body = await readJsonBody(req);
  const id = typeof body.id === "string" ? body.id.trim() : "";
  const to = typeof body.to === "string" ? body.to.trim() : "";
  const note = typeof body.note === "string" ? body.note.trim() : "";
  if (!id || !to) {
    // 缺 id/目标状态 → 422（绝不猜测）
    return res.status(422).json(errorBody("missing_fields", "需 id + to（目标状态）"));
  }

  // 取当前状态以校验转移合法性（防「跳到不存在/非法状态」）
  let current = "submitted";
  if (supabase) {
    const { data } = await supabase
      .from("strategy_submissions")
      .select("status")
      .eq("id", id)
      .limit(1);
    current = data && data[0] ? data[0].status : null;
    if (!current) {
      // 投稿不存在 → 404（不写）
      return res.status(404).json(errorBody("not_found", "投稿不存在"));
    }
  }

  const tr = transitionReview(current, to);
  if (!tr.ok) {
    // 非法转移：绝不静默改状态。回机器码 + from/to，前端据此提示。
    return res.status(422).json(errorBody("illegal_transition", `非法转移：${current} → ${to}`));
  }

  // 无 supabase（dev）：已校验转移合法，但不落库
  if (!supabase) {
    return res.status(200).json({
      ok: true,
      dev: true,
      applied: false,
      from: current,
      to,
      note,
    });
  }

  // 写库（service_role 绕过 RLS）：status + 审核备注 + 审核员 + 审核时间
  try {
    await supabase
      .from("strategy_submissions")
      .update({
        status: to,
        review_note: note,
        reviewer_email: email,
        reviewed_at: new Date().toISOString(),
      })
      .eq("id", id);
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json({ ok: true, applied: true, from: current, to, note, reviewer: email });
    return;
  } catch (_e) {
    // 写失败诚实降级：不谎报成功
    return res.status(502).json(errorBody("db_error", "状态写入失败，请重试"));
  }
}
