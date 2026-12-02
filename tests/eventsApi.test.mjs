// tests/eventsApi.test.mjs — 契约守护 pages/api/events.js（漏斗事件 ingest 端点，§0u）
//
// 镜像 webVitalsApi.test.mjs 范式：仅覆盖【无网络确定性】分支。
//   非 POST     → 405
//   合法事件    → 202（未配 ANALYTICS_SINK_URL → forwarded:false，graceful；仅回 { ok, forwarded }，无 PII）
//   事件非法/PII → 422（invalid_event_type / invalid_shape / contains_pii——绝不回传请求内容）
//   超 IP 限流  → 429（带 Retry-After；漏斗低频默认 60/min，此处设 5）
//
// 环境隔离：清除 ANALYTICS_SINK_URL / ANALYTICS_RATE_LIMIT_PER_MIN 走无凭证降级路径。
import test from "node:test";
import assert from "node:assert/strict";
import eventsHandler from "../pages/api/events.js";

// 模拟 Next API res：status() 链式、json() 记体、setHeader 记头（toEdge 会镜像回此 res）
function makeRes() {
  const res = {
    statusCode: 200,
    body: null,
    headers: {},
    setHeader(k, v) {
      res.headers[k] = v;
      return res;
    },
    setHeaders(o) {
      Object.assign(res.headers, o || {});
      return res;
    },
    status(c) {
      res.statusCode = c;
      return res;
    },
    json(o) {
      res.body = o;
      return this;
    },
  };
  return res;
}

const uniqIp = () => "rl-ev-" + Math.random().toString(36).slice(2);

function clearEnv() {
  delete process.env.ANALYTICS_SINK_URL;
  delete process.env.ANALYTICS_RATE_LIMIT_PER_MIN;
}

// 注意：_limiter 是模块级惰性单例，【首个】handler 调用即用当时 env 缓存限流值。
// 故 429 用例必须在【任何】handler 调用之前运行并设 env；其余用 uniqIp 开独立桶、单次调用。
test("events: 超 IP 限流 → 429（带 Retry-After；默认 60/min，此处设 5）", async () => {
  process.env.ANALYTICS_RATE_LIMIT_PER_MIN = "5";
  try {
    const ip = "rl-ev-limit-" + Math.random().toString(36).slice(2);
    let last;
    for (let i = 0; i < 8; i++) {
      const res = makeRes();
      await eventsHandler(
        { method: "POST", headers: { "cf-connecting-ip": ip }, body: { event: { type: "page_view" } } },
        res
      );
      last = res;
    }
    assert.equal(last.statusCode, 429, "超过 5/min 后应 429");
    assert.ok(last.headers["Retry-After"] != null, "应带 Retry-After 头");
  } finally {
    delete process.env.ANALYTICS_RATE_LIMIT_PER_MIN;
  }
});

test("events: 非 POST → 405", async () => {
  clearEnv();
  const res = makeRes();
  await eventsHandler({ method: "GET", headers: {} }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.body.error, "Method Not Allowed");
});

test("events: 合法漏斗事件 → 202 + ok:true + forwarded:false + 响应无 PII", async () => {
  clearEnv();
  const res = makeRes();
  await eventsHandler(
    {
      method: "POST",
      headers: { "cf-connecting-ip": uniqIp() },
      body: { event: { type: "plan_matched", plan: "pro", locale: "en" }, url: "/pricing" },
    },
    res
  );
  assert.equal(res.statusCode, 202, "合法应 202");
  assert.equal(res.body.ok, true);
  assert.equal(res.body.forwarded, false, "未配 sink → forwarded:false");
  // 隐私：响应仅回 { ok, forwarded }，绝不回传原始事件 / 任何 PII
  assert.equal(res.body.event, undefined);
  assert.equal(res.body.plan, undefined);
  assert.equal(res.body.url, undefined);
});

test("events: 非白名单事件 → 422 invalid_event_type（不回传请求内容）", async () => {
  clearEnv();
  const res = makeRes();
  await eventsHandler(
    { method: "POST", headers: { "cf-connecting-ip": uniqIp() }, body: { event: { type: "evil_event" } } },
    res
  );
  assert.equal(res.statusCode, 422);
  assert.equal(res.body.error, "invalid_event_type");
  assert.equal(res.body.event, undefined, "绝不回传请求内容");
});

test("events: 含 PII（邮箱键/邮箱样值）→ 422 contains_pii", async () => {
  clearEnv();
  const res = makeRes();
  await eventsHandler(
    { method: "POST", headers: { "cf-connecting-ip": uniqIp() }, body: { event: { type: "signup", email: "user@evil.com" } } },
    res
  );
  assert.equal(res.statusCode, 422);
  assert.equal(res.body.error, "contains_pii");
});