// tests/trackRecordPage.guard.test.mjs — /track-record 公开账本页接线守卫（Phase C，波十七）。
//
// 防「引擎已建、页面未消费」回归（同 cspWheelPage.guard 范式）：
//   · 页面必须 import 且真实调用 lib/ledgerChain 的 buildChain/verifyChain（浏览器独立重验——
//     不信任 API 响应是本页防篡改叙事的地基，脱钩即破防）；
//   · 页面必须消费 /api/public/ledger（唯一数据源）；
//   · 冷启动诚实叙事与 /verify 重验入口双语齐备；
//   · 无 console.*（clientConsole 守卫同款口径）；
//   · 路由注册：CORE_ROUTES + public/sitemap.xml 实存；
//   · zh/en 文案键对称（i18n 不成对即破防）。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CORE_ROUTES } from "../lib/sitemap.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const page = fs.readFileSync(path.join(ROOT, "pages", "track-record.js"), "utf8");

test("/track-record import 且真实调用 buildChain/verifyChain（浏览器独立重验）", () => {
  assert.ok(page.includes("import") && page.includes("buildChain"), "页面应 import buildChain");
  assert.ok(page.includes("verifyChain"), "页面应 import verifyChain");
  for (const fn of ["buildChain", "verifyChain"]) {
    const calls = page.match(new RegExp(`${fn}\\(`, "g")) || [];
    // import 行不含括号——出现 `${fn}(` 即真实调用
    assert.ok(calls.length >= 1, `${fn} 应被实际调用（当前 ${calls.length} 次）`);
  }
  assert.ok(page.includes('/api/public/ledger'), "页面应消费 /api/public/ledger 唯一数据源");
});

test("/track-record 冷启动诚实叙事 + /verify 重验入口（双语）", () => {
  assert.ok(page.includes("账本年龄 0 天"), "zh 冷启动叙事");
  assert.ok(page.includes("Ledger age: 0 days"), "en 冷启动叙事");
  assert.ok(page.includes('href="/verify"'), "链接 /verify 粘贴重验入口");
  assert.ok(page.includes("undetermined"), "三态诚实呈现（undetermined 不谎称 verified）");
  assert.ok(page.includes("DEMO"), "demo 条目标注（演示绝不伪装真实业绩）");
});

test("/track-record 无 console.*（clientConsole 守卫同款口径）", () => {
  const hits = page.match(/console\.(log|warn|error|info|debug)\s*\(/g) || [];
  assert.equal(hits.length, 0, `页面禁止 console.*（当前命中 ${hits.length}）`);
});

test("/track-record 路由注册：CORE_ROUTES + public/sitemap.xml 实存", () => {
  const reg = CORE_ROUTES.find((r) => r.path === "/track-record");
  assert.ok(reg, "CORE_ROUTES 应含 /track-record");
  assert.ok(reg.priority > 0 && reg.changefreq, "priority/changefreq 齐备");
  assert.ok(fs.existsSync(path.join(ROOT, "pages", "track-record.js")), "页面文件实存");
  const xml = fs.readFileSync(path.join(ROOT, "public", "sitemap.xml"), "utf8");
  assert.ok(xml.includes("/track-record"), "sitemap.xml 应含 /track-record（防 sitemapConsistency 破防）");
});

test("/track-record zh/en 文案键对称（i18n 不成对即破防）", () => {
  const zhBlock = page.slice(page.indexOf("  zh: {"), page.indexOf("  en: {"));
  const enBlock = page.slice(page.indexOf("  en: {"), page.indexOf("};"));
  const keysOf = (block) => [...block.matchAll(/^    (\w+):/gm)].map((m) => m[1]).sort();
  const zhKeys = keysOf(zhBlock);
  const enKeys = keysOf(enBlock);
  assert.ok(zhKeys.length >= 20, `zh 键应齐备（当前 ${zhKeys.length}）`);
  assert.deepEqual(zhKeys, enKeys, "zh/en 键集必须对称");
});