// e2e/i18n.spec.mjs — 双语切换与持久化（§0{sss}）
// 守护 LanguageContext 的真实行为：#lang-select 切换即时生效、localStorage
// （weacond_lang）跨页/刷新持久、glossary 105 词条双语渲染。
import { test, expect } from "@playwright/test";

test("glossary：中文默认渲染 105 个概念，切 EN 后术语与类别徽章双语", async ({ page }) => {
  await page.goto("/glossary");
  await expect(page.getByText("105 个概念")).toBeVisible();
  await expect(page.getByText("夏普比率").first()).toBeVisible();

  await page.selectOption("#lang-select", "en");
  await expect(page.getByText("Sharpe Ratio").first()).toBeVisible();
  await expect(page.getByText("Risk Metrics").first()).toBeVisible();
  await expect(page.getByText("105 terms")).toBeVisible();
});

test("语言切换持久化：切 EN 后跨页导航与刷新仍为英文", async ({ page }) => {
  await page.goto("/kelly");
  await page.selectOption("#lang-select", "en");
  await expect(page.getByRole("heading", { name: "Kelly Criterion" })).toBeVisible();

  // 跨页：localStorage 带过去
  await page.goto("/glossary");
  await expect(page.getByText("Sharpe Ratio").first()).toBeVisible();

  // 刷新：hydration 后仍 EN
  await page.reload();
  await expect(page.getByText("Sharpe Ratio").first()).toBeVisible();
});

test("Navbar 语言选择器可访问性：aria-label + 双语 option", async ({ page }) => {
  await page.goto("/");
  const sel = page.locator("#lang-select");
  await expect(sel).toBeVisible();
  await expect(sel).toHaveAttribute("aria-label", /language|语言/i);
  await expect(sel.locator('option[value="zh"]')).toHaveText("中文");
  await expect(sel.locator('option[value="en"]')).toHaveText("English");
});