import { test, expect } from "@playwright/test";

// 回测首屏自动执行契约（快照 §ux）：首屏自动跑演示回测、?symbol= 带入自动回测并披露数据来源、
// 核心 8 项指标常显。锁「不点击即有结果」与「带入披露」两条行为，防首屏回归。
test("/backtest 首屏自动执行：无点击即出现核心指标", async ({ page }) => {
  await page.goto("/backtest");
  await expect(page.getByText(/Total Return|总收益/).first()).toBeVisible({ timeout: 20000 });
});

test("/backtest?symbol= 带入 ticker 自动回测并披露数据来源", async ({ page }) => {
  await page.goto("/backtest?symbol=AAPL");
  await expect(page.getByText(/auto-backtest|自动回测/).first()).toBeVisible({ timeout: 20000 });
  await expect(page.getByText(/Total Return|总收益/).first()).toBeVisible({ timeout: 20000 });
});

// watchlist 推送诚实 UX（lib/push.describePushError 消费端）：订阅结果双向必有反馈，绝不静默。
// 失败（缺 VAPID 公钥/权限被拒）→ 琥珀色披露原因；成功（headless Chromium 自动 granted）→ ✓ 推送已开启。
// 注意：本机若配了 VAPID 公钥且权限 granted，走成功支——两条支路都锁，无静默支。
test("/watchlist 开启推送：失败披露原因，成功显示已开启——绝不静默", async ({ page }) => {
  await page.goto("/watchlist");
  const btn = page.getByRole("button", { name: /开启推送|Enable push/ });
  await expect(btn).toBeVisible({ timeout: 20000 });
  await btn.click();
  const err = page.getByTestId("push-error");
  const on = page.getByText(/推送已开启|Push notifications are on/);
  await expect(err.or(on)).toBeVisible({ timeout: 10000 });
});

// 确定性失败支锁定（短板#2 修复）：stub permission=denied——即使运营机/CI 配了 VAPID 公钥，
// 此例也确定走披露支（不依赖环境有无公钥）。锁「denied 文案含拦截/blocked」。
test("/watchlist 开启推送：permission denied 必披露原因（确定性 stub，与 VAPID env 无关）", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window.Notification, "permission", { get: () => "denied", configurable: true });
    window.Notification.requestPermission = () => Promise.resolve("denied");
  });
  await page.goto("/watchlist");
  await page.getByRole("button", { name: /开启推送|Enable push/ }).click();
  const err = page.getByTestId("push-error");
  await expect(err).toBeVisible({ timeout: 10000 });
  await expect(err).toContainText(/拦截|blocked/i);
});