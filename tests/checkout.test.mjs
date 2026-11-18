import { test } from "node:test";
import assert from "node:assert/strict";
import checkoutHandler from "../pages/api/checkout.js";

// 轻量 mock res（status/json/setHeader 链式；setHeader 供限流 429 的 Retry-After）
function makeRes() {
  const res = {
    statusCode: 200,
    body: null,
    headers: {},
    setHeader(k, v) {
      res.headers[k] = v;
      return res;
    },
    status(c) {
      res.statusCode = c;
      return res;
    },
    json(o) {
      res.body = o;
      return res;
    },
  };
  return res;
}

test("checkout: 非 POST → 405", async () => {
  const res = makeRes();
  await checkoutHandler({ method: "GET", body: {} }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.body.error, "Method Not Allowed");
});

// 关键不变量：未配置 Stripe 时优雅降级 503（不抛 500、不触网）
test("checkout: 无 STRIPE_SECRET_KEY → 503 Stripe not configured", async () => {
  const prev = process.env.STRIPE_SECRET_KEY;
  delete process.env.STRIPE_SECRET_KEY;
  try {
    const res = makeRes();
    await checkoutHandler(
      { method: "POST", body: { bookSlug: "the-nature-of-money", email: "a@b.com" } },
      res
    );
    assert.equal(res.statusCode, 503);
    assert.equal(res.body.error, "Stripe not configured");
  } finally {
    if (prev === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = prev;
  }
});

// 已配 key 但缺必填字段 → 400（在 createCheckoutSession/fetch 之前返回，network-free）
test("checkout: 已配 key 但缺 bookSlug/email → 400", async () => {
  const prev = process.env.STRIPE_SECRET_KEY;
  process.env.STRIPE_SECRET_KEY = "sk_test_dummy";
  try {
    const res = makeRes();
    await checkoutHandler({ method: "POST", body: {} }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.error, "Missing bookSlug or email");
  } finally {
    if (prev === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = prev;
  }
});

// 限流（防刷单 / 欺诈探测）：已配 key + 同一 IP 超过 10/min → 第 11 起 429 + Retry-After。
// 用唯一 IP 开全新桶，避免与其他测试串扰；body 为空使 ok 调用走 400（network-free，不触网）。
test("checkout: 超 IP 限流 → 429 + Retry-After（防刷单）", async () => {
  const prev = process.env.STRIPE_SECRET_KEY;
  process.env.STRIPE_SECRET_KEY = "sk_test_dummy";
  try {
    const ip = "rl-checkout-" + Math.random().toString(36).slice(2);
    let last = null;
    for (let i = 0; i < 12; i++) {
      const res = makeRes();
      await checkoutHandler(
        { method: "POST", headers: { "cf-connecting-ip": ip }, body: {} },
        res
      );
      last = res;
    }
    assert.equal(last.statusCode, 429, "超过 10/min 后应 429");
    assert.equal(last.body.error, "Too many requests, slow down");
    assert.ok(last.headers["Retry-After"] != null, "应带 Retry-After 头");
  } finally {
    if (prev === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = prev;
  }
});