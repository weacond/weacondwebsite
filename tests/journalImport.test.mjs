// tests/journalImport.test.mjs — lib/journalImport.js（行为交易日志「导入 / 归一层」）单元测试
//
// 市场驱动（承接 tradeJournal 的市场结论：行为类审计需先把券商/平台导出的脏数据洗干净）：
//   本层把 CSV/JSON 的千差万别列名 + 货币符号 + 混合日期 + 方向写法确定性归一成 tradeJournal 直接吃的形态。
// 全部锚点手算；日期期望用 new Date(...) 构造（tz-不变，避免绝对 ms 受时区影响）。
// 量纲约定同 tradeJournal：pnlPct 若 |值|>1.5 视为百分数 /100；时间用 ms（epoch seconds 自动 ×1000）。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  importJournal,
  auditJournal,
  parseNumber,
  parseDate,
  normalizeSide,
  canonOf,
  buildColMap,
  parseCSV,
  parseJSON,
  parseTags,
  detectFormat,
  toReturnSeries,
  ALIAS,
  __test,
} from "../lib/journalImport.js";
import { tradeScorecard } from "../lib/performance.js";

const { normalizeRow, toMsEpoch, flag } = __test;

// 日期期望（tz-不变）
const MS = (y, mo, d, h, mi, s) => new Date(y, mo, d, h || 0, mi || 0, s || 0).getTime();

// ── parseNumber：货币符号 / 千分位 / 会计负数 / 百分号 / 小数逗号启发式 / 非数 ──────────
test("parseNumber: 剥货币符号/千分位/空格；会计负数 (x)→负；尾 % 留值", () => {
  assert.equal(parseNumber("$123.45"), 123.45);
  assert.equal(parseNumber("¥1,000"), 1000); // 千分位 + 货币符号
  assert.equal(parseNumber("€1.5"), 1.5);
  assert.equal(parseNumber("  2,000.50 "), 2000.5); // 空格 + 千分位
  assert.equal(parseNumber("(1,234.50)"), -1234.5); // 会计负数
  assert.equal(parseNumber("5%"), 5); // 百分号去掉留数值
  assert.equal(parseNumber("-0.03"), -0.03);
});

test("parseNumber: 小数逗号启发式（单逗号：3 位尾=千分位，否则小数；多逗号=千分位）", () => {
  assert.equal(parseNumber("1,234"), 1234); // 单逗号 + 3 位尾 → 千分位
  assert.equal(parseNumber("1234,50"), 1234.5); // 单逗号 + 2 位尾 → 小数
  assert.equal(parseNumber("1,000,000"), 1000000); // 多逗号 → 千分位
  assert.equal(parseNumber("1,234.50"), 1234.5); // 同时有 . 与 , → 逗号必为千分位
});

test("parseNumber: 非数/空/NaN → null；数直取", () => {
  assert.equal(parseNumber("abc"), null);
  assert.equal(parseNumber(""), null);
  assert.equal(parseNumber(null), null);
  assert.equal(parseNumber(undefined), null);
  assert.equal(parseNumber("++"), null);
  assert.equal(parseNumber(NaN), null);
  assert.equal(parseNumber(42), 42);
});

// ── parseDate：多格式 + 歧义判定 + epoch 量纲 + 不可解析 → null ──────────────────────
test("parseDate: ISO / 点 / 斜线（tz-不变，用 new Date 期望）", () => {
  assert.equal(parseDate("2024-01-15 09:30"), MS(2024, 0, 15, 9, 30));
  assert.equal(parseDate("2024/01/15 09:30"), MS(2024, 0, 15, 9, 30));
  assert.equal(parseDate("2024-01-15"), MS(2024, 0, 15));
});

test("parseDate: slash 歧义（>12 判日；否则按 opts.dateFormat，默认 mdy）", () => {
  assert.equal(parseDate("01/15/2024"), MS(2024, 0, 15)); // 15>12 → 日=15,月=01
  assert.equal(parseDate("15/01/2024"), MS(2024, 0, 15)); // 15>12 → 日=15
  assert.equal(parseDate("13/04/2024"), MS(2024, 3, 13)); // 13>12 → 日=13
  assert.equal(parseDate("03/04/2024"), MS(2024, 2, 4)); // 全 ≤12 → 默认 mdy：月=03
  assert.equal(parseDate("03/04/2024", { dateFormat: "dmy" }), MS(2024, 3, 3)); // dmy：日=03
});

test("parseDate: epoch 量纲（ms 直取；seconds ×1000；不可解析 → null）", () => {
  assert.equal(parseDate(1705312200000), 1705312200000); // ms 直取
  assert.equal(parseDate(1705312200), 1705312200 * 1000); // seconds ×1000
  assert.equal(parseDate("1705312200"), 1705312200 * 1000); // 纯数字串 → epoch
  assert.equal(parseDate("not a date"), null);
  assert.equal(parseDate(""), null);
  assert.equal(parseDate(null), null);
});

test("parseDate: toMsEpoch 量纲阈值（≥1e12=ms；≥1e8=seconds；更小原样）", () => {
  assert.equal(toMsEpoch(1e12), 1e12); // 边界 → ms
  assert.equal(toMsEpoch(1e12 + 5), 1e12 + 5);
  assert.equal(toMsEpoch(1e9), 1e9 * 1000); // seconds
  assert.equal(toMsEpoch(NaN), null);
});
// ── normalizeSide：方向归一 ────────────────────────────────────────────────────────
test("normalizeSide: 长/空 变体归一；大小写/中英文/单字母", () => {
  for (const v of ["long", "LONG", "Long", "buy", "B", "b", "多", "多头", "买入", "bull"]) assert.equal(normalizeSide(v), "long");
  for (const v of ["short", "SELL", "Sell", "sell", "S", "s", "空", "空头", "卖出", "bear"]) assert.equal(normalizeSide(v), "short");
});

test("normalizeSide: 无法判定 → null（含数字 1/0、空、null、未知）", () => {
  for (const v of [null, undefined, "", "1", "0", "x", "unknown", "neutral"]) assert.equal(normalizeSide(v), null);
});

// ── canonOf / buildColMap / ALIAS：列名归一 + 未识别列告警 ───────────────────────────
test("canonOf: 中英文/常见变体 → canonical 字段", () => {
  assert.equal(canonOf("Ticket"), "id");
  assert.equal(canonOf("Pair"), "symbol");
  assert.equal(canonOf("Direction"), "side");
  assert.equal(canonOf("Entry Time"), "entryTime");
  assert.equal(canonOf("开仓时间"), "entryTime");
  assert.equal(canonOf("P&L"), "pnl");
  assert.equal(canonOf("盈亏"), "pnl");
  assert.equal(canonOf("Profit %"), "pnlPct");
  assert.equal(canonOf("Balance Before"), "accountBefore");
  assert.equal(canonOf("Take Profit"), "target");
  assert.equal(canonOf("Note"), "tags");
  assert.equal(canonOf("Stop"), "stop");
  assert.equal(canonOf("完全无关的列"), null);
});

// ── 真实券商/平台列名覆盖（MetaTrader 4/5 · Interactive Brokers · OANDA · cTrader · TradingView · 加密）──
test("canonOf: 主流平台列名变体 → 正确 canonical 字段（含中文/空白归一）", () => {
  // MetaTrader 4/5 与 cTrader 的 ID / 方向写法
  assert.equal(canonOf("Exec ID"), "id");
  assert.equal(canonOf("Conid"), "id");
  assert.equal(canonOf("Position ID"), "id");
  assert.equal(canonOf("Deal ID"), "id");
  // 标的（Instrument / Currency Pair）
  assert.equal(canonOf("Instrument Name"), "symbol");
  assert.equal(canonOf("Currency Pair"), "symbol");
  assert.equal(canonOf("交易品种"), "symbol");
  // 方向（Action / Trade Side / 交易方向）
  assert.equal(canonOf("Order Action"), "side");
  assert.equal(canonOf("Trade Side"), "side");
  assert.equal(canonOf("交易方向"), "side");
  // 时间（开/平 多种写法）
  assert.equal(canonOf("Open Date"), "entryTime");
  assert.equal(canonOf("Time of Open"), "entryTime");
  assert.equal(canonOf("Close Timestamp"), "exitTime");
  assert.equal(canonOf("成交日期"), "exitTime");
  // 盈亏（Net/Gross Gain、P/L、Realized P&L）与 ROR
  assert.equal(canonOf("Net Gain"), "pnl");
  assert.equal(canonOf("Gross Gain"), "pnl");
  assert.equal(canonOf("P/L"), "pnl");
  assert.equal(canonOf("Realized P&L"), "pnl");
  assert.equal(canonOf("ROR"), "pnlPct");
  // 账户 / 手数 / 止损止盈 / 风险 / 备注
  assert.equal(canonOf("Balance"), "accountBefore");
  assert.equal(canonOf("Equity"), "accountBefore");
  assert.equal(canonOf("期初余额"), "accountBefore");
  assert.equal(canonOf("Lot"), "size");
  assert.equal(canonOf("SL Price"), "stop");
  assert.equal(canonOf("TP Price"), "target");
  assert.equal(canonOf("Risk $"), "riskPct");
  assert.equal(canonOf("Description"), "tags");
  assert.equal(canonOf("Memo"), "tags");
  // 归一后大小写/空白无关
  assert.equal(canonOf("  Net  Gain "), "pnl");
});

test("buildColMap: 一个 MetaTrader 4/5 历史导出表头 → 全映射 + 4 个未识别列", () => {
  const headers = [
    "Ticket", "Symbol", "Type", "Volume", "Open Price", "Close Price", "SL", "TP", "Swap", "Commission", "Profit", "Time", "Comment",
  ];
  const { map, unknown } = buildColMap(headers);
  assert.equal(map.id, "Ticket");
  assert.equal(map.symbol, "Symbol");
  assert.equal(map.side, "Type");
  assert.equal(map.size, "Volume");
  assert.equal(map.stop, "SL");
  assert.equal(map.target, "TP");
  assert.equal(map.pnl, "Profit");
  assert.equal(map.entryTime, "Time");
  assert.equal(map.tags, "Comment");
  assert.equal(map.exitTime, undefined); // MT 历史导出无独立平仓时间列
  const unknownSet = new Set(unknown); // 顺序无关：MT 导出忽略 Open/Close Price、Swap、Commission
  assert.equal(unknownSet.size, 4);
  for (const u of ["Open Price", "Close Price", "Swap", "Commission"]) assert.ok(unknownSet.has(u), `未识别列应含 ${u}`);
});

test("importJournal: Interactive Brokers 风格 JSON 端到端（Exec ID / Action / Realized P&L / Balance / Quantity）", () => {
  const json = JSON.stringify([
    { "Exec ID": "1", Symbol: "AAPL", Action: "BUY", Quantity: 100, Time: "2024-01-15 09:30", "Realized P&L": -50, Balance: 10000 },
  ]);
  const r = importJournal(json, { format: "json" });
  assert.equal(r.ok, true);
  assert.equal(r.trades.length, 1);
  assert.equal(r.trades[0].id, "1");
  assert.equal(r.trades[0].symbol, "AAPL");
  assert.equal(r.trades[0].side, "long"); // Action BUY → long
  assert.equal(r.trades[0].entryTime, MS(2024, 0, 15, 9, 30));
  assert.equal(r.trades[0].pnl, -50); // Realized P&L → pnl
  assert.equal(r.trades[0].accountBefore, 10000); // Balance → accountBefore
  assert.equal(r.trades[0].size, 100); // Quantity → size
});

test("importJournal: OANDA 风格 CSV（Instrument / Side / Units / Net Gain / Equity）端到端", () => {
  const csv = [
    "Instrument,Side,Units,Time,Net Gain,Equity",
    "EUR_USD,long,1000,2024-01-15 10:00,250,15000",
  ].join("\n");
  const r = importJournal(csv);
  assert.equal(r.ok, true);
  assert.equal(r.trades.length, 1);
  assert.equal(r.trades[0].symbol, "EUR_USD"); // Instrument → symbol
  assert.equal(r.trades[0].side, "long");
  assert.equal(r.trades[0].size, 1000); // Units → size
  assert.equal(r.trades[0].pnl, 250); // Net Gain → pnl
  assert.equal(r.trades[0].accountBefore, 15000); // Equity → accountBefore
});

test("buildColMap: 建 canonical→表头 映射 + 未识别列汇总为 1 条 unknown_column", () => {
  const headers = ["Ticket", "Pair", "Direction", "Entry Time", "Exit Time", "P&L", "Profit %", "Balance Before", "Size", "Stop", "Target", "Note", "Extra"];
  const { map, unknown, warnings } = buildColMap(headers);
  assert.equal(map.id, "Ticket");
  assert.equal(map.symbol, "Pair");
  assert.equal(map.pnl, "P&L");
  assert.equal(map.pnlPct, "Profit %");
  assert.equal(map.accountBefore, "Balance Before");
  assert.equal(map.target, "Target");
  assert.equal(map.tags, "Note");
  assert.deepEqual(unknown, ["Extra"]);
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].code, "unknown_column");
  assert.equal(warnings[0].level, "info");
  assert.deepEqual(warnings[0].detail.ignored, ["Extra"]);
});

test("buildColMap: 全部识别则无 unknown 告警；空表头 → 空映射", () => {
  const { map, warnings } = buildColMap(["Ticket", "P&L"]);
  assert.deepEqual(Object.keys(map).sort(), ["id", "pnl"]);
  assert.equal(warnings.length, 0);
  const empty = buildColMap([]);
  assert.deepEqual(empty.map, {});
  assert.equal(empty.warnings.length, 0);
});

test("ALIAS: 每个 canonical 都有非空别名；flag 形态正确", () => {
  for (const f of Object.keys(ALIAS)) assert.ok(ALIAS[f].length > 0, `${f} 有别名`);
  const w = flag("warn", "x", "中", "en");
  assert.deepEqual(w, { level: "warn", code: "x", zh: "中", en: "en", detail: null });
});

// ── parseTags ───────────────────────────────────────────────────────────────────────
test("parseTags: 串按 ,;/、| 切；数组逐项 String+去空；空 → []", () => {
  assert.deepEqual(parseTags("revenge, over-sizing"), ["revenge", "over-sizing"]);
  assert.deepEqual(parseTags("a;b|c、d"), ["a", "b", "c", "d"]);
  assert.deepEqual(parseTags(["x", " y ", ""]), ["x", "y"]);
  assert.deepEqual(parseTags(""), []);
  assert.deepEqual(parseTags(null), []);
});

// ── parseCSV：带引号状态机 / CRLF / 转义 / 分隔符探测 / 空文件 ────────────────────────
test("parseCSV: 引号内逗号保持单字段；首行为表头；对象化", () => {
  const r = parseCSV('A,B\n"1,2",3\n4,5');
  assert.equal(r.ok, true);
  assert.deepEqual(r.headers, ["A", "B"]);
  assert.deepEqual(r.rows, [
    { A: "1,2", B: "3" },
    { A: "4", B: "5" },
  ]);
});

test("parseCSV: 转义引号(双引号转义为单个)；CRLF 换行", () => {
  const r1 = parseCSV('A\n"he said ""hi"""');
  assert.deepEqual(r1.rows[0], { A: 'he said "hi"' });
  const r2 = parseCSV("A,B\r\n1,2\r\n3,4");
  assert.deepEqual(r2.rows, [
    { A: "1", B: "2" },
    { A: "3", B: "4" },
  ]);
});

test("parseCSV: 分隔符自动探测（分号）；opts.delimiter 覆盖", () => {
  const r = parseCSV("A;B;C\n1;2;3");
  assert.deepEqual(r.headers, ["A", "B", "C"]);
  assert.deepEqual(r.rows[0], { A: "1", B: "2", C: "3" });
  const r2 = parseCSV("A|B\n1|2", { delimiter: "|" });
  assert.deepEqual(r2.rows[0], { A: "1", B: "2" });
});

test("parseCSV: 空文件 → ok:false + empty_file bad 告警；不抛", () => {
  const r = parseCSV("");
  assert.equal(r.ok, false);
  assert.deepEqual(r.rows, []);
  assert.equal(r.warnings[0].code, "empty_file");
  assert.equal(r.warnings[0].level, "bad");
});
// ── parseJSON：数组 / 含 trades|data 的对象 / 坏 JSON / 空数组 ───────────────────────
test("parseJSON: 数组直接用；对象取 trades/data 子数组；表头=键并集", () => {
  const r1 = parseJSON([{ a: 1, b: 2 }, { a: 3, c: 4 }]);
  assert.equal(r1.ok, true);
  assert.deepEqual(r1.headers, ["a", "b", "c"]);
  assert.equal(r1.rows.length, 2);
  const r2 = parseJSON(JSON.stringify({ trades: [{ x: 1 }] }));
  assert.equal(r2.source, "json");
  assert.equal(r2.rows[0].x, 1);
});

test("parseJSON: 坏 JSON 串 → ok:false + invalid_json；空数组 → ok:false + empty_file", () => {
  const bad = parseJSON("{not json");
  assert.equal(bad.ok, false);
  assert.equal(bad.warnings[0].code, "invalid_json");
  assert.equal(bad.warnings[0].level, "bad");
  const empty = parseJSON("[]");
  assert.equal(empty.ok, false);
  assert.equal(empty.warnings[0].code, "empty_file");
});

// ── detectFormat ────────────────────────────────────────────────────────────────────
test("detectFormat: opts.format 优先；数组/对象→json；[ { 开头串→json；否则 csv", () => {
  assert.equal(detectFormat("a,b\n1,2", { format: "json" }), "json");
  assert.equal(detectFormat("a,b\n1,2", { format: "csv" }), "csv");
  assert.equal(detectFormat([{ a: 1 }]), "json");
  assert.equal(detectFormat({ trades: [] }), "json");
  assert.equal(detectFormat('[{"a":1}]'), "json");
  assert.equal(detectFormat('{"a":1}'), "json");
  assert.equal(detectFormat("a,b\n1,2"), "csv");
  assert.equal(detectFormat("plain text no brackets"), "csv");
});

// ── normalizeRow：单行 → trade + 逐行告警；空行 keep:false ───────────────────────────
test("normalizeRow: 完整行 → 归一 trade（含 plan/tags/方向/时间）", () => {
  const colMap = buildColMap(["Ticket", "Pair", "Direction", "Entry Time", "Exit Time", "P&L", "Profit %", "Balance Before", "Size", "Stop", "Target", "Note"]);
  const row = { Ticket: "1", Pair: "EURUSD", Direction: "Buy", "Entry Time": "2024-01-15 09:30", "Exit Time": "2024-01-15 09:35", "P&L": "-120.5", "Profit %": "-2", "Balance Before": "6000", Size: "1", Stop: "1.08", Target: "1.10", Note: "revenge, after loss" };
  const { trade, warnings, keep } = normalizeRow(row, colMap, { rowNo: 1 });
  assert.equal(keep, true);
  assert.equal(warnings.length, 0);
  assert.equal(trade.id, "1");
  assert.equal(trade.symbol, "EURUSD");
  assert.equal(trade.side, "long");
  assert.equal(trade.entryTime, MS(2024, 0, 15, 9, 30));
  assert.equal(trade.exitTime, MS(2024, 0, 15, 9, 35));
  assert.equal(trade.pnl, -120.5);
  assert.equal(trade.pnlPct, -2);
  assert.equal(trade.accountBefore, 6000);
  assert.equal(trade.size, 1);
  assert.deepEqual(trade.tags, ["revenge", "after loss"]);
  assert.deepEqual(trade.plan, { stop: 1.08, target: 1.1, riskPct: null });
});

test("normalizeRow: 缺字段 → null/0 + 逐行告警（missing_pnl / unparseable_date / ambiguous_side）", () => {
  const colMap = buildColMap(["Direction", "Entry Time", "P&L"]);
  const row = { Direction: "X", "Entry Time": "not a date", "P&L": "" };
  const { trade, warnings, keep } = normalizeRow(row, colMap, { rowNo: 7 });
  assert.equal(keep, false); // 无任何可用信息
  const codes = warnings.map((w) => w.code).sort();
  assert.ok(codes.includes("missing_pnl"));
  assert.ok(codes.includes("unparseable_date"));
  assert.ok(codes.includes("ambiguous_side"));
  assert.equal(trade.side, null);
  assert.equal(trade.entryTime, null);
  assert.equal(trade.pnl, 0);
});

test("normalizeRow: 仅时间（无 pnl）也 keep；会计负数在 trade 内正确", () => {
  const colMap = buildColMap(["Pair", "Entry Time", "P&L"]);
  const { trade, keep } = normalizeRow({ Pair: "XAUUSD", "Entry Time": "2024-01-15", "P&L": "(300)" }, colMap, { rowNo: 1 });
  assert.equal(keep, true);
  assert.equal(trade.pnl, -300);
  assert.equal(trade.entryTime, MS(2024, 0, 15));
});
// ── importJournal：端到端 + 统计 + clean_import + graceful ───────────────────────────
test("importJournal: CSV 端到端 → 归一 trades + stats（rowsIn/rowsOut/skipped/columns）", () => {
  const csv = ["Ticket,Pair,Direction,Entry Time,Exit Time,P&L,Profit %,Balance Before,Size,Stop,Target,Note", '1,EURUSD,Buy,2024-01-15 09:30,2024-01-15 09:31,-120.5,-2,6000,1,1.08,1.10,"revenge, after loss"'].join("\n");
  const r = importJournal(csv);
  assert.equal(r.ok, true);
  assert.equal(r.source, "csv");
  assert.equal(r.trades.length, 1);
  assert.equal(r.stats.rowsIn, 1);
  assert.equal(r.stats.rowsOut, 1);
  assert.equal(r.stats.skipped, 0);
  assert.equal(r.trades[0].side, "long");
  assert.equal(r.trades[0].pnl, -120.5);
  assert.ok(r.warnings.some((w) => w.code === "clean_import"));
});

test("importJournal: 空行被 skip 计数；未识别列 → unknown_column（非 clean_import）", () => {
  const csv = ["Ticket,Pair,Extra,Entry Time,P&L", "1,EURUSD,zz,2024-01-15 09:30,-10", ",,,,"].join("\n");
  const r = importJournal(csv);
  assert.equal(r.stats.rowsIn, 2);
  assert.equal(r.stats.rowsOut, 1); // 空行被跳过
  assert.equal(r.stats.skipped, 1);
  assert.ok(r.warnings.some((w) => w.code === "unknown_column"));
  assert.ok(!r.warnings.some((w) => w.code === "clean_import"));
});

test("importJournal: JSON 端到端；坏输入 graceful（不抛、ok:false）", () => {
  const json = JSON.stringify([{ id: "100", side: "long", entryTime: 1705312200000, exitTime: 1705312500000, pnl: 42, pnlPct: 0.7, accountBefore: 6000 }]);
  const r = importJournal(json, { format: "json" });
  assert.equal(r.ok, true);
  assert.equal(r.trades[0].entryTime, 1705312200000);
  const badJson = importJournal("{bad", { format: "json" });
  assert.equal(badJson.ok, false);
  assert.deepEqual(badJson.trades, []);
  const emptyCsv = importJournal("", { format: "csv" });
  assert.equal(emptyCsv.ok, false);
});

// ── auditJournal：import + runJournal 链式（集成）──────────────────────────────────
test("auditJournal: 链式 import→runJournal，行为 flag 穿透", () => {
  const csv = [
    "Ticket,Pair,Direction,Entry Time,Exit Time,P&L,Profit %,Balance Before,Size",
    "1,EURUSD,Buy,2024-01-15 09:30,2024-01-15 09:31,-100,-1.7,6000,1",
    "2,GBPUSD,Sell,2024-01-15 09:32,2024-01-15 09:33,50,0.8,6000,1",
    "3,USDJPY,Long,2024-01-15 09:34,2024-01-15 10:00,-300,-5,6000,3",
  ].join("\n");
  const { audit, importReport } = auditJournal(csv);
  assert.equal(importReport.trades.length, 3);
  assert.ok(audit.flags.length > 0);
  assert.ok(audit.flags.some((f) => f.code === "revenge_trading"));
  assert.ok(audit.flags.some((f) => f.code === "oversized_absolute"));
});

test("auditJournal: 空输入 → audit.ok false + 空 trades", () => {
  const { audit, importReport } = auditJournal("", { format: "csv" });
  assert.equal(audit.ok, false);
  assert.equal(audit.trades, 0);
  assert.equal(importReport.ok, false);
});

// ── toReturnSeries：trades[] → 每笔收益率序列（喂 lib/performance 的 tradeScorecard）──
test("toReturnSeries: 优先 pnl/accountBefore；缺则退回 pnlPct/100；两者皆无则跳过；保序", () => {
  const trades = [
    { pnl: 100, accountBefore: 10000 }, // 0.01
    { pnl: -50, accountBefore: 10000 }, // -0.005
    { pnlPct: 3 }, // 0.03（无 accountBefore → /100）
    { pnl: 0 }, // 无 accountBefore、无 pnlPct → 跳过
    null, // 非对象 → 跳过
  ];
  const series = toReturnSeries(trades);
  assert.deepEqual(series, [0.01, -0.005, 0.03]);
});

test("toReturnSeries: returnMode='pct' 一律按 pnlPct/100；空/非数组 → []", () => {
  const trades = [{ pnl: 100, accountBefore: 10000, pnlPct: 2 }];
  assert.deepEqual(toReturnSeries(trades, { returnMode: "pct" }), [0.02]); // 2/100，忽略 pnl/accountBefore
  assert.deepEqual(toReturnSeries([]), []);
  assert.deepEqual(toReturnSeries(null), []);
  assert.deepEqual(toReturnSeries(undefined), []);
});

// ── 端到端管线：券商 CSV → importJournal → toReturnSeries → tradeScorecard ───────────
test("管线: 券商 CSV 端到端喂 tradeScorecard（导入→归一→收益率→记分卡）", () => {
  const csv = [
    "Symbol,Entry Time,Exit Time,Side,P&L,Account Before",
    "EURUSD,2024-01-02 09:30,2024-01-02 11:00,long,123.45,10000",
    "GBPUSD,2024-01-03 10:15,2024-01-03 14:20,short,-58.20,10123.45",
    "XAUUSD,2024-01-04 12:00,2024-01-04 15:30,long,210,10065.25",
  ].join("\n");
  const report = importJournal(csv);
  assert.equal(report.ok, true);
  assert.equal(report.trades.length, 3);
  const series = toReturnSeries(report.trades);
  assert.equal(series.length, 3);
  const sc = tradeScorecard(series, { periods: 252 });
  assert.equal(sc.n, 3);
  assert.equal(sc.wins, 2);
  assert.equal(sc.losses, 1);
  assert.ok(sc.winRate > 0.6 && sc.winRate < 0.7, "2 盈 1 亏 → 胜率 ≈ 0.667");
  assert.ok(sc.profitFactor > 1, "总盈 333.45 > 总亏 58.20 → 盈利因子 >1");
});

// ── locale 数字格式：欧式小数逗号（opts.locale="eu"/"de"，US 默认零回归）──────────────
test("parseNumber: US 默认逐字不变（零回归锚）", () => {
  // 千分位逗号 / 多逗号 / 会计负数 / 单逗号 3 位尾=千分 / 2 位尾=小数 —— 与 locale 引入前完全一致
  assert.equal(parseNumber("1,234.50"), 1234.5);
  assert.equal(parseNumber("1,234"), 1234);
  assert.equal(parseNumber("1234,50"), 1234.5);
  assert.equal(parseNumber("1,000,000"), 1000000);
  assert.equal(parseNumber("(1,234.50)"), -1234.5);
  assert.equal(parseNumber("$1,234.50"), 1234.5);
  assert.equal(parseNumber("-12.5%"), -12.5);
  assert.equal(parseNumber("abc"), null);
  assert.equal(parseNumber(""), null);
});

test("parseNumber: locale='eu' 欧式小数逗号（逗号=小数、点=千分）", () => {
  assert.equal(parseNumber("1.234,56", "eu"), 1234.56); // 点千分 + 逗号小数
  assert.equal(parseNumber("1,234", "eu"), 1.234); // 单逗号=小数（与美式 1234 相反）
  assert.equal(parseNumber("12,5", "eu"), 12.5);
  assert.equal(parseNumber("1,234.5", "eu"), 1234.5); // 并存：最后出现者(.)为小数 → 去逗号
  assert.equal(parseNumber("1234,50", "eu"), 1234.5);
  assert.equal(parseNumber("1.5", "eu"), 1.5); // 仅点→按小数（欧式点千分为已知局限，避免 1.5→15）
  assert.equal(parseNumber("(1.234,50)", "eu"), -1234.5); // 会计负数 + 欧式
});

test("parseNumber: 'de'/'de-DE'/'EU' 别名同欧式、大小写不敏感", () => {
  assert.equal(parseNumber("1.234,56", "de"), 1234.56);
  assert.equal(parseNumber("1.234,56", "de-DE"), 1234.56);
  assert.equal(parseNumber("1.234,56", "EU"), 1234.56); // 大写
  assert.equal(parseNumber("1,234", "de-de"), 1.234);
});

test("importJournal: locale='eu' 正确归一欧式 ; 分隔 CSV（账户余额/P&L）", () => {
  // 欧洲 Excel 导出习惯用 ; 作分隔符（逗号已被占作小数点）
  const csv = [
    "Symbol;Entry Time;Side;P&L;Account Before",
    "EURUSD;2024-01-02 09:30;long;1.234,56;10.000,00",
    "GBPUSD;2024-01-03 10:15;short;-58,20;10.123,45",
  ].join("\n");
  const eu = importJournal(csv, { locale: "eu" });
  assert.equal(eu.ok, true);
  assert.equal(eu.trades.length, 2);
  assert.equal(eu.trades[0].pnl, 1234.56); // 1.234,56 → 1234.56
  assert.equal(eu.trades[0].accountBefore, 10000); // 10.000,00 → 10000
  assert.equal(eu.trades[1].pnl, -58.2); // -58,20 → -58.2
  assert.equal(eu.trades[1].accountBefore, 10123.45); // 10.123,45 → 10123.45
  // 同一 CSV 在默认 US 下会误读（1.234,56 → 1.234）—— 证明 locale 确实生效
  const us = importJournal(csv, { locale: "us" });
  assert.notEqual(us.trades[0].pnl, eu.trades[0].pnl, "US 与 EU 对 1.234,56 读数应不同");
});


// ── __test 缝 ──────────────────────────────────────────────────────────────────────
test("__test: 导出内部原语", () => {
  assert.equal(typeof __test.normalizeRow, "function");
  assert.equal(typeof __test.toMsEpoch, "function");
  assert.equal(typeof __test.flag, "function");
  assert.equal(typeof __test.parseNumber, "function");
  assert.equal(typeof __test.parseDate, "function");
  assert.equal(typeof __test.normalizeSide, "function");
  assert.equal(typeof __test.canonOf, "function");
  assert.equal(typeof __test.buildColMap, "function");
  assert.equal(typeof __test.parseCSV, "function");
  assert.equal(typeof __test.parseJSON, "function");
  assert.equal(typeof __test.parseTags, "function");
  assert.equal(typeof __test.detectFormat, "function");
  assert.equal(typeof __test.toReturnSeries, "function"); // 新增：trades → 收益率序列
  assert.ok(__test.ALIAS && typeof __test.ALIAS === "object");
});