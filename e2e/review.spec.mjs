// e2e/review.spec.mjs — /review 复习会话流（§0{sss}）
// 守护间隔重复的真实交互：待机→开始复习→出卡（1/12 会话上限）→评分推进到下一卡。
// 进度存 localStorage（无后端），每个测试用全新 context 天然隔离。
import { test, expect } from "@playwright/test";

test("review：开始复习出卡，评分「良好」推进到 2/12", async ({ page }) => {
  await page.goto("/review");

  // 待机页：到期提示 + 开始按钮（loaded 由 useEffect 异步置位，auto-wait 覆盖）
  const startBtn = page.getByRole("button", { name: "开始复习" });
  await expect(startBtn).toBeVisible();
  await startBtn.click();

  // 会话中：首卡 + 进度 1/12（DEFAULT_SESSION_LIMIT）
  await expect(page.getByText("1 / 12")).toBeVisible();
  // 卡片先遮答案：点「显示答案」后评分钮才出现
  await page.getByRole("button", { name: "显示答案" }).click();
  await expect(page.getByRole("button", { name: /良好/ })).toBeVisible();

  // 评分 → 队列重排，推进到第二卡
  await page.getByRole("button", { name: /良好/ }).click();
  await expect(page.getByText("2 / 12")).toBeVisible();
});

test("review：卡片带类别徽章与练习链接（词典卡双语数据全量生效）", async ({ page }) => {
  await page.goto("/review");
  await page.getByRole("button", { name: "开始复习" }).click();

  // 类别徽章（6 类别之一）+ 练习工具链接指向具体计算器
  await expect(page.locator("span.text-xs.text-slate-400").first()).toBeVisible();
  const practice = page.locator('a[href^="/"]').filter({ hasText: "→" }).first();
  await expect(practice).toBeVisible();
});