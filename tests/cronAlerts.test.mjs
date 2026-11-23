// tests/cronAlerts.test.mjs — pages/api/cron/alerts.js 端点级契约（优雅降级 + 安全守卫）
//
// 覆盖（无网络：无 Supabase / 无价格源 / 无 VAPID → 全程 inert/preview，绝不 500）：
//   非 GET                  → 405
//   配了 secret 但 header 不符 → 401（安全守卫）
//   配了 secret + header 匹配  → 200 + ok
//   Bearer 形式 secret       → 200
//   无 secret + 无后端配置    → 200 + ok:true + live:false + summary.preview:true + reason=nothing_fired
// 注：无 Supabase 时 loadAlertsAndSubs 返回空集 → 无 ticker → 不取价（resolvePrices 走空分支，不触网）→
//     验证新增的 markFired/cooldown 接线不破坏既有 200 路径。节流纯逻辑另见 tests/alertDispatch.test.mjs。
import { test } from "node:test";
import assert from "node:assert/strict";
import handler from "../pages/api/cron/alerts.js";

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

// headers 同时支持 .get() 与下标访问（passesCronGuard 两种形式都试）
function makeHeaders(obj = {}) {
  const h = { ...obj };
  h.get = (k) => (Object.prototype.hasOwnProperty.call(h, k) ? h[k] : undefined);
  return h;
}

function clearEnv() {
  delete process.env.ALERTS_CRON_SECRET;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.VAPID_PRIVATE_KEY;
  delete process.env.VAPID_SUBJECT;
  delete process.env.ALERTS_COOLDOWN_MS;
}

test("cron/alerts: 非 GET → 405", async () => {
  clearEnv();
  const res = makeRes();
  await handler({ method: "POST", headers: makeHeaders() }, res);
  assert.equal(res.statusCode, 405);
});

test("cron/alerts: 配了 secret 但 header 不符 → 401", async () => {
  clearEnv();
  process.env.ALERTS_CRON_SECRET = "s3cr3t";
  try {
    const res = makeRes();
    await handler({ method: "GET", headers: makeHeaders({ "x-cron-secret": "wrong" }) }, res);
    assert.equal(res.statusCode, 401);
    assert.equal(res.body.error, "unauthorized");
  } finally {
    delete process.env.ALERTS_CRON_SECRET;
  }
});

test("cron/alerts: 配了 secret + x-cron-secret 匹配 → 200 + ok", async () => {
  clearEnv();
  process.env.ALERTS_CRON_SECRET = "s3cr3t";
  try {
    const res = makeRes();
    await handler({ method: "GET", headers: makeHeaders({ "x-cron-secret": "s3cr3t" }) }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
  } finally {
    delete process.env.ALERTS_CRON_SECRET;
  }
});

test("cron/alerts: Bearer 形式 secret 也认 → 200", async () => {
  clearEnv();
  process.env.ALERTS_CRON_SECRET = "s3cr3t";
  try {
    const res = makeRes();
    await handler({ method: "GET", headers: makeHeaders({ authorization: "Bearer s3cr3t" }) }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
  } finally {
    delete process.env.ALERTS_CRON_SECRET;
  }
});

test("cron/alerts: 无 secret + 无后端配置 → 200 + preview（inert，绝不 500；新接线不破坏 200）", async () => {
  clearEnv();
  const res = makeRes();
  await handler({ method: "GET", headers: makeHeaders() }, res);
  assert.equal(res.statusCode, 200, "无配置也恒 200（优雅降级）");
  assert.equal(res.body.ok, true);
  assert.equal(res.body.live, false, "无价格源 → live:false");
  assert.equal(res.body.summary.preview, true, "无触发/无发送器 → preview");
  assert.equal(res.body.summary.reason, "nothing_fired");
  assert.equal(res.body.summary.dispatched, 0, "无实际分发");
  assert.equal(res.body.summary.throttled, 0, "新增 throttled 字段默认为 0");
});