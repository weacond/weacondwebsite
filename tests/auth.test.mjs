// tests/auth.test.mjs
// 契约守护 /api/auth（Supabase 认证代理）的可确定性分支。
//
// 重要背景（架构观察）：经核查，客户端 pages/login.js 直接使用 supabase-js 客户端做
// 认证（client.auth.signInWithPassword），【从未经过 /api/auth】。故 /api/auth 当前是
// 一条【休眠代理路由】——无客户端调用。本测试守护其契约边界（方法/配置），使其即便
// 将来被启用也行为正确，同时记录这一死代码事实供后续清理决策。
//
// 仅覆盖无网络确定性分支：
//   - 非 POST → 405
//   - 未配置 Supabase → 503 优雅降级（getSupabaseClient 返回 null）
// 动作分发（signup/login/logout/unknown）需真实/注入 supabase client，依赖网络，不在本文件覆盖。
//
// 无副作用：仅依赖环境缺失返回 503，不触网。
import test from "node:test";
import assert from "node:assert/strict";

const handler = (await import("../pages/api/auth.js")).default;
const { __setTestUserClient } = await import("../lib/supabase.js");

function makeRes() {
  const res = {
    statusCode: null, body: null,
    status(c) { this.statusCode = c; return this; },
    json(o) { this.body = o; return this; },
    send(o) { this.body = o; return this; },
  };
  return res;
}

// 本路由依赖 getSupabaseClient() 在【模块加载时】读取的 NEXT_PUBLIC_SUPABASE_URL/ANON_KEY。
// 测试进程默认未设置 → client 为 null → 503。显式清除以防环境泄漏（不影响已捕获常量，仅表意）。
function clearSupabaseEnv() {
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
}

test("auth: 非 POST → 405", () => {
  const res = makeRes();
  handler({ method: "GET" }, res);
  assert.equal(res.statusCode, 405);
});

test("auth: 未配置 Supabase → 503（优雅降级）", () => {
  clearSupabaseEnv();
  const res = makeRes();
  handler({ method: "POST", body: { action: "login" } }, res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body?.error, "Auth not configured");
});

test("auth: oauth 未配置 Supabase → 503（优雅降级，provider 白名单在 client 缺失前不触网）", () => {
  clearSupabaseEnv();
  const res = makeRes();
  handler({ method: "POST", body: { action: "oauth", provider: "google" } }, res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body?.error, "Auth not configured");
});

// ── §0s 安全加固：认证错误一律回【通用】文案，绝不把 Supabase 原文（如 "User already registered"）
// 透给客户端——否则会暴露「邮箱是否已注册」，可被枚举。用 __setTestUserClient 注入【泄漏式】client，
// 验证端点回的是通用文案而非原文。──
function makeLeakyClient() {
  return {
    auth: {
      async signUp() {
        return { data: null, error: new Error("User already registered") };
      },
      async signInWithPassword() {
        return { data: null, error: new Error("Invalid login credentials for this email") };
      },
      async signOut() {},
      async signInWithOAuth() {
        return { data: null, error: new Error("OAuth failed: missing client secret") };
      },
    },
  };
}

test("auth: signup 失败 → 通用 400（绝不回泄 'already registered'，防邮箱枚举）", async () => {
  __setTestUserClient(makeLeakyClient());
  const res = makeRes();
  await handler({ method: "POST", body: { action: "signup", email: "a@b.com", password: "x" } }, res);
  __setTestUserClient(null);
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.error, "Authentication failed");
  assert.ok(!/already registered/i.test(String(res.body.error)), "绝不回泄 Supabase 原文");
});

test("auth: login 失败 → 通用 400（绝不回泄原文）", async () => {
  __setTestUserClient(makeLeakyClient());
  const res = makeRes();
  await handler({ method: "POST", body: { action: "login", email: "a@b.com", password: "wrong" } }, res);
  __setTestUserClient(null);
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.error, "Authentication failed");
});

test("auth: oauth 失败 → 通用 400（绝不回泄凭证相关原文）", async () => {
  __setTestUserClient(makeLeakyClient());
  const res = makeRes();
  // 需先有 provider 白名单（否则在 signInWithOAuth 前就 400「No OAuth providers configured」）
  const prevProviders = process.env.NEXT_PUBLIC_OAUTH_PROVIDERS;
  process.env.NEXT_PUBLIC_OAUTH_PROVIDERS = "google";
  await handler({ method: "POST", body: { action: "oauth", provider: "google" } }, res);
  __setTestUserClient(null);
  if (prevProviders === undefined) delete process.env.NEXT_PUBLIC_OAUTH_PROVIDERS;
  else process.env.NEXT_PUBLIC_OAUTH_PROVIDERS = prevProviders;
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.error, "Authentication failed");
  assert.ok(!/client secret/i.test(String(res.body.error)), "绝不回泄凭证相关原文");
});
