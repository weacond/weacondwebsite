// tests/pushApi.test.mjs — 契约守护 pages/api/push.js（Web Push 订阅 + best-effort 落库）
//
// 仅覆盖【无网络确定性】分支（不依赖 Supabase 真实落库，镜像 tests/marketplaceApi.test.mjs 范式）：
//   非 POST       → 405
//   action 非法    → 422（invalid_action，不回传请求内容）
//   订阅无 Supabase → 200 + persisted:false + dev:true（graceful，未配 service role 不落库）
//   订阅有 client  → 200 + persisted:true + dev:false（upsert onConflict=endpoint 幂等）
//   退订有 client  → 200 + removed:true + dev:false（按 endpoint 删除）
//   隐私不变量     → 响应绝不含 endpoint / keys 明文
//
// 环境隔离：clearEnv 清除 SUPABASE_SERVICE_ROLE_KEY / NEXT_PUBLIC_SUPABASE_URL 走无凭证降级路径。
// 带 client 用例用 __setTestServiceClient 注入假 client（生产注入点恒 null，行为零改变）。
import test from "node:test";
import assert from "node:assert/strict";
import pushHandler from "../pages/api/push.js";

// 模拟 Next API res：status() 链式、json() 记体、setHeader 记头（toEdge 会镜像回此 res）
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

// 每个测试用唯一 IP，开新桶，互不串扰（避免触发 30/min 限流）
const uniqIp = () => "rl-push-" + Math.random().toString(36).slice(2);

// 无 service role → getSupabaseServiceClient 返回 null（graceful 降级）
function clearEnv() {
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
}

// 假 sub client：from() 返回 upsert()/delete().eq() 链，恒 { error: null }
function makeFakeSubClient() {
  return {
    from() {
      return {
        upsert() {
          return Promise.resolve({ error: null });
        },
        delete() {
          return {
            eq() {
              return Promise.resolve({ error: null });
            },
          };
        },
      };
    },
  };
}

test("push: 非 POST → 405", async () => {
  clearEnv();
  const res = makeRes();
  await pushHandler({ method: "GET", headers: {} }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.body.error, "Method Not Allowed");
});

test("push: action 非法 → 422（不回传请求内容）", async () => {
  clearEnv();
  const res = makeRes();
  await pushHandler(
    { method: "POST", headers: { "cf-connecting-ip": uniqIp() }, body: { action: "nonsense" } },
    res,
  );
  assert.equal(res.statusCode, 422);
  assert.equal(res.body.error, "invalid_action");
});

test("push: 订阅无 Supabase → 200 + persisted:false + dev:true（graceful 不落库）", async () => {
  clearEnv();
  const res = makeRes();
  await pushHandler(
    {
      method: "POST",
      headers: { "cf-connecting-ip": uniqIp() },
      body: {
        action: "subscribe",
        subscription: { endpoint: "https://push.example.com/x", keys: { p256dh: "k", auth: "a" } },
      },
    },
    res,
  );
  assert.equal(res.statusCode, 200, "graceful 降级仍 200");
  assert.equal(res.body.ok, true);
  assert.equal(res.body.action, "subscribe");
  assert.equal(res.body.persisted, false, "无 service role → 不落库");
  assert.equal(res.body.dev, true, "无 client → dev:true");
  // 隐私不变量：响应绝不含订阅明文
  assert.equal(res.body.subscription, undefined);
  assert.equal(res.body.endpoint, undefined);
});

test("push: 订阅有 client → 200 + persisted:true + dev:false（upsert 幂等）", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  __setTestServiceClient(makeFakeSubClient());
  try {
    const res = makeRes();
    await pushHandler(
      {
        method: "POST",
        headers: { "cf-connecting-ip": uniqIp() },
        body: {
          action: "subscribe",
          subscription: { endpoint: "https://push.example.com/y", keys: { p256dh: "k", auth: "a" } },
        },
      },
      res,
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.persisted, true, "有 client + 有密钥 → 落库成功");
    assert.equal(res.body.dev, false, "有 client → dev:false");
  } finally {
    __setTestServiceClient(null);
  }
});

test("push: 退订有 client → 200 + removed:true + dev:false（按 endpoint 删除）", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  __setTestServiceClient(makeFakeSubClient());
  try {
    const res = makeRes();
    await pushHandler(
      {
        method: "POST",
        headers: { "cf-connecting-ip": uniqIp() },
        body: {
          action: "unsubscribe",
          subscription: { endpoint: "https://push.example.com/z" },
        },
      },
      res,
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.removed, true, "有 client + 有 endpoint → 删除成功");
    assert.equal(res.body.dev, false, "有 client → dev:false");
  } finally {
    __setTestServiceClient(null);
  }
});

test("push: 缺密钥的订阅不入库（graceful 跳过，persisted:false）", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  __setTestServiceClient(makeFakeSubClient());
  try {
    const res = makeRes();
    await pushHandler(
      {
        method: "POST",
        headers: { "cf-connecting-ip": uniqIp() },
        body: { action: "subscribe", subscription: { endpoint: "https://push.example.com/nokeys" } },
      },
      res,
    );
    assert.equal(res.statusCode, 200, "半残订阅仍 200（不阻塞）");
    assert.equal(res.body.persisted, false, "无 keys → 不入库（避免半残订阅）");
  } finally {
    __setTestServiceClient(null);
  }
});
