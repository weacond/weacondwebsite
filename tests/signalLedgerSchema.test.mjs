// tests/signalLedgerSchema.test.mjs — 信号账本 schema 契约守卫（Phase B）
//
// 背景：supabase/signal_ledger.sql 与 lib/ledgerStore.js（LEDGER_ROW_COLUMNS）/
// lib/signalLedger.js（LEDGER_SIDES 语义）是同一契约的两面。CI 不跑真库，
// 若 SQL 列漂移（改名/换类型/加列未同步代码）或 trigger 白名单漏锁新列，结算回写会在
// 生产静默失效（trigger raise）或发行记录可被篡改。本测试直接读 SQL 文本双向断言。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { LEDGER_ROW_COLUMNS } from "../lib/ledgerStore.js";
import { LEDGER_SIDES } from "../lib/signalLedger.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sql = fs.readFileSync(path.join(__dirname, "../supabase/signal_ledger.sql"), "utf8");

// 取某张表的列定义块（镜像 newsAlertsSchema.test.mjs 的括号配平解析）
function tableBlock(name) {
  const re = new RegExp("create\\s+table\\s+(?:if\\s+not\\s+exists\\s+)?" + name + "\\s*\\(", "i");
  const m = re.exec(sql);
  assert.ok(m, "应找到 " + name + " 的 create table 块");
  let i = m.index + m[0].length;
  let depth = 1;
  let buf = "";
  while (i < sql.length && depth > 0) {
    const c = sql[i];
    if (c === "(") depth++;
    else if (c === ")") {
      depth--;
      if (depth === 0) break;
    }
    buf += c;
    i++;
  }
  return buf;
}

// 解析列定义块 → 列名数组（首词 + 类型词）
function parseColumns(block) {
  const cols = [];
  for (const line of block.split("\n")) {
    const m = /^\s*([a-z_][a-z0-9_]*)\s+(uuid|text|numeric|integer|bigint|boolean|jsonb|timestamptz)\b/i.exec(line);
    if (m) cols.push(m[1]);
  }
  return cols;
}

const ledgerBlock = tableBlock("signal_ledger");
const ledgerCols = parseColumns(ledgerBlock);
// DB/写入方关注列（非条目侧）：seq identity、审计与结算时间戳/元数据
const DB_SIDE_COLS = ["seq", "created_at", "updated_at", "settled_at", "settle_meta"];

test("signal_ledger：条目侧列与 LEDGER_ROW_COLUMNS 一一对应（代码有的列 SQL 必须有）", () => {
  for (const col of LEDGER_ROW_COLUMNS) {
    assert.ok(ledgerCols.includes(col), `SQL 缺列：${col}（ledgerStore 会写不进）`);
  }
});

test("signal_ledger：SQL 列集合 = 条目侧 ∪ DB 侧白名单（双向：SQL 多列/代码多列都红）", () => {
  const allowed = new Set([...LEDGER_ROW_COLUMNS, ...DB_SIDE_COLS]);
  for (const col of ledgerCols) {
    assert.ok(allowed.has(col), `SQL 多出未登记列：${col}（同步 ledgerStore 或移入 DB_SIDE_COLS）`);
  }
  assert.equal(ledgerCols.length, allowed.size, `列数应恰为 ${allowed.size}（实际 ${ledgerCols.length}）`);
});

test("signal_ledger：side 枚举与 lib/signalLedger.js LEDGER_SIDES 完全一致（单一事实源）", () => {
  const m = /side\s+text\s+not\s+null\s+check\s*\(\s*side\s+in\s*\(([^)]+)\)/i.exec(ledgerBlock);
  assert.ok(m, "应有 side 的 check 约束");
  const sqlSides = m[1].split(",").map((s) => s.trim().replace(/^'|'$/g, ""));
  assert.deepEqual(sqlSides, [...LEDGER_SIDES]);
});

test("signal_ledger：direction 只认 long/short（normalizeSignalEntry 语义）", () => {
  assert.match(ledgerBlock, /direction\s+text\s+not\s+null\s+default\s+'long'\s+check\s*\(\s*direction\s+in\s*\('long'\s*,\s*'short'\s*\)\)/i);
});

test("signal_ledger：fingerprint 列为 64-hex check（与 FP_RE 同形）；confidence 限 [0,100]", () => {
  assert.match(ledgerBlock, /fingerprint\s+text\s+check\s*\(\s*fingerprint\s+is\s+null\s+or\s+fingerprint\s+~\s+'\^\[0-9a-f\]\{64\}\$'\s*\)/i);
  assert.match(ledgerBlock, /confidence\s+numeric\s+check\s*\(\s*confidence\s+is\s+null\s+or\s*\(\s*confidence\s*>=\s*0\s+and\s+confidence\s*<=\s*100\s*\)\s*\)/i);
});

test("signal_ledger：issued_at 存 text（round-trip 逐字符保真），非 timestamptz", () => {
  assert.match(ledgerBlock, /issued_at\s+text\s+not\s+null/i);
  assert.doesNotMatch(ledgerBlock, /issued_at\s+timestamptz/i);
});

test("signal_ledger：seq 为 unique identity（链序号不可重复，乱序/重放插入在 DB 层失败）", () => {
  assert.match(ledgerBlock, /seq\s+bigint\s+generated\s+by\s+default\s+as\s+identity\s+unique\s+not\s+null/i);
});

test("signal_ledger：RLS 开启 + 公开读策略（账本即产品）；无任何 anon 写策略", () => {
  assert.match(sql, /alter\s+table\s+signal_ledger\s+enable\s+row\s+level\s+security/i);
  assert.match(sql, /create\s+policy\s+"signal_ledger_public_read"\s+on\s+signal_ledger\s+for\s+select\s+to\s+anon,\s*authenticated\s+using\s*\(\s*true\s*\)/i);
  // 写防线：全文件不得出现 insert/update/delete 策略（trigger 的 before update 不是策略）
  assert.doesNotMatch(sql, /create\s+policy[^;]*for\s+(insert|update|delete)/i);
});

test("signal_ledger：open 工作集部分索引存在（结算 cron 按 seq 扫未结算行）", () => {
  assert.match(sql, /create\s+index[^;]*on\s+signal_ledger\s*\(seq\)\s*where\s+outcome\s+is\s+null/i);
});

test("不可变 trigger：白名单锁死全部发行列（新增列漏进 trigger → 本测试红）", () => {
  assert.match(sql, /create\s+trigger\s+signal_ledger_immutability\s+before\s+update\s+on\s+signal_ledger/i);
  assert.match(sql, /raise\s+exception\s+'signal_ledger:\s*issuance\s+columns\s+are\s+immutable/i);
  // trigger 函数体里 new.X is distinct from old.X 覆盖的列 = 条目侧列（除结算两列）∪ {seq, created_at}
  const fnBody = /enforce_signal_ledger_immutability\(\)[\s\S]*?\$\$\s*begin([\s\S]*?)end;\s*\$\$/i.exec(sql);
  assert.ok(fnBody, "应找到 trigger 函数体");
  const locked = new Set();
  for (const m of fnBody[1].matchAll(/new\.([a-z_]+)\s+is\s+distinct\s+from\s+old\./gi)) locked.add(m[1]);
  const mustLock = new Set([
    ...LEDGER_ROW_COLUMNS.filter((c) => c !== "outcome" && c !== "outcome_invalid"),
    "seq",
    "created_at",
  ]);
  for (const col of mustLock) {
    assert.ok(locked.has(col), `trigger 漏锁发行列：${col}（可被篡改！）`);
  }
  // 反向：结算列不得被锁（否则回写会被自己的 trigger 拒绝）
  for (const col of ["outcome", "outcome_invalid", "settled_at", "settle_meta"]) {
    assert.ok(!locked.has(col), `trigger 误锁结算列：${col}（回写会失败）`);
  }
});

test("ledger_chain_anchors：head 64-hex + channel 枚举 + 公开读（Phase C 锚点登记）", () => {
  const block = tableBlock("ledger_chain_anchors");
  assert.match(block, /head\s+text\s+not\s+null\s+check\s*\(\s*head\s+~\s+'\^\[0-9a-f\]\{64\}\$'\s*\)/i);
  assert.match(block, /channel\s+text\s+not\s+null\s+check\s*\(\s*channel\s+in\s*\('git'\s*,\s*'blog'\s*,\s*'tweet'\s*,\s*'manual'\)\)/i);
  assert.match(sql, /alter\s+table\s+ledger_chain_anchors\s+enable\s+row\s+level\s+security/i);
  assert.match(sql, /create\s+policy\s+"ledger_chain_anchors_public_read"\s+on\s+ledger_chain_anchors\s+for\s+select\s+to\s+anon,\s*authenticated\s+using\s*\(\s*true\s*\)/i);
});