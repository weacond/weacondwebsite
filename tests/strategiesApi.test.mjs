// tests/strategiesApi.test.mjs — 契约守护 pages/api/strategies.js + [id].js（手册 §8 公共目录/详情）
//
// 仅覆盖【无网络确定性】分支（不依赖 Supabase 真实落库）：
//   catalog: 非 GET → 405；无 supabase → 200 空目录 + dev:true；有 client → 200 + approved-only + PII-free + dev:false；
//            限流 → 429；sort=sales|recency 排序正确。
//   detail:  非 GET → 405；无 supabase → 404 + dev:true；空 id → 400 / UUID 命中 → 200（id 按不透明字符串，绝不 Number）；
//            有 client + approved → 200 + PII-free；行 null → 404。
//   purchase: 非 POST → 405；未认证 → 401；未配库 → 200 dev:true；免费未拥有 → 201；已拥有 → 200 幂等；
//            付费 → 202 requires_checkout；不存在/非 approved → 404/403；UUID id 安全。
//
// 隐私不变量（公共路径核心契约）：creator_email / description / assumptions 绝不回传。
// 环境隔离：清除 SUPABASE_SERVICE_ROLE_KEY 走无凭证降级路径。带行用例用 __setTestServiceClient 注入假 client。
import test from "node:test";
import assert from "node:assert/strict";
import catalogHandler from "../pages/api/strategies.js";
import detailHandler from "../pages/api/strategies/[id].js";
import ownedHandler from "../pages/api/strategies/owned.js";
import purchaseHandler from "../pages/api/strategies/[id]/purchase.js";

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

const uniqIp = () => "rl-strat-" + Math.random().toString(36).slice(2);

function clearEnv() {
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.STRIPE_SECRET_KEY;
  delete process.env.NEXT_PUBLIC_SITE_URL;
}

// 通用假 client：链式 .from().select().eq()... 任意点可 await，返回 { data, error }
// detailRow !== null 时走 detail 语义（返回单行）；否则走 catalog（返回行数组）
function makeFakeClient({ rows = [], detailRow = null, error = null } = {}) {
  const useDetail = detailRow !== null;
  const result = () => (useDetail ? { data: detailRow, error } : { data: rows, error });
  const link = {
    eq: () => link,
    order: () => link,
    limit: () => link,
    maybeSingle: () => link,
    then(resolve, reject) {
      return Promise.resolve(result()).then(resolve, reject);
    },
  };
  return {
    from() {
      return { select: () => link };
    },
  };
}

// ── catalog: pages/api/strategies.js ──
test("strategies catalog: 非 GET → 405", async () => {
  clearEnv();
  const res = makeRes();
  await catalogHandler({ method: "POST", headers: {}, query: {} }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.body.error, "Method Not Allowed");
});

test("strategies catalog: 无 supabase → 200 空目录 + dev:true", async () => {
  clearEnv();
  const res = makeRes();
  await catalogHandler({ method: "GET", headers: { "cf-connecting-ip": uniqIp() }, query: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.count, 0);
  assert.deepEqual(res.body.strategies, []);
  assert.equal(res.body.dev, true, "无 client → dev:true");
  assert.match(res.headers["Cache-Control"] || "", /public/);
  assert.equal(res.headers["Robots"], "index, follow");
});

test("strategies catalog: 有 client → 200 + approved-only + PII-free + dev:false", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  const rows = [
    {
      id: 1,
      strategy_name: "双均线趋势",
      category: "趋势",
      risk_level: "medium",
      status: "approved",
      author_handle: "traderX",
      creator_email: "secret@creator.com",
      description: "不该出现的私有描述",
      assumptions: ["佣金 $1/手"],
      backtest: { sharpe: 1.8, maxDD: 12, winRate: 62, trades: 45 },
      sales_count: 10,
      price_cents: 1900,
      approved_at: "2026-03-01",
    },
    { id: 2, strategy_name: "应被过滤", status: "rejected", sales_count: 999 },
  ];
  __setTestServiceClient(makeFakeClient({ rows }));
  try {
    const res = makeRes();
    await catalogHandler(
      { method: "GET", headers: { "cf-connecting-ip": uniqIp() }, query: {} },
      res
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.dev, false);
    assert.equal(res.body.count, 1, "仅 approved 上架（rejected 被过滤）");
    assert.equal(res.body.total, 1);
    const s = res.body.strategies[0];
    assert.equal(s.strategy_name, "双均线趋势");
    assert.equal(s.author, "traderX");
    assert.equal(s.price_cents, 1900);
    assert.equal(s.creator_email, undefined);
    assert.equal(s.description, undefined);
    assert.equal(s.assumptions, undefined);
  } finally {
    __setTestServiceClient(null);
  }
});

test("strategies catalog: 默认按销量降序 / sort=recency 按新近", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  const rows = [
    { id: 1, strategy_name: "low", status: "approved", sales_count: 1, approved_at: "2026-01-01" },
    { id: 2, strategy_name: "high", status: "approved", sales_count: 50, approved_at: "2026-02-01" },
    { id: 3, strategy_name: "mid", status: "approved", sales_count: 10, approved_at: "2026-03-01" },
  ];
  __setTestServiceClient(makeFakeClient({ rows }));
  try {
    const resBySales = makeRes();
    await catalogHandler(
      { method: "GET", headers: { "cf-connecting-ip": uniqIp() }, query: {} },
      resBySales
    );
    assert.deepEqual(
      resBySales.body.strategies.map((s) => s.strategy_name),
      ["high", "mid", "low"],
      "默认销量降序"
    );
    const resByRecency = makeRes();
    await catalogHandler(
      { method: "GET", headers: { "cf-connecting-ip": uniqIp() }, query: { sort: "recency" } },
      resByRecency
    );
    assert.deepEqual(
      resByRecency.body.strategies.map((s) => s.strategy_name),
      ["mid", "high", "low"],
      "recency 按 approved_at 降序"
    );
  } finally {
    __setTestServiceClient(null);
  }
});

test("strategies catalog: 限流 → 429", async () => {
  clearEnv();
  const ip = uniqIp();
  for (let i = 0; i < 61; i++) {
    const res = makeRes();
    await catalogHandler({ method: "GET", headers: { "cf-connecting-ip": ip }, query: {} }, res);
    if (res.statusCode === 429) break;
  }
  const res = makeRes();
  await catalogHandler({ method: "GET", headers: { "cf-connecting-ip": ip }, query: {} }, res);
  assert.equal(res.statusCode, 429);
});

// ── detail: pages/api/strategies/[id].js ──
test("strategies detail: 非 GET → 405", async () => {
  clearEnv();
  const res = makeRes();
  await detailHandler({ method: "DELETE", headers: {}, query: {} }, res);
  assert.equal(res.statusCode, 405);
});

test("strategies detail: 无 supabase → 404 + dev:true", async () => {
  clearEnv();
  const res = makeRes();
  await detailHandler({ method: "GET", headers: { "cf-connecting-ip": uniqIp() }, query: { id: "7" } }, res);
  assert.equal(res.statusCode, 404);
  assert.equal(res.body.error, "not_found");
  assert.equal(res.body.dev, true);
});

test("strategies detail: 空 id → 400（不透明字符串，绝不 Number 误判 UUID）", async () => {
  clearEnv();
  const res = makeRes();
  await detailHandler({ method: "GET", headers: { "cf-connecting-ip": uniqIp() }, query: { id: "" } }, res);
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.error, "invalid_id");
});

test("strategies detail: UUID id + client 命中 → 200（uuid 安全，catalog→详情闭环）", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  const uuid = "550e8400-e29b-41d4-a716-446655440000";
  const row = {
    id: uuid,
    strategy_name: "UUID 策略",
    category: "趋势",
    risk_level: "low",
    status: "approved",
    author_handle: "x",
    backtest: { sharpe: 1, maxDD: 5, winRate: 50, trades: 10 },
    sales_count: 1,
    price_cents: null,
  };
  __setTestServiceClient(makeFakeClient({ detailRow: row }));
  try {
    const res = makeRes();
    await detailHandler({ method: "GET", headers: { "cf-connecting-ip": uniqIp() }, query: { id: uuid } }, res);
    assert.equal(res.statusCode, 200, "UUID id 应命中 → 200（绝不 Number() 误判 400）");
    assert.equal(res.body.strategy.id, uuid, "回传的 id 应为原始 UUID 字符串");
  } finally {
    __setTestServiceClient(null);
  }
});

test("strategies detail: 有 client + approved → 200 + PII-free", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  const row = {
    id: 7,
    strategy_name: "双均线趋势",
    category: "趋势",
    risk_level: "medium",
    status: "approved",
    author_handle: "traderX",
    creator_email: "secret@creator.com",
    description: "不该出现",
    assumptions: ["x"],
    backtest: { sharpe: 1.8, maxDD: 12, winRate: 62, trades: 45 },
    sales_count: 10,
    price_cents: 1900,
  };
  __setTestServiceClient(makeFakeClient({ detailRow: row }));
  try {
    const res = makeRes();
    await detailHandler(
      { method: "GET", headers: { "cf-connecting-ip": uniqIp() }, query: { id: "7" } },
      res
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
    const s = res.body.strategy;
    assert.equal(s.strategy_name, "双均线趋势");
    assert.equal(s.price_cents, 1900);
    assert.equal(s.creator_email, undefined, "详情绝不回 PII");
    assert.equal(s.description, undefined);
  } finally {
    __setTestServiceClient(null);
  }
});

// 详情页专属：信任层接地解释（buildTrustExplanation）注入 strategy.explain；PII-free；无回测 → 不附带（向后兼容）。
test("strategies detail: 有回测 → 附 explain 接地解释（context/system 接地 + PII-free）", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  const row = {
    id: 8,
    strategy_name: "双均线趋势",
    category: "趋势",
    risk_level: "medium",
    status: "approved",
    author_handle: "traderX",
    creator_email: "secret@creator.com",
    description: "不该出现的私有描述",
    assumptions: ["secret assumption text"],
    backtest: { sharpe: 1.8, maxDD: 12, winRate: 62, trades: 45 },
    sales_count: 10,
    price_cents: 1900,
  };
  __setTestServiceClient(makeFakeClient({ detailRow: row }));
  try {
    const res = makeRes();
    await detailHandler(
      { method: "GET", headers: { "cf-connecting-ip": uniqIp() }, query: { id: "8" } },
      res
    );
    assert.equal(res.statusCode, 200);
    const s = res.body.strategy;
    assert.ok(s.explain, "有回测 → 附 explain 接地解释");
    assert.equal(s.explain.available, true);
    assert.ok(Array.isArray(s.explain.reasonsFor) && Array.isArray(s.explain.reasonsAgainst), "explain 含 reasonsFor/reasonsAgainst 数组");
    assert.ok(typeof s.explain.context === "string" && s.explain.context.length > 0, "explain.context 为接地事实文本");
    assert.ok(typeof s.explain.system === "string" && s.explain.system.includes(s.explain.context), "explain.system 内嵌接地上下文");
    // 接地解释绝不夹带 PII（含新引入的 context/system 文本 + 假设自由文本）
    const json2 = JSON.stringify(s.explain);
    assert.ok(!json2.includes("secret@creator.com"), "explain 不含 creator_email");
    assert.ok(!json2.includes("secret assumption text"), "explain 不含假设自由文本");
  } finally {
    __setTestServiceClient(null);
  }
});

test("strategies detail: 无回测 → 不附 explain（向后兼容，旧静态策略保持精简）", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  const row = {
    id: 9,
    strategy_name: "静态策略",
    category: "其他",
    risk_level: "low",
    status: "approved",
    author_handle: "x",
    backtest: null,
    sales_count: 0,
    price_cents: null,
  };
  __setTestServiceClient(makeFakeClient({ detailRow: row }));
  try {
    const res = makeRes();
    await detailHandler(
      { method: "GET", headers: { "cf-connecting-ip": uniqIp() }, query: { id: "9" } },
      res
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.strategy.explain, undefined, "无回测 → 不附 explain");
  } finally {
    __setTestServiceClient(null);
  }
});

test("strategies detail: client 行 null → 404", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  __setTestServiceClient(makeFakeClient({ detailRow: null }));
  try {
    const res = makeRes();
    await detailHandler(
      { method: "GET", headers: { "cf-connecting-ip": uniqIp() }, query: { id: "999" } },
      res
    );
    assert.equal(res.statusCode, 404);
    assert.equal(res.body.error, "not_found");
  } finally {
    __setTestServiceClient(null);
  }
});

// ── owned: pages/api/strategies/owned.js（手册 §8 用户「我的策略」；鉴权 + PII-free + 退款撤销）──
test("strategies owned: 非 GET → 405", async () => {
  clearEnv();
  const res = makeRes();
  await ownedHandler({ method: "POST", headers: {}, query: {} }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.body.error, "Method Not Allowed");
});

test("strategies owned: 无 supabase → 200 空列表 + dev:true（dev 无需登录）", async () => {
  clearEnv();
  const res = makeRes();
  await ownedHandler({ method: "GET", headers: { "cf-connecting-ip": uniqIp() }, query: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.owned, []);
  assert.equal(res.body.count, 0);
  assert.equal(res.body.dev, true, "无 client → dev:true（诚实降级）");
  assert.equal(res.headers["Cache-Control"], "no-store", "per-user 动态 → no-store");
});

test("strategies owned: 已配库但未认证 → 401（绝不信任伪造 email）", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  __setTestServiceClient(makeFakeClient({ rows: [] }));
  try {
    const res = makeRes();
    // 无 cookie token + 无 query.email → resolveEmail 回 null → 401
    await ownedHandler({ method: "GET", headers: { "cf-connecting-ip": uniqIp() }, query: {} }, res);
    assert.equal(res.statusCode, 401);
    assert.equal(res.body.error, "Unauthorized");
  } finally {
    __setTestServiceClient(null);
  }
});

test("strategies owned: 有 client + 退款撤销 + PII-free + dev:false", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  const rows = [
    { strategy_id: "s1", amount_cents: 1999, sale_type: "one_time" },
    { strategy_id: "s2", amount_cents: 499, sale_type: "subscription" },
    { strategy_id: "s1", amount_cents: -1999, sale_type: "refund" }, // s1 退款冲销
    { strategy_id: "s3", amount_cents: 0, sale_type: "one_time" }, // 免费认领
  ];
  __setTestServiceClient(makeFakeClient({ rows }));
  try {
    const res = makeRes();
    await ownedHandler(
      { method: "GET", headers: { "cf-connecting-ip": uniqIp() }, query: { email: "buyer@x.com" } },
      res
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.dev, false);
    assert.deepEqual(res.body.owned.slice().sort(), ["s2", "s3"], "s1 退款撤销、s3 免费认领保留");
    assert.equal(res.body.count, 2, "count === owned.length（单一事实源一致）");
    // 隐私不变量：绝不回传 email / 金额
    const json = JSON.stringify(res.body);
    assert.ok(!json.includes("buyer@x.com"), "响应体不含 email");
    assert.equal(res.body.email, undefined, "不回传 email 字段");
    assert.equal(res.headers["Cache-Control"], "no-store");
  } finally {
    __setTestServiceClient(null);
  }
});

// ── purchase: pages/api/strategies/[id]/purchase.js（§8 用户「获取」；鉴权 + 幂等 + PII-free + 前向兼容付费）──
// 假 client：按表名分派（strategy_submissions 查审批 / strategy_sales 查已拥有 + insert）
function makePurchaseFakeClient({ strategy = null, ownedRows = [], insertError = null } = {}) {
  return {
    from(table) {
      if (table === "strategy_submissions") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () => Promise.resolve({ data: strategy, error: null }),
            }),
          }),
        };
      }
      // strategy_sales
      return {
        select: () => ({
          eq: () => Promise.resolve({ data: ownedRows, error: null }),
        }),
        insert: () => Promise.resolve({ data: null, error: insertError }),
      };
    },
  };
}

test("purchase: 非 POST → 405", async () => {
  clearEnv();
  const res = makeRes();
  await purchaseHandler({ method: "GET", headers: {}, query: { id: "1" } }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.body.error, "Method Not Allowed");
});

test("purchase: 已配库但未认证 → 401", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  __setTestServiceClient(makePurchaseFakeClient({ strategy: { id: 1, status: "approved", price_cents: null } }));
  try {
    const res = makeRes();
    // 无 cookie + 无 query.email → resolveEmail 回 null → 401
    await purchaseHandler({ method: "POST", headers: { "cf-connecting-ip": uniqIp() }, query: { id: "1" } }, res);
    assert.equal(res.statusCode, 401);
    assert.equal(res.body.error, "Unauthorized");
  } finally {
    __setTestServiceClient(null);
  }
});

test("purchase: 未配库 → 200 dev:true（诚实降级，不崩）", async () => {
  clearEnv();
  const res = makeRes();
  await purchaseHandler(
    { method: "POST", headers: { "cf-connecting-ip": uniqIp() }, query: { id: "1", email: "buyer@x.com" } },
    res
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.dev, true);
  assert.equal(res.body.claimed, false);
});

test("purchase: 免费策略 + 未拥有 → 201 认领（PII-free）", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  __setTestServiceClient(makePurchaseFakeClient({ strategy: { id: 5, status: "approved", price_cents: null }, ownedRows: [] }));
  try {
    const res = makeRes();
    await purchaseHandler(
      { method: "POST", headers: { "cf-connecting-ip": uniqIp() }, query: { id: "5", email: "buyer@x.com" } },
      res
    );
    assert.equal(res.statusCode, 201, "免费认领应 201");
    assert.equal(res.body.claimed, true);
    assert.equal(res.body.alreadyOwned, false);
    assert.equal(res.body.price_cents, 0);
    // PII-free：响应绝不回 email
    const json = JSON.stringify(res.body);
    assert.ok(!json.includes("buyer@x.com"), "响应体不含 email");
    assert.equal(res.body.email, undefined);
  } finally {
    __setTestServiceClient(null);
  }
});

test("purchase: 已拥有 → 200 alreadyOwned（幂等，不重复落库）", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  const ownedRows = [{ strategy_id: "5", amount_cents: 0, sale_type: "one_time" }];
  __setTestServiceClient(makePurchaseFakeClient({ strategy: { id: 5, status: "approved", price_cents: null }, ownedRows }));
  try {
    const res = makeRes();
    await purchaseHandler(
      { method: "POST", headers: { "cf-connecting-ip": uniqIp() }, query: { id: "5", email: "buyer@x.com" } },
      res
    );
    assert.equal(res.statusCode, 200, "已拥有应 200（幂等）");
    assert.equal(res.body.alreadyOwned, true);
    assert.equal(res.body.claimed, false, "不重复落库");
  } finally {
    __setTestServiceClient(null);
  }
});

test("purchase: 付费 + 未配 Stripe → 202 requires_checkout（前向兼容降级，不触网）", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv(); // 含 STRIPE_SECRET_KEY → 走 202 桩，不触网
  __setTestServiceClient(makePurchaseFakeClient({ strategy: { id: "6", name: "Momentum 2024", status: "approved", price_cents: 1900 }, ownedRows: [] }));
  try {
    const res = makeRes();
    await purchaseHandler(
      { method: "POST", headers: { "cf-connecting-ip": uniqIp() }, query: { id: "6", email: "buyer@x.com" } },
      res
    );
    assert.equal(res.statusCode, 202, "未配 Stripe 应 202 requires_checkout");
    assert.equal(res.body.status, "requires_checkout");
    assert.equal(res.body.price_cents, 1900);
    assert.equal(res.body.claimed, false, "未接入钱流 → 不直接落库");
  } finally {
    __setTestServiceClient(null);
  }
});

// 已配 Stripe → 真建 checkout session（一次性买断）：mock globalThis.fetch 拦截 Stripe REST，
// 断言 200 pending + checkout_url + 归因 metadata（strategy_id/金额/sale_type 供 webhook 落库）+ 此处不直接认领。
test("purchase: 付费 + 已配 Stripe + mock fetch → 200 pending + checkout_url（建单，所有权交 webhook）", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  process.env.STRIPE_SECRET_KEY = "sk_test_dummy";
  process.env.NEXT_PUBLIC_SITE_URL = "https://weacond.com";
  const prevFetch = globalThis.fetch;
  let capturedBody = "";
  globalThis.fetch = async (url, opts) => {
    assert.ok(String(url).includes("checkout/sessions"), "应调 Stripe checkout API");
    capturedBody = String((opts && opts.body) || "");
    return {
      ok: true,
      status: 200,
      json: async () => ({ id: "cs_test_1", url: "https://checkout.stripe.com/c/pay/cs_test_1" }),
      text: async () => "",
    };
  };
  __setTestServiceClient(makePurchaseFakeClient({ strategy: { id: "6", name: "Momentum 2024", status: "approved", price_cents: 1900 }, ownedRows: [] }));
  try {
    const res = makeRes();
    await purchaseHandler(
      { method: "POST", headers: { "cf-connecting-ip": uniqIp() }, query: { id: "6", email: "buyer@x.com" } },
      res
    );
    assert.equal(res.statusCode, 200, "已配 Stripe 应 200 建单");
    assert.equal(res.body.status, "pending");
    assert.ok(res.body.checkout_url.includes("checkout.stripe.com"), "应回 Stripe checkout_url");
    assert.equal(res.body.price_cents, 1900);
    assert.equal(res.body.claimed, false, "所有权由 webhook 落库，此处不直接认领");
    // 关键不变量：建单 body 必须带归因 metadata（webhook 据此落 strategy_sales + 结算分润）+ 收全额
    assert.ok(capturedBody.includes("strategy_id"), "建单 body 应带 strategy_id 供 webhook 归因");
    assert.ok(capturedBody.includes("1900"), "建单应收全额 1900（分润在结算环节扣，非扣后金额）");
    assert.ok(capturedBody.includes("one_time"), "sale_type 应为 one_time（一次性买断）");
  } finally {
    globalThis.fetch = prevFetch;
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.NEXT_PUBLIC_SITE_URL;
    __setTestServiceClient(null);
  }
});

// 已配 Stripe 但 Stripe 返回非 2xx → 500（不回传内部细节，与 /api/checkout 一致）
test("purchase: 付费 + Stripe 失败 → 500（安全：不回传内部细节）", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  process.env.STRIPE_SECRET_KEY = "sk_test_dummy";
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 400, text: async () => "bad request", json: async () => ({}) });
  __setTestServiceClient(makePurchaseFakeClient({ strategy: { id: "6", name: "Momentum 2024", status: "approved", price_cents: 1900 }, ownedRows: [] }));
  try {
    const res = makeRes();
    await purchaseHandler(
      { method: "POST", headers: { "cf-connecting-ip": uniqIp() }, query: { id: "6", email: "buyer@x.com" } },
      res
    );
    assert.equal(res.statusCode, 500, "Stripe 失败应 500");
    assert.equal(res.body.error, "Checkout failed");
  } finally {
    globalThis.fetch = prevFetch;
    delete process.env.STRIPE_SECRET_KEY;
    __setTestServiceClient(null);
  }
});

test("purchase: 策略不存在 → 404；非 approved → 403", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  // 不存在
  __setTestServiceClient(makePurchaseFakeClient({ strategy: null }));
  {
    const res = makeRes();
    await purchaseHandler({ method: "POST", headers: { "cf-connecting-ip": uniqIp() }, query: { id: "999", email: "x@x.com" } }, res);
    assert.equal(res.statusCode, 404, "不存在 → 404");
  }
  // 非 approved
  __setTestServiceClient(makePurchaseFakeClient({ strategy: { id: 7, status: "pending", price_cents: null } }));
  {
    const res = makeRes();
    await purchaseHandler({ method: "POST", headers: { "cf-connecting-ip": uniqIp() }, query: { id: "7", email: "x@x.com" } }, res);
    assert.equal(res.statusCode, 403, "非 approved → 403");
    assert.equal(res.body.error, "not_approved");
  }
  __setTestServiceClient(null);
});

test("purchase: UUID id 免费策略 → 201（uuid 安全，绝不 Number 误判 400）", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  clearEnv();
  const uuid = "6f1c1b00-2a9b-4d3e-9f10-000000000001";
  __setTestServiceClient(makePurchaseFakeClient({ strategy: { id: uuid, status: "approved", price_cents: null }, ownedRows: [] }));
  try {
    const res = makeRes();
    await purchaseHandler(
      { method: "POST", headers: { "cf-connecting-ip": uniqIp() }, query: { id: uuid, email: "buyer@x.com" } },
      res
    );
    assert.equal(res.statusCode, 201, "UUID 免费策略应 201（绝不 Number() 误判 400）");
    assert.equal(res.body.claimed, true);
  } finally {
    __setTestServiceClient(null);
  }
});