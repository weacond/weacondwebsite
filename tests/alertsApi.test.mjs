// tests/alertsApi.test.mjs — /api/alerts（价格告警落库，镜像 /api/push 契约：优雅降级 + 隐私 + 不 500）
//
// 契约：405 非 GET/POST；422 非法 action / 非法告警；create 无 Supabase → { stored:false, dev:true }；
// create 有 client → upsert（带 onConflict + user_id）+ { stored:true }；GET 无身份 → 空（不泄露他人）；
// GET 有身份 → 按 user_id+active 过滤；delete 有 client → delete。client 用例用 __setTestServiceClient 注入。
import { test } from "node:test";
import assert from "node:assert/strict";
import handler from "../pages/api/alerts.js";

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    _headers: {},
    setHeader(k, v) {
      this._headers[k] = v;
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
}
function mockReq({ method = "POST", body = "{}", headers = {} } = {}) {
  return { method, body: typeof body === "string" ? body : JSON.stringify(body), headers };
}
function clearEnv() {
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
}

// 记录式假 client：from(table) 返回可链 builder，记录 op+参数；upsert/delete → {error:null}；select → 无 data。
function makeFakeAlertsClient() {
  const calls = [];
  function builder(table) {
    const b = {};
    b.select = (col) => {
      calls.push({ op: "select", table, col });
      return b;
    };
    b.eq = (col, val) => {
      calls.push({ op: "eq", table, col, val });
      return b;
    };
    b.upsert = (row, opts) => {
      calls.push({ op: "upsert", table, row, opts });
      return Promise.resolve({ error: null });
    };
    b.delete = () => {
      calls.push({ op: "delete", table });
      return Promise.resolve({ error: null });
    };
    return b;
  }
  const client = { from: (table) => builder(table) };
  client.__calls = calls;
  return client;
}

test("非 GET/POST → 405", async () => {
  for (const m of ["DELETE", "PUT"]) {
    clearEnv();
    const res = mockRes();
    await handler(mockReq({ method: m }), res);
    assert.equal(res.statusCode, 405, m);
    assert.equal(res.body.error, "method_not_allowed");
  }
});

test("action 非法 / 告警非法 → 422", async () => {
  clearEnv();
  for (const bad of [
    { action: "frobnicate" },
    { action: "create", alert: { ticker: "", direction: "above", price: 5 } },
    { action: "create", alert: { ticker: "btc", direction: "sideways", price: 5 } },
    { action: "create", alert: { ticker: "btc", direction: "above", price: -1 } },
    { action: "create", alert: { ticker: "btc", direction: "above", price: "x" } },
  ]) {
    const res = mockRes();
    await handler(mockReq({ body: bad }), res);
    assert.equal(res.statusCode, 422, JSON.stringify(bad));
  }
});

test("create 无 Supabase → 200 + stored:false + dev + 回传规范化 alert", async () => {
  clearEnv();
  const res = mockRes();
  await handler(mockReq({ body: { action: "create", alert: { ticker: "btc", direction: "above", price: 60000 }, email: "u@x.com" } }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.stored, false);
  assert.equal(res.body.dev, true);
  assert.equal(res.body.alert.ticker, "BTC", "ticker 规范化为大写");
  assert.equal(res.body.alert.price, 60000);
});

test("create 有 client → upsert 带 onConflict + user_id，stored:true", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  const fake = makeFakeAlertsClient();
  __setTestServiceClient(fake);
  try {
    const res = mockRes();
    await handler(mockReq({ body: { action: "create", alert: { ticker: "btc", direction: "above", price: 60000 }, email: "u@x.com" } }), res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.stored, true);
    const up = fake.__calls.find((c) => c.op === "upsert");
    assert.ok(up, "应调用 upsert");
    assert.equal(up.opts.onConflict, "ticker,direction,user_id");
    assert.equal(up.row.user_id, "u@x.com");
    assert.equal(up.row.ticker, "BTC");
    assert.equal(up.row.active, true);
  } finally {
    __setTestServiceClient(null);
  }
});

test("GET 无身份 → 200 + 空列表（绝不泄露他人告警）", async () => {
  clearEnv();
  const res = mockRes();
  await handler(mockReq({ method: "GET" }), res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.alerts, []);
  assert.equal(res.body.user, false);
});

test("GET 有身份 + client → 按 user_id + active 过滤", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  const fake = makeFakeAlertsClient();
  __setTestServiceClient(fake);
  try {
    const res = mockRes();
    await handler(mockReq({ method: "GET", headers: { "x-user-email": "u@x.com" } }), res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body.alerts, []);
    const eqCalls = fake.__calls.filter((c) => c.op === "eq");
    assert.ok(eqCalls.some((c) => c.col === "user_id" && c.val === "u@x.com"), "应按 user_id 过滤");
    assert.ok(eqCalls.some((c) => c.col === "active"), "应按 active 过滤");
  } finally {
    __setTestServiceClient(null);
  }
});

test("delete 有 client → 调 delete + removed:true", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  const fake = makeFakeAlertsClient();
  __setTestServiceClient(fake);
  try {
    const res = mockRes();
    await handler(mockReq({ body: { action: "delete", alert: { ticker: "btc", direction: "above" }, email: "u@x.com" } }), res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.removed, true);
    assert.ok(fake.__calls.some((c) => c.op === "delete"), "应调用 delete");
  } finally {
    __setTestServiceClient(null);
  }
});
