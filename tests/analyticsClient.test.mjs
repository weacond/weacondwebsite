#!/usr/bin/env node
// lib/analytics.client.js trackEvent 守卫(§0t 隐私优先漏斗埋点)
// 隐私不变量:SSR 安全 / 默认 opt-in 关 / DNT 强制 opt-out / 白名单 / PII-free。
// 全用 ctx 依赖注入(window/navigator/readConsent/dnt/dataLayer),无全局污染、确定性。
import { test } from "node:test";
import assert from "node:assert/strict";
import { trackEvent, dntActive } from "../lib/analytics.client.js";
import { ALLOWED_EVENTS } from "../lib/analytics.js";

// 构造一个「同意 analytics」的 storage(模拟 localStorage 已存同意记录)
const consentStorage = (analytics) => ({
  _s: { "weacond.cookie-consent": JSON.stringify({ version: 1, essential: true, analytics }) },
  getItem(k) {
    return this._s[k] != null ? this._s[k] : null;
  },
});
// 默认注入 no-op fetch + endpoint,避免真发网络;返回 { fetch, calls } 便于断言交付
const browser = (analytics = false, dataLayer = []) => {
  const calls = [];
  return {
    storage: consentStorage(analytics),
    window: { location: { pathname: "/pricing" }, dataLayer },
    readConsent: (s) => {
      const raw = s && s.getItem("weacond.cookie-consent");
      return raw ? JSON.parse(raw) : { version: 1, essential: true, analytics: false };
    },
    dataLayer,
    dnt: false,
    endpoint: "/api/events",
    fetch: (url, opts) => {
      calls.push({ url, opts });
      return Promise.resolve({ ok: true });
    },
    __calls: calls,
  };
};

// SSR:window 未定义 → null
test("trackEvent:SSR(无 window)→ null", () => {
  assert.equal(trackEvent("page_view", {}, { window: undefined, dnt: false }), null);
});

// 默认 opt-in 关:无同意 → 不上报,不 push
test("trackEvent:无同意(analytics 默认关)→ null", () => {
  const b = browser(false);
  const p = trackEvent("page_view", {}, b);
  assert.equal(p, null, "未同意 → 不上报");
  assert.equal(b.dataLayer.length, 0, "未同意 → 不 push");
});

// 同意 + 未 DNT → 上报 + push 到 dataLayer
test("trackEvent:已同意 analytics → 返回 payload 并 push dataLayer", () => {
  const b = browser(true);
  const p = trackEvent("plan_matched", { plan: "pro" }, b);
  assert.ok(p && p.event, "应返回 payload");
  assert.equal(p.event.type, "plan_matched");
  assert.equal(p.event.plan, "pro");
  assert.equal(b.dataLayer.length, 1, "应 push 到 dataLayer");
});

// 非白名单事件 → 静默丢弃(即便已同意)
test("trackEvent:非白名单事件 → null(防垃圾/误埋点)", () => {
  const b = browser(true);
  assert.equal(trackEvent("garbage_event", {}, b), null);
  assert.equal(b.dataLayer.length, 0);
});

// DNT 强制 opt-out:即使同意也不上报(隐私不变量)
test("trackEvent:DNT 开启 → 即便同意也不上报", () => {
  const b = browser(true);
  b.dnt = true;
  assert.equal(trackEvent("page_view", {}, b), null, "DNT → 强制 opt-out");
  assert.equal(b.dataLayer.length, 0);
});

// PII-free:事件只含 type + 给定 props + ts/locale,绝不凭空多出 PII 字段
test("trackEvent:PII-free(事件只含 type+props+ts/locale,无 PII)", () => {
  const b = browser(true);
  const p = trackEvent("onboarding_intent", { intent: "learn" }, b);
  const keys = new Set(Object.keys(p.event));
  for (const k of keys) {
    assert.ok(["type", "intent", "ts", "locale"].includes(k), `不应出现意外字段(疑 PII):${k}`);
  }
  for (const pii of ["email", "name", "phone", "ip", "userId"]) {
    assert.ok(!(pii in p.event), `不应含 PII 字段:${pii}`);
  }
});

// dntActive 注入:doNotTrack "1"/"yes" → true;"0"/无 → false
test("dntActive:注入 navigator 判定 DNT", () => {
  assert.equal(dntActive({ doNotTrack: "1" }), true);
  assert.equal(dntActive({ doNotTrack: "yes" }), true);
  assert.equal(dntActive({ doNotTrack: "0" }), false);
  assert.equal(dntActive({}), false);
  assert.equal(dntActive(undefined), false); // 无 navigator(SSR)
});

// 白名单含 §0t 漏斗事件
test("ALLOWED_EVENTS 含 §0t 漏斗事件(plan_matched / onboarding_intent / tool_open)", () => {
  assert.ok(ALLOWED_EVENTS.has("plan_matched"), "缺 plan_matched");
  assert.ok(ALLOWED_EVENTS.has("onboarding_intent"), "缺 onboarding_intent");
  assert.ok(ALLOWED_EVENTS.has("tool_open"), "缺 tool_open");
});

// §0x 转化(north-star):signup 事件已在白名单(login.js 两条成功路径埋点)
test("ALLOWED_EVENTS 含 §0x 转化事件 signup", () => {
  assert.ok(ALLOWED_EVENTS.has("signup"), "缺 signup");
});

// §0x 转化:trackEvent("signup", { channel }) → PII-free payload,channel 保留、无 PII 凭空多出
test("trackEvent:signup 转化 → PII-free 且保留 channel", () => {
  const b = browser(true);
  const p = trackEvent("signup", { channel: "supabase" }, b);
  assert.ok(p && p.event, "应返回 payload");
  assert.equal(p.event.type, "signup");
  assert.equal(p.event.channel, "supabase", "channel 应保留");
  const keys = new Set(Object.keys(p.event));
  for (const k of keys) {
    assert.ok(["type", "channel", "ts", "locale"].includes(k), `不应出现意外字段(疑 PII):${k}`);
  }
  for (const pii of ["email", "name", "phone", "ip", "userId"]) {
    assert.ok(!(pii in p.event), `不应含 PII 字段:${pii}`);
  }
});

// §0y 漏斗顶端:cta_click 在首页 CTA 区埋点 → PII-free(仅 cta id,不含查询/标识)
test("ALLOWED_EVENTS 含 cta_click", () => {
  assert.ok(ALLOWED_EVENTS.has("cta_click"), "缺 cta_click");
});

test("trackEvent:cta_click → PII-free 且保留 cta id", () => {
  const b = browser(true);
  const p = trackEvent("cta_click", { cta: "home_pricing" }, b);
  assert.ok(p && p.event, "应返回 payload");
  assert.equal(p.event.type, "cta_click");
  assert.equal(p.event.cta, "home_pricing", "cta id 应保留");
  const keys = new Set(Object.keys(p.event));
  for (const k of keys) {
    assert.ok(["type", "cta", "ts", "locale"].includes(k), `不应出现意外字段(疑 PII):${k}`);
  }
});

// §0u 交付:consent 后 fire-and-forget POST 到 endpoint(PII-free payload)
test("trackEvent:已同意 → 交付到 endpoint(POST,1 次)", () => {
  const b = browser(true);
  const p = trackEvent("plan_matched", { plan: "pro" }, b);
  assert.ok(p, "应返回 payload");
  assert.equal(b.__calls.length, 1, "应 POST 1 次");
  assert.equal(b.__calls[0].url, "/api/events");
  assert.equal(b.__calls[0].opts.method, "POST");
});

// §0u 交付:DNT / 未同意 / 非白名单 → 不 POST(隐私优先)
test("trackEvent:DNT → 不交付(不 POST)", () => {
  const b = browser(true);
  b.dnt = true;
  assert.equal(trackEvent("plan_matched", { plan: "pro" }, b), null);
  assert.equal(b.__calls.length, 0, "DNT → 不 POST");
});

// §0u 交付:endpoint 置空 → 显式禁用,不 POST
test("trackEvent:endpoint 置空 → 不交付", () => {
  const b = browser(true);
  b.endpoint = "";
  trackEvent("plan_matched", { plan: "pro" }, b);
  assert.equal(b.__calls.length, 0, "endpoint 空 → 不 POST");
});