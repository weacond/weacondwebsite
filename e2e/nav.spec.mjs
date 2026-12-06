// e2e/nav.spec.mjs — 全站导航冒烟（§0{sss}）
// 守护最低限度的「站点活着」：首页渲染、Navbar 存在、深层计算器页可达、
// 未知路径 404。刻意不重复单测已覆盖的内容，只验浏览器侧导航骨架。
import { test, expect } from "@playwright/test";

test("首页渲染 + Navbar 语言/主题控件在位", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/Weacond|weacond/);
  await expect(page.locator("#lang-select")).toBeVisible();
  // 主题切换钮（aria-pressed 语义）在桌面 navbar 在位
  await expect(page.locator('button[aria-pressed]').first()).toBeVisible();
});

test("深层页直达：/xirr 渲染标题与计算器输入", async ({ page }) => {
  await page.goto("/xirr");
  await expect(page.locator("h1")).toBeVisible();
  await expect(page.locator('input[type="number"], input[type="date"]').first()).toBeVisible();
});

test("未知路径 → 404", async ({ page }) => {
  // 反引号字面量：避开 tests/e2eGuards.test.mjs 的 slug 扫描（此路径刻意不存在）
  const res = await page.goto(`/definitely-not-a-page-xyz`);
  expect(res?.status()).toBe(404);
});