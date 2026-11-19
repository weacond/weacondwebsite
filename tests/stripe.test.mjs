import { test } from "node:test";
import assert from "node:assert/strict";
import {
  getBook,
  hasAccess,
  getR2Key,
  createCheckoutSession,
  createStrategyCheckoutSession,
  BUNDLE,
  ALL_SLUGS,
} from "../lib/stripe.js";

// ---------- getBook ----------
test("getBook: 已知单本 / 套装 / 未知", () => {
  const book = getBook("the-nature-of-money");
  assert.ok(book, "应能找到已知书");
  assert.equal(book.price_cents, 700);
  assert.equal(getBook("bundle-all").slug, "bundle-all");
  assert.equal(getBook("nonexistent-slug"), undefined);
});

// ---------- BUNDLE / ALL_SLUGS ----------
test("BUNDLE: 套装元数据正确", () => {
  assert.equal(BUNDLE.slug, "bundle-all");
  assert.equal(BUNDLE.type, "bundle");
  assert.ok(BUNDLE.price_cents > 0);
});

test("ALL_SLUGS: 含各本书 slug", () => {
  assert.ok(ALL_SLUGS.includes("the-nature-of-money"));
  assert.ok(ALL_SLUGS.length > 0);
});

// ---------- hasAccess（含套装放行逻辑）----------
test("hasAccess: null / 空数组 → 无权限", () => {
  assert.equal(hasAccess(null, "the-nature-of-money"), false);
  assert.equal(hasAccess([], "the-nature-of-money"), false);
});

test("hasAccess: 单本所有权", () => {
  assert.equal(hasAccess(["the-nature-of-money"], "the-nature-of-money"), true);
  assert.equal(hasAccess(["the-nature-of-money"], "valuation"), false);
});

test("hasAccess: 持有套装 → 放行任意单本（关键不变量）", () => {
  assert.equal(hasAccess(["bundle-all"], "the-nature-of-money"), true);
  assert.equal(hasAccess(["bundle-all"], "valuation"), true);
  assert.equal(hasAccess(["bundle-all"], "options-and-derivatives"), true);
});

// ---------- getR2Key（按语言取路径）----------
test("getR2Key: 中文 .cn.md / 英文 .md", () => {
  assert.equal(getR2Key("the-nature-of-money", "zh"), "content/the-nature-of-money.cn.md");
  assert.equal(getR2Key("the-nature-of-money", "en"), "content/the-nature-of-money.md");
});

// ---------- createCheckoutSession 入参守护（在 fetch 之前，network-free）----------
test("createCheckoutSession: 未知 slug → 抛 Invalid book slug（不会发请求）", async () => {
  await assert.rejects(
    () => createCheckoutSession("nonexistent-slug", "a@b.com"),
    /Invalid book slug/
  );
});

// ---------- createStrategyCheckoutSession（§8 策略一次性买断；与书籍版平行）----------
test("createStrategyCheckoutSession: 空 id → 抛 Invalid strategy id（不触网）", async () => {
  await assert.rejects(
    () => createStrategyCheckoutSession("", { priceCents: 1900, email: "a@b.com" }),
    /Invalid strategy id/
  );
});

test("createStrategyCheckoutSession: 金额 ≤0 → 抛 Invalid price（不触网）", async () => {
  await assert.rejects(
    () => createStrategyCheckoutSession("6", { priceCents: 0, email: "a@b.com" }),
    /Invalid price/
  );
});

test("createStrategyCheckoutSession: 非法 email → 抛（不触网）", async () => {
  await assert.rejects(
    () => createStrategyCheckoutSession("6", { priceCents: 1900, email: "not-an-email" }),
    /Invalid email/
  );
});

// 已配 key + mock fetch：建单成功 + body 带归因 metadata（strategy_id / 金额 / one_time），收全额
test("createStrategyCheckoutSession: 合法 + mock fetch → 回 session + body 带归因 metadata", async () => {
  const prev = globalThis.fetch;
  let capturedBody = "";
  globalThis.fetch = async (url, opts) => {
    assert.ok(String(url).includes("checkout/sessions"), "应调 Stripe checkout API");
    capturedBody = String((opts && opts.body) || "");
    return {
      ok: true,
      status: 200,
      json: async () => ({ id: "cs_test_1", url: "https://checkout.stripe.com/c/pay/x" }),
      text: async () => "",
    };
  };
  const prevKey = process.env.STRIPE_SECRET_KEY;
  process.env.STRIPE_SECRET_KEY = "sk_test_dummy";
  try {
    const session = await createStrategyCheckoutSession("6", {
      priceCents: 1900,
      strategyName: "Momentum 2024",
      email: "buyer@x.com",
    });
    assert.equal(session.id, "cs_test_1");
    assert.ok(session.url.includes("checkout.stripe.com"));
    // 关键不变量：归因 metadata + 收全额（分润在结算环节扣）
    assert.ok(capturedBody.includes("strategy_id"), "body 应带 strategy_id");
    assert.ok(capturedBody.includes("1900"), "body 应收全额 1900");
    assert.ok(capturedBody.includes("one_time"), "sale_type 应为 one_time");
  } finally {
    globalThis.fetch = prev;
    if (prevKey === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = prevKey;
  }
});