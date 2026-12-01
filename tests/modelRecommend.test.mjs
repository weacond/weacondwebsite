import { test } from "node:test";
import assert from "node:assert/strict";
import {
  recommendLocalModel,
  resolveRecommendedModelId,
  effectiveMemoryGB,
  tierForEffGB,
  buildDeviceProfile,
  formatRecommendationBadge,
  TIER_MODEL,
  LOCAL_MODEL_TIERS,
} from "../lib/modelRecommend.js";
import { DEFAULT_MODEL, MODEL_MAP } from "../lib/ai.js";

// ---------- WebGPU 闸门 ----------
test("无 WebGPU → 云端兜底（modelId null、mode cloud、effectiveGB 0）", () => {
  const rec = recommendLocalModel({ totalMemoryGB: 32 });
  assert.equal(rec.mode, "cloud");
  assert.equal(rec.tier, "cloud");
  assert.equal(rec.modelId, null);
  assert.equal(rec.effectiveGB, 0);
  assert.equal(resolveRecommendedModelId({ totalMemoryGB: 32 }), null);
});

test("空 profile（默认无 WebGPU）→ 云端兜底", () => {
  assert.equal(recommendLocalModel().mode, "cloud");
  assert.equal(recommendLocalModel({}).mode, "cloud");
});

// ---------- Mac（统一内存不扣减）----------
test("Mac 16GB + WebGPU → pro（llama-3-8b），有效内存不扣", () => {
  const rec = recommendLocalModel({ hasWebGPU: true, os: "mac", totalMemoryGB: 16 });
  assert.equal(rec.mode, "local");
  assert.equal(rec.tier, "pro");
  assert.equal(rec.modelId, "llama-3-8b");
  assert.equal(rec.effectiveGB, 16);
  assert.match(rec.reason, /不扣减/);
});

test("Mac 8GB + WebGPU → advanced（phi-3-4b），eff 8", () => {
  const rec = recommendLocalModel({ hasWebGPU: true, os: "mac", totalMemoryGB: 8 });
  assert.equal(rec.tier, "advanced");
  assert.equal(rec.modelId, "phi-3-4b");
  assert.equal(rec.effectiveGB, 8);
});

// ---------- Windows（与 OS 共享内存，扣 ~2GB）----------
test("Windows 16GB + WebGPU → 有效 14GB → advanced（phi-3-4b）", () => {
  const rec = recommendLocalModel({ hasWebGPU: true, os: "win", totalMemoryGB: 16 });
  assert.equal(rec.effectiveGB, 14);
  assert.equal(rec.tier, "advanced");
  assert.equal(rec.modelId, "phi-3-4b");
  assert.match(rec.reason, /Windows/);
});

test("Windows 8GB + WebGPU → 有效 6GB → standard（qwen-4b）", () => {
  const rec = recommendLocalModel({ hasWebGPU: true, os: "win", totalMemoryGB: 8 });
  assert.equal(rec.effectiveGB, 6);
  assert.equal(rec.tier, "standard");
  assert.equal(rec.modelId, "qwen-4b");
});

test("Windows 10GB + WebGPU → 有效 8GB → advanced（边界）", () => {
  const rec = recommendLocalModel({ hasWebGPU: true, os: "win", totalMemoryGB: 10 });
  assert.equal(rec.effectiveGB, 8);
  assert.equal(rec.tier, "advanced");
});

// ---------- 低配 / 兜底最小模型 ----------
test("Mac 1GB + WebGPU → ultra-light（DEFAULT_MODEL 0.5B）", () => {
  const rec = recommendLocalModel({ hasWebGPU: true, os: "mac", totalMemoryGB: 1 });
  assert.equal(rec.tier, "ultra-light");
  assert.equal(rec.modelId, DEFAULT_MODEL);
});

test("有 WebGPU 但缺 totalMemoryGB → 有效 0 → ultra-light", () => {
  const rec = recommendLocalModel({ hasWebGPU: true });
  assert.equal(rec.effectiveGB, 0);
  assert.equal(rec.tier, "ultra-light");
  assert.equal(rec.modelId, DEFAULT_MODEL);
});

// ---------- 移动端（额外扣 ~1GB）----------
test("移动端 Mac 6GB + WebGPU → 有效 5GB → standard", () => {
  const rec = recommendLocalModel({ hasWebGPU: true, os: "mac", isMobile: true, totalMemoryGB: 6 });
  assert.equal(rec.effectiveGB, 5);
  assert.equal(rec.tier, "standard");
});

test("effectiveMemoryGB 负值钳制为 0（Windows 1GB 扣 2 → 0）", () => {
  assert.equal(effectiveMemoryGB({ os: "win", totalMemoryGB: 1 }), 0);
  assert.equal(effectiveMemoryGB({ totalMemoryGB: -5 }), 0);
});

// ---------- 未知 OS 不修正 ----------
test("未知 OS 不做内存修正", () => {
  assert.equal(effectiveMemoryGB({ os: "unknown", totalMemoryGB: 8 }), 8);
  assert.equal(effectiveMemoryGB({ totalMemoryGB: 8 }), 8);
});

// ---------- tierForEffGB 边界 ----------
test("tierForEffGB 升档阈值 2/4/8/16", () => {
  assert.equal(tierForEffGB(0), "ultra-light");
  assert.equal(tierForEffGB(1.99), "ultra-light");
  assert.equal(tierForEffGB(2), "light");
  assert.equal(tierForEffGB(3.99), "light");
  assert.equal(tierForEffGB(4), "standard");
  assert.equal(tierForEffGB(7.99), "standard");
  assert.equal(tierForEffGB(8), "advanced");
  assert.equal(tierForEffGB(15.99), "advanced");
  assert.equal(tierForEffGB(16), "pro");
});

// ---------- TIER_MODEL 完整性 / 单调 ----------
test("TIER_MODEL 覆盖 5 档且 modelId 合法（ultra-light 用 DEFAULT，其余在 MODEL_MAP）", () => {
  for (const t of ["ultra-light", "light", "standard", "advanced", "pro"]) {
    assert.ok(TIER_MODEL[t], `TIER_MODEL 缺档 ${t}`);
    if (t === "ultra-light") {
      assert.equal(TIER_MODEL[t], DEFAULT_MODEL);
    } else {
      // 简写 id 必须是 MODEL_MAP 的合法键（否则 resolveModelId 无法解析为 web-llm 真实 id）
      assert.ok(MODEL_MAP[TIER_MODEL[t]], `${TIER_MODEL[t]} 不在 MODEL_MAP`);
    }
  }
  assert.equal(LOCAL_MODEL_TIERS.length, 5);
});

// ---------- 推荐单调性：内存越大，档位不降 ----------
test("推荐单调：mac 1/4/8/16GB 档位严格递增（ultra-light→standard→advanced→pro）", () => {
  const order = { "ultra-light": 0, light: 1, standard: 2, advanced: 3, pro: 4, cloud: -1 };
  const tiers = [1, 4, 8, 16].map((gb) => recommendLocalModel({ hasWebGPU: true, os: "mac", totalMemoryGB: gb }).tier);
  assert.deepEqual(tiers, ["ultra-light", "standard", "advanced", "pro"]);
  const idx = tiers.map((t) => order[t]);
  for (let i = 1; i < idx.length; i++) assert.ok(idx[i] > idx[i - 1], "档位未单调递增");
});

// ---------- buildDeviceProfile（纯：navigator-like 入参）----------
test("buildDeviceProfile：各 OS/移动/WebGPU/内存探测", () => {
  // Mac 桌面 + WebGPU + 16GB
  let p = buildDeviceProfile({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) Chrome/120", gpu: {}, deviceMemory: 16 });
  assert.equal(p.os, "mac");
  assert.equal(p.isMobile, false);
  assert.equal(p.hasWebGPU, true);
  assert.equal(p.totalMemoryGB, 16);

  // Windows + 无 WebGPU
  p = buildDeviceProfile({ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120", deviceMemory: 8 });
  assert.equal(p.os, "win");
  assert.equal(p.hasWebGPU, false);
  assert.equal(p.totalMemoryGB, 8);

  // 移动端 Android
  p = buildDeviceProfile({ userAgent: "Mozilla/5.0 (Linux; Android 13; Pixel) Chrome/120 Mobile", gpu: {}, deviceMemory: 6 });
  assert.equal(p.isMobile, true);
  assert.equal(p.hasWebGPU, true);

  // 空 nav → 全默认、无内存
  p = buildDeviceProfile({});
  assert.equal(p.os, "unknown");
  assert.equal(p.hasWebGPU, false);
  assert.equal(p.totalMemoryGB, 0);

  // deviceMemory 缺失（Firefox/Safari）→ 0；非有限数 → 0
  assert.equal(buildDeviceProfile({ userAgent: "x", deviceMemory: undefined }).totalMemoryGB, 0);
  assert.equal(buildDeviceProfile({ userAgent: "x", deviceMemory: "n/a" }).totalMemoryGB, 0);
});

test("buildDeviceProfile + recommendLocalModel 组合：Mac 16GB WebGPU → pro", () => {
  const rec = recommendLocalModel(buildDeviceProfile({ userAgent: "Macintosh", gpu: {}, deviceMemory: 16 }));
  assert.equal(rec.mode, "local");
  assert.equal(rec.modelId, "llama-3-8b");
});

// ---------- formatRecommendationBadge（双语、隐私优先、DRY）----------
test("badge：本地推荐含隐私措辞 + 档位标签 + 有效内存", () => {
  const rec = recommendLocalModel({ hasWebGPU: true, os: "mac", totalMemoryGB: 4 });
  const zh = formatRecommendationBadge(rec, "zh");
  const en = formatRecommendationBadge(rec, "en");
  assert.ok(zh.includes("隐私") && zh.includes("不出设备"), "zh 含隐私措辞");
  assert.ok(zh.includes("标准"), "zh 含档位标签(mac 4GB→standard)");
  assert.ok(zh.includes("4"), "zh 含有效内存(mac 4GB 不扣→4)");
  assert.ok(en.includes("Privacy") && en.includes("never leaves your device"), "en 含隐私措辞");
  assert.ok(en.includes("Standard"), "en 含档位标签");
  assert.notDeepEqual(zh, en, "中英不同");
});

test("badge：cloud 模式含 WebGPU/云端提示", () => {
  const rec = recommendLocalModel({ hasWebGPU: false });
  const zh = formatRecommendationBadge(rec, "zh");
  const en = formatRecommendationBadge(rec, "en");
  assert.ok(zh.includes("WebGPU") && zh.includes("云端"), "zh cloud");
  assert.ok(en.includes("WebGPU") && en.includes("cloud"), "en cloud");
});

test("badge：内存未知(Firefox/Safari, eff=0)→ 不显示误导的 0GB，改说最低/未知", () => {
  const rec = recommendLocalModel({ hasWebGPU: true, os: "unknown", totalMemoryGB: 0 });
  const zh = formatRecommendationBadge(rec, "zh");
  const en = formatRecommendationBadge(rec, "en");
  assert.ok(!zh.includes("0GB"), "zh 不显示 0GB");
  assert.ok(zh.includes("最低") || zh.includes("未知"), "zh 改说最低/未知");
  assert.ok(!en.includes("0GB"), "en 不显示 0GB");
  assert.ok(en.includes("unknown") || en.includes("minimal"), "en 改说 minimal/unknown");
  assert.ok(zh.includes("隐私") && en.includes("Privacy"), "仍含隐私措辞");
});

test("badge：空/异常入参不抛错，回退安全文案", () => {
  const zh = formatRecommendationBadge(null, "zh");
  const en = formatRecommendationBadge(undefined, "en");
  assert.ok(typeof zh === "string" && zh.length > 0);
  assert.ok(typeof en === "string" && en.length > 0);
  assert.ok(zh.includes("隐私") && en.includes("Privacy"));
});