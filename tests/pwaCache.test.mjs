// tests/pwaCache.test.mjs — lib/pwa.js 智能离线缓存决策 单元测试
// 核心不变量：行情 network-first（在线永远取新）；离线/失败回退最后已知值(stale)；
// 都无则 error（绝不静默吞掉）；非 GET 不缓存。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CACHE_STRATEGY,
  SIGNAL_TTL_MS,
  isMarketData,
  cacheStrategyFor,
  resolveSource,
  isFresh,
  staleMeta,
  describeStaleness,
} from "../lib/pwa.js";

test("isMarketData：识别 /api/marketdata 与 /api/signals，不误伤其他", () => {
  assert.equal(isMarketData("https://x.com/api/marketdata?symbol=SPY"), true);
  assert.equal(isMarketData("https://x.com/api/signals"), true);
  assert.equal(isMarketData("https://x.com/"), false);
  assert.equal(isMarketData("/api/auth"), false);
});

test("cacheStrategyFor：非 GET→no-cache；行情→network-first-ttl；其余→swr", () => {
  assert.equal(cacheStrategyFor("/api/marketdata", "POST"), CACHE_STRATEGY.NO_CACHE);
  assert.equal(cacheStrategyFor("/api/marketdata"), CACHE_STRATEGY.NETWORK_FIRST_TTL);
  assert.equal(cacheStrategyFor("/"), CACHE_STRATEGY.STALE_WHILE_REVALIDATE);
});

test("resolveSource：行情 network-first —— 在线取到→network；离线/失败有缓存→cache；都无→error", () => {
  assert.equal(resolveSource({ strategy: CACHE_STRATEGY.NETWORK_FIRST_TTL, online: true, fetchOk: true, hasCache: true }), "network");
  assert.equal(resolveSource({ strategy: CACHE_STRATEGY.NETWORK_FIRST_TTL, online: true, fetchOk: false, hasCache: true }), "cache");
  assert.equal(resolveSource({ strategy: CACHE_STRATEGY.NETWORK_FIRST_TTL, online: false, fetchOk: false, hasCache: true }), "cache");
  assert.equal(resolveSource({ strategy: CACHE_STRATEGY.NETWORK_FIRST_TTL, online: false, fetchOk: false, hasCache: false }), "error");
});

test("resolveSource：SWR —— 有缓存立即 cache；无缓存在线 network；无缓存离线 error", () => {
  assert.equal(resolveSource({ strategy: CACHE_STRATEGY.STALE_WHILE_REVALIDATE, online: true, fetchOk: false, hasCache: true }), "cache");
  assert.equal(resolveSource({ strategy: CACHE_STRATEGY.STALE_WHILE_REVALIDATE, online: true, fetchOk: false, hasCache: false }), "network");
  assert.equal(resolveSource({ strategy: CACHE_STRATEGY.STALE_WHILE_REVALIDATE, online: false, fetchOk: false, hasCache: false }), "error");
});

test("resolveSource：no-cache —— 在线取到 network，否则 error", () => {
  assert.equal(resolveSource({ strategy: CACHE_STRATEGY.NO_CACHE, online: true, fetchOk: true }), "network");
  assert.equal(resolveSource({ strategy: CACHE_STRATEGY.NO_CACHE, online: false, fetchOk: false }), "error");
});

test("不变量：行情在线即使有缓存也优先取新（信号够新，不被旧缓存挡住）", () => {
  assert.equal(resolveSource({ strategy: CACHE_STRATEGY.NETWORK_FIRST_TTL, online: true, fetchOk: true, hasCache: true }), "network");
});

test("isFresh/staleMeta：TTL 内新鲜；等于 TTL 视为过期；超期给 ageMs", () => {
  const entry = { t: 1000 };
  assert.equal(isFresh(entry, { now: 1000 + SIGNAL_TTL_MS - 1 }), true);
  assert.equal(isFresh(entry, { now: 1000 + SIGNAL_TTL_MS }), false); // 边界：等于 TTL 即过期
  const meta = staleMeta(entry, { now: 1000 + SIGNAL_TTL_MS + 5000 });
  assert.equal(meta.stale, true);
  assert.equal(meta.ageMs, SIGNAL_TTL_MS + 5000);
  const fresh = staleMeta(entry, { now: 1000 + 1000 });
  assert.equal(fresh.stale, false);
  assert.equal(fresh.ageMs, 1000);
});

test("staleMeta：无 entry.t → stale:true, ageMs:null（无法计时）", () => {
  const m = staleMeta(null);
  assert.equal(m.stale, true);
  assert.equal(m.ageMs, null);
});

test("SIGNAL_TTL_MS 为正数（短 TTL）", () => {
  assert.ok(SIGNAL_TTL_MS > 0);
});

// ── describeStaleness：把新鲜度映射成 UI 文案 ──
test("describeStaleness：stale=true → 离线·缓存值（zh），source=cache", () => {
  const r = describeStaleness({ stale: true, i18n: "zh" });
  assert.equal(r.source, "cache");
  assert.equal(r.stale, true);
  assert.equal(r.label, "离线·缓存值");
  assert.ok(r.title.includes("离线"));
});

test("describeStaleness：en 离线文案", () => {
  const r = describeStaleness({ stale: true, i18n: "en" });
  assert.equal(r.label, "offline · cached");
  assert.ok(r.title.includes("Offline"));
});

test("describeStaleness：实时无 fetchedAt → 仅标「实时/live」", () => {
  assert.equal(describeStaleness({ stale: false, i18n: "zh" }).label, "实时");
  assert.equal(describeStaleness({ stale: false, i18n: "en" }).label, "live");
});

test("describeStaleness：实时 + fetchedAt → 相对文案（刚刚 / X 秒前）", () => {
  assert.equal(describeStaleness({ stale: false, fetchedAt: 1000, now: 1000 + 1000, i18n: "zh" }).label, "刚刚");
  assert.equal(describeStaleness({ stale: false, fetchedAt: 1000, now: 1000 + 5000, i18n: "zh" }).label, "5 秒前");
  assert.equal(describeStaleness({ stale: false, fetchedAt: 1000, now: 1000 + 5000, i18n: "en" }).label, "5s ago");
});

test("describeStaleness：fetchedAt 在未来 → 不出现负数（clamp 到「刚刚」）", () => {
  assert.equal(describeStaleness({ stale: false, fetchedAt: 5000, now: 1000, i18n: "zh" }).label, "刚刚");
});
