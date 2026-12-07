// e2e/compare.spec.mjs — 多策略对比交互流（§0{vvv}）
// 守护 /compare 真实链路：待机文案 → 点击对比 → 绩效表（★ 最优标记）+
// 相关性热力图 + 分散化比率；切换市场预设重跑；波动率目标化滑杆联动。
import { test, expect } from "@playwright/test";

test("compare：点击开始对比 → 绩效表 + 热力图 + 分散化比率", async ({ page }) => {
  await page.goto("/compare");
  await expect(page.getByText("点击“开始对比”查看各策略绩效对比")).toBeVisible();

  await page.getByRole("button", { name: "开始对比" }).click();
  await expect(page.getByRole("table").first()).toBeVisible();
  await expect(page.getByText("★", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("相关性热力图")).toBeVisible();
  await expect(page.getByText("分散化比率")).toBeVisible();
  await expect(page.getByText("等权组合夏普")).toBeVisible();
});

test("compare：切换市场预设重跑仍出完整结果；波动率目标化滑杆联动", async ({ page }) => {
  await page.goto("/compare");
  const market = page.locator("#compare-market");
  // 切到第二个预设（BTC）再跑
  await market.selectOption({ index: 1 });
  await page.getByRole("button", { name: "开始对比" }).click();
  await expect(page.getByRole("table").first()).toBeVisible();

  // 波动率目标化滑杆（aria-label 锁定）：改值后「目标化后 →」结果仍在
  const slider = page.getByLabel("target annualized volatility percent");
  await expect(slider).toBeVisible();
  await expect(page.getByText("目标化后 →")).toBeVisible();
  await slider.evaluate((el) => {
    el.value = "20";
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect(page.getByText("目标化后 →")).toBeVisible();
});