// tests/newsFeedClient.test.mjs — lib/newsFeedClient.js 单测
// 覆盖 best-effort 拉取契约（绝不抛、SSR no-op、失败回退缓存）：
//   - 无 window（SSR）→ 空（headlines:[], live:false），不触网；
//   - fetch 成功 → 归一化 headlines + live/errors 透传 + live 结果入 localStorage 缓存；
//   - fetch 非 2xx / 抛错 → 回退 localStorage 缓存（无缓存则空），绝不抛；
//   - 缓存读写：TTL 过期 → null；非法 JSON → 不抛回退 null。
// 镜像 tests/alertsClient.test.mjs 范式（globalThis 保存/还原 window/localStorage/fetch）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchNewsHeadlines, __test } from "../lib/newsFeedClient.js";

const { cacheRead, cacheWrite, CACHE_KEY, CACHE_TTL } = __test;

function mkLocalStorage(map = {}) {
  const m = { ...map };
  return {
    store: m,
    getItem: (k) => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: (k) => { delete m[k]; },
    clear: () => { for (const k of Object.keys(m)) delete m[k]; },
  };
}

function saveGlobals() {
  return {
    window: "window" in globalThis ? globalThis.window : undefined,
    localStorage: "localStorage" in globalThis ? globalThis.localStorage : undefined,
    fetch: globalThis.fetch,
  };
}
function restoreGlobals(s) {
  if (s.window === undefined) delete globalThis.window; else globalThis.window = s.window;
  if (s.localStorage === undefined) delete globalThis.localStorage; else globalThis.localStorage = s.localStorage;
  globalThis.fetch = s.fetch;
}

test("fetchNewsHeadlines: 无 window（SSR）→ 空，不触网", async () => {
  const s = saveGlobals();
  delete globalThis.window;
  globalThis.fetch = async () => { throw new Error("should not fetch"); };
  try {
    const out = await fetchNewsHeadlines();
    assert.deepEqual(out.headlines, []);
    assert.equal(out.live, false);
  } finally {
    restoreGlobals(s);
  }
});

test("fetchNewsHeadlines: fetch 成功 → 归一化 + live 入缓存", async () => {
  const s = saveGlobals();
  globalThis.window = {};
  const ls = mkLocalStorage({});
  globalThis.localStorage = ls;
  globalThis.fetch = async (url) => {
    assert.ok(String(url).includes("/api/news-headlines"), "打到新闻流 API");
    assert.ok(String(url).includes("timespan=3h"), "timespan 透传");
    return { ok: true, json: async () => ({ headlines: [{ title: "NVDA up", url: "https://n.com/1", source: "n.com" }], live: true, errors: 0, timespan: "3h" }) };
  };
  try {
    const out = await fetchNewsHeadlines({ timespan: "3h", limit: 10 });
    assert.equal(out.headlines.length, 1);
    assert.equal(out.headlines[0].title, "NVDA up");
    assert.equal(out.live, true);
    // live 结果入缓存
    assert.ok(ls.store[CACHE_KEY], "live 结果写入缓存");
    assert.equal(JSON.parse(ls.store[CACHE_KEY]).v.headlines.length, 1);
  } finally {
    restoreGlobals(s);
  }
});

test("fetchNewsHeadlines: fetch 抛错 → 回退缓存（无缓存则空），绝不抛", async () => {
  const s = saveGlobals();
  globalThis.window = {};
  globalThis.localStorage = mkLocalStorage({});
  globalThis.fetch = async () => { throw new Error("network down"); };
  try {
    const out = await fetchNewsHeadlines();
    assert.deepEqual(out.headlines, []);
    assert.equal(out.live, false);
  } finally {
    restoreGlobals(s);
  }
});

test("fetchNewsHeadlines: fetch 非 2xx → 回退缓存", async () => {
  const s = saveGlobals();
  globalThis.window = {};
  const ls = mkLocalStorage({ [CACHE_KEY]: JSON.stringify({ v: { headlines: [{ title: "cached" }], live: true, errors: 0, timespan: "1h" }, t: Date.now() }) });
  globalThis.localStorage = ls;
  globalThis.fetch = async () => ({ ok: false, status: 500, json: async () => ({}) });
  try {
    const out = await fetchNewsHeadlines();
    assert.equal(out.headlines.length, 1, "回退到缓存");
    assert.equal(out.headlines[0].title, "cached");
  } finally {
    restoreGlobals(s);
  }
});

test("cacheRead: TTL 过期 → null", async () => {
  const s = saveGlobals();
  globalThis.window = {};
  const ls = mkLocalStorage({ [CACHE_KEY]: JSON.stringify({ v: { headlines: [] }, t: Date.now() - (CACHE_TTL + 1000) }) });
  globalThis.localStorage = ls;
  try {
    assert.equal(cacheRead(), null, "过期不返回缓存");
  } finally {
    restoreGlobals(s);
  }
});

test("cacheRead: 非法 JSON → 不抛、回退 null", async () => {
  const s = saveGlobals();
  globalThis.window = {};
  globalThis.localStorage = mkLocalStorage({ [CACHE_KEY]: "{ not json" });
  try {
    assert.equal(cacheRead(), null);
  } finally {
    restoreGlobals(s);
  }
});

test("cacheWrite/cacheRead 往返", async () => {
  const s = saveGlobals();
  globalThis.window = {};
  const ls = mkLocalStorage({});
  globalThis.localStorage = ls;
  try {
    const v = { headlines: [{ title: "x" }], live: true, errors: 0, timespan: "1h" };
    cacheWrite(v);
    assert.deepEqual(cacheRead(), v);
  } finally {
    restoreGlobals(s);
  }
});

console.log("newsFeedClient tests done");