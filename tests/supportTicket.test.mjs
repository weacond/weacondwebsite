// tests/supportTicket.test.mjs — 客服工单系统契约守护（波八）
//
// 覆盖：lib/supportTicket.js（校验/归一化/构造/i18n）+ lib/supportConsole.js（状态机/列表映射/脱敏复用）
//      + pages/api/support.js（405/422/429/202 无 PII/落库降级/GET 401+dev）
//      + pages/api/admin/tickets.js（405/401 fail-closed/GET 脱敏+过滤/POST 状态机四分支）。
// 环境隔离：clearEnv 清 SUPABASE_SERVICE_ROLE_KEY 走无凭证降级；resolveEmail 回退 query.email（同 adminPrivacy.test 模式）。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeSupportTicket,
  buildSupportTicket,
  isTicketCategory,
  TICKET_CATEGORIES,
  MAX_SUBJECT,
  MAX_MESSAGE,
  SUPPORT_TICKET_I18N,
  supportTicketText,
} from "../lib/supportTicket.js";
import {
  TICKET_CATEGORIES as CONSOLE_CATEGORIES,
  TICKET_STATUSES,
  normalizeTicketStatus,
  isTicketStatus,
  allowedTicketTransitions,
  transitionTicket,
  listSupportTickets,
  maskEmail,
  SUPPORT_CONSOLE_I18N,
  supportConsoleText,
} from "../lib/supportConsole.js";
import supportHandler from "../pages/api/support.js";
import adminTicketsHandler from "../pages/api/admin/tickets.js";

// ---------- lib/supportTicket.js ----------
test("normalize: 合法输入 → ok 且归一化（trim/lowercase）", () => {
  const r = normalizeSupportTicket({ category: " BUG ", email: "  A@B.com ", subject: " 崩溃了 ", message: "步骤…" });
  assert.equal(r.ok, true);
  assert.equal(r.category, "bug");
  assert.equal(r.email, "a@b.com");
  assert.equal(r.subject, "崩溃了");
});

test("normalize: 非法/缺失 category → invalid_category", () => {
  assert.equal(normalizeSupportTicket({ category: "hijack", email: "a@b.com", subject: "s" }).error, "invalid_category");
  assert.equal(normalizeSupportTicket({ email: "a@b.com", subject: "s" }).error, "invalid_category");
});

test("normalize: 非法 email → invalid_email", () => {
  const r = normalizeSupportTicket({ category: "bug", email: "not-an-email", subject: "s" });
  assert.equal(r.ok, false);
  assert.equal(r.error, "invalid_email");
});

test("normalize: 空 subject → invalid_subject", () => {
  assert.equal(normalizeSupportTicket({ category: "bug", email: "a@b.com", subject: "   " }).error, "invalid_subject");
});

test("normalize: 非对象/缺失输入 → invalid_category（绝不抛）", () => {
  assert.equal(normalizeSupportTicket(null).error, "invalid_category");
  assert.equal(normalizeSupportTicket(undefined).error, "invalid_category");
  assert.equal(normalizeSupportTicket(42).error, "invalid_category");
});

test("normalize: subject 截断到 MAX_SUBJECT、message 截断到 MAX_MESSAGE", () => {
  const r = normalizeSupportTicket({ category: "bug", email: "a@b.com", subject: "x".repeat(5000), message: "y".repeat(9000) });
  assert.equal(r.ok, true);
  assert.equal(r.subject.length, MAX_SUBJECT);
  assert.equal(r.message.length, MAX_MESSAGE);
});

test("isTicketCategory: 六类全 true，其余 false", () => {
  TICKET_CATEGORIES.forEach((c) => assert.equal(isTicketCategory(c), true));
  assert.equal(isTicketCategory("nope"), false);
  assert.equal(isTicketCategory(""), false);
  assert.equal(isTicketCategory(undefined), false);
});

test("buildSupportTicket: 合法 → 完整记录（可注入 id/ts/source）", () => {
  const rec = buildSupportTicket({ category: "billing", email: "A@b.com", subject: "退款", message: "hi" }, {
    id: "tkt-test", ts: "2026-01-01T00:00:00.000Z", source: "unit",
  });
  assert.equal(rec.ok, true);
  assert.equal(rec.id, "tkt-test");
  assert.equal(rec.category, "billing");
  assert.equal(rec.email, "a@b.com");
  assert.equal(rec.subject, "退款");
  assert.equal(rec.ts, "2026-01-01T00:00:00.000Z");
  assert.equal(rec.source, "unit");
});

test("buildSupportTicket: 缺省自动生成 tkt- 前缀 id；非法 → 透传错误", () => {
  const rec = buildSupportTicket({ category: "bug", email: "a@b.com", subject: "s" });
  assert.match(rec.id, /^tkt-/);
  assert.ok(typeof rec.ts === "string");
  assert.equal(buildSupportTicket({ category: "bad" }, { id: "x" }).error, "invalid_category");
});

test("i18n: zh/en 均含六类类别 + 三态标签 + 关键文案；supportTicketText 回退 zh", () => {
  for (const lang of ["zh", "en"]) {
    const t = SUPPORT_TICKET_I18N[lang];
    assert.ok(t.title && t.submit && t.success && t.successDemo && t.myTickets, `${lang} 应含关键文案`);
    TICKET_CATEGORIES.forEach((c) => assert.ok(t.categories[c], `${lang} 应有 ${c} 文案`));
    ["invalid_category", "invalid_email", "invalid_subject", "rate_limited", "generic"].forEach((e) =>
      assert.ok(t.errors[e], `${lang} 应有错误文案 ${e}`)
    );
  }
  assert.equal(supportTicketText("fr"), SUPPORT_TICKET_I18N.zh);
  assert.equal(supportTicketText("en"), SUPPORT_TICKET_I18N.en);
});
// ---------- lib/supportConsole.js ----------
test("console: TICKET_CATEGORIES 与用户侧同源（re-export 不漂移）", () => {
  assert.deepEqual(CONSOLE_CATEGORIES, TICKET_CATEGORIES);
});

test("console: normalizeTicketStatus/isTicketStatus（fail-closed）", () => {
  assert.equal(normalizeTicketStatus(" Open "), "open");
  assert.equal(normalizeTicketStatus("bogus"), null);
  assert.equal(normalizeTicketStatus(null), null);
  assert.equal(isTicketStatus("resolved"), true);
  assert.equal(isTicketStatus(""), false);
});

test("console: 状态机转移表（open→in_progress/resolved；in_progress→resolved；resolved 终态）", () => {
  assert.deepEqual(allowedTicketTransitions("open"), ["in_progress", "resolved"]);
  assert.deepEqual(allowedTicketTransitions("in_progress"), ["resolved"]);
  assert.deepEqual(allowedTicketTransitions("resolved"), []);
  assert.deepEqual(allowedTicketTransitions("bogus"), ["in_progress", "resolved"]); // 未知归一为 open
});

test("console: transitionTicket 合法/非法/无效目标（错误码与 DSR 同构）", () => {
  assert.deepEqual(transitionTicket("open", "resolved"), { ok: true, from: "open", to: "resolved" });
  const ill = transitionTicket("resolved", "open");
  assert.equal(ill.ok, false);
  assert.equal(ill.error, "illegal_transition");
  const inv = transitionTicket("open", "exploded");
  assert.equal(inv.ok, false);
  assert.equal(inv.error, "invalid_status");
});

test("console: maskEmail 复用 privacyConsole 实现（不重复造轮子）", () => {
  assert.equal(maskEmail("alice@x.com"), "a***@x.com");
  assert.equal(maskEmail(""), "");
});

test("console: listSupportTickets 默认 status=open 过滤 + 默认脱敏", () => {
  const rows = [
    { id: "t1", category: "billing", email: "alice@x.com", subject: "s1", status: "open", source: "api", created_at: "2026-01-02" },
    { id: "t2", category: "product", email: "bob@y.com", subject: "s2", status: "resolved", created_at: "2026-01-03" },
  ];
  const v = listSupportTickets(rows);
  assert.equal(v.filtered, 1);
  assert.equal(v.items[0].id, "t1");
  assert.equal(v.items[0].email, "a***@x.com"); // 默认脱敏
  assert.equal(v.masked, true);
  assert.equal(v.status, "open");
});

test("console: listSupportTickets status=all + category 过滤 + mask:false + 最新在前", () => {
  const rows = [
    { id: "t1", category: "billing", email: "alice@x.com", subject: "s1", status: "open", created_at: "2026-01-02" },
    { id: "t2", category: "product", email: "bob@y.com", subject: "s2", status: "resolved", created_at: "2026-01-03" },
  ];
  const v = listSupportTickets(rows, { status: "all", category: "product", mask: false });
  assert.equal(v.filtered, 1);
  assert.equal(v.items[0].id, "t2");
  assert.equal(v.items[0].email, "bob@y.com"); // 不脱敏
  assert.equal(v.items[0].status, "resolved");
  const sorted = listSupportTickets(rows, { status: "all" });
  assert.equal(sorted.items[0].id, "t2"); // createdAt 降序（最新在前）
});

test("console: listSupportTickets limit 截断 + 异常输入绝不抛", () => {
  const rows = Array.from({ length: 5 }, (_, i) => ({ id: "t" + i, status: "open", created_at: "2026-01-0" + i }));
  assert.equal(listSupportTickets(rows, { limit: 2 }).items.length, 2);
  assert.deepEqual(listSupportTickets(null).items, []);
  assert.deepEqual(listSupportTickets(undefined, { status: "all" }).items, []);
  assert.equal(listSupportTickets([null, 42, "x"]).total, 3); // 非对象行被过滤，total 计原始
});

test("console: SUPPORT_CONSOLE_I18N 双语关键文案 + supportConsoleText 回退", () => {
  for (const lang of ["zh", "en"]) {
    const t = SUPPORT_CONSOLE_I18N[lang];
    assert.ok(t.title && t.sub && t.notReviewer && t.markResolved && t.noAction, `${lang} 应含关键文案`);
  }
  assert.equal(supportConsoleText("fr"), SUPPORT_CONSOLE_I18N.zh);
});
// ---------- 路由夹具（同 privacyRequest.test / adminPrivacy.test 模式：toEdge 镜像到 res.headers） ----------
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
      return res;
    },
  };
  return res;
}
const uniqIp = () => "rl-tkt-" + Math.random().toString(36).slice(2);
function clearEnv() {
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.ADMIN_EMAILS;
}
// 假 client：覆盖两条路由用到的全部链式形状——
//   select().order().limit()（admin GET 列表）
//   select().eq().order().limit()（用户侧 GET 我的工单）
//   select().eq().limit()（admin POST 读当前状态）
//   insert().select()（用户侧 POST 落库回 uuid） / update().eq()（admin POST 写状态）
function makeFakeClient({ rows = [], myRows = [], currentStatus = null, insertId = "db-uuid-1" } = {}) {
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
                order() {
                  return { limit: () => Promise.resolve({ data: myRows, error: null }) };
                },
                limit: () =>
                  Promise.resolve({
                    data: currentStatus ? [{ status: currentStatus }] : [],
                    error: null,
                  }),
              };
            },
          };
        },
        insert(payload) {
          insertPayload = payload;
          return { select: () => Promise.resolve({ data: [{ id: insertId }], error: null }) };
        },
        update(payload) {
          updatePayload = payload;
          return { eq: () => Promise.resolve({ data: null, error: null }) };
        },
      };
    },
  };
}
// ---------- 路由 pages/api/support.js ----------
test("support: 非 GET/POST → 405", async () => {
  clearEnv();
  const res = makeRes();
  await supportHandler({ method: "DELETE", headers: {} }, res);
  assert.equal(res.statusCode, 405);
});

test("support: POST 合法 + 有库 → 202 + db uuid 编号 + persisted:true，响应绝不含 PII", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  const client = makeFakeClient({ insertId: "db-uuid-1" });
  __setTestServiceClient(client);
  try {
    const res = makeRes();
    await supportHandler(
      {
        method: "POST",
        headers: { "cf-connecting-ip": uniqIp() },
        body: { category: " bug ", email: " E2E@User.com ", subject: " 崩溃了 ", message: "步骤…" },
      },
      res
    );
    assert.equal(res.statusCode, 202);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.id, "db-uuid-1"); // 回数据库 uuid（与「我的工单」列表一致）
    assert.equal(res.body.category, "bug");
    assert.equal(res.body.persisted, true);
    // 关键隐私不变量：响应体绝不含请求 PII
    assert.equal(res.body.email, undefined);
    assert.equal(res.body.subject, undefined);
    assert.equal(res.body.message, undefined);
    // 落库 payload 归一化正确
    const p = client._insertPayload();
    assert.equal(p.email, "e2e@user.com");
    assert.equal(p.category, "bug");
    assert.equal(p.subject, "崩溃了");
    assert.equal(p.source, "api");
    assert.equal(p.status, "open");
  } finally {
    __setTestServiceClient(null);
  }
});

test("support: POST 非法输入 → 422（invalid_category / invalid_email / invalid_subject）", async () => {
  clearEnv();
  const cases = [
    [{ category: "hijack", email: "a@b.com", subject: "s" }, "invalid_category"],
    [{ category: "bug", email: "bad", subject: "s" }, "invalid_email"],
    [{ category: "bug", email: "a@b.com", subject: "  " }, "invalid_subject"],
  ];
  for (const [body, want] of cases) {
    const res = makeRes();
    await supportHandler({ method: "POST", headers: { "cf-connecting-ip": uniqIp() }, body }, res);
    assert.equal(res.statusCode, 422);
    assert.equal(res.body.error, want);
  }
});

test("support: 超 IP 限流 → 429 + Retry-After（默认 10/min，第 11 次）", async () => {
  clearEnv();
  const ip = uniqIp();
  let last = null;
  for (let i = 0; i < 11; i++) {
    const res = makeRes();
    // 用坏 category 走 422（消耗 token、不记日志不触库）
    await supportHandler({ method: "POST", headers: { "cf-connecting-ip": ip }, body: { category: "bogus" } }, res);
    last = res;
  }
  assert.equal(last.statusCode, 429);
  assert.ok(last.headers["Retry-After"] != null);
});

test("support: POST 无库 → 202 + persisted:false + tkt- 关联编号（诚实降级）", async () => {
  clearEnv();
  const res = makeRes();
  await supportHandler(
    { method: "POST", headers: { "cf-connecting-ip": uniqIp() }, body: { category: "bug", email: "a@b.com", subject: "s" } },
    res
  );
  assert.equal(res.statusCode, 202);
  assert.equal(res.body.persisted, false);
  assert.match(res.body.id, /^tkt-/);
});

test("support: GET 未登录 → 401 unauthorized", async () => {
  clearEnv();
  const res = makeRes();
  await supportHandler({ method: "GET", headers: { "cf-connecting-ip": uniqIp() }, query: {} }, res);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.error, "unauthorized");
});

test("support: GET 无库（dev）→ 200 + dev:true + 空列表（不伪造演示工单）", async () => {
  clearEnv();
  const res = makeRes();
  await supportHandler(
    { method: "GET", headers: { "cf-connecting-ip": uniqIp() }, query: { email: "user@x.com" } },
    res
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.dev, true);
  assert.deepEqual(res.body.items, []);
});

test("support: GET 有库 → 200 + dev:false + 本人工单（字段裁剪，不含 email）", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  const myRows = [
    { id: "u1", category: "billing", subject: "refund?", status: "open", resolution_note: null, created_at: "2026-02-01" },
    { id: "u2", category: "bug", subject: "crash", status: "resolved", resolution_note: "fixed in 1.2", created_at: "2026-01-15" },
  ];
  __setTestServiceClient(makeFakeClient({ myRows }));
  try {
    const res = makeRes();
    await supportHandler(
      { method: "GET", headers: { "cf-connecting-ip": uniqIp() }, query: { email: "user@x.com" } },
      res
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.dev, false);
    assert.equal(res.body.items.length, 2);
    assert.equal(res.body.items[0].id, "u1"); // createdAt 降序
    assert.equal(res.body.items[0].subject, "refund?");
    assert.equal(res.body.items[0].email, undefined); // 字段裁剪：不回传 email
    assert.equal(res.headers["Cache-Control"], "no-store");
    assert.equal(res.headers["Robots"], "noindex, nofollow");
  } finally {
    __setTestServiceClient(null);
  }
});
// ---------- 路由 pages/api/admin/tickets.js ----------
test("admin/tickets: 非 GET/POST → 405", async () => {
  clearEnv();
  const res = makeRes();
  await adminTicketsHandler({ method: "DELETE", headers: {} }, res);
  assert.equal(res.statusCode, 405);
});

test("admin/tickets: 空白名单 → 401（fail-closed，即便有 email）", async () => {
  clearEnv();
  const res = makeRes();
  await adminTicketsHandler(
    { method: "GET", headers: { "cf-connecting-ip": uniqIp() }, query: { email: "admin@x.com" } },
    res
  );
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.error, "unauthorized");
});

test("admin/tickets: 非白名单 email → 401", async () => {
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const res = makeRes();
  await adminTicketsHandler(
    { method: "GET", headers: { "cf-connecting-ip": uniqIp() }, query: { email: "stranger@z.com" } },
    res
  );
  assert.equal(res.statusCode, 401);
});

test("admin/tickets: 审核员 + 无库 → 200 空列表 + dev:true + applied:false", async () => {
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const res = makeRes();
  await adminTicketsHandler(
    { method: "GET", headers: { "cf-connecting-ip": uniqIp() }, query: { email: "admin@x.com" } },
    res
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.dev, true);
  assert.deepEqual(res.body.items, []);
});

test("admin/tickets: GET 有 client → 默认 open 过滤 + 脱敏 email + no-store 头", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const rows = [
    { id: "t1", category: "billing", email: "alice@x.com", subject: "s1", status: "open", source: "api", created_at: "2026-01-02" },
    { id: "t2", category: "product", email: "bob@y.com", subject: "s2", status: "resolved", created_at: "2026-01-03" },
  ];
  __setTestServiceClient(makeFakeClient({ rows }));
  try {
    const res = makeRes();
    await adminTicketsHandler(
      { method: "GET", headers: { "cf-connecting-ip": uniqIp() }, query: { email: "admin@x.com" }, url: "http://localhost/api/admin/tickets" },
      res
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.dev, false);
    assert.equal(res.body.items.length, 1); // 默认 status=open
    assert.equal(res.body.items[0].id, "t1");
    assert.equal(res.body.items[0].email, "a***@x.com");
    assert.equal(res.headers["Cache-Control"], "no-store");
    assert.equal(res.headers["Robots"], "noindex, nofollow");
  } finally {
    __setTestServiceClient(null);
  }
});

test("admin/tickets: GET ?status=all&category=product → 类别过滤生效", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const rows = [
    { id: "t1", category: "billing", email: "alice@x.com", subject: "s1", status: "open", created_at: "2026-01-02" },
    { id: "t2", category: "product", email: "bob@y.com", subject: "s2", status: "resolved", created_at: "2026-01-03" },
  ];
  __setTestServiceClient(makeFakeClient({ rows }));
  try {
    const res = makeRes();
    await adminTicketsHandler(
      { method: "GET", headers: { "cf-connecting-ip": uniqIp() }, query: { email: "admin@x.com" }, url: "http://localhost/api/admin/tickets?status=all&category=product" },
      res
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.items.length, 1);
    assert.equal(res.body.items[0].id, "t2");
    assert.equal(res.body.items[0].category, "product");
  } finally {
    __setTestServiceClient(null);
  }
});
test("admin/tickets: POST 缺字段 → 422 missing_fields", async () => {
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const res = makeRes();
  await adminTicketsHandler(
    { method: "POST", headers: { "cf-connecting-ip": uniqIp() }, body: { to: "resolved" }, query: { email: "admin@x.com" } },
    res
  );
  assert.equal(res.statusCode, 422);
  assert.equal(res.body.error, "missing_fields");
});

test("admin/tickets: POST 工单不存在 → 404（绝不写）", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  __setTestServiceClient(makeFakeClient({ currentStatus: null }));
  try {
    const res = makeRes();
    await adminTicketsHandler(
      { method: "POST", headers: { "cf-connecting-ip": uniqIp() }, body: { id: "nope", to: "resolved" }, query: { email: "admin@x.com" } },
      res
    );
    assert.equal(res.statusCode, 404);
    assert.equal(res.body.error, "not_found");
  } finally {
    __setTestServiceClient(null);
  }
});

test("admin/tickets: POST 非法转移(resolved→open) → 422 illegal_transition", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  __setTestServiceClient(makeFakeClient({ currentStatus: "resolved" }));
  try {
    const res = makeRes();
    await adminTicketsHandler(
      { method: "POST", headers: { "cf-connecting-ip": uniqIp() }, body: { id: "t1", to: "open" }, query: { email: "admin@x.com" } },
      res
    );
    assert.equal(res.statusCode, 422);
    assert.equal(res.body.error, "illegal_transition");
  } finally {
    __setTestServiceClient(null);
  }
});

test("admin/tickets: POST 合法(open→resolved) → 200 落库 + handler/handled_at/note", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const client = makeFakeClient({ currentStatus: "open" });
  __setTestServiceClient(client);
  try {
    const res = makeRes();
    await adminTicketsHandler(
      { method: "POST", headers: { "cf-connecting-ip": uniqIp() }, body: { id: "t1", to: "resolved", note: "已处理" }, query: { email: "admin@x.com" } },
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

test("admin/tickets: POST 无库 → 200 dev:true + applied:false（转移合法但不落库）", async () => {
  clearEnv();
  process.env.ADMIN_EMAILS = "admin@x.com";
  const res = makeRes();
  await adminTicketsHandler(
    { method: "POST", headers: { "cf-connecting-ip": uniqIp() }, body: { id: "t1", to: "resolved" }, query: { email: "admin@x.com" } },
    res
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.dev, true);
  assert.equal(res.body.applied, false);
  assert.equal(res.body.to, "resolved");
});