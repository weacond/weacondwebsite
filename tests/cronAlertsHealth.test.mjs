// tests/cronAlertsHealth.test.mjs — pages/api/cron/alerts/health.js 健康检查端点
//
// 覆盖（无网络：经 __setTestServiceClient 注入假 client / 不注入则走 null 降级）：
//   纯 computeAlertsHealth：全配好 → ok:true；缺关键项 → ok:false + missing + warnings；vapid 半配 → false；计数归一。
//   handler：非 GET → 405；无配置无 client → 200 ok:false + missing 全 + counts 0；
//            配 secret + header 不符 → 401；全配好 + 有 client → 200 ok:true + counts。
//   隐私：响应绝不含 VAPID 密钥 / 订阅 endpoint / 用户 PII（只断言字段形状，断言 checks.vapid 为布尔而非密钥值）。
import { test } from "node:test";
import assert from "node:assert/strict";
import handler, { computeAlertsHealth } from "../pages/api/cron/alerts/health.js";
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
  delete process.env.ALPHA_VANTAGE_API_KEY;
  delete process.env.ALERTS_TABLE;
  delete process.env.PUSH_SUBS_TABLE;
  delete process.env.ALERTS_COOLDOWN_MS;
}

// 假 service client：from(table).select("*").limit(N) → { data: Array(len), error: null }
function makeCountClient({ alerts = 0, subs = 0 } = {}) {
  return {
    from(table) {
      return {
        select() {
          return {
            limit() {
              const n = table === "price_alerts" ? alerts : subs;
              return Promise.resolve({ data: new Array(n).fill(1), error: null });
            },
          };
        },
      };
    },
  };
}

// ── 纯 computeAlertsHealth ────────────────────────────────────────────────────────
test("computeAlertsHealth: 全配好 → ok:true, missing=[], 计数归一", () => {
  const h = computeAlertsHealth({
    supabase: true,
    vapidPrivateKey: "pk",
    vapidSubject: "mailto:a@b.com",
    priceSource: "k",
    cronSecret: "s",
    alertsCount: 3,
    subscriptionsCount: 7,
  });
  assert.equal(h.ok, true);
  assert.deepEqual(h.missing, []);
  assert.deepEqual(h.counts, { alerts: 3, subscriptions: 7 });
  assert.equal(h.checks.vapid, true);
  assert.equal(h.checks.supabase, true);
  assert.equal(h.service, "alerts-cron");
});

test("computeAlertsHealth: 全缺 → ok:false + missing=[supabase,vapid,priceSource] + 4 条 warnings", () => {
  const h = computeAlertsHealth({});
  assert.equal(h.ok, false);
  assert.deepEqual(h.missing, ["supabase", "vapid", "priceSource"]);
  assert.equal(h.warnings.length, 5, "supabase/vapid/priceSource/cronSecret/cooldown 各一条");
  assert.deepEqual(h.counts, { alerts: 0, subscriptions: 0 });
});

test("computeAlertsHealth: vapid 半配（仅 key 无 subject）→ vapid 检查 false", () => {
  const h = computeAlertsHealth({ supabase: true, vapidPrivateKey: "pk", priceSource: "k", cronSecret: "s" });
  assert.equal(h.checks.vapid, false, "仅 key 无 subject 不算配好");
  assert.equal(h.ok, false);
  assert.ok(h.missing.includes("vapid"));
});

test("computeAlertsHealth: 计数归一（负数/非数字/小数 → 0；正常取整）", () => {
  assert.deepEqual(computeAlertsHealth({ alertsCount: -5, subscriptionsCount: "abc" }).counts, { alerts: 0, subscriptions: 0 });
  assert.deepEqual(computeAlertsHealth({ alertsCount: 12.9, subscriptionsCount: 0 }).counts, { alerts: 12, subscriptions: 0 });
});

test("computeAlertsHealth: 全配好 + cooldownMs>0 → checks.cooldown=true 且无 cooldown warning", () => {
  const h = computeAlertsHealth({
    supabase: true,
    vapidPrivateKey: "pk",
    vapidSubject: "mailto:a@b.com",
    priceSource: "k",
    cronSecret: "s",
    cooldownMs: 1800000,
    alertsCount: 3,
    subscriptionsCount: 7,
  });
  assert.equal(h.checks.cooldown, true, "cooldownMs>0 → cooldown 检查 true");
  assert.equal(h.ok, true);
  assert.deepEqual(h.missing, []);
  assert.ok(!h.warnings.some((w) => w.startsWith("cooldown")), "设了 cooldown → 无 cooldown warning");
});

test("computeAlertsHealth: 全配好但 cooldownMs 缺省/0 → checks.cooldown=false + 一条 warning，但 ok 仍 true（advisory 不置 ok:false）", () => {
  const h = computeAlertsHealth({
    supabase: true,
    vapidPrivateKey: "pk",
    vapidSubject: "mailto:a@b.com",
    priceSource: "k",
    cronSecret: "s",
    alertsCount: 0,
    subscriptionsCount: 0,
  });
  assert.equal(h.checks.cooldown, false, "缺省 cooldownMs → cooldown 检查 false");
  assert.equal(h.ok, true, "cooldown 是 advisory，不置 ok:false");
  assert.deepEqual(h.missing, [], "cooldown 不进 missing（仅 critical 三件进）");
  assert.equal(h.warnings.length, 1, "仅 cooldown 一条 advisory warning");
  assert.ok(h.warnings[0].startsWith("cooldown"), "advisory 指向 cooldown");
});

// ── handler ────────────────────────────────────────────────────────────────────────
test("health: 非 GET → 405", async () => {
  clearEnv();
  const res = makeRes();
  await handler({ method: "POST", headers: makeHeaders() }, res);
  assert.equal(res.statusCode, 405);
});

test("health: 无配置无 client → 200 + ok:false + missing 全 + counts 0（绝不 500）", async () => {
  clearEnv();
  __setTestServiceClient(null);
  try {
    const res = makeRes();
    await handler({ method: "GET", headers: makeHeaders() }, res);
    assert.equal(res.statusCode, 200, "无配置也恒 200（优雅降级）");
    assert.equal(res.body.ok, false);
    assert.deepEqual(res.body.missing, ["supabase", "vapid", "priceSource"]);
    assert.equal(res.body.counts.alerts, 0);
    assert.equal(res.body.counts.subscriptions, 0);
    assert.equal(res.body.checks.supabase, false);
  } finally {
    __setTestServiceClient(null);
  }
});

test("health: 配了 secret 但 header 不符 → 401", async () => {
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

test("health: 配了 secret + query ?token= 匹配（Cloudflare Cron 唯一通道，无 header）→ 200（graceful，无 client）", async () => {
  clearEnv();
  process.env.ALERTS_CRON_SECRET = "s3cr3t";
  __setTestServiceClient(null);
  try {
    const res = makeRes();
    await handler(
      { method: "GET", headers: makeHeaders(), url: "https://weacondwebsite.pages.dev/api/cron/alerts/health?token=s3cr3t" },
      res,
    );
    assert.equal(res.statusCode, 200, "?token= 匹配 → 放行（即便无 client 仍 200）");
    assert.equal(res.body.ok, false, "无配置 → ok:false（graceful）");
  } finally {
    clearEnv();
    __setTestServiceClient(null);
  }
});

test("health: 配了 secret + query ?token= 错 → 401", async () => {
  clearEnv();
  process.env.ALERTS_CRON_SECRET = "s3cr3t";
  __setTestServiceClient(null);
  try {
    const res = makeRes();
    await handler(
      { method: "GET", headers: makeHeaders(), url: "https://weacondwebsite.pages.dev/api/cron/alerts/health?token=wrong" },
      res,
    );
    assert.equal(res.statusCode, 401, "?token= 错 → 拒绝");
    assert.equal(res.body.error, "unauthorized");
  } finally {
    clearEnv();
    __setTestServiceClient(null);
  }
});

test("health: 全配好 + 有 client → 200 + ok:true + counts 来自 client", async () => {
  clearEnv();
  process.env.ALERTS_CRON_SECRET = "s3cr3t";
  process.env.VAPID_PRIVATE_KEY = "-----private-----";
  process.env.VAPID_SUBJECT = "mailto:alerts@example.com";
  process.env.ALPHA_VANTAGE_API_KEY = "av-key";
  __setTestServiceClient(makeCountClient({ alerts: 3, subs: 7 }));
  try {
    const res = makeRes();
    await handler({ method: "GET", headers: makeHeaders({ "x-cron-secret": "s3cr3t" }) }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true, "supabase+vapid+priceSource 齐 → ok");
    assert.deepEqual(res.body.missing, []);
    assert.equal(res.body.counts.alerts, 3, "计数来自注入 client");
    assert.equal(res.body.counts.subscriptions, 7);
    assert.equal(res.body.checks.supabase, true);
    assert.equal(res.body.checks.vapid, true);
    assert.equal(res.body.checks.priceSource, true);
    assert.equal(res.body.checks.cronSecret, true);
  } finally {
    clearEnv();
    __setTestServiceClient(null);
  }
});

test("health: 隐私 — 响应绝不含密钥/endpoint/PII 字段", async () => {
  clearEnv();
  process.env.VAPID_PRIVATE_KEY = "-----SECRET-PK-----";
  process.env.VAPID_SUBJECT = "mailto:alerts@example.com";
  __setTestServiceClient(makeCountClient({ alerts: 0, subs: 0 }));
  try {
    const res = makeRes();
    await handler({ method: "GET", headers: makeHeaders() }, res);
    const dumped = JSON.stringify(res.body);
    assert.ok(!dumped.includes("SECRET-PK"), "响应不含 VAPID 密钥明文");
    assert.equal(typeof res.body.checks.vapid, "boolean", "vapid 仅暴露布尔，不暴露密钥值");
    assert.ok(!("vapidPrivateKey" in res.body), "不暴露 vapidPrivateKey 字段");
    assert.ok(!("endpoint" in JSON.parse(dumped)), "不暴露订阅 endpoint");
  } finally {
    clearEnv();
    __setTestServiceClient(null);
  }
});

