#!/usr/bin/env node
// scripts/checkPwa.mjs — PWA 可安装性审计（CI 可跑）：清单合法 + 图标是真实 PNG + 有 SW。
// 防回归：确保 public/icons 不再是 21 字节占位符（旧仓库正是这个问题，PWA 实际装不上）。
// 退出码 0 = 可安装；非 0 = 缺口列明。
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { installabilityCheck } from "../lib/pwa.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// 仅校验 PNG magic bytes（89 50 4E 47 0D 0A 1A 0A），不读全图（快、稳）。
function isRealPng(file) {
  try {
    const buf = readFileSync(file);
    return (
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    );
  } catch {
    return false;
  }
}

function main() {
  const manifestPath = join(root, "public", "manifest.json");
  const iconsDir = join(root, "public", "icons");
  const swPath = join(root, "public", "sw.js");
  const problems = [];

  if (!existsSync(manifestPath)) {
    console.error("✗ 缺 public/manifest.json");
    process.exit(1);
  }
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  } catch (e) {
    console.error("✗ public/manifest.json 解析失败:", e && e.message);
    process.exit(1);
  }

  // 实际图标尺寸集合：扫 icons 目录，按文件名解析尺寸 + 校验是真实 PNG
  const iconSizes = new Set();
  if (existsSync(iconsDir)) {
    for (const f of readdirSync(iconsDir)) {
      const full = join(iconsDir, f);
      if (!/\.png$/i.test(f)) continue;
      if (!isRealPng(full)) {
        const st = statSync(full);
        problems.push(`图标 ${f} 非合法 PNG（${st.size}B，疑似占位符）`);
        continue;
      }
      const m = f.match(/(\d{2,3})/);
      if (m) iconSizes.add(Number(m[1]));
    }
  } else {
    problems.push("缺 public/icons/ 目录");
  }

  const hasSw = existsSync(swPath);
  if (!hasSw) problems.push("缺 public/sw.js");

  // sw.js 引用的图标必须真实在场（badge/icon 404 = 静默坏体验）。
  // 历史教训：sw.js 曾引用不存在的 /icons/icon-72.png（通知 badge 404）。
  if (hasSw) {
    const swSrc = readFileSync(swPath, "utf8");
    const refs = new Set();
    for (const m of swSrc.matchAll(/["'](\/icons\/[\w.-]+\.png)["']/g)) refs.add(m[1]);
    for (const r of refs) {
      if (!existsSync(join(root, "public", r))) problems.push(`sw.js 引用缺失图标: ${r}`);
    }
    // 离线无缓存提示页必须是完整双语 HTML 文档（历史教训：曾回裸字符串 "Offline"）。
    // 锁四件：OFFLINE_HTML 常量在场 + doctype/charset + 双向文案 + 503 接线。
    if (!/const OFFLINE_HTML = `<!doctype html>/i.test(swSrc)) {
      problems.push("sw.js 缺 OFFLINE_HTML 双语离线提示页（或 doctype 缺失）");
    } else {
      for (const needle of ['charset="utf-8"', "离线 · Offline", "返回首页"]) {
        if (!swSrc.includes(needle)) problems.push(`sw.js OFFLINE_HTML 缺内容: ${needle}`);
      }
      if (!/new Response\(OFFLINE_HTML, \{ status: 503/.test(swSrc)) {
        problems.push("sw.js OFFLINE_HTML 未接 503 Response（语义诚实：无缓存即 503）");
      }
    }
  }

  const check = installabilityCheck({
    manifest,
    iconSizes: [...iconSizes],
    hasServiceWorker: hasSw,
  });

  if (!check.installable) {
    console.error(
      "✗ PWA 不可安装，缺口：",
      check.missing.length ? check.missing.join(", ") : "（见上）",
    );
  }
  for (const p of problems) console.error("✗", p);

  if (check.installable && problems.length === 0) {
    const sizes = [...iconSizes].sort((a, b) => a - b).join(", ");
    console.log(
      `✓ PWA 可安装：图标 [${sizes}px] 合法 + 清单合法 + SW 存在 + maskable: ${check.hasMaskable ? "有" : "无"}`,
    );
    process.exit(0);
  }
  process.exit(1);
}

main();
