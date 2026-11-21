// tests/alerts.test.mjs — 价格告警纯逻辑单测（Node 内置 test runner）
//
// 覆盖 Web Push「触发条件层」的核心纯函数（不依赖 React/DOM）：
//   normalizeAlert / createAlert / evaluateAlert / matchesAny
// 这是推送正确性的关键——服务/Worker 端比对 evaluateAlert，命中即推送，故须精确、
// 对边界与脏输入稳健。

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeAlert,
  createAlert,
  evaluateAlert,
  matchesAny,
} from "../lib/alerts.js";

// ── normalizeAlert ─────────────────────────────────────────────────────
test("normalizeAlert: 合法输入补全 id/createdAt、ticker 大写、默认 active", () => {
  const a = normalizeAlert({ ticker: "spy", direction: "above", price: 500 });
  assert.ok(a);
  assert.equal(a.ticker, "SPY");
  assert.equal(a.direction, "above");
  assert.equal(a.price, 500);
  assert.equal(a.active, true);
  assert.equal(typeof a.id, "string");
  assert.ok(a.id.length > 0);
  assert.ok(a.createdAt);
});

test("normalizeAlert: active 显式 false 被保留（可临时停用）", () => {
  const a = normalizeAlert({ ticker: "QQQ", direction: "below", price: 400, active: false });
  assert.equal(a.active, false);
});

test("normalizeAlert: 非法 ticker（清洗后为空：空 / 纯空白 / 纯符号）→ null", () => {
  assert.equal(normalizeAlert({ ticker: "", direction: "above", price: 100 }), null);
  assert.equal(normalizeAlert({ ticker: "   ", direction: "above", price: 100 }), null);
  assert.equal(normalizeAlert({ ticker: "!!!", direction: "above", price: 100 }), null);
});

test("normalizeAlert: price 非正数 / 非数字 / 缺失 → null", () => {
  assert.equal(normalizeAlert({ ticker: "SPY", direction: "above", price: 0 }), null);
  assert.equal(normalizeAlert({ ticker: "SPY", direction: "above", price: -5 }), null);
  assert.equal(normalizeAlert({ ticker: "SPY", direction: "above", price: "abc" }), null);
  assert.equal(normalizeAlert({ ticker: "SPY", direction: "above" }), null);
});

test("normalizeAlert: direction 非法 / 缺失 → null", () => {
  assert.equal(normalizeAlert({ ticker: "SPY", direction: "sideways", price: 100 }), null);
  assert.equal(normalizeAlert({ ticker: "SPY", direction: "", price: 100 }), null);
});

test("normalizeAlert: 非对象 / null / undefined → null", () => {
  assert.equal(normalizeAlert(null), null);
  assert.equal(normalizeAlert(undefined), null);
  assert.equal(normalizeAlert(42), null);
  assert.equal(normalizeAlert("spy"), null);
});

// ── createAlert ────────────────────────────────────────────────────────
test("createAlert: 生成唯一 id（两次不同 createdAt）", () => {
  const a = createAlert({ ticker: "SPY", direction: "above", price: 500 });
  const b = createAlert({ ticker: "SPY", direction: "above", price: 500 });
  assert.ok(a && b);
  assert.notEqual(a.id, b.id);
});

test("createAlert: 非法输入 → null", () => {
  assert.equal(createAlert({ ticker: "x", direction: "nope", price: 1 }), null);
});

// ── evaluateAlert（触发判定，含边界）────────────────────────────────────
test("evaluateAlert: above 在现价 ≥ 阈值时触发、< 阈值不触发", () => {
  assert.equal(evaluateAlert({ ticker: "SPY", direction: "above", price: 500 }, 500), true); // 边界含
  assert.equal(evaluateAlert({ ticker: "SPY", direction: "above", price: 500 }, 500.01), true);
  assert.equal(evaluateAlert({ ticker: "SPY", direction: "above", price: 500 }, 499.99), false);
});

test("evaluateAlert: below 在现价 ≤ 阈值时触发、> 阈值不触发", () => {
  assert.equal(evaluateAlert({ ticker: "SPY", direction: "below", price: 500 }, 500), true);
  assert.equal(evaluateAlert({ ticker: "SPY", direction: "below", price: 500 }, 499.99), true);
  assert.equal(evaluateAlert({ ticker: "SPY", direction: "below", price: 500 }, 500.01), false);
});

test("evaluateAlert: active=false 的告警永不触发", () => {
  assert.equal(evaluateAlert({ ticker: "SPY", direction: "above", price: 100, active: false }, 999), false);
});

test("evaluateAlert: 非法价格 / 非法告警 → 不触发（稳健降级）", () => {
  assert.equal(evaluateAlert({ ticker: "SPY", direction: "above", price: 100 }, NaN), false);
  assert.equal(evaluateAlert(null, 100), false);
  assert.equal(evaluateAlert({ ticker: "!!!", direction: "above", price: 100 }, 100), false); // 清洗后空 ticker → 非法
});

// ── matchesAny（多条告警中任一触发）─────────────────────────────────────
test("matchesAny: 返回所有触发的告警，按方向与现价匹配", () => {
  const alerts = [
    { id: "a", ticker: "SPY", direction: "above", price: 500 }, // 触发（现价 510）
    { id: "b", ticker: "QQQ", direction: "below", price: 600 }, // 触发
    { id: "c", ticker: "IWM", direction: "above", price: 600 }, // 不触发（510 < 600）
  ];
  const hits = matchesAny(alerts, 510);
  assert.equal(hits.length, 2);
  assert.ok(hits.some((a) => a.id === "a"));
  assert.ok(hits.some((a) => a.id === "b"));
});

test("matchesAny: 非法价格 / 空数组 → 空数组", () => {
  assert.deepEqual(matchesAny([], 500), []);
  assert.deepEqual(matchesAny([{ id: "a", ticker: "SPY", direction: "above", price: 100 }], NaN), []);
  assert.deepEqual(matchesAny(undefined, 500), []);
});