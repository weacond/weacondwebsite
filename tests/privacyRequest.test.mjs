import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizePrivacyRequest,
  buildPrivacyRequest,
  isDsrType,
  DSR_TYPES,
  DSR_I18N,
  dsrText,
} from "../lib/privacyRequest.js";
import privacyRequestHandler from "../pages/api/privacy-request.js";

// ---------- normalizePrivacyRequest ----------
test("normalize: 合法 type + email → ok 且归一化（trim/lowercase）", () => {
  const r = normalizePrivacyRequest({ type: " DELETE ", email: "  A@B.com " });
  assert.equal(r.ok, true);
  assert.equal(r.type, "delete");
  assert.equal(r.email, "a@b.com");
  assert.equal(r.message, "");
});

test("normalize: 未知 type → invalid_type", () => {
  const r = normalizePrivacyRequest({ type: "hijack", email: "a@b.com" });
  assert.equal(r.ok, false);
  assert.equal(r.error, "invalid_type");
});

test("normalize: 非法 email → invalid_email", () => {
  const r = normalizePrivacyRequest({ type: "access", email: "not-an-email" });
  assert.equal(r.ok, false);
  assert.equal(r.error, "invalid_email");
});

test("normalize: 非对象 / 缺失 → invalid_type（绝不抛）", () => {
  assert.equal(normalizePrivacyRequest(null).error, "invalid_type");
  assert.equal(normalizePrivacyRequest(undefined).error, "invalid_type");
  assert.equal(normalizePrivacyRequest(42).error, "invalid_type");
});

test("normalize: message 截断到 2000 字符", () => {
  const r = normalizePrivacyRequest({ type: "access", email: "a@b.com", message: "x".repeat(5000) });
  assert.equal(r.ok, true);
  assert.equal(r.message.length, 2000);
});

// ---------- isDsrType / buildPrivacyRequest ----------
test("isDsrType: 合法 true，其余 false", () => {
  DSR_TYPES.forEach((t) => assert.equal(isDsrType(t), true));
  assert.equal(isDsrType("nope"), false);
  assert.equal(isDsrType(""), false);
  assert.equal(isDsrType(undefined), false);
});

test("buildPrivacyRequest: 合法 → 完整记录（可注入 id/ts 以确定性断言）", () => {
  const rec = buildPrivacyRequest({ type: "export", email: "A@b.com", message: "hi" }, {
    id: "dsr-test",
    ts: "2026-01-01T00:00:00.000Z",
    source: "unit",
  });
  assert.equal(rec.ok, true);
  assert.equal(rec.id, "dsr-test");
  assert.equal(rec.type, "export");
  assert.equal(rec.email, "a@b.com");
  assert.equal(rec.message, "hi");
  assert.equal(rec.ts, "2026-01-01T00:00:00.000Z");
  assert.equal(rec.source, "unit");
});

test("buildPrivacyRequest: 非法 → 透传错误（不构造记录）", () => {
  assert.equal(buildPrivacyRequest({ type: "bad" }, { id: "x" }).error, "invalid_type");
});

test("buildPrivacyRequest: 缺省自动生成 id（字符串、含 dsr- 前缀）", () => {
  const rec = buildPrivacyRequest({ type: "access", email: "a@b.com" });
  assert.equal(rec.ok, true);
  assert.match(rec.id, /^dsr-/);
  assert.ok(typeof rec.ts === "string");
});

// ---------- DSR_I18N / dsrText ----------
test("i18n: zh/en 均含五类类型 + 关键文案", () => {
  for (const lang of ["zh", "en"]) {
    const t = DSR_I18N[lang];
    assert.ok(t.title && t.submit && t.success && t.error, `${lang} 应含关键文案`);
    DSR_TYPES.forEach((ty) => assert.ok(t.types[ty], `${lang} 应有 ${ty} 文案`));
  }
});

test("dsrText: 未知语言回退 zh", () => {
  assert.equal(dsrText("fr"), DSR_I18N.zh);
  assert.equal(dsrText("en"), DSR_I18N.en);
});

// ---------- 路由 pages/api/privacy-request.js ----------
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

test("route: 非 POST → 405", async () => {
  const res = makeRes();
  await privacyRequestHandler({ method: "GET", headers: {} }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.body.error, "Method Not Allowed");
});

test("route: 合法请求 → 202 + id，且响应体绝不回传 PII", async () => {
  const prev = process.env.PRIVACY_REQUEST_SINK_URL;
  delete process.env.PRIVACY_REQUEST_SINK_URL; // 不触网
  try {
    const res = makeRes();
    await privacyRequestHandler(
      {
        method: "POST",
        headers: { "cf-connecting-ip": "10.0.0.1" },
        body: { type: "delete", email: "secret@user.com", message: "please" },
      },
      res
    );
    assert.equal(res.statusCode, 202, "已接收应 202 Accepted");
    assert.equal(res.body.ok, true);
    assert.equal(res.body.type, "delete");
    assert.ok(typeof res.body.id === "string" && res.body.id.length > 0, "应返回关联 id");
    // 关键隐私不变量：响应体绝不含请求者 PII
    assert.equal(res.body.email, undefined, "响应体不得回传 email（PII 不外泄）");
    assert.equal(res.body.message, undefined, "响应体不得回传 message（PII 不外泄）");
  } finally {
    if (prev === undefined) delete process.env.PRIVACY_REQUEST_SINK_URL;
    else process.env.PRIVACY_REQUEST_SINK_URL = prev;
  }
});

test("route: 非法 type → 422 invalid_type", async () => {
  const res = makeRes();
  await privacyRequestHandler(
    { method: "POST", headers: { "cf-connecting-ip": "10.0.0.2" }, body: { type: "hijack", email: "a@b.com" } },
    res
  );
  assert.equal(res.statusCode, 422);
  assert.equal(res.body.error, "invalid_type");
});

test("route: 非法 email → 422 invalid_email", async () => {
  const res = makeRes();
  await privacyRequestHandler(
    { method: "POST", headers: { "cf-connecting-ip": "10.0.0.3" }, body: { type: "access", email: "bad" } },
    res
  );
  assert.equal(res.statusCode, 422);
  assert.equal(res.body.error, "invalid_email");
});

test("route: 超 IP 限流 → 429（唯一 IP 开新桶，5/min 后第 6 次）", async () => {
  const ip = "rl-dsr-" + Math.random().toString(36).slice(2);
  let last = null;
  for (let i = 0; i < 6; i++) {
    const res = makeRes();
    // 用坏 type 使前 5 次走 422（消耗 token、不记 PII 日志）
    await privacyRequestHandler(
      { method: "POST", headers: { "cf-connecting-ip": ip }, body: { type: "bogus" } },
      res
    );
    last = res;
  }
  assert.equal(last.statusCode, 429, "超过 5/min 后应 429");
  assert.ok(last.headers["Retry-After"] != null, "应带 Retry-After 头");
});
