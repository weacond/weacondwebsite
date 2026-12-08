// tests/pushErrorContract.test.mjs — 跨文件错误约定契约守卫（自曝短板#1 修复）
// 事实源：lib/push.js 中全部 throw new Error("...") 字面量（含模板串）。
// 不变量：订阅链抛出的每种错误都必须命中 describePushError 的特定分支——
// 落到兜底文案意味着 UI 把具体原因模糊成「请重试」，诚实披露退化。
// 防静默空扫：正则坏掉提取 0 条时守卫必须红（fail-closed），不许「全过=没提取到」。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describePushError } from "../lib/push.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = fs.readFileSync(path.join(ROOT, "lib", "push.js"), "utf8");
const thrown = [...src.matchAll(/throw new Error\((["'`])(.*?)\1\)/g)].map((m) => m[2]);

const FALLBACK_ZH = "订阅失败，请重试。";
const FALLBACK_EN = "Subscription failed. Please try again.";

test("throw 点提取非空（防静默空扫，fail-closed）", () => {
  assert.ok(thrown.length >= 4, `期望 ≥4 个 throw 点，实际提取 ${thrown.length} 个（正则可能坏掉）`);
});

test("每个 throw 点都命中 describePushError 特定分支（zh+en 均不落兜底）", () => {
  for (const msg of thrown) {
    assert.notEqual(describePushError(new Error(msg), "zh"), FALLBACK_ZH, `兜底泄漏: ${msg}`);
    assert.notEqual(describePushError(new Error(msg), "en"), FALLBACK_EN, `兜底泄漏: ${msg}`);
  }
});

test("已知键集合齐全：permission 模板 / missing vapid key / push 与 SW unsupported", () => {
  assert.ok(thrown.some((m) => m.startsWith("permission:")), "缺 permission:* 模板 throw");
  assert.ok(thrown.includes("missing vapid key"), "缺 missing vapid key throw");
  assert.ok(thrown.includes("push unsupported"), "缺 push unsupported throw");
  assert.ok(thrown.includes("SW unsupported"), "缺 SW unsupported throw");
});

test("permission:${perm} 动态值（denied/default/prompt/dismissed）全命中特定分支", () => {
  for (const p of ["denied", "default", "prompt", "dismissed"]) {
    const msg = `permission:${p}`;
    assert.notEqual(describePushError(new Error(msg), "zh"), FALLBACK_ZH, `动态 permission 兜底泄漏: ${msg}`);
    assert.notEqual(describePushError(new Error(msg), "en"), FALLBACK_EN, `动态 permission 兜底泄漏: ${msg}`);
  }
});