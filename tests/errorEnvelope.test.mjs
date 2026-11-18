// tests/errorEnvelope.test.mjs — 统一错误信封 + PII-free 结构化日志契约
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  errorBody,
  sanitizeLog,
  correlationId,
  logStructured,
  ERR,
} from "../lib/errorEnvelope.js";

// ---------- errorBody ----------
test("errorBody: 基础 shape { ok:false, error }", () => {
  const b = errorBody(ERR.INVALID_INPUT);
  assert.deepEqual(b, { ok: false, error: "invalid_input" });
});

test("errorBody: 带 detail + meta", () => {
  const b = errorBody(ERR.RATE_LIMITED, "too fast", { retryAfterMs: 60000 });
  assert.equal(b.ok, false);
  assert.equal(b.error, "rate_limited");
  assert.equal(b.detail, "too fast");
  assert.equal(b.retryAfterMs, 60000);
});

test("errorBody: 无 detail/meta 时不加空字段", () => {
  assert.deepEqual(errorBody("x"), { ok: false, error: "x" });
});

// ---------- sanitizeLog ----------
test("sanitizeLog: 脱敏高敏键，保留 email（合法域数据）", () => {
  const out = sanitizeLog({
    email: "user@x.com", // 保留
    token: "abc", // 脱敏
    cookie: "sid=1", // 脱敏
    password: "p", // 脱敏
    nested: { api_key: "k", note: "ok" },
    list: [{ secret: "s" }, { ok: 1 }],
  });
  assert.equal(out.email, "user@x.com", "email 不应被脱敏");
  assert.equal(out.token, "[redacted]");
  assert.equal(out.cookie, "[redacted]");
  assert.equal(out.password, "[redacted]");
  assert.equal(out.nested.api_key, "[redacted]");
  assert.equal(out.nested.note, "ok");
  assert.equal(out.list[0].secret, "[redacted]");
  assert.equal(out.list[1].ok, 1);
});

test("sanitizeLog: 深拷贝（不改原对象）+ 截断长串", () => {
  const big = "x".repeat(10000);
  const input = { msg: big, token: "abc" };
  const out = sanitizeLog(input, 100);
  assert.equal(input.msg.length, 10000, "原对象不被修改");
  assert.ok(out.msg.length < 200 && out.msg.endsWith("…"), "应截断并加省略号");
  assert.equal(out.token, "[redacted]");
  assert.notEqual(out, input, "返回新对象，非原引用");
});

// ---------- correlationId ----------
test("correlationId: 前缀 + 可注入 rand（确定性）", () => {
  const id = correlationId("dsr", () => 0.123456);
  assert.match(id, /^dsr-/, "应带前缀");
  assert.match(id, /^[a-z0-9-]+$/, "仅含安全字符");
});

// ---------- logStructured ----------
test("logStructured: 返回带 evt/cid/ts 的记录 + 用注入 logger 输出", () => {
  const lines = [];
  const rec = logStructured("privacy_request", { email: "a@b.com", type: "delete" }, {
    logger: (l) => lines.push(l),
  });
  assert.equal(rec.evt, "privacy_request");
  assert.match(rec.cid, /^evt-/);
  assert.ok(typeof rec.ts === "string" && rec.ts.length > 0);
  assert.equal(rec.email, "a@b.com", "email 保留（DSR 台账需之）");
  assert.equal(lines.length, 1, "应输出一次");
  assert.match(lines[0], /\[evt\]/, "日志前缀");
  assert.match(lines[0], /"email":"a@b.com"/, "JSON 含 email");
});

test("logStructured: 高敏键在日志中被脱敏", () => {
  const lines = [];
  logStructured("req", { token: "abc", email: "a@b.com" }, { logger: (l) => lines.push(l) });
  assert.match(lines[0], /"token":"\[redacted\]"/, "token 应脱敏进日志");
  assert.match(lines[0], /"email":"a@b.com"/, "email 保留");
});

test("logStructured: 非对象 ctx 归入 data", () => {
  const lines = [];
  const rec = logStructured("evt", "plain string", { logger: (l) => lines.push(l) });
  assert.equal(rec.data, "plain string");
  assert.equal(rec.evt, "evt");
});
