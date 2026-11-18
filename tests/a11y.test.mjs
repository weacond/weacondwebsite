// tests/a11y.test.mjs — 无障碍纯函数契约（lib/a11y.js）
import { test } from "node:test";
import assert from "node:assert/strict";
import { htmlLangAttr, skipLinkLabel, mainSectionProps, MAIN_ID } from "../lib/a11y.js";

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
