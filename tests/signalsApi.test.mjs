// tests/signalsApi.test.mjs — 契约守护 pages/api/signals.js（§0{hhhh} 真实行情接线）
//
// 镜像 marketdataApi.test.mjs 范式：覆盖【无网络确定性】分支 + 注入假 fetch。
//   非 GET        → 405
//   无 key        → 200 + dataMode:estimated + liveCount:0（零触网，演示分）
//   key + 成功    → 200 + dataMode:live + liveCount:6；只缓存全 live（二次请求不触网）
//   key + 部分成功 → dataMode:partial + liveCount 如实；partial【不缓存】（下次立即重试）
//   key + 失败    → 200 + dataMode:estimated（诚实降级，绝不冒充 live）
//   限流信封      → estimated（AV Note 不当真实数据）
//   超 IP 限流    → 429（SIGNALS_RATE_LIMIT_PER_MIN，防 6×AV 配额放大）
//
// 环境隔离：清除 ALPHA_VANTAGE_API_KEY 走无凭证降级路径；每个用例用唯一 IP 开新桶。
// 模块级 cache 跨用例存活 → live 用例先跑（缓存只含全 live，不污染后续失败用例）。
import test from "node:test";
import assert from "node:assert/strict";
import signalsHandler from "../pages/api/signals.js";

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

const uniqIp = () => "rl-sig-" + Math.random().toString(36).slice(2);

function stubFetch(impl) {
  const orig = globalThis.fetch;
  const state = { calls: 0 };
  globalThis.fetch = async (...args) => {
    state.calls += 1;
    return impl(...args);
  };
  return { state, restore() { globalThis.fetch = orig; } };
}

// 60 根合法日期的升序 K 线（单调涨 → 共识偏多 → 真实分 ≠ 演示分）
function avSeries() {
  const ts = {};
  for (let i = 0; i < 60; i++) {
    const d = new Date(Date.UTC(2026, 0, 2) + i * 86400000).toISOString().slice(0, 10);
    const c = 100 + i;
    ts[d] = { "1. open": String(c), "2. high": String(c + 0.5), "3. low": String(c - 0.5), "4. close": String(c), "5. volume": "100" };
  }
  return { "Time Series (Daily)": ts };
}

async function get(url, ip) {
  const res = makeRes();
  await signalsHandler({ method: "GET", url, headers: { "cf-connecting-ip": ip } }, res);
  return res;
}

// 每个用例前清空模块级 cache（防 live 用例缓存污染后续失败用例——镜像 marketdata 钩子）
function resetCache() {
  signalsHandler.__clearCache?.();
}

// 注意：_limiter 是模块级惰性单例，【首个】handler 调用即用当时的 env 缓存限流值。
// 429 用例必须在【任何】handler 调用之前运行并设 env（此处 cap=2/min）。

test("signals: 超 IP 限流 → 429（默认 6/min，此处设 2；防 6×AV 配额放大）", async () => {
  process.env.SIGNALS_RATE_LIMIT_PER_MIN = "2";
  try {
    const ip = "rl-sig-limit-" + Math.random().toString(36).slice(2);
    let last = null;
    for (let i = 0; i < 3; i++) last = await get("http://localhost/api/signals", ip);
    assert.equal(last.statusCode, 429, "超过 2/min 后应 429");
    assert.ok(last.headers["Retry-After"] != null, "应带 Retry-After 头");
  } finally {
    delete process.env.SIGNALS_RATE_LIMIT_PER_MIN;
  }
});

test("signals: 非 GET → 405", async () => {
  resetCache();
  delete process.env.ALPHA_VANTAGE_API_KEY;
  const res = makeRes();
  await signalsHandler({ method: "POST", url: "http://localhost/api/signals", headers: {} }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.body.error, "Method Not Allowed");
});

test("signals: key + 上游成功 → dataMode:live + liveCount:6；只缓存全 live（二次不触网）", async () => {
  resetCache();
  process.env.ALPHA_VANTAGE_API_KEY = "test-key";
  const stub = stubFetch(async () => ({ ok: true, status: 200, json: async () => avSeries() }));
  try {
    const r1 = await get("http://localhost/api/signals", uniqIp());
    assert.equal(r1.statusCode, 200);
    assert.equal(r1.body.dataMode, "live", "全量成功 → live");
    assert.equal(r1.body.liveCount, 6);
    assert.ok(r1.body.signals.every((s) => s.live === true));
    assert.ok(r1.body.signals.every((s) => s.dataMode === "live"), "逐标 dataMode 透传");

    const r2 = await get("http://localhost/api/signals", uniqIp());
    assert.equal(r2.body.dataMode, "live", "缓存命中仍 live");
    assert.equal(stub.state.calls, 6, "第二次请求应命中缓存（6 标的一次取数，不重复触网）");
  } finally {
    stub.restore();
    delete process.env.ALPHA_VANTAGE_API_KEY;
  }
});

test("signals: key + 上游失败 → dataMode:estimated（诚实降级，绝不冒充 live）", async () => {
  resetCache();
  process.env.ALPHA_VANTAGE_API_KEY = "test-key";
  const stub = stubFetch(async () => ({ ok: false, status: 500, json: async () => ({}) }));
  try {
    const res = await get("http://localhost/api/signals", uniqIp());
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.dataMode, "estimated", "上游失败绝不得标 live");
    assert.equal(res.body.liveCount, 0);
    assert.ok(res.body.signals.every((s) => s.live === false));
  } finally {
    stub.restore();
    delete process.env.ALPHA_VANTAGE_API_KEY;
  }
});

test("signals: key + 部分成功 → dataMode:partial + liveCount 如实；partial 不缓存（下次重试）", async () => {
  resetCache();
  process.env.ALPHA_VANTAGE_API_KEY = "test-key";
  const stub = stubFetch(async () => {
    const n = stub.state.calls;
    if (n <= 3) return { ok: true, status: 200, json: async () => avSeries() };
    return { ok: false, status: 429, json: async () => ({}) };
  });
  try {
    const res = await get("http://localhost/api/signals", uniqIp());
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.dataMode, "partial", "部分成功 → partial（不冒充 live/estimated）");
    assert.ok(res.body.liveCount > 0 && res.body.liveCount < 6, `liveCount 应介于 1-5，got ${res.body.liveCount}`);
    const liveFlags = res.body.signals.map((s) => s.live);
    assert.equal(liveFlags.filter(Boolean).length, res.body.liveCount, "liveCount 与逐标 live 一致");

    const res2 = await get("http://localhost/api/signals", uniqIp());
    assert.equal(stub.state.calls, 12, "partial 不缓存 → 下次请求立即重试真实源（6+6）");
    // 重试后 stub 仍全失败（calls 7-12 > 3）→ estimated；契约核心是「重试发生」而非结果
    assert.equal(res2.body.dataMode, "estimated", "重试后仍诚实（全失败 → estimated）");
  } finally {
    stub.restore();
    delete process.env.ALPHA_VANTAGE_API_KEY;
  }
});

test("signals: AV 限流信封（Note）→ estimated（不当真实数据放行）", async () => {
  resetCache();
  process.env.ALPHA_VANTAGE_API_KEY = "test-key";
  const stub = stubFetch(async () => ({
    ok: true,
    status: 200,
    json: async () => ({ Note: "Thank you for using Alpha Vantage! rate limited" }),
  }));
  try {
    const res = await get("http://localhost/api/signals", uniqIp());
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.dataMode, "estimated", "限流信封 → 无真实数据 → estimated");
    assert.equal(res.body.liveCount, 0);
  } finally {
    stub.restore();
    delete process.env.ALPHA_VANTAGE_API_KEY;
  }
});

test("signals: 无 key → 200 + dataMode:estimated + liveCount:0（零触网）", async () => {
  resetCache();
  delete process.env.ALPHA_VANTAGE_API_KEY;
  const stub = stubFetch(async () => {
    throw new Error("must not touch network");
  });
  try {
    const res = await get("http://localhost/api/signals", uniqIp());
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.dataMode, "estimated", "无 key → 诚实 estimated");
    assert.equal(res.body.liveCount, 0);
    assert.equal(res.body.count, 6);
    assert.ok(res.body.signals.every((s) => s.live === false));
    assert.equal(stub.state.calls, 0, "无 key 不应触网");
  } finally {
    stub.restore();
  }
});