// tests/cronGuard.test.mjs — lib/cronGuard.js 内部触发守卫
// 覆盖：header（x-cron-secret / Bearer）+ query（?token= / ?x-cron-secret=，Cloudflare Cron 唯一通道）
// 任一来源匹配即放行；未配 secret 放行；常量时间比较；无 url / 非标准 url 安全；绝不抛。
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  passesCronGuard,
  extractCronToken,
  timingSafeEqual,
} from "../lib/cronGuard.js";

// header 同时支持 .get() 与下标（镜像端点 mock；cronGuard 两种形式都试）
function makeHeaders(map = {}) {
  const o = map;
  return {
    get: (k) => (k in o ? o[k] : undefined),
    ...o,
  };
}

const SECRET = "s3cr3t";
const BASE = "https://weacondwebsite.pages.dev/api/cron/alerts";

// 1) 未配 secret → 放行（dev/灰度）
test("passesCronGuard: no secret => open", () => {
  assert.ok(passesCronGuard({ headers: {} }, ""), "empty secret should pass");
  assert.ok(passesCronGuard({ headers: {} }, undefined), "undefined secret should pass");
  assert.ok(passesCronGuard({ headers: {} }, null), "null secret should pass");
});

// 2) header x-cron-secret 匹配（.get 与下标两种形态）
test("passesCronGuard: header x-cron-secret match", () => {
  assert.ok(
    passesCronGuard({ method: "GET", headers: makeHeaders({ "x-cron-secret": SECRET }) }, SECRET),
    "x-cron-secret via .get()",
  );
  assert.ok(
    passesCronGuard({ method: "GET", headers: { "x-cron-secret": SECRET } }, SECRET),
    "x-cron-secret via index (mock)",
  );
});

// 3) header Bearer 匹配
test("passesCronGuard: Bearer match", () => {
  assert.ok(
    passesCronGuard({ method: "GET", headers: makeHeaders({ authorization: "Bearer " + SECRET }) }, SECRET),
    "Bearer via .get()",
  );
  assert.ok(
    passesCronGuard({ method: "GET", headers: { authorization: "Bearer " + SECRET } }, SECRET),
    "Bearer via index (mock)",
  );
});

// 4) query ?token= 匹配（Cloudflare Cron 唯一通道——不能设 header）
test("passesCronGuard: query ?token= match", () => {
  assert.ok(
    passesCronGuard({ method: "GET", headers: {}, url: `${BASE}?token=${SECRET}` }, SECRET),
    "?token= should pass",
  );
});

// 5) query ?x-cron-secret= 匹配
test("passesCronGuard: query ?x-cron-secret= match", () => {
  assert.ok(
    passesCronGuard({ method: "GET", headers: {}, url: `${BASE}?x-cron-secret=${SECRET}` }, SECRET),
    "?x-cron-secret= should pass",
  );
});

// 6) 错 token（header 或 query）→ 拒绝；配了 secret 却无任何 token → 拒绝
test("passesCronGuard: wrong / missing token => reject", () => {
  assert.ok(!passesCronGuard({ method: "GET", headers: makeHeaders({ "x-cron-secret": "wrong" }) }, SECRET), "wrong header rejected");
  assert.ok(!passesCronGuard({ method: "GET", headers: {}, url: `${BASE}?token=wrong` }, SECRET), "wrong query rejected");
  assert.ok(!passesCronGuard({ method: "GET", headers: {} }, SECRET), "no token when secret set => reject");
});

// 7) 无 url / 非标准 url 安全（不抛，回退 header）
test("passesCronGuard: no / bad url is safe", () => {
  assert.ok(passesCronGuard({ method: "GET", headers: makeHeaders({ "x-cron-secret": SECRET }) }, SECRET), "header works without url");
  assert.ok(!passesCronGuard({ method: "GET", headers: {} }, SECRET), "no url + no header => reject (no throw)");
  assert.ok(!passesCronGuard({ method: "GET", headers: {}, url: "not-a-url" }, SECRET), "non-standard url does not throw");
});

// 8) header 与 query 合一：任一匹配即放行（即便另一来源错）
test("passesCronGuard: header OR query suffices", () => {
  assert.ok(
    passesCronGuard({ method: "GET", headers: makeHeaders({ "x-cron-secret": SECRET }), url: `${BASE}?token=wrong` }, SECRET),
    "header match wins even if query wrong",
  );
});

// 9) timingSafeEqual：相等 / 长度不同 / 同长不同字符 / 非字符串
test("timingSafeEqual: equal / diff-length / diff-char / non-string", () => {
  assert.ok(timingSafeEqual("abc", "abc"), "equal");
  assert.ok(!timingSafeEqual("abc", "abcd"), "diff length => false");
  assert.ok(!timingSafeEqual("abc", "abd"), "same length, diff char => false");
  assert.ok(!timingSafeEqual("abc", 123), "non-string => false");
});

// 10) extractCronToken 组合多来源 + 无 url 不抛
test("extractCronToken: combines sources, no-throw on missing url", () => {
  const toks = extractCronToken({
    method: "GET",
    headers: makeHeaders({ "x-cron-secret": SECRET, authorization: "Bearer alsoB" }),
    url: `${BASE}?token=alsoQ`,
  });
  assert.ok(toks.includes(SECRET), "includes header x-cron-secret");
  assert.ok(toks.includes("alsoB"), "includes header Bearer");
  assert.ok(toks.includes("alsoQ"), "includes query token");
  assert.ok(Array.isArray(extractCronToken({ headers: {} })), "no url => empty array, no throw");
});

console.log("cronGuard tests done");
