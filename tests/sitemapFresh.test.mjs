// tests/sitemapFresh.test.mjs — 守卫：public/sitemap.xml 静态快照与当前 sitemapRoutes 不漂移
//
// 背景：public/sitemap.xml 由 scripts/generateSitemap.mjs 在 prebuild 期再生成；若有人新增
// 工具到 TOOLS 却忘了跑生成器，静态地图会过期 → 爬虫漏掉新页。本测试在 CI 拦截漂移。
// 机制：读 public/sitemap.xml，断言它包含当前 sitemapRoutes() 的全部 path（按 <loc> 比对）。
// 注意：这是「漂移守卫」，不重复 lib/sitemap.js 的生成逻辑（已由 tests/sitemap.test.mjs 覆盖）。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { sitemapRoutes } from "../lib/sitemap.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SITEMAP = path.resolve(__dirname, "..", "public", "sitemap.xml");

test("public/sitemap.xml 存在", () => {
  assert.ok(fs.existsSync(SITEMAP), "public/sitemap.xml 应存在（prebuild 应已生成）");
});

test("静态地图包含当前全部路由（无漂移）", () => {
  const xml = fs.readFileSync(SITEMAP, "utf8");
  const routes = sitemapRoutes();
  // 用各路由的 loc 子串比对；首页 / → base（无尾斜杠）
  const missing = routes
    .map((r) => (r.path === "/" ? "https://weacond.com</loc>" : `https://weacond.com${r.path}</loc>`))
    .filter((loc) => !xml.includes(loc));
  assert.equal(
    missing.length,
    0,
    `静态地图缺 ${missing.length} 条路由（请跑 npm run generate:sitemap）：${missing.slice(0, 5).join(", ")}`
  );
});
