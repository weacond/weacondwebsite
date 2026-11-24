#!/usr/bin/env node
// scripts/genPwaIcons.mjs — 生成 PWA 图标（真实 PNG，替换 21 字节占位符 → 让 PWA 真正可安装）
//
// 背景：public/icons/*.png 原为 {"placeholder":true}（非 PNG），浏览器据此拒绝安装。
// 本脚本用 sharp 把品牌色 #4f46e5 + 字母 "W" 渲染成 192 / 512 / 512-maskable 三档合法 PNG。
// 可重复：`npm run gen:icons`。主题色与 lib/pwa.js THEME_COLOR、manifest.json 一致。
import sharp from "sharp";
import { mkdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT = join(__dirname, "..", "public", "icons");
const BRAND = "#4f46e5"; // 与 lib/pwa.js THEME_COLOR、manifest.json theme_color 一致
const FORE = "#ffffff";

// 生成一张「满铺品牌色 + 居中 W」的 SVG；maskable 时内容内缩到中心安全区。
function makeSvg(size, { padding = 0 } = {}) {
  const fontSize = Math.round(size * 0.5);
  const safe = size - padding * 2;
  const cx = padding + safe / 2;
  const cy = padding + safe / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" fill="${BRAND}"/>
  <text x="${cx}" y="${cy}" font-family="Arial, Helvetica, sans-serif" font-size="${fontSize}" fill="${FORE}" text-anchor="middle" dominant-baseline="central" font-weight="bold">W</text>
</svg>`;
}

async function gen(file, size, opts = {}) {
  const svg = makeSvg(size, opts);
  const outPath = join(OUT, file);
  await sharp(Buffer.from(svg)).resize(size, size).png().toFile(outPath);
  const bytes = statSync(outPath).size;
  // 合法性自检：合法 PNG 至少 ~70 字节；占位符是 21 字节，这里确保不再是占位符。
  if (bytes < 70) throw new Error(`${file}: 生成产物仅 ${bytes} 字节，疑似非合法 PNG`);
  console.log(`  ✓ ${file}  ${size}px  ${bytes}B`);
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  console.log("生成 PWA 图标 → public/icons/");
  await gen("icon-192.png", 192);
  await gen("icon-512.png", 512);
  // maskable：内容内缩到中心安全区(留 ~10% 边距)，背景满铺，避免被系统遮罩裁切
  await gen("icon-512-maskable.png", 512, { padding: Math.round(512 * 0.1) });
  console.log("完成：PWA 现可安装。");
}

main().catch((e) => {
  console.error("genPwaIcons 失败:", e && e.message);
  process.exit(1);
});
