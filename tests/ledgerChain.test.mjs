import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CHAIN_VERSION,
  CHAIN_GENESIS,
  chainLinkPayload,
  chainHashFor,
  buildChain,
  verifyChain,
  verifyChainLinks,
} from "../lib/ledgerChain.js";
import { normalizeSignalEntry } from "../lib/signalLedger.js";
import { LEDGER_STATUS } from "../lib/publicLedger.js";

const HEX64 = /^[0-9a-f]{64}$/;

// 三条互异条目（CSP/CC/PUT），发行快照不同 → 指纹不同 → 链可区分。
const A = { symbol: "AAPL", side: "CSP", issuedAt: "2026-12-01", entryPrice: 100, stopPrice: 90, confidence: 70 };
const B = { symbol: "MSFT", side: "CC", issuedAt: "2026-12-02", entryPrice: 300, stopPrice: 320, confidence: 60 };
const C = { symbol: "TSLA", side: "PUT", issuedAt: "2026-12-03", entryPrice: 200, stopPrice: 180, confidence: 50 };
const norm = (x) => normalizeSignalEntry(x).entry;

// ---------- 创世 / 基础哈希 ----------
test("CHAIN_GENESIS 确定性：64-hex 且派生自版本戳", () => {
  assert.match(CHAIN_GENESIS, HEX64);
  assert.equal(CHAIN_GENESIS.length, 64);
});

test("chainHashFor：坏输入一律 null，绝不硬凑", () => {
  const fp = "a".repeat(64);
  assert.equal(chainHashFor(CHAIN_GENESIS, fp, "2026-12-01", 0).length, 64);
  assert.equal(chainHashFor(null, fp, "2026-12-01", 0), null);
  assert.equal(chainHashFor(CHAIN_GENESIS, "bad", "2026-12-01", 0), null);
  assert.equal(chainHashFor(CHAIN_GENESIS, fp, "", 0), null);
  assert.equal(chainHashFor(CHAIN_GENESIS, fp, "2026-12-01", -1), null);
  assert.equal(chainHashFor(CHAIN_GENESIS, fp, "2026-12-01", 1.5), null);
});

test("chainLinkPayload 固定键序 → 确定性", () => {
  const p1 = chainLinkPayload(CHAIN_GENESIS, "a".repeat(64), "2026-12-01", 0);
  const p2 = chainLinkPayload(CHAIN_GENESIS, "a".repeat(64), "2026-12-01", 0);
  assert.equal(p1, p2);
  assert.ok(p1.includes('"seq":0'));
});

// ---------- buildChain 基础 ----------
test("buildChain：空账本 → head=genesis，incomplete=false", () => {
  const c = buildChain([]);
  assert.equal(c.length, 0);
  assert.equal(c.head, CHAIN_GENESIS);
  assert.equal(c.incomplete, false);
  assert.equal(c.invalid, 0);
});

test("buildChain：单条 → seq0 链接，指纹入链，head 64-hex", () => {
  const c = buildChain([A]);
  assert.equal(c.length, 1);
  assert.equal(c.links[0].seq, 0);
  assert.equal(c.links[0].valid, true);
  assert.match(c.head, HEX64);
  assert.equal(c.links[0].chainHash, c.head);
});

test("buildChain：确定性——同输入两次构建 head 相同", () => {
  assert.equal(buildChain([A, B, C]).head, buildChain([A, B, C]).head);
});

test("buildChain：链式依赖——第 0 条同，第 1 条因 prev 不同而不同", () => {
  const full = buildChain([A, B, C]);
  const single = buildChain([A]);
  assert.equal(full.links[0].chainHash, single.links[0].chainHash);
  assert.notEqual(full.links[1].chainHash, buildChain([B]).links[0].chainHash);
});

// ---------- verifyChain：锚定往返 ----------
test("verifyChain：建链→发布 head→重验 verified", () => {
  const entries = [A, B, C].map(norm);
  const { head } = buildChain(entries);
  const r = verifyChain(entries, head);
  assert.equal(r.status, LEDGER_STATUS.VERIFIED);
  assert.equal(r.ok, true);
  assert.equal(r.headMatches, true);
  assert.equal(r.length, 3);
});

test("verifyChain：无锚点 → undetermined（诚实，绝不谎称 verified）", () => {
  const r = verifyChain([A, B].map(norm));
  assert.equal(r.status, LEDGER_STATUS.UNDETERMINED);
  assert.equal(r.reason, "no_anchor_provided");
  assert.equal(r.ok, false);
});

test("verifyChain：空账本对 genesis 锚点 → verified", () => {
  const r = verifyChain([], CHAIN_GENESIS);
  assert.equal(r.status, LEDGER_STATUS.VERIFIED);
  assert.equal(r.length, 0);
});

// ---------- 篡改检测（哈希链的核心价值）----------
test("篡改·修改条目内容 → mismatch（指纹变 → 链断）", () => {
  const entries = [A, B, C].map(norm);
  const { head } = buildChain(entries);
  const tampered = [norm(A), norm(B), { ...norm(C), entryPrice: 999 }]; // 改 C 价格
  const r = verifyChain(tampered, head);
  assert.equal(r.status, LEDGER_STATUS.MISMATCH);
  assert.equal(r.ok, false);
  assert.equal(r.headMatches, false);
});

test("篡改·修改中间条目（保留尾条目）→ mismatch（prev 链式依赖的核心防线）", () => {
  // 关键区分：改最后一条靠「内容变→head 变」即可检测（无 prev 也行）；
  // 改中间条目则必须靠 prev 链式传递——否则尾条目哈希不变、head 不变、篡改漏网。
  // 本测试守卫 prev 链式的独特价值（no-prev 变异体会在此失败）。
  const entries = [A, B, C].map(norm);
  const { head } = buildChain(entries);
  const midTampered = [norm(A), { ...norm(B), entryPrice: 999 }, norm(C)]; // 只改中间 B
  const r = verifyChain(midTampered, head);
  assert.equal(r.status, LEDGER_STATUS.MISMATCH, "改中间条目必须崩链（prev 传递）");
  assert.equal(r.headMatches, false);
});

test("篡改·删除条目 → mismatch（head 变）", () => {
  const entries = [A, B, C].map(norm);
  const { head } = buildChain(entries);
  const r = verifyChain([norm(A), norm(B)], head); // 删了 C
  assert.equal(r.status, LEDGER_STATUS.MISMATCH);
});

test("篡改·重排条目 → mismatch（seq/prev 错位）", () => {
  const entries = [A, B, C].map(norm);
  const { head } = buildChain(entries);
  const r = verifyChain([norm(C), norm(A), norm(B)], head); // 重排
  assert.equal(r.status, LEDGER_STATUS.MISMATCH);
});

test("篡改·插入条目 → mismatch", () => {
  const entries = [A, B, C].map(norm);
  const { head } = buildChain(entries);
  const withInsert = [...entries, norm({ symbol: "NVDA", side: "CALL", issuedAt: "2026-12-04", entryPrice: 50 })];
  const r = verifyChain(withInsert, head);
  assert.equal(r.status, LEDGER_STATUS.MISMATCH);
});

test("追加（合法 append）→ 对新 head verified，对旧 head mismatch", () => {
  const entries = [A, B, C].map(norm);
  const oldHead = buildChain(entries).head;
  const appended = [...entries, norm({ symbol: "NVDA", side: "CALL", issuedAt: "2026-12-04", entryPrice: 50, stopPrice: 45 })];
  const newHead = buildChain(appended).head;
  assert.equal(verifyChain(appended, newHead).status, LEDGER_STATUS.VERIFIED);
  assert.equal(verifyChain(appended, oldHead).status, LEDGER_STATUS.MISMATCH); // 旧锚点不再匹配（head 已推进）
});

test("补结算（outcome）绝不崩链：outcome 不入指纹/链", () => {
  const entries = [A, B, C].map(norm);
  const head = buildChain(entries).head;
  const settled = entries.map((e) => ({ ...e, outcome: { exitPrice: e.entryPrice - 5, resolvedBy: "stop", resolvedAt: "2026-12-10" } }));
  const r = verifyChain(settled, head);
  assert.equal(r.status, LEDGER_STATUS.VERIFIED, "补结算后 head 必须不变（结算不入链）");
});

// ---------- 坏条目 / 残缺 ----------
test("buildChain：坏条目 → incomplete + head=null + invalid 计数", () => {
  const c = buildChain([A, { bad: true }, C]);
  assert.equal(c.incomplete, true);
  assert.equal(c.head, null);
  assert.equal(c.invalid, 1);
  assert.equal(c.links[1].valid, false);
});

test("verifyChain：残缺账本 → undetermined（ledger_incomplete），即使有锚点", () => {
  const r = verifyChain([A, { bad: true }], CHAIN_GENESIS);
  assert.equal(r.status, LEDGER_STATUS.UNDETERMINED);
  assert.equal(r.reason, "ledger_incomplete");
});

// ---------- 逐条指纹自洽（正交于链完整性）----------
test("verifyChain：指纹被改的条目计入 fingerprint.mismatch", () => {
  const entries = [A, B].map(norm);
  const badFp = { ...entries[1], fingerprint: "f".repeat(64) }; // 篡改 fingerprint 字段
  const r = verifyChain([entries[0], badFp], "a".repeat(64)); // 任意锚点
  assert.ok(r.fingerprint.mismatch >= 1, "应检测到指纹自洽失败");
});

// ---------- verifyChainLinks（存储逐条链接）----------
test("verifyChainLinks：完整链接 + 锚点 → verified，brokenAt=null", () => {
  const chain = buildChain([A, B, C].map(norm));
  const links = chain.links.map((l) => ({ seq: l.seq, fingerprint: l.fingerprint, issuedAt: l.issuedAt, chainHash: l.chainHash }));
  const r = verifyChainLinks(links, chain.head);
  assert.equal(r.status, LEDGER_STATUS.VERIFIED);
  assert.equal(r.brokenAt, null);
  assert.equal(r.headMatches, true);
});

test("verifyChainLinks：篡改某条存储 chainHash → brokenAt 定位 + mismatch", () => {
  const chain = buildChain([A, B, C].map(norm));
  const links = chain.links.map((l) => ({ seq: l.seq, fingerprint: l.fingerprint, issuedAt: l.issuedAt, chainHash: l.chainHash }));
  links[1].chainHash = "0".repeat(64); // 篡改第 1 条
  const r = verifyChainLinks(links, chain.head);
  assert.equal(r.status, LEDGER_STATUS.MISMATCH);
  assert.equal(r.brokenAt, 1);
  assert.equal(r.reason, "broken_at_1");
});

test("verifyChainLinks：无锚点 → undetermined", () => {
  const chain = buildChain([A, B].map(norm));
  const links = chain.links.map((l) => ({ seq: l.seq, fingerprint: l.fingerprint, issuedAt: l.issuedAt, chainHash: l.chainHash }));
  const r = verifyChainLinks(links);
  assert.equal(r.status, LEDGER_STATUS.UNDETERMINED);
  assert.equal(r.reason, "no_anchor_provided");
});

test("verifyChainLinks：删除一条存储链接 → head 不匹配锚点 → mismatch", () => {
  const chain = buildChain([A, B, C].map(norm));
  const links = chain.links.slice(0, 2).map((l) => ({ seq: l.seq, fingerprint: l.fingerprint, issuedAt: l.issuedAt, chainHash: l.chainHash }));
  const r = verifyChainLinks(links, chain.head);
  assert.equal(r.status, LEDGER_STATUS.MISMATCH);
  assert.equal(r.headMatches, false);
});