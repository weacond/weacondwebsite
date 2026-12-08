// e2e/compare.spec.mjs — 多策略对比交互流（§0{vvv}）
// 守护 /compare 真实链路：首屏自动跑（b33d945 起：PRESET_MARKETS 演示数据、
// 零网络零配额，首屏直接出绩效表）→ 再点「开始对比」重跑不坏 → 绩效表（★ 最优标记）+
// 相关性热力图 + 分散化比率；切换市场预设重跑；波动率目标化滑杆联动。
// 历史教训：旧断言锁「待机文案」，产品改自动跑后守卫静默变红（CI e2e 硬门禁红而无人察觉）；
// 现直接锁自动跑契约，产品再改首屏行为时这里会响亮失败。
import { test, expect } from "@playwright/test";

test("compare：首屏自动跑出完整结果 → 再点重跑不坏", async ({ page }) => {
  await page.goto("/compare");
  // 自动跑契约：首屏即出绩效表 + ★ 最优标记 + 热力图 + 分散化比率 + 等权组合夏普
  await expect(page.getByRole("table").first()).toBeVisible();
  await expect(page.getByText("★", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("相关性热力图")).toBeVisible();
  await expect(page.getByText("分散化比率")).toBeVisible();
  await expect(page.getByText("等权组合夏普")).toBeVisible();

  // 交互链：再点「开始对比」重跑，结果仍完整
  await page.getByRole("button", { name: "开始对比" }).click();
  await expect(page.getByRole("table").first()).toBeVisible();
  await expect(page.getByText("★", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("相关性热力图")).toBeVisible();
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