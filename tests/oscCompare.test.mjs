// tests/oscCompare.test.mjs — 双震荡器对比页（§0ag）集成 + 计算一致性守卫
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getToolBySlug, TOOLS } from "../lib/toolsIndex.js";
import { rsiSummary } from "../lib/rsi.js";
import { stochasticSummary } from "../lib/stochastic.js";
import { commonValidStart } from "../lib/indicatorChart.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pagesDir = path.join(__dirname, "..", "pages");
const body = () =>
  readFileSync(path.join(pagesDir, "osc-compare.js"), "utf8");

// 一段够长的震荡行情 OHLC（high,low,close 每行），用于触发 RSI 与随机指标。
const SERIES = [
  "100,98,99", "101,99,101", "103,100,102", "105,101,104", "107,103,106",
  "108,104,107", "106,103,105", "104,101,103", "105,102,104", "107,103,106",
  "109,105,108", "110,106,109", "108,104,106", "106,102,104", "104,101,103",
  "102,99,101", "100,97,99", "101,98,100", "103,99,102", "105,101,104",
  "107,103,106", "108,104,107", "106,103,105", "104,101,103", "102,99,101",
].join("\n");

test("TOOLS 已注册 osc-compare，字段完整、href 单段、category 合法", () => {
  const t = getToolBySlug("osc-compare");
  assert.ok(t, "getToolBySlug 应解析 osc-compare");
  assert.equal(t.href, "/osc-compare");
  assert.equal(t.category, "technical");
  assert.ok(t.title && t.titleEn && t.desc && t.descEn, "中英字段完整");
  assert.ok(TOOLS.some((x) => x.id === "osc-compare"), "TOOLS 含 osc-compare");
});

test("osc-compare 页存在且注入 CalcLd/SeoHead/CrossLinks（slug 一致）", () => {
  const b = body();
  assert.match(b, /CalcLd slug="osc-compare"/, "应含 CalcLd slug=osc-compare");
  assert.match(b, /path="\/osc-compare"/, "SeoHead path 应为 /osc-compare");
  assert.match(b, /CrossLinks slug="osc-compare"/, "应含 CrossLinks slug=osc-compare");
});

test("RSI 与随机指标 %K 同为 0–100 且按 K 线索引对齐可叠加", () => {
  const stoch = stochasticSummary({ series: SERIES, kPeriod: 14, dPeriod: 3 });
  assert.ok(stoch.valid, "随机指标应有效");
  const rsi = rsiSummary({ prices: stoch.chart.closes, period: 14 });
  assert.ok(rsi.valid, "RSI 应有效");
  // 两者等长（均按 K 线索引），commonValidStart 取更晚的预热起点后可直接切片叠加。
  assert.equal(rsi.series.length, stoch.chart.k.length, "RSI 与 %K 长度应一致");
  const start = commonValidStart([rsi.series, stoch.chart.k]);
  const r = rsi.series.slice(start);
  const k = stoch.chart.k.slice(start);
  assert.ok(r.length === k.length && r.length > 0, "叠加后两序列等长且非空");
  for (const v of [...r.filter((x) => x != null), ...k.filter((x) => x != null)]) {
    assert.ok(v >= 0 && v <= 100, `震荡器值应在 0–100：${v}`);
  }
});