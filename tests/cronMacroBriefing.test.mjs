// tests/cronMacroBriefing.test.mjs — pages/api/cron/macro-briefing.js 端点级契约（优雅降级 + 安全守卫）
//
// 覆盖（无网络：无 Supabase / 无数据 key / 无 VAPID → 全程 inert，绝不 500）：
//   非 GET → 405；配 secret 不符 → 401；匹配（header/Bearer/?token=）→ 200
//   无后端 → 200 + live:false + reason=no_subscribers（**不触网**：无订阅者直接短路）
//   有订阅但无数据 key → insufficient_live_data（诚实闸门，绝不发演示简报）
//   loadPushSubscriptions / deleteExpiredPushSubscriptions helper 契约

import { test } from "node:test";
import assert from "node:assert/strict";
import handler, { loadPushSubscriptions, deleteExpiredPushSubscriptions } from "../pages/api/cron/macro-briefing.js";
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

function makeHeaders(obj = {}) {
  const h = { ...obj };
  h.get = (k) => (Object.prototype.hasOwnProperty.call(h, k) ? h[k] : undefined);
  return h;
}

function clearEnv() {
  delete process.env.MACRO_BRIEFING_CRON_SECRET;
  delete process.env.ALERTS_CRON_SECRET;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.VAPID_PRIVATE_KEY;
  delete process.env.VAPID_SUBJECT;
  delete process.env.FREDSERIESKEY;
  delete process.env.ALPHA_VANTAGE_API_KEY;
  delete process.env.MACRO_BRIEFING_LANG;
  delete process.env.MACRO_BRIEFING_MIN_LIVE_FACTORS;
  delete process.env.PUSH_SUBS_TABLE;
}

test("cron/macro-briefing: 非 GET → 405", async () => {
  clearEnv();
  const res = makeRes();
  await handler({ method: "POST", headers: makeHeaders() }, res);
  assert.equal(res.statusCode, 405);
});

test("cron/macro-briefing: 配了 secret 但 header 不符 → 401", async () => {
  clearEnv();
  process.env.MACRO_BRIEFING_CRON_SECRET = "s3cr3t";
  try {
    const res = makeRes();
    await handler({ method: "GET", headers: makeHeaders({ "x-cron-secret": "wrong" }) }, res);
    assert.equal(res.statusCode, 401);
    assert.equal(res.body.error, "unauthorized");
  } finally {
    delete process.env.MACRO_BRIEFING_CRON_SECRET;
  }
});

test("cron/macro-briefing: 配了 secret + x-cron-secret 匹配 → 200 + ok", async () => {
  clearEnv();
  process.env.MACRO_BRIEFING_CRON_SECRET = "s3cr3t";
  try {
    const res = makeRes();
    await handler({ method: "GET", headers: makeHeaders({ "x-cron-secret": "s3cr3t" }) }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
  } finally {
    delete process.env.MACRO_BRIEFING_CRON_SECRET;
  }
});

test("cron/macro-briefing: 回退认 ALERTS_CRON_SECRET + query ?token= → 200", async () => {
  clearEnv();
  process.env.ALERTS_CRON_SECRET = "shared";
  try {
    const res = makeRes();
    await handler(
      { method: "GET", headers: makeHeaders(), url: "https://weacondwebsite.pages.dev/api/cron/macro-briefing?token=shared" },
      res,
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
  } finally {
    delete process.env.ALERTS_CRON_SECRET;
  }
});

test("cron/macro-briefing: query ?token= 错 → 401", async () => {
  clearEnv();
  process.env.MACRO_BRIEFING_CRON_SECRET = "s3cr3t";
  try {
    const res = makeRes();
    await handler(
      { method: "GET", headers: makeHeaders(), url: "https://weacondwebsite.pages.dev/api/cron/macro-briefing?token=wrong" },
      res,
    );
    assert.equal(res.statusCode, 401);
  } finally {
    delete process.env.MACRO_BRIEFING_CRON_SECRET;
  }
});

test("cron/macro-briefing: 无后端配置 → 200 + preview + no_subscribers（不触网；绝不 500）", async () => {
  clearEnv();
  const res = makeRes();
  await handler({ method: "GET", headers: makeHeaders() }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.live, false);
  assert.equal(res.body.briefing, null);
  assert.equal(res.body.summary.preview, true);
  assert.equal(res.body.summary.reason, "no_subscribers");
  assert.ok(typeof res.body.note === "string" && res.body.note.includes("MACRO_BRIEFING_CRON_SECRET"));
});

// ── 有订阅但无数据 key → 诚实闸门 insufficient_live_data（不触网：两源 key 皆空 → 采集层零请求）──
// 假 client 模拟 PostgREST builder：select("*") 直接可 await → { data }
function makeSubsClient(subs) {
  return {
    from() {
      return {
        select() {
          return Promise.resolve({ data: subs });
        },
      };
    },
  };
}

test("cron/macro-briefing: 有订阅 + 无数据 key → insufficient_live_data（绝不发演示简报）", async () => {
  clearEnv();
  __setTestServiceClient(makeSubsClient([{ id: 1, endpoint: "https://push.example/p" }]));
  try {
    const res = makeRes();
    await handler({ method: "GET", headers: makeHeaders() }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.live, true);
    assert.equal(res.body.summary.reason, "insufficient_live_data");
    assert.equal(res.body.summary.subscribers, 1);
    assert.equal(res.body.summary.delivered, 0);
    // 诚实：briefing 投影存在（liveCount 0 / partial），但绝不推送
    assert.equal(res.body.briefing.liveCount, 0);
    assert.equal(res.body.briefing.dataStatus, "partial");
  } finally {
    __setTestServiceClient(null);
  }
});

// ── loadPushSubscriptions / deleteExpiredPushSubscriptions helper 契约 ────────────────
test("loadPushSubscriptions: 无 client → []；select 出错 → []；正常 → data 数组", async () => {
  assert.deepEqual(await loadPushSubscriptions(null, "push_subscriptions"), []);
  assert.deepEqual(
    await loadPushSubscriptions({ from: () => ({ select: () => Promise.resolve({ error: { message: "x" } }) }) }, "push_subscriptions"),
    [],
  );
  const subs = [{ id: 1 }];
  assert.deepEqual(
    await loadPushSubscriptions({ from: () => ({ select: () => Promise.resolve({ data: subs }) }) }, "push_subscriptions"),
    subs,
  );
});

test("deleteExpiredPushSubscriptions: 按 id 优先 / endpoint 回退逐条删（null/空跳过）；无 client 静默", async () => {
  const record = [];
  const fake = {
    from: () => ({
      delete: () => ({
        eq(col, val) {
          record.push({ [col]: val });
          return Promise.resolve({ [col]: val });
        },
      }),
    }),
  };
  __setTestServiceClient(fake);
  try {
    await deleteExpiredPushSubscriptions([{ id: "s-1" }, { endpoint: "https://p/3" }, null, {}], "push_subscriptions");
    assert.equal(record.length, 2);
    assert.deepEqual(record[0], { id: "s-1" });
    assert.deepEqual(record[1], { endpoint: "https://p/3" });
  } finally {
    __setTestServiceClient(null);
  }
  await deleteExpiredPushSubscriptions([{ id: "x" }], "push_subscriptions"); // 无 client → 不抛即通过
});