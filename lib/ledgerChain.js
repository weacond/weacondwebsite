// lib/ledgerChain.js — 信号账本防篡改哈希链（tamper-evident attested ledger）
//
// 定位：网站核心 =「公开可验证的信号账本」。lib/signalLedger.js 解决「单条记录」的
// 归一/结算/指纹；本模块在其上叠「账本级」防篡改——把整本账链接成哈希链，使
//   ① 任何插入/删除/重排/修改条目都会从该点起链式崩断（head 不再匹配已发布锚点）；
//   ② 只需发布一个 head 哈希，即可对**整本账**做不可证伪的锚定（一个哈希承诺全部历史）；
//   ③ 任何人拿到条目 + 本模块即可独立重算复现，无需信任站点。
// 这正是调研（docs/MARKET_RESEARCH_2026-12.md §2）里 Koryu/ChainRated 的
// 「hash chain certified history / attested ledger」可信模型，也是蓝图
// 「建立『不可证伪』的权威」的核心落地件。Phase C 公开账本页的地基。
//
// 设计取向（对齐仓库「永不假成功 / 诚实降级」文化，测试逐条守卫）：
//   · 纯函数、确定性、SSR/Edge 安全、零副作用、零外部依赖（仅 lib/sha256 + signalLedger）。
//   · 链提交到「发行快照指纹」（fingerprintSignalEntry 口径）——outcome 是事后结算，
//     不入链（与 signalLedger「发行记录不可变，结算结果后补」一致）：补结算绝不崩链。
//   · 坏条目 → 诚实 { valid:false, reason }，链标记 incomplete，绝不用占位哈希假装续链。
//   · 无锚点（reportedHead 缺省）→ undetermined（无锚点无法证明整本账未被整体替换，
//     只能自洽重算——诚实呈现，绝不谎称 verified）。
//   · demo 条目照常入链（链承诺的是「记录序列的完整性」，非业绩统计；剔除 demo 会制造链缺口）。
//
// 链结构（每条 link）：chainHash_i = SHA256( JSON{ v, prev: chainHash_{i-1}, fp, at, seq } )
//   · genesis：chainHash_{-1} = CHAIN_GENESIS（确定性常量，跨运行/跨机器可复现）。
//   · seq = 条目在账本中的序号（0 起）——即使两条 fingerprint+issuedAt 全同，seq 也不同，
//     杜绝「重排同值条目」逃过链校验。
//   · 输入顺序 = 记录顺序（append order）；重排即篡改 → 链断。

import { sha256 } from "./sha256.js";
import { normalizeSignalEntry, fingerprintSignalEntry, verifySignalEntry } from "./signalLedger.js";
import { LEDGER_STATUS } from "./publicLedger.js";

/** 链版本戳（升级链规则时 +1，旧锚点随之失效——显式版本化，绝不静默改规则）。 */
export const CHAIN_VERSION = "weacond-ledger-chain:v1";

/**
 * 创世哈希（链头 prev 的初值）。确定性派生自版本戳——跨运行/跨机器可复现，
 * 且自带「这是哪一版链规则」的语义。空账本的 head 即为此值。
 */
export const CHAIN_GENESIS = sha256(`${CHAIN_VERSION}:genesis`);

const FP_RE = /^[0-9a-f]{64}$/i;

/** 解析条目应入链的指纹：优先用记录值（承诺「已记录内容」），缺省时确定性重算（非编造）。 */
function resolveFingerprint(entry) {
  if (typeof entry.fingerprint === "string" && FP_RE.test(entry.fingerprint.trim())) {
    return entry.fingerprint.trim().toLowerCase();
  }
  const computed = fingerprintSignalEntry(entry);
  return typeof computed === "string" && FP_RE.test(computed) ? computed : null;
}

/**
 * 单条链接的规范载荷（固定键序 → JSON.stringify 确定性）。导出供透明审计/复现。
 */
export function chainLinkPayload(prev, fingerprint, issuedAt, seq) {
  return JSON.stringify({ v: 1, prev, fp: fingerprint, at: issuedAt, seq });
}

/** 计算单条链接哈希。任一输入形状坏 → null（诚实，绝不硬凑）。 */
export function chainHashFor(prev, fingerprint, issuedAt, seq) {
  if (typeof prev !== "string" || !FP_RE.test(prev)) return null;
  if (typeof fingerprint !== "string" || !FP_RE.test(fingerprint)) return null;
  if (typeof issuedAt !== "string" || issuedAt === "") return null;
  if (!Number.isInteger(seq) || seq < 0) return null;
  return sha256(chainLinkPayload(prev, fingerprint, issuedAt, seq));
}

/**
 * 构建账本哈希链。
 * @param {Array} entries 裸条目或已归一条目（内部再归一，幂等）
 * @returns {{version:string, length:number, head:string|null, links:Array, invalid:number, incomplete:boolean, reason?:string}}
 *   links[i] = { seq, valid, symbol?, side?, issuedAt?, fingerprint?, chainHash?, reason? }
 *   head = 末条有效 chainHash；任一坏条目 → head=null + incomplete=true（不发布残缺锚点）。
 *   空账本 → { length:0, head:CHAIN_GENESIS, links:[], incomplete:false }。
 */
export function buildChain(entries) {
  const links = [];
  let invalid = 0;
  let prev = CHAIN_GENESIS;
  let head = CHAIN_GENESIS; // 空账本默认 head=genesis
  let incomplete = false;
  const arr = Array.isArray(entries) ? entries : [];
  for (let seq = 0; seq < arr.length; seq++) {
    const norm = normalizeSignalEntry(arr[seq]);
    if (!norm.valid) {
      invalid++;
      incomplete = true;
      links.push({ seq, valid: false, reason: norm.reason || "invalid_entry", chainHash: null });
      continue; // 坏条目不入链，prev 不推进（incomplete 已标记）
    }
    const e = norm.entry;
    const fp = resolveFingerprint(e);
    if (!fp) {
      invalid++;
      incomplete = true;
      links.push({ seq, valid: false, reason: "no_fingerprint", chainHash: null });
      continue;
    }
    const chainHash = chainHashFor(prev, fp, e.issuedAt, seq);
    if (!chainHash) {
      invalid++;
      incomplete = true;
      links.push({ seq, valid: false, reason: "chain_hash_failed", chainHash: null });
      continue;
    }
    links.push({
      seq,
      valid: true,
      symbol: e.symbol,
      side: e.side,
      issuedAt: e.issuedAt,
      fingerprint: fp,
      chainHash,
    });
    prev = chainHash;
    head = chainHash;
  }
  const out = { version: CHAIN_VERSION, length: links.length, head: incomplete ? null : head, links, invalid, incomplete };
  if (incomplete) out.reason = "ledger_incomplete";
  return out;
}

/**
 * 验证账本完整性（对已发布锚点）。
 * @param {Array} entries 账本条目（与建链时同一份）
 * @param {string} [reportedHead] 已发布的锚点 head（缺省 → 无锚点，undetermined）
 * @returns {{status:string, ok:boolean, mismatch:boolean, anchored:boolean, length:number,
 *            head:string|null, reportedHead:string|null, headMatches:boolean|null,
 *            fingerprint:{verified:number,mismatch:number,undetermined:number},
 *            invalid:number, reason?:string}}
 *   status 三态（复用 LEDGER_STATUS）：
 *     verified    — 有锚点且重算 head == reportedHead（整本账未被篡改）；
 *     mismatch    — 有锚点但 head != reportedHead（账本被改 / 锚点错）；
 *     undetermined— 无锚点 / 账本残缺（坏条目）——无法判定，诚实呈现。
 *   fingerprint.* = 逐条「指纹自洽」计数（正交于链完整性：条目 fingerprint 是否匹配其 spec）。
 */
export function verifyChain(entries, reportedHead) {
  const chain = buildChain(entries);
  const fp = { verified: 0, mismatch: 0, undetermined: 0 };
  for (const raw of Array.isArray(entries) ? entries : []) {
    const norm = normalizeSignalEntry(raw);
    if (!norm.valid) continue; // 坏条目已计入 invalid
    const v = verifySignalEntry(norm.entry);
    fp[v.status] = (fp[v.status] || 0) + 1;
  }
  const anchored = typeof reportedHead === "string" && FP_RE.test(reportedHead.trim());
  const base = {
    length: chain.length,
    head: chain.head,
    reportedHead: anchored ? reportedHead.trim().toLowerCase() : null,
    headMatches: null,
    fingerprint: fp,
    invalid: chain.invalid,
  };
  if (!anchored) {
    return { ...base, status: LEDGER_STATUS.UNDETERMINED, ok: false, mismatch: false, headMatches: null, reason: "no_anchor_provided" };
  }
  if (chain.incomplete) {
    return { ...base, status: LEDGER_STATUS.UNDETERMINED, ok: false, mismatch: false, headMatches: null, reason: "ledger_incomplete" };
  }
  const headMatches = chain.head === base.reportedHead;
  return {
    ...base,
    headMatches,
    status: headMatches ? LEDGER_STATUS.VERIFIED : LEDGER_STATUS.MISMATCH,
    ok: headMatches,
    mismatch: !headMatches,
  };
}

/**
 * 验证「已存储的逐条链接」（公开账本页存了每条 chainHash 时用）。
 * 逐条重算并与存储值比对，定位首个断点；再与锚点 head 比对。
 * @param {Array} storedLinks [{ seq, fingerprint, issuedAt, chainHash }]
 * @param {string} [reportedHead] 已发布锚点（缺省 → 只查内部自洽，undetermined）
 * @returns {{status:string, ok:boolean, mismatch:boolean, brokenAt:number|null,
 *            length:number, head:string|null, headMatches:boolean|null, reason?:string}}
 */
export function verifyChainLinks(storedLinks, reportedHead) {
  const links = Array.isArray(storedLinks) ? storedLinks : [];
  const anchored = typeof reportedHead === "string" && FP_RE.test(reportedHead.trim());
  let prev = CHAIN_GENESIS;
  let brokenAt = null;
  let head = null;
  for (let i = 0; i < links.length; i++) {
    const l = links[i] || {};
    const seq = Number.isInteger(l.seq) ? l.seq : i;
    const recomputed = chainHashFor(prev, l.fingerprint, l.issuedAt, seq);
    const stored = typeof l.chainHash === "string" ? l.chainHash.trim().toLowerCase() : null;
    if (brokenAt === null && (!recomputed || !stored || recomputed !== stored)) {
      brokenAt = i;
    }
    if (recomputed) {
      prev = recomputed;
      head = recomputed;
    }
  }
  const base = { length: links.length, head, brokenAt };
  if (!anchored) {
    return { ...base, status: LEDGER_STATUS.UNDETERMINED, ok: false, mismatch: false, headMatches: null, reason: "no_anchor_provided" };
  }
  const target = reportedHead.trim().toLowerCase();
  const headMatches = head === target;
  const ok = brokenAt === null && headMatches;
  return {
    ...base,
    headMatches,
    status: ok ? LEDGER_STATUS.VERIFIED : LEDGER_STATUS.MISMATCH,
    ok,
    mismatch: !ok,
    reason: brokenAt !== null ? `broken_at_${brokenAt}` : headMatches ? undefined : "head_mismatch",
  };
}

export default buildChain;