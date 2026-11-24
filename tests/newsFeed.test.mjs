// tests/newsFeed.test.mjs — 突发新闻取数适配器单测（注入 fetch，零网络）
//
// 覆盖 lib/newsFeed.fetchHeadlines：GDELT 归一化 + live 标记 + 优雅降级
// （无 fetch / 网络抛 / 非 2xx / 坏 JSON / 空 → { headlines:[], live:false }，绝不抛）。
// 镜像 lib/priceResolver.js 的「注入 fetch + graceful」范式；与 tests 不触网。

import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchHeadlines, __test } from "../lib/newsFeed.js";

// 假 fetch：res = { ok, body }（成功）| { ok:false }（非 2xx）| { throw:true }（网络抛）
function fakeFetch(res) {
  return async () => {
    if (res.throw) throw new Error("network down");
    if (res.ok === false) return { ok: false, status: 503, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => res.body };
  };
}

// ── 成功路径 ─────────────────────────────────────────────────────────────
test("fetchHeadlines: GDELT 成功 → 归一化 headline + live=true；空标题丢弃", async () => {
  const body = {
    articles: [
      { url: "https://x/1", title: "NVDA rallies", seendate: "20260101T000000Z", domain: "reuters.com" },
      { url: "https://x/2", title: "", seendate: "x" }, // 空标题 → 丢弃
      { url: "https://x/3", title: "Fed holds", domain: "ft.com" },
    ],
  };
  const r = await fetchHeadlines({ source: "gdeltdoc", fetch: fakeFetch({ ok: true, body }) });
  assert.equal(r.live, true);
  assert.equal(r.headlines.length, 2);
  assert.equal(r.headlines[0].title, "NVDA rallies");
  assert.equal(r.headlines[0].source, "reuters.com");
  // 紧凑时间戳 YYYYMMDDTHHMMSSZ 被解析为合法 ms
  assert.equal(typeof r.headlines[0].ts, "number");
  assert.ok(Number.isFinite(r.headlines[0].ts));
});

test("fetchHeadlines: 空 articles → 空 + live=true（源可达，仅无数据）", async () => {
  const r = await fetchHeadlines({ fetch: fakeFetch({ ok: true, body: { articles: [] } }) });
  assert.equal(r.live, true);
  assert.deepEqual(r.headlines, []);
  assert.equal(r.errors, 0);
});

// ── 优雅降级（绝不抛）──────────────────────────────────────────────────────
test("fetchHeadlines: 网络抛 → 空 + live=false + errors", async () => {
  const r = await fetchHeadlines({ fetch: fakeFetch({ throw: true }) });
  assert.deepEqual(r.headlines, []);
  assert.equal(r.live, false);
  assert.ok(r.errors >= 1);
});

test("fetchHeadlines: 非 2xx → 空 + live=false", async () => {
  const r = await fetchHeadlines({ fetch: fakeFetch({ ok: false }) });
  assert.equal(r.live, false);
  assert.deepEqual(r.headlines, []);
  assert.ok(r.errors >= 1);
});

test("fetchHeadlines: 坏 JSON → 空 + live=false", async () => {
  const fetchFn = async () => ({ ok: true, json: async () => { throw new Error("bad json"); } });
  const r = await fetchHeadlines({ fetch: fetchFn });
  assert.equal(r.live, false);
  assert.deepEqual(r.headlines, []);
});

test("fetchHeadlines: 完全无 fetch 可用 → inert 空 + live=false + errors 0", async () => {
  // Node 18+ 自带 globalThis.fetch，故「完全无 fetch」分支仅存于 exotic 环境。
  // 临时移除 global fetch 测该防御分支；不可移除（Node 24）则 no-op 跳过（绝不假失败）。finally 复原。
  const saved = globalThis.fetch;
  try {
    try { delete globalThis.fetch; } catch (_e) { /* 不可删则忽略 */ }
    if (typeof globalThis.fetch === "function") return; // 移除失败 → 本分支不可达，跳过
    const r = await fetchHeadlines({});
    assert.equal(r.live, false);
    assert.deepEqual(r.headlines, []);
    assert.equal(r.errors, 0); // 无 fetch 属「未配置」，非错误
  } finally {
    globalThis.fetch = saved;
  }
});

// ── 时间窗 / 上限 / 去重 ─────────────────────────────────────────────────
test("fetchHeadlines: sinceMs 过滤 + limit 上限 + 按 url 去重", async () => {
  const body = {
    articles: [
      { url: "https://x/old", title: "old", seendate: "20250101T000000Z" }, // 旧 → 过滤
      { url: "https://x/new", title: "new", seendate: "20260101T000000Z" }, // 新
      { url: "https://x/new", title: "dup", seendate: "20260101T000000Z" }, // 同 url → 去重
      { url: "https://x/newer", title: "newer", seendate: "20260102T000000Z" },
    ],
  };
  const sinceMs = Date.parse("2026-01-01T00:00:00Z");
  const r = await fetchHeadlines({ fetch: fakeFetch({ ok: true, body }), sinceMs, limit: 1 });
  assert.ok(r.headlines.every((h) => h.ts >= sinceMs)); // 全部过时间窗
  assert.equal(r.headlines.length, 1); // limit=1 → 仅保留第一条通过的（new）
  assert.equal(r.headlines[0].title, "new");
});

// ── NewsAPI inert（无 key → 不发起请求）───────────────────────────────────
test("fetchHeadlines: source=newsapi 但无 apiKey → inert 空 + live=false", async () => {
  let called = 0;
  const r = await fetchHeadlines({ source: "newsapi", fetch: async () => { called++; return { ok: true, json: async () => ({ articles: [] }) }; } });
  assert.equal(r.live, false);
  assert.equal(called, 0); // 未发起请求
});

// ── 时间戳解析（紧凑 / ISO / 非法）────────────────────────────────────────
test("__test.parseTs: 紧凑 YYYYMMDDTHHMMSSZ / ISO / 非法", () => {
  assert.equal(typeof __test.parseTs("20260101T000000Z"), "number");
  assert.equal(typeof __test.parseTs("2026-01-01T00:00:00Z"), "number");
  assert.equal(__test.parseTs("garbage"), undefined);
  assert.equal(__test.parseTs(null), undefined);
});