// e2e/learning.spec.mjs — 量化学习路径（§0{vvv}）
// 守护 /learning：路径规模精确（16 模块 · 230 分钟）、模块卡跳转真实工具页、
// 底部快捷链接 href 精确、EN 切换标题双语。
import { test, expect } from "@playwright/test";

test("learning：路径渲染 16 模块 230 分钟，第一步跳转 /pivots", async ({ page }) => {
  await page.goto("/learning");
  await expect(page.getByRole("heading", { name: "量化学习路径" })).toBeVisible();
  await expect(page.getByText("16 个模块 · 230 分钟")).toBeVisible();

  await page.locator('a[href="/pivots"]').first().click();
  await page.waitForURL("**/pivots");
  await expect(page).not.toHaveURL(/learning/);
});

test("learning：底部快捷链接精确 + EN 标题双语", async ({ page }) => {
  await page.goto("/learning");
  await expect(page.getByRole("link", { name: /间隔重复复习/ })).toHaveAttribute("href", "/review");
  await expect(page.getByRole("link", { name: /概念词典/ })).toHaveAttribute("href", "/glossary");
  await expect(page.getByRole("link", { name: /全部工具/ })).toHaveAttribute("href", "/calculators");

  await page.selectOption("#lang-select", "en");
  await expect(page.getByRole("heading", { name: "Quant Learning Path" })).toBeVisible();
  await expect(page.getByText("16 modules").first()).toBeVisible();
});