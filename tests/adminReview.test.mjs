// tests/adminReview.test.mjs — 审核后台（§8 状态流转）契约守护
//
// 覆盖：
//   lib/adminAuth.js：isReviewer / parseAdminEmails（白名单、大小写不敏感、fail-closed）
//   lib/marketplace.js：listSubmissionsForReview（admin 特权：见 creator_email + 审核上下文）+ allowedTransitions
//   pages/api/admin/review.js：405 / 401(fail-closed) / GET(空+有client+状态过滤) / POST(缺字段/非法/不存在/合法/无库)
//   环境隔离：清 SUPABASE_SERVICE_ROLE_KEY 走无凭证降级；resolveEmail 回退 query.email。
import test from "node:test";
import assert from "node:assert/strict";
import { isReviewer, parseAdminEmails } from "../lib/adminAuth.js";
import {
  listSubmissionsForReview,
  allowedTransitions,
} from "../lib/marketplace.js";
import adminReviewHandler from "../pages/api/admin/review.js";

// ── lib/adminAuth.js ──
test("isReviewer：白名单命中（大小写/空白不敏感）", () => {
  assert.equal(isReviewer("Admin@X.com", "admin@x.com, bob@y.com"), true);
  assert.equal(isReviewer("  bob@y.com ", "admin@x.com,bob@y.com"), true);
});
test("isReviewer：非白名单 / 空名单 / 非字符串 → false（fail-closed）", () => {
  assert.equal(isReviewer("stranger@z.com", "admin@x.com"), false);
  assert.equal(isReviewer("admin@x.com", ""), false); // 空名单
  assert.equal(isReviewer("admin@x.com", undefined), false); // 缺失
  assert.equal(isReviewer("", "admin@x.com"), false); // 空 email
  assert.equal(isReviewer(null, "admin@x.com"), false); // 非字符串
});
test("parseAdminEmails：逗号/空白分隔 + 去空白 + 去空项", () => {
  assert.deepEqual(parseAdminEmails("a@x,  b@y , c@z "), ["a@x", "b@y", "c@z"]);
  assert.deepEqual(parseAdminEmails(""), []);
  assert.deepEqual(parseAdminEmails(undefined), []);
});

// ── lib/marketplace.js：listSubmissionsForReview + allowedTransitions ──
test("listSubmissionsForReview：admin 特权含 creator_email + 审核上下文 + 倒序 + 状态过滤", () => {
  const rows = [
    {
      id: 1,
      strategy_name: "A",
      creator_email: "creatorA@x.com",
      status: "approved",
      review_note: null,
      reviewer_email: null,
      similarity_score: 0.3,
      submitted_at: "2026-01-02",
      reviewed_at: null,
      backtest: { sharpe: 1.8 },
      assumptions: ["佣金 $1"],
      description: "desc-a",
    },
    {
      id: 2,
      strategy_name: "B",
      creator_email: "creatorB@x.com",
      status: "pending",
      review_note: "待复核",
      reviewer_email: null,
      similarity_score: 0.9,
      submitted_at: "2026-01-01",
      reviewed_at: null,
    },
  ];
  const all = listSubmissionsForReview(rows);
  assert.equal(all.count, 2);
  assert.equal(all.submissions[0].strategy_name, "A"); // 倒序
  assert.equal(all.submissions[0].creator_email, "creatorA@x.com");
  assert.deepEqual(all.submissions[0].backtest, { sharpe: 1.8 });
  assert.deepEqual(all.submissions[0].assumptions, ["佣金 $1"]);
  assert.equal(all.submissions[0].description, "desc-a");
  assert.equal(all.submissions[1].review_note, "待复核");
  const pending = listSubmissionsForReview(rows, { status: "pending" });
  assert.equal(pending.count, 1);
  assert.equal(pending.submissions[0].strategy_name, "B");
  assert.equal(listSubmissionsForReview(rows, { status: "bogus" }).count, 2);
  assert.deepEqual(listSubmissionsForReview(null), { count: 0, submissions: [] });
  const many = Array.from({ length: 600 }, (_, i) => ({
    id: i,
    strategy_name: "S" + i,
    status: "submitted",
    submitted_at: "2026-01-01",
  }));
  assert.ok(listSubmissionsForReview(many).count <= 500);
});
test("allowedTransitions：与 REVIEW_TRANSITIONS 一致", () => {
  assert.deepEqual(allowedTransitions("submitted").sort(), ["pending", "rejected"].sort());
  assert.deepEqual(
    allowedTransitions("pending").sort(),
    ["approved", "offlined", "rejected"].sort()
  );
  assert.deepEqual(allowedTransitions("approved"), ["offlined"]);
  assert.deepEqual(allowedTransitions("rejected"), ["submitted"]);
  assert.deepEqual(allowedTransitions("offlined"), ["submitted"]);
});
// ── 测试脚手架（同 marketplaceApi.test.mjs 模式）──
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
const uniqIp = () => "rl-admin-" + Math.random().toString(36).slice(2);
function clearEnv() {
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
}
// 假 client：GET from().select().order().limit() + POST 读 from().select().eq().limit() + 写 from().update().eq()
function makeFakeReviewClient({ rows = [], currentStatus = null } = {}) {
  let updatePayload = null;
  return {
    _updatePayload: () => updatePayload,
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
      };
    },
  };
}

// ── 405 ──
test("admin/review: 非 GET/POST → 405", async () => {
  clearEnv();
  const res = makeRes();
  await adminReviewHandler({ method: "DELETE", headers: {} }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.body.error, "Method Not Allowed");
});

// ── 401（fail-closed）──
test("admin/review: 空白名单 → 401（即便有 email）", async () => {
  clearEnv();
  delete process.env.ADMIN_EMAILS;
  const res = makeRes();
  await adminReviewHandler(
    { method: "GET", headers: { "cf-connecting-ip": uniqIp() }, query: { email: "admin@x.com" } },
    res
  );
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.error, "unauthorized");
});
test("admin/review: 非白名单 email → 401", async () => {
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const res = makeRes();
  await adminReviewHandler(
    { method: "GET", headers: { "cf-connecting-ip": uniqIp() }, query: { email: "stranger@z.com" } },
    res
  );
  assert.equal(res.statusCode, 401);
});

// ── GET ──
test("admin/review: 审核员 + 无 Supabase → 200 空列表 + dev:true", async () => {
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const res = makeRes();
  await adminReviewHandler(
    { method: "GET", headers: { "cf-connecting-ip": uniqIp() }, query: { email: "admin@x.com" } },
    res
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.count, 0);
  assert.deepEqual(res.body.submissions, []);
  assert.equal(res.body.dev, true);
});
test("admin/review: GET 有 client → 200 + 映射（含 creator_email）+ 状态过滤 + dev:false", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const rows = [
    {
      id: 1,
      strategy_name: "A",
      creator_email: "creatorA@x.com",
      status: "approved",
      similarity_score: 0.3,
      submitted_at: "2026-01-02",
      review_note: null,
      backtest: { sharpe: 1.8 },
      assumptions: ["x"],
      description: "desc",
    },
    {
      id: 2,
      strategy_name: "B",
      creator_email: "creatorB@x.com",
      status: "pending",
      similarity_score: 0.9,
      submitted_at: "2026-01-01",
      review_note: "待复核",
    },
  ];
  __setTestServiceClient(makeFakeReviewClient({ rows }));
  try {
    const res = makeRes();
    await adminReviewHandler(
      {
        method: "GET",
        headers: { "cf-connecting-ip": uniqIp() },
        query: { email: "admin@x.com" },
        url: "http://localhost/api/admin/review?status=pending",
      },
      res
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.dev, false);
    assert.equal(res.body.count, 1); // 过滤 pending
    assert.equal(res.body.submissions[0].strategy_name, "B");
    assert.equal(res.body.submissions[0].creator_email, "creatorB@x.com");
    assert.equal(res.body.submissions[0].review_note, "待复核");
  } finally {
    __setTestServiceClient(null);
  }
});

// ── POST ──
test("admin/review: POST 缺字段 → 422", async () => {
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const res = makeRes();
  await adminReviewHandler(
    {
      method: "POST",
      headers: { "cf-connecting-ip": uniqIp() },
      body: {},
      query: { email: "admin@x.com" },
    },
    res
  );
  assert.equal(res.statusCode, 422);
  assert.equal(res.body.error, "missing_fields");
});
test("admin/review: POST 非法转移 → 422（不写）", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const client = makeFakeReviewClient({ currentStatus: "approved" }); // approved→submitted 非法
  __setTestServiceClient(client);
  try {
    const res = makeRes();
    await adminReviewHandler(
      {
        method: "POST",
        headers: { "cf-connecting-ip": uniqIp() },
        body: { id: "123", to: "submitted", note: "" },
        query: { email: "admin@x.com" },
      },
      res
    );
    assert.equal(res.statusCode, 422);
    assert.equal(res.body.error, "illegal_transition");
    assert.equal(client._updatePayload(), null, "非法转移绝不写库");
  } finally {
    __setTestServiceClient(null);
  }
});
test("admin/review: POST 投稿不存在 → 404", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const client = makeFakeReviewClient({ currentStatus: null }); // 空 data → not found
  __setTestServiceClient(client);
  try {
    const res = makeRes();
    await adminReviewHandler(
      {
        method: "POST",
        headers: { "cf-connecting-ip": uniqIp() },
        body: { id: "nope", to: "approved" },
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
test("admin/review: POST 合法转移 → 200 + applied + 写 status/reviewer_email/reviewed_at", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const client = makeFakeReviewClient({ currentStatus: "pending" });
  __setTestServiceClient(client);
  try {
    const res = makeRes();
    await adminReviewHandler(
      {
        method: "POST",
        headers: { "cf-connecting-ip": uniqIp() },
        body: { id: "456", to: "approved", note: "通过，样本足够" },
        query: { email: "admin@x.com" },
      },
      res
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.applied, true);
    assert.equal(res.body.to, "approved");
    const payload = client._updatePayload();
    assert.equal(payload.status, "approved");
    assert.equal(payload.reviewer_email, "admin@x.com");
    assert.equal(payload.review_note, "通过，样本足够");
    assert.ok(payload.reviewed_at, "应写 reviewed_at");
  } finally {
    __setTestServiceClient(null);
  }
});
test("admin/review: POST 无 Supabase → 200 + dev:true + applied:false（不写）", async () => {
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const res = makeRes();
  // 无 supabase：current 默认 submitted；submitted→pending 合法
  await adminReviewHandler(
    {
      method: "POST",
      headers: { "cf-connecting-ip": uniqIp() },
      body: { id: "789", to: "pending", note: "送人审" },
      query: { email: "admin@x.com" },
    },
    res
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.dev, true);
  assert.equal(res.body.applied, false);
  assert.equal(res.body.to, "pending");
});

