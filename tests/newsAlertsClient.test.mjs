// tests/newsAlertsClient.test.mjs — lib/newsAlertsClient.js 单测
//
// 背景：newsAlertsClient 与 alertsClient 同款（取用户邮箱：登录态 session → localStorage
//   weacond_user → null，POST 服务端），作者已留 __test.resolveUserEmail 测试缝并注释「可注入
//   window/localStorage 单测其降级逻辑」，但此前无测试——本文件补齐这条刻意缺口。
// 覆盖 best-effort 同步契约（绝不抛、绝不阻断本地）：
//   - 无 window（SSR）→ no-op 返回 false；alert 非法（null/非对象）→ false；
//   - 合法告警 → POST /api/news-alerts 且 body 形如 {action, alert:{...active}, email}；create 强制
//     active=true、delete 透传 active；关键词告警（无 ticker）合法；
//   - fetch 抛错 → false（best-effort 不抛）；
//   - 邮箱解析：登录态 session 优先 → 回退 localStorage weacond_user（trim+lowercase）→ null；非法 JSON 不抛。
// 镜像 tests/alertsClient.test.mjs（用 globalThis 保存/还原 window/localStorage/fetch + supabase 注入，
// 与项目 save/restore 约定一致，见 alertsClient.test.mjs / subscribe.test.mjs）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { syncNewsAlertToServer, __test } from "../lib/newsAlertsClient.js";
import { __setTestUserClient } from "../lib/supabase.js";

const { resolveUserEmail } = __test;

function mkLocalStorage(map = {}) {
  const m = { ...map };
  return {
    store: m,
    getItem: (k) => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: (k) => { delete m[k]; },
    clear: () => { for (const k of Object.keys(m)) delete m[k]; },
  };
}

// 保存 3 个全局（window/localStorage/fetch + supabase 注入），还原到测试前状态。
function saveGlobals() {
  return {
    window: "window" in globalThis ? globalThis.window : undefined,
    localStorage: "localStorage" in globalThis ? globalThis.localStorage : undefined,
    fetch: globalThis.fetch,
  };
}
function restoreGlobals(s) {
  if (s.window === undefined) delete globalThis.window; else globalThis.window = s.window;
  if (s.localStorage === undefined) delete globalThis.localStorage; else globalThis.localStorage = s.localStorage;
  globalThis.fetch = s.fetch;
  __setTestUserClient(null);
}

// 已登录但无 session（登出态）的假 user client：走 getSupabaseClient 注入点，避免读 env / 打 warn。
const LOGGED_OUT = { auth: { getSession: async () => ({ data: null }) } };

// ---------- resolveUserEmail ----------
test("resolveUserEmail: 无 window（SSR）→ null", async () => {
  const s = saveGlobals();
  delete globalThis.window;
  try {
    assert.equal(await resolveUserEmail(), null);
  } finally {
    restoreGlobals(s);
  }
});

test("resolveUserEmail: 登录态 session 优先于 localStorage（trim+lowercase）", async () => {
  const s = saveGlobals();
  globalThis.window = {};
  globalThis.localStorage = mkLocalStorage({ weacond_user: JSON.stringify({ email: "  Lost@Local.com  " }) });
  __setTestUserClient({ auth: { getSession: async () => ({ data: { session: { user: { email: "Session@Example.com" } } } }) } });
  try {
    assert.equal(await resolveUserEmail(), "session@example.com");
  } finally {
    restoreGlobals(s);
  }
});

test("resolveUserEmail: 无 session → 回退 localStorage weacond_user（trim+lowercase）", async () => {
  const s = saveGlobals();
  globalThis.window = {};
  globalThis.localStorage = mkLocalStorage({ weacond_user: JSON.stringify({ email: "  Local@Example.com  " }) });
  __setTestUserClient(LOGGED_OUT);
  try {
    assert.equal(await resolveUserEmail(), "local@example.com");
  } finally {
    restoreGlobals(s);
  }
});

test("resolveUserEmail: 无 session + localStorage 缺 weacond_user → null", async () => {
  const s = saveGlobals();
  globalThis.window = {};
  globalThis.localStorage = mkLocalStorage({});
  __setTestUserClient(LOGGED_OUT);
  try {
    assert.equal(await resolveUserEmail(), null);
  } finally {
    restoreGlobals(s);
  }
});

test("resolveUserEmail: localStorage 非法 JSON → 不抛、回退 null", async () => {
  const s = saveGlobals();
  globalThis.window = {};
  globalThis.localStorage = mkLocalStorage({ weacond_user: "{ not json" });
  __setTestUserClient(LOGGED_OUT);
  try {
    assert.equal(await resolveUserEmail(), null);
  } finally {
    restoreGlobals(s);
  }
});

// ---------- syncNewsAlertToServer ----------
test("syncNewsAlertToServer: 无 window（SSR）→ false（no-op，绝不抛）", async () => {
  const s = saveGlobals();
  delete globalThis.window;
  try {
    assert.equal(await syncNewsAlertToServer({ keywords: ["fed"] }), false);
  } finally {
    restoreGlobals(s);
  }
});

test("syncNewsAlertToServer: alert 非法（null / 非对象）→ false", async () => {
  const s = saveGlobals();
  globalThis.window = {};
  try {
    assert.equal(await syncNewsAlertToServer(null), false);
    assert.equal(await syncNewsAlertToServer(42), false);
    assert.equal(await syncNewsAlertToServer("x"), false);
  } finally {
    restoreGlobals(s);
  }
});

test("syncNewsAlertToServer: 关键词告警（无 ticker）create → POST /api/news-alerts，body {action, alert.active=true, email}", async () => {
  const s = saveGlobals();
  let call;
  globalThis.window = {};
  globalThis.localStorage = mkLocalStorage({ weacond_user: JSON.stringify({ email: "u@x.com" }) });
  __setTestUserClient(LOGGED_OUT);
  globalThis.fetch = async (url, opts) => { call = { url, opts }; return { ok: true, status: 200 }; };
  try {
    const ok = await syncNewsAlertToServer({ keywords: ["fomc"], severity: "high" }, "create");
    assert.equal(ok, true);
    assert.equal(call.url, "/api/news-alerts");
    assert.equal(call.opts.method, "POST");
    assert.equal(call.opts.credentials, "include");
    const body = JSON.parse(call.opts.body);
    assert.equal(body.action, "create");
    assert.deepEqual(body.alert.keywords, ["fomc"]);
    assert.equal(body.alert.severity, "high");
    assert.equal(body.alert.active, true); // create 强制 active=true
    assert.equal(body.email, "u@x.com");
  } finally {
    restoreGlobals(s);
  }
});

test("syncNewsAlertToServer: 含 ticker 的混合告警 → 透传 ticker/keywords/severity", async () => {
  const s = saveGlobals();
  let call;
  globalThis.window = {};
  globalThis.localStorage = mkLocalStorage({ weacond_user: JSON.stringify({ email: "u@x.com" }) });
  __setTestUserClient(LOGGED_OUT);
  globalThis.fetch = async (url, opts) => { call = { url, opts }; return { ok: true, status: 200 }; };
  try {
    await syncNewsAlertToServer({ ticker: "NVDA", keywords: ["earnings"], severity: "medium" }, "create");
    const body = JSON.parse(call.opts.body);
    assert.equal(body.alert.ticker, "NVDA");
    assert.deepEqual(body.alert.keywords, ["earnings"]);
    assert.equal(body.alert.severity, "medium");
    assert.equal(body.alert.active, true);
  } finally {
    restoreGlobals(s);
  }
});

test("syncNewsAlertToServer: action=delete → alert.active 透传（不强制 true）", async () => {
  const s = saveGlobals();
  let call;
  globalThis.window = {};
  globalThis.localStorage = mkLocalStorage({ weacond_user: JSON.stringify({ email: "u@x.com" }) });
  __setTestUserClient(LOGGED_OUT);
  globalThis.fetch = async (url, opts) => { call = { url, opts }; return { ok: true, status: 200 }; };
  try {
    const ok = await syncNewsAlertToServer({ keywords: ["x"], active: false }, "delete");
    assert.equal(ok, true);
    const body = JSON.parse(call.opts.body);
    assert.equal(body.action, "delete");
    assert.equal(body.alert.active, false); // delete 透传 active，不强制
  } finally {
    restoreGlobals(s);
  }
});

test("syncNewsAlertToServer: fetch 抛错 → false（best-effort 绝不抛、不阻断本地）", async () => {
  const s = saveGlobals();
  globalThis.window = {};
  globalThis.localStorage = mkLocalStorage({ weacond_user: JSON.stringify({ email: "u@x.com" }) });
  __setTestUserClient(LOGGED_OUT);
  globalThis.fetch = async () => { throw new Error("network down"); };
  try {
    assert.equal(await syncNewsAlertToServer({ keywords: ["x"] }), false);
  } finally {
    restoreGlobals(s);
  }
});

console.log("newsAlertsClient tests done");
