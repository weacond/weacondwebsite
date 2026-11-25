// tests/newsHeadlinesApi.test.mjs — pages/api/news-headlines.js 端点级契约
//
// 覆盖（无网络：注入 globalThis.fetch 模拟 GDELT）：
//   非 GET            → 405
//   GET + 网络失败     → 200 + ok:true + live:false + headlines:[]（优雅降级，绝不 500）
//   GET + 空 articles  → 200 + live:true + headlines:[]（源可达但无数据）
//   GET + 有 articles  → 200 + live:true + headlines 归一化（title/url/source/ts）
//   query / timespan / limit 透传到取数
//   缓存命中：同参二次请求 fetch 只调 1 次（仅 live 结果入缓存）
//   隐私：headline 只含 title/url/source/ts/severity，绝不含 PII / 订阅字段
// 注：fetchHeadlines 默认用 globalThis.fetch；各测试用唯一 query 避免模块级缓存串扰。

import { test } from "node:test";
import assert from "node:assert/strict";
import handler from "../pages/api/news-headlines.js";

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

function makeHeaders(obj = {}) {
  const h = { ...obj };
  h.get = (k) => (Object.prototype.hasOwnProperty.call(h, k) ? h[k] : undefined);
  return h;
}

// 注入 fetch：resFactory 决定 fetch 返回值；记调用 URL 以便断言透传
function setFetch(resFactory, log = []) {
  globalThis.fetch = async (url) => {
    log.push(url);
    return resFactory(url);
  };
}

test("news-headlines: 非 GET → 405", async () => {
  const res = makeRes();
  await handler({ method: "POST", headers: makeHeaders() }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.body.error, "method_not_allowed");
});

test("news-headlines: 网络失败 → 200 + live:false + 空（优雅降级，绝不 500）", async () => {
  setFetch(() => {
    throw new Error("network down");
  });
  try {
    const res = makeRes();
    await handler({ method: "GET", headers: makeHeaders(), url: "http://x/api/news-headlines?query=err-1" }, res);
    assert.equal(res.statusCode, 200, "取数失败也恒 200");
    assert.equal(res.body.ok, true);
    assert.equal(res.body.live, false, "网络异常 → live:false");
    assert.deepEqual(res.body.headlines, []);
    assert.equal(res.body.errors, 1);
  } finally {
    globalThis.fetch = undefined;
  }
});

test("news-headlines: 空 articles → 200 + live:true + 空", async () => {
  setFetch(() => ({ ok: true, json: async () => ({ articles: [] }) }));
  try {
    const res = makeRes();
    await handler({ method: "GET", headers: makeHeaders(), url: "http://x/api/news-headlines?query=empty-1" }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.live, true, "拿到真实响应 → live:true");
    assert.deepEqual(res.body.headlines, []);
  } finally {
    globalThis.fetch = undefined;
  }
});

test("news-headlines: 有 articles → 归一化（title/url/source/ts）", async () => {
  setFetch(() => ({
    ok: true,
    json: async () => ({
      articles: [
        { title: "NVDA rallies on earnings", url: "https://n.com/1", domain: "n.com", seendate: "20260101T080000Z" },
        { title: "", url: "https://n.com/2" }, // 空标题 → 丢弃
        { title: "Federal funds rate", url: "https://n.com/3", domain: "fed.gov", seendate: "2026-01-01T08:00:00Z" },
      ],
    }),
  }));
  try {
    const res = makeRes();
    await handler({ method: "GET", headers: makeHeaders(), url: "http://x/api/news-headlines?query=parse-1" }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.live, true);
    assert.equal(res.body.headlines.length, 2, "空标题被丢弃");
    assert.equal(res.body.headlines[0].title, "NVDA rallies on earnings");
    assert.equal(res.body.headlines[0].url, "https://n.com/1");
    assert.equal(res.body.headlines[0].source, "n.com");
    assert.equal(Number.isFinite(res.body.headlines[0].ts), true, "紧凑时间戳解析为 ms");
  } finally {
    globalThis.fetch = undefined;
  }
});

test("news-headlines: query / timespan 透传到取数 URL", async () => {
  const log = [];
  setFetch((url) => ({ ok: true, json: async () => ({ articles: [] }) }), log);
  try {
    const res = makeRes();
    await handler(
      {
        method: "GET",
        headers: makeHeaders(),
        url: "http://x/api/news-headlines?query=NVDAearnings&timespan=3h&limit=15",
      },
      res,
    );
    assert.equal(res.statusCode, 200);
    const called = log[0] || "";
    assert.ok(called.includes("query=NVDAearnings"), "query 透传");
    assert.ok(called.includes("timespan=3h"), "timespan 透传");
    assert.ok(called.includes("maxrecords=15"), "limit 透传到 maxrecords");
  } finally {
    globalThis.fetch = undefined;
  }
});

test("news-headlines: 缓存命中（同参二次请求 fetch 只调 1 次）", async () => {
  const log = [];
  setFetch((url) => ({ ok: true, json: async () => ({ articles: [{ title: "hit", url: "https://n.com/h" }] }) }), log);
  try {
    const res = makeRes();
    const url = "http://x/api/news-headlines?query=cache-unique-1";
    await handler({ method: "GET", headers: makeHeaders(), url }, res);
    await handler({ method: "GET", headers: makeHeaders(), url }, res); // 同参二次
    assert.equal(log.length, 1, "二次命中缓存，fetch 仅 1 次");
  } finally {
    globalThis.fetch = undefined;
  }
});

test("news-headlines: 隐私 — headline 不含 PII / 订阅字段", async () => {
  setFetch(() => ({
    ok: true,
    json: async () => ({
      articles: [{ title: "x", url: "https://n.com/1", email: "user@x.com", subscription: "pro", domain: "n.com" }],
    }),
  }));
  try {
    const res = makeRes();
    await handler({ method: "GET", headers: makeHeaders(), url: "http://x/api/news-headlines?query=privacy-1" }, res);
    const h = res.body.headlines[0];
    assert.equal(h.title, "x");
    assert.equal(h.url, "https://n.com/1");
    // 归一化器只挑白名单字段，绝不透传 PII / 订阅明文
    assert.equal(h.email, undefined, "绝不泄露 email");
    assert.equal(h.subscription, undefined, "绝不泄露 subscription");
  } finally {
    globalThis.fetch = undefined;
  }
});