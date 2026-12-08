// tests/internalLinks.test.mjs — 内部链接死链审计。
// 背景：147 条路由 + components/pages 散落的 href 字面量，从无审计；死链=功能面断裂
// （导航点了 404）。本守卫：所有静态 href 字面量必须命中路由表（动态段单段通配）、
// public/ 静态资产、或 /api/* 真实 API 路由；模板字符串（含 {}）不扫（动态构造无法静态判定）。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const PAGES = path.join(ROOT, "pages");
const PUBLIC = path.join(ROOT, "public");

// 路由表：pages/**.js（api/ 除外）→ 段数组（index.js 归空段）
function routeSegs(dir, segs = [], out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (dir === PAGES && ent.name === "api") continue;
      routeSegs(p, segs.concat(ent.name), out);
    } else if (ent.name.endsWith(".js")) {
      const base = ent.name.replace(/\.js$/, "");
      out.push(base === "index" ? segs : segs.concat(base));
    }
  }
  return out;
}
const ROUTES = routeSegs(PAGES);

function matchesRoute(hrefSegs) {
  return ROUTES.some((r) => r.length === hrefSegs.length && r.every((s, i) => (s.startsWith("[") ? true : s === hrefSegs[i])));
}

// API 路由存在性：pages/api/<path>.js | /index.js | 目录含 [param].js
function apiExists(rest) {
  const base = path.join(ROOT, "pages", "api", rest);
  if (fs.existsSync(base + ".js")) return true;
  if (fs.existsSync(path.join(base, "index.js"))) return true;
  if (fs.existsSync(base) && fs.statSync(base).isDirectory()) {
    return fs.readdirSync(base).some((f) => f.endsWith(".js"));
  }
  return false;
}

function scanHrefLiterals(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (ent.name === "node_modules") continue;
      scanHrefLiterals(p, out);
    } else if (ent.name.endsWith(".js")) {
      const src = fs.readFileSync(p, "utf8");
      for (const m of src.matchAll(/href="(\/[^"{}]*)"/g)) {
        const href = m[1].split(/[?#]/)[0];
        if (href && !href.startsWith("//")) out.push({ href, file: path.relative(ROOT, p) });
      }
    }
  }
  return out;
}

test("内部链接死链审计：全部静态 href 命中路由表 / public 资产 / API 路由", () => {
  const found = scanHrefLiterals(PAGES).concat(scanHrefLiterals(path.join(ROOT, "components")));
  const dead = [];
  for (const { href, file } of found) {
    const segs = href.split("/").filter(Boolean);
    if (matchesRoute(segs)) continue;
    if (segs[0] === "api" && apiExists(segs.slice(1).join("/"))) continue;
    if (fs.existsSync(path.join(PUBLIC, href))) continue;
    dead.push(`${href}  ← ${file}`);
  }
  assert.deepEqual(dead, [], `死链（路由/public/API 均未命中）：\n${dead.join("\n")}`);
  // 扫描面自检：防止正则静默空扫（质量契约：怀疑测量本身）
  assert.ok(found.length > 50, `href 字面量仅 ${found.length} 条，扫描面异常（正则或目录错）`);
});