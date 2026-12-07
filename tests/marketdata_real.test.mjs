// tests/marketdata_real.test.mjs — lib/marketdata_real.js 单元测试
//
// 重点验证「优雅降级」设计：无密钥 / 上游失败时绝不臆造数据，
// 而是回退到带 live:false 标记的演示值；缺失/"-" 字段一律转 null（不编造）。
// 仅测降级分支（不触网）：无 apiKey、非法 symbol 都在网络请求前短路返回 mock。
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseOverview, fetchFundamentals, fetchRealCandles, fetchRealCandlesStrict, generateMockCandlesFallback } from "../lib/marketdata_real.js";

test("parseOverview：raw 为 null / 非对象 → 默认形状（数值全 null，live:true）", () => {
  for (const raw of [null, undefined, 42, "x", []]) {
    const o = parseOverview("AAPL", raw);
    assert.equal(o.symbol, "AAPL");
    assert.equal(o.live, true);
    assert.equal(o.source, "alphaVantage");
    for (const k of ["name", "sector", "peRatio", "pbRatio", "roe", "marketCap", "dividendYield", "beta"]) {
      assert.equal(o[k], null, `${k} 应为 null (${JSON.stringify(raw)})`);
    }
  }
});

test("parseOverview：AV 字段映射 + 类型转换", () => {
  const o = parseOverview("AAPL", {
    PEFork: "15.5",
    PriceToBookRatio: "2.8",
    ROE: "0.22",
    MarketCapitalization: "3000000000000",
    DividendYield: "0.015",
    Beta: "1.2",
    Name: "Apple Inc",
    Sector: "Technology",
  });
  assert.equal(o.peRatio, 15.5);
  assert.equal(o.pbRatio, 2.8);
  assert.equal(o.roe, 0.22);
  assert.equal(o.marketCap, 3000000000000);
  assert.equal(o.dividendYield, 0.015);
  assert.equal(o.beta, 1.2);
  assert.equal(o.name, "Apple Inc");
  assert.equal(o.sector, "Technology");
});

test("parseOverview：'-' 空占位 / 空串 / 非数字 → null（绝不臆造）", () => {
  const o = parseOverview("AAPL", {
    PEFork: "-",
    ROE: null,
    Beta: "N/A",
    Name: "",
    Sector: "",
  });
  assert.equal(o.peRatio, null);
  assert.equal(o.roe, null);
  assert.equal(o.beta, null);
  assert.equal(o.name, null);
  assert.equal(o.sector, null);
});

test("fetchFundamentals：非法 symbol → 演示降级（live:false，不触网）", async () => {
  const r = await fetchFundamentals("AAPL!", undefined);
  assert.equal(r.live, false);
  assert.equal(r.source, "mock");
  assert.equal(r.symbol, "AAPL!");
  assert.ok(typeof r.peRatio === "number", "演示值应为确定的数值");
});

test("fetchFundamentals：合法 symbol 但无密钥 → 演示降级（不触网）", async () => {
  const r = await fetchFundamentals("AAPL", undefined);
  assert.equal(r.live, false);
  assert.equal(r.source, "mock");
  assert.equal(r.symbol, "AAPL");
});

test("fetchFundamentals：缺省 symbol → 归一为 SPY 后降级", async () => {
  const r = await fetchFundamentals(undefined, undefined);
  assert.equal(r.live, false);
  assert.equal(r.symbol, "SPY");
});
// ── §0{gggg} 严格取数 fetchRealCandlesStrict + 诚实标注 ─────────────────────────────
// 注入假 fetch，覆盖「上游失败必抛错」契约——这是 /api/marketdata 的 live 字段与
// priceResolver 告警取价的地基（此前 fetchRealCandles 静默回退 mock，mock 会冒充 live）。
const avOk = {
  "Time Series (Daily)": {
    "2024-01-03": { "1. open": "10.0", "2. high": "11.0", "3. low": "9.0", "4. close": "10.5", "5. volume": "1000" },
    "2024-01-02": { "1. open": "9.5", "2. high": "10.5", "3. low": "9.0", "4. close": "10.0", "5. volume": "900" },
  },
};

function stubFetch(impl) {
  const orig = globalThis.fetch;
  const state = { calls: 0 };
  globalThis.fetch = async (...args) => {
    state.calls += 1;
    return impl(...args);
  };
  return { state, restore() { globalThis.fetch = orig; } };
}
const okJson = (obj) => ({ ok: true, status: 200, json: async () => obj });
const httpErr = (status) => ({ ok: false, status, json: async () => ({}) });

test("fetchRealCandlesStrict：无 key → 抛 missing_api_key（不触网）", async () => {
  const stub = stubFetch(() => { throw new Error("must not touch network"); });
  try {
    await assert.rejects(fetchRealCandlesStrict({ symbol: "SPY" }), /missing_api_key/);
    assert.equal(stub.state.calls, 0);
  } finally { stub.restore(); }
});

test("fetchRealCandlesStrict：上游成功 → 已校验 candles（升序）", async () => {
  const stub = stubFetch(async () => okJson(avOk));
  try {
    const candles = await fetchRealCandlesStrict({ symbol: "SPY", apiKey: "k" });
    assert.equal(candles.length, 2);
    assert.equal(candles[0].close, 10.0); // 01-02 在前（升序）
    assert.equal(candles[1].close, 10.5);
    assert.ok(candles[0].date < candles[1].date);
  } finally { stub.restore(); }
});

test("fetchRealCandlesStrict：限流信封（Note）→ 抛错（不当空序列放行）", async () => {
  const stub = stubFetch(async () => okJson({ Note: "Thank you for using Alpha Vantage! Our standard API rate limit is 25 requests per day." }));
  try {
    await assert.rejects(fetchRealCandlesStrict({ symbol: "SPY", apiKey: "k" }), /25 requests per day/);
  } finally { stub.restore(); }
});

test("fetchRealCandlesStrict：HTTP 500 → 抛错", async () => {
  const stub = stubFetch(async () => httpErr(500));
  try {
    await assert.rejects(fetchRealCandlesStrict({ symbol: "SPY", apiKey: "k" }), /HTTP 500/);
  } finally { stub.restore(); }
});

test("fetchRealCandlesStrict：空 Time Series → 抛错（不返回空序列冒充成功）", async () => {
  const stub = stubFetch(async () => okJson({ "Time Series (Daily)": {} }));
  try {
    await assert.rejects(fetchRealCandlesStrict({ symbol: "SPY", apiKey: "k" }), /no valid candles/);
  } finally { stub.restore(); }
});

test("fetchRealCandlesStrict：NaN 行被过滤；全行无效 → 抛错", async () => {
  const mixed = {
    "Time Series (Daily)": {
      "2024-01-02": { "1. open": "10", "2. high": "11", "3. low": "9", "4. close": "10.5", "5. volume": "100" },
      "2024-01-03": { "1. open": "abc", "2. high": "11", "3. low": "9", "4. close": "10", "5. volume": "100" },
    },
  };
  const stub1 = stubFetch(async () => okJson(mixed));
  try {
    const candles = await fetchRealCandlesStrict({ symbol: "SPY", apiKey: "k" });
    assert.equal(candles.length, 1, "NaN 行应被过滤");
  } finally { stub1.restore(); }

  const allBad = {
    "Time Series (Daily)": {
      "2024-01-02": { "1. open": "abc", "2. high": "11", "3. low": "9", "4. close": "10", "5. volume": "100" },
    },
  };
  const stub2 = stubFetch(async () => okJson(allBad));
  try {
    await assert.rejects(fetchRealCandlesStrict({ symbol: "SPY", apiKey: "k" }), /no valid candles/);
  } finally { stub2.restore(); }
});

test("fetchRealCandles（非严格）：上游失败 → 仍静默 mock 降级（演示场景契约不变）", async () => {
  const stub = stubFetch(async () => okJson({ Note: "rate limited" }));
  try {
    const candles = await fetchRealCandles({ symbol: "SPY", apiKey: "k" });
    assert.ok(Array.isArray(candles) && candles.length > 300, "应降级到 ~365 天演示 K 线");
  } finally { stub.restore(); }
});

test("generateMockCandlesFallback：已导出且生成 365 天随机游走（close 均有效）", () => {
  const candles = generateMockCandlesFallback("SPY");
  assert.ok(candles.length >= 360 && candles.length <= 370);
  assert.ok(candles.every((c) => Number.isFinite(c.close) && c.close > 0));
});
