// pages/api/support.js — 客服工单端点（Edge，恒不 500，graceful 降级）
//
// Phase 1 MVP「客服工单」：用户侧提交 + 查询自己的工单。
// 守护顺序（network-free 优先）：
//   非 GET/POST   → 405
//   超限流(IP)    → 429（默认 10/min，SUPPORT_TICKET_RATE_LIMIT_PER_MIN 可覆写；防刷单/对客服通道 DoS）
//   POST 输入非法 → 422（invalid_category / invalid_email / invalid_subject）——绝不回传请求内容
//   POST 合法     → 记录台账 + 落库 support_tickets → 202（响应仅 id/category/persisted，不含 PII）
//   GET 未登录    → 401（resolveEmail 服务端真实 email；生产绝不信任 query.email）
//   GET 合法      → 本人工单列表（按 email 过滤，字段裁剪不含 email）→ 200
//
// 单一事实源：校验/归一化 lib/supportTicket.js；列表映射 lib/supportConsole.js（复用，不另写）；
//             限流 lib/rateLimit.js；错误信封 lib/errorEnvelope.js。
// 优雅降级：未配 SUPABASE_SERVICE_ROLE_KEY 时 POST 仅写 Cloudflare Logs（台账，persisted:false）、
//           GET 回空列表 + dev:true——诚实降级，绝不假装落库。

export const config = { runtime: "edge" };
import { toEdge, readJsonBody } from "../../lib/edge-res.js";
import { buildSupportTicket } from "../../lib/supportTicket.js";
import { listSupportTickets } from "../../lib/supportConsole.js";
import { getSupabaseServiceClient } from "../../lib/supabase.js";
import { resolveEmail } from "../../lib/resolveEmail.js";
import { makeLimiter, getClientIp, rateLimitResponse } from "../../lib/rateLimit.js";
import { errorBody, logStructured } from "../../lib/errorEnvelope.js";
export default toEdge(handler);
// 修复 Cloudflare edge 下 res.status().json() 的 500：包一层 toEdge，业务逻辑不变。见 lib/edge-res.js。

// 惰性限流器：首次请求读 env，避免 Edge 冷启动期顶层 env 缺失。工单低频，默认 10/min。
let _limiter;
function getLimiter() {
  if (!_limiter) _limiter = makeLimiter(Number(process.env.SUPPORT_TICKET_RATE_LIMIT_PER_MIN) || 10);
  return _limiter;
}

async function handler(req, res) {
  const method = req.method;
  if (method !== "POST" && method !== "GET") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  // 限流（按客户端 IP，per-isolate）：挡刷单 / 对客服通道的 DoS
  const rl = getLimiter()(getClientIp(req));
  if (!rl.ok) return rateLimitResponse(res, rl);

  // 本端点响应含用户工单数据：一律 no-store + noindex
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Robots", "noindex, nofollow");

  // ── GET：我的工单（resolveEmail 服务端真实 email；未登录 401）──
  if (method === "GET") {
    const email = await resolveEmail(req);
    if (!email) {
      return res.status(401).json(errorBody("unauthorized"));
    }
    const sb = getSupabaseServiceClient();
    if (!sb) {
      // 无库：dev 模式，回空列表 + 标注（诚实降级，不伪造演示工单）
      return res.status(200).json({ ok: true, dev: true, items: [] });
    }
    let rows = [];
    try {
      const { data } = await sb
        .from("support_tickets")
        .select("id, category, subject, message, status, resolution_note, created_at")
        .eq("email", email)
        .order("created_at", { ascending: false })
        .limit(100);
      rows = data || [];
    } catch (_e) {
      rows = []; // 诚实降级：查询失败不回 500
    }
    // 复用审核台映射（status:'all' 本人全部工单；mask:false 本人数据无需脱敏），
    // 再裁剪字段——响应不含 email（用户自己的邮箱，无回传必要，最小化暴露面）。
    const view = listSupportTickets(rows, { status: "all", mask: false, limit: 100 });
    const items = view.items.map((t) => ({
      id: t.id,
      category: t.category,
      subject: t.subject,
      status: t.status,
      resolutionNote: t.resolutionNote,
      createdAt: t.createdAt,
    }));
    return res.status(200).json({ ok: true, dev: false, items });
  }

  // ── POST：创建工单 ──
  const body = await readJsonBody(req);
  const record = buildSupportTicket(body, { source: "api" });
  if (!record.ok) {
    // 422：输入非法——不回传任何请求内容
    return res.status(422).json(errorBody(record.error));
  }
  // 记录到 Cloudflare Logs（工单台账；含提交者 email，为履行客服所必需，非泄漏）
  logStructured("support_ticket", record);

  // 落库 support_tickets（service_role 绕过 RLS）。失败不影响 202（诚实降级：persisted:false）。
  let persisted = false;
  let dbId = null;
  const sb = getSupabaseServiceClient();
  if (sb) {
    try {
      const { data, error } = await sb
        .from("support_tickets")
        .insert({
          email: record.email,
          category: record.category,
          subject: record.subject,
          message: record.message,
          source: record.source,
          status: "open",
        })
        .select("id");
      persisted = !error && Array.isArray(data) && data.length > 0;
      if (persisted) dbId = data[0].id; // 回数据库 uuid 作为工单编号（与「我的工单」列表一致）
    } catch (_e) {
      persisted = false;
    }
  }

  // 202 Accepted：仅回编号 + 类别 + 落库状态，绝不含 email/subject/message（PII 不外泄）
  res.status(202).json({ ok: true, id: dbId || record.id, category: record.category, persisted });
}