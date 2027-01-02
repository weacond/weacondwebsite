#!/usr/bin/env node
// lib/ai.js 单测（node:test）— 仅覆盖【纯、确定性】部分。
// 引擎/WebGPU/动态 import 相关（loadLocalModel/localInference*/getAvailableModels/cloudFallback）
// 依赖浏览器或网络，不在此测（见文件注释）。本测试锁模型 id 解析与能力探测的纯逻辑。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  resolveModelId,
  checkWebGPUSupport,
  MODEL_MAP,
  DEFAULT_MODEL,
  MODEL_METADATA,
  groundedMessages,
} from "../lib/ai.js";

// —— resolveModelId：UI 简写 → 真实 web-llm 模型 id，未命中则原样透传，缺省走兜底 ——
test("resolveModelId：缺省/null/undefined/空串 → DEFAULT_MODEL（兜底）", () => {
  assert.equal(resolveModelId(), DEFAULT_MODEL);
  assert.equal(resolveModelId(null), DEFAULT_MODEL);
  assert.equal(resolveModelId(undefined), DEFAULT_MODEL);
  assert.equal(resolveModelId(""), DEFAULT_MODEL);
});
test("resolveModelId：已知简写 → 映射到真实 id", () => {
  assert.equal(resolveModelId("qwen-1.8b"), MODEL_MAP["qwen-1.8b"]);
  assert.equal(resolveModelId("qwen-7b"), MODEL_MAP["qwen-7b"]);
  assert.equal(resolveModelId("phi-3-4b"), MODEL_MAP["phi-3-4b"]);
  // 映射后应是合法 web-llm id（mlc 结尾），而非 UI 简写本身
  assert.ok(resolveModelId("qwen-1.8b").endsWith("-mlc"));
  assert.notEqual(resolveModelId("qwen-1.8b"), "qwen-1.8b");
});
test("resolveModelId：未收录的 id 原样透传（不崩、不改写）", () => {
  assert.equal(resolveModelId("Some-Custom-Model-mlc"), "Some-Custom-Model-mlc");
  assert.equal(resolveModelId("not-in-map"), "not-in-map");
});

// —— checkWebGPUSupport：Node 环境无 navigator → 必为 false（能力探测的 fail-closed）——
test("checkWebGPUSupport：Node（无 navigator）→ false", () => {
  assert.equal(checkWebGPUSupport(), false);
});

// —— 常量形状：MODEL_MAP / MODEL_METADATA / DEFAULT_MODEL 自洽 ——
test("常量自洽：MODEL_METADATA 覆盖 MODEL_MAP 全部 key，DEFAULT_MODEL 已定义", () => {
  const mapKeys = Object.keys(MODEL_MAP);
  assert.ok(mapKeys.length >= 1, "MODEL_MAP 至少一项");
  for (const k of mapKeys) {
    assert.ok(MODEL_METADATA[k], `MODEL_METADATA 缺 key: ${k}`);
    assert.ok(typeof MODEL_MAP[k] === "string" && MODEL_MAP[k].length > 0, "映射值应为非空字符串");
  }
  assert.equal(typeof DEFAULT_MODEL, "string");
  assert.ok(DEFAULT_MODEL.length > 0, "DEFAULT_MODEL 应为非空");
});

// —— groundedMessages（续作⑤·接地最优）：优先用调用方 systemPrompt 作【权威系统提示】——
// 把已确定的事实（如策略审计系统提示，已内嵌确定性审计 + 反幻觉指令）放进 system，比拼进 user 更稳，
// 且跳过通用 RAG 避免双重接地。无 systemPrompt 时回退通用 RAG，行为与既往一致（向后兼容）。
test("groundedMessages：systemPrompt 非空 → 作为首条 system 消息，置于用户消息之前（权威接地）", () => {
  const sys = "AUDIT-SYSTEM：仅依据以下确定性事实回答，查不到则说不知道，绝不编造……";
  const out = groundedMessages([{ role: "user", content: "这个策略可信吗？" }], { systemPrompt: sys, lang: "zh" });
  assert.equal(out.length, 2, "应恰好 system + 一条 user");
  assert.deepEqual(out[0], { role: "system", content: sys }, "首条应为传入的审计系统提示");
  assert.deepEqual(out[1], { role: "user", content: "这个策略可信吗？" }, "用户问句原样保留");
});

test("groundedMessages：显式 systemPrompt 优先于通用 RAG（首条恰为传入值，证明未走 RAG 生成）", () => {
  const out = groundedMessages([{ role: "user", content: "q" }], {
    systemPrompt: "EXPLICIT-AUDIT-SYS",
    query: "q", // 即便给了 query，显式 systemPrompt 仍优先 → 跳过 RAG
    lang: "en",
  });
  assert.equal(out[0].role, "system");
  assert.equal(out[0].content, "EXPLICIT-AUDIT-SYS", "应恰为传入 systemPrompt，而非 RAG 生成的提示");
});

test("groundedMessages：与 normalizeMessages 协作（字符串消息规整为 user）", () => {
  const out = groundedMessages("just-a-string", { systemPrompt: "S", lang: "zh" });
  assert.deepEqual(out, [
    { role: "system", content: "S" },
    { role: "user", content: "just-a-string" },
  ]);
});

test("groundedMessages：无 systemPrompt 且 grounded:false → 原样返回（不加 system，向后兼容）", () => {
  const msgs = [{ role: "user", content: "hello" }];
  const out = groundedMessages(msgs, { grounded: false, query: "hello" });
  assert.deepEqual(out, msgs, "grounded:false 且无显式 systemPrompt 应原样返回");
});

test("groundedMessages：空串/undefined/null/非字符串 systemPrompt 均不误触显式分支", () => {
  for (const sp of ["", undefined, null, 42, "  "]) {
    const out = groundedMessages([{ role: "user", content: "q" }], { systemPrompt: sp, grounded: false });
    assert.deepEqual(out, [{ role: "user", content: "q" }], `systemPrompt=${JSON.stringify(sp)} 不应触发显式 system`);
  }
});

// —— 许可合规守卫（PLAN §3.1/§8：只上架 Apache-2.0/MIT 模型）——
test("许可合规：curated 许可 ∈ {Apache 2.0, MIT} 且 lib/ai.js 无 Llama 残留", () => {
  const src = readFileSync(new URL("../lib/ai.js", import.meta.url), "utf8");
  assert.ok(!/llama/i.test(src), "lib/ai.js 不得残留 Llama 系");
  assert.ok(src.includes("LICENSE_VETTED_PREFIXES"), "必须保留许可白名单过滤");
  for (const [id, m] of Object.entries(MODEL_METADATA)) {
    assert.ok(["Apache 2.0", "MIT"].includes(m.license), `${id} license=${m.license}`);
  }
});
