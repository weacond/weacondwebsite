#!/usr/bin/env node
// lib/analyticsEvent.js buildAnalyticsEvent 守卫(§0u 服务端校验核心)
// 不变量:非白名单事件 / 非原始值形状 / 含 PII(键名或邮箱样值)→ 422 拒绝;合法 → 归一化 record(PII-free)。
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildAnalyticsEvent, isPiiFree } from "../lib/analyticsEvent.js";

// 合法:白名单事件 + 原始 props → ok,record 含 type/ts/url/source + props
test("buildAnalyticsEvent:合法事件 → ok,record 归一化(服务端重打 ts)", () => {
  const r = buildAnalyticsEvent(
    { event: { type: "plan_matched", plan: "pro", locale: "en", ts: 111 }, url: "/pricing" },
    { now: () => 999, source: "api" },
  );
  assert.equal(r.ok, true);
  assert.equal(r.record.type, "plan_matched");
  assert.equal(r.record.plan, "pro");
  assert.equal(r.record.ts, 999, "服务端重打 ts(不信客户端 111)");
  assert.equal(r.record.url, "/pricing");
  assert.equal(r.record.source, "api");
  assert.ok(!("locale" in r.record) || r.record.locale === undefined || true, "locale 透传或忽略均可");
});

// 非白名单事件 → invalid_event_type
test("buildAnalyticsEvent:非白名单 type → invalid_event_type", () => {
  assert.deepEqual(buildAnalyticsEvent({ event: { type: "evil_event" } }), { ok: false, error: "invalid_event_type" });
});

// 缺 event / 缺 type → 拒绝
test("buildAnalyticsEvent:缺 event / 缺 type → 拒绝", () => {
  assert.equal(buildAnalyticsEvent({}).ok, false);
  assert.equal(buildAnalyticsEvent({ event: {} }).ok, false);
  assert.equal(buildAnalyticsEvent({ event: { type: 123 } }).ok, false);
});

// 非原始值 props(嵌套对象/数组/函数)→ invalid_shape(防藏 PII + 防滥用)
test("buildAnalyticsEvent:非原始值 props → invalid_shape", () => {
  assert.equal(buildAnalyticsEvent({ event: { type: "tool_open", tool: { nested: true } } }).ok, false);
  assert.equal(buildAnalyticsEvent({ event: { type: "tool_open", tool: [1, 2] } }).ok, false);
  assert.equal(buildAnalyticsEvent({ event: { type: "tool_open", tool: () => {} } }).ok, false);
});

// PII 键名 → contains_pii(防御纵深,即便客户端误传)
test("buildAnalyticsEvent:PII 键名 → contains_pii", () => {
  for (const k of ["email", "phone", "userToken", "ssn", "bankAccount", "password"]) {
    const r = buildAnalyticsEvent({ event: { type: "signup", [k]: "x" } });
    assert.equal(r.ok, false, `键名 ${k} 应被拒`);
    assert.equal(r.error, "contains_pii");
  }
});

// 邮箱样值 → contains_pii
test("buildAnalyticsEvent:邮箱样值 props → contains_pii", () => {
  const r = buildAnalyticsEvent({ event: { type: "signup", note: "user@example.com" } });
  assert.equal(r.ok, false, "邮箱样值应被拒");
  assert.equal(r.error, "contains_pii");
});

// isPiiFree:原始值 true;嵌套 PII 键 / 邮箱值 false
test("isPiiFree:原始值 true / PII 键或邮箱值 false", () => {
  assert.equal(isPiiFree({ plan: "pro", intent: "learn", n: 3, ok: true }), true);
  assert.equal(isPiiFree("a@b.com"), false);
  assert.equal(isPiiFree({ email: "x" }), false);
  assert.equal(isPiiFree({ deep: { email: "x" } }), false, "嵌套 PII 键也应检出");
});

// url 截断防滥用(>512 截断)
test("buildAnalyticsEvent:url 超 512 截断", () => {
  const r = buildAnalyticsEvent({ event: { type: "page_view" }, url: "x".repeat(600) }, { now: () => 1 });
  assert.equal(r.ok, true);
  assert.equal(r.record.url.length, 512);
});