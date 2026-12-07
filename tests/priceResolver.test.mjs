// tests/priceResolver.test.mjs — ticker 集合 → 现价映射（纯编排，fetchCandles 注入，无网络）
import { test } from "node:test";
import assert from "node:assert/strict";
import { resolvePrices, lastClose } from "../lib/priceResolver.js";
import { runAlertEvaluation } from "../lib/alertDispatch.js";

// ── lastClose ─────────────────────────────────────────────────────────────
test("lastClose: 取最后一根 close / 空 / 非法", () => {
  assert.equal(lastClose([{ close: 1 }, { close: 2 }, { close: 3 }]), 3);
  assert.equal(lastClose([]), null);
  assert.equal(lastClose(null), null);
  assert.equal(lastClose([{ close: "x" }, { close: null }]), null);
});

// ── resolvePrices ─────────────────────────────────────────────────────────
test("resolvePrices: 归一化大写 + 去重", async () => {
  const seen = [];
  const r = await resolvePrices(["spy", "SPY", "aapl"], {
    fetchCandles: async (sym) => {
      seen.push(sym);
      return [{ close: 100 + sym.charCodeAt(0) }];
    },
  });
  // 去重后只取 SPY + AAPL 各一次
  assert.deepEqual(r.requested, ["SPY", "AAPL"]);
  assert.equal(seen.length, 2);
  assert.equal(r.live, true);
  assert.ok("SPY" in r.prices && "AAPL" in r.prices);
});

test("resolvePrices: 逐 ticker 失败不阻断其余（graceful + 计数）", async () => {
  const r = await resolvePrices(["OK", "BOOM", "ALSO_OK"], {
    fetchCandles: async (sym) => {
      if (sym === "BOOM") throw new Error("upstream down");
      return [{ close: 42 }];
    },
  });
  assert.ok("OK" in r.prices && "ALSO_OK" in r.prices);
  assert.ok(!("BOOM" in r.prices));
  assert.deepEqual(r.missing, ["BOOM"]);
  assert.equal(r.errors, 1);
  assert.equal(r.live, true); // 有取到即 live
});

test("resolvePrices: 空集合 / 无取数器 → 安全空结果", async () => {
  const a = await resolvePrices([], { fetchCandles: async () => [] });
  assert.deepEqual(a.prices, {});
  assert.equal(a.live, false);
  const b = await resolvePrices(["SPY"], {}); // 不传 fetchCandles → 不走默认(避免触发网络 import)
  // 不传 fetchCandles 但 tickers 非空 → 走默认惰性 import；用空集合验证无取数路径更稳，故断言 requested 保留
  assert.deepEqual(b.requested, ["SPY"]);
  assert.equal(a.requested.length, 0);
});

test("resolvePrices: close 为 null/NaN 的 ticker 计入 missing", async () => {
  const r = await resolvePrices(["A", "B"], {
    fetchCandles: async (sym) => (sym === "A" ? [{ close: NaN }] : [{ close: 7 }]),
  });
  assert.deepEqual(r.missing, ["A"]);
  assert.ok(!("A" in r.prices));
  assert.equal(r.errors, 0); // 没抛，只是取不到价
});

test("resolvePrices: concurrency=1 仍正确（串行也能跑通）", async () => {
  const r = await resolvePrices(["A", "B", "C"], {
    concurrency: 1,
    fetchCandles: async (sym) => [{ close: Number(sym.charCodeAt(0)) }],
  });
  assert.equal(Object.keys(r.prices).length, 3);
  assert.equal(r.live, true);
});

// ── 端到端：resolvePrices → runAlertEvaluation（主线拼接）─────────────────
test("端到端: 取价 → 评估 → 分发", async () => {
  const alerts = [
    { ticker: "AAA", direction: "above", price: 10 },
    { ticker: "BBB", direction: "below", price: 100 },
  ];
  const { prices } = await resolvePrices(["AAA", "BBB"], {
    fetchCandles: async (sym) => [{ close: sym === "AAA" ? 11 : 99 }],
  });
  let sent = 0;
  const s = await runAlertEvaluation({
    alerts,
    prices,
    subscriptions: [{ endpoint: "e1" }],
    send: async () => {
      sent += 1;
      return 1;
    },
  });
  assert.equal(s.fired, 2); // AAA≥10(11) 且 BBB≤100(99) 都触发
  assert.equal(s.dispatched, 2); // 2 触发 × 1 订阅
  assert.equal(sent, 2);
  assert.equal(s.preview, false);
});

test("端到端: 取价全失败 → 无触发 → preview", async () => {
  const { prices } = await resolvePrices(["AAA"], {
    fetchCandles: async () => {
      throw new Error("down");
    },
  });
  const s = await runAlertEvaluation({
    alerts: [{ ticker: "AAA", direction: "above", price: 10 }],
    prices, // {} 缺价
    subscriptions: [{ endpoint: "e1" }],
    send: async () => 1,
  });
  assert.equal(s.fired, 0);
  assert.equal(s.reason, "nothing_fired");
  assert.equal(s.preview, true);
});
// ── §0{gggg} 默认严格取数（stub fetch，不触真网）─────────────────────────────────
// 生产默认取数器已换成 fetchRealCandlesStrict：上游失败必抛错 → 计入 missing/errors，
// 绝不静默降级 mock（否则告警管线会基于随机游走假价推送 live:true 的告警）。
function stubFetch(impl) {
  const orig = globalThis.fetch;
  const state = { calls: 0 };
  globalThis.fetch = async (...args) => { state.calls += 1; return impl(...args); };
  return { state, restore() { globalThis.fetch = orig; } };
}
const avOkSeries = {
  "Time Series (Daily)": {
    "2024-01-02": { "1. open": "10", "2. high": "11", "3. low": "9", "4. close": "42.5", "5. volume": "100" },
  },
};

test("resolvePrices: 默认严格 — 上游成功 → 真实价 + live:true", async () => {
  const stub = stubFetch(async () => ({ ok: true, status: 200, json: async () => avOkSeries }));
  try {
    const r = await resolvePrices(["strict1"], { apiKey: "test-key" });
    assert.equal(r.live, true);
    assert.equal(r.prices.STRICT1, 42.5);
    assert.equal(stub.state.calls, 1);
  } finally { stub.restore(); }
});

test("resolvePrices: 默认严格 — 上游失败 → missing + errors，live:false（绝不假价）", async () => {
  const stub = stubFetch(async () => ({ ok: false, status: 500, json: async () => ({}) }));
  try {
    const r = await resolvePrices(["STRICT2"], { apiKey: "test-key" });
    assert.equal(r.live, false);
    assert.deepEqual(r.missing, ["STRICT2"]);
    assert.equal(r.errors, 1);
    assert.deepEqual(r.prices, {});
  } finally { stub.restore(); }
});

test("resolvePrices: 默认严格 — 无 key → 内部抛错计入 missing（不触网）", async () => {
  const stub = stubFetch(async () => { throw new Error("must not touch network"); });
  try {
    const r = await resolvePrices(["STRICT3"], {});
    assert.equal(r.live, false);
    assert.deepEqual(r.missing, ["STRICT3"]);
    assert.equal(r.errors, 1);
    assert.equal(stub.state.calls, 0);
  } finally { stub.restore(); }
});
