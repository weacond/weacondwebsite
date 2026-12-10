// e2e/notfound.spec.mjs — 404 恢复路径（§0{zzz}）
// 守护：自定义 404 页真实渲染（zh 默认 + EN 语境）、三个恢复入口可点、导航落点正确。
// 探针 slug 用字面量书写——tests/e2eGuards.test.mjs 显式白名单跳过存在性断言。
import { test, expect } from "@playwright/test";

test("404：zh 默认恢复路径——页面未找到 → 返回首页", async ({ page }) => {
  await page.goto("/nonexistent-page-e2e");
  await expect(page.getByRole("heading", { name: "页面未找到" })).toBeVisible();
  await page.getByRole("link", { name: "返回首页" }).click();
  await page.waitForURL(/\/$/);
  // 定位句与 tests/homePositioning.guard.test.mjs 守卫同源（修正陈旧期望：旧文案「让投资变得轻松」已退役）
  await expect(page.getByRole("heading", { level: 1 })).toContainText("我们不承诺收益，我们出示记录");
});

test("404：EN 语境双语 + 跳转今日信号页", async ({ page }) => {
  await page.goto("/nonexistent-page-e2e");
  await page.selectOption("#lang-select", "en");
  await expect(page.getByRole("heading", { name: "Page Not Found" })).toBeVisible();
  await page.getByRole("link", { name: "Today's Signals" }).click();
  await page.waitForURL("**/signals");
});