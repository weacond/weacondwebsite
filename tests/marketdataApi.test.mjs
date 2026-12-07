// tests/marketdataApi.test.mjs — 契约守护 pages/api/marketdata.js（行情端点，§0{gggg} 诚实 live 标注）
//
// 镜像 webVitalsApi/marketplaceApi 范式：覆盖【无网络确定性】分支 + 注入假 fetch。
//   非 GET        → 405
//   无 key        → 200 + live:false + 演示 K 线（零触网）
//   key + 成功    → 200 + live:true + 真实 K 线；只缓存真实数据（第二次请求不触网）
//   key + 失败    → 200 + live:false + 演示 K 线（诚实降级），且【不缓存】（下次立即重试）
//   限流信封      → live:false（Note/1 min limit 不当真实数据放行）
//   FRED          → live 按实际返回内容判定；空结果不缓存
//   fundamentals  → includeFundamentals=true 时透传解析
//   query apiKey  → 本地开发透传：真实数据诚实标 live:true
//
// 环境隔离：清除 ALPHA_VANTAGE_API_KEY / FREDSERIESKEY 走无凭证降级路径。
// 模块级 cache 跨用例存活 → 每个用例用唯一 symbol / fred id 避免串扰。
import test from "node:test";
import assert from "node:assert/strict";
import marketdataHandler from "../pages/api/marketdata.js";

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

// 每个测试用唯一 IP，开新桶，互不串扰
const uniqIp = () => "rl-md-" + Math.random().toString(36).slice(2);

function stubFetch(impl) {
  const orig = globalThis.fetch;
  const state = { calls: 0, urls: [] };
  globalThis.fetch = async (...args) => {
    state.calls += 1;
    state.urls.push(String(args[0]));
    return impl(...args);
  };
  return { state, restore() { globalThis.fetch = orig; } };
}
const okJson = (obj) => ({ ok: true, status: 200, json: async () => obj });
const httpErr = (status) => ({ ok: false, status, json: async () => ({}) });

const avSeries = (closes) => ({
  "Time Series (Daily)": {
    "2024-01-02": { "1. open": "10", "2. high": "11", "3. low": "9", "4. close": String(closes[0]), "5. volume": "100" },
    "2024-01-03": { "1. open": "10", "2. high": "11", "3. low": "9", "4. close": String(closes[1]), "5. volume": "100" },
  },
});

function clearEnv() {
  delete process.env.ALPHA_VANTAGE_API_KEY;
  delete process.env.FREDSERIESKEY;
}

async function get(url, ip) {
  const res = makeRes();
  await marketdataHandler({ method: "GET", url, headers: { "cf-connecting-ip": ip } }, res);
  return res;
}

// 注意：_limiter 是模块级惰性单例，【首个】handler 调用即用当时的 env 缓存限流值。
// 故 429 用例必须在【任何】handler 调用之前运行并设 env（此处 cap=2/min）；
// 其余用例每个唯一 IP 至多 2 次请求，不受影响。

test("marketdata: 超 IP 限流 → 429（默认 30/min，此处设 2；防第三方配额放大）", async () => {
  process.env.MARKETDATA_RATE_LIMIT_PER_MIN = "2";
  try {
    const ip = "rl-md-limit-" + Math.random().toString(36).slice(2);
    let last = null;
    for (let i = 0; i < 3; i++) last = await get("http://localhost/api/marketdata?symbol=RL1", ip);
    assert.equal(last.statusCode, 429, "超过 2/min 后应 429");
    assert.ok(last.headers["Retry-After"] != null, "应带 Retry-After 头");
  } finally {
    delete process.env.MARKETDATA_RATE_LIMIT_PER_MIN;
  }
});

test("marketdata: key + 上游成功 → live:true + 真实 K 线；只缓存真实数据（二次请求不触网）", async () => {
  process.env.ALPHA_VANTAGE_API_KEY = "test-key";
  const stub = stubFetch(async () => okJson(avSeries(["10.5", "11.25"])));
  try {
    const r1 = await get("http://localhost/api/marketdata?symbol=LIVE1", uniqIp());
    assert.equal(r1.statusCode, 200);
    assert.equal(r1.body.live, true, "真实取数成功 → live:true");
    assert.equal(r1.body.count, 2);
    assert.equal(r1.body.candles[1].close, 11.25);
    assert.equal(r1.body.candles[0].close, 10.5, "升序排列");

    const r2 = await get("http://localhost/api/marketdata?symbol=LIVE1", uniqIp());
    assert.equal(r2.body.live, true, "缓存命中仍应 live:true（缓存只含真实数据）");
    assert.equal(stub.state.calls, 1, "第二次请求应命中缓存不触网（防配额放大）");
  } finally { stub.restore(); delete process.env.ALPHA_VANTAGE_API_KEY; }
});

test("marketdata: key + 上游失败 → live:false + 演示 K 线（诚实降级）且不缓存（下次立即重试）", async () => {
  process.env.ALPHA_VANTAGE_API_KEY = "test-key";
  const stub = stubFetch(async () => httpErr(500));
  try {
    const r1 = await get("http://localhost/api/marketdata?symbol=FAIL1", uniqIp());
    assert.equal(r1.statusCode, 200);
    assert.equal(r1.body.live, false, "上游失败绝不得标 live（此前按 key 存在误标）");
    assert.ok(r1.body.count > 300, "应诚实降级演示 K 线");

    const r2 = await get("http://localhost/api/marketdata?symbol=FAIL1", uniqIp());
    assert.equal(stub.state.calls, 2, "失败结果不缓存 → 下次请求立即重试真实源");
    assert.equal(r2.body.live, false);
  } finally { stub.restore(); delete process.env.ALPHA_VANTAGE_API_KEY; }
});

test("marketdata: AV 限流信封（Note）→ live:false（不当真实数据放行）", async () => {
  process.env.ALPHA_VANTAGE_API_KEY = "test-key";
  const stub = stubFetch(async () => okJson({ Note: "Thank you for using Alpha Vantage! rate limited" }));
  try {
    const res = await get("http://localhost/api/marketdata?symbol=LIMIT1", uniqIp());
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.live, false, "限流信封 → 无真实数据 → live:false");
    assert.ok(res.body.count > 300);
  } finally { stub.restore(); delete process.env.ALPHA_VANTAGE_API_KEY; }
});

test("marketdata: FRED → live 按实际返回内容判定；空结果不缓存（下次重试）", async () => {
  clearEnv();
  const stub = stubFetch(async (url) => {
    const u = String(url);
    if (u.includes("series_id=DFF")) return okJson({ DFF: [{ date: "2024-01-02", value: "4.33" }] });
    return okJson({}); // 其余系列/请求 → 空（模拟失败被静默省略）
  });
  try {
    const ok = await get("http://localhost/api/marketdata?fred=DFF,UNRATE", uniqIp());
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.body.type, "fred");
    assert.equal(ok.body.live, true, "至少一个真实系列 → live");
    assert.ok(ok.body.series.DFF, "成功项应在 series 中");
    assert.ok(!ok.body.series.UNRATE, "失败项省略——series 字典即逐项真相");

    const none = await get("http://localhost/api/marketdata?fred=NOPE1", uniqIp());
    assert.equal(none.body.live, false, "全部失败 → live:false（不再按 key 存在判定）");
    const none2 = await get("http://localhost/api/marketdata?fred=NOPE1", uniqIp());
    assert.equal(stub.state.calls, 4, "空 FRED 结果不缓存：2(DFF+UNRATE 逐 id)+1+1");
    assert.equal(none2.body.live, false);
  } finally { stub.restore(); }
});

test("marketdata: includeFundamentals=true → 透传解析（AV OVERVIEW → 统一形状）", async () => {
  process.env.ALPHA_VANTAGE_API_KEY = "test-key";
  const stub = stubFetch(async (url) => {
    const u = String(url);
    if (u.includes("function=OVERVIEW")) {
      return okJson({ Name: "Test Co", PEFork: "12.3", MarketCapitalization: "1000000" });
    }
    return okJson(avSeries(["10", "11"]));
  });
  try {
    const res = await get("http://localhost/api/marketdata?symbol=FUND1&includeFundamentals=true", uniqIp());
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.live, true);
    assert.equal(res.body.fundamentals.symbol, "FUND1");
    assert.equal(res.body.fundamentals.peRatio, 12.3);
    assert.equal(res.body.fundamentals.name, "Test Co");
    assert.equal(res.body.fundamentals.live, true);
  } finally { stub.restore(); delete process.env.ALPHA_VANTAGE_API_KEY; }
});

test("marketdata: 无服务端 key 但 query apiKey 透传（本地开发）→ 真实数据诚实标 live:true", async () => {
  clearEnv();
  const stub = stubFetch(async () => okJson(avSeries(["20.5", "21"])));
  try {
    const res = await get("http://localhost/api/marketdata?symbol=DEV1&apiKey=dev-key", uniqIp());
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.live, true, "query key 取到真实数据 → live:true 诚实");
    assert.equal(res.body.count, 2);
  } finally { stub.restore(); }
});

test("marketdata: 非 GET → 405", async () => {
  clearEnv();
  const res = makeRes();
  await marketdataHandler({ method: "POST", url: "http://localhost/api/marketdata", headers: {} }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.body.error, "Method Not Allowed");
});

test("marketdata: 无 key → 200 + live:false + 演示 K 线（零触网）", async () => {
  clearEnv();
  const stub = stubFetch(async () => { throw new Error("must not touch network"); });
  try {
    const res = await get("http://localhost/api/marketdata?symbol=NOKEY1", uniqIp());
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.live, false, "无 key → 诚实 live:false");
    assert.ok(res.body.count > 300, "应降级 ~365 天演示 K 线");
    assert.equal(stub.state.calls, 0, "无 key 不应触网");
  } finally { stub.restore(); }
});