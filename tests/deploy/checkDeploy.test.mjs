#!/usr/bin/env node
// scripts/checkDeploy.mjs 的纯函数单测（node:test）
// 关注：占位符识别——决定"这是真密钥还是占位串"，是本地门禁能否误放行的关键（安全相关）。
// 已把 checkDeploy.mjs 的 main() 守卫为 isMain，故可安全 import 其纯函数。
import { test } from "node:test";
import assert from "node:assert/strict";
import { varState, integrationState, PLACEHOLDER } from "../../scripts/checkDeploy.mjs";

// —— varState：空 / 占位 / 真值 三态 ——
test("varState：空值 / undefined / null → missing", () => {
  assert.equal(varState(""), "missing");
  assert.equal(varState(undefined), "missing");
  assert.equal(varState(null), "missing");
});

test("varState：英文占位串 → placeholder", () => {
  assert.equal(varState("your-stripe-key"), "placeholder");
  assert.equal(varState("sk_test_xxxx"), "placeholder"); // 含 xxxx
  assert.equal(varState("todo"), "placeholder");
  assert.equal(varState("sample"), "placeholder");
  assert.equal(varState("<REPLACE>"), "placeholder");
  assert.equal(varState("[token]"), "placeholder");
});

test("varState：中文占位串 → placeholder", () => {
  assert.equal(varState("示例"), "placeholder");
  assert.equal(varState("粘贴"), "placeholder");
  assert.equal(varState("你的"), "placeholder");
});

test("varState：真实值 → ok（不被占位符误判）", () => {
  assert.equal(varState("sk_test_51Abc123xyz"), "ok");
  assert.equal(varState("whsec_abc123def456"), "ok");
  assert.equal(varState("weacond-public"), "ok");
  assert.equal(varState("privacy@weacond.com"), "ok");
  assert.equal(varState("Singapore"), "ok");
});

// —— integrationState：取最坏（missing > placeholder > ok）——
test("integrationState：全 ok → ok", () => {
  assert.equal(integrationState(["ok", "ok", "ok"]), "ok");
});
test("integrationState：有 placeholder（无 missing）→ placeholder", () => {
  assert.equal(integrationState(["ok", "placeholder"]), "placeholder");
});
test("integrationState：有 missing → missing（最坏优先）", () => {
  assert.equal(integrationState(["ok", "placeholder", "missing"]), "missing");
  assert.equal(integrationState(["missing"]), "missing");
});

// —— 占位符识别不应把"真形"密钥误判为占位（否则门禁会误报阻断）——
test("真实 Stripe/Supabase/JWT 形值不被 PLACEHOLDER 误判", () => {
  assert.equal(PLACEHOLDER.test("sk_test_51Abc123"), false);
  assert.equal(PLACEHOLDER.test("sk_live_51Abc123"), false);
  assert.equal(PLACEHOLDER.test("eyJhbGciOiJIUzI1NiJ9.payload.sig"), false); // JWT 形
  assert.equal(PLACEHOLDER.test("https://abc123def4.supabase.co"), false);
});