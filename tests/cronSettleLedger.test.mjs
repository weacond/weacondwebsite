// tests/cronSettleLedger.test.mjs — pages/api/cron/settle-ledger.js 端点级契约（波十六）
//
// 覆盖（无网络——凡触发取价的路径都不在此测：fetchRealCandlesStrict 会触真实网络；
// 打分/规划逻辑已由 tests/ledgerStore.test.mjs 纯函数层全覆盖，这里只测路由守卫与降级）：
//   非 GET/POST              → 405
//   配了 secret 但 header 不符 → 401（cronGuard）
//   配了 secret + header 匹配  → 过守卫；无 Supabase → 200 inert:not_configured（优雅降级）
//   query ?x-cron-secret= 形式 → 同样过守卫（Cloudflare Cron Trigger 唯一可行通道）
//   未配 secret + 无 Supabase  → 200 inert（本地/灰度放行 + note）
//   假 client 空账本          → 200 settled:0 note:无未结算条目
//   假 client 坏行            → 200 settled:0 invalidRows 计数可见（数据质量诚实）
//   查询失败                  → 200 ok:false reason:query_failed:*（恒 200 不 500）
import { test } from "node:test";
import assert from "node:assert/strict";
import handler from "../pages/api/cron/settle-ledger.js";
import { __setTestServiceClient } from "../lib/supabase.js";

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
      return this;
    },
  };
  return res;
}

// headers 同时支持 .get() 与下标访问（extractCronToken 两种形式都试）
function makeHeaders(obj = {}) {
  const h = { ...obj };
  h.get = (k) => (Object.prototype.hasOwnProperty.call(h, k) ? h[k] : undefined);
  return h;
}

function clearEnv() {
  delete process.env.LEDGER_SETTLE_CRON_SECRET;
  delete process.env.ALERTS_CRON_SECRET;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.ALPHA_VANTAGE_API_KEY;
}

// 假链式 client（同 ledgerStore.test 形状）：select/is/order 回自身，then 解析预设结果。
function fakeClient(result, opts = {}) {
  const q = {
    select() { return q; },
    is() { return q; },
    order() { return q; },
    then(res, rej) {
      if (opts.throws) return Promise.reject(new Error(opts.throws)).then(res, rej);
      return Promise.resolve(result).then(res, rej);
    },
  };
  return { client: { from: () => q } };
}

const AUTH = { headers: makeHeaders({ "x-cron-secret": "s3cr3t" }) };

test("settle-ledger: 非 GET/POST → 405", async () => {
  clearEnv();
  const res = makeRes();
  await handler({ method: "DELETE", headers: makeHeaders() }, res);
  assert.equal(res.statusCode, 405);
});

test("settle-ledger: 配了 secret 但 header 不符 → 401", async () => {
  clearEnv();
  process.env.LEDGER_SETTLE_CRON_SECRET = "s3cr3t";
  try {
    const res = makeRes();
    await handler({ method: "GET", headers: makeHeaders({ "x-cron-secret": "wrong" }) }, res);
    assert.equal(res.statusCode, 401);
    assert.equal(res.body.ok, false);
  } finally {
    delete process.env.LEDGER_SETTLE_CRON_SECRET;
  }
});

test("settle-ledger: secret + x-cron-secret 匹配 + 无 Supabase → 200 inert:not_configured", async () => {
  clearEnv();
  process.env.LEDGER_SETTLE_CRON_SECRET = "s3cr3t";
  try {
    const res = makeRes();
    await handler({ method: "GET", ...AUTH }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.inert, true);
    assert.equal(res.body.reason, "not_configured");
  } finally {
    delete process.env.LEDGER_SETTLE_CRON_SECRET;
  }
});

test("settle-ledger: Cloudflare Cron query ?x-cron-secret= 形式 → 过守卫（inert 降级）", async () => {
  clearEnv();
  process.env.LEDGER_SETTLE_CRON_SECRET = "s3cr3t";
  try {
    const res = makeRes();
    await handler(
      { method: "GET", headers: makeHeaders(), url: "http://x/api/cron/settle-ledger?x-cron-secret=s3cr3t" },
      res
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.inert, true);
  } finally {
    delete process.env.LEDGER_SETTLE_CRON_SECRET;
  }
});

test("settle-ledger: 未配 secret + 无 Supabase → 200 inert + 放行 note（本地/灰度）", async () => {
  clearEnv();
  const res = makeRes();
  await handler({ method: "GET", headers: makeHeaders() }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.inert, true);
  assert.equal(res.body.reason, "not_configured");
});

test("settle-ledger: 假 client 空账本 → 200 settled:0 note:无未结算条目", async () => {
  clearEnv();
  __setTestServiceClient(fakeClient({ data: [], error: null }).client);
  try {
    const res = makeRes();
    await handler({ method: "GET", headers: makeHeaders() }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.settled, 0);
    assert.equal(res.body.open, 0);
    assert.equal(res.body.invalidRows, 0);
    assert.match(res.body.note, /无未结算条目/);
  } finally {
    __setTestServiceClient(null);
  }
});

test("settle-ledger: 假 client 坏行 → 200 settled:0 + invalidRows 计数可见（不阻塞、不崩）", async () => {
  clearEnv();
  const badRow = { id: "11111111-2222-3333-4444-555555555555", symbol: "", side: "NOPE" }; // rowToEntry 必拒
  __setTestServiceClient(fakeClient({ data: [badRow], error: null }).client);
  try {
    const res = makeRes();
    await handler({ method: "GET", headers: makeHeaders() }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.settled, 0);
    assert.equal(res.body.invalidRows, 1); // 坏行诚实计数，不静默吞
  } finally {
    __setTestServiceClient(null);
  }
});

test("settle-ledger: 查询失败 → 200 ok:false reason:query_failed:*（恒 200 不 500）", async () => {
  clearEnv();
  __setTestServiceClient(fakeClient({ data: null, error: { message: "boom" } }).client);
  try {
    const res = makeRes();
    await handler({ method: "GET", headers: makeHeaders() }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, false);
    assert.match(res.body.reason, /^query_failed:/);
  } finally {
    __setTestServiceClient(null);
  }
});