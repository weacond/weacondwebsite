// lib/ledgerStore.js — 信号账本数据层（Phase B：发行映射 + 结算打分 + 存取，纯函数优先）
//
// 单一事实源链条：
//   条目形状/校验  → lib/signalLedger.js normalizeSignalEntry（本模块不重造校验）
//   结算枚举       → lib/signalLedger.js RESOLVED_BY
//   DB 列契约      → supabase/signal_ledger.sql（tests/signalLedgerSchema.test.mjs 双向比对）
//
// 设计（对齐仓库「诚实降级 / fail-closed」范式）：
//   · entryToRow / rowToEntry / scoreOutcome / planSettlement 为纯函数：零网络、零 env、
//     永不抛（坏输入 → { ok:false, reason } 或 { settled:false, reason }）。
//   · loadOpenEntries / writeOutcome 接受【注入的 client】（生产 = getSupabaseServiceClient()，
//     测试 = 假链式 client）；未注入 → { ok:false, reason:"no_client" }，绝不猜、绝不抛。
//   · 结算打分只认严格行情价（调用方用 fetchRealCandlesStrict，绝不 mock 价结算真实条目）。
//   · 止损优先不变量：target 与 stop 同刻双触 → 记 stop（亏损优先诚实，绝不自美）。
//   · 幂等保护：已有 outcome 的条目 → already_settled，绝不重复打分回写。

import { normalizeSignalEntry, RESOLVED_BY } from "./signalLedger.js";

export const LEDGER_TABLE = "signal_ledger";
export const ANCHORS_TABLE = "ledger_chain_anchors";

/**
 * entryToRow 产出的列集合（= SQL 表的「条目侧」列）。
 * 守卫测试拿它与 supabase/signal_ledger.sql 的列定义双向比对（漂移即 CI 红）。
 * seq/created_at/updated_at/settled_at/settle_meta 是 DB/写入方关注列，不在条目侧。
 */
export const LEDGER_ROW_COLUMNS = [
  "id", "symbol", "side", "direction", "issued_at", "strike", "expiry",
  "entry_price", "target_price", "stop_price", "horizon_days", "confidence",
  "data_source", "demo", "note", "fingerprint", "outcome", "outcome_invalid",
];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?)?/;

// 数值容错读取：PG numeric 经 JSON 可能是 number 或数字字符串；其余一律 null（不编造）。
// 注意 0 是合法数字（confidence=0），但价格列的 >0 校验交给 normalizeSignalEntry 的 posNum。
function toNum(v) {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function isoDay(s) {
  return typeof s === "string" ? s.slice(0, 10) : "";
}

// issuedAt + horizonDays → 到期日 YYYY-MM-DD；无法解析 → null（horizon 规则失效，诚实 open）
function addDays(dateStr, days) {
  const day = isoDay(dateStr);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isInteger(days) || days <= 0) return null;
  const d = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * 条目 → DB 行。输入可以是裸对象（内部走 normalizeSignalEntry 校验归一）。
 * 返回 { ok:true, row } 或 { ok:false, reason }。row 不含 seq/created_at/updated_at
 * （DB identity/默认值分配）；id 缺省时为 null（DB gen_random_uuid 分配）。
 */
export function entryToRow(input) {
  const n = normalizeSignalEntry(input);
  if (!n.valid) return { ok: false, reason: n.reason };
  const e = n.entry;
  return {
    ok: true,
    row: {
      id: e.id,
      symbol: e.symbol,
      side: e.side,
      direction: e.direction,
      issued_at: e.issuedAt,
      strike: e.strike,
      expiry: e.expiry,
      entry_price: e.entryPrice,
      target_price: e.targetPrice,
      stop_price: e.stopPrice,
      horizon_days: e.horizonDays,
      confidence: e.confidence,
      data_source: e.dataSource,
      demo: e.demo,
      note: e.note,
      fingerprint: e.fingerprint,
      outcome: e.outcome, // 发行时恒 null；种子历史数据可带
      outcome_invalid: e.outcomeInvalid,
    },
  };
}

/**
 * DB 行 → 条目（rowToEntry ∘ entryToRow 必须 round-trip 保真）。
 * 坏行（缺列/类型漂）→ { ok:false, reason }，绝不静默造条目。
 */
export function rowToEntry(row) {
  if (!row || typeof row !== "object" || Array.isArray(row)) {
    return { ok: false, reason: "row must be an object" };
  }
  const n = normalizeSignalEntry({
    id: typeof row.id === "string" && row.id !== "" ? row.id : null,
    symbol: row.symbol,
    side: row.side,
    direction: row.direction,
    issuedAt: row.issued_at,
    strike: toNum(row.strike),
    expiry: typeof row.expiry === "string" && row.expiry !== "" ? row.expiry : null,
    entryPrice: toNum(row.entry_price),
    targetPrice: toNum(row.target_price),
    stopPrice: toNum(row.stop_price),
    horizonDays: toNum(row.horizon_days),
    confidence: toNum(row.confidence),
    dataSource: row.data_source,
    demo: row.demo === true, // 诚实不变量：demo 只认显式 true
    note: typeof row.note === "string" ? row.note : "",
    fingerprint: row.fingerprint,
    outcome: row.outcome,
    outcomeInvalid: row.outcome_invalid === true,
  });
  if (!n.valid) return { ok: false, reason: n.reason };
  return { ok: true, entry: n.entry };
}

/**
 * 结算打分（纯函数）：按当前行情价判定条目是否触发的结算及方式。
 * @param {object} input   裸条目（内部归一；无效 → invalid_entry）
 * @param {object} priceInfo { price, asOf, source }
 *   price：严格行情价（fetchRealCandlesStrict 的 close）；缺失/非法 → bad_price（绝不猜价）
 *   asOf ：结算基准时刻（ISO 字符串）；非法 → bad_asof
 *   source：价格来源标注（进 settle_meta，诚实可溯）
 * 判定顺序（不变量）：
 *   1) 已有 outcome → already_settled（幂等保护，绝不重复结算）
 *   2) stop 命中 → stop（与 target 双触时 stop 优先：亏损优先诚实）
 *   3) target 命中 → target
 *   4) horizon 到期（asOf ≥ issuedAt+horizonDays）→ horizon
 *   5) 否则 open（无规则/未触发；无 stop/target/horizon 的条目永远 open——不编造结算）
 * 返回 { settled:true, outcome:{exitPrice,resolvedBy,resolvedAt}, meta:{source,priceMode} }
 *   或 { settled:false, reason }。exitPrice 四舍五入 4 位（与 backtest 口径一致）。
 */
export function scoreOutcome(input, priceInfo = {}) {
  const n = normalizeSignalEntry(input);
  if (!n.valid) return { settled: false, reason: "invalid_entry" };
  const e = n.entry;
  if (e.outcome) return { settled: false, reason: "already_settled" };

  const info = priceInfo && typeof priceInfo === "object" && !Array.isArray(priceInfo) ? priceInfo : {};
  const price = toNum(info.price);
  if (price === null || price <= 0) return { settled: false, reason: "bad_price" };
  const asOf = typeof info.asOf === "string" ? info.asOf.trim() : "";
  if (!ISO_DATE_RE.test(asOf)) return { settled: false, reason: "bad_asof" };
  const source = typeof info.source === "string" && info.source !== "" ? info.source : "unknown";

  const dir = e.direction === "short" ? -1 : 1;
  // long：price ≤ stop 触损、price ≥ target 触盈；short 镜像。
  const hitStop = e.stopPrice !== null && (dir === 1 ? price <= e.stopPrice : price >= e.stopPrice);
  const hitTarget = e.targetPrice !== null && (dir === 1 ? price >= e.targetPrice : price <= e.targetPrice);

  let resolvedBy = null;
  if (hitStop) resolvedBy = "stop";
  else if (hitTarget) resolvedBy = "target";
  else {
    const due = e.horizonDays !== null ? addDays(e.issuedAt, e.horizonDays) : null;
    if (due !== null && isoDay(asOf) >= due) resolvedBy = "horizon";
  }
  if (!resolvedBy) return { settled: false, reason: "open" };

  const exitPrice = Math.round(price * 10000) / 10000;
  return {
    settled: true,
    outcome: { exitPrice, resolvedBy, resolvedAt: asOf },
    meta: { source, priceMode: "strict" }, // priceMode:strict = 严格行情（非 mock）——诚实标注
  };
}

/**
 * 批量结算规划（纯函数）：对一批条目逐条 scoreOutcome，产出可执行计划 + 分桶计数。
 * @param {Array}  entries   裸条目数组（坏条目计入 invalid，不抛）
 * @param {object} priceMap  { SYMBOL: number | { price } }；缺失/非法 → no_price 桶（绝不猜价）
 * @param {string} asOf      全批统一结算基准时刻（ISO）
 * @param {string} source    价格来源标注
 * 计数桶（互斥）：settled / open / noPrice / invalid / error（bad_asof 等调用方错误）。
 * results[i] = { index, symbol, settled, reason, outcome?, meta? }——index 对齐入参，
 * 调用方（cron）据此取 entry.id 回写。永不抛。
 */
export function planSettlement(entries = [], priceMap = {}, asOf = "", source = "unknown") {
  if (!Array.isArray(entries)) return { ok: false, reason: "entries must be an array" };
  const map = priceMap && typeof priceMap === "object" && !Array.isArray(priceMap) ? priceMap : {};
  // 键归一大写（symbol 查表大小写不敏感）；own-keys only，防 __proto__ 等原型链键污染。
  const normMap = {};
  for (const k of Object.keys(map)) normMap[k.trim().toUpperCase()] = map[k];
  const results = [];
  const counts = { settled: 0, open: 0, noPrice: 0, invalid: 0, error: 0 };
  entries.forEach((raw, index) => {
    const sym =
      raw && typeof raw === "object" && typeof raw.symbol === "string"
        ? raw.symbol.trim().toUpperCase()
        : "";
    const hit = sym !== "" && Object.prototype.hasOwnProperty.call(normMap, sym) ? normMap[sym] : undefined;
    const price = hit && typeof hit === "object" && !Array.isArray(hit) ? hit.price : hit;
    const r = scoreOutcome(raw, { price, asOf, source });
    const symbol = sym !== "" ? sym : null;
    if (r.settled) {
      counts.settled++;
      results.push({ index, symbol, settled: true, outcome: r.outcome, meta: r.meta });
    } else if (r.reason === "open") {
      counts.open++;
      results.push({ index, symbol, settled: false, reason: "open" });
    } else if (r.reason === "bad_price") {
      counts.noPrice++;
      results.push({ index, symbol, settled: false, reason: "no_price" });
    } else if (r.reason === "invalid_entry" || r.reason === "already_settled") {
      counts.invalid++;
      results.push({ index, symbol, settled: false, reason: r.reason });
    } else {
      counts.error++;
      results.push({ index, symbol, settled: false, reason: r.reason });
    }
  });
  return { ok: true, asOf, source, results, ...counts };
}

// ── DB 存取（client 注入；未注入 → no_client，绝不抛）────────────────────────────

/**
 * 读取未结算条目（outcome is null，按 seq 升序 = 链序）。
 * 返回 { ok:true, entries, invalid, invalidReasons } 或 { ok:false, reason }。
 * 坏行计入 invalid（数据质量可见），不阻塞好条目。
 */
export async function loadOpenEntries(client) {
  if (!client || typeof client.from !== "function") return { ok: false, reason: "no_client" };
  try {
    let q = client.from(LEDGER_TABLE).select("*");
    if (q && typeof q.is === "function") q = q.is("outcome", null);
    if (q && typeof q.order === "function") q = q.order("seq", { ascending: true });
    const { data, error } = await q;
    if (error) return { ok: false, reason: `query_failed:${error.message || "unknown"}` };
    const rows = Array.isArray(data) ? data : [];
    const entries = [];
    const invalidReasons = [];
    for (const row of rows) {
      const r = rowToEntry(row);
      if (r.ok) entries.push(r.entry);
      else invalidReasons.push(r.reason);
    }
    return { ok: true, entries, invalid: invalidReasons.length, invalidReasons };
  } catch (err) {
    return { ok: false, reason: `query_threw:${(err && err.message) || "unknown"}` };
  }
}

/**
 * 结算回写（service client 专用）：只动 outcome / outcome_invalid / settled_at / settle_meta /
 * updated_at（与 DB 不可变 trigger 的允许列一致）。
 * 校验 fail-closed：id 必须 uuid；outcome 形状必须合法（exitPrice>0、resolvedBy ∈ RESOLVED_BY）。
 * 返回 { ok:true } 或 { ok:false, reason }。
 */
export async function writeOutcome(client, update = {}) {
  if (!client || typeof client.from !== "function") return { ok: false, reason: "no_client" };
  const u = update && typeof update === "object" && !Array.isArray(update) ? update : {};
  const id = typeof u.id === "string" ? u.id.trim() : "";
  if (!UUID_RE.test(id)) return { ok: false, reason: "bad_id" };
  const o = u.outcome && typeof u.outcome === "object" && !Array.isArray(u.outcome) ? u.outcome : null;
  if (!o) return { ok: false, reason: "bad_outcome" };
  const exitPrice = toNum(o.exitPrice);
  if (exitPrice === null || exitPrice <= 0) return { ok: false, reason: "bad_outcome" };
  if (!RESOLVED_BY.includes(o.resolvedBy)) return { ok: false, reason: "bad_outcome" };
  const resolvedAt = typeof o.resolvedAt === "string" && o.resolvedAt !== "" ? o.resolvedAt : null;
  const settledAt =
    typeof u.settledAt === "string" && u.settledAt !== "" ? u.settledAt : new Date().toISOString();
  const meta = u.meta && typeof u.meta === "object" && !Array.isArray(u.meta) ? u.meta : null;
  try {
    let q = client.from(LEDGER_TABLE).update({
      outcome: { exitPrice, resolvedBy: o.resolvedBy, resolvedAt },
      outcome_invalid: false,
      settled_at: settledAt,
      settle_meta: meta,
      updated_at: new Date().toISOString(),
    });
    if (q && typeof q.eq === "function") q = q.eq("id", id);
    const { error } = await q;
    if (error) return { ok: false, reason: `update_failed:${error.message || "unknown"}` };
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: `update_threw:${(err && err.message) || "unknown"}` };
  }
}