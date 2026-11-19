// tests/webVitals.test.mjs — lib/webVitals.js 纯核心守护
//
// 守：CWV 评分阈值（对齐 web.dev 官方标准）+ 记录校验/归一化（绝不抛错、脱敏、可注入时钟）。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  rateWebVital,
  buildWebVitalsRecord,
  ALLOWED_METRICS,
} from "../lib/webVitals.js";

// ── 评分阈值（web.dev 官方标准：good / needs-improvement / poor）──
test("rateWebVital: LCP 阈值 2500/4000", () => {
  assert.equal(rateWebVital("LCP", 2000), "good");
  assert.equal(rateWebVital("LCP", 2500), "good");
  assert.equal(rateWebVital("LCP", 3000), "needs-improvement");
  assert.equal(rateWebVital("LCP", 4000), "needs-improvement");
  assert.equal(rateWebVital("LCP", 5000), "poor");
});

test("rateWebVital: CLS 阈值 0.1/0.25（无量纲）", () => {
  assert.equal(rateWebVital("CLS", 0.05), "good");
  assert.equal(rateWebVital("CLS", 0.1), "good");
  assert.equal(rateWebVital("CLS", 0.2), "needs-improvement");
  assert.equal(rateWebVital("CLS", 0.25), "needs-improvement");
  assert.equal(rateWebVital("CLS", 0.4), "poor");
});

test("rateWebVital: INP/FCP/TTFB 阈值", () => {
  assert.equal(rateWebVital("INP", 180), "good");
  assert.equal(rateWebVital("INP", 500), "needs-improvement");
  assert.equal(rateWebVital("INP", 800), "poor");
  assert.equal(rateWebVital("FCP", 1800), "good");
  assert.equal(rateWebVital("FCP", 4000), "poor");
  assert.equal(rateWebVital("TTFB", 800), "good");
  assert.equal(rateWebVital("TTFB", 2000), "poor");
});

test("rateWebVital: 非白名单指标 / 非有限值 → unknown", () => {
  assert.equal(rateWebVital("FID", 100), "unknown");
  assert.equal(rateWebVital("LCP", NaN), "unknown");
  assert.equal(rateWebVital("LCP", "abc"), "unknown");
});

// ── 记录校验 + 归一化 ──
test("buildWebVitalsRecord: 合法 LCP → ok + rating=good + 类型/UA/路径", () => {
  const r = buildWebVitalsRecord(
    {
      metric: "LCP",
      value: 1800,
      navigationType: "navigate",
      didTransition: true,
      ua: "Mozilla/5.0",
      path: "/signals",
    },
    { now: () => "2026-01-01T00:00:00Z", source: "beacon" }
  );
  assert.equal(r.ok, true);
  assert.equal(r.record.type, "web_vital");
  assert.equal(r.record.metric, "LCP");
  assert.equal(r.record.value, 1800);
  assert.equal(r.record.rating, "good");
  assert.equal(r.record.navigationType, "navigate");
  assert.equal(r.record.didTransition, true);
  assert.equal(r.record.at, "2026-01-01T00:00:00Z");
  assert.equal(r.record.source, "beacon");
});

test("buildWebVitalsRecord: value 为纯数字字符串可接受；非数/空/null → invalid_value", () => {
  assert.equal(buildWebVitalsRecord({ metric: "LCP", value: "2000" }).ok, true);
  assert.equal(buildWebVitalsRecord({ metric: "LCP", value: "abc" }).error, "invalid_value");
  assert.equal(buildWebVitalsRecord({ metric: "LCP", value: "" }).error, "invalid_value");
  assert.equal(buildWebVitalsRecord({ metric: "LCP", value: null }).error, "invalid_value");
  assert.equal(buildWebVitalsRecord({ metric: "LCP", value: undefined }).error, "invalid_value");
});

test("buildWebVitalsRecord: 非白名单指标 → invalid_metric（绝不抛错）", () => {
  assert.equal(buildWebVitalsRecord({ metric: "FID", value: 100 }).error, "invalid_metric");
  assert.equal(buildWebVitalsRecord({ metric: "", value: 100 }).error, "invalid_metric");
  assert.equal(buildWebVitalsRecord({}, {}).error, "invalid_metric");
});

test("buildWebVitalsRecord: 默认 source=api；UA/路径截断防滥用", () => {
  const r = buildWebVitalsRecord({ metric: "CLS", value: 0.05, ua: "x".repeat(1000), path: "/a" }, { source: "test" });
  assert.equal(r.record.ua.length, 400); // 截断到 400
  assert.equal(r.record.source, "test");

  const def = buildWebVitalsRecord({ metric: "CLS", value: 0.05 });
  assert.equal(def.record.source, "api"); // 缺省 api
});

test("ALLOWED_METRICS 含 3 核心 + 2 二级，不含旧 FID", () => {
  for (const m of ["LCP", "CLS", "INP", "FCP", "TTFB"]) {
    assert.ok(ALLOWED_METRICS.has(m), m);
  }
  assert.ok(!ALLOWED_METRICS.has("FID"), "FID 已被 INP 取代，不应在白名单");
});