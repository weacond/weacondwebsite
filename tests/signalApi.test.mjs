// tests/signalApi.test.mjs — 信号 API 数据层单元测试
import assert from "node:assert/strict";
import { test as t } from "node:test";
import {
  buildSignalApi,
  buildSignalApiLive,
  DEFAULT_UNIVERSE,
  DEFAULT_WEIGHTS,
  enrichWithLiveTechnicals,
  technicalScoreFromCandles,
  mapWithConcurrency,
} from "../lib/signalApi.js";

t("默认返回 6 个信号，count 正确", () => {
  const r = buildSignalApi();
  assert.equal(r.count, 6);
  assert.equal(r.signals.length, 6);
});
t("signals 按 probOfProfit 降序", () => {
  const r = buildSignalApi();
  for (let i = 1; i < r.signals.length; i++)
    assert.ok(r.signals[i - 1].probOfProfit >= r.signals[i].probOfProfit, "降序");
});
t("topWin = 首位信号", () => {
  const r = buildSignalApi();
  assert.equal(r.topWin.ticker, r.signals[0].ticker);
  assert.equal(r.topWin.probOfProfit, r.signals[0].probOfProfit);
});
t("每个信号含胜率/置信区间/假设/rationale", () => {
  const r = buildSignalApi();
  for (const s of r.signals) {
    assert.ok(s.probOfProfit >= 0 && s.probOfProfit <= 1, "probOfProfit 在 [0,1]");
    assert.equal(s.confidenceBand.length, 2, "95% 区间 2 端");
    assert.equal(typeof s.highWin, "boolean", "highWin 布尔");
    assert.ok(Array.isArray(s.assumptions) && s.assumptions.length >= 4, "假设清单");
    assert.ok(s.rationale && s.rationale.fundamental, "含 rationale(可解释)");
    assert.ok(s.score >= 0 && s.score <= 100, "score 是 0-100 尺度");
  }
});
t("avgProbOfProfit 在 [0,1]", () => {
  const r = buildSignalApi();
  assert.ok(r.avgProbOfProfit >= 0 && r.avgProbOfProfit <= 1);
});
t("确定性：相同 generatedAt → 相同输出", () => {
  const a = buildSignalApi(DEFAULT_UNIVERSE, DEFAULT_WEIGHTS, { generatedAt: "2026-01-01T00:00:00.000Z" });
  const b = buildSignalApi(DEFAULT_UNIVERSE, DEFAULT_WEIGHTS, { generatedAt: "2026-01-01T00:00:00.000Z" });
  assert.deepEqual(a.signals, b.signals);
});
t("dataMode 默认 estimated，可覆盖为 live", () => {
  assert.equal(buildSignalApi().dataMode, "estimated");
  assert.equal(buildSignalApi(undefined, undefined, { dataMode: "live" }).dataMode, "live");
});
t("空标的池 → count 0、topWin null、avg 0", () => {
  const r = buildSignalApi([], DEFAULT_WEIGHTS);
  assert.equal(r.count, 0);
  assert.equal(r.topWin, null);
  assert.equal(r.avgProbOfProfit, 0);
});
t("输出不泄密（无 api key / 凭据字段）", () => {
  const json = JSON.stringify(buildSignalApi());
  assert.ok(!/api[_-]?key|secret|token/i.test(json), "不应含密钥字段名");
});
t("含免责声明", () => {
  const r = buildSignalApi();
  assert.ok(/非投资建议/.test(r.disclaimer), "含免责");
});

// ── §0{hhhh} 真实行情接线 + 诚信契约 ─────────────────────────────────────────────
// buildSignalApi({ enrich })：注入 enrich 隔离网络；enrichWithLiveTechnicals /
// technicalScoreFromCandles / mapWithConcurrency 为纯逻辑，注入假 fetch 确定性覆盖。

// 升序 60 根趋势 K 线（构造确定性指标票）
function makeCandles(n = 60, dir = 1) {
  const candles = [];
  let base = 100;
  for (let i = 0; i < n; i++) {
    const drift = dir * 0.5;
    const open = base;
    const close = base + drift + ((i % 3) - 1) * 0.3;
    const high = Math.max(open, close) + 0.4;
    const low = Math.min(open, close) - 0.4;
    candles.push({ date: `2026-01-${String(i + 1).padStart(2, "0")}`, open, high, low, close, volume: 1e6 });
    base = close;
  }
  return candles;
}

function stubFetch(impl) {
  const orig = globalThis.fetch;
  const state = { calls: 0 };
  globalThis.fetch = async (...args) => { state.calls += 1; return impl(...args); };
  return { state, restore() { globalThis.fetch = orig; } };
}
const avJson = (closes) => ({
  ok: true, status: 200,
  json: async () => ({
    // 合法 ISO 日期（UTC 递增，跨月安全）——旧版 `2026-01-${i+1}` 会在 i≥31 产生
    // "2026-01-32" 等无效日期 → new Date().toISOString() 抛 Invalid time value。
    "Time Series (Daily)": Object.fromEntries(
      closes.map((c, i) => [new Date(Date.UTC(2026, 0, 2) + i * 86400000).toISOString().slice(0, 10), {
        "1. open": String(c), "2. high": String(c + 0.5), "3. low": String(c - 0.5), "4. close": String(c), "5. volume": "100",
      }])
    ),
  }),
});

t("technicalScoreFromCandles：单调升趋势 → 共识偏多 → 分数 > 0.5 且有界", () => {
  const up = technicalScoreFromCandles(makeCandles(60, 1));
  assert.ok(up > 0.5, `升势分应 > 0.5，got ${up}`);
  assert.ok(up <= 1);
  const down = technicalScoreFromCandles(makeCandles(60, -1));
  assert.ok(down < 0.5, `降势分应 < 0.5，got ${down}`);
  assert.ok(down >= 0);
});
t("technicalScoreFromCandles：数据不足（<26）→ 0.5（neutral 诚实默认，不是 NaN）", () => {
  assert.equal(technicalScoreFromCandles(makeCandles(10, 1)), 0.5);
  assert.equal(technicalScoreFromCandles([]), 0.5);
});
t("technicalScoreFromCandles：历史 NaN bug 回归——输出必须是有限数（绝不允许 NaN）", () => {
  for (const cs of [makeCandles(60, 1), makeCandles(60, -1), makeCandles(10), []]) {
    const s = technicalScoreFromCandles(cs);
    assert.ok(Number.isFinite(s), `score 必须有限，got ${s}`);
  }
});
t("mapWithConcurrency：同序返回 + 并发上限生效 + 空数组安全", async () => {
  const items = [1, 2, 3, 4, 5, 6];
  let running = 0, maxRunning = 0;
  const results = await mapWithConcurrency(items, 2, async (x) => {
    running += 1;
    maxRunning = Math.max(maxRunning, running);
    await new Promise((r) => setTimeout(r, 5));
    running -= 1;
    return x * 10;
  });
  assert.deepEqual(results, [10, 20, 30, 40, 50, 60], "结果与输入同序");
  assert.ok(maxRunning <= 2, `并发应 ≤2，max=${maxRunning}`);
  assert.deepEqual(await mapWithConcurrency([], 3, async (x) => x), []);
t("enrichWithLiveTechnicals：无 key → 不触网，全 live:false，保留演示分（非 null）", async () => {
  const prev = process.env.ALPHA_VANTAGE_API_KEY;
  delete process.env.ALPHA_VANTAGE_API_KEY;
  const stub = stubFetch(async () => { throw new Error("must not touch network"); });
  try {
    const r = await enrichWithLiveTechnicals(DEFAULT_UNIVERSE.slice(0, 3), { apiKey: null });
    assert.equal(r.liveCount, 0);
    assert.equal(r.total, 3);
    assert.equal(stub.state.calls, 0);
    for (const u of r.universe) {
      assert.equal(u.live, false);
      assert.ok(typeof u.technicalScore === "number", "演示分必须保留（computeSignalScore 需要数值）");
    }
  } finally { stub.restore(); if (prev !== undefined) process.env.ALPHA_VANTAGE_API_KEY = prev; }
});

t("enrichWithLiveTechnicals：key + 上游失败 → live:false，演示分保留（诚信降级）", async () => {
  const stub = stubFetch(async () => ({ ok: false, status: 500, json: async () => ({}) }));
  try {
    const r = await enrichWithLiveTechnicals(DEFAULT_UNIVERSE.slice(0, 2), { apiKey: "test-key" });
    assert.equal(r.liveCount, 0);
    for (const u of r.universe) {
      assert.equal(u.live, false);
      assert.ok(Number.isFinite(u.technicalScore), "绝不允许 null/NaN 穿透到 computeSignalScore");
    }
  } finally { stub.restore(); }
});

t("enrichWithLiveTechnicals：key + 成功 → live:true + 真实重算分（非演示分原值）", async () => {
  const stub = stubFetch(async () => avJson(Array.from({ length: 60 }, (_, i) => 100 + i))); // 单调升
  try {
    const uni = [{ ticker: "SPY", name: "S&P 500", technicalScore: 0.5 }];
    const r = await enrichWithLiveTechnicals(uni, { apiKey: "test-key" });
    assert.equal(r.liveCount, 1);
    assert.equal(r.universe[0].live, true);
    assert.ok(r.universe[0].technicalScore > 0.5, "真实升势分应 > 0.5");
    assert.notEqual(r.universe[0].technicalScore, 0.5, "必须是重算分而非演示分");
  } finally { stub.restore(); }
});

t("enrichWithLiveTechnicals：部分成功 → liveCount 如实计数（partial 语义）", async () => {
  const stub = stubFetch(async (url) => {
    const u = String(url);
    if (u.includes("symbol=SPY")) return avJson(Array.from({ length: 60 }, (_, i) => 100 + i));
    return { ok: false, status: 429, json: async () => ({}) }; // QQQ 限流
  });
  try {
    const uni = [
      { ticker: "SPY", name: "S&P 500", technicalScore: 0.5 },
      { ticker: "QQQ", name: "NASDAQ 100", technicalScore: 0.5 },
    ];
    const r = await enrichWithLiveTechnicals(uni, { apiKey: "test-key" });
    assert.equal(r.liveCount, 1, "只有 SPY 成功");
    assert.equal(r.universe[0].live, true);
    assert.equal(r.universe[1].live, false);
    assert.ok(Number.isFinite(r.universe[1].technicalScore), "失败标保留演示分");
  } finally { stub.restore(); }
});

t("buildSignalApiLive({enrich})：enrich 注入网络隔离，live 字段逐标透传 + dataMode 三态", async () => {
  const r1 = await buildSignalApiLive(DEFAULT_UNIVERSE, DEFAULT_WEIGHTS, {
    dataMode: "live",
    enrich: async (uni) => ({ universe: uni.map((u) => ({ ...u, technicalScore: 0.9, live: true })), liveCount: uni.length, total: uni.length }),
  });
  assert.equal(r1.dataMode, "live");
  assert.ok(r1.signals.every((s) => s.live === true && s.dataMode === "live"));
  assert.equal(r1.liveCount, DEFAULT_UNIVERSE.length);

  const r2 = await buildSignalApiLive(DEFAULT_UNIVERSE, DEFAULT_WEIGHTS, {
    dataMode: "estimated",
    enrich: async (uni) => ({ universe: uni.map((u) => ({ ...u, live: false })), liveCount: 0, total: uni.length }),
  });
  assert.equal(r2.dataMode, "estimated");
  assert.ok(r2.signals.every((s) => s.live === false));
  assert.equal(r2.liveCount, 0);

  // partial：一半 live → dataMode 自动判 partial（不显式传 dataMode）
  const r3 = await buildSignalApiLive(DEFAULT_UNIVERSE.slice(0, 4), DEFAULT_WEIGHTS, {
    enrich: async (uni) => ({
      universe: uni.map((u, i) => ({ ...u, live: i < 2 })),
      liveCount: 2, total: uni.length,
    }),
  });
  assert.equal(r3.dataMode, "partial");
  assert.equal(r3.liveCount, 2);
});

t("buildSignalApi：未注入 enrich → 纯函数确定性不变（向后兼容）", () => {
  const a = buildSignalApi(DEFAULT_UNIVERSE, DEFAULT_WEIGHTS, { generatedAt: "2026-01-01T00:00:00.000Z" });
  const b = buildSignalApi(DEFAULT_UNIVERSE, DEFAULT_WEIGHTS, { generatedAt: "2026-01-01T00:00:00.000Z" });
  assert.deepEqual(a.signals, b.signals);
  assert.equal(a.dataMode, "estimated");
  assert.equal(a.liveCount, 0);
});
});

// 结果由 node:test runner 汇总输出（原手写 t() 不感知 async，已迁 node:test）。
