// tests/adminAudit.test.mjs — 重量档完整性审计（§8 反"展示 A、卖 B"）契约守护
//
// 覆盖：
//   pages/api/admin/audit.js：405 / 401(fail-closed) / 离线降级(dev) / reproduced / tampered /
//   查库(写入 backtest.audit) / 查库未命中(404) / 缺 id(422) / 限流(429)
//   环境隔离：清 SUPABASE_SERVICE_ROLE_KEY 走无凭证降级；__setTestServiceClient 注入假 client。
//   重算用 runFullBacktest + 预设 SPY_2023（无网络、确定性）——与 /submit.js 取指纹同路径，故可逐字复现。
import test from "node:test";
import assert from "node:assert/strict";
import { buildExecutableRun } from "../lib/strategyExecution.js";
import { runFullBacktest } from "../lib/marketdata.js";
import adminAuditHandler from "../pages/api/admin/audit.js";

// 与端点同路径算出「真实指纹」：buildExecutableRun 归一 params → runFullBacktest(预设) 取指纹
function realFingerprint(backtest, preset = "SPY_2023") {
  const run = buildExecutableRun(backtest);
  return runFullBacktest({ strategy: run.strategyKey, params: run.params, preset }).fingerprint;
}
// 一条可复现的 backtest jsonb（带真实指纹）
function reproducibleBacktest(preset = "SPY_2023") {
  return {
    executable: { strategyKey: "ma_cross", params: {} },
    integrityFingerprint: realFingerprint({ executable: { strategyKey: "ma_cross", params: {} } }, preset),
  };
}

// ── 测试脚手架（同 adminReview.test.mjs 模式）──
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
      return this;
    },
    json(o) {
      res.body = o;
      return this;
    },
  };
  return res;
}
const uniqIp = () => "rl-audit-" + Math.random().toString(36).slice(2);
function clearEnv() {
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
}
// 假 client：查 from().select().eq().maybeSingle() + 写 from().update().eq()
function makeFakeAuditClient({ row = null } = {}) {
  let updatePayload = null;
  return {
    _updatePayload: () => updatePayload,
    from() {
      return {
        select() {
          return {
            eq() {
              return { maybeSingle: () => Promise.resolve({ data: row, error: null }) };
            },
          };
        },
        update(payload) {
          updatePayload = payload;
          return { eq: () => Promise.resolve({ data: row, error: null }) };
        },
      };
    },
  };
}

// ── 405 ──
test("admin/audit: 非 POST → 405", async () => {
  clearEnv();
  const res = makeRes();
  await adminAuditHandler({ method: "GET", headers: {} }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.body.error, "Method Not Allowed");
});

// ── 401（fail-closed）──
test("admin/audit: 空白名单 → 401（即便有 email）", async () => {
  clearEnv();
  delete process.env.ADMIN_EMAILS;
  const res = makeRes();
  await adminAuditHandler({ method: "POST", headers: { "cf-connecting-ip": uniqIp() }, body: {}, query: { email: "admin@x.com" } }, res);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.error, "unauthorized");
});
test("admin/audit: 非白名单 email → 401", async () => {
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const res = makeRes();
  await adminAuditHandler({ method: "POST", headers: { "cf-connecting-ip": uniqIp() }, body: {}, query: { email: "stranger@z.com" } }, res);
  assert.equal(res.statusCode, 401);
});

// ── 无 Supabase 降级 ──
test("admin/audit: 无库 + 无 body.backtest → 404", async () => {
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const res = makeRes();
  await adminAuditHandler({ method: "POST", headers: { "cf-connecting-ip": uniqIp() }, body: {}, query: { email: "admin@x.com" } }, res);
  assert.equal(res.statusCode, 404);
  assert.equal(res.body.error, "not_found");
});
test("admin/audit: 无库 + 可复现 → 200 reproduced + dev:true + applied:false", async () => {
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const bt = reproducibleBacktest();
  const res = makeRes();
  await adminAuditHandler({ method: "POST", headers: { "cf-connecting-ip": uniqIp() }, body: { backtest: bt }, query: { email: "admin@x.com" } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.dev, true);
  assert.equal(res.body.applied, false, "无库不写");
  assert.equal(res.body.audit.status, "reproduced", "重算 == 存储 → 复现");
  assert.equal(res.body.auditRecord.auditor, "admin@x.com", "审计员落记录");
  assert.equal(res.body.auditRecord.engine, "sha256/v1");
  assert.equal(res.body.auditRecord.preset, "SPY_2023");
});
test("admin/audit: 无库 + 指纹不符 → 200 tampered（标记待人审，非硬卡）", async () => {
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const bt = { executable: { strategyKey: "ma_cross", params: {} }, integrityFingerprint: "b".repeat(64) };
  const res = makeRes();
  await adminAuditHandler({ method: "POST", headers: { "cf-connecting-ip": uniqIp() }, body: { backtest: bt }, query: { email: "admin@x.com" } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.audit.status, "tampered", "重算 != 存储 → 篡改标记");
  assert.equal(res.body.audit.ok, false);
});
test("admin/audit: 无库 + 无 executable → undetermined（向后兼容旧投稿）", async () => {
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const bt = { sharpe: 1.5, maxDD: 8, integrityFingerprint: "a".repeat(64) };
  const res = makeRes();
  await adminAuditHandler({ method: "POST", headers: { "cf-connecting-ip": uniqIp() }, body: { backtest: bt }, query: { email: "admin@x.com" } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.audit.status, "undetermined");
  assert.equal(res.body.audit.reason, "not_executable");
});

// ── 有 Supabase ──
test("admin/audit: 查库命中 + 可复现 → 200 + applied:true + 写 backtest.audit", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const bt = reproducibleBacktest();
  const row = { id: 7, status: "approved", strategy_name: "A", backtest: bt };
  const client = makeFakeAuditClient({ row });
  __setTestServiceClient(client);
  try {
    const res = makeRes();
    await adminAuditHandler({ method: "POST", headers: { "cf-connecting-ip": uniqIp() }, body: { id: "7" }, query: { email: "admin@x.com" } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.dev, false);
    assert.equal(res.body.applied, true, "有库写审计");
    assert.equal(res.body.audit.status, "reproduced");
    const payload = client._updatePayload();
    assert.ok(payload, "应写 update");
    assert.ok(payload.backtest && payload.backtest.audit, "审计并入 backtest jsonb");
    assert.equal(payload.backtest.audit.status, "reproduced");
    assert.equal(payload.backtest.audit.auditor, "admin@x.com");
    assert.equal(payload.backtest.executable.strategyKey, "ma_cross", "保留 backtest 其余字段");
    assert.equal(payload.backtest.integrityFingerprint, bt.integrityFingerprint, "保留原指纹");
  } finally {
    __setTestServiceClient(null);
  }
});
test("admin/audit: 查库未命中 → 404（绝不写）", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const client = makeFakeAuditClient({ row: null });
  __setTestServiceClient(client);
  try {
    const res = makeRes();
    await adminAuditHandler({ method: "POST", headers: { "cf-connecting-ip": uniqIp() }, body: { id: "999" }, query: { email: "admin@x.com" } }, res);
    assert.equal(res.statusCode, 404);
    assert.equal(res.body.error, "not_found");
    assert.equal(client._updatePayload(), null, "未命中绝不写");
  } finally {
    __setTestServiceClient(null);
  }
});
test("admin/audit: 有库 + 缺 id → 422", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const client = makeFakeAuditClient({ row: null });
  __setTestServiceClient(client);
  try {
    const res = makeRes();
    await adminAuditHandler({ method: "POST", headers: { "cf-connecting-ip": uniqIp() }, body: {}, query: { email: "admin@x.com" } }, res);
    assert.equal(res.statusCode, 422);
    assert.equal(res.body.error, "missing_fields");
  } finally {
    __setTestServiceClient(null);
  }
});
test("admin/audit: 限流 → 429（同 IP 超 10 次/分）", async () => {
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const ip = "rl-audit-" + Math.random().toString(36).slice(2); // 独立桶
  const bt = reproducibleBacktest();
  let last = null;
  for (let i = 0; i < 11; i++) {
    const res = makeRes();
    await adminAuditHandler({ method: "POST", headers: { "cf-connecting-ip": ip }, body: { backtest: bt }, query: { email: "admin@x.com" } }, res);
    last = res;
  }
  assert.equal(last.statusCode, 429, "第 11 次应被限流");
  assert.equal(typeof last.body.retryAfterMs, "number", "429 带 retryAfterMs");
});

console.log("\n  adminAudit tests passed");
