#!/usr/bin/env node
// lib/ai.js 单测（node:test）— 仅覆盖【纯、确定性】部分。
// 引擎/WebGPU/动态 import 相关（loadLocalModel/localInference*/getAvailableModels/cloudFallback）
// 依赖浏览器或网络，不在此测（见文件注释）。本测试锁模型 id 解析与能力探测的纯逻辑。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  resolveModelId,
  checkWebGPUSupport,
  MODEL_MAP,
  DEFAULT_MODEL,
  MODEL_METADATA,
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
  assert.equal(resolveModelId("llama-3-8b"), MODEL_MAP["llama-3-8b"]);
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