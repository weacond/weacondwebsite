// e2e/langFormState.spec.mjs — 表单状态跨语言切换保留（§0{zzz}）
// 守护：LanguageContext 切换只换标签不重挂载页面——用户输入与已算结果原位保留
// （金融工具场景的硬需求：填了一半切语言不能丢数据）。zh↔en↔zh 三向验证。
import { test, expect } from "@playwright/test";

test("kelly：胜率/赔率输入与 f* 结果跨 zh↔en 切换保留，标签原位换语言", async ({ page }) => {
  await page.goto("/kelly");
  // 输入 60% 胜率 / 净赔率 2 → f* = 0.6 − 0.4/2 = 40%
  await page.getByLabel("胜率 %").fill("60");
  await page.getByLabel("净赔率 b").fill("2");
  await expect(page.getByText(/40(\.\d+)?%/).first()).toBeVisible();
  await expect(page.getByText("最优仓位 f*", { exact: true })).toBeVisible();

  // 切 EN：标题/标签变英文，输入值与计算结果保留
  await page.selectOption("#lang-select", "en");
  await expect(page.getByRole("heading", { name: "Kelly Criterion" })).toBeVisible();
  await expect(page.getByLabel("Win rate %")).toHaveValue("60");
  await expect(page.getByLabel("Net odds b")).toHaveValue("2");
  await expect(page.getByText("Optimal f*", { exact: true })).toBeVisible();
  await expect(page.getByText(/40(\.\d+)?%/).first()).toBeVisible();

  // 切回 zh：状态仍在（双向）
  await page.selectOption("#lang-select", "zh");
  await expect(page.getByLabel("胜率 %")).toHaveValue("60");
  await expect(page.getByText("最优仓位 f*", { exact: true })).toBeVisible();
});