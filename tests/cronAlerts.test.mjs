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
import handler, { deleteExpiredSubscriptions } from "../pages/api/cron/alerts.js";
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

test("cron/alerts: query ?token= 也认（Cloudflare Cron 唯一通道，无 header）→ 200", async () => {
  clearEnv();
  process.env.ALERTS_CRON_SECRET = "s3cr3t";
  try {
    const res = makeRes();
    await handler(
      { method: "GET", headers: makeHeaders(), url: "https://weacondwebsite.pages.dev/api/cron/alerts?token=s3cr3t" },
      res,
    );
    assert.equal(res.statusCode, 200, "?token= 匹配 → 放行");
    assert.equal(res.body.ok, true);
  } finally {
    delete process.env.ALERTS_CRON_SECRET;
  }
});

test("cron/alerts: query ?token= 错 → 401", async () => {
  clearEnv();
  process.env.ALERTS_CRON_SECRET = "s3cr3t";
  try {
    const res = makeRes();
    await handler(
      { method: "GET", headers: makeHeaders(), url: "https://weacondwebsite.pages.dev/api/cron/alerts?token=wrong" },
      res,
    );
    assert.equal(res.statusCode, 401, "?token= 错 → 拒绝");
    assert.equal(res.body.error, "unauthorized");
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

// ── 410 死订阅清理（deleteExpiredSubscriptions，best-effort 逐条删）───────────────────
// 注入假 service client 记录 delete 调用；生产恒无注入 → getSupabaseServiceClient 走原逻辑（零改变）。
function makeFakeClient(record) {
  return {
    from() {
      return {
        delete() {
          return {
            eq(col, val) {
              record.push({ [col]: val });
              return Promise.resolve({ [col]: val });
            },
          };
        },
      };
    },
  };
}

test("deleteExpiredSubscriptions: 有 client → 按 id 优先 / endpoint 回退逐条删（null/空跳过）", async () => {
  const record = [];
  __setTestServiceClient(makeFakeClient(record));
  try {
    await deleteExpiredSubscriptions([{ id: "sub-1" }, { endpoint: "https://p/3" }, null, {}], "push_subscriptions");
    assert.equal(record.length, 2, "仅 sub-1(id) + p/3(endpoint)；null / {} 跳过");
    assert.deepEqual(record[0], { id: "sub-1" }, "有 id 优先按 id 删");
    assert.deepEqual(record[1], { endpoint: "https://p/3" }, "无 id 回退按 endpoint 删");
  } finally {
    __setTestServiceClient(null);
  }
});

test("deleteExpiredSubscriptions: 无 client → 静默跳过（绝不抛）", async () => {
  __setTestServiceClient(null);
  await deleteExpiredSubscriptions([{ id: "x" }], "push_subscriptions"); // 不抛即通过
});

test("deleteExpiredSubscriptions: 空列表 / null → 不触达 client（绝不抛）", async () => {
  const record = [];
  __setTestServiceClient(makeFakeClient(record));
  try {
    await deleteExpiredSubscriptions([], "push_subscriptions");
    await deleteExpiredSubscriptions(null, "push_subscriptions");
    assert.equal(record.length, 0, "无死订阅 → 一条都不删");
  } finally {
    __setTestServiceClient(null);
  }
});