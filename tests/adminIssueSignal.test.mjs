// tests/adminIssueSignal.test.mjs — 信号发行端点契约守护（Phase B 发行端，波十六）
//
// 覆盖（无网络：__setTestServiceClient 注入假 client；鉴权走本地 query.email 兜底）：
//   非 GET/POST        → 405
//   ADMIN_EMAILS 空白名单 → 401（fail-closed，即便有 query email）
//   非白名单 email     → 401
//   side 非法          → 422 bad_entry（normalize 的 reason 透出）
//   发行带 outcome     → 422 outcome_not_allowed（发行永远 open，结算只由 cron 后补）
//   未配 Supabase      → 200 dev:true applied:false dryRun:true（绝不谎报成功）+ 服务端指纹
//   客户端 fingerprint/id 不采信（覆盖为服务端计算 / DB 分配）
//   insert 成功        → 200 applied:true + 载荷列 = LEDGER_ROW_COLUMNS − id（null id 剔除，
//                        防显式 NULL 撞 gen_random_uuid 默认值）
//   同指纹已存在       → 409 duplicate + existingId
//   insert 失败        → 502 db_error（绝不谎报成功）
//   GET 无库           → 200 dev:true 空账本 + summary；GET 有库 → 好行归一 + 坏行计数可见
//   issuedAt 缺省      → 服务端当前时刻（ISO）
import test from "node:test";
import assert from "node:assert/strict";
import handler from "../pages/api/admin/issue-signal.js";
import { __setTestServiceClient } from "../lib/supabase.js";
import { LEDGER_ROW_COLUMNS, rowToEntry } from "../lib/ledgerStore.js";

const FP_RE = /^[0-9a-f]{64}$/;
const UUID = "11111111-2222-3333-4444-555555555555";

const BASE = {
  symbol: "SPY",
  side: "CSP",
  issuedAt: "2026-12-01T00:00:00.000Z",
  strike: 500,
  expiry: "2026-12-19",
  entryPrice: 2.5,
  targetPrice: 1.2,
  stopPrice: 4.0,
  horizonDays: 18,
  confidence: 70,
  dataSource: "manual",
  note: "wave16 test",
};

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
const uniqIp = () => "rl-issue-" + Math.random().toString(36).slice(2);
function clearEnv() {
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.ADMIN_EMAILS;
  delete process.env.ADMIN_ISSUE_RATE_LIMIT_PER_MIN;
}
// 审核员请求（本地未配 service key → resolveEmail 走 query.email 兜底，同 adminSettle.test）
function req(method, extra = {}) {
  return { method, headers: { "cf-connecting-ip": uniqIp() }, query: { email: "admin@x.com" }, ...extra };
}

// 假 client：select("id").eq().limit() → dupRows（查重）；select("*").order().limit() → listRows；
// insert(payload) 记录载荷 → insertResult / insertThrows。
function makeIssueClient({ listRows = [], dupRows = [], insertResult = { data: [{ id: UUID }], error: null }, insertThrows = false } = {}) {
  const calls = { insert: null, eq: null };
  return {
    calls,
    client: {
      from(table) {
        assert.equal(table, "signal_ledger");
        return {
          select() {
            return {
              eq(col, val) {
                calls.eq = { col, val };
                return { limit: () => Promise.resolve({ data: dupRows, error: null }) };
              },
              order() {
                return { limit: () => Promise.resolve({ data: listRows, error: null }) };
              },
              limit: () => Promise.resolve({ data: dupRows, error: null }),
            };
          },
          insert(payload) {
            calls.insert = payload;
            if (insertThrows) return Promise.reject(new Error("insert boom"));
            return Promise.resolve(insertResult);
          },
        };
      },
    },
  };
}

// DB 行形状（PG numeric 字符串容错路径，rowToEntry 应能吃下）
const DB_ROW = {
  id: UUID,
  symbol: "SPY",
  side: "CSP",
  direction: "long",
  issued_at: "2026-12-01T00:00:00.000Z",
  strike: "500.00",
  expiry: "2026-12-19",
  entry_price: "2.50",
  target_price: "1.20",
  stop_price: "4.00",
  horizon_days: "18",
  confidence: "70",
  data_source: "manual",
  demo: false,
  note: "",
  fingerprint: "a".repeat(64),
  outcome: null,
  outcome_invalid: false,
};

// ── 守卫顺序 ──

test("issue-signal: 非 GET/POST → 405", async () => {
  clearEnv();
  const res = makeRes();
  await handler(req("DELETE"), res);
  assert.equal(res.statusCode, 405);
});

test("issue-signal: ADMIN_EMAILS 空白名单 → 401（fail-closed，即便有 email）", async () => {
  clearEnv();
  const res = makeRes();
  await handler(req("POST", { body: BASE }), res);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.error, "unauthorized");
});

test("issue-signal: 非白名单 email → 401", async () => {
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  try {
    const res = makeRes();
    await handler({ method: "POST", headers: { "cf-connecting-ip": uniqIp() }, query: { email: "stranger@z.com" }, body: BASE }, res);
    assert.equal(res.statusCode, 401);
  } finally {
    delete process.env.ADMIN_EMAILS;
  }
});

test("issue-signal: side 非法 → 422 bad_entry（normalize reason 透出）", async () => {
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  try {
    const res = makeRes();
    await handler(req("POST", { body: { ...BASE, side: "NOPE" } }), res);
    assert.equal(res.statusCode, 422);
    assert.equal(res.body.error, "bad_entry");
    assert.match(res.body.detail, /side/);
  } finally {
    delete process.env.ADMIN_EMAILS;
  }
});

test("issue-signal: 发行带 outcome → 422 outcome_not_allowed（发行永远 open）", async () => {
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  try {
    const res = makeRes();
    await handler(req("POST", { body: { ...BASE, outcome: { exitPrice: 1, resolvedBy: "target", resolvedAt: "2026-12-10" } } }), res);
    assert.equal(res.statusCode, 422);
    assert.equal(res.body.error, "outcome_not_allowed");
  } finally {
    delete process.env.ADMIN_EMAILS;
  }
});

// ── 降级与落库 ──

test("issue-signal: 未配 Supabase → 200 dev:true applied:false（绝不谎报成功）+ 服务端指纹 + round-trip", async () => {
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  try {
    const res = makeRes();
    await handler(req("POST", { body: BASE }), res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.dev, true);
    assert.equal(res.body.applied, false);
    assert.equal(res.body.dryRun, true);
    assert.match(res.body.fingerprint, FP_RE);
    // 行列集合 = LEDGER_ROW_COLUMNS（不缺一列不多一列）；round-trip 保真
    assert.deepEqual(Object.keys(res.body.row).sort(), [...LEDGER_ROW_COLUMNS].sort());
    const rt = rowToEntry(res.body.row);
    assert.equal(rt.ok, true);
    assert.equal(rt.entry.symbol, "SPY");
    assert.equal(rt.entry.side, "CSP");
    assert.equal(rt.entry.fingerprint, res.body.fingerprint);
    assert.equal(rt.entry.outcome, null); // 发行永远 open
  } finally {
    delete process.env.ADMIN_EMAILS;
  }
});

test("issue-signal: 客户端 fingerprint/id 不采信（指纹服务端算、id 交 DB 分配）", async () => {
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  try {
    const res = makeRes();
    await handler(req("POST", { body: { ...BASE, fingerprint: "b".repeat(64), id: UUID } }), res);
    assert.equal(res.statusCode, 200);
    assert.match(res.body.fingerprint, FP_RE);
    assert.notEqual(res.body.fingerprint, "b".repeat(64), "客户端指纹必须被覆盖");
    assert.equal(res.body.row.id, null, "客户端 id 必须被忽略（DB 分配）");
  } finally {
    delete process.env.ADMIN_EMAILS;
  }
});

test("issue-signal: insert 成功 → 200 applied:true + 载荷列 = LEDGER_ROW_COLUMNS − id（null id 剔除）", async () => {
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const fake = makeIssueClient({ dupRows: [], insertResult: { data: [{ id: UUID }], error: null } });
  __setTestServiceClient(fake.client);
  try {
    const res = makeRes();
    await handler(req("POST", { body: BASE }), res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.applied, true);
    assert.equal(res.body.id, UUID);
    assert.equal(res.body.reviewer, "admin@x.com");
    const payload = fake.calls.insert;
    assert.ok(payload, "insert 载荷必须被记录");
    assert.equal(payload.id, undefined, "null id 必须剔除（防显式 NULL 撞主键默认值）");
    assert.deepEqual(Object.keys(payload).sort(), [...LEDGER_ROW_COLUMNS].filter((c) => c !== "id").sort());
    assert.equal(payload.fingerprint, res.body.fingerprint);
    assert.equal(payload.outcome, null);
    assert.deepEqual(fake.calls.eq, { col: "fingerprint", val: res.body.fingerprint }, "查重按指纹");
  } finally {
    __setTestServiceClient(null);
    delete process.env.ADMIN_EMAILS;
  }
});

test("issue-signal: 同指纹已存在 → 409 duplicate + existingId（拦截误重发）", async () => {
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const fake = makeIssueClient({ dupRows: [{ id: UUID }] });
  __setTestServiceClient(fake.client);
  try {
    const res = makeRes();
    await handler(req("POST", { body: BASE }), res);
    assert.equal(res.statusCode, 409);
    assert.equal(res.body.error, "duplicate");
    assert.equal(res.body.existingId, UUID);
    assert.equal(fake.calls.insert, null, "409 后绝不再 insert");
  } finally {
    __setTestServiceClient(null);
    delete process.env.ADMIN_EMAILS;
  }
});

test("issue-signal: insert 失败 → 502 db_error（绝不谎报成功）", async () => {
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const fake = makeIssueClient({ dupRows: [], insertResult: { data: null, error: { message: "constraint" } } });
  __setTestServiceClient(fake.client);
  try {
    const res = makeRes();
    await handler(req("POST", { body: BASE }), res);
    assert.equal(res.statusCode, 502);
    assert.equal(res.body.error, "db_error");
    assert.equal(res.body.applied, undefined, "失败响应绝不带 applied:true");
  } finally {
    __setTestServiceClient(null);
    delete process.env.ADMIN_EMAILS;
  }
});

test("issue-signal: insert 抛异常 → 502（诚实降级路径同款）", async () => {
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const fake = makeIssueClient({ dupRows: [], insertThrows: true });
  __setTestServiceClient(fake.client);
  try {
    const res = makeRes();
    await handler(req("POST", { body: BASE }), res);
    assert.equal(res.statusCode, 502);
    assert.equal(res.body.error, "db_error");
  } finally {
    __setTestServiceClient(null);
    delete process.env.ADMIN_EMAILS;
  }
});

// ── GET 列表 ──

test("issue-signal: GET 无 client → 200 dev:true 空账本 + summary 在（诚实降级）", async () => {
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  try {
    const res = makeRes();
    await handler(req("GET"), res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.dev, true);
    assert.equal(res.body.count, 0);
    assert.deepEqual(res.body.entries, []);
    assert.ok(res.body.summary && typeof res.body.summary === "object", "summary 恒在（零值也要形状完整）");
  } finally {
    delete process.env.ADMIN_EMAILS;
  }
});

test("issue-signal: GET 有 client → 好行归一 + 坏行计数可见（数据质量诚实）", async () => {
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const badRow = { ...DB_ROW, id: "22222222-3333-4444-5555-666666666666", symbol: "" }; // 缺 symbol → 坏行
  const fake = makeIssueClient({ listRows: [DB_ROW, badRow] });
  __setTestServiceClient(fake.client);
  try {
    const res = makeRes();
    await handler(req("GET"), res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.dev, false);
    assert.equal(res.body.count, 1);
    assert.equal(res.body.invalidRows, 1);
    assert.equal(res.body.entries[0].symbol, "SPY");
    assert.equal(res.body.entries[0].fingerprint, "a".repeat(64));
    assert.equal(res.body.entries[0].outcome, null);
    assert.ok(res.body.summary && typeof res.body.summary === "object");
  } finally {
    __setTestServiceClient(null);
    delete process.env.ADMIN_EMAILS;
  }
});

test("issue-signal: issuedAt 缺省 → 服务端当前时刻（ISO，客户端伪造时间戳无入口）", async () => {
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  try {
    const { issuedAt, ...noDate } = BASE;
    const res = makeRes();
    await handler(req("POST", { body: noDate }), res);
    assert.equal(res.statusCode, 200);
    assert.match(res.body.row.issued_at, /^\d{4}-\d{2}-\d{2}T/, "缺省 issuedAt = 服务端 ISO 时刻");
  } finally {
    delete process.env.ADMIN_EMAILS;
  }
});