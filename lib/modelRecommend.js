// lib/modelRecommend.js — 设备感知的本地模型推荐
//
// 对应手册：「不同领域下，有最适合不同硬件配置的本地模型推荐（要考虑到 Windows 和 Mac）」。
// 本地 AI 是本站核心隐私卖点（策略/数据不出设备）；选错模型 → 要么跑不动（OOM/卡死）、
// 要么太慢或太笨。故按【WebGPU 闸门 + 有效内存分档 + OS 修正】给确定性建议，UI 据此预置默认模型。
//
// 纯函数、SSR/Node 安全、不触网。
//
// 输入 profile：
//   hasWebGPU    是否支持 WebGPU（本地推理硬前提；浏览器 navigator.gpu）
//   totalMemoryGB 设备总内存（navigator.deviceMemory，单位 GB；Firefox 等缺失 → 0）
//   os           "mac" | "win" | "linux" | "unknown"（影响内存可用率修正）
//   isMobile     是否移动端（内存更紧、通常无独显）
//
// 输出 rec：
//   mode      "local" | "cloud"
//   modelId   UI 简写 id（经 lib/ai.js 的 resolveModelId 解析为 web-llm 真实 id）；cloud 时为 null
//   tier      ultra-light | light | standard | advanced | pro | cloud
//   label / labelEn  人可读档位（中/英）
//   minRamGB  该档最低有效内存建议
//   effectiveGB  经 OS/移动修正后的有效内存（诊断/展示用）
//   reason / reasonEn  说明（含 OS 修正原因）

import { DEFAULT_MODEL } from "./ai.js";

// 有效内存修正：Windows 与 OS/驱动共享内存（扣 ~2GB）；Linux 轻（扣 ~1GB）；
// Mac/Apple Silicon 统一内存基本全可用（不扣）；移动端额外 -1GB。
export function effectiveMemoryGB(profile = {}) {
  let m = Number(profile.totalMemoryGB) || 0;
  if (profile.os === "win") m -= 2;
  else if (profile.os === "linux") m -= 1;
  // mac / unknown：不扣
  if (profile.isMobile) m -= 1;
  return Math.max(0, m);
}

// 有效内存分档（升档阈值：2 / 4 / 8 / 16 GB）
export function tierForEffGB(effGB) {
  const e = Number(effGB) || 0;
  if (e < 2) return "ultra-light";
  if (e < 4) return "light";
  if (e < 8) return "standard";
  if (e < 16) return "advanced";
  return "pro";
}

// 档位 → 模型简写 id（按能力/体积单调递增）；ultra-light 用全局兜底最小模型
export const TIER_MODEL = {
  "ultra-light": DEFAULT_MODEL, // Qwen2.5-0.5B（最小最快，几乎所有 WebGPU 设备可加载）
  light: "qwen-1.8b",
  standard: "qwen-4b",
  advanced: "phi-3-4b",
  pro: "llama-3-8b",
};

// 档位元信息（UI 档位选择器用；minRamGB 为有效内存下限）
export const LOCAL_MODEL_TIERS = [
  { tier: "ultra-light", minRamGB: 0, label: "极轻", labelEn: "Ultra-light", note: "低配 / 移动端：最小最快" },
  { tier: "light", minRamGB: 2, label: "轻量", labelEn: "Light", note: "≈2GB 起" },
  { tier: "standard", minRamGB: 4, label: "标准", labelEn: "Standard", note: "≈4GB 起，最常用" },
  { tier: "advanced", minRamGB: 8, label: "进阶", labelEn: "Advanced", note: "≈8GB 起，复杂推理" },
  { tier: "pro", minRamGB: 16, label: "专业", labelEn: "Pro", note: "≥16GB，最高质量" },
];

const CLOUD_REC = {
  mode: "cloud",
  tier: "cloud",
  modelId: null,
  label: "云端兜底",
  labelEn: "Cloud fallback",
  minRamGB: 0,
  reason: "设备不支持 WebGPU，本地推理不可用；自动改走云端兜底（仅在云端可用时）。",
  reasonEn: "No WebGPU support: local inference unavailable — use cloud fallback (when available).",
};

/**
 * 设备画像 → 本地模型推荐 / 云端兜底。
 * @param {object} [profile] 见文件头
 * @returns {object} 见文件头
 */
export function recommendLocalModel(profile = {}) {
  const p = {
    hasWebGPU: false,
    totalMemoryGB: 0,
    os: "unknown",
    isMobile: false,
    ...profile,
  };

  // 1. WebGPU 闸门：本地推理的硬前提。不支持 → 云端兜底。
  if (!p.hasWebGPU) {
    return { ...CLOUD_REC, effectiveGB: 0, fallback: "cloud" };
  }

  // 2. 有效内存（含 OS / 移动修正）→ 分档 → 模型
  const effectiveGB = effectiveMemoryGB(p);
  const tier = tierForEffGB(effectiveGB);
  const modelId = TIER_MODEL[tier];

  // 3. 说明（含 OS 修正原因，便于 UI 解释「为何推荐这个」）
  const corrections = [];
  if (p.os === "win") corrections.push("Windows 与 OS/驱动共享内存，已扣 ~2GB");
  else if (p.os === "linux") corrections.push("Linux 轻，已扣 ~1GB");
  else if (p.os === "mac") corrections.push("Mac 统一内存基本全可用，不扣减");
  if (p.isMobile) corrections.push("移动端 OS 开销，再扣 ~1GB");
  const reasonTail = corrections.length ? `（${corrections.join("；")}）` : "";
  const meta = LOCAL_MODEL_TIERS.find((t) => t.tier === tier) || {};

  return {
    mode: "local",
    tier,
    modelId,
    label: meta.label || tier,
    labelEn: meta.labelEn || tier,
    minRamGB: meta.minRamGB != null ? meta.minRamGB : 0,
    effectiveGB,
    reason: `有效内存 ${effectiveGB}GB → ${meta.label || tier}档，推荐 ${modelId}。${reasonTail}`,
    reasonEn: `Effective ${effectiveGB}GB → ${meta.labelEn || tier}, recommend ${modelId}.${reasonTail ? " " + corrections.join("; ") : ""}`,
    fallback: "cloud",
  };
}

// 便捷：只取推荐的模型 id（不支持 WebGPU 时返回 null，调用方据此回退云端）
export function resolveRecommendedModelId(profile) {
  const rec = recommendLocalModel(profile);
  return rec.mode === "local" ? rec.modelId : null;
}

// 从 navigator 探测设备画像（纯：接受 navigator-like 入参以便测试；浏览器侧传 window.navigator）。
// navigator.deviceMemory 仅 Chromium 提供（Firefox/Safari 缺失 → 0，保守走最小档）。
// os 由 userAgent 粗判（mac/win/linux），isMobile 由 UA 粗判。
export function buildDeviceProfile(nav = {}) {
  const ua = nav.userAgent || "";
  const os = /mac|iphone|ipad/i.test(ua)
    ? "mac"
    : /win/i.test(ua)
      ? "win"
      : /linux/i.test(ua)
        ? "linux"
        : "unknown";
  const isMobile = /mobi|android|iphone|ipad/i.test(ua);
  const hasWebGPU = !!(nav && nav.gpu);
  const dm = nav && nav.deviceMemory;
  const totalMemoryGB = Number.isFinite(dm) ? dm : 0;
  return { os, isMobile, hasWebGPU, totalMemoryGB };
}

// 把推荐结果转成面向用户的一句话「徽章」（双语、隐私优先、简短）。
// 目的：让「为什么给这台设备推荐这个模型」可见——服务信任/透明卖点（数据不出设备）。
// DRY：复用 rec.label / rec.effectiveGB（源自 LOCAL_MODEL_TIERS，不硬编码模型名以避免漂移）。
export function formatRecommendationBadge(rec, lang = "zh") {
  const en = lang === "en";
  // 云端兜底：明确说明不支持 WebGPU
  if (rec && (rec.mode === "cloud" || rec.tier === "cloud")) {
    return en
      ? "⚠️ Your browser lacks WebGPU, so we use the cloud /api/ai. On-device inference needs WebGPU — your data never leaves your device."
      : "⚠️ 你的浏览器暂不支持 WebGPU，已改用云端 /api/ai。本地推理需 WebGPU，数据始终不出设备。";
  }
  // 无/异常入参：中性兜底（不臆断"不支持 WebGPU"）
  if (!rec) return en ? "🔒 Privacy-first, on-device inference." : "🔒 隐私优先，本地推理。";
  const eff = Number(rec.effectiveGB) || 0;
  const label = en ? rec.labelEn || rec.tier : rec.label || rec.tier;
  // 内存未知（Firefox/Safari 不暴露 deviceMemory → 0）→ 不显示误导的“0GB”，改说“最低/未知配置”。
  const mem =
    eff > 0
      ? en
        ? `~${eff}GB RAM`
        : `${eff}GB 内存`
      : en
        ? "minimal / unknown RAM"
        : "最低 / 未知内存";
  return en
    ? `🔒 Privacy-first: local "${label}" model (${mem}), on-device. Your data never leaves your device.`
    : `🔒 隐私优先：为「${label}」档（${mem}）在本地推理，数据不出设备。`;
}