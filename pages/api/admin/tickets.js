// pages/api/admin/tickets.js — 客服工单审核台端点（Edge，恒不 500）
//
// 背景：/api/support.js 负责用户侧工单的校验/落库；本端点负责**后台处理侧**——
// 列工单 + 驱动 open→in_progress→resolved 状态机（客服 SLA 的人工闸门）。
//
// 守护顺序（network-free 优先，恒不 500）：
//   非 GET/POST → 405
//   超限流(IP)   → 429（ADMIN_TICKETS_RATE_LIMIT_PER_MIN，默认 20/min）
//   非审核员     → 401（resolveEmail 取服务端真实 email + isReviewer 白名单；
//                  生产绝不信任 query.email，防越权 / 伪造审核员身份处理他人工单）
//   GET          → 列工单（service_role 查 support_tickets + listSupportTickets 映射，默认脱敏 email，
//                  可 ?status= / ?category= 过滤、?limit= 截断、?mask=false 处理时取完整 email）→ 200
//   POST 非法转移 → 422（{ error:"illegal_transition", from, to }；绝不静默改状态）
//   POST 合法    → 写 status + handled_at + handler_email + resolution_note（service_role 绕过 RLS）→ 200
//
// 单一事实源：listSupportTickets / transitionTicket / isReviewer / resolveEmail /
//             getSupabaseServiceClient / rateLimit / errorEnvelope。
// 鉴权 fail-closed：ADMIN_EMAILS 空/缺失 → 无人是审核员（绝不默认开放）。
// 优雅降级：未配 SUPABASE_SERVICE_ROLE_KEY 时 GET 回空列表 + dev:true、POST 回 200 + dev:true + applied:false。

export const config = { runtime: "edge" };
import { toEdge, readJsonBody } from "../../../lib/edge-res.js";
import { listSupportTickets, transitionTicket } from "../../../lib/supportConsole.js";
import { isReviewer } from "../../../lib/adminAuth.js";
import { getSupabaseServiceClient } from "../../../lib/supabase.js";
import { resolveEmail } from "../../../lib/resolveEmail.js";
import { makeLimiter, getClientIp, rateLimitResponse } from "../../../lib/rateLimit.js";
import { errorBody } from "../../../lib/errorEnvelope.js";
export default toEdge(handler);
// 修复 Cloudflare edge 下 res.status().json() 的 500：包一层 toEdge，业务逻辑不变。见 lib/edge-res.js。

// 惰性限流器：首次请求读 env，避免 Edge 冷启动期顶层 env 缺失。工单处理低频，默认 20/min。
let _limiter;
function getLimiter() {
  if (!_limiter)
    _limiter = makeLimiter(Number(process.env.ADMIN_TICKETS_RATE_LIMIT_PER_MIN) || 20);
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

  // ── GET：列工单（默认脱敏 email；可 ?status= / ?category= 过滤、?limit= 截断、?mask=false 取完整 email）──
  if (method === "GET") {
    // 容错：Edge 下 req.url 恒有；合成/异常 req 无 url 时退化为「无过滤」，绝不抛
    let status = null;
    let category = null;
    let limitRaw = null;
    let maskRaw = null;
    try {
      const url = req.url ? new URL(req.url) : new URL("http://x/");
      status = url.searchParams.get("status");
      category = url.searchParams.get("category");
      limitRaw = url.searchParams.get("limit");
      maskRaw = url.searchParams.get("mask");
    } catch (_e) {
      status = null;
      category = null;
      limitRaw = null;
      maskRaw = null;
    }
    let rows = [];
    if (supabase) {
      try {
        const { data } = await supabase
          .from("support_tickets")
          .select("id, category, email, subject, message, source, status, handled_at, handler_email, resolution_note, created_at")
          .order("created_at", { ascending: false })
          .limit(500);
        rows = data || [];
      } catch (_e) {
        rows = []; // 诚实降级：查询失败不回 500
      }
    }
    // 默认脱敏（mask）；仅显式 ?mask=false 时回完整 email（供处理动作按完整邮箱定位）。
    const mask = maskRaw !== "false";
    const view = listSupportTickets(rows, {
      status: status || undefined,
      category: category || undefined,
      limit: limitRaw !== null ? Number(limitRaw) : undefined,
      mask,
    });
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Robots", "noindex, nofollow");
    if (!supabase) {
      // 无库：dev 模式，回空列表 + 标注
      return res.status(200).json({ ok: true, dev: true, applied: false, ...view });
    }
    return res.status(200).json({ ok: true, dev: false, ...view });
  }

  // ── POST：驱动状态机（open→in_progress→resolved）──
  const body = await readJsonBody(req);
  const id = typeof body.id === "string" ? body.id.trim() : "";
  const to = typeof body.to === "string" ? body.to.trim() : "";
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 2000) : "";
  if (!id || !to) {
    // 缺参：绝不猜测
    return res.status(422).json(errorBody("missing_fields", "需 id + to（目标状态）"));
  }

  // 取当前状态以校验转移合法性（防「跳到不存在/非法状态」）
  let current = "open";
  if (supabase) {
    let data;
    try {
      const r = await supabase.from("support_tickets").select("status").eq("id", id).limit(1);
      data = r.data;
    } catch (_e) {
      data = null;
    }
    const cur = data && data[0] ? data[0].status : null;
    if (!cur) {
      // 工单不存在 → 404（不写）
      return res.status(404).json(errorBody("not_found", "工单不存在"));
    }
    current = cur;
  }

  const tr = transitionTicket(current, to);
  if (!tr.ok) {
    // 非法转移：绝不静默改状态。回机器码 + from/to，前端据此提示。
    return res.status(422).json(errorBody(tr.error, `非法转移：${tr.from} → ${tr.to}`));
  }

  // 无 supabase（dev）：已校验转移合法，但不落库
  if (!supabase) {
    return res.status(200).json({
      ok: true,
      dev: true,
      applied: false,
      id,
      from: tr.from,
      to: tr.to,
      note,
    });
  }

  // 写库（service_role 绕过 RLS）：status + handled_at + handler_email + resolution_note
  try {
    const update = {
      status: tr.to,
      handler_email: email,
      resolution_note: note || null,
    };
    if (tr.to !== "open") update.handled_at = new Date().toISOString();
    await supabase.from("support_tickets").update(update).eq("id", id);
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json({ ok: true, applied: true, id, from: tr.from, to: tr.to, note, handler: email });
    return;
  } catch (_e) {
    // 写失败诚实降级：不谎报成功
    return res.status(502).json(errorBody("db_error", "工单状态写入失败，请重试"));
  }
}