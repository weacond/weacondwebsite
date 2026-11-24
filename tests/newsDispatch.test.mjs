// tests/newsDispatch.test.mjs — 突发新闻告警评估+分发主线单测（注入 send，无网络）
//
// 覆盖 lib/newsDispatch.runNewsEvaluation（平行 lib/alertDispatch.runAlertEvaluation）：
//   触发判定（经 newsAlerts）/ 优雅降级（nothing_fired / no_sender / no_subscribers / throttled_all）/
//   真实分发 / 410 死订阅清理 / 节流 / 隐私（汇总无 PII）。

import { test } from "node:test";
import assert from "node:assert/strict";
import { runNewsEvaluation, __test } from "../lib/newsDispatch.js";
import { normalizeNewsAlert } from "../lib/newsAlerts.js";

const H = { id: "h1", title: "NVDA earnings beat", url: "https://x/1", source: "reuters.com" };
const alert = () => normalizeNewsAlert({ ticker: "NVDA" });

// ── 优雅降级 ─────────────────────────────────────────────────────────────
test("runNewsEvaluation: 无标题命中 → nothing_fired + preview", async () => {
  const s = await runNewsEvaluation({ newsAlerts: [alert()], headlines: [{ id: "h2", title: "TSMC news" }] });
  assert.equal(s.reason, "nothing_fired");
  assert.equal(s.fired, 0);
  assert.equal(s.preview, true);
  assert.equal(s.dispatched, 0);
});

test("runNewsEvaluation: 有触发但无 send → no_sender + preview", async () => {
  const s = await runNewsEvaluation({ newsAlerts: [alert()], headlines: [H] });
  assert.equal(s.reason, "no_sender");
  assert.equal(s.fired, 1);
  assert.equal(s.preview, true);
});

test("runNewsEvaluation: 有触发有 send 但无订阅 → no_subscribers", async () => {
  const s = await runNewsEvaluation({ newsAlerts: [alert()], headlines: [H], send: async () => ({ ok: true }) });
  assert.equal(s.reason, "no_subscribers");
  assert.equal(s.dispatched, 0);
});

// ── 真实分发 ─────────────────────────────────────────────────────────────
test("runNewsEvaluation: 命中 + send 成功 → dispatched 计数 + 非 preview", async () => {
  const calls = [];
  const send = async (sub, payload) => { calls.push({ sub, payload }); return { ok: true }; };
  const s = await runNewsEvaluation({
    newsAlerts: [alert()],
    headlines: [H],
    subscriptions: [{ id: "s1", endpoint: "https://p/1", keys: {} }],
    send,
  });
  assert.equal(s.fired, 1);
  assert.equal(s.dispatched, 1);
  assert.equal(s.preview, false);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].payload.data.type, "news_alert");
});

test("runNewsEvaluation: 命中但 send 全失败 → dispatched 0 + preview 仍 true", async () => {
  const send = async () => ({ ok: false });
  const s = await runNewsEvaluation({
    newsAlerts: [alert()],
    headlines: [H],
    subscriptions: [{ id: "s1", endpoint: "https://p/1" }],
    send,
  });
  assert.equal(s.fired, 1);
  assert.equal(s.dispatched, 0);
  assert.equal(s.preview, true);
});

// ── 410 死订阅清理 ───────────────────────────────────────────────────────
test("runNewsEvaluation: 410 Gone → 收进 expiredSubscriptions（去重，无 PII）", async () => {
  const send = async () => ({ ok: false, status: 410 });
  const s = await runNewsEvaluation({
    newsAlerts: [alert()],
    headlines: [H],
    subscriptions: [{ id: "s1", endpoint: "https://p/1" }, { id: "s1", endpoint: "https://p/1" }], // 重复 → 去重
    send,
  });
  assert.equal(s.expiredSubscriptions.length, 1, "同订阅去重为 1");
  assert.deepEqual(s.expiredSubscriptions[0], { id: "s1", endpoint: "https://p/1" });
});

// ── 节流 ─────────────────────────────────────────────────────────────────
test("runNewsEvaluation: cooldownMs>0 且刚触发过 → throttled_all + preview", async () => {
  const nowMs = 1_000_000;
  const a = normalizeNewsAlert({ ticker: "NVDA", lastFired: new Date(nowMs - 1000).toISOString() }); // 1s 前
  const s = await runNewsEvaluation({
    newsAlerts: [a],
    headlines: [H],
    subscriptions: [{ id: "s1", endpoint: "https://p/1" }],
    send: async () => ({ ok: true }),
    nowMs,
    cooldownMs: 60_000, // 1 分钟；距上次 1s < 60s → 节流
  });
  assert.equal(s.reason, "throttled_all");
  assert.equal(s.throttled, 1);
  assert.equal(s.dispatched, 0);
});

// ── 隐私 ─────────────────────────────────────────────────────────────────
test("runNewsEvaluation: 汇总 alerts 仅含 ticker/keyword/截断标题/url，无 PII", async () => {
  const s = await runNewsEvaluation({ newsAlerts: [alert()], headlines: [H], send: async () => ({ ok: true }), subscriptions: [] });
  // 无订阅 → no_subscribers，但 alerts 已投影
  const row = s.alerts[0];
  assert.equal(row.ticker, "NVDA");
  assert.equal(row.headline, "NVDA earnings beat");
  assert.equal(row.url, "https://x/1");
  assert.ok(!("keys" in row) && !("email" in row) && !("user" in row));
});

// ── 投影器 ───────────────────────────────────────────────────────────────
test("__test.projectNewsFired: 长标题截断到 120 + 首关键词", () => {
  const r = __test.projectNewsFired({
    alert: { ticker: "AAPL", keywords: ["earnings", "guidance"] },
    headline: { title: "x".repeat(200) },
  });
  assert.equal(r.keyword, "earnings");
  assert.ok(r.headline.length <= 120);
});