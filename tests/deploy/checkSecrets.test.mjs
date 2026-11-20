#!/usr/bin/env node
// CI 密钥体检 scripts/checkSecrets.mjs 的纯函数单测（node:test）
// 关注：全配 / 全缺 / 部分缺 的判定、绝不回显值、分组无重复且覆盖全集。
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkSecrets, DEFAULT_LIST, SECRET_GROUPS } from "../../scripts/checkSecrets.mjs";

function fillAll() {
  const env = {};
  for (const n of DEFAULT_LIST) env[n] = "v_" + n;
  return env;
}

test("全配 → allPresent=true, missing=[]", () => {
  const r = checkSecrets(fillAll(), DEFAULT_LIST);
  assert.equal(r.allPresent, true);
  assert.deepEqual(r.missing, []);
  assert.equal(r.missingCount, 0);
  assert.equal(r.total, DEFAULT_LIST.length);
});

test("全缺 → allPresent=false, missing=全集", () => {
  const r = checkSecrets({}, DEFAULT_LIST);
  assert.equal(r.allPresent, false);
  assert.deepEqual(r.missing, DEFAULT_LIST);
  assert.equal(r.missingCount, DEFAULT_LIST.length);
});

test("部分缺 → 只点名单列缺失项（空白/删除均算缺失）", () => {
  const env = fillAll();
  delete env.CLOUDFLARE_API_TOKEN; // 删除 = 缺失
  env.STRIPE_SECRET_KEY = "   "; // 纯空白 = 缺失
  const r = checkSecrets(env, DEFAULT_LIST);
  assert.ok(r.missing.includes("CLOUDFLARE_API_TOKEN"));
  assert.ok(r.missing.includes("STRIPE_SECRET_KEY"));
  assert.ok(!r.missing.includes("CF_ACCOUNT_ID"));
  assert.ok(!r.missing.includes("R2_PUBLIC_URL"));
  assert.equal(r.missingCount, 2);
});

test("绝不回显值：结果 JSON 化后不含任何密钥原值", () => {
  const env = fillAll();
  const r = checkSecrets(env, DEFAULT_LIST);
  const serialized = JSON.stringify(r);
  // 任一值都不应出现在结果里
  for (const n of DEFAULT_LIST) {
    assert.ok(!serialized.includes(env[n]), "结果泄露了 " + n + " 的值");
  }
  assert.ok(r.present.includes("CF_ACCOUNT_ID")); // 名字可以出现，值不行
});

test("分组互不重复，且拍平后 = 校验全集", () => {
  const all = SECRET_GROUPS.flatMap((g) => g.names);
  assert.equal(all.length, new Set(all).size, "分组间有重复密钥名");
  assert.equal(all.length, DEFAULT_LIST.length, "DEFAULT_LIST 应与分组拍平一致");
});

test("空值/undefined 一律算缺失（不抛异常）", () => {
  const r = checkSecrets({ CF_ACCOUNT_ID: undefined, CLOUDFLARE_API_TOKEN: null }, ["CF_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN"]);
  assert.deepEqual(r.missing, ["CF_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN"]);
});