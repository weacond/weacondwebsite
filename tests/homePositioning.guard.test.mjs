// tests/homePositioning.guard.test.mjs — 波十八 · 落地页重定位守卫（Phase E）
//
// 背景：docs/FUTURE_DIRECTION.md §0 将定位改为「可验证的期权收入平台」，
// 「三位一体 / 策略市场 / trinity / three-in-one」叙事退役（/strategies 等功能页代码保留，
// 但定位面文件不得再以旧叙事为卖点）。本守卫锁死三件事：
//   ① 定位句在场：index.js 中英双语均含 §0 定位句；
//   ② 叙事退役：定位面文件（index / about / jsonLd）对退役词零命中；
//   ③ 信任脊柱：首页与 Navbar/Footer 直达 /track-record、/verify、/contract，双语标签齐全。
// 启发式与局限（诚实声明）：子串/正则文本断言（与既有守卫同模式），不做 AST 解析；
// 退役词清单只覆盖定位叙事词，不覆盖功能页本身（pages/strategies.js、verify.js 深链注记不在扫描半径）。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

const index = read("pages/index.js");
const about = read("pages/about.js");
const jsonLd = read("lib/jsonLd.js");
const navbar = read("components/Navbar.js");
const footer = read("components/Footer.js");
const llms = read("public/llms.txt");

// 退役叙事词（定位面文件不得再命中；忽略大小写）
const BANNED_NARRATIVE = ["三位一体", "策略市场", "trinity", "three-in-one", "strategy marketplace"];

test("① 定位句在场：首页中英双语含 §0 定位", () => {
  assert.match(index, /可验证的期权收入/, "zh 定位词缺失");
  assert.match(index, /我们不承诺收益，我们出示记录/, "zh 定位句缺失");
  assert.match(index, /verifiable options-income/i, "en 定位词缺失");
  assert.match(index, /We don't promise returns/i, "en 定位句缺失");
});

test("② 叙事退役：定位面文件对退役词零命中", () => {
  for (const [name, src] of [
    ["pages/index.js", index],
    ["pages/about.js", about],
    ["lib/jsonLd.js", jsonLd],
  ]) {
    const lower = src.toLowerCase();
    for (const bad of BANNED_NARRATIVE) {
      assert.ok(!lower.includes(bad.toLowerCase()), `${name} 不得再含退役叙事「${bad}」`);
    }
  }
});

test("③ 信任脊柱：首页 hero/页脚直达账本·验证·契约", () => {
  for (const href of ["/track-record", "/verify", "/contract"]) {
    assert.ok(index.includes(`href="${href}"`), `首页缺 ${href} 链接`);
  }
  // hero 信任行三键：zh + en 两个语言对象都必须有（双语对等）
  for (const key of ["trustLedger", "trustVerify", "trustContract"]) {
    const hits = index.match(new RegExp(`${key}:`, "g")) || [];
    assert.equal(hits.length, 2, `index.js 应有 zh+en 两份 ${key}，实际 ${hits.length}`);
  }
});

test("③b 信任脊柱：Navbar 与 Footer 含账本/验证入口且双语标签齐全", () => {
  assert.match(navbar, /href: "\/track-record", key: "trackRecord"/, "Navbar 缺 trackRecord 导航项");
  assert.match(navbar, /href: "\/verify", key: "verify"/, "Navbar 缺 verify 导航项");
  assert.match(navbar, /trackRecord: "公开账本"/, "Navbar zh trackRecord 标签缺失");
  assert.match(navbar, /trackRecord: "Public Ledger"/, "Navbar en trackRecord 标签缺失");
  assert.match(navbar, /verify: "公开验证"/, "Navbar zh verify 标签缺失");
  assert.match(navbar, /verify: "Verify"/, "Navbar en verify 标签缺失");
  assert.match(navbar, /MENU_PRIMARY = \[[^\]]*"trackRecord"/, "trackRecord 应进桌面主导航（信任脊柱）");
  assert.match(footer, /href="\/track-record"/, "Footer 缺 /track-record 链接");
  assert.match(footer, /href="\/verify"/, "Footer 缺 /verify 链接");
  assert.match(footer, /trackRecord: "公开账本"/, "Footer zh trackRecord 标签缺失");
  assert.match(footer, /trackRecord: "Public Ledger"/, "Footer en trackRecord 标签缺失");
});

test("④ llms.txt 含公开账本条目（机器可读定位面同步）", () => {
  assert.match(llms, /track-record/, "llms.txt 缺 /track-record 条目");
});

test("⑤ 首页无 console 残留", () => {
  assert.ok(!/console\./.test(index), "index.js 不得含 console.*");
});