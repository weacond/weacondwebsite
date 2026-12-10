// tests/signalExport.test.mjs — 波十九 · 信号 CSV 导出单测（lib/signalExport.js 纯函数）
//
// 兑现 PutSeller「导出表格」承诺的核心逻辑：表头/行数/转义/dataMode fail-safe/SSR 安全。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildSignalsCsv,
  downloadCsv,
  SIGNAL_CSV_COLUMNS,
} from "../lib/signalExport.js";

const HEADER = "ticker,name,composite_score,direction,iv_rank,source,data_mode";

const sample = [
  { ticker: "NVDA", name: "NVIDIA", score: 72, direction: "bullish", ivRank: 78, source: "Weacond Engine v0.1" },
  { ticker: "TSLA", name: "Tesla", score: 31, direction: "bearish", ivRank: 82, source: "Weacond Engine v0.1" },
];

test("CSV 表头 7 列固定顺序", () => {
  const csv = buildSignalsCsv(sample);
  const [header] = csv.split("\n");
  assert.equal(header, HEADER);
  assert.equal(SIGNAL_CSV_COLUMNS.length, 7);
});

test("行数 = 信号数 + 表头；dataMode 写进每一行", () => {
  const csv = buildSignalsCsv(sample, { dataMode: "live" });
  const lines = csv.trimEnd().split("\n");
  assert.equal(lines.length, 3);
  assert.ok(lines[1].endsWith(",live"), `row1 应以 ,live 结尾: ${lines[1]}`);
  assert.ok(lines[2].endsWith(",live"), `row2 应以 ,live 结尾: ${lines[2]}`);
});

test("dataMode 缺省/非法 → demo（fail-safe：绝不把未知模式冒充 live）", () => {
  assert.ok(buildSignalsCsv(sample).split("\n")[1].endsWith(",demo"));
  assert.ok(buildSignalsCsv(sample, { dataMode: "garbage" }).split("\n")[1].endsWith(",demo"));
  assert.ok(buildSignalsCsv(sample, { dataMode: "partial" }).split("\n")[1].endsWith(",partial"));
});

test("含逗号/引号的单元格按 RFC 4180 转义", () => {
  const csv = buildSignalsCsv([
    { ticker: "X", name: 'Foo, "Bar"', score: 1, direction: "neutral", ivRank: 10, source: "s" },
  ]);
  assert.ok(csv.includes('"Foo, ""Bar"""'), `应含转义单元格: ${csv}`);
});

test("非数组输入抛 TypeError；空数组只出表头", () => {
  assert.throws(() => buildSignalsCsv(null), TypeError);
  assert.throws(() => buildSignalsCsv("NVDA"), TypeError);
  assert.throws(() => buildSignalsCsv({ ticker: "NVDA" }), TypeError);
  assert.equal(buildSignalsCsv([]), `${HEADER}\n`);
});

test("中文字段原样保留；build 输出无 BOM（BOM 是下载端职责）", () => {
  const csv = buildSignalsCsv([
    { ticker: "测试", name: "标的", score: 50, direction: "neutral", ivRank: 5, source: "s" },
  ]);
  assert.ok(!csv.startsWith("\uFEFF"), "buildSignalsCsv 不应带 BOM");
  assert.ok(csv.includes("测试"));
});

test("downloadCsv 在非浏览器环境返回 false（SSR 安全，不抛错）", () => {
  assert.equal(downloadCsv("x.csv", "a,b\n"), false);
});