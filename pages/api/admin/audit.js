// pages/api/admin/audit.js — 重量档：可执行策略「完整性审计」（§8 反"展示 A、卖 B"）
//
// 审核员门禁 + 限流；对一条投稿重跑其可执行规范 → 重算 SHA-256 指纹 → 与存储指纹逐字比对：
//   - reproduced：重算 == 存储 → 展示与配方一致（可复现）
//   - tampered  ：重算 != 存储 → 标记待人审（非硬卡：参数越界夹紧等良性差异亦落此，保留人工仲裁权）
//   - undetermined：无可执行规范 / 无存储指纹 / 重算失败 → 无法判定（向后兼容旧投稿）
// 审计结果并入 backtest jsonb（backtest.audit，零迁移），供市场徽章三态透出。
//
// 守护顺序（network-free 优先，恒不 500）：
//   非 POST      → 405
//   超限流(IP)   → 429（ADMIN_AUDIT_RATE_LIMIT_PER_MIN，默认 10/min；审计是重算动作，权重高、低频）
//   非审核员     → 401（resolveEmail 取服务端真实 email + isReviewer 白名单；生产绝不信任 query.email）
//   POST         → 重算 + 落 backtest.audit（service_role 绕过 RLS）→ 200
//
// 设计取向：
//   - 默认 runner 用预设模拟数据（runFullBacktest + SPY_2023），无网络、确定性、可单测；
//     与 /submit.js 提交前取指纹走的是同一条默认路径（同 preset、默认 config），故重算可逐字复现。
//   - 【不自动改 status】：status check 约束不含 'audited'，且审计只「记录结果」；
//     是否据此流转（→ offlined 等）仍由审核员经 /api/admin/review 决定（保留人工仲裁权）。
//   - 优雅降级：未配 SUPABASE_SERVICE_ROLE_KEY 时，若请求体自带 backtest jsonb 则离线审计（dev:true，不写库）。
//   - 单一事实源：reproduceStrategy（重算+比对）/ runFullBacktest（重算）/ resolveEmail / isReviewer /
//                 getSupabaseServiceClient / rateLimit / errorEnvelope / edge-res。
export const config = { runtime: "edge" };
import { toEdge, readJsonBody } from "../../../lib/edge-res.js";
import { isReviewer } from "../../../lib/adminAuth.js";
import { getSupabaseServiceClient } from "../../../lib/supabase.js";
import { resolveEmail } from "../../../lib/resolveEmail.js";
import { makeLimiter, getClientIp, rateLimitResponse } from "../../../lib/rateLimit.js";
import { errorBody } from "../../../lib/errorEnvelope.js";
import { reproduceStrategy } from "../../../lib/strategyExecution.js";
import { runFullBacktest } from "../../../lib/marketdata.js";
export default toEdge(handler);
// 修复 Cloudflare edge 下 res.status().json() 的 500：包一层 toEdge，业务逻辑不变。见 lib/edge-res.js。

// 惰性限流器：首次请求读 env，避免 Edge 冷启动期顶层 env 缺失。
let _limiter;
function getLimiter() {
  if (!_limiter)
    _limiter = makeLimiter(Number(process.env.ADMIN_AUDIT_RATE_LIMIT_PER_MIN) || 10);
  return _limiter;
}

async function handler(req, res) {
  // 仅 POST（审计是写动作：重算 + 落 audit 结果）
  if (req.method !== "POST") {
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
  const body = await readJsonBody(req);
  const id = typeof body.id === "string" ? body.id.trim() : "";
  // 离线/开发审计：无库时允许请求体自带 backtest jsonb（dev:true，不写库）
  const offlineBacktest =
    body.backtest && typeof body.backtest === "object" && !Array.isArray(body.backtest) ? body.backtest : null;

  // 取投稿 backtest jsonb：优先查库；无库时回退到请求体自带
  let row;
  if (supabase) {
    if (!id) {
      return res.status(422).json(errorBody("missing_fields", "需 id（或无库时 body.backtest）"));
    }
    let data;
    let error;
    try {
      const r = await supabase
        .from("strategy_submissions")
        .select("id, status, backtest, strategy_name")
        .eq("id", id)
        .maybeSingle();
      data = r.data;
      error = r.error;
    } catch (_e) {
      data = null;
      error = _e;
    }
    if (error) {
      return res.status(502).json(errorBody("db_error", "查询失败，请重试"));
    }
    row = data || null;
  } else if (offlineBacktest) {
    row = { id: id || null, status: "submitted", strategy_name: "offline", backtest: offlineBacktest };
  }

  // 投稿 / 回测不存在 → 404（绝不写）
  if (!row || !row.backtest || typeof row.backtest !== "object") {
    return res.status(404).json(errorBody("not_found", "投稿/回测不存在"));
  }

  // 重算 runner：与 /submit.js 取指纹同路径（默认 preset + 默认 config，确定性、无网络）。
  // 若 backtest 自带 preset（前向兼容），则按其重算；否则默认 SPY_2023。
  const preset =
    (row.backtest.preset && typeof row.backtest.preset === "string" ? row.backtest.preset : null) ||
    (typeof body.preset === "string" ? body.preset : null) ||
    "SPY_2023";
  const runner = (spec) => runFullBacktest({ strategy: spec.strategy, params: spec.params, preset });

  const audit = reproduceStrategy(row.backtest, { runner });

  // 审计记录（并入 backtest.audit，零迁移）：三态 + 重算/存储指纹 + 审计员 + 时间 + 引擎标识
  const auditRecord = {
    ...audit,
    auditedAt: new Date().toISOString(),
    auditor: email,
    engine: "sha256/v1",
    preset,
  };

  // 无库：只返回审计结果，不写
  if (!supabase) {
    return res.status(200).json({ ok: true, dev: true, applied: false, id: row.id, audit, auditRecord });
  }

  // 落库（service_role 绕过 RLS）：把 audit 并入 backtest jsonb，保留其余字段
  try {
    const newBacktest = { ...row.backtest, audit: auditRecord };
    await supabase.from("strategy_submissions").update({ backtest: newBacktest }).eq("id", id);
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json({ ok: true, dev: false, applied: true, id: row.id, audit, auditRecord });
    return;
  } catch (_e) {
    // 写失败诚实降级：不谎报成功
    return res.status(502).json(errorBody("db_error", "审计写入失败，请重试"));
  }
}