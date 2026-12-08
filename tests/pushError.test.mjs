// tests/pushError.test.mjs — lib/push.describePushError 纯函数单测
// 核心不变量：subscribeToPush 抛出的每类错误都有诚实文案（zh/en）；未知错误兜底不泄露内部细节。
import { test } from "node:test";
import assert from "node:assert/strict";
import { describePushError } from "../lib/push.js";

test("permission:denied → 引导去站点设置（zh/en）", () => {
  const zh = describePushError(new Error("permission:denied"), "zh");
  assert.ok(zh.includes("浏览器拦截"));
  assert.ok(zh.includes("权限设置"));
  const en = describePushError(new Error("permission:denied"), "en");
  assert.ok(en.toLowerCase().includes("site settings"));
});

test("permission:* 其他值（prompt/dismissed）→ 未授权文案，不崩", () => {
  assert.ok(describePushError(new Error("permission:prompt"), "zh").includes("尚未获得"));
  assert.ok(describePushError(new Error("permission:dismissed"), "en").toLowerCase().includes("not granted"));
});

test("missing vapid key → 明说运营未配置（诚实归因，不装作用户问题）", () => {
  const zh = describePushError(new Error("missing vapid key"), "zh");
  assert.ok(zh.includes("运营"));
  const en = describePushError(new Error("missing vapid key"), "en");
  assert.ok(en.toLowerCase().includes("operator"));
});

test("push unsupported → 浏览器不支持文案", () => {
  assert.ok(describePushError(new Error("push unsupported"), "zh").includes("不支持"));
  assert.ok(describePushError(new Error("push unsupported"), "en").toLowerCase().includes("not support"));
});

test("未知错误/空输入 → 兜底文案，绝不泄露内部细节", () => {
  const zh = describePushError(new Error("TypeError: X is not a function"), "zh");
  assert.ok(zh.includes("重试"));
  assert.ok(!zh.includes("TypeError"));
  assert.ok(describePushError(null, "zh").includes("重试"));
  assert.ok(describePushError(undefined).includes("重试"));
});

test("默认 lang=zh", () => {
  assert.ok(describePushError(new Error("push unsupported")).includes("当前浏览器"));
});