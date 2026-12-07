// e2e/search.spec.mjs — 全站搜索交互流（§0{vvv}）
// 守护 lib/search 的真实行为经 /search 页呈现：统计行精确（203=98+105）、
// 关键字实时匹配工具+概念、无结果回落、EN 语境英文匹配。
import { test, expect } from "@playwright/test";

test("search：统计行精确，输入「夏普」实时命中工具与概念", async ({ page }) => {
  await page.goto("/search");
  await expect(page.getByText("共 203 条可搜索：98 个工具 + 105 个概念")).toBeVisible();
  await expect(page.getByText("输入关键字开始搜索")).toBeVisible();

  await page.fill('input[type="search"]', "夏普");
  // term 命中：夏普比率 + 「概念」标签（exact 避免误配统计行长句）
  await expect(page.getByText("夏普比率").first()).toBeVisible();
  await expect(page.getByText("概念", { exact: true }).first()).toBeVisible();
  // tool 命中：组合优化器（index 顺序 tools 在前）
  await expect(page.getByText("组合优化器").first()).toBeVisible();
  await expect(page.getByText("工具", { exact: true }).first()).toBeVisible();
});

test("search：无匹配回落提示，清空后回到待机态", async ({ page }) => {
  await page.goto("/search");
  const input = page.locator('input[type="search"]');
  await input.fill("zzqx不存在的词");
  await expect(page.getByText("无匹配结果，试试其它关键字。")).toBeVisible();
  await input.fill("");
  await expect(page.getByText("输入关键字开始搜索")).toBeVisible();
});

test("search：EN 语境下英文关键字命中英文术语", async ({ page }) => {
  await page.goto("/search");
  await page.selectOption("#lang-select", "en");
  await expect(page.getByText("203 searchable: 98 tools + 105 concepts")).toBeVisible();
  await page.fill('input[type="search"]', "sharpe");
  await expect(page.getByText("Sharpe Ratio").first()).toBeVisible();
  await expect(page.getByText("Concept", { exact: true }).first()).toBeVisible();
});