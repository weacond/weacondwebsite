// e2e/allPagesSmoke.spec.mjs — 全站工具页冒烟扫（§0{aaaa}）
// 以单一事实源 lib/toolsIndex.js 的 TOOLS（98 页）为清单全量覆盖：
// 每页断言 h1 渲染 + 零未捕获异常（pageerror）+ title 非空。
// 目的：把「页面级坏页」这一类 bug（如 kelly presetLabels 空按钮、空白页、
// 运行时异常）纳入机器守护，不靠抽样；新增工具页自动进扫，无需改本 spec。
import { test, expect } from "@playwright/test";
import { TOOLS } from "../lib/toolsIndex.js";

test("冒烟扫覆盖度：TOOLS ≥ 98 页（防清单缩水）", () => {
  expect(TOOLS.length).toBeGreaterThanOrEqual(98);
});

for (const t of TOOLS) {
  test(`冒烟：${t.href} h1 渲染 + 零 pageerror + title 非空`, async ({ page }) => {
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(t.href);
    await expect(page.locator("h1").first()).toBeVisible();
    expect(await page.title()).not.toBe("");
    expect(errors, `pageerror on ${t.href}: ${errors.join(" | ")}`).toEqual([]);
  });
}