/**
 * generateSitemap.mjs — 构建期站点地图生成器（npm run prebuild 钩子）
 *
 * 目的：把 public/sitemap.xml 从「手动快照」变为「构建期自动再生成」，使其随
 *       lib/toolsIndex.js 的 TOOLS 变化保持最新，杜绝过期快照。robots.txt 的
 *       `Sitemap: https://weacond.com/sitemap.xml` 指向此文件，过期会让爬虫漏掉新页。
 *
 * 单一事实源 = lib/sitemap.js 的 buildSitemapXml + sitemapRoutes（与 /api/sitemap 路由同源），
 * 按 path 去重（核心路由优先），XML 已转义。纯本地、不联网、不依赖运行时。
 *
 * 可用 SITEMAP_BASE 覆盖默认 base（多环境）。
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { buildSitemapXml, sitemapRoutes } from "../lib/sitemap.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(__dirname, "..", "public", "sitemap.xml");
const BASE = process.env.SITEMAP_BASE || "https://weacond.com";

const routes = sitemapRoutes();
const xml = buildSitemapXml(BASE, routes);

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, xml, "utf8");

console.log(
  `✅ generateSitemap: 写入 ${path.relative(process.cwd(), OUT)}（${routes.length} 条 URL，base=${BASE}）`
);
process.exit(0);
