// tests/newsAlerts.test.mjs — 突发新闻告警纯逻辑单测（Node 内置 test runner）
//
// 覆盖 lib/newsAlerts.js 的「触发条件 + 载荷」纯函数（不依赖 React/DOM/网络）：
//   normalizeNewsAlert / createNewsAlert / evaluateNewsAlert /
//   selectFiredNewsAlerts / buildNewsPushPayload
// 镜像 tests/alerts.test.mjs（价格告警），是突发新闻推送正确性的关键守卫。

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeNewsAlert,
  createNewsAlert,
  evaluateNewsAlert,
  selectFiredNewsAlerts,
  buildNewsPushPayload,
} from "../lib/newsAlerts.js";

// ── normalizeNewsAlert ───────────────────────────────────────────────────
test("normalizeNewsAlert: 仅 ticker 合法（keywords 空、默认 active）", () => {
  const a = normalizeNewsAlert({ ticker: "nvda" });
  assert.ok(a);
  assert.equal(a.ticker, "NVDA");
  assert.deepEqual(a.keywords, []);
  assert.equal(a.active, true);
  assert.equal(typeof a.id, "string");
  assert.ok(a.id.length > 0);
});

test("normalizeNewsAlert: 仅关键词合法（无 ticker）", () => {
  const a = normalizeNewsAlert({ keywords: ["fed rate", "inflation"] });
  assert.ok(a);
  assert.equal(a.ticker, null);
  assert.deepEqual(a.keywords, ["fed rate", "inflation"]);
});

test("normalizeNewsAlert: 既无 ticker 又无关键词 → null；脏输入 → null", () => {
  assert.equal(normalizeNewsAlert({}), null);
  assert.equal(normalizeNewsAlert({ keywords: [] }), null);
  assert.equal(normalizeNewsAlert({ ticker: "   " }), null);
  assert.equal(normalizeNewsAlert({ keywords: "  ,  " }), null);
  assert.equal(normalizeNewsAlert(null), null);
  assert.equal(normalizeNewsAlert("x"), null);
});

test("normalizeNewsAlert: 关键词字符串按逗号拆分 + 去空去重（大小写不敏感）", () => {
  const a = normalizeNewsAlert({ keywords: "fed rate, Fed Rate, inflation ,,, " });
  assert.deepEqual(a.keywords, ["fed rate", "inflation"]);
});

test("normalizeNewsAlert: active 显式 false 保留；severity 归一（非法 → undefined）", () => {
  assert.equal(normalizeNewsAlert({ ticker: "SPY", active: false }).active, false);
  assert.equal(normalizeNewsAlert({ ticker: "SPY", severity: 3 }).severity, 3);
  assert.equal(normalizeNewsAlert({ ticker: "SPY", severity: "x" }).severity, undefined);
});

// ── createNewsAlert ──────────────────────────────────────────────────────
test("createNewsAlert: 生成 id + createdAt", () => {
  const a = createNewsAlert({ ticker: "BTC" });
  assert.ok(a && a.id && a.createdAt);
});

// ── evaluateNewsAlert ────────────────────────────────────────────────────
test("evaluate: 仅 ticker → ticker 词边界命中触发", () => {
  assert.equal(evaluateNewsAlert({ ticker: "NVDA" }, { title: "NVDA rallies 5% on strong demand" }), true);
  assert.equal(evaluateNewsAlert({ ticker: "NVDA" }, { title: "TSMC reports record revenue" }), false);
});

test("evaluate: 仅关键词 → 任一关键词子串命中（大小写不敏感）", () => {
  assert.equal(evaluateNewsAlert({ keywords: ["Fed rate"] }, { title: "The FED RATE decision surprised markets" }), true);
  assert.equal(evaluateNewsAlert({ keywords: ["Fed rate"] }, { title: "Earnings season opens" }), false);
});

test("evaluate: ticker + 关键词 → AND（精确）", () => {
  assert.equal(evaluateNewsAlert({ ticker: "NVDA", keywords: ["earnings"] }, { title: "NVDA earnings beat" }), true);
  // 仅 ticker 命中、无关键词 → 不触发
  assert.equal(evaluateNewsAlert({ ticker: "NVDA", keywords: ["earnings"] }, { title: "NVDA up 1% today" }), false);
  // 仅关键词命中、ticker 不在 → 不触发
  assert.equal(evaluateNewsAlert({ ticker: "NVDA", keywords: ["earnings"] }, { title: "AAPL earnings beat" }), false);
});

test("evaluate: ticker 词边界防误匹配（NVDA 不命中 INVADA）", () => {
  assert.equal(evaluateNewsAlert({ ticker: "NVDA" }, { title: "INVADA announces new product line" }), false);
  assert.equal(evaluateNewsAlert({ ticker: "NVDA" }, { title: "NVDA hits record high" }), true);
});

test("evaluate: 大小写不敏感（小写 ticker）", () => {
  assert.equal(evaluateNewsAlert({ ticker: "nvda" }, { title: "nvidia / nvda up" }), true);
});

test("evaluate: inactive 不触发；空标题 / null 标题不触发", () => {
  assert.equal(evaluateNewsAlert({ ticker: "NVDA", active: false }, { title: "NVDA up" }), false);
  assert.equal(evaluateNewsAlert({ ticker: "NVDA" }, { title: "" }), false);
  assert.equal(evaluateNewsAlert({ ticker: "NVDA" }, null), false);
});

test("evaluate: severity 阈值门控（预留，Phase1 默认不启用）", () => {
  assert.equal(evaluateNewsAlert({ ticker: "SPY", severity: 5 }, { title: "SPY news", severity: 3 }), false);
  assert.equal(evaluateNewsAlert({ ticker: "SPY", severity: 5 }, { title: "SPY news", severity: 7 }), true);
  // 无 severity → 恒满足
  assert.equal(evaluateNewsAlert({ ticker: "SPY" }, { title: "SPY news", severity: 1 }), true);
});

// ── selectFiredNewsAlerts ────────────────────────────────────────────────
test("selectFired: 多对匹配 + 去重（同 alert×headline 只一次）+ 空集", () => {
  const alerts = [normalizeNewsAlert({ ticker: "NVDA" }), normalizeNewsAlert({ keywords: ["fed"] })];
  const headlines = [
    { id: "h1", title: "NVDA up", url: "u1" },
    { id: "h1", title: "NVDA up", url: "u1" }, // 重复（同 id）
    { id: "h2", title: "Fed holds rates", url: "u2" },
    { id: "h3", title: "unrelated market chatter" },
  ];
  const fired = selectFiredNewsAlerts(alerts, headlines, { now: "2026-01-01T00:00:00Z" });
  // NVDA × h1（去重 1 次）+ fed × h2 → 共 2
  assert.equal(fired.length, 2);
  assert.ok(fired.every((f) => f.payload && f.payload.data && f.payload.data.type === "news_alert"));
  assert.deepEqual(selectFiredNewsAlerts([], []), []);
  assert.deepEqual(selectFiredNewsAlerts(alerts, null), []);
  assert.deepEqual(selectFiredNewsAlerts(null, headlines), []);
});

// ── buildNewsPushPayload ─────────────────────────────────────────────────
test("buildNewsPushPayload: zh/en + 隐私（无 PII）+ 默认 zh", () => {
  const p = buildNewsPushPayload(
    { ticker: "NVDA", keywords: ["earnings"] },
    { title: "NVDA earnings beat", url: "https://x/1" },
    { lang: "zh", now: "T" },
  );
  assert.equal(p.title, "📰 NVDA 突发新闻");
  assert.equal(p.data.type, "news_alert");
  assert.equal(p.data.ticker, "NVDA");
  assert.equal(p.data.keyword, "earnings");
  assert.equal(p.data.url, "https://x/1");
  assert.equal(p.data.firedAt, "T");
  // 隐私：绝不泄漏 PII
  assert.ok(!("email" in p.data) && !("user" in p.data) && !("user_id" in p.data));

  const en = buildNewsPushPayload({ ticker: "NVDA" }, { title: "x" }, { lang: "en" });
  assert.equal(en.title, "📰 Breaking: NVDA");
  // 无 ticker → 通用标题
  assert.equal(buildNewsPushPayload({ keywords: ["fed"] }, { title: "y" }, { lang: "zh" }).title, "📰 突发新闻");
  assert.equal(buildNewsPushPayload({ keywords: ["fed"] }, { title: "y" }, { lang: "en" }).title, "📰 Breaking news");
});

test("buildNewsPushPayload: 长标题截断到 ≤120 字", () => {
  const long = "a".repeat(200);
  const p = buildNewsPushPayload({ ticker: "X" }, { title: long }, { lang: "zh" });
  assert.ok(p.body.length <= 120);
  assert.ok(p.body.endsWith("…"));
});