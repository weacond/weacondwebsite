// tests/calculatorSeo.guard.test.mjs
// 计算器/工具页 SEO 守卫（Guard: 高价值工具页 + 全局 SeoHead 计数不得大规模回退）
//
// 背景（续作㉒）：全站 ~100 个计算器/工具页（kelly/annuity/calmar/black-swan/…）曾是裸
// <Head><title>{L.title}</title></Head>，缺 description/OG → 这些「用户会去 Google 搜」的
// 产品页 SEO 缺口大。已用 scripts/addSeo.mjs（幂等 codemod）批量补齐：在 <title> 后追加
//   <meta name="description" content={L.subtitle}> + robots + <SeoHead>（复用 lib/seo.js）。
//
// 本守卫锁住两件事：
//   (1) 一批高价值工具页（用户最常搜的）每条都带 description + SeoHead + robots；
//   (2) 全局「使用 SeoHead 的页面数」≥ 100 —— 作为「大规模回退」的熔断线（有人误删
//       大量页的 SEO 即触发）。
//
// 关键安全边界（codemod 已内建，本守卫不再放宽）：只迁「<title> 真正引用 L.title」的页，
// 排除 launchcheck/privacy/terms/putseller 等用 view/meta/t 源、无 L 对象的页（否则
// {L.subtitle} 在渲染期 ReferenceError: L is not defined）。源码层用子串在场，抗格式漂移，不触网。

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
function readSrc(rel) {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

// 用户最常 Google 搜索的金融工具/计算器页（产品级高价值；全部为已确认存在的真名）
const HIGH_VALUE_CALC_PAGES = [
  "kelly", "annuity", "calmar", "black-swan", "breakeven", "compound",
  "fire", "dca", "backtest", "expectancy", "risk-ruin", "risk-budget",
  "drawdown", "sharpe", "sortino",
].map((slug) => `pages/${slug}.js`);

for (const f of HIGH_VALUE_CALC_PAGES) {
  test(`${f}：带 meta description（索引有料）`, () => {
    const s = readSrc(f);
    assert.ok(s.includes('name="description" content='), `${f} 应有 meta description + content`);
  });

  test(`${f}：复用 SeoHead（OG/Twitter/canonical）+ 可索引 robots`, () => {
    const s = readSrc(f);
    assert.ok(s.includes('import SeoHead from "../components/SeoHead.js"'), `${f} 应 import SeoHead`);
    assert.ok(s.includes("<SeoHead "), `${f} 应使用 <SeoHead>`);
    assert.ok(s.includes('name="robots" content="index, follow"'), `${f} 应允许收录`);
  });
}

test("全局 SeoHead 页面数 ≥ 100（大规模回退熔断线）", () => {
  const pages = fs
    .readdirSync(path.join(ROOT, "pages"))
    .filter((f) => f.endsWith(".js") && !f.startsWith("_") && f !== "404.js" && f !== "500.js");
  let withSeo = 0;
  for (const f of pages) {
    if (readSrc(path.join("pages", f)).includes("SeoHead")) withSeo += 1;
  }
  assert.ok(withSeo >= 100, `使用 SeoHead 的页面数 ${withSeo} 不应低于 100（大规模 SEO 回退？）`);
});

test("非 L.title 页不被误伤（launchcheck/privacy/terms/putseller 不得含 {L.subtitle} 渲染引用）", () => {
  // 这些页用 view/meta/t 等源、无 L 对象；若被插入 {L.subtitle} 会在渲染期 ReferenceError
  const nonL = ["pages/launchcheck.js", "pages/privacy.js", "pages/terms.js", "pages/putseller.js"];
  for (const f of nonL) {
    const s = readSrc(f);
    assert.ok(!s.includes("content={L.subtitle}"), `${f} 不应含 {L.subtitle}（该页无 L 作用域）`);
  }
});

// 续作㉒ 收尾：非-L 页各自用「本真源」补 SEO（不再依赖 L.subtitle）
test("legal 页用 meta.description + SeoHead（privacy/terms）", () => {
  for (const [f, p] of [["pages/privacy.js", "/privacy"], ["pages/terms.js", "/terms"]]) {
    const s = readSrc(f);
    assert.ok(s.includes('name="description" content={meta.description}'), `${f} 应用 meta.description`);
    assert.ok(s.includes(`<SeoHead `), `${f} 应复用 SeoHead`);
    assert.ok(s.includes(`path="${p}"`), `${f} 的 SeoHead path 应为 ${p}`);
    assert.ok(s.includes('name="robots" content="index, follow"'), `${f} 应允许收录`);
  }
});

test("内部运营页 launchcheck 已 noindex（不外泄部署状态）", () => {
  const s = readSrc("pages/launchcheck.js");
  assert.ok(s.includes('content="noindex, nofollow"'), "launchcheck 应 noindex, nofollow");
});

test("putseller 已有完整 SEO（description+canonical+OG+JSON-LD，不依赖 L）", () => {
  const s = readSrc("pages/putseller.js");
  assert.ok(s.includes('name="description" content={t.description}'), "putseller 应用 t.description");
  assert.ok(s.includes('rel="canonical"'), "putseller 应有 canonical");
  assert.ok(s.includes('application/ld+json'), "putseller 应有 JSON-LD");
});

// 续作㉒ 收尾：codemod 曾把 index,follow 误加到 auth/反馈/搜索/个性化页 → 必须 noindex
const NOINDEX_PAGES = ["pages/login.js", "pages/nps.js", "pages/search.js", "pages/watchlist.js", "pages/paper.js", "pages/dashboard.js", "pages/en.js", "pages/zh.js", "pages/500.js"];
for (const f of NOINDEX_PAGES) {
  test(`${f}：auth/反馈/搜索/个性化页必须 noindex,nofollow（不得被收录）`, () => {
    const s = readSrc(f);
    assert.ok(s.includes('content="noindex, nofollow"'), `${f} 应 noindex, nofollow（不该进搜索结果）`);
    assert.ok(!/content="index, follow"/.test(s), `${f} 不应残留 index, follow`);
  });
}

// 公开内容/营销/工具页：既有 description 又必须在 sitemap（否则 SEO 白做）
const PUBLIC_SITEMAP_PAGES = ["black-swan", "compare", "submit", "glossary", "contact"];
test("公开页补进 sitemap（CORE_ROUTES 含 black-swan/compare/submit/glossary/contact）", async () => {
  const mod = await import("../lib/sitemap.js");
  const paths = mod.sitemapRoutes().map((r) => r.path);
  for (const p of PUBLIC_SITEMAP_PAGES) {
    assert.ok(paths.includes("/" + p), `sitemap 应含 /${p}（公开内容页，SEO 需可发现）`);
  }
});

// noindex 页不得出现在 sitemap（自相矛盾：告诉爬虫收录却又 noindex）
const NOINDEX_PAGES_SET = new Set(["launchcheck", "login", "nps", "search", "watchlist", "paper", "dashboard", "en", "zh", "500"]);
test("noindex 页不得出现在 sitemap（noindex↔sitemap 不矛盾）", async () => {
  const mod = await import("../lib/sitemap.js");
  const paths = mod.sitemapRoutes().map((r) => r.path).map((p) => p.replace(/^\//, ""));
  for (const slug of NOINDEX_PAGES_SET) {
    assert.ok(!paths.includes(slug), `noindex 页 /${slug} 不应在 sitemap（否则自相矛盾）`);
  }
});

// sitemap 每条都必须有真实页面（否则 404 进 sitemap）
test("sitemap 每条都有对应 pages/*.js（无 404 条目）", async () => {
  const mod = await import("../lib/sitemap.js");
  const fs = await import("node:fs");
  const files = new Set(fs.readdirSync(new URL("../pages", import.meta.url)).map((f) => f.replace(/\.js$/, "")));
  for (const r of mod.sitemapRoutes()) {
    const slug = r.path === "/" ? "index" : r.path.replace(/^\//, "");
    assert.ok(files.has(slug), `sitemap /${r.path} 应存在 pages/${slug}.js`);
  }
});