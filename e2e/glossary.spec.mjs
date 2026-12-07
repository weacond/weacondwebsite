// e2e/glossary.spec.mjs — 词典结构与工具导航（§0{zzz}）
// 守护：6 类别标题全数渲染（zh/en 双语）、105 计数行、卡片「查看工具」链接真实导航。
// 词典页为静态分组列表（无交互筛选——搜索联动由 search.spec.mjs 守护）。
import { test, expect } from "@playwright/test";

const ZH_HEADINGS = ["风险度量", "收益与交易", "组合与分散化", "期权", "头寸与凯利", "技术面分析"];
const EN_HEADINGS = ["Risk Metrics", "Returns & Trading", "Portfolio & Diversification", "Options", "Position & Kelly", "Technical Analysis"];

test("glossary：zh 六类别标题全数可见 + 105 计数 + 首卡工具链接导航 /risk", async ({ page }) => {
  await page.goto("/glossary");
  await expect(page.getByText("105 个概念")).toBeVisible();
  for (const h of ZH_HEADINGS) {
    await expect(page.getByRole("heading", { name: h, level: 2, exact: true })).toBeVisible();
  }
  // 首组（风险度量）首卡 = 夏普比率 → related /risk
  await page.getByRole("link", { name: /查看工具/ }).first().click();
  await page.waitForURL("**/risk");
});

test("glossary：切 EN 后六类别标题与工具链接双语", async ({ page }) => {
  await page.goto("/glossary");
  await page.selectOption("#lang-select", "en");
  await expect(page.getByText("105 terms")).toBeVisible();
  for (const h of EN_HEADINGS) {
    await expect(page.getByRole("heading", { name: h, level: 2, exact: true })).toBeVisible();
  }
  await expect(page.getByRole("link", { name: /Open tool/ }).first()).toBeVisible();
});