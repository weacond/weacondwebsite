import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");

// ============================================================================
// 主入口页 SEO 守卫（Guard: 主入口页不得回归到裸 <title>）
//
// 背景（pages/index.js 注释已记录）：Pages Router 忽略 App Router 的 `export const
// metadata`，只写该导出则 title/meta/OG 不渲染 → 真实 SEO 缺陷，曾出现在首页。
// 三个主入口页（/ai、/copilot、/strategies）一度只有裸 <title>（无 description/OG）→
// 虽在 sitemap 声明可索引，却因缺 meta 而「索引无料」。此守卫锁住它们都带：
//   name="description" + robots + 复用 components/SeoHead.js（lib/seo.js 的 OG/Twitter/canonical）。
//
// 源码层用「子串在场」而非解析 JSX（抗格式漂移，对齐 platformContract 守卫风格）。
// 不触网、不回显密钥。
// ============================================================================

const AI_ENTRY_PAGES = ["pages/ai.js", "pages/copilot.js", "pages/strategies.js"];
// 高优先级 SEO 页（营销/内容入口；40+ 计算器页为独立迁移工程，不在此盲改）
const HIGH_PRIORITY_SEO_PAGES = [
  ...AI_ENTRY_PAGES,
  "pages/about.js",
  "pages/contact.js",
  "pages/glossary.js",
];
function readSrc(rel) {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

for (const f of HIGH_PRIORITY_SEO_PAGES) {
  test(`${f}：带 meta description（索引有料）`, () => {
    const s = readSrc(f);
    assert.ok(/name=\{?"description"?\}/.test(s) || s.includes('name="description"'), `${f} 应有 meta description`);
    assert.ok(s.includes('name="description" content='), `${f} 的 description 应有 content`);
  });

  test(`${f}：复用 SeoHead（OG/Twitter/canonical）+ 可索引 robots`, () => {
    const s = readSrc(f);
    assert.ok(s.includes('import SeoHead from "../components/SeoHead.js"'), `${f} 应 import SeoHead`);
    assert.ok(s.includes("<SeoHead "), `${f} 应使用 <SeoHead>`);
    assert.ok(s.includes('name="robots" content="index, follow"'), `${f} 应允许收录`);
  });
}

test("sitemap 已声明三主入口页可索引（CORE_ROUTES 含 /ai /copilot /strategies）", async () => {
  const mod = await import("../lib/sitemap.js");
  const routes = mod.sitemapRoutes();
  const paths = routes.map((r) => r.path);
  for (const p of ["/ai", "/copilot", "/strategies"]) {
    assert.ok(paths.includes(p), `sitemap 应含 ${p}`);
  }
});