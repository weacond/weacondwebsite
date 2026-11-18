import { test } from "node:test";
import assert from "node:assert/strict";
import {
  makeLimiter,
  getClientIp,
  rateLimitResponse,
} from "../lib/rateLimit.js";

// ---------- makeLimiter：耗尽 ----------
test("makeLimiter: 未超限 → ok 且 remaining 递减", () => {
  const l = makeLimiter(3, () => 0); // 静态时钟
  const r1 = l("k");
  assert.equal(r1.ok, true);
  assert.equal(r1.limit, 3);
  assert.equal(r1.remaining, 2);
  const r2 = l("k");
  assert.equal(r2.remaining, 1);
});

test("makeLimiter: 耗尽 → 不 ok + retryAfterMs > 0", () => {
  const l = makeLimiter(3, () => 0);
  l("k");
  l("k");
  l("k"); // 耗尽
  const r = l("k");
  assert.equal(r.ok, false);
  assert.equal(r.remaining, 0);
  assert.ok(r.retryAfterMs > 0, "应给出重试等待毫秒");
});

// ---------- 时间补充（注入时钟，确定性）----------
test("makeLimiter: 流逝满一分钟 → 补充满、恢复可用", () => {
  let now = 0;
  const l = makeLimiter(3, () => now);
  l("k");
  l("k");
  l("k");
  assert.equal(l("k").ok, false, "耗尽");
  now += 60000; // 流逝 1 分钟
  assert.equal(l("k").ok, true, "补充后应恢复");
});

// ---------- per-key 隔离 ----------
test("makeLimiter: 不同 key 互不串扰", () => {
  const l = makeLimiter(2, () => 0);
  l("A");
  l("A"); // A 耗尽
  assert.equal(l("A").ok, false);
  assert.equal(l("B").ok, true, "B 是全新桶，不受 A 影响");
});

// ---------- getClientIp ----------
test("getClientIp: CF-Connecting-IP 优先于 XFF", () => {
  assert.equal(
    getClientIp({ headers: { "cf-connecting-ip": "1.1.1.1", "x-forwarded-for": "9.9.9.9" } }),
    "1.1.1.1"
  );
});

test("getClientIp: 无 CF-IP 时回退 XFF", () => {
  assert.equal(getClientIp({ headers: { "x-forwarded-for": "2.2.2.2" } }), "2.2.2.2");
});

test("getClientIp: 无任何头 / req 缺失 → anonymous", () => {
  assert.equal(getClientIp({ headers: {} }), "anonymous");
  assert.equal(getClientIp({}), "anonymous");
  assert.equal(getClientIp(null), "anonymous");
});

// ---------- rateLimitResponse ----------
test("rateLimitResponse: 写 429 + Retry-After + body，并返回 res", () => {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) {
      this.headers[k] = v;
      return this;
    },
    status(c) {
      this.statusCode = c;
      return this;
    },
    json(o) {
      this.body = o;
      return this;
    },
  };
  const out = rateLimitResponse(res, { ok: false, limit: 10, remaining: 0, retryAfterMs: 5000 });
  assert.equal(res.statusCode, 429);
  assert.equal(res.headers["Retry-After"], "5"); // ceil(5000/1000)
  assert.equal(res.body.error, "Too many requests, slow down");
  assert.equal(res.body.retryAfterMs, 5000);
  assert.equal(out, res, "应返回 res 以便路由直接 return");
});

test("rateLimitResponse: retryAfterMs 为 0 时 Retry-After 兜底为 1", () => {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) {
      this.headers[k] = v;
      return this;
    },
    status(c) {
      this.statusCode = c;
      return this;
    },
    json(o) {
      this.body = o;
      return this;
    },
  };
  rateLimitResponse(res, { ok: false, retryAfterMs: 0 });
  assert.equal(res.headers["Retry-After"], "1");
});

// ---------- 向后兼容：mcp 薄壳应 re-export 同一 makeLimiter ----------
test("lib/mcp/rateLimit.js 薄壳导出 makeLimiter（签名一致）", async () => {
  const { makeLimiter: mcpMake } = await import("../lib/mcp/rateLimit.js");
  assert.equal(typeof mcpMake, "function", "应导出 makeLimiter 函数");
  const l = mcpMake(2, () => 0);
  assert.equal(l("x").ok, true);
  assert.equal(l("x").ok, true);
  assert.equal(l("x").ok, false, "耗尽后不 ok");
});
