// 安全回归测试：电子书下载的 R2 key 白名单 + 支付端点 email 校验。
// 背景（本轮审计发现）：
//   1) getDownloadUrl / getFreeBookUrl 曾把客户端 slug + format 直接拼进 R2 对象 key，
//      无校验 → 可用 slug="../secret"、format="../x" 做路径穿越 / 对象枚举。
//   2) /api/checkout 与 /api/subscribe 的 email 来自客户端却无格式校验 → 垃圾 email / 注入。
//   3) 两端的 500 曾把 Stripe 内部 err.message 回传客户端（信息泄漏）→ 已改为通用消息。
// 这些测试锁定「修复后不变量」，防止未来回归。

import { test } from "node:test";
import assert from "node:assert/strict";
import { buildR2DownloadKey, isFreeBook } from "../lib/ebookStore.js";
import { isValidEmail } from "../lib/stripe.js";
import checkoutHandler from "../pages/api/checkout.js";
import subscribeHandler from "../pages/api/subscribe.js";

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

// ---------- buildR2DownloadKey：合法输入 ----------
test("buildR2DownloadKey: 正常 slug + format → 受控 key", () => {
  assert.equal(buildR2DownloadKey("the-nature-of-money", "pdf", "en"), "files/the-nature-of-money.pdf");
  assert.equal(buildR2DownloadKey("valuation", "epub", "en"), "files/valuation.epub");
  assert.equal(buildR2DownloadKey("valuation", "html", "en"), "files/valuation.html");
});

test("buildR2DownloadKey: 中文 → 扩展名前插 .cn", () => {
  assert.equal(buildR2DownloadKey("valuation", "pdf", "zh"), "files/valuation.cn.pdf");
  assert.equal(buildR2DownloadKey("valuation", "pdf", "cn"), "files/valuation.cn.pdf");
});

// ---------- buildR2DownloadKey：拒绝路径穿越 / 对象枚举 ----------
test("buildR2DownloadKey: 路径穿越 / 斜杠 / 编码 / 控制字符 → null（绝不签出 key）", () => {
  assert.equal(buildR2DownloadKey("../secret", "pdf"), null); // 上探
  assert.equal(buildR2DownloadKey("../../.env", "pdf"), null);
  assert.equal(buildR2DownloadKey("a/b", "pdf"), null); // 斜杠 → 子目录对象
  assert.equal(buildR2DownloadKey("a%2Fb", "pdf"), null); // 编码斜杠
  assert.equal(buildR2DownloadKey("a\\b", "pdf"), null); // 反斜杠
  assert.equal(buildR2DownloadKey("evil\nfoo", "pdf"), null); // 换行/控制字符
});

test("buildR2DownloadKey: 非法 format 回退 pdf（绝不接受 ../x）", () => {
  assert.equal(buildR2DownloadKey("valuation", "../x"), "files/valuation.pdf"); // format 穿越被白名单挡下
  assert.equal(buildR2DownloadKey("valuation", "PDF"), "files/valuation.pdf"); // 大小写归一
  assert.equal(buildR2DownloadKey("valuation", "exe"), "files/valuation.pdf"); // 非白名单 → 回退 pdf
  assert.equal(buildR2DownloadKey("valuation", "pdf\n"), "files/valuation.pdf"); // 尾随换行被归一
});

test("buildR2DownloadKey: 空 slug / 超长 / 非字符串 → null", () => {
  assert.equal(buildR2DownloadKey("", "pdf"), null);
  assert.equal(buildR2DownloadKey("   ", "pdf"), null);
  assert.equal(buildR2DownloadKey(undefined, "pdf"), null);
  assert.equal(buildR2DownloadKey(123, "pdf"), null);
  assert.equal(buildR2DownloadKey("a".repeat(129), "pdf"), null); // 超 128
  assert.equal(buildR2DownloadKey("a".repeat(128), "pdf"), "files/" + "a".repeat(128) + ".pdf");
});

// ---------- isValidEmail ----------
test("isValidEmail: 合法 email → true（大小写/空白归一）", () => {
  assert.equal(isValidEmail("User@Example.COM"), true);
  assert.equal(isValidEmail("  a@b.com  "), true);
  assert.equal(isValidEmail("name+tag@sub.domain.io"), true);
});

test("isValidEmail: 非法 email → false（防垃圾/注入）", () => {
  assert.equal(isValidEmail(""), false);
  assert.equal(isValidEmail("no-at-sign"), false);
  assert.equal(isValidEmail("a@b"), false); // 无 TLD 点
  assert.equal(isValidEmail("a@ b.com"), false); // 空格
  assert.equal(isValidEmail("a@b.com\n<script>"), false); // 换行/注入
  assert.equal(isValidEmail("a@b.com\r\nBcc: x@y.com"), false); // CRLF 注入
  assert.equal(isValidEmail(undefined), false);
  assert.equal(isValidEmail(123), false);
});

test("isValidEmail: 超长 email（>254）→ false", () => {
  const long = "a".repeat(253) + "@b.com";
  assert.equal(isValidEmail(long), false);
});
// ---------- /api/checkout 端点 email 校验 + 信息泄漏 ----------
test("checkout: 非法 email → 400 Invalid email（不触网）", async () => {
  const prev = process.env.STRIPE_SECRET_KEY;
  process.env.STRIPE_SECRET_KEY = "sk_test_dummy";
  try {
    const res = makeRes();
    await checkoutHandler(
      { method: "POST", body: { bookSlug: "valuation", email: "not-an-email" } },
      res
    );
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.error, "Invalid email");
  } finally {
    if (prev === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = prev;
  }
});

test("checkout: 500 不回传内部 detail（信息泄漏防护）", async () => {
  const prev = process.env.STRIPE_SECRET_KEY;
  const origFetch = globalThis.fetch;
  process.env.STRIPE_SECRET_KEY = "sk_test_dummy";
  globalThis.fetch = async () => {
    throw new Error("SECRET_LEAK Stripe internal: token=sk_test_xxx region=us-east");
  };
  try {
    const res = makeRes();
    await checkoutHandler(
      { method: "POST", body: { bookSlug: "valuation", email: "a@b.com" } },
      res
    );
    assert.equal(res.statusCode, 500);
    assert.equal(res.body.error, "Checkout failed");
    // 关键：响应体绝不能包含内部错误细节
    assert.ok(!JSON.stringify(res.body).includes("SECRET_LEAK"), "500 不得泄漏内部错误");
    assert.ok(!JSON.stringify(res.body).includes("detail"), "不应带 detail 字段");
  } finally {
    if (prev === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = prev;
    globalThis.fetch = origFetch;
  }
});

// ---------- /api/subscribe 端点 email 校验 + 信息泄漏 ----------
test("subscribe: 非法 email → 400 Invalid email（不触网）", async () => {
  const prev = process.env.STRIPE_SECRET_KEY;
  process.env.STRIPE_SECRET_KEY = "sk_test_dummy";
  try {
    const res = makeRes();
    await subscribeHandler(
      { method: "POST", body: { plan: "basic", email: "not-an-email" } },
      res
    );
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.error, "Invalid email");
  } finally {
    if (prev === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = prev;
  }
});

test("subscribe: 500 不回传内部 detail（信息泄漏防护）", async () => {
  const prev = process.env.STRIPE_SECRET_KEY;
  const origFetch = globalThis.fetch;
  process.env.STRIPE_SECRET_KEY = "sk_test_dummy";
  globalThis.fetch = async () => {
    throw new Error("SECRET_LEAK Stripe internal: region=us-east token=sk_test_xxx");
  };
  try {
    const res = makeRes();
    await subscribeHandler(
      { method: "POST", body: { plan: "basic", email: "a@b.com" } },
      res
    );
    assert.equal(res.statusCode, 500);
    assert.equal(res.body.error, "Subscription failed");
    assert.ok(!JSON.stringify(res.body).includes("SECRET_LEAK"), "500 不得泄漏内部错误");
    assert.ok(!JSON.stringify(res.body).includes("detail"), "不应带 detail 字段");
  } finally {
    if (prev === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = prev;
    globalThis.fetch = origFetch;
  }
});

// ---------- isFreeBook：生产 fail-closed（R2 故障绝不把付费内容当免费放行）----------
test("isFreeBook: 生产(R2 已配)索引不可达 → false（fail-closed）", async () => {
  const prevAcct = process.env.R2_ACCOUNT_ID;
  const prevFetch = globalThis.fetch;
  process.env.R2_ACCOUNT_ID = "acct_test_for_failclosed";
  globalThis.fetch = async () => ({ ok: false, status: 503, json: async () => ({}) });
  try {
    // fetchEbookIndex 内部 catch 后返回 []，isFreeBook 走 `!book → return demo`，
    // 生产 demo=false → 任何未命中索引的书都【不当免费】。
    assert.equal(await isFreeBook("some-book"), false);
    assert.equal(await isFreeBook("the-nature-of-money"), false);
  } finally {
    if (prevAcct === undefined) delete process.env.R2_ACCOUNT_ID;
    else process.env.R2_ACCOUNT_ID = prevAcct;
    globalThis.fetch = prevFetch;
  }
});

test("isFreeBook: 演示(R2 未配)索引不可达 → true（保留本地/预览体验）", async () => {
  const prevAcct = process.env.R2_ACCOUNT_ID;
  const prevFetch = globalThis.fetch;
  delete process.env.R2_ACCOUNT_ID;
  globalThis.fetch = async () => ({ ok: false, status: 503, json: async () => ({}) });
  try {
    assert.equal(await isFreeBook("some-book"), true);
  } finally {
    if (prevAcct === undefined) delete process.env.R2_ACCOUNT_ID;
    else process.env.R2_ACCOUNT_ID = prevAcct;
    globalThis.fetch = prevFetch;
  }
});
