import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import webhookHandler, { recordEvent } from "../pages/api/checkout/webhook.js";

// 关键：用 Node crypto.createHmac（独立于路由内的 Web Crypto crypto.subtle）
// 计算 Stripe 风格签名，跨实现校验路由的验签逻辑是否正确。
// 格式同 Stripe 官方头示例（https://stripe.com/docs/webhooks/signatures）：
// 逗号分隔 t=<ts>,v1=<hmac-sha256-hex of `${ts}.${rawBody}` with secret>。
// 2027-01-02 教训：本文件曾用 ";" 造签名、与实现的错误假设同源 → 测试全绿但线上
// 真实投递全被拒（替身物与原件不符，章程 §4）。签名格式以 Stripe 官方文档为准。
const WH_SECRET = "whsec_test_dummy";
function makeSignature(rawBody, timestamp = Math.floor(Date.now() / 1000)) {
  const sig = createHmac("sha256", WH_SECRET)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");
  return `t=${timestamp},v1=${sig}`;
}

// 轻量 mock res
function makeRes() {
  const res = {
    statusCode: 200,
    body: null,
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

// 构造一个合法的 checkout.session.completed 事件
function sampleEvent(amountCents = "700", slug = "the-nature-of-money") {
  return JSON.stringify({
    type: "checkout.session.completed",
    data: {
      object: {
        customer_email: "buyer@example.com",
        metadata: { slug, is_bundle: "false", amount_cents: amountCents },
        payment_intent: "pi_test",
      },
    },
  });
}

// 配 Stripe 密钥（否则 503）+ 确保无 Supabase（成功路径不写库、不触网）
async function withStripeSecrets(fn) {
  const prevKey = process.env.STRIPE_SECRET_KEY;
  const prevWh = process.env.STRIPE_WEBHOOK_SECRET;
  const prevSvc = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.STRIPE_SECRET_KEY = "sk_test_dummy";
  process.env.STRIPE_WEBHOOK_SECRET = WH_SECRET;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  const origLog = console.log;
  const origErr = console.error;
  console.log = () => {};
  console.error = () => {};
  try {
    await fn();
  } finally {
    console.log = origLog;
    console.error = origErr;
    if (prevKey === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = prevKey;
    if (prevWh === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
    else process.env.STRIPE_WEBHOOK_SECRET = prevWh;
    if (prevSvc === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prevSvc;
  }
}

test("webhook: 非 POST → 405", async () => {
  const res = makeRes();
  await webhookHandler({ method: "GET", headers: {}, text: async () => "{}" }, res);
  assert.equal(res.statusCode, 405);
});

test("webhook: 未配置 Stripe 密钥 → 503（优雅降级）", async () => {
  const prevKey = process.env.STRIPE_SECRET_KEY;
  const prevWh = process.env.STRIPE_WEBHOOK_SECRET;
  delete process.env.STRIPE_SECRET_KEY;
  delete process.env.STRIPE_WEBHOOK_SECRET;
  const res = makeRes();
  try {
    await webhookHandler({ method: "POST", headers: {}, text: async () => "{}" }, res);
    assert.equal(res.statusCode, 503);
    assert.equal(res.body.error, "Stripe not configured");
  } finally {
    if (prevKey === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = prevKey;
    if (prevWh === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
    else process.env.STRIPE_WEBHOOK_SECRET = prevWh;
  }
});

// 资金安全核心：合法签名的事件被接受并处理（无 supabase 时不写库、不触网）
test("webhook: 合法签名 → 200 received", async () => {
  await withStripeSecrets(async () => {
    const rawBody = sampleEvent();
    const sig = makeSignature(rawBody);
    const res = makeRes();
    await webhookHandler(
      { method: "POST", headers: { "stripe-signature": sig }, text: async () => rawBody },
      res
    );
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { received: true });
  });
});

// 关键安全不变量：篡改原始体（如把金额改小）但签名不变 → 400，防伪造/篡改支付事件
test("webhook: 篡改 body 而签名不变 → 400（防伪造）", async () => {
  await withStripeSecrets(async () => {
    const rawBody = sampleEvent("700");
    const sig = makeSignature(rawBody);
    const tampered = rawBody.replace('"amount_cents":"700"', '"amount_cents":"0"');
    assert.notEqual(tampered, rawBody, "前置：篡改确实改变了 body");
    const res = makeRes();
    await webhookHandler(
      { method: "POST", headers: { "stripe-signature": sig }, text: async () => tampered },
      res
    );
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.error, "Invalid signature");
  });
});

// 关键安全不变量：缺签名头 → 400
test("webhook: 缺 stripe-signature 头 → 400", async () => {
  await withStripeSecrets(async () => {
    const rawBody = sampleEvent();
    const res = makeRes();
    await webhookHandler({ method: "POST", headers: {}, text: async () => rawBody }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.error, "Invalid signature");
  });
});

// 关键安全不变量：重放攻击——合法签名但时间戳超 5 分钟 → 400（防重放）
test("webhook: 合法签名但时间戳过期 → 400（防重放）", async () => {
  await withStripeSecrets(async () => {
    const rawBody = sampleEvent();
    const oldTs = Math.floor(Date.now() / 1000) - 600; // 10 分钟前，超出 300s 容差
    const sig = makeSignature(rawBody, oldTs);
    const res = makeRes();
    await webhookHandler(
      { method: "POST", headers: { "stripe-signature": sig }, text: async () => rawBody },
      res
    );
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.error, "Invalid signature");
  });
});

// ─────────────────────────────────────────────────────────────────────────
// §8 分润链最后一条：checkout.session.completed 若带 metadata.strategy_id → 幂等落
// strategy_sales（onConflict stripe_payment_id；feed → buildSettlementRows → 分润）。
// recordEvent 已被抽成纯函数（supabase 可注入 mock），此处补其入向落库覆盖——此前 0 覆盖。
// ─────────────────────────────────────────────────────────────────────────

// 轻量 mock supabase：只捕获 from(table).upsert(row, {onConflict}) 调用（recordEvent 仅此用）
function makeMockSupabase() {
  const writes = [];
  const client = {
    from: (table) => ({
      upsert: async (row, opts) => {
        writes.push({ table, row, onConflict: (opts && opts.onConflict) || null });
        return { error: null };
      },
    }),
  };
  return { client, writes };
}

// 构造一次「策略销售」checkout.session.completed 事件（metadata 带 strategy_id）
function strategyEvent({ strategyId, amountCents = "1900", saleType, paymentIntent = "pi_test_strategy" } = {}) {
  const metadata = { slug: "momentum-2024", amount_cents: amountCents };
  if (strategyId) metadata.strategy_id = strategyId;
  if (saleType) metadata.sale_type = saleType;
  return {
    type: "checkout.session.completed",
    data: {
      object: {
        customer_email: "buyer@example.com",
        id: "cs_test_strategy",
        payment_intent: paymentIntent,
        metadata,
      },
    },
  };
}

// 抑制 recordEvent 成功路径的 console 噪声（不影响断言）
async function quiet(fn) {
  const ol = console.log;
  const oe = console.error;
  console.log = () => {};
  console.error = () => {};
  try {
    await fn();
  } finally {
    console.log = ol;
    console.error = oe;
  }
}

// 核心资金不变量：策略销售 → 落 strategy_sales，幂等键 = stripe_payment_id，收全额，sale_type one_time
test("recordEvent: 策略销售 → 幂等落 strategy_sales（stripe_payment_id 去重 + 收全额 + one_time）", async () => {
  await quiet(async () => {
    const { client, writes } = makeMockSupabase();
    await recordEvent(strategyEvent({ strategyId: "strat_123" }), client);
    const sales = writes.filter((w) => w.table === "strategy_sales");
    assert.equal(sales.length, 1, "一次事件应恰好一次 strategy_sales 写入（不重复计）");
    const sale = sales[0];
    assert.equal(sale.onConflict, "stripe_payment_id", "幂等键应为 stripe_payment_id（DB 唯一部分索引去重）");
    assert.equal(sale.row.strategy_id, "strat_123");
    assert.equal(sale.row.email, "buyer@example.com");
    assert.equal(sale.row.amount_cents, 1900, "应收全额（分润在结算环节扣，非收净额）");
    assert.equal(sale.row.sale_type, "one_time");
    assert.equal(sale.row.stripe_payment_id, "pi_test_strategy", "幂等键取 payment_intent");
  });
});

// sale_type 归一：refund/subscription 透传；非法/缺省 → one_time（与 schema 三值一致）
test("recordEvent: sale_type 归一（refund/subscription 透传；bogus/缺省 → one_time）", async () => {
  await quiet(async () => {
    for (const [inType, expected] of [
      ["refund", "refund"],
      ["subscription", "subscription"],
      ["bogus", "one_time"],
      [undefined, "one_time"],
    ]) {
      const { client, writes } = makeMockSupabase();
      await recordEvent(strategyEvent({ strategyId: "s1", saleType: inType }), client);
      const sale = writes.find((w) => w.table === "strategy_sales");
      assert.equal(sale.row.sale_type, expected, "sale_type " + String(inType) + " 应归一为 " + expected);
    }
  });
});

// 非策略销售（无 strategy_id）→ 不写 strategy_sales；book 的 purchases 写入不受影响
test("recordEvent: 非策略销售（无 strategy_id）→ 不写 strategy_sales，purchases 仍写", async () => {
  await quiet(async () => {
    const { client, writes } = makeMockSupabase();
    await recordEvent(strategyEvent({ strategyId: null }), client);
    assert.equal(writes.find((w) => w.table === "strategy_sales"), undefined, "无 strategy_id 应 no-op");
    assert.ok(writes.some((w) => w.table === "purchases"), "book 销售仍应写 purchases");
  });
});

// 未配 supabase → 不写库、不抛错（诚实降级，无密钥环境不阻塞）
test("recordEvent: 未配 supabase → 不抛错、不写库", async () => {
  await quiet(async () => {
    let threw = false;
    try {
      await recordEvent(strategyEvent({ strategyId: "s1" }), null);
    } catch (_e) {
      threw = true;
    }
    assert.equal(threw, false, "supabase 为 null 时不应抛错");
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 2027-01-02 事故回归组：签名头分隔符 + 密钥轮换 + 落库失败不吞错。
// 事故链：实现误按 ";" 拆分 Stripe 官方逗号头 → 真实投递全 400 → purchases 永空。
// ─────────────────────────────────────────────────────────────────────────

// 分号头容错（部分代理/遗留工具会发分号格式）→ 仍应接受
test("webhook: 分号分隔头（容错）→ 200", async () => {
  await withStripeSecrets(async () => {
    const rawBody = sampleEvent();
    const ts = Math.floor(Date.now() / 1000);
    const sig = createHmac("sha256", WH_SECRET)
      .update(`${ts}.${rawBody}`)
      .digest("hex");
    const res = makeRes();
    await webhookHandler(
      { method: "POST", headers: { "stripe-signature": `t=${ts};v1=${sig}` }, text: async () => rawBody },
      res
    );
    assert.equal(res.statusCode, 200);
  });
});

// 密钥轮换期：头里同时带两个 v1（其一错误）→ 任一匹配即接受
test("webhook: 轮换期双 v1（其一错）→ 200（任一匹配）", async () => {
  await withStripeSecrets(async () => {
    const rawBody = sampleEvent();
    const ts = Math.floor(Date.now() / 1000);
    const sig = createHmac("sha256", WH_SECRET)
      .update(`${ts}.${rawBody}`)
      .digest("hex");
    const res = makeRes();
    await webhookHandler(
      {
        method: "POST",
        headers: { "stripe-signature": `t=${ts},v1=${sig},v1=${"ab".repeat(32)}` },
        text: async () => rawBody,
      },
      res
    );
    assert.equal(res.statusCode, 200);
  });
});

// 双 v1 全错 → 400（防伪造不变量在轮换格式下仍成立）
test("webhook: 双 v1 全错 → 400", async () => {
  await withStripeSecrets(async () => {
    const rawBody = sampleEvent();
    const ts = Math.floor(Date.now() / 1000);
    const res = makeRes();
    await webhookHandler(
      {
        method: "POST",
        headers: { "stripe-signature": `t=${ts},v1=${"ab".repeat(32)},v1=${"cd".repeat(32)}` },
        text: async () => rawBody,
      },
      res
    );
    assert.equal(res.statusCode, 400);
  });
});

// 落库失败不吞错（章程 §6）：supabase 写 error → handler 500（Stripe 重试 + 投递日志暴露）
test("webhook: supabase 写失败 → 500（不吞错）", async () => {
  const { __setTestServiceClient } = await import("../lib/supabase.js");
  const failingClient = {
    from: () => ({
      upsert: async () => ({ error: { message: "mock write failure" } }),
    }),
  };
  await withStripeSecrets(async () => {
    __setTestServiceClient(failingClient);
    try {
      const rawBody = sampleEvent();
      const res = makeRes();
      await webhookHandler(
        { method: "POST", headers: { "stripe-signature": makeSignature(rawBody) }, text: async () => rawBody },
        res
      );
      assert.equal(res.statusCode, 500, "写失败必须 500，不得吞错回 200");
    } finally {
      __setTestServiceClient(null);
    }
  });
});

// 2027-01-02 第二根因回归：Cloudflare edge 下 req.headers 是 Web Headers 实例，
// 下标访问恒 undefined → 签名头永远"缺失" → 真实投递 100% 400（诊断端点实测
// headerType=Headers / sigViaIndex=undefined 证实）。本测试用真 Headers 实例复现
// 运行时形态：验签必须照常成功。若有人改回下标取头，本测试即红。
test("webhook: Headers 实例头（edge 运行时形态）→ 200 received", async () => {
  await withStripeSecrets(async () => {
    const rawBody = sampleEvent();
    const sig = makeSignature(rawBody);
    const res = makeRes();
    await webhookHandler(
      {
        method: "POST",
        headers: new Headers({ "stripe-signature": sig }),
        text: async () => rawBody,
      },
      res
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.received, true);
  });
});