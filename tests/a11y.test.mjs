// tests/a11y.test.mjs — 无障碍纯函数契约（lib/a11y.js）
import { test } from "node:test";
import assert from "node:assert/strict";
import { htmlLangAttr, skipLinkLabel, mainSectionProps, MAIN_ID, CONTRAST_FIXES } from "../lib/a11y.js";

test("htmlLangAttr: zh→zh、en→en、其余/未定义归一到 en", () => {
  assert.equal(htmlLangAttr("zh"), "zh");
  assert.equal(htmlLangAttr("en"), "en");
  assert.equal(htmlLangAttr("xx"), "en"); // 非法语言归一，避免屏幕阅读器拿到坏 lang
  assert.equal(htmlLangAttr(undefined), "en");
  assert.equal(htmlLangAttr(""), "en");
});

test("skipLinkLabel: 中英双语", () => {
  assert.equal(skipLinkLabel("zh"), "跳到主内容");
  assert.equal(skipLinkLabel("en"), "Skip to main content");
  // 非 zh 一律英文（与 htmlLangAttr 归一一致）
  assert.equal(skipLinkLabel("xx"), "Skip to main content");
});

test("mainSectionProps: 统一 main 地标（id + 可编程聚焦）", () => {
  assert.deepEqual(mainSectionProps(), { id: "main", tabIndex: -1 });
  assert.equal(MAIN_ID, "main");
});

test("CONTRAST_FIXES: 全局对比度兜底色阶（§0{uuu} Lighthouse 终审）", () => {
  // 每项都是「类名 → 修正后色值」契约；globals.css 据此全局兜底，防止 140+ 文件逐页改
  assert.ok(CONTRAST_FIXES.length >= 3, "至少覆盖 slate-400 / indigo-500 / amber-600");
  for (const fix of CONTRAST_FIXES) {
    assert.match(fix.cls, /^text-[a-z]+-\d+$/); // 只允许 Tailwind 文本工具类
    assert.match(fix.to, /^#[0-9a-f]{6}$/i); // 修正值必须是合法 hex
    assert.notEqual(fix.from, fix.to, "修正值必须不同于原值（否则是无操作）");
    assert.ok(fix.ratioOnWhite >= 4.5, `${fix.cls} 白底对比度须 ≥ 4.5:1（WCAG AA 正文）`);
  }
  // 关键三类缺一不可（本次 Lighthouse color-contrast 失败的三大来源）
  const clses = CONTRAST_FIXES.map((f) => f.cls);
  for (const need of ["text-slate-400", "text-indigo-500", "text-amber-600"]) {
    assert.ok(clses.includes(need), `缺少 ${need} 的兜底`);
  }
});
