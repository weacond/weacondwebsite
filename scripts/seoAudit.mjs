// 一次性 SEO 完整性审计：indexable↔sitemap 一致性 + noindex 不在 sitemap + sitemap 无 404
import { sitemapRoutes } from "../lib/sitemap.js";
import fs from "node:fs";
import path from "node:path";

const pagesDir = path.resolve(process.cwd(), "pages");
const pageFiles = fs.readdirSync(pagesDir).filter((f) => f.endsWith(".js"));
const smap = new Set(sitemapRoutes().map((r) => r.path));

// 每个页面：解析 robots + 是否真有内容（有 title 且非纯重定向）
const noindexPages = new Set();
const indexablePages = new Set();
for (const f of pageFiles) {
  const slug = f.replace(/\.js$/, "");
  if (slug === "_app" || slug === "_document") continue;
  const s = fs.readFileSync(path.join(pagesDir, f), "utf8");
  if (/content="noindex/.test(s)) { noindexPages.add(slug); continue; }
  if (/<title/.test(s)) indexablePages.add(slug);
}

// 1) indexable 页应都在 sitemap（否则 SEO 浪费）；index.js 即首页 /
const indexableNotInSitemap = [...indexablePages].filter((p) => (p === "index" ? smap.has("/") : smap.has("/" + p)) === false).sort();
// 2) noindex 页不应在 sitemap（否则自相矛盾）
const noindexInSitemap = [...noindexPages].filter((p) => smap.has("/" + p)).sort();
// 3) sitemap 条目应都有真实页面（否则 404 进 sitemap）
const smapNoPage = [...smap].filter((p) => p !== "/" && !pageFiles.includes(p.replace(/^\//, "") + ".js")).sort();

console.log("indexable 页数:", indexablePages.size, "| noindex 页数:", noindexPages.size, "| sitemap 条数:", smap.size);
console.log("\n[1] index,follow 却不在 sitemap（SEO 浪费）:", indexableNotInSitemap.length, indexableNotInSitemap);
console.log("[2] noindex 却在 sitemap（矛盾）:", noindexInSitemap.length, noindexInSitemap);
console.log("[3] sitemap 条目无对应页面（404 风险）:", smapNoPage.length, smapNoPage);
const ok = indexableNotInSitemap.length === 0 && noindexInSitemap.length === 0 && smapNoPage.length === 0;
console.log("\n" + (ok ? "✓ SEO↔sitemap 完全一致" : "⚠ 存在不一致，见上"));