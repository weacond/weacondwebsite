// tests/checkoutClient.test.mjs — 客户端购买邮箱解析单测（纯决策原语，零浏览器 / 零网络）
//
// 覆盖 lib/checkoutClient.js 的 resolveEmailFromSources：锁定「购买绑定哪个邮箱」这条资金相关路径。
//   优先级：登录态 session > 本地缓存 > 弹窗；归一（session 原样 / 缓存·弹窗 trim+小写）；
//   短路：仅前两级都未命中才弹框——绝不向已登录 / 已缓存用户弹框；三级全空 → null（用户取消）。
// 由 §0t「纯原语 + __test 缝」行为保持重构导出，镜像 tests/newsFeed.test.mjs 的注入范式。

import { test } from "node:test";
import assert from "node:assert/strict";
import { __test } from "../lib/checkoutClient.js";

const { resolveEmailFromSources } = __test;

// 计数式 prompt 哨兵：验证短路——前两级命中时 prompt thunk 绝不应被调用。
function spyPrompt(value) {
  let called = 0;
  const fn = () => {
    called++;
    return value;
  };
  fn.calls = () => called;
  return fn;
}

test("__test 缝：导出 resolveEmailFromSources（纯）+ resolveEmail（浏览器委托）", () => {
  assert.equal(typeof __test.resolveEmailFromSources, "function");
  assert.equal(typeof __test.resolveEmail, "function");
});

test("优先级：登录态 session 命中 → 直接返回，绝不弹框（短路）", () => {
  const prompt = spyPrompt("prompted@example.com");
  const r = resolveEmailFromSources({ sessionEmail: "user@example.com", prompt });
  assert.equal(r, "user@example.com");
  assert.equal(prompt.calls(), 0, "session 命中后不得调用 prompt");
});

test("session 原样返回（不做小写归一——Supabase 已存小写，锁定既有行为）", () => {
  const r = resolveEmailFromSources({ sessionEmail: "Admin@Example.COM" });
  assert.equal(r, "Admin@Example.COM");
});

test("session 空 → 本地缓存命中：trim + 小写归一，且不弹框", () => {
  const prompt = spyPrompt("p@example.com");
  const r = resolveEmailFromSources({
    sessionEmail: "",
    storedEmail: "  Foo@Bar.COM ",
    prompt,
  });
  assert.equal(r, "foo@bar.com");
  assert.equal(prompt.calls(), 0, "缓存命中后不得调用 prompt");
});

test("session + 缓存均空 → 回退弹窗结果并归一", () => {
  const r = resolveEmailFromSources({
    sessionEmail: null,
    storedEmail: "",
    prompt: () => "  PING@Example.com ",
  });
  assert.equal(r, "ping@example.com");
});

test("弹窗返回空串 / null → 取消（null）", () => {
  assert.equal(resolveEmailFromSources({ prompt: () => "" }), null);
  assert.equal(resolveEmailFromSources({ prompt: () => null }), null);
});

test("三级全空（无 prompt）→ 取消（null），绝不抛", () => {
  assert.equal(resolveEmailFromSources({}), null);
  assert.equal(resolveEmailFromSources({ sessionEmail: null, storedEmail: null }), null);
});

test("纯空白缓存视为未命中 → 继续回退弹窗（falsy 短路正确）", () => {
  const r = resolveEmailFromSources({
    sessionEmail: null,
    storedEmail: "   ",
    prompt: () => "fromprompt@example.com",
  });
  assert.equal(r, "fromprompt@example.com");
});

test("storedEmail 非字符串（数字）被 String() 安全归一，绝不抛", () => {
  assert.equal(resolveEmailFromSources({ storedEmail: 12345 }), "12345");
});

test("prompt 缺省（非函数）→ 不弹框，全空则取消", () => {
  assert.equal(resolveEmailFromSources({ sessionEmail: null, storedEmail: null }), null);
});
