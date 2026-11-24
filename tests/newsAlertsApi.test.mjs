// tests/newsAlertsApi.test.mjs — /api/news-alerts（突发新闻告警落库，镜像 /api/alerts 契约）
//
// 契约：405 非 GET/POST；422 非法 action / 非法告警（无 ticker 且无 keyword）；create 无 Supabase → { stored:false, dev:true }；
// create 有 client → upsert（onConflict "user_id,signature" + user_id）+ { stored:true }；GET 无身份 → 空（不泄露他人）；
// GET 有身份 → 按 user_id+active 过滤；delete 有 client → delete。client 用例用 __setTestServiceClient 注入。
// 区别价格版：news 告警可仅关键词（无 ticker）；去重键为 signature。
import { test } from "node:test";
import assert from "node:assert/strict";
import handler from "../pages/api/news-alerts.js";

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
  delete process.env.NEWS_ALERTS_TABLE;
}

// 记录式假 client：from(table) 返回可链 builder，记录 op+参数；upsert/delete → {error:null}；select → 无 data。
function makeFakeClient() {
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

test("action 非法 / 告警非法（无 ticker 且无 keyword）→ 422", async () => {
  clearEnv();
  for (const bad of [
    { action: "frobnicate" },
    { action: "create", alert: {} }, // 无 ticker 无 keyword → null
    { action: "create", alert: { ticker: "", keywords: [] } }, // 空 → null
    { action: "create", alert: { ticker: "  ", keywords: ["   "] } }, // 仅空白 → 归一为空 → null
  ]) {
    const res = mockRes();
    await handler(mockReq({ body: bad }), res);
    assert.equal(res.statusCode, 422, JSON.stringify(bad));
  }
});

test("仅关键词 create（无 ticker）合法 → 200 + 回传规范化 alert（ticker:null）", async () => {
  clearEnv();
  const res = mockRes();
  await handler(mockReq({ body: { action: "create", alert: { keywords: ["fed rate cut"] }, email: "u@x.com" } }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.stored, false, "无 Supabase → stored:false + dev");
  assert.equal(res.body.dev, true);
  assert.equal(res.body.alert.ticker, null, "仅关键词 → ticker null");
  assert.deepEqual(res.body.alert.keywords, ["fed rate cut"]);
});

test("create 有 client → upsert onConflict user_id,signature + user_id，stored:true", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  const fake = makeFakeClient();
  __setTestServiceClient(fake);
  try {
    const res = mockRes();
    await handler(mockReq({ body: { action: "create", alert: { ticker: "nvda", keywords: ["earnings", "guidance"] }, email: "u@x.com" } }), res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.stored, true);
    const up = fake.__calls.find((c) => c.op === "upsert");
    assert.ok(up, "应调用 upsert");
    assert.equal(up.opts.onConflict, "user_id,signature");
    assert.equal(up.row.user_id, "u@x.com");
    assert.equal(up.row.ticker, "NVDA", "ticker 规范化为大写");
    assert.equal(up.row.signature, "NVDA|earnings,guidance", "signature = ticker + 排序关键词");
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
  const fake = makeFakeClient();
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

test("delete 有 client → 按 signature 调 delete + removed:true", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  const fake = makeFakeClient();
  __setTestServiceClient(fake);
  try {
    const res = mockRes();
    await handler(mockReq({ body: { action: "delete", alert: { ticker: "nvda", keywords: ["earnings"] }, email: "u@x.com" } }), res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.removed, true);
    assert.ok(fake.__calls.some((c) => c.op === "delete"), "应调用 delete");
    assert.ok(fake.__calls.some((c) => c.op === "eq" && c.col === "signature"), "应按 signature 定位");
  } finally {
    __setTestServiceClient(null);
  }
});