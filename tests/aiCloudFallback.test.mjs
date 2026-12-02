#!/usr/bin/env node
// lib/ai.js cloudFallback 诚实披露守卫(§0r3)
// /api/ai 无 OPENAI_API_KEY / 上游失败时回 model:"simulated"(占位);cloudFallback 必须把它
// 透传给 UI(simulated=true),否则模拟态会被 UI 误标成「☁️ 云端处理(降级)」→ 误导用户以为真跑了云端。
// 用 fetch mock 隔离网络;save/restore globalThis.fetch 防跨测试/跨文件泄漏。
import { test } from "node:test";
import assert from "node:assert/strict";
import { cloudFallback } from "../lib/ai.js";

const origFetch = globalThis.fetch;
function mockFetchOnce(body, opts = {}) {
  const { ok = true, status = 200 } = opts;
  globalThis.fetch = async () => ({
    ok,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  });
}

// 真实云端(model 非 simulated)→ simulated=false,text 透传
test("cloudFallback:真实云端 → simulated=false,text 透传", async () => {
  mockFetchOnce({ response: "real answer", model: "gpt-4o-mini" });
  try {
    const r = await cloudFallback("q", "sys");
    assert.equal(r.text, "real answer");
    assert.equal(r.simulated, false, "真实云端 model 非 simulated → simulated=false");
    assert.equal(r.model, "gpt-4o-mini");
  } finally {
    globalThis.fetch = origFetch;
  }
});

// 模拟态(model==='simulated')→ simulated=true(核心:防被 UI 误标成云端)
test("cloudFallback:模拟态(model==='simulated')→ simulated=true", async () => {
  mockFetchOnce({ response: "[Cloud fallback] ...", model: "simulated" });
  try {
    const r = await cloudFallback("q", "sys");
    assert.equal(r.simulated, true, "model==='simulated' 必须透传 simulated=true");
    assert.equal(r.model, "simulated");
    assert.equal(r.text, "[Cloud fallback] ...");
  } finally {
    globalThis.fetch = origFetch;
  }
});

// 响应缺 model 字段 → 乐观默认 simulated=false(当作真实云端),text 仍透传
test("cloudFallback:缺 model 字段 → simulated=false, model 默认 'cloud'", async () => {
  mockFetchOnce({ response: "ans" });
  try {
    const r = await cloudFallback("q");
    assert.equal(r.simulated, false);
    assert.equal(r.model, "cloud");
    assert.equal(r.text, "ans");
  } finally {
    globalThis.fetch = origFetch;
  }
});

// HTTP 非 200 → 抛错(不吞错)
test("cloudFallback:HTTP 非 200 → 抛 cloud fallback failed", async () => {
  mockFetchOnce({ error: "boom" }, { ok: false, status: 502 });
  try {
    await assert.rejects(() => cloudFallback("q"), /cloud fallback failed/);
  } finally {
    globalThis.fetch = origFetch;
  }
});