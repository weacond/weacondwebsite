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

// ---- §0{cccc} 分类抽检（§0{bbbb} 下一步候选④）：每类别一条「输入 → 结果」----
// 98 个工具全量渲染冒烟在 allPagesSmoke；这里补「引擎接线」回归守护——每个类别
// 抽一个公式可手算验证的工具，断言默认出数 + 改一个输入实时更新。期望值均先经
// 真实浏览器探测 + lib 公式双重核对（如 loan 月供 888.49 = P·r(1+r)ⁿ/((1+r)ⁿ−1)）。

test("drawdown（风险度量）：-50% 需 +100.0% 回本，改 -20% 实时更新 +25.0%", async ({ page }) => {
  await page.goto("/drawdown");
  await expect(page.getByRole("heading", { level: 1, name: "回撤恢复计算器" })).toBeVisible();
  const big = page.locator("div.text-4xl").first();
  await expect(big).toHaveText("+100.0%");
  await page.locator('input[type="number"]').nth(0).fill("20");
  await expect(big).toHaveText("+25.0%");
});

test("two-barrier（风险度量）：等距 1/1 → 50.0%，止损距离改 3 → 75.0%（P=b/(a+b)）", async ({ page }) => {
  await page.goto("/two-barrier");
  await expect(page.getByRole("heading", { level: 1, name: "双屏障命中概率计算器" })).toBeVisible();
  const big = page.locator("div.text-4xl").first();
  await expect(big).toHaveText("50.0%");
  await page.locator('input[type="number"]').nth(1).fill("3");
  await expect(big).toHaveText("75.0%");
});

test("loan（投资规划）：1 万@12% 1 年月供 888.49，年期改 2 → 470.73", async ({ page }) => {
  await page.goto("/loan");
  await expect(page.getByRole("heading", { level: 1, name: "贷款/偿债摊销" })).toBeVisible();
  const pay = page.locator("span.text-4xl").first();
  await expect(pay).toHaveText("888.49");
  await page.locator('input[type="number"]').nth(2).fill("2");
  await expect(pay).toHaveText("470.73");
});

test("real-return（投资规划）：Fisher 8%/2% → 5.9%，名义改 12% → 9.8%", async ({ page }) => {
  await page.goto("/real-return");
  await expect(page.getByRole("heading", { level: 1, name: "实际回报" })).toBeVisible();
  const big = page.locator("div.text-4xl").first();
  await expect(big).toHaveText("5.9%");
  await page.locator('input[type="number"]').nth(0).fill("12");
  await expect(big).toHaveText("9.8%");
});

test("fx-pip（头寸管理）：30 点 → 276，点数改 10 → 92（取整显示）", async ({ page }) => {
  await page.goto("/fx-pip");
  await expect(page.getByRole("heading", { level: 1, name: "FX 点值" })).toBeVisible();
  const big = page.locator("div.text-4xl").first();
  await expect(big).toHaveText("276");
  await page.locator('input[type="number"]').nth(3).fill("10");
  await expect(big).toHaveText("92");
});

test("leverage（头寸管理）：5× 多单 +10% → +50.0%，杠杆改 10× → +100.0%", async ({ page }) => {
  await page.goto("/leverage");
  await expect(page.getByRole("heading", { level: 1, name: "杠杆与强平计算器" })).toBeVisible();
  const big = page.locator("div.text-4xl").first();
  await expect(big).toHaveText("+50.0%");
  await page.locator('input[type="number"]').nth(0).fill("10");
  await expect(big).toHaveText("+100.0%");
});

test("portfolio-beta（组合&风险）：默认 β=0.740，Beta 串改全 1.0 → 1.000", async ({ page }) => {
  await page.goto("/portfolio-beta");
  await expect(page.getByRole("heading", { level: 1, name: "组合 Beta" })).toBeVisible();
  const big = page.locator("div.text-4xl").first();
  await expect(big).toHaveText("0.740");
  await page.locator('input[type="text"]').nth(1).fill("1.0,1.0,1.0");
  await expect(big).toHaveText("1.000");
});

test("z-score（技术分析）：(10−20)/2 → -5.00σ，x 改 22 → 1.00σ", async ({ page }) => {
  await page.goto("/z-score");
  await expect(page.getByRole("heading", { level: 1, name: "Z 分数" })).toBeVisible();
  const big = page.locator("div.text-4xl").first();
  await expect(big).toHaveText("-5.00σ");
  await page.locator('input[type="number"]').nth(0).fill("22");
  await expect(big).toHaveText("1.00σ");
});

test("options-payoff（期权）：call 105/100/3 → 2，现价改 99 → -3（内在归零蚀权利金）", async ({ page }) => {
  await page.goto("/options-payoff");
  await expect(page.getByRole("heading", { level: 1, name: "期权盈亏" })).toBeVisible();
  const big = page.locator("div.text-4xl").first();
  await expect(big).toHaveText("2");
  await page.locator('input[type="number"]').nth(0).fill("99");
  await expect(big).toHaveText("-3");
});