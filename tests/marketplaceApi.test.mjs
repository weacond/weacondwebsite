// tests/marketplaceApi.test.mjs — 契约守护 pages/api/marketplace.js（手册 §8 投稿端点）
//
// 仅覆盖【无网络确定性】分支（不依赖 Supabase 真实落库）：
//   非 POST      → 405
//   无归属(email)→ 401（resolveEmail 在无 service role 时回退 query.email；无 email → null → 401）
//   缺字段       → 422（机器码，不回传请求内容）
//   合法         → 202（未配 SUPABASE_SERVICE_ROLE_KEY → 不落库，persisted:false + dev:true，graceful）
//   高相似度     → 202 且 status=pending（进人审）
//   超 IP 限流   → 429（带 Retry-After）
//
// 环境隔离：清除 SUPABASE_SERVICE_ROLE_KEY 走无凭证降级路径（resolveEmail 回退 query.email）。
import test from "node:test";
import assert from "node:assert/strict";
import marketplaceHandler from "../pages/api/marketplace.js";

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

function validPayload() {
  return {
    name: "双均线趋势跟踪",
    category: "趋势",
    riskLevel: "medium",
    assumptions: ["佣金 $1/手", "滑点 0.1%"],
    backtest: { sharpe: 1.8, maxDD: 12, winRate: 62, trades: 45 },
  };
}

// 每个测试用唯一 IP，开新桶，互不串扰
const uniqIp = () => "rl-mkt-" + Math.random().toString(36).slice(2);

// 无 service role → resolveEmail 回退 query.email；supabase 客户端为 null（graceful 降级）
function clearEnv() {
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
}

test("marketplace: 非 POST → 405", async () => {
  clearEnv();
  const res = makeRes();
  await marketplaceHandler({ method: "GET", headers: {} }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.body.error, "Method Not Allowed");
});

test("marketplace: 无归属(email) → 401（不回传内容）", async () => {
  clearEnv();
  const res = makeRes();
  // 无 cookie token + 无 service role + 无 query.email → resolveEmail 返回 null
  await marketplaceHandler(
    { method: "POST", headers: { "cf-connecting-ip": uniqIp() }, body: validPayload(), query: {} },
    res
  );
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.error, "unauthorized");
});

test("marketplace: 缺字段 → 422（机器码）", async () => {
  clearEnv();
  const res = makeRes();
  await marketplaceHandler(
    {
      method: "POST",
      headers: { "cf-connecting-ip": uniqIp() },
      body: { ...validPayload(), assumptions: [] }, // 缺假设清单
      query: { email: "creator@x.com" },
    },
    res
  );
  assert.equal(res.statusCode, 422);
  assert.equal(res.body.error, "missing_assumptions");
});

test("marketplace: 合法 → 202 + status=submitted + 无 PII 回传（dev:true 优雅降级）", async () => {
  clearEnv();
  const res = makeRes();
  await marketplaceHandler(
    {
      method: "POST",
      headers: { "cf-connecting-ip": uniqIp() },
      body: validPayload(),
      query: { email: "secret-creator@x.com" },
    },
    res
  );
  assert.equal(res.statusCode, 202, "已接收应 202");
  assert.equal(res.body.ok, true);
  assert.equal(res.body.status, "submitted");
  assert.equal(res.body.dev, true, "无 service role → dev:true（未落库）");
  assert.equal(res.body.persisted, false);
  // 关键隐私不变量：响应体绝不回传 email / 策略正文
  assert.equal(res.body.email, undefined, "不得回传 email");
  assert.equal(res.body.strategy_name, undefined, "不得回传策略正文");
});

test("marketplace: 高相似度 → 202 且 status=pending（进人审）", async () => {
  clearEnv();
  const res = makeRes();
  await marketplaceHandler(
    {
      method: "POST",
      headers: { "cf-connecting-ip": uniqIp() },
      body: { ...validPayload(), similarity: 0.9 },
      query: { email: "creator@x.com" },
    },
    res
  );
  assert.equal(res.statusCode, 202);
  assert.equal(res.body.status, "pending");
  assert.equal(res.body.plagiarism, "high");
});

test("marketplace: 超 IP 限流 → 429（带 Retry-After）", async () => {
  clearEnv();
  const ip = uniqIp(); // 唯一 IP，开新桶；默认 5/min，第 6 次超限
  let last = null;
  for (let i = 0; i < 6; i++) {
    const res = makeRes();
    await marketplaceHandler(
      { method: "POST", headers: { "cf-connecting-ip": ip }, body: validPayload(), query: { email: "creator@x.com" } },
      res
    );
    last = res;
  }
  assert.equal(last.statusCode, 429, "超过 5/min 后应 429");
  assert.ok(last.headers["Retry-After"] != null, "应带 Retry-After 头");
});