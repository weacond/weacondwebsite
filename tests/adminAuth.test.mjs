#!/usr/bin/env node
// lib/adminAuth.js 单测（node:test）
// 安全关键：isReviewer/parseAdminEmails 是 /api/admin/review 与 /api/admin/settle 两个审核/结算
// 后台的鉴权闸门（见 pages/api/admin/*.js:51/81）。核心不变量是 fail-closed：
// 名单空/缺失 → 无人是审核员（绝不「默认开放」），防误配把后台敞开。
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseAdminEmails, isReviewer } from "../lib/adminAuth.js";

// —— parseAdminEmails：归一化（小写/去空白/逗号或空格分隔/去空项）——
test("parseAdminEmails：空串/纯空白 → []（fail-closed 源头）", () => {
  assert.deepEqual(parseAdminEmails(""), []);
  assert.deepEqual(parseAdminEmails("   "), []);
  assert.deepEqual(parseAdminEmails("\t\n "), []);
});
test("parseAdminEmails：非字符串 → []（null/undefined/数字/对象都不崩）", () => {
  assert.deepEqual(parseAdminEmails(null), []);
  assert.deepEqual(parseAdminEmails(undefined), []);
  assert.deepEqual(parseAdminEmails(123), []);
  assert.deepEqual(parseAdminEmails({}), []);
});
test("parseAdminEmails：逗号/空格/混合分隔 + 大小写/空白归一", () => {
  assert.deepEqual(parseAdminEmails("Admin@X.com"), ["admin@x.com"]);
  assert.deepEqual(parseAdminEmails("  a@x.com , B@Y.com  "), ["a@x.com", "b@y.com"]);
  assert.deepEqual(parseAdminEmails("a@x.com  b@x.com"), ["a@x.com", "b@x.com"]);
  assert.deepEqual(parseAdminEmails("a@x.com, b@x.com ,c@x.com"), ["a@x.com", "b@x.com", "c@x.com"]);
});
test("parseAdminEmails：空项被丢弃（连续分隔符/尾部逗号）", () => {
  assert.deepEqual(parseAdminEmails("a@x.com,,  ,b@x.com,"), ["a@x.com", "b@x.com"]);
});

// —— isReviewer：核心 fail-closed 不变量 ——
test("isReviewer：名单空/缺失 → 一律 false（绝不默认开放）", () => {
  assert.equal(isReviewer("bob@x.com", ""), false);
  assert.equal(isReviewer("bob@x.com", "   "), false);
  assert.equal(isReviewer("bob@x.com", undefined), false);
  assert.equal(isReviewer("bob@x.com", null), false);
  assert.equal(isReviewer("bob@x.com", 123), false);
});
test("isReviewer：email 空/非字符串 → false（fail-closed）", () => {
  assert.equal(isReviewer("", "admin@x.com"), false);
  assert.equal(isReviewer("   ", "admin@x.com"), false);
  assert.equal(isReviewer(undefined, "admin@x.com"), false);
  assert.equal(isReviewer(null, "admin@x.com"), false);
  assert.equal(isReviewer(123, "admin@x.com"), false);
});
test("isReviewer：命中白名单 → true（大小写/空白不敏感，两侧都归一）", () => {
  assert.equal(isReviewer("admin@x.com", "admin@x.com, bob@x.com"), true);
  assert.equal(isReviewer("Admin@X.com", "admin@x.com"), true);
  assert.equal(isReviewer("  admin@x.com  ", "ADMIN@X.COM"), true);
  assert.equal(isReviewer("bob@x.com", "a@x.com bob@x.com c@x.com"), true);
});
test("isReviewer：不在白名单 → false", () => {
  assert.equal(isReviewer("eve@evil.com", "admin@x.com, bob@x.com"), false);
  assert.equal(isReviewer("admin@x.com", "bob@x.com"), false);
  // 前缀不应误命中（"admin@x.com" 不应匹配 "admin2@x.com" 之外的子串）
  assert.equal(isReviewer("notadmin@x.com", "admin@x.com"), false);
});