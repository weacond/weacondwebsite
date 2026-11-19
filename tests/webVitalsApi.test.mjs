// tests/webVitalsApi.test.mjs — 契约守护 pages/api/web-vitals.js（CWV 观测端点，§10 性能维度）
//
// 镜像 marketplaceApi.test.mjs 范式：仅覆盖【无网络确定性】分支。
//   非 POST     → 405
//   合法        → 202（未配 WEB_VITALS_SINK_URL → forwarded:false，graceful；仅回 rating）
//   指标非法    → 422（invalid_metric / invalid_value，不回传请求内容）
//   超 IP 限流  → 429（带 Retry-After；CWV 高频默认 120/min）
//
// 环境隔离：清除 WEB_VITALS_SINK_URL / WEB_VITALS_RATE_LIMIT_PER_MIN 走无凭证降级路径。
import test from "node:test";
import assert from "node:assert/strict";
import webVitalsHandler from "../pages/api/web-vitals.js";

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

// 每个测试用唯一 IP，开新桶，互不串扰
const uniqIp = () => "rl-wv-" + Math.random().toString(36).slice(2);

function clearEnv() {
  delete process.env.WEB_VITALS_SINK_URL;
  delete process.env.WEB_VITALS_RATE_LIMIT_PER_MIN;
}

// 注意：_limiter 是模块级惰性单例，【首个】handler 调用即用当时的 env 缓存限流值。
// 故 429 用例必须在【任何】handler 调用之前运行并设 env，否则限流器已按默认 120 缓存。
// （其余用例用 uniqIp 开独立桶、单次调用，不受此限流值影响。）

test("web-vitals: 超 IP 限流 → 429（带 Retry-After；CWV 高频默认 120/min，此处设 5）", async () => {
  process.env.WEB_VITALS_RATE_LIMIT_PER_MIN = "5";
  try {
    const ip = "rl-wv-limit-" + Math.random().toString(36).slice(2);
    let last;
    for (let i = 0; i < 8; i++) {
      const res = makeRes();
      await webVitalsHandler(
        { method: "POST", headers: { "cf-connecting-ip": ip }, body: { metric: "CLS", value: 0.1 } },
        res
      );
      last = res;
    }
    assert.equal(last.statusCode, 429, "超过 5/min 后应 429");
    assert.ok(last.headers["Retry-After"] != null, "应带 Retry-After 头");
  } finally {
    delete process.env.WEB_VITALS_RATE_LIMIT_PER_MIN;
  }
});

test("web-vitals: 非 POST → 405", async () => {
  clearEnv();
  const res = makeRes();
  await webVitalsHandler({ method: "GET", headers: {} }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.body.error, "Method Not Allowed");
});

test("web-vitals: 合法 LCP → 202 + 仅回 rating + forwarded:false（无 sink 优雅降级）", async () => {
  clearEnv();
  const res = makeRes();
  await webVitalsHandler(
    {
      method: "POST",
      headers: { "cf-connecting-ip": uniqIp() },
      body: { metric: "LCP", value: 1800, navigationType: "navigate", ua: "Mozilla/5.0", path: "/" },
    },
    res
  );
  assert.equal(res.statusCode, 202, "合法应 202");
  assert.equal(res.body.ok, true);
  assert.equal(res.body.rating, "good"); // LCP 1800ms → good
  assert.equal(res.body.forwarded, false, "未配 sink → forwarded:false");
  // 隐私：仅回 rating，不含 PII / 原始 UA 全文
  assert.equal(res.body.metric, undefined);
  assert.equal(res.body.ua, undefined);
  assert.equal(res.body.value, undefined);
});

test("web-vitals: 非法指标 → 422 invalid_metric（不回传请求内容）", async () => {
  clearEnv();
  const res = makeRes();
  await webVitalsHandler(
    { method: "POST", headers: { "cf-connecting-ip": uniqIp() }, body: { metric: "FID", value: 100 } },
    res
  );
  assert.equal(res.statusCode, 422);
  assert.equal(res.body.error, "invalid_metric");
});

test("web-vitals: 非法值 → 422 invalid_value", async () => {
  clearEnv();
  const res = makeRes();
  await webVitalsHandler(
    { method: "POST", headers: { "cf-connecting-ip": uniqIp() }, body: { metric: "LCP", value: "abc" } },
    res
  );
  assert.equal(res.statusCode, 422);
  assert.equal(res.body.error, "invalid_value");
});