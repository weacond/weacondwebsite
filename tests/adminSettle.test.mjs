// tests/adminSettle.test.mjs — 结算后台（§8 分润月结 T+30）契约守护
//
// 覆盖：
//   pages/api/admin/settle.js：405 / 401(fail-closed) /
//     GET(无库空 + 有库含台账 + ?cycle= 过滤) /
//     POST(非法周期 422 / 默认 dry-run 不写 / commit 落库 upsert / upsert 失败 502)
//   设计：dry-run 默认、opt-in commit、守恒、FK 落库；fail-closed 鉴权。
import test from "node:test";
import assert from "node:assert/strict";
import adminSettleHandler from "../pages/api/admin/settle.js";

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
      return res;
    },
    json(o) {
      res.body = o;
      return this;
    },
  };
  return res;
}
const uniqIp = () => "rl-settle-" + Math.random().toString(36).slice(2);
function clearEnv() {
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.ADMIN_EMAILS;
}

// 假 client：按表名路由；select 支持 eq/gte/lte/order/limit；upsert 记录 payload+opts。
//   strategy_revenue_ledger → GET 列表 / POST commit；strategy_sales → feed 聚合查询。
function makeFakeSettleClient({ ledgerRows = [], salesRows = [], upsertError = null } = {}) {
  let upsertPayload = null;
  let upsertOpts = null;
  const chain = (rows) => {
    const makeLimit = () => Promise.resolve({ data: rows, error: null });
    const makeOrder = () => ({ eq: makeEq, gte: makeGte, lte: makeLte, limit: makeLimit });
    const makeLte = () => ({ eq: makeEq, gte: makeGte, limit: makeLimit });
    const makeGte = () => ({ eq: makeEq, lte: makeLte, limit: makeLimit });
    const makeEq = () => ({ gte: makeGte, lte: makeLte, order: makeOrder, limit: makeLimit });
    return { eq: makeEq, gte: makeGte, lte: makeLte, order: makeOrder, limit: makeLimit };
  };
  return {
    _upsertPayload: () => upsertPayload,
    _upsertOpts: () => upsertOpts,
    from(table) {
      const rows = table === "strategy_sales" ? salesRows : ledgerRows;
      return {
        select: () => chain(rows),
        upsert(payload, opts) {
          upsertPayload = payload;
          upsertOpts = opts;
          return Promise.resolve({ data: null, error: upsertError });
        },
      };
    },
  };
}

// ── 405 ──
test("admin/settle: 非 GET/POST → 405", async () => {
  clearEnv();
  const res = makeRes();
  await adminSettleHandler({ method: "DELETE", headers: {} }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.body.error, "Method Not Allowed");
});

// ── 401（fail-closed）──
test("admin/settle: 空白名单 → 401（即便有 email）", async () => {
  clearEnv();
  const res = makeRes();
  await adminSettleHandler(
    { method: "GET", headers: { "cf-connecting-ip": uniqIp() }, query: { email: "admin@x.com" } },
    res
  );
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.error, "unauthorized");
});
test("admin/settle: 非白名单 email → 401", async () => {
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const res = makeRes();
  await adminSettleHandler(
    { method: "GET", headers: { "cf-connecting-ip": uniqIp() }, query: { email: "stranger@z.com" } },
    res
  );
  assert.equal(res.statusCode, 401);
});

// ── GET ──
test("admin/settle: 审核员 + 无 Supabase → 200 空台账 + dev:true", async () => {
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const res = makeRes();
  await adminSettleHandler(
    { method: "GET", headers: { "cf-connecting-ip": uniqIp() }, query: { email: "admin@x.com" } },
    res
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.count, 0);
  assert.deepEqual(res.body.ledger, []);
  assert.equal(res.body.dev, true);
});
test("admin/settle: GET 有 client + ?cycle= 过滤 → 200 + 台账 + dev:false", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const ledger = [
    { strategy_id: "s1", cycle: "2026-11", gross_cents: 10000, platform_cents: 5000, creator_cents: 3000, promoter_cents: 2000, settlement_status: "pending" },
  ];
  __setTestServiceClient(makeFakeSettleClient({ ledgerRows: ledger }));
  try {
    const res = makeRes();
    await adminSettleHandler(
      {
        method: "GET",
        headers: { "cf-connecting-ip": uniqIp() },
        query: { email: "admin@x.com" },
        url: "http://localhost/api/admin/settle?cycle=2026-11",
      },
      res
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.dev, false);
    assert.equal(res.body.count, 1);
    assert.equal(res.body.ledger[0].strategy_id, "s1");
    assert.equal(res.body.cycle, "2026-11");
  } finally {
    __setTestServiceClient(null);
  }
});

// ── POST ──
test("admin/settle: POST 非法周期 → 422", async () => {
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const res = makeRes();
  await adminSettleHandler(
    {
      method: "POST",
      headers: { "cf-connecting-ip": uniqIp() },
      body: { cycle: "not-a-cycle", items: [] },
      query: { email: "admin@x.com" },
    },
    res
  );
  assert.equal(res.statusCode, 422);
  assert.equal(res.body.error, "bad_cycle");
});
test("admin/settle: POST 无 Supabase + commit:true → 200 dry-run + dev:true + applied:false（不写）", async () => {
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const res = makeRes();
  await adminSettleHandler(
    {
      method: "POST",
      headers: { "cf-connecting-ip": uniqIp() },
      body: { cycle: "2026-11", items: [{ strategyId: "s1", grossCents: 10000 }], commit: true },
      query: { email: "admin@x.com" },
    },
    res
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.dev, true);
  assert.equal(res.body.applied, false);
  assert.equal(res.body.count, 1);
  // 守恒：gross === p+c+promo
  const row = res.body.rows[0];
  assert.equal(row.gross_cents, row.platform_cents + row.creator_cents + row.promoter_cents);
});
test("admin/settle: POST 默认不 commit（即便有 client）→ dry-run 不写库", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const client = makeFakeSettleClient({ ledgerRows: [] });
  __setTestServiceClient(client);
  try {
    const res = makeRes();
    await adminSettleHandler(
      {
        method: "POST",
        headers: { "cf-connecting-ip": uniqIp() },
        body: { cycle: "2026-11", items: [{ strategyId: "s1", grossCents: 8000 }] },
        query: { email: "admin@x.com" },
      },
      res
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.dev, false);
    assert.equal(res.body.applied, false);
    assert.equal(res.body.dryRun, true);
    assert.equal(client._upsertPayload(), null, "未 commit 绝不写库");
  } finally {
    __setTestServiceClient(null);
  }
});
test("admin/settle: POST commit:true + 有 client + 合法 items → 200 + applied + upsert 写 ledger", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const client = makeFakeSettleClient({ ledgerRows: [] });
  __setTestServiceClient(client);
  try {
    const res = makeRes();
    await adminSettleHandler(
      {
        method: "POST",
        headers: { "cf-connecting-ip": uniqIp() },
        body: {
          cycle: "2026-11",
          items: [
            { strategyId: "s1", grossCents: 10000 },
            { strategyId: "s2", grossCents: 3001, salesTier: 200 },
          ],
          commit: true,
        },
        query: { email: "admin@x.com" },
      },
      res
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.applied, true);
    assert.equal(res.body.dryRun, false);
    assert.equal(res.body.count, 2);
    assert.equal(res.body.conserved, true);
    assert.equal(res.body.reviewer, "admin@x.com");
    const payload = client._upsertPayload();
    assert.ok(Array.isArray(payload), "应 upsert 数组");
    assert.equal(payload.length, 2);
    assert.equal(payload[0].strategy_id, "s1");
    assert.equal(payload[0].settlement_status, "pending");
    assert.ok(payload[0].settlement_due_at, "应有到期时间");
    assert.equal(payload[0].gross_cents, 10000);
    // onConflict 幂等
    assert.ok(client._upsertOpts(), "应带 upsert 选项");
    assert.ok(String(client._upsertOpts().onConflict).includes("strategy_id"));
  } finally {
    __setTestServiceClient(null);
  }
});
test("admin/settle: POST commit:true + upsert 报错 → 502（不谎报成功）", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const client = makeFakeSettleClient({ ledgerRows: [], upsertError: { message: "FK violation" } });
  __setTestServiceClient(client);
  try {
    const res = makeRes();
    await adminSettleHandler(
      {
        method: "POST",
        headers: { "cf-connecting-ip": uniqIp() },
        body: { cycle: "2026-11", items: [{ strategyId: "bad-uuid", grossCents: 1000 }], commit: true },
        query: { email: "admin@x.com" },
      },
      res
    );
    assert.equal(res.statusCode, 502);
    assert.equal(res.body.error, "db_error");
  } finally {
    __setTestServiceClient(null);
  }
});
test("admin/settle: POST 无 items + 有 client → feed 自动派生（source=feed）+ 落库", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  // 2026-11 策略 s1 的 2 笔销售（30000 美分）；feed 应聚合成 1 行 items
  const client = makeFakeSettleClient({
    ledgerRows: [],
    salesRows: [
      { strategy_id: "s1", amount_cents: 20000, sale_type: "one_time", created_at: "2026-11-03T00:00:00Z" },
      { strategy_id: "s1", amount_cents: 10000, sale_type: "one_time", created_at: "2026-11-12T00:00:00Z" },
    ],
  });
  __setTestServiceClient(client);
  try {
    const res = makeRes();
    await adminSettleHandler(
      {
        method: "POST",
        headers: { "cf-connecting-ip": uniqIp() },
        body: { cycle: "2026-11", commit: true }, // 无 items → 走 feed
        query: { email: "admin@x.com" },
      },
      res
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.source, "feed");
    assert.equal(res.body.applied, true);
    assert.equal(res.body.count, 1); // 2 笔聚合为 1 策略
    assert.equal(res.body.rows[0].gross_cents, 30000); // 20000 + 10000
    // 落库 payload 来自 feed
    assert.equal(client._upsertPayload().length, 1);
    assert.equal(client._upsertPayload()[0].gross_cents, 30000);
  } finally {
    __setTestServiceClient(null);
  }
});
test("admin/settle: POST 显式 items 优先于 feed（source=manual）", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const client = makeFakeSettleClient({
    ledgerRows: [],
    salesRows: [
      { strategy_id: "s1", amount_cents: 9999, sale_type: "one_time", created_at: "2026-11-01T00:00:00Z" },
    ],
  });
  __setTestServiceClient(client);
  try {
    const res = makeRes();
    await adminSettleHandler(
      {
        method: "POST",
        headers: { "cf-connecting-ip": uniqIp() },
        body: { cycle: "2026-11", items: [{ strategyId: "s1", grossCents: 1000 }], commit: false },
        query: { email: "admin@x.com" },
      },
      res
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.source, "manual"); // 显式 items 不走 feed
    assert.equal(res.body.rows[0].gross_cents, 1000); // 1000 非 9999
  } finally {
    __setTestServiceClient(null);
  }
});

