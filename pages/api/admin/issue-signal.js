// pages/api/admin/issue-signal.js — 信号发行端点（Phase B：发行 → 结算管道的发行端）
//
// 守护顺序（对齐 admin/settle.js 范式；恒不 500）：
//   非 GET/POST        → 405
//   超限流(IP)         → 429（ADMIN_ISSUE_RATE_LIMIT_PER_MIN，默认 10/min；发行低频但写链）
//   非审核员           → 401（resolveEmail + isReviewer 白名单；fail-closed，绝不信任 query.email 于生产）
//   POST 带 outcome    → 422 outcome_not_allowed（发行永远 open——结算结果只由结算 cron 后补，
//                        发行快照不可变是哈希链 stability 的前提）
//   条目非法           → 422 bad_entry（normalizeSignalEntry 的 reason 原样透出，不猜不补）
//   指纹重复           → 409 duplicate（同 fingerprint 已存在 → 拦截误重发；查重不可用 → 放行续发，
//                        append-only 账本里重复可见，诚实上报优先于阻塞）
//   未配 service key   → 200 { dev:true, applied:false, dryRun:true, row, fingerprint }（优雅降级，
//                        绝不谎报成功——applied:false 显式区分）
//   写库失败           → 502 db_error（绝不谎报成功）
//   GET                → 列最近账本条目（seq 倒序 ≤500）+ summarizeSignalLedger 汇总（含亏损）
//
// 指纹单一事实源：fingerprint 由服务端 fingerprintSignalEntry(归一条目) 计算——客户端传入的
// fingerprint 一律忽略（覆盖），发行方无法自选/伪造指纹。id 同样忽略（DB gen_random_uuid 分配；
// insert 载荷剔除 null id，避免显式 NULL 撞主键默认值）。
//
// 触发方式定案（波十六自动决策，见 docs/PHASEB_PLAN.md §2）：admin 手动发行（与
// ledger_chain_anchors 的 manual 渠道口径一致）；市场策略自动同步为后续增量，不在本波。

export const config = { runtime: "edge" };
import { toEdge, readJsonBody } from "../../../lib/edge-res.js";
import { isReviewer } from "../../../lib/adminAuth.js";
import { getSupabaseServiceClient } from "../../../lib/supabase.js";
import { resolveEmail } from "../../../lib/resolveEmail.js";
import { makeLimiter, getClientIp, rateLimitResponse } from "../../../lib/rateLimit.js";
import { errorBody } from "../../../lib/errorEnvelope.js";
import { normalizeSignalEntry, fingerprintSignalEntry, summarizeSignalLedger } from "../../../lib/signalLedger.js";
import { entryToRow, rowToEntry, LEDGER_TABLE } from "../../../lib/ledgerStore.js";
export default toEdge(handler);

// 惰性限流器：首次请求读 env，避免 Edge 冷启动期顶层 env 缺失（同 admin/settle.js）。
let _limiter;
function getLimiter() {
  if (!_limiter)
    _limiter = makeLimiter(Number(process.env.ADMIN_ISSUE_RATE_LIMIT_PER_MIN) || 10);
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

  // 鉴权：必须是审核员（白名单，fail-closed）。生产只用 resolveEmail 的服务端真实 email。
  const email = await resolveEmail(req);
  if (!email || !isReviewer(email, process.env.ADMIN_EMAILS)) {
    return res.status(401).json(errorBody("unauthorized", "非审核员（需 ADMIN_EMAILS 白名单）"));
  }

  const supabase = getSupabaseServiceClient();

  // ── GET：列最近账本条目 + 汇总（只读；公开账本页的数据面同构，Phase C 可参照）──
  if (method === "GET") {
    let rows = [];
    if (supabase) {
      try {
        const { data } = await supabase
          .from(LEDGER_TABLE)
          .select("*")
          .order("seq", { ascending: false })
          .limit(500);
        rows = Array.isArray(data) ? data : [];
      } catch (_e) {
        rows = []; // 诚实降级：查询失败不回 500
      }
    }
    const entries = [];
    let invalidRows = 0;
    for (const r of rows) {
      const m = rowToEntry(r);
      if (m.ok) entries.push(m.entry);
      else invalidRows++; // 坏行计数可见（数据质量诚实），不阻塞好条目
    }
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Robots", "noindex, nofollow");
    return res.status(200).json({
      ok: true,
      count: entries.length,
      invalidRows,
      entries,
      summary: summarizeSignalLedger(entries), // 含亏损；默认剔除 demo 但 demoCount 单独上报
      dev: !supabase,
    });
  }

  // ── POST：发行一条信号 ──
  const body = await readJsonBody(req);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return res.status(422).json(errorBody("bad_entry", "请求体必须是 JSON 对象"));
  }
  // 发行不接受结算结果：outcome 只属于结算端（发行不可变 → 哈希链 stability）
  if (body.outcome != null) {
    return res.status(422).json(
      errorBody("outcome_not_allowed", "发行不接受 outcome——发行永远 open，结算由 settle-ledger cron 后补")
    );
  }
  // issuedAt 缺省 = 服务端当前时刻（发行时刻由服务端定，客户端伪造时间戳无意义且有害）
  const issuedAt =
    typeof body.issuedAt === "string" && body.issuedAt.trim() !== ""
      ? body.issuedAt.trim()
      : new Date().toISOString();
  // 客户端的 id / fingerprint 一律不采信（id 由 DB 分配；fingerprint 由服务端计算）
  const input = { ...body, issuedAt, id: null };
  delete input.fingerprint;

  const norm = normalizeSignalEntry(input);
  if (!norm.valid) {
    return res.status(422).json(errorBody("bad_entry", norm.reason));
  }
  const fingerprint = fingerprintSignalEntry(norm.entry);
  if (!fingerprint) {
    // 理论不可达（normalize 已保证 symbol 等非空）；防御性诚实报错，绝不硬凑指纹
    return res.status(422).json(errorBody("bad_entry", "fingerprint computation failed"));
  }
  input.fingerprint = fingerprint;

  const mapped = entryToRow(input);
  if (!mapped.ok) {
    return res.status(422).json(errorBody("bad_entry", mapped.reason));
  }
  const row = mapped.row;

  // 未配 Supabase：dry-run 降级（返回将写入的行 + 指纹，applied:false 绝不谎报成功）
  if (!supabase) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({
      ok: true,
      dev: true,
      applied: false,
      dryRun: true,
      fingerprint,
      row,
      note: "未配置 NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY —— 发行未落库（优雅降级）",
    });
  }

  // 查重（防误重发）：同指纹已存在 → 409。查重查询失败 → 放行续发（append-only 里重复可见；
  // 诚实上报优先于阻塞，DB 无唯一约束是既定 schema 决策）。
  try {
    const { data } = await supabase
      .from(LEDGER_TABLE)
      .select("id")
      .eq("fingerprint", fingerprint)
      .limit(1);
    if (Array.isArray(data) && data.length > 0 && data[0] && typeof data[0].id === "string") {
      return res
        .status(409)
        .json(errorBody("duplicate", "同指纹条目已存在（拦截重复发行）", { existingId: data[0].id }));
    }
  } catch (_e) {
    /* 查重不可用 → 继续发行 */
  }

  // insert 载荷：剔除 null id（DB default gen_random_uuid() 分配；显式 NULL 会撞主键非空）
  const payload = { ...row };
  if (payload.id == null) delete payload.id;
  try {
    const { data, error } = await supabase.from(LEDGER_TABLE).insert(payload);
    if (error) throw error; // 约束失败 → 抛 → 502，绝不谎报成功
    const insertedId =
      Array.isArray(data) && data[0] && typeof data[0].id === "string" ? data[0].id : null;
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({
      ok: true,
      applied: true,
      dev: false,
      fingerprint,
      id: insertedId,
      reviewer: email,
      row,
    });
  } catch (_e) {
    return res.status(502).json(errorBody("db_error", "发行写入失败，请重试"));
  }
}