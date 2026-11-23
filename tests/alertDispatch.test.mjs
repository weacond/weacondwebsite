// tests/alertDispatch.test.mjs — 价格告警「评估 + 推送分发」主线纯逻辑
// 无网络 / 无 DOM：send 注入为假实现，prices/alerts/subscriptions 全为内存对象。
// 覆盖：载荷构造（中英）、触发判定（above/below/大小写/缺价/未激活）、
//       编排降级（nothing_fired / no_sender / no_subscribers / 真实分发 / 单条失败不阻断）。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildAlertPushPayload,
  selectFiredAlerts,
  lastFiredMs,
  shouldFireNow,
  runAlertEvaluation,
} from "../lib/alertDispatch.js";

// ── buildAlertPushPayload ─────────────────────────────────────────────────
test("buildAlertPushPayload: 中文默认标题/正文 + data 字段", () => {
  const p = buildAlertPushPayload({ ticker: "spy", direction: "above", price: 500 }, 512, { now: "T0" });
  assert.equal(p.data.type, "price_alert");
  assert.equal(p.data.ticker, "SPY"); // 归一化大写
  assert.equal(p.data.direction, "above");
  assert.equal(p.data.threshold, 500);
  assert.equal(p.data.price, 512);
  assert.equal(p.data.firedAt, "T0");
  assert.match(p.title, /SPY/);
  assert.match(p.title, /突破/);
  assert.match(p.body, /现价/);
});

test("buildAlertPushPayload: 英文 lang + below 方向", () => {
  const p = buildAlertPushPayload({ ticker: "NVDA", direction: "below", price: 800 }, 780, { lang: "en", now: "T1" });
  assert.equal(p.data.direction, "below");
  assert.match(p.title, /NVDA/);
  assert.match(p.title, /below/);
  assert.match(p.body, /Now 780/);
});

// ── selectFiredAlerts ─────────────────────────────────────────────────────
test("selectFiredAlerts: above 命中(≥) / below 命中(≤) / 未命中", () => {
  const alerts = [
    { ticker: "AAA", direction: "above", price: 10 },
    { ticker: "BBB", direction: "below", price: 10 },
    { ticker: "CCC", direction: "above", price: 999 },
  ];
  const prices = { AAA: 10, BBB: 10, CCC: 1 };
  const fired = selectFiredAlerts(alerts, prices, { now: "T" });
  assert.equal(fired.length, 2);
  assert.deepEqual(fired.map((f) => f.alert.ticker).sort(), ["AAA", "BBB"]);
  assert.equal(fired[0].payload.data.firedAt, "T");
});

test("selectFiredAlerts: ticker 大小写不敏感 + 缺价/非有限数 跳过", () => {
  const alerts = [
    { ticker: "spy", direction: "above", price: 10 },
    { ticker: "ZZZ", direction: "above", price: 10 },
    { ticker: "QQQ", direction: "above", price: 10 },
  ];
  const prices = { SPY: 11, QQQ: "not-a-number" };
  const fired = selectFiredAlerts(alerts, prices);
  assert.equal(fired.length, 1);
  assert.equal(fired[0].alert.ticker, "spy"); // 原始对象透传
  assert.equal(fired[0].payload.data.ticker, "SPY"); // 载荷归一化大写
});

test("selectFiredAlerts: 未激活告警不参与(active:false)", () => {
  const fired = selectFiredAlerts([{ ticker: "X", direction: "above", price: 10, active: false }], { X: 99 });
  assert.equal(fired.length, 0);
});

test("selectFiredAlerts: 空/非法入参 → 空数组", () => {
  assert.deepEqual(selectFiredAlerts(null, null), []);
  assert.deepEqual(selectFiredAlerts([], {}), []);
});

// ── runAlertEvaluation ────────────────────────────────────────────────────
test("runAlertEvaluation: 无触发 → preview, reason=nothing_fired", async () => {
  const s = await runAlertEvaluation({
    alerts: [{ ticker: "X", direction: "above", price: 100 }],
    prices: { X: 1 },
    send: async () => 1,
  });
  assert.equal(s.fired, 0);
  assert.equal(s.dispatched, 0);
  assert.equal(s.preview, true);
  assert.equal(s.reason, "nothing_fired");
});

test("runAlertEvaluation: 有触发但无 send → preview, reason=no_sender", async () => {
  const s = await runAlertEvaluation({
    alerts: [{ ticker: "X", direction: "above", price: 10 }],
    prices: { X: 11 },
    subscriptions: [{ endpoint: "e1" }],
  });
  assert.equal(s.fired, 1);
  assert.equal(s.dispatched, 0);
  assert.equal(s.preview, true);
  assert.equal(s.reason, "no_sender");
});

test("runAlertEvaluation: 有触发+有 send 但无订阅 → preview, reason=no_subscribers", async () => {
  const s = await runAlertEvaluation({
    alerts: [{ ticker: "X", direction: "above", price: 10 }],
    prices: { X: 11 },
    subscriptions: [],
    send: async () => 1,
  });
  assert.equal(s.reason, "no_subscribers");
  assert.equal(s.preview, true);
});

test("runAlertEvaluation: 真实分发 → dispatched = 触发数 × 订阅数, preview=false", async () => {
  const seen = [];
  const s = await runAlertEvaluation({
    alerts: [
      { ticker: "AAA", direction: "above", price: 10 },
      { ticker: "BBB", direction: "below", price: 100 },
    ],
    prices: { AAA: 11, BBB: 99 },
    subscriptions: [{ endpoint: "e1" }, { endpoint: "e2" }],
    send: async (sub, payload, info) => {
      seen.push({ sub, ticker: payload.data.ticker, info });
      return 1;
    },
    now: "NOW",
  });
  assert.equal(s.fired, 2);
  assert.equal(s.subscribers, 2);
  assert.equal(s.dispatched, 4);
  assert.equal(s.preview, false);
  assert.equal(s.reason, null);
  assert.equal(seen.length, 4);
  assert.ok(seen.every((x) => x.info.now === "NOW"));
  assert.ok(seen.some((x) => x.ticker === "AAA"));
  assert.ok(seen.some((x) => x.ticker === "BBB"));
});

test("runAlertEvaluation: 单条 send 抛错 → 不阻断其余（graceful）", async () => {
  let call = 0;
  const s = await runAlertEvaluation({
    alerts: [{ ticker: "X", direction: "above", price: 10 }],
    prices: { X: 11 },
    subscriptions: [{ endpoint: "ok1" }, { endpoint: "boom" }, { endpoint: "ok2" }],
    send: async (sub) => {
      call += 1;
      if (sub.endpoint === "boom") throw new Error("boom");
      return 1;
    },
  });
  assert.equal(s.dispatched, 2);
  assert.equal(call, 3);
  assert.equal(s.preview, false);
});

test("runAlertEvaluation: 全部 send 失败 → dispatched=0, preview=true", async () => {
  const s = await runAlertEvaluation({
    alerts: [{ ticker: "X", direction: "above", price: 10 }],
    prices: { X: 11 },
    subscriptions: [{ endpoint: "e1" }],
    send: async () => {
      throw new Error("down");
    },
  });
  assert.equal(s.dispatched, 0);
  assert.equal(s.preview, true);
  assert.equal(s.fired, 1);
});

test("runAlertEvaluation: 完全空入参 → 安全降级", async () => {
  const s = await runAlertEvaluation({});
  assert.equal(s.evaluated, 0);
  assert.equal(s.fired, 0);
  assert.equal(s.dispatched, 0);
  assert.equal(s.preview, true);
  assert.equal(s.reason, "nothing_fired");
});

// ── 节流（复用 schema last_fired；cooldownMs 默认 0 = 不节流，行为不变）───────────────
test("lastFiredMs: snake/camel/数字/ISO 解析 + 非法 → null", () => {
  assert.equal(lastFiredMs({ last_fired: 1000 }), 1000, "snake 数字");
  assert.equal(lastFiredMs({ lastFired: 2000 }), 2000, "camel 数字");
  assert.equal(lastFiredMs({ last_fired: "1970-01-01T00:00:10.000Z" }), 10000, "ISO 串");
  assert.equal(lastFiredMs({ lastFired: "1970-01-01T00:00:02.000Z" }), 2000, "camel 优先于 snake");
  assert.equal(lastFiredMs({}), null, "无字段 → null");
  assert.equal(lastFiredMs({ last_fired: "not-a-date" }), null, "非法串 → null");
  assert.equal(lastFiredMs(null), null, "null 入参 → null");
});

test("shouldFireNow: cooldownMs<=0 恒 true（不节流，默认）", () => {
  assert.equal(shouldFireNow({ last_fired: 0 }, 5, 0), true);
  assert.equal(shouldFireNow({ last_fired: 0 }, 5, -10), true);
  assert.equal(shouldFireNow({ last_fired: 0 }, 5, undefined), true);
});

test("shouldFireNow: 从未触发(lastFired null) → true", () => {
  assert.equal(shouldFireNow({}, 100, 1000), true);
});

test("shouldFireNow: 距上次 < cooldown → false（被节流）", () => {
  assert.equal(shouldFireNow({ last_fired: 100 }, 500, 1000), false, "500ms 间隔 < 1000ms 窗口");
});

test("shouldFireNow: 距上次 >= cooldown → true（放行）", () => {
  assert.equal(shouldFireNow({ last_fired: 100 }, 1100, 1000), true, "1000ms 间隔 == 窗口");
  assert.equal(shouldFireNow({ last_fired: 100 }, 2000, 1000), true, "超窗口");
});

test("runAlertEvaluation: cooldownMs 节流 → 部分 throttled，仅 eligible 分发", async () => {
  const nowMs = 2000;
  const seen = [];
  const s = await runAlertEvaluation({
    alerts: [
      { ticker: "AAA", direction: "above", price: 10, last_fired: 0 }, // 2000-0=2000 >= 1000 → 放行
      { ticker: "BBB", direction: "below", price: 100, last_fired: 1500 }, // 2000-1500=500 < 1000 → 节流
    ],
    prices: { AAA: 11, BBB: 99 },
    subscriptions: [{ endpoint: "e1" }],
    send: async (_sub, payload) => {
      seen.push(payload.data.ticker);
      return 1;
    },
    nowMs,
    cooldownMs: 1000,
  });
  assert.equal(s.fired, 2, "价格命中仍计 2");
  assert.equal(s.throttled, 1, "BBB 被节流");
  assert.equal(s.dispatched, 1, "仅 AAA 实际分发 × 1 订阅");
  assert.equal(s.preview, false);
  assert.equal(s.reason, null);
  assert.deepEqual(seen, ["AAA"], "只有放行的 AAA 被推送");
});

test("runAlertEvaluation: 全部被节流 → reason=throttled_all, preview=true, dispatched=0", async () => {
  const s = await runAlertEvaluation({
    alerts: [{ ticker: "X", direction: "above", price: 10, last_fired: 1500 }], // 2000-1500=500 < 1000
    prices: { X: 11 },
    subscriptions: [{ endpoint: "e1" }],
    send: async () => 1,
    nowMs: 2000,
    cooldownMs: 1000,
  });
  assert.equal(s.fired, 1);
  assert.equal(s.throttled, 1);
  assert.equal(s.dispatched, 0);
  assert.equal(s.preview, true);
  assert.equal(s.reason, "throttled_all");
});

test("runAlertEvaluation: cooldownMs 缺省(0) → 不节流，fired 全部分发（零回归）", async () => {
  const s = await runAlertEvaluation({
    alerts: [{ ticker: "X", direction: "above", price: 10, last_fired: 1500 }],
    prices: { X: 11 },
    subscriptions: [{ endpoint: "e1" }, { endpoint: "e2" }],
    send: async () => 1,
    nowMs: 2000,
    // 不设 cooldownMs → 默认 0，即便 last_fired 很近也照常分发
  });
  assert.equal(s.throttled, 0);
  assert.equal(s.dispatched, 2);
  assert.equal(s.preview, false);
});

// ── 410 死订阅收集（厂商回 410 Gone → 收进 expiredSubscriptions，去重 + 隐私安全）──────────
test("runAlertEvaluation: send 回 410 → 收进 expiredSubscriptions（去重 + 隐私：绝不含 keys）", async () => {
  const subs = [
    { id: "sub-1", endpoint: "https://p/1", keys: { p256dh: "A", auth: "B" } },
    { id: "sub-2", endpoint: "https://p/2", keys: { p256dh: "C", auth: "D" } },
    { endpoint: "https://p/3" }, // 无 id → 回退按 endpoint 收集
  ];
  const s = await runAlertEvaluation({
    alerts: [{ ticker: "X", direction: "above", price: 10 }],
    prices: { X: 11 },
    subscriptions: subs,
    // sub-2 成功(201)；sub-1 / sub-3 回 410
    send: async (sub) => (sub.endpoint.endsWith("/2") ? { ok: true, status: 201 } : { ok: false, status: 410, skipped: true }),
  });
  assert.equal(s.dispatched, 1, "仅 201 计入 dispatched（410 不计入）");
  assert.equal(s.preview, false, "有成功投递 → 非预览");
  assert.equal(s.expiredSubscriptions.length, 2, "sub-1(id) + sub-3(endpoint) 两条死订阅");
  assert.ok(s.expiredSubscriptions.some((x) => x.id === "sub-1"), "按 id 收集");
  assert.ok(s.expiredSubscriptions.some((x) => x.endpoint === "https://p/3" && x.id == null), "无 id 回退 endpoint");
  for (const e of s.expiredSubscriptions) {
    assert.equal(e.keys, undefined, "expiredSubscriptions 绝不携带订阅 keys 会话密钥");
  }
});

test("runAlertEvaluation: 同一订阅多条告警都回 410 → expiredSubscriptions 去重为一条", async () => {
  const s = await runAlertEvaluation({
    alerts: [
      { ticker: "AAA", direction: "above", price: 10 },
      { ticker: "BBB", direction: "above", price: 10 },
    ],
    prices: { AAA: 11, BBB: 11 },
    subscriptions: [{ id: "sub-x", endpoint: "https://p/x" }],
    send: async () => ({ ok: false, status: 410, skipped: true }),
  });
  assert.equal(s.fired, 2, "两条都触发");
  assert.equal(s.dispatched, 0, "都 410 → 无成功投递");
  assert.equal(s.expiredSubscriptions.length, 1, "同一订阅跨多条告警去重为 1 条");
  assert.equal(s.expiredSubscriptions[0].id, "sub-x");
});

test("runAlertEvaluation: 无 410 → expiredSubscriptions 为空数组（零回归）", async () => {
  const s = await runAlertEvaluation({
    alerts: [{ ticker: "X", direction: "above", price: 10 }],
    prices: { X: 11 },
    subscriptions: [{ id: "sub-1", endpoint: "https://p/1" }],
    send: async () => ({ ok: true, status: 201 }),
  });
  assert.deepEqual(s.expiredSubscriptions, []);
  assert.equal(s.dispatched, 1);
});

