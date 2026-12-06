// e2e/calculators.spec.mjs — 计算器页核心交互（§0{sss}）
// 守护「输入 → 引擎 → 输出」的真实浏览器链路：默认值出数、改输入实时更新、
// 预设按钮改写输入、CrossLinks 概念区渲染（含 §0{rrr} 新接线的 pivots/fibonacci）。
import { test, expect } from "@playwright/test";

test("kelly：默认 60%/1.0 出 f*=20.00%，改 70%/2.0 实时更新为 55.00%", async ({ page }) => {
  await page.goto("/kelly");
  await expect(page.getByRole("heading", { name: "凯利公式" })).toBeVisible();

  const big = page.locator("div.text-4xl").first();
  // 默认 pct=60, odds=1 → f* = 0.6 − 0.4/1 = 0.2
  await expect(big).toHaveText("20.00%");

  const inputs = page.locator('input[type="number"]');
  await inputs.nth(0).fill("70");
  await inputs.nth(1).fill("2");
  // f* = 0.7 − 0.3/2 = 0.55
  await expect(big).toHaveText("55.00%");
});

test("kelly：预设「公平投币」把输入改写为 50/1，f* 归零", async ({ page }) => {
  await page.goto("/kelly");
  const inputs = page.locator('input[type="number"]');
  await page.getByRole("button", { name: "公平投币" }).click();
  await expect(inputs.nth(0)).toHaveValue("50");
  await expect(inputs.nth(1)).toHaveValue("1");
  await expect(page.locator("div.text-4xl").first()).toHaveText("0.00%");
});

test("kelly：CrossLinks 概念区渲染（凯利公式词条链接）", async ({ page }) => {
  await page.goto("/kelly");
  await expect(page.getByText("相关概念")).toBeVisible();
  const glossaryLink = page.locator('a[href="/glossary"]').first();
  await expect(glossaryLink).toBeVisible();
  await expect(glossaryLink).toContainText("凯利公式");
});

test("pivots：§0{rrr} 新接线——概念区渲染「支点 Pivot Points」", async ({ page }) => {
  await page.goto("/pivots");
  await expect(page.getByRole("heading", { name: "支点计算器" })).toBeVisible();
  await expect(page.getByText("相关概念")).toBeVisible();
  await expect(page.locator('a[href="/glossary"]').first()).toContainText("支点");
});

test("fibonacci：无 Footer 结构页的 CrossLinks 正常渲染", async ({ page }) => {
  await page.goto("/fibonacci");
  await expect(page.getByRole("heading", { name: /斐波那契回撤/ })).toBeVisible();
  await expect(page.getByText("相关概念")).toBeVisible();
  await expect(page.locator('a[href="/glossary"]').first()).toContainText("斐波那契");
});