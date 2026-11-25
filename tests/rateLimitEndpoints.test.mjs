// 新增端点限流回归测试（backtest / marketdata / auth / send-digest）。
// 沿用 /api/checkout 的限流测试风格：用唯一 IP 开全新桶，循环 limit+1 次，
// 最后一次应 429 + Retry-After。各 ok 路径均 network-free（缺参 / 无密钥 / 无 relay 降级）。
import { test } from "node:test";
import assert from "node:assert/strict";
import backtestHandler from "../pages/api/backtest.js";
import marketdataHandler from "../pages/api/marketdata.js";
import authHandler from "../pages/api/auth.js";
import digestHandler from "../pages/api/send-digest.js";
import alertsHandler from "../pages/api/alerts.js";
import newsAlertsHandler from "../pages/api/news-alerts.js";
import manageSubHandler from "../pages/api/manage-subscription.js";

// 轻量 mock res（status/json/setHeader 链式；setHeader 供限流 429 的 Retry-After）
function makeRes() {
  const res = {
    statusCode: 200,
    body: null,
    headers: {},
    setHeader(k, v) {
      res.headers[k] = v;
      return res;
    },
    status(c) {
      res.statusCode = c;
      return res;
    },
    json(o) {
      res.body = o;
      return res;
    },
  };
  return res;
}

// 用唯一 IP 开全新桶，循环 limit+1 次，断言最后一次 429 + Retry-After。
async function exhaust(handler, req, limit) {
  let last = null;
  for (let i = 0; i <= limit; i++) {
    const res = makeRes();
    await handler(req, res);
    last = res;
  }
  assert.equal(last.statusCode, 429, `超过 ${limit}/min 后应 429`);
  assert.equal(last.body.error, "Too many requests, slow down");
  assert.ok(last.headers["Retry-After"] != null, "应带 Retry-After 头");
}

// backtest: CPU 重操作，默认 30/min。POST {} → 400（缺 strategy，network-free），耗尽后 429。
test("backtest: 超 IP 限流 → 429（防 CPU DoS）", async () => {
  const prev = process.env.BACKTEST_RATE_LIMIT_PER_MIN;
  process.env.BACKTEST_RATE_LIMIT_PER_MIN = "3";
  try {
    const req = {
      method: "POST",
      body: {},
      headers: { "cf-connecting-ip": "rl-bt-" + Math.random().toString(36).slice(2) },
    };
    await exhaust(backtestHandler, req, 3);
  } finally {
    if (prev === undefined) delete process.env.BACKTEST_RATE_LIMIT_PER_MIN;
    else process.env.BACKTEST_RATE_LIMIT_PER_MIN = prev;
  }
});

// marketdata: 第三方配额放大，默认 30/min。无 ALPHA_VANTAGE key → 降级模拟（network-free）。
test("marketdata: 超 IP 限流 → 429（防配额放大）", async () => {
  const prevLimit = process.env.MARKETDATA_RATE_LIMIT_PER_MIN;
  const prevKey = process.env.ALPHA_VANTAGE_API_KEY;
  process.env.MARKETDATA_RATE_LIMIT_PER_MIN = "3";
  delete process.env.ALPHA_VANTAGE_API_KEY; // 无密钥 → 降级 mock，ok 路径不触网
  try {
    const req = {
      method: "GET",
      url: "http://localhost/api/marketdata?symbol=SPY",
      headers: { "cf-connecting-ip": "rl-md-" + Math.random().toString(36).slice(2) },
    };
    await exhaust(marketdataHandler, req, 3);
  } finally {
    if (prevLimit === undefined) delete process.env.MARKETDATA_RATE_LIMIT_PER_MIN;
    else process.env.MARKETDATA_RATE_LIMIT_PER_MIN = prevLimit;
    if (prevKey === undefined) delete process.env.ALPHA_VANTAGE_API_KEY;
    else process.env.ALPHA_VANTAGE_API_KEY = prevKey;
  }
});

// auth: 撞库，默认 10/min。限流置于 503 前，无 Supabase → 503（network-free），耗尽后 429。
test("auth: 超 IP 限流 → 429（防撞库）", async () => {
  const prev = process.env.AUTH_RATE_LIMIT_PER_MIN;
  process.env.AUTH_RATE_LIMIT_PER_MIN = "3";
  try {
    const req = {
      method: "POST",
      body: {},
      headers: { "cf-connecting-ip": "rl-auth-" + Math.random().toString(36).slice(2) },
    };
    await exhaust(authHandler, req, 3);
  } finally {
    if (prev === undefined) delete process.env.AUTH_RATE_LIMIT_PER_MIN;
    else process.env.AUTH_RATE_LIMIT_PER_MIN = prev;
  }
});

// send-digest: 邮件中继滥用，默认 10/min。无 relay → 预览（network-free），耗尽后 429。
test("send-digest: 超 IP 限流 → 429（防中继滥用）", async () => {
  const prev = process.env.DIGEST_RATE_LIMIT_PER_MIN;
  process.env.DIGEST_RATE_LIMIT_PER_MIN = "3";
  try {
    const req = {
      method: "POST",
      body: {},
      headers: { "cf-connecting-ip": "rl-digest-" + Math.random().toString(36).slice(2) },
    };
    await exhaust(digestHandler, req, 3);
  } finally {
    if (prev === undefined) delete process.env.DIGEST_RATE_LIMIT_PER_MIN;
    else process.env.DIGEST_RATE_LIMIT_PER_MIN = prev;
  }
});

// alerts: 价格告警写路由（POST 落库 Supabase，且 resolveUser 信任 body.email——弱鉴权），
// 默认 30/min。POST {} → 422（action 非法，network-free），耗尽后 429。
test("alerts: 超 IP 限流 → 429（防弱鉴权写滥用）", async () => {
  const prev = process.env.ALERTS_RATE_LIMIT_PER_MIN;
  process.env.ALERTS_RATE_LIMIT_PER_MIN = "3";
  try {
    const req = {
      method: "POST",
      body: "{}",
      headers: { "cf-connecting-ip": "rl-al-001" },
    };
    await exhaust(alertsHandler, req, 3);
  } finally {
    if (prev === undefined) delete process.env.ALERTS_RATE_LIMIT_PER_MIN;
    else process.env.ALERTS_RATE_LIMIT_PER_MIN = prev;
  }
});

// news-alerts: 突发新闻告警写路由（镜像 alerts.js），默认 30/min。
test("news-alerts: 超 IP 限流 → 429（防弱鉴权写滥用）", async () => {
  const prev = process.env.NEWS_ALERTS_RATE_LIMIT_PER_MIN;
  process.env.NEWS_ALERTS_RATE_LIMIT_PER_MIN = "3";
  try {
    const req = {
      method: "POST",
      body: "{}",
      headers: { "cf-connecting-ip": "rl-nal-001" },
    };
    await exhaust(newsAlertsHandler, req, 3);
  } finally {
    if (prev === undefined) delete process.env.NEWS_ALERTS_RATE_LIMIT_PER_MIN;
    else process.env.NEWS_ALERTS_RATE_LIMIT_PER_MIN = prev;
  }
});

// manage-subscription: Billing Portal 会话创建（高成本/罕见），默认 10/min。
// 限流置于 STRIPE 检查前，故无密钥时 1-3 次 503（network-free），耗尽后 429。
test("manage-subscription: 超 IP 限流 → 429（防 Portal 会话滥用）", async () => {
  const prevLimit = process.env.MANAGE_SUBSCRIPTION_RATE_LIMIT_PER_MIN;
  const prevKey = process.env.STRIPE_SECRET_KEY;
  process.env.MANAGE_SUBSCRIPTION_RATE_LIMIT_PER_MIN = "3";
  delete process.env.STRIPE_SECRET_KEY; // 无密钥 → 1-3 次 503，不触网
  try {
    const req = {
      method: "POST",
      body: "{}",
      headers: { "cf-connecting-ip": "rl-ms-001" },
    };
    await exhaust(manageSubHandler, req, 3);
  } finally {
    if (prevLimit === undefined) delete process.env.MANAGE_SUBSCRIPTION_RATE_LIMIT_PER_MIN;
    else process.env.MANAGE_SUBSCRIPTION_RATE_LIMIT_PER_MIN = prevLimit;
    if (prevKey === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = prevKey;
  }
});