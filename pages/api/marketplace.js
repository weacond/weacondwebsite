// pages/api/marketplace.js — 策略投稿端点（Edge，恒不 500，graceful 降级）
//
// 手册 §8 创作者生态：创作者投稿策略进审核队列 + 查询「我的投稿」状态。两个方法（守护顺序，network-free 优先）：
//   非 GET/POST → 405
//   超限流(IP)  → 429（默认 5/min；投稿比 NPS 重，挡刷提交 / DoS；GET/POST 共用限流器）
//   无归属      → 401（经 resolveEmail 取服务端真实 email，生产绝不信任 query.email，防伪造/窥探他人）
//   GET         → 列「我的投稿」+ 状态（service_role 查 strategy_submissions，只回本人；listMySubmissions 脱去重文本）→ 200
//   POST 缺字段 → 422（{ error }，前端据此提示缺口；绝不回传请求内容）
//   POST 合法   → 落库 strategy_submissions（service_role 绕过 RLS，upsert 幂等）→ 202
//
// 单一事实源：buildStrategySubmission / listMySubmissions / resolveEmail / getSupabaseServiceClient / rateLimit / errorEnvelope。
// 优雅降级：未配 SUPABASE_SERVICE_ROLE_KEY 时不落库/不查库，仍 202/200 + dev:true（不崩、不阻塞投稿流程联调）。
// 抄袭路由：相似度 ≥ 0.85 → status="pending"（进人审），由 buildStrategySubmission 决定，端点不重复判断。

export const config = { runtime: "edge" };
import { toEdge, readJsonBody } from "../../lib/edge-res.js";
import { buildStrategySubmission, listMySubmissions } from "../../lib/marketplace.js";
import { getSupabaseServiceClient } from "../../lib/supabase.js";
import { resolveEmail } from "../../lib/resolveEmail.js";
import { makeLimiter, getClientIp, rateLimitResponse } from "../../lib/rateLimit.js";
import { errorBody, logStructured } from "../../lib/errorEnvelope.js";
export default toEdge(handler);
// 修复 Cloudflare edge 下 res.status().json() 的 500：包一层 toEdge，业务逻辑不变。见 lib/edge-res.js。

// 惰性限流器：首次请求读 env，避免 Edge 冷启动期顶层 env 缺失。投稿低频，默认 5/min。
let _limiter;
function getLimiter() {
  if (!_limiter) _limiter = makeLimiter(Number(process.env.MARKETPLACE_RATE_LIMIT_PER_MIN) || 5);
  return _limiter;
}

async function handler(req, res) {
  const method = req.method;
  // 仅允许 GET（列「我的投稿」+ 状态）与 POST（投稿）；其余 405
  if (method !== "GET" && method !== "POST") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  // 限流（按客户端 IP，per-isolate）：GET/POST 共用，挡刷提交 / 对投稿通道的 DoS
  const rl = getLimiter()(getClientIp(req));
  if (!rl.ok) return rateLimitResponse(res, rl);

  // ── GET：列出「我的投稿」+ 状态（需登录；只回自己的数据，绝不泄露他人）──
  if (method === "GET") {
    const email = await resolveEmail(req);
    if (!email) {
      // 只能看自己的投稿；未认证 → 401，前端引导登录
      return res.status(401).json(errorBody("unauthorized", "需登录后查看我的投稿"));
    }
    const supabase = getSupabaseServiceClient();
    let rows = [];
    if (supabase) {
      try {
        const { data, error } = await supabase
          .from("strategy_submissions")
          .select(
            "id, strategy_name, category, risk_level, status, review_note, similarity_score, submitted_at, reviewed_at"
          )
          .eq("creator_email", email)
          .order("submitted_at", { ascending: false })
          .limit(50);
        rows = data || [];
        if (error) console.error("marketplace list error:", error.message);
      } catch (_e) {
        rows = []; // 诚实降级：查询失败不回 500，回空列表
      }
    }
    const view = listMySubmissions(rows, { limit: 20 });
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Robots", "noindex, nofollow");
    // 200：仅回自己的投稿元数据 + 状态（listMySubmissions 已脱去重文本 + 他人 PII）
    res.status(200).json({ ok: true, count: view.count, submissions: view.submissions, dev: !supabase });
    return;
  }

  // ── POST：投稿 ── 归属：服务端解析真实 email（token 验证；生产已配 service role 时绝不信任 query.email）
  const email = await resolveEmail(req);
  if (!email) {
    // 投稿必须归属创作者；未认证 → 401，前端引导登录。不回传任何请求内容。
    return res.status(401).json(errorBody("unauthorized", "需登录后投稿（策略须归属创作者）"));
  }

  const body = await readJsonBody(req);
  const built = buildStrategySubmission(body, { source: "api" });
  if (!built.ok) {
    // 422：缺字段 / 非法 —— 仅回机器码 error，不回传任何请求内容
    return res.status(422).json(errorBody(built.error));
  }

  // 并入归属（creator_email）—— 这是 SQL 唯一索引 (creator_email, strategy_name) 冲突目标
  const record = { creator_email: email, ...built.record };
  // PII-free 结构化日志：只记机器可聚合字段，不记 email / 描述正文
  logStructured("marketplace_submission", {
    status: built.status,
    similarity_level: built.plagiarism.level,
  });

  // 落库（service_role 绕过 RLS；按 creator_email+strategy_name upsert 幂等重提覆盖）
  let persisted = false;
  const supabase = getSupabaseServiceClient();
  if (supabase) {
    try {
      const { error } = await supabase
        .from("strategy_submissions")
        .upsert(record, { onConflict: "creator_email,strategy_name" });
      persisted = !error;
      if (error) console.error("marketplace upsert error:", error.message);
    } catch (_e) {
      persisted = false; // 诚实降级：落库失败不影响 202 受理
    }
  }

  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Robots", "noindex, nofollow");
  // 202 Accepted：仅回 status + 抄袭等级 + 是否落库 + dev 标志；不含 PII / 原始内容
  res.status(202).json({
    ok: true,
    status: built.status,
    plagiarism: built.plagiarism.level,
    persisted,
    dev: !supabase,
  });
}