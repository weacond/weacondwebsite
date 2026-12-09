// tests/macroBriefing.test.mjs — lib/macroBriefing.js（内容层）+ lib/macroBriefingData.js（采集层）单测
//
// 覆盖（零网络：采集层经 stub 全局 fetch 验证「无 key 不触网 / 信封解析 / 诚实 null」）：
//   buildMacroBriefing            双语组合 / regime 映射 / 诚实 dataStatus / 缺失披露 / 免责声明恒在
//   buildMacroBriefingPushPayload title≤60 body≤200 / tag 去重 / 免责声明永完整（超长先截主体）
//   runMacroBriefingDispatch      闸门顺序 / 广播计数 / 单条失败不阻断 / 410 去重收集 / 零 PII
//   collectMacroIndicators        FRED 信封→指标（CPI YoY 换算）/ VIX K线 / 无 key 零触网 / 上游失败→null

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildMacroBriefing,
  buildMacroBriefingPushPayload,
  runMacroBriefingDispatch,
  BRIEFING_FACTOR_KEYS,
  MACRO_BRIEFING_I18N,
  __test,
} from "../lib/macroBriefing.js";
import { collectMacroIndicators } from "../lib/macroBriefingData.js";

const NOW = "2026-12-09T13:00:00.000Z";
const LIVE_ALL = { rates: 4.5, inflation: 3.2, vix: 18, credit_spread: 1.2, employment: 4.2 };

// ── buildMacroBriefing ────────────────────────────────────────────────────────────────

test("build: 全因子实时 → dataStatus live + liveCount 5 + 无缺失注记", () => {
  const b = buildMacroBriefing({ indicators: LIVE_ALL, lang: "zh", nowIso: NOW });
  assert.equal(b.dataStatus, "live");
  assert.equal(b.liveCount, 5);
  assert.equal(b.missingFactors, 0);
  assert.equal(b.missingNote, null);
  assert.equal(b.date, "2026-12-09");
  assert.equal(b.lang, "zh");
  assert.equal(b.url, "/macro");
  assert.equal(b.bullets.length, 5);
  assert.deepEqual(b.bullets.map((x) => x.factor), BRIEFING_FACTOR_KEYS);
});

test("build: regime 映射单一事实源（vix 35 → crisis；中性指标 → neutral；标签双语）", () => {
  const zh = buildMacroBriefing({ indicators: { ...LIVE_ALL, vix: 35 }, lang: "zh", nowIso: NOW });
  assert.equal(zh.regime, "crisis");
  assert.equal(zh.regimeLabel, MACRO_BRIEFING_I18N.zh.regime.crisis);
  const en = buildMacroBriefing({ indicators: { ...LIVE_ALL, vix: 35 }, lang: "en", nowIso: NOW });
  assert.equal(en.regimeLabel, MACRO_BRIEFING_I18N.en.regime.crisis);
  assert.ok(zh.riskScore >= 0 && zh.riskScore <= 100);
  const neutral = buildMacroBriefing({ indicators: LIVE_ALL, lang: "zh", nowIso: NOW });
  assert.equal(neutral.regime, "neutral");
});

test("build: 法律红线——disclaimer 恒在（双语，任何输入不可绕过）", () => {
  for (const lang of ["zh", "en"]) {
    const b = buildMacroBriefing({ indicators: {}, lang, nowIso: NOW });
    assert.ok(b.disclaimer && b.disclaimer.length > 10, `${lang} disclaimer 恒在`);
  }
  assert.match(buildMacroBriefing({ lang: "zh", nowIso: NOW }).disclaimer, /不构成投资建议/);
  assert.match(buildMacroBriefing({ lang: "en", nowIso: NOW }).disclaimer, /not investment advice/i);
});

test("build: 部分缺失 → dataStatus partial + missingFactors 计数 + 缺失注记", () => {
  const b = buildMacroBriefing({ indicators: { rates: 4.5, vix: null, inflation: NaN }, lang: "zh", nowIso: NOW });
  assert.equal(b.liveCount, 1);
  assert.equal(b.dataStatus, "partial");
  assert.equal(b.missingFactors, 4);
  assert.ok(b.missingNote.includes("4"));
  const ratesBullet = b.bullets.find((x) => x.factor === "rates");
  const vixBullet = b.bullets.find((x) => x.factor === "vix");
  assert.equal(ratesBullet.live, true);
  assert.equal(ratesBullet.value, 4.5);
  assert.equal(vixBullet.live, false);
  assert.equal(vixBullet.value, null); // 缺失绝不冒充数值
});

test("build: 非数字指标（NaN/字符串/undefined/Infinity）一律视为缺失（诚实）", () => {
  const b = buildMacroBriefing({
    indicators: { rates: NaN, inflation: "3.2", vix: undefined, credit_spread: Infinity, employment: 4.2 },
    lang: "zh",
    nowIso: NOW,
  });
  assert.equal(b.liveCount, 1); // 只有 employment 是有限数字
  assert.equal(b.missingFactors, 4);
});

test("build: trends/asOf 归一（非法值 → null；up/down 保留；ISO 取日期段）", () => {
  const b = buildMacroBriefing({
    indicators: LIVE_ALL,
    trends: { rates: "up", inflation: "sideways", vix: "down", credit_spread: null, employment: undefined },
    asOf: { rates: "2026-12-01", inflation: "yesterday", vix: "2026-12-08T21:00:00Z", credit_spread: 42, employment: null },
    lang: "zh",
    nowIso: NOW,
  });
  const by = Object.fromEntries(b.bullets.map((x) => [x.factor, x]));
  assert.equal(by.rates.trend, "up");
  assert.equal(by.inflation.trend, null);
  assert.equal(by.vix.trend, "down");
  assert.equal(by.rates.asOf, "2026-12-01");
  assert.equal(by.inflation.asOf, null);
  assert.equal(by.vix.asOf, "2026-12-08");
  assert.equal(by.credit_spread.asOf, null);
});

test("build: 非法 nowIso → 合法日期兜底（恒 YYYY-MM-DD）", () => {
  const b = buildMacroBriefing({ indicators: LIVE_ALL, lang: "zh", nowIso: "not-a-date" });
  assert.match(b.date, /^\d{4}-\d{2}-\d{2}$/);
});

test("build: suggestions ≤3 条；双语标签走 MACRO_FACTORS name/nameEn", () => {
  const b = buildMacroBriefing({ indicators: LIVE_ALL, lang: "en", nowIso: NOW });
  assert.ok(b.suggestions.length <= 3);
  for (const s of b.suggestions) assert.ok(typeof s.asset === "string" && s.asset.length > 0);
  assert.equal(b.bullets.find((x) => x.factor === "rates").label, "Interest Rates");
  const zh = buildMacroBriefing({ indicators: LIVE_ALL, lang: "zh", nowIso: NOW });
  assert.equal(zh.bullets.find((x) => x.factor === "rates").label, "利率");
});

// ── buildMacroBriefingPushPayload ─────────────────────────────────────────────────────

test("payload: title≤60 / body≤200 / tag 按日去重 / 免责声明结尾", () => {
  const b = buildMacroBriefing({ indicators: LIVE_ALL, lang: "zh", nowIso: NOW });
  const p = buildMacroBriefingPushPayload(b);
  assert.ok(p.title.length <= 60, `title 超长: ${p.title.length}`);
  assert.ok(p.body.length <= 200, `body 超长: ${p.body.length}`);
  assert.equal(p.tag, "macro-briefing-2026-12-09");
  assert.equal(p.date, "2026-12-09");
  assert.equal(p.dataStatus, "live");
  assert.equal(p.url, "/macro");
  assert.ok(p.body.endsWith(MACRO_BRIEFING_I18N.zh.disclaimerShort), "正文恒以短免责声明结尾");
});

test("payload: 极端长输入仍守 200 上限且免责声明完整（先截主体）", () => {
  const b = buildMacroBriefing({ indicators: LIVE_ALL, lang: "en", nowIso: NOW });
  b.regimeLabel = "X".repeat(500);
  b.suggestions = [{ asset: "Y".repeat(300), allocation: "99%", reason: "Z".repeat(100) }];
  b.headline = "H".repeat(300);
  const p = buildMacroBriefingPushPayload(b);
  assert.ok(p.title.length <= 60);
  assert.ok(p.body.length <= 200, `body 超长: ${p.body.length}`);
  assert.ok(p.body.endsWith(MACRO_BRIEFING_I18N.en.disclaimerShort), "免责声明永不被截断");
});

test("payload: null/非对象简报 → null；partial → dataStatus 透传进正文", () => {
  assert.equal(buildMacroBriefingPushPayload(null), null);
  assert.equal(buildMacroBriefingPushPayload("nope"), null);
  const b = buildMacroBriefing({ indicators: { rates: 4.5 }, lang: "zh", nowIso: NOW });
  const p = buildMacroBriefingPushPayload(b);
  assert.equal(p.dataStatus, "partial");
  assert.ok(p.body.includes(MACRO_BRIEFING_I18N.zh.dataLabel.partial), "partial 诚实标注进正文");
});

test("__test.truncate / normalizeDate / normalizeTrend: 边界", () => {
  assert.equal(__test.truncate("abc", 10), "abc");
  assert.equal(__test.truncate("abcdef", 4), "abc…");
  assert.equal(__test.truncate(null, 5), "");
  assert.equal(__test.normalizeDate("2026-01-02T03:04:05Z"), "2026-01-02");
  assert.equal(__test.normalizeTrend("up"), "up");
  assert.equal(__test.normalizeTrend("weird"), null);
});

// ── runMacroBriefingDispatch ──────────────────────────────────────────────────────────

test("dispatch: 闸门顺序——无简报 → no_briefing（不触 send）", async () => {
  let calls = 0;
  const s = await runMacroBriefingDispatch({ briefing: null, subscriptions: [{ id: 1 }], send: () => { calls += 1; return { ok: true }; } });
  assert.equal(s.reason, "no_briefing");
  assert.equal(calls, 0);
  assert.equal(s.preview, true);
});

test("dispatch: 诚实闸门——liveCount < minLive → insufficient_live_data（绝不发纯演示简报）", async () => {
  const b = buildMacroBriefing({ indicators: { rates: 4.5 }, lang: "zh", nowIso: NOW }); // liveCount=1
  let calls = 0;
  const s = await runMacroBriefingDispatch({ briefing: b, subscriptions: [{ id: 1 }], send: () => { calls += 1; return { ok: true }; }, minLive: 3 });
  assert.equal(s.reason, "insufficient_live_data");
  assert.equal(calls, 0, "数据不足时绝不尝试发送");
});

test("dispatch: 无发送器 → no_sender；无订阅者 → no_subscribers", async () => {
  const b = buildMacroBriefing({ indicators: LIVE_ALL, lang: "zh", nowIso: NOW });
  const s1 = await runMacroBriefingDispatch({ briefing: b, subscriptions: [{ id: 1 }] });
  assert.equal(s1.reason, "no_sender");
  const s2 = await runMacroBriefingDispatch({ briefing: b, subscriptions: [], send: () => ({ ok: true }) });
  assert.equal(s2.reason, "no_subscribers");
});

test("dispatch: 广播计数——ok/skipped/failed/410 混合（单条失败不阻断；410 去重收集）", async () => {
  const b = buildMacroBriefing({ indicators: LIVE_ALL, lang: "zh", nowIso: NOW });
  const calls = [];
  const send = (sub) => {
    calls.push(sub.id);
    if (sub.id === 1) return { ok: true };
    if (sub.id === 2) return { skipped: true, reason: "no_vapid" };
    if (sub.id === 3) return { ok: false, status: 410 };
    if (sub.id === 4) throw new Error("network down");
    return { ok: true };
  };
  const subs = [{ id: 1, endpoint: "e1" }, { id: 2, endpoint: "e2" }, { id: 3, endpoint: "e3" }, { id: 4, endpoint: "e4" }, { id: 5, endpoint: "e5" }];
  const s = await runMacroBriefingDispatch({ briefing: b, subscriptions: subs, send, now: NOW });
  assert.equal(s.subscribers, 5);
  assert.equal(s.delivered, 2);
  assert.equal(s.skipped, 1);
  assert.equal(s.failed, 2, "id3 的 410（ok:false 非 skipped）+ id4 的抛错 → failed 计 2");
  assert.equal(s.skipReasons.no_vapid, 1);
  assert.deepEqual(s.expiredSubscriptions, [{ id: 3, endpoint: "e3" }]);
  assert.deepEqual(calls, [1, 2, 3, 4, 5], "单条抛错不阻断其余");
  assert.equal(s.preview, false);
  assert.equal(s.reason, null);
});

test("dispatch: 零 PII——汇总不含订阅 keys（仅计数/固定 reason/去重死订阅）", async () => {
  const b = buildMacroBriefing({ indicators: LIVE_ALL, lang: "zh", nowIso: NOW });
  const s = await runMacroBriefingDispatch({
    briefing: b,
    subscriptions: [{ id: 9, endpoint: "https://push.example/p", keys: { p256dh: "secret-mat", auth: "secret-mat" } }],
    send: () => ({ ok: true }),
  });
  const json = JSON.stringify(s);
  assert.ok(!json.includes("secret-mat"), "汇总绝不泄漏订阅密钥");
  assert.equal(s.delivered, 1);
  assert.deepEqual(s.expiredSubscriptions, []);
});

test("dispatch: 410 死订阅去重（同 id 多次 410 → failed 计 2、死订阅只收集 1 条）", async () => {
  const b = buildMacroBriefing({ indicators: LIVE_ALL, lang: "zh", nowIso: NOW });
  // 两条订阅共享同一 id（模拟同端点重复行）→ 发送各失败一次，去重后只收集一条死订阅
  const subs = [{ id: 7, endpoint: "e7" }, { id: 7, endpoint: "e7" }];
  const s = await runMacroBriefingDispatch({ briefing: b, subscriptions: subs, send: () => ({ ok: false, status: 410 }) });
  assert.equal(s.failed, 2, "410 也是发送失败（ok:false 且非 skipped）");
  assert.equal(s.expiredSubscriptions.length, 1, "同 id 去重");
  assert.deepEqual(s.expiredSubscriptions[0], { id: 7, endpoint: "e7" });
  assert.equal(s.reason, "failed_all");
});

// ── collectMacroIndicators（采集层；stub 全局 fetch，零真实网络）──────────────────────

const origFetch = globalThis.fetch;
function withFetchStub(impl, fn) {
  globalThis.fetch = impl;
  return fn().finally(() => {
    globalThis.fetch = origFetch;
  });
}

// FRED 信封按真实语义 = 最新在前（降序）——fetchFredSeries 内部 reverse 成升序后取尾为最新。
// fixture 必须按降序写，否则测的是假语义。
// CPI 13 个月（最早 100 → 最新 112，YoY 恰好 12%）；value 故意用字符串（验证 Number 换算）
function cpiSeries() {
  const asc = [];
  for (let i = 0; i < 13; i++) asc.push({ date: `2024-${String(i + 11).padStart(2, "0")}-01`, value: String(100 + i) });
  return asc.reverse(); // → 降序（最新 112 在前），对齐 FRED 真实信封
}
const FRED_FIXTURES = {
  DFF: [{ date: "2026-12-01", value: "4.50" }, { date: "2026-11-01", value: "4.30" }],
  CPIAUCSL: cpiSeries(),
  UNRATE: [{ date: "2026-11-01", value: "4.2" }],
  BAMLC0A0CM: [{ date: "2026-11-01", value: "1.20" }],
};
const AV_VIX_FIXTURE = {
  "Time Series (Daily)": { "2026-12-08": { "1. open": "18.0", "2. high": "19.0", "3. low": "17.0", "4. close": "18.5", "5. volume": "1" } },
};

test("collect: 无 key → 两源完全不触网（省配额）+ 全 null + liveCount 0（hermetic）", async () => {
  await withFetchStub(() => { throw new Error("must not fetch"); }, () => collectMacroIndicators({})).then((r) => {
    assert.equal(r.liveCount, 0);
    assert.equal(r.fredLive, false);
    assert.equal(r.vixLive, false);
    for (const k of ["rates", "inflation", "vix", "credit_spread", "employment"]) {
      assert.equal(r.indicators[k], null);
    }
  });
});

test("collect: FRED 信封 → 指标齐（CPI YoY 换算=10%；VIX 缺 key → null）", async () => {
  const urls = [];
  await withFetchStub(async (url) => {
    urls.push(String(url));
    const m = /series_id=([A-Z0-9]+)/.exec(String(url));
    const id = m ? m[1] : null;
    return { ok: true, json: async () => (id && FRED_FIXTURES[id] ? { [id]: FRED_FIXTURES[id] } : {}) };
  }, () => collectMacroIndicators({ fredKey: "fred-key" })).then((r) => {
    assert.equal(r.indicators.rates, 4.5);
    assert.equal(r.indicators.inflation, 12); // (112-100)/100*100
    assert.equal(r.indicators.employment, 4.2);
    assert.equal(r.indicators.credit_spread, 1.2);
    assert.equal(r.indicators.vix, null); // 无 AV key → 不碰 VIX
    assert.equal(r.liveCount, 4);
    assert.equal(r.fredLive, true);
    assert.equal(r.vixLive, false);
    assert.equal(r.asOf.rates, "2026-12-01");
    assert.equal(r.trends.rates, "up"); // 4.30 → 4.50
    assert.equal(urls.some((u) => u.includes("TIME_SERIES")), false, "无 AV key 绝不触 AV");
  });
});

test("collect: CPI 点位不足 13 → inflation null（诚实），其余因子照常", async () => {
  const fixtures = { ...FRED_FIXTURES, CPIAUCSL: FRED_FIXTURES.CPIAUCSL.slice(0, 12) };
  await withFetchStub(async (url) => {
    const m = /series_id=([A-Z0-9]+)/.exec(String(url));
    const id = m ? m[1] : null;
    return { ok: true, json: async () => (id && fixtures[id] ? { [id]: fixtures[id] } : {}) };
  }, () => collectMacroIndicators({ fredKey: "k" })).then((r) => {
    assert.equal(r.indicators.inflation, null);
    assert.equal(r.indicators.rates, 4.5);
    assert.equal(r.liveCount, 3);
  });
});

test("collect: FRED 上游错误/信封异常 → 全 null 且不抛（诚实降级）", async () => {
  await withFetchStub(async () => ({ ok: false, status: 503 }), () => collectMacroIndicators({ fredKey: "k" })).then((r) => {
    assert.equal(r.liveCount, 0);
    assert.equal(r.fredLive, false);
  });
  await withFetchStub(async () => ({ ok: true, json: async () => { throw new Error("bad json"); } }),
    () => collectMacroIndicators({ fredKey: "k" })).then((r) => {
    assert.equal(r.liveCount, 0); // 单系列内部已静默；整体兜底也不抛
  });
});

test("collect: AV 日线 → vix=最后收盘 18.5 + asOf 日期段；FRED 缺 key 不触 FRED", async () => {
  const urls = [];
  await withFetchStub(async (url) => {
    urls.push(String(url));
    return { ok: true, json: async () => AV_VIX_FIXTURE };
  }, () => collectMacroIndicators({ alphaKey: "av-key" })).then((r) => {
    assert.equal(r.indicators.vix, 18.5);
    assert.equal(r.asOf.vix, "2026-12-08");
    assert.equal(r.liveCount, 1);
    assert.equal(r.vixLive, true);
    assert.equal(r.fredLive, false);
    assert.equal(urls.some((u) => u.includes("function=FRED")), false, "无 FRED key 绝不触 FRED");
  });
});

test("collect: AV 限流信封（Note）→ vix null（绝不臆造，fetchFromAlphaVantage 抛 → catch）", async () => {
  await withFetchStub(async () => ({ ok: true, json: async () => ({ Note: "The argument you entered is invalid." }) }),
    () => collectMacroIndicators({ alphaKey: "av-key" })).then((r) => {
    assert.equal(r.indicators.vix, null);
    assert.equal(r.vixLive, false);
    assert.equal(r.liveCount, 0);
  });
});