#!/usr/bin/env node
// scripts/enableR2.mjs 的纯判定单测（node:test）
// looksUnset 是安全关键：决定某个值是否「未填/占位/含非 ASCII」，从而拦截把中文占位符
// 当真实密钥发进 R2 API 的 HTTP 头（会触发 ByteString 报错或把垃圾写进云端）。
// 已把扫描/创建包进 main() 并守卫为 isMain，故可安全 import 其纯判定。
import { test } from "node:test";
import assert from "node:assert/strict";
import { looksUnset, PLACEHOLDER } from "../../scripts/enableR2.mjs";

// —— 空 / undefined / null：未填 ——
test("looksUnset：空值/undefined/null → true（未填）", () => {
  assert.equal(looksUnset(""), true);
  assert.equal(looksUnset(undefined), true);
  assert.equal(looksUnset(null), true);
});

// —— 英文占位词 ——
test("looksUnset：英文占位词 → true", () => {
  assert.equal(looksUnset("your-account-id"), true);
  assert.equal(looksUnset("sk_xxxx"), true);
  assert.equal(looksUnset("placeholder"), true);
  assert.equal(looksUnset("todo"), true);
  assert.equal(looksUnset("sample"), true);
  assert.equal(looksUnset("<REPLACE>"), true);
  assert.equal(looksUnset("[token]"), true);
});

// —— 中文占位词（占位词表显式含中文，这是本项目的关键场景）——
test("looksUnset：中文占位词 → true", () => {
  assert.equal(looksUnset("示例"), true);
  assert.equal(looksUnset("粘贴你的Cloudflare账号ID"), true);
  assert.equal(looksUnset("你的"), true);
});

// —— 非 ASCII（即便不在占位词表，也由 /[^ \x00-\x7f]/ 兜底拦截）——
test("looksUnset：任意非 ASCII 值 → true（兜底，防把外文/中文当密钥）", () => {
  assert.equal(looksUnset("日本-アカウント"), true);
  assert.equal(looksUnset("北京账号"), true);
  assert.equal(looksUnset("café"), true);
});

// —— 真实值必须放行（既不在占位词表、又是纯 ASCII）——
test("looksUnset：真实账号ID/Token/桶名 → false（不误伤）", () => {
  assert.equal(looksUnset("3c1a2b3d4e5f6a7b8c9d0e1f2a3b4c5d"), false); // 32 位 hex 账号ID
  assert.equal(looksUnset("cfat_0123456789abcdef0123456789abcdef"), false); // 真实 CF API token 形
  assert.equal(looksUnset("weacond-public"), false);
  assert.equal(looksUnset("https://weacond-public.r2.cloudflarestorage.com"), false);
});

// —— 占位词表本身可独立使用 ——
test("PLACEHOLDER 正则：命中占位词、不命中真实形", () => {
  assert.ok(PLACEHOLDER.test("your-key"));
  assert.ok(PLACEHOLDER.test("示例"));
  assert.ok(!PLACEHOLDER.test("3c1a2b3d4e5f6a7b8c9d0e1f2a3b4c5d"));
  assert.ok(!PLACEHOLDER.test("cfat_0123456789abcdef"));
});