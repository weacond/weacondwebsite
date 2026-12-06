// tests/sitemapConsistency.guard.test.mjs — sitemap 三方一致性守卫（把一次性 scripts/seoAudit.mjs 转正）
//
// 为什么有牙：sitemap 的单一事实源是 lib/sitemap.js（CORE_ROUTES + 由 TOOLS 派生的 calculatorRoutes），
//   但公开页的 robots 策略写在各自页面里、public/sitemap.xml 是提交快照。三处任何一处漂移都会伤 SEO：
//   ① 新公开页忘了进 sitemap = 收录浪费；② noindex 页混进 sitemap = 自相矛盾；
//   ③ sitemap 指向不存在/已改名的页 = 爬虫吃到 404，信任降级。scripts/seoAudit.mjs 注释自陈
//   「一次性审计」——从未进测试半径。本守卫把它的三条断言转正为常驻回归。
//
// 半径说明：与 seoAudit.mjs 一致，只查顶层 pages/*.js（动态路由 [param]、api/、_app/_document
//   不进 sitemap 也不参与 noindex 判定）。noindex 判定 = 页面源码含 content="noindex…；
//   indexable 判定 = 源码含字面 <title（SeoHead 不渲染 <title>，无 title 的页不算 indexable）。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sitemapRoutes, buildSitemapXml } from "../lib/sitemap.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pagesDir = path.join(root, "pages");

// 扫描顶层页面：noindex / indexable 两集合（与 seoAudit.mjs 同口径）
function scanPages() {
  const noindex = new Set();
  const indexable = new Set();
  for (const f of fs.readdirSync(pagesDir)) {
    if (!f.endsWith(".js")) continue;
    const slug = f.replace(/\.js$/, "");
    if (slug === "_app" || slug === "_document") continue;
    const s = fs.readFileSync(path.join(pagesDir, f), "utf8");
    if (/content="noindex/.test(s)) noindex.add(slug);
    else if (/<title/.test(s)) indexable.add(slug);
  }
  return { noindex, indexable };
}

test("§sitemap{consistency} indexable↔sitemap↔真实页面 三方一致", () => {
  const smap = new Set(sitemapRoutes().map((r) => r.path));
  assert.ok(smap.size >= 100, `sitemap 路由应过百（实际 ${smap.size}）——单一事实源失效?`);
  const pageFiles = fs.readdirSync(pagesDir).filter((f) => f.endsWith(".js"));
  const { noindex, indexable } = scanPages();

  // ① index,follow 页必须都在 sitemap（index.js 即首页 /）
  const missing = [...indexable]
    .filter((p) => (p === "index" ? smap.has("/") : smap.has("/" + p)) === false)
    .sort();
  assert.deepEqual(missing, [], "indexable 页不在 sitemap（收录浪费）：\n" + missing.join("\n"));

  // ② noindex 页绝不可在 sitemap（自相矛盾）
  const contradictory = [...noindex].filter((p) => smap.has("/" + p)).sort();
  assert.deepEqual(contradictory, [], "noindex 页混进 sitemap：\n" + contradictory.join("\n"));

  // ③ sitemap 条目必须有真实顶层页面（404 风险）
  const noPage = [...smap]
    .filter((p) => p !== "/" && !pageFiles.includes(p.replace(/^\//, "") + ".js"))
    .sort();
  assert.deepEqual(noPage, [], "sitemap 条目无对应页面（404 风险）：\n" + noPage.join("\n"));

  // 基线规模断言：防止半径悄悄塌成空集
  assert.ok(indexable.size >= 100, `indexable 页应过百（实际 ${indexable.size}）`);
  assert.ok(noindex.size >= 5, `noindex 页应有个位数以上（实际 ${noindex.size}）`);
});

test("§sitemap{consistency} 提交的 public/sitemap.xml 与单一事实源 URL 集合一致（忽略 lastmod）", () => {
  // 快照由 npm run generate:sitemap（prebuild 钩子）再生成；lastmod 随生成日滚动属正常，
  // 不变量 = URL 集合（<loc>）必须与生成器输出完全一致——杜绝「提交版过期」漂移。
  // 注意：URL 拼法（首页 / 渲染为裸 base、XML 转义等）以 buildSitemapXml 本身为准，
  // 测试不重复实现该约定（否则约定一变测试就假阳性）。
  const committed = [...fs
    .readFileSync(path.join(root, "public", "sitemap.xml"), "utf8")
    .matchAll(/<loc>([^<]+)<\/loc>/g)]
    .map((m) => m[1])
    .sort();
  const truth = [...buildSitemapXml("https://weacond.com", sitemapRoutes())
    .matchAll(/<loc>([^<]+)<\/loc>/g)]
    .map((m) => m[1])
    .sort();
  assert.deepEqual(
    committed,
    truth,
    "public/sitemap.xml 与 lib/sitemap.js 脱节——跑 npm run generate:sitemap 并提交"
  );
  // 正向对照：URL 数过百 + XML 结构合法（转义闭合）
  assert.ok(committed.length >= 100, `URL 数应过百（实际 ${committed.length}）`);
  const xml = fs.readFileSync(path.join(root, "public", "sitemap.xml"), "utf8");
  assert.match(xml, /^<\?xml/);
  assert.match(xml, /<\/urlset>\s*$/);
});