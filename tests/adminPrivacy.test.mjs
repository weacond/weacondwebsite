// tests/adminPrivacy.test.mjs — 数据主体请求（DSR）审核台端点契约守护
//
// 覆盖 pages/api/admin/privacy.js：
//   405 / 401(fail-closed) / GET(无库空+dev、有库映射脱敏+状态过滤) /
//   POST(缺字段/DSR 不存在/非法转移/合法落库/无库 dev) / 鉴权 fail-closed。
// 环境隔离：清 SUPABASE_SERVICE_ROLE_KEY 走无凭证降级；resolveEmail 回退 query.email。
import test from "node:test";
import assert from "node:assert/strict";
import adminPrivacyHandler from "../pages/api/admin/privacy.js";

// ── 测试夹具（同 adminReview.test.mjs 模式：toEdge 镜像到 res.headers）──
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
const uniqIp = () => "rl-privacy-" + Math.random().toString(36).slice(2);
function clearEnv() {
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.ADMIN_EMAILS;
}
// 假 client：GET from().select().order().limit() + POST 读 from().select().eq().limit() + 写 from().update().eq()
function makeFakePrivacyClient({ rows = [], currentStatus = null } = {}) {
  let updatePayload = null;
  let insertPayload = null;
  return {
    _updatePayload: () => updatePayload,
    _insertPayload: () => insertPayload,
    from() {
      return {
        select() {
          return {
            order() {
              return { limit: () => Promise.resolve({ data: rows, error: null }) };
            },
            eq() {
              return {
                limit: () =>
                  Promise.resolve({
                    data: currentStatus ? [{ status: currentStatus }] : [],
                    error: null,
                  }),
              };
            },
          };
        },
        update(payload) {
          updatePayload = payload;
          return { eq: () => Promise.resolve({ data: null, error: null }) };
        },
        insert(payload) {
          insertPayload = payload;
          return Promise.resolve({ data: null, error: null });
        },
      };
    },
  };
}

// ── 405 ──
test("admin/privacy: 非 GET/POST → 405", async () => {
  clearEnv();
  const res = makeRes();
  await adminPrivacyHandler({ method: "DELETE", headers: {} }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.body.error, "Method Not Allowed");
});

// ── 401（fail-closed）──
test("admin/privacy: 空白名单 → 401（即便有 email）", async () => {
  clearEnv();
  const res = makeRes();
  await adminPrivacyHandler(
    { method: "GET", headers: { "cf-connecting-ip": uniqIp() }, query: { email: "admin@x.com" } },
    res
  );
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.error, "unauthorized");
});
test("admin/privacy: 非白名单 email → 401", async () => {
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const res = makeRes();
  await adminPrivacyHandler(
    { method: "GET", headers: { "cf-connecting-ip": uniqIp() }, query: { email: "stranger@z.com" } },
    res
  );
  assert.equal(res.statusCode, 401);
});

// ── GET ──
test("admin/privacy: 审核员 + 无 Supabase → 200 空列表 + dev:true", async () => {
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const res = makeRes();
  await adminPrivacyHandler(
    { method: "GET", headers: { "cf-connecting-ip": uniqIp() }, query: { email: "admin@x.com" } },
    res
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.dev, true);
  assert.deepEqual(res.body.items, []);
});
test("admin/privacy: GET 有 client → 200 + 映射脱敏 email + 状态过滤 + dev:false", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const rows = [
    { id: "r1", type: "access", email: "alice@x.com", status: "open", source: "api", created_at: "2026-01-02", message: "m1" },
    { id: "r2", type: "delete", email: "bob@y.com", status: "resolved", created_at: "2026-01-03" },
  ];
  __setTestServiceClient(makeFakePrivacyClient({ rows }));
  try {
    const res = makeRes();
    await adminPrivacyHandler(
      {
        method: "GET",
        headers: { "cf-connecting-ip": uniqIp() },
        query: { email: "admin@x.com" },
        url: "http://localhost/api/admin/privacy", // 默认 status=open 过滤
      },
      res
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.dev, false);
    assert.equal(res.body.items.length, 1);
    assert.equal(res.body.items[0].id, "r1");
    assert.equal(res.body.items[0].email, "a***@x.com"); // 默认脱敏
    assert.equal(res.headers["Cache-Control"], "no-store");
    assert.equal(res.headers["Robots"], "noindex, nofollow");
  } finally {
    __setTestServiceClient(null);
  }
});

// ── POST ──
test("admin/privacy: POST 缺字段 → 422", async () => {
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const res = makeRes();
  await adminPrivacyHandler(
    { method: "POST", headers: { "cf-connecting-ip": uniqIp() }, body: { to: "resolved" }, query: { email: "admin@x.com" } },
    res
  );
  assert.equal(res.statusCode, 422);
  assert.equal(res.body.error, "missing_fields");
});
test("admin/privacy: POST DSR 不存在 → 404（绝不写）", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  __setTestServiceClient(makeFakePrivacyClient({ currentStatus: null })); // 查不到
  try {
    const res = makeRes();
    await adminPrivacyHandler(
      {
        method: "POST",
        headers: { "cf-connecting-ip": uniqIp() },
        body: { id: "nope", to: "resolved" },
        query: { email: "admin@x.com" },
      },
      res
    );
    assert.equal(res.statusCode, 404);
    assert.equal(res.body.error, "not_found");
  } finally {
    __setTestServiceClient(null);
  }
});
test("admin/privacy: POST 非法转移(resolved→open) → 422 illegal_transition", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  __setTestServiceClient(makeFakePrivacyClient({ currentStatus: "resolved" }));
  try {
    const res = makeRes();
    await adminPrivacyHandler(
      {
        method: "POST",
        headers: { "cf-connecting-ip": uniqIp() },
        body: { id: "r1", to: "open" },
        query: { email: "admin@x.com" },
      },
      res
    );
    assert.equal(res.statusCode, 422);
    assert.equal(res.body.error, "illegal_transition");
  } finally {
    __setTestServiceClient(null);
  }
});
test("admin/privacy: POST 合法(open→resolved) → 200 落库 + handler/handled_at", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const client = makeFakePrivacyClient({ currentStatus: "open" });
  __setTestServiceClient(client);
  try {
    const res = makeRes();
    await adminPrivacyHandler(
      {
        method: "POST",
        headers: { "cf-connecting-ip": uniqIp() },
        body: { id: "r1", to: "resolved", note: "已处理" },
        query: { email: "admin@x.com" },
      },
      res
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.applied, true);
    assert.equal(res.body.from, "open");
    assert.equal(res.body.to, "resolved");
    assert.equal(res.body.handler, "admin@x.com");
    const p = client._updatePayload();
    assert.equal(p.status, "resolved");
    assert.equal(p.handler_email, "admin@x.com");
    assert.equal(p.resolution_note, "已处理");
    assert.ok(p.handled_at); // resolved 必带 handled_at
  } finally {
    __setTestServiceClient(null);
  }
});
test("admin/privacy: POST 无库 → 200 dev:true + applied:false（转移合法但不落库）", async () => {
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const res = makeRes();
  await adminPrivacyHandler(
    {
      method: "POST",
      headers: { "cf-connecting-ip": uniqIp() },
      body: { id: "r1", to: "resolved" },
      query: { email: "admin@x.com" },
    },
    res
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.dev, true);
  assert.equal(res.body.applied, false);
  assert.equal(res.body.to, "resolved");
});
