// tests/internalLinks.guard.test.mjs — JSX href 字面量死链守卫（linkIntegrity 的半径补全）
//
// 为什么有牙：tests/linkIntegrity.test.mjs 只覆盖三大索引库（toolsIndex/glossary/learningPath）
//   引用的 href；页面/组件 JSX 里手写的 href="…" 字面量完全在守卫半径外——「A 页链接到 B、
//   B 不存在/已改名」这一站内最高频死链类别此前无人拦截。本守卫把 pages/ + components/
//   全部 href= 字面量解析到真实路由（含 [param] 动态段匹配）。
//
// 豁免（2026-12 全站爬取审计核实为合法）：
//   - 含 ${…} 的模板串（静态不可解析；如语言切换 href={`/${lang}`} → /en、/zh 均存在）
//   - 页内锚点 #… / mailto: / tel: / 绝对 http(s): / 协议相对 //
//   - public/ 静态资产（manifest.json、icons/*、robots.txt、sitemap.xml、_headers、ebooks/*）
//   - /api/* 真实 API 路由（webhook 示例等合法引用）
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pagesDir = path.join(root, "pages");

// 真实页面路由集合（含动态段，_app/_document/api 豁免）
function walkRoutes(dir, prefix, into) {
  for (const f of fs.readdirSync(dir)) {
    const full = path.join(dir, f);
    if (fs.statSync(full).isDirectory()) walkRoutes(full, prefix + "/" + f, into);
    else if (f.endsWith(".js")) {
      const name = f.slice(0, -3);
      if (name === "_app" || name === "_document") continue;
      if (prefix !== "/api") into.add(prefix + "/" + name);
    }
  }
  return into;
}
const routes = walkRoutes(pagesDir, "", new Set());
const dynamicRoutes = [...routes].filter((r) => r.includes("["));

// public/ 静态资产前缀豁免（仅列审计核实的类别，不做泛化）
const PUBLIC_ASSETS = ["/manifest.json", "/icons/", "/robots.txt", "/sitemap.xml", "/_headers", "/ebooks/"];
const isPublicAsset = (h) => PUBLIC_ASSETS.some((p) => h === p || h.startsWith(p));

// href → 规范化路由；null = 豁免（不查）
function normalize(href) {
  const h0 = href.split("#")[0].split("?")[0].trim();
  if (!h0 || h0.startsWith("#")) return null;
  if (h0.startsWith("mailto:") || h0.startsWith("tel:") || h0.startsWith("http") || h0.startsWith("//")) return null;
  if (h0.includes("${")) return null; // 模板串静态不可解析
  if (!h0.startsWith("/")) return null; // 相对路径（站内导航都用绝对根路径）
  if (isPublicAsset(h0)) return null;
  const h = h0 === "/" ? "/index" : h0.replace(/\/+$/, "");
  return h;
}

function resolve(h) {
  if (routes.has(h)) return true;
  if (h.startsWith("/api/")) {
    // API 路由存在性：pages/api 目录真实文件
    const rel = path.join(pagesDir, h.slice(1) + ".js");
    return fs.existsSync(rel);
  }
  for (const dr of dynamicRoutes) {
    const pattern = dr.replace(/\[[^\]]+\]/g, "§");
    const segs = h.split("/");
    const pSegs = pattern.split("/");
    if (segs.length === pSegs.length && segs.every((s, i) => pSegs[i] === "§" || pSegs[i] === s)) return true;
  }
  return false;
}

// 爬取目录内所有 .js 的 href= 字面量（三种写法："…" / '…' / {`…`|{…}}）
const hrefRe = /href=(?:"([^"]+)"|'([^']+)'|\{["'`]([^"'`]+)["'`]\})/g;
function scanFile(file) {
  const src = fs.readFileSync(file, "utf8");
  const out = [];
  let m;
  hrefRe.lastIndex = 0;
  while ((m = hrefRe.exec(src)) !== null) {
    const href = m[1] ?? m[2] ?? m[3];
    const line = src.slice(0, m.index).split("\n").length;
    out.push({ href, line });
  }
  return out;
}

test("§internalLinks pages/ + components/ 的全部内部 href 字面量都解析到真实路由", () => {
  const dirs = ["pages", "components"];
  const violations = [];
  let scanned = 0;
  for (const dir of dirs) {
    const base = path.join(root, dir);
    const files = [];
    (function w(d) {
      for (const f of fs.readdirSync(d)) {
        const full = path.join(d, f);
        if (fs.statSync(full).isDirectory()) w(full);
        else if (f.endsWith(".js")) files.push(full);
      }
    })(base);
    for (const file of files) {
      for (const { href, line } of scanFile(file)) {
        const h = normalize(href);
        if (h === null) continue;
        scanned++;
        if (!resolve(h)) violations.push(`  ${path.relative(root, file)}:${line}  href="${href}"`);
      }
    }
  }
  assert.ok(scanned >= 100, `应扫到大量内部 href（实际 ${scanned}）——半径失效?`);
  assert.deepEqual(violations, [], "存在死内部链接：\n" + violations.join("\n"));
});

test("§internalLinks 正向对照：死链被抓出、合法形态不误报", () => {
  // 死链必须被抓出
  assert.equal(resolve("/definitely-not-a-page"), false);
  assert.equal(resolve("/admin/nope"), false);
  // 动态段匹配：/strategies/任意id → /strategies/[id]
  assert.equal(resolve("/strategies/abc-123"), true);
  assert.equal(resolve("/ebooks/some-slug"), true);
  assert.equal(resolve("/signals/AAPL"), true);
  // 豁免形态
  assert.equal(normalize("/${lang}"), null); // 模板串
  assert.equal(normalize("#section"), null); // 锚点
  assert.equal(normalize("/manifest.json"), null); // public 资产
  assert.equal(normalize("https://example.com/x"), null); // 外链
  assert.equal(normalize("/api/checkout"), "/api/checkout"); // API 路由不豁免
  assert.equal(resolve("/api/checkout"), true); // 真实 API 路由存在
});