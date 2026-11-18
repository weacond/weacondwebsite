// tests/a11yStyles.test.mjs — 守卫 styles/globals.css 的两项全局无障碍规则
// 被误删时即失败（WCAG 2.4.7 焦点可见 / 2.3.x 减少动态效果）。纯读文件、零副作用。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const css = fs.readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), "../styles/globals.css"),
  "utf8"
);

test("globals.css: 含 :focus-visible 可见焦点环（WCAG 2.4.7）", () => {
  assert.match(css, /:focus-visible/, "应有 :focus-visible 规则");
  assert.match(css, /outline\s*:\s*2px solid[^!]*!important/, "outline 应 !important 以压过 focus:outline-none");
  assert.match(css, /#4f46e5/, "焦点环应取主题靛蓝，与 theme-color 一致");
});

test("globals.css: 含 prefers-reduced-motion 降级（WCAG 2.3.1 / 2.3.3）", () => {
  assert.match(css, /@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/, "应有 reduced-motion 媒体查询");
  assert.match(css, /animation-duration\s*:\s*0\.001ms\s*!important/, "应归零动画时长且 !important");
  assert.match(css, /transition-duration\s*:\s*0\.001ms\s*!important/, "应归零过渡时长且 !important");
  assert.match(css, /scroll-behavior\s*:\s*auto\s*!important/, "应禁用平滑滚动且 !important");
});
