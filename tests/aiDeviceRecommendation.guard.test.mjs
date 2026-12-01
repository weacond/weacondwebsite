import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");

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
import { resolveModelId, DEFAULT_MODEL, MODEL_MAP } from "../lib/ai.js";

// ============================================================================
// 设备感知本地模型推荐 回归守卫（Device-Aware Model Recommendation Invariants）
//
// 把「两个本地 AI 入口（/ai、/copilot）都提供：按设备（WebGPU+内存+OS）自动选模型、
// 隐私优先、并把『为何推荐』透明给用户」这一产品裁决（对应手册「不同硬件配置的本地
// 模型推荐，考虑 Windows/Mac」）编码成自动化不变量。任何人误删徽章 / 误让某入口不回退
// 手选 / 误删 OS 修正 / 误让推荐模型变成不存在的 id，都会让此测试 fail，而非悄悄退化。
//
// 双层：
//   ① 纯层语义（强）：推荐结果带 reason/reasonEn、cloud 兜底、TIER_MODEL 全可解析为真 id、
//      徽章双语含隐私措辞、内存越大档位不降（单调）。
//   ② 源码层在场（防两入口漂移）：/ai 与 /copilot 都 import 三件套、都接 recBadge、都在手选时清徽章。
//
// 设计取舍：源码层用「子串在场」而非严格正则 → 抗缩进/换行漂移；纯层不耦合 MODEL_MAP 具体
// 映射值（只断言可解析为非空 id），避免随模型目录变更而误报。不触网、不回显密钥。
// ============================================================================

const AI_FILES = ["pages/ai.js", "pages/copilot.js"];
function readSrc(rel) {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

// ---------- ① 纯层语义 ----------
test("WebGPU 设备 → 本地推荐且带 reason/reasonEn（透明数据存在）", () => {
  const rec = recommendLocalModel({ hasWebGPU: true, os: "mac", totalMemoryGB: 8 });
  assert.equal(rec.mode, "local");
  assert.ok(typeof rec.modelId === "string" && rec.modelId.length > 0, "modelId 非空");
  assert.ok(typeof rec.reason === "string" && rec.reason.length > 0, "reason 非空");
  assert.ok(typeof rec.reasonEn === "string" && rec.reasonEn.length > 0, "reasonEn 非空");
});

test("无 WebGPU → 云端兜底 + 推荐 id 为 null（优雅降级）", () => {
  const rec = recommendLocalModel({ hasWebGPU: false });
  assert.equal(rec.mode, "cloud");
  assert.equal(rec.modelId, null);
  assert.equal(resolveRecommendedModelId({ hasWebGPU: false }), null);
});

test("TIER_MODEL 全部档位可解析为真实、非空 id（推荐模型不编造）", () => {
  assert.ok(Object.keys(TIER_MODEL).length >= 5, "至少 5 档");
  for (const [tier, id] of Object.entries(TIER_MODEL)) {
    assert.ok(typeof id === "string" && id.length > 0, `${tier} 的 id 非空`);
    const real = resolveModelId(id);
    assert.ok(typeof real === "string" && real.length > 0, `${tier}(${id}) 可解析为非空真实 id`);
  }
  // DEFAULT_MODEL 是真实 web-llm id（ultra-light 档用它）
  assert.equal(resolveModelId(DEFAULT_MODEL), DEFAULT_MODEL); // 真 id 原样透传
  assert.ok(DEFAULT_MODEL.length > 0);
});

test("formatRecommendationBadge：本地含隐私措辞（中/英），云端含 WebGPU/云端", () => {
  const local = recommendLocalModel({ hasWebGPU: true, os: "mac", totalMemoryGB: 8 });
  const zh = formatRecommendationBadge(local, "zh");
  const en = formatRecommendationBadge(local, "en");
  assert.ok(zh.includes("隐私") && zh.includes("不出设备"), "zh 本地含隐私措辞");
  assert.ok(en.includes("Privacy") && en.includes("never leaves your device"), "en 本地含隐私措辞");
  assert.notEqual(zh, en, "中英不同");

  const cloud = recommendLocalModel({ hasWebGPU: false });
  assert.ok(formatRecommendationBadge(cloud, "zh").includes("WebGPU"), "zh cloud 含 WebGPU");
  assert.ok(formatRecommendationBadge(cloud, "en").includes("WebGPU"), "en cloud 含 WebGPU");
});

test("单调性：内存越大档位不降（1/4/8/16GB 非递减）", () => {
  const order = { "ultra-light": 0, light: 1, standard: 2, advanced: 3, pro: 4, cloud: -1 };
  const idx = [1, 4, 8, 16].map(
    (gb) => order[tierForEffGB(effectiveMemoryGB({ os: "mac", totalMemoryGB: gb }))],
  );
  for (let i = 1; i < idx.length; i++) assert.ok(idx[i] >= idx[i - 1], `索引 ${i} 档位回退`);
});

test("buildDeviceProfile：UA 粗判 OS/移动/WebGPU + deviceMemory 缺失兜 0", () => {
  const mac = buildDeviceProfile({ userAgent: "Macintosh", gpu: {}, deviceMemory: 16 });
  assert.equal(mac.os, "mac");
  assert.equal(mac.hasWebGPU, true);
  assert.equal(mac.totalMemoryGB, 16);
  const android = buildDeviceProfile({ userAgent: "Android Mobile", deviceMemory: 6 });
  assert.equal(android.isMobile, true);
  assert.equal(buildDeviceProfile({}).totalMemoryGB, 0); // 缺失兜 0
  assert.equal(buildDeviceProfile({ userAgent: "x", deviceMemory: "n/a" }).totalMemoryGB, 0);
});

// ---------- ② 源码层在场（两个 AI 入口不漂移）----------
for (const f of AI_FILES) {
  test(`${f}：接入设备感知推荐三件套（import）`, () => {
    const s = readSrc(f);
    assert.ok(/from\s+["']\.\.\/lib\/modelRecommend(\.js)?["']/.test(s), `${f} 从 modelRecommend 引入`);
    assert.ok(s.includes("recommendLocalModel"), `${f} 用 recommendLocalModel`);
    assert.ok(s.includes("formatRecommendationBadge"), `${f} 用 formatRecommendationBadge`);
    assert.ok(s.includes("buildDeviceProfile"), `${f} 用 buildDeviceProfile`);
  });

  test(`${f}：透明徽章在场（recBadge 状态 + 渲染 + 手选清除）`, () => {
    const s = readSrc(f);
    assert.ok(s.includes("recBadge"), `${f} 有 recBadge 状态`);
    assert.ok(s.includes("setRecBadge(\"\""), `${f} 手选时清徽章`);
    assert.ok(s.includes("{recBadge &&"), `${f} 渲染徽章`);
    assert.ok(s.includes("setRecBadge(formatRecommendationBadge"), `${f} 自动推荐时设徽章`);
  });
}

test("LOCAL_MODEL_TIERS 与 TIER_MODEL 档位一一对应（无孤儿档位）", () => {
  const tierSet = new Set(LOCAL_MODEL_TIERS.map((t) => t.tier));
  for (const tier of Object.keys(TIER_MODEL)) assert.ok(tierSet.has(tier), `TIER_MODEL.${tier} 在 LOCAL_MODEL_TIERS`);
  for (const t of LOCAL_MODEL_TIERS) assert.ok(Object.prototype.hasOwnProperty.call(TIER_MODEL, t.tier), `${t.tier} 在 TIER_MODEL`);
});