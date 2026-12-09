// pages/api/public/ledger.js — 公开账本只读端点（Phase C：公开可验证账本的数据面）
//
// 定位：signal_ledger 的 RLS 就是「公开读」（账本即产品——含亏损诚实呈现，见
// supabase/signal_ledger.sql）。本端点是 Phase C 公开账本页（/track-record）的唯一数据源：
//   GET → { entries（归一条目 + gradeSignal 结算评级）, summary, chain, anchor, verification }
// 设计取向（对齐仓库「诚实降级 / 绝不谎报」文化）：
//   · 非 GET → 405；IP 限流（PUBLIC_LEDGER_RATE_LIMIT_PER_MIN，默认 60/min——公开页流量）。
//   · 读库用 **anon client**（最小权限：RLS 公开读即够；绝不把 service_role 用于公开路径）。
//   · 未配 Supabase → 200 dev:true 冷启动诚实降级（空账本 + genesis 链头 + undetermined
//     验证态——「账本年龄 0 天」本身就是叙事，绝不谎称有数据）。
//   · 查询失败 → 502 db_error（errorEnvelope；绝不把错误细节泄漏给客户端）。
//   · 链头验证双保险：服务端 verification = verifyChain(entries, 最新锚点 head)；
//     锚点缺省 → undetermined（无锚点无法证明整本账未被整体替换，诚实呈现）。
//     页面侧还会用 lib/ledgerChain 纯函数在浏览器**独立重算** head 再比对（不信任本响应）。
//   · demo 条目照常返回并标 demo:true（链承诺记录序列完整性，剔除 demo 会制造链缺口）；
//     summary 默认剔除 demo 统计但 demoCount 单独可见（signalLedger.summarizeSignalLedger 口径）。

export const config = { runtime: "edge" };
import { toEdge } from "../../../lib/edge-res.js";
import { getSupabaseClient } from "../../../lib/supabase.js";
import { makeLimiter, getClientIp, rateLimitResponse } from "../../../lib/rateLimit.js";
import { errorBody } from "../../../lib/errorEnvelope.js";
import { summarizeSignalLedger, gradeSignal } from "../../../lib/signalLedger.js";
import { rowToEntry, LEDGER_TABLE, ANCHORS_TABLE } from "../../../lib/ledgerStore.js";
import { buildChain, verifyChain, CHAIN_GENESIS } from "../../../lib/ledgerChain.js";
export default toEdge(handler);

// 公开页数据上限（防 abuse / 响应膨胀）：账本按 seq 升序取前 1000 条。
const PUBLIC_MAX_ROWS = 1000;

// 惰性限流器：首次请求读 env，避免 Edge 冷启动期顶层 env 缺失（同 admin/issue-signal.js）。
let _limiter;
function getLimiter() {
  if (!_limiter)
    _limiter = makeLimiter(Number(process.env.PUBLIC_LEDGER_RATE_LIMIT_PER_MIN) || 60);
  return _limiter;
}

// 账本行 → { entry, grade }：rowToEntry 归一（PG numeric 字符串容错）+ gradeSignal 评级。
// 坏行不抛——计数进 invalidRows（数据质量诚实可见）。
function toPublicEntry(row) {
  const r = rowToEntry(row);
  if (!r.ok) return null;
  const entry = r.entry;
  const grade = gradeSignal(entry, entry.outcome);
  return {
    id: entry.id,
    symbol: entry.symbol,
    side: entry.side,
    direction: entry.direction,
    issuedAt: entry.issuedAt,
    strike: entry.strike,
    expiry: entry.expiry,
    entryPrice: entry.entryPrice,
    targetPrice: entry.targetPrice,
    stopPrice: entry.stopPrice,
    horizonDays: entry.horizonDays,
    confidence: entry.confidence,
    dataSource: entry.dataSource,
    demo: entry.demo,
    note: entry.note,
    outcome: entry.outcome,
    outcomeInvalid: entry.outcomeInvalid,
    fingerprint: entry.fingerprint,
    grade, // { status: open|won|lost|even|unresolved, rMultiple, returnPct, resolvedBy }
  };
}

async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  // 限流（按 IP，per-isolate；公开端点——挡爬虫滥用而非挡人）
  const rl = getLimiter()(getClientIp(req));
  if (!rl.ok) return rateLimitResponse(res, rl);

  const supabase = getSupabaseClient(); // anon（RLS 公开读）；未配 env → null

  if (!supabase) {
    // 冷启动诚实降级：空账本 + genesis 链头 + undetermined（绝不谎称有数据）。
    const chain = buildChain([]);
    return res.status(200).json({
      ok: true,
      dev: true,
      count: 0,
      entries: [],
      invalidRows: 0,
      summary: summarizeSignalLedger([]),
      chain: { version: chain.version, head: chain.head || CHAIN_GENESIS, length: 0, incomplete: false },
      anchor: null,
      verification: verifyChain([], null),
      note: "Supabase not configured — cold start (ledger age 0 days).",
    });
  }

  try {
    // 账本：seq 升序（= 链序 = append order）；锚点：最新一条（anchored_at 倒序取 1）。
    const [ledgerRes, anchorRes] = await Promise.all([
      supabase.from(LEDGER_TABLE).select("*").order("seq", { ascending: true }).limit(PUBLIC_MAX_ROWS),
      supabase.from(ANCHORS_TABLE).select("*").order("anchored_at", { ascending: false }).limit(1),
    ]);
    if (ledgerRes.error) {
      return res.status(502).json(errorBody("db_error", "Ledger query failed"));
    }
    const rows = Array.isArray(ledgerRes.data) ? ledgerRes.data : [];
    const entries = [];
    let invalidRows = 0;
    for (const row of rows) {
      const pub = toPublicEntry(row);
      if (pub) entries.push(pub);
      else invalidRows++;
    }

    const chain = buildChain(entries);
    const anchorRow =
      Array.isArray(anchorRes.data) && anchorRes.data.length > 0 ? anchorRes.data[0] : null;
    const anchor = anchorRow
      ? {
          head: typeof anchorRow.head === "string" ? anchorRow.head : null,
          channel: typeof anchorRow.channel === "string" ? anchorRow.channel : null,
          anchorRef: typeof anchorRow.anchor_ref === "string" ? anchorRow.anchor_ref : null,
          anchoredAt: typeof anchorRow.anchored_at === "string" ? anchorRow.anchored_at : null,
        }
      : null;
    const verification = verifyChain(entries, anchor ? anchor.head : null);

    return res.status(200).json({
      ok: true,
      dev: false,
      count: entries.length,
      entries,
      invalidRows,
      summary: summarizeSignalLedger(entries), // 默认剔除 demo 统计，demoCount 单独可见
      chain: {
        version: chain.version,
        head: chain.head, // incomplete（坏条目）→ null（诚实，绝不硬凑链头）
        length: chain.length,
        invalid: chain.invalid,
        incomplete: chain.incomplete,
      },
      anchor,
      verification, // 三态：verified / mismatch / undetermined（LEDGER_STATUS 口径）
    });
  } catch {
    // 恒不 500、绝不泄漏内部细节（errorEnvelope 统一口径）
    return res.status(502).json(errorBody("db_error", "Ledger query failed"));
  }
}