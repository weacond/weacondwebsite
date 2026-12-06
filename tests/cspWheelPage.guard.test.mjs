// tests/cspWheelPage.guard.test.mjs — /csp-wheel 页接线守卫（防「引擎已建、页面未消费」回归）。
//
// 背景：本项目多次出现「lib 引擎完整但无页面消费」的缺口（tradeJournal/strategyAuditor/publicLedger）。
// cspWheel 三函数（cspYield/wheelAsymmetry/rollTiming）已于 §0{zz} 落地并单测；本守卫锁定
// 「页面真实接线 + 注册进 TOOLS 单一事实源 + i18n 成对」三件事，防止未来重构把页面与引擎脱钩。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TOOLS } from "../lib/toolsIndex.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const page = fs.readFileSync(path.join(ROOT, "pages", "csp-wheel.js"), "utf8");

test("/csp-wheel 三引擎函数全部 import 且实际调用（非仅 import）", () => {
  for (const fn of ["cspYield", "wheelAsymmetry", "rollTiming"]) {
    assert.ok(page.includes(`import`) && page.includes(fn), `页面应 import ${fn}`);
    const calls = page.match(new RegExp(`${fn}\\(`, "g")) || [];
    // import 行不含括号，故每个 fn 至少 1 次真实调用
    assert.ok(calls.length >= 1, `${fn} 应被实际调用（当前 ${calls.length} 次）`);
  }
});

test("/csp-wheel 注册进 toolsIndex（href/category/双语标题齐）", () => {
  const entry = TOOLS.find((t) => t.id === "csp-wheel");
  assert.ok(entry, "TOOLS 应含 csp-wheel 条目");
  assert.equal(entry.href, "/csp-wheel");
  assert.equal(entry.category, "options");
  assert.ok(entry.title && entry.titleEn && entry.desc && entry.descEn, "双语标题/描述齐备");
  assert.ok(fs.existsSync(path.join(ROOT, "pages", "csp-wheel.js")), "页面文件实存（防悬空 href）");
});

test("/csp-wheel zh/en 字典键对称且含 disclaimer/howTo（i18n 不成对即破防）", () => {
  const zhBlock = page.slice(page.indexOf("const zh = {"), page.indexOf("const en = {"));
  const enBlock = page.slice(page.indexOf("const en = {"));
  const keysOf = (block) =>
    [...block.matchAll(/^  (\w+):/gm)].map((m) => m[1]).sort();
  const zhKeys = keysOf(zhBlock);
  const enKeys = keysOf(enBlock);
  assert.deepEqual(zhKeys, enKeys, "zh/en 顶层键必须对称");
  for (const k of ["title", "subtitle", "disclaimer", "howToTitle", "howTo"]) {
    assert.ok(zhKeys.includes(k) && enKeys.includes(k), `缺键 ${k}`);
  }
});

test("/csp-wheel 结构化数据用 data=（防 items= 静默失败回归）+ 免责声明落地", () => {
  assert.ok(page.includes("<StructuredData data={["), "应使用 data= prop（items= 会被组件静默丢弃）");
  assert.ok(!/<StructuredData[^>]*items=/.test(page), "不得出现 items=");
  assert.ok(page.includes("L.disclaimer"), "免责声明必须渲染");
  assert.ok(page.includes("notAdvice") || page.includes("不构成投资建议"), "引擎/文案须含非建议声明");
});