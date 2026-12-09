// tests/privateNoindex.guard.test.mjs — 守卫：内部/私密页必须声明 robots noindex
//
// 为什么有牙：后台（admin/*）、用户仪表盘（dashboard）、上线清单（launchcheck——暴露部署就绪细节）、
// 已拥有策略（strategies/owned）、错误页（404/500）、付费电子书详情（ebooks/[slug]——付费墙内容）
// 都是「不应被搜索引擎收录」的面。缺 noindex 时爬虫可收录后台入口与内部状态页，扩大攻击面、
// 泄露运营信息。admin 5 页曾整体缺 robots（§0{oo} 修复，与 dashboard/launchcheck/owned/404/500
// 既有 noindex 范式对齐）；本守卫锁死该不变量防回归。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// 私密/内部页清单（单一事实源：新增私密页须同步登记此处——同 SMOKE_ROUTES 范式）
const PRIVATE_PAGES = [
  "pages/404.js",
  "pages/500.js",
  "pages/admin/index.js",
  "pages/admin/audit.js",
  "pages/admin/privacy.js",
  "pages/admin/review.js",
  "pages/admin/settle.js",
  "pages/admin/tickets.js",
  "pages/dashboard.js",
  "pages/launchcheck.js",
  "pages/strategies/owned.js",
  "pages/ebooks/[slug].js",
];

// 源码层检查（抗格式漂移）：无 robots → 违规；有 robots 但非 noindex → 违规（index,follow 只配公开页）
function noindexViolations(src) {
  if (!/name=["']robots["']/.test(src)) return ["缺 robots meta"];
  if (!/noindex/.test(src)) return ["有 robots 但非 noindex"];
  return [];
}

test("§seo{privateNoindex} 内部/私密页必须带 robots noindex", () => {
  const bad = [];
  for (const rel of PRIVATE_PAGES) {
    const src = fs.readFileSync(path.join(root, rel), "utf8");
    for (const v of noindexViolations(src)) bad.push(`${rel}: ${v}`);
  }
  assert.deepEqual(
    bad,
    [],
    "以下私密页缺 noindex（搜索引擎可收录后台/内部面）：\n" + bad.join("\n")
  );
});

test("§seo{privateNoindex} 守卫有效性：违规被抓 + 正确范式不误报", () => {
  // 坏：§0{oo} 修复前的 admin 页形态（仅 title）
  assert.ok(noindexViolations("<Head><title>x</title></Head>").length >= 1, "缺 robots 必须被抓出");
  // 坏：有 robots 但 index,follow（公开页范式误用于私密页）
  assert.ok(
    noindexViolations('<Head><meta name="robots" content="index, follow" /></Head>').length >= 1,
    "index,follow 在私密页应被抓出"
  );
  // 好：标准范式
  assert.equal(
    noindexViolations('<Head><title>x</title><meta name="robots" content="noindex, nofollow" /></Head>').length,
    0,
    "noindex 范式不应误报"
  );
  // 好：多行格式不误报
  assert.equal(
    noindexViolations('<Head>\n  <meta\n    name="robots"\n    content="noindex, nofollow"\n  />\n</Head>').length,
    0,
    "多行范式不应误报"
  );
});