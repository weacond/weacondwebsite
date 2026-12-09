// e2e/support.spec.mjs — 客服工单页行为契约（波八）
// 锁三点：① 首屏表单可用（h1 + 类别/邮箱/主题/详情 + 提交按钮 + 我的工单区）；
// ② 提交成功路径出工单编号——绝不静默丢弃（演示模式 persisted:false 时页面必附披露，
//    该披露逻辑由单测锁 persisted 字段，e2e 只锁「必有可见反馈」）；
// ③ 「我的工单」未登录 → 登录引导（绝不静默显示空列表）。
// 注意：本套件假设 .env.local 未配真实 Supabase 凭证（当前仓库现状）；若日后配了真凭证，
// ② 会真实落库——届时应把断言改为 persisted 分支核对，避免污染生产数据。
// 语言：全新 context 无 localStorage → 默认 zh；断言全部用 zh|en 双 regex，防 locale 漂移。
import { test, expect } from "@playwright/test";

test("/support 首屏：h1 + 工单表单 + 我的工单区", async ({ page }) => {
  await page.goto("/support");
  await expect(page.locator("h1").first()).toBeVisible();
  await expect(page.getByLabel(/问题类型|Issue type/i)).toBeVisible();
  await expect(page.getByLabel(/联系邮箱|Contact email/i)).toBeVisible();
  await expect(page.getByRole("heading", { name: /我的工单|My tickets/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /^提交工单$|^Submit ticket$/i })).toBeVisible();
});

test("/support 提交：成功路径出反馈（编号/成功文案）——绝不静默", async ({ page }) => {
  await page.goto("/support");
  await page.getByLabel(/问题类型|Issue type/i).selectOption("bug");
  await page.getByLabel(/联系邮箱|Contact email/i).fill("e2e-user@example.com");
  await page.getByLabel(/主题|Subject/i).fill("E2E test ticket");
  await page.getByLabel(/详情|Details/i).fill("Automated test: verifying the submit success path.");
  await page.getByRole("button", { name: /^提交工单$|^Submit ticket$/i }).click();
  // 成功面板（zh/en 双语文案）必须在 20s 内可见（含演示模式落库失败的 DNS 超时余量）
  await expect(
    page.getByText(/已收到你的工单|We received your ticket/i).first()
  ).toBeVisible({ timeout: 20000 });
});

test("/support 我的工单：未登录 → 登录引导（绝不静默空列表）", async ({ page }) => {
  await page.goto("/support");
  await expect(
    page.getByText(/登录后查看|Sign in to view/i).first()
  ).toBeVisible({ timeout: 10000 });
});