// playwright.config.mjs — E2E 配置（§0{sss}）
//
// 定位：node --test 单测已覆盖 2919 个纯函数/守卫用例；本套件只补「浏览器真实
// 交互」一环——输入联动、语言切换持久化、跨页导航、复习评分流。刻意保持小而稳：
// 4 个规格文件、~10 用例，全部对着确定性 DOM（id/aria-label/固定文案），不用
// 脆弱选择器。webServer 复用已构建的 .next（next start），CI 与本地同一路径。
import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT || 3210);
const BASE = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  expect: { timeout: 5_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : [["list"]],
  use: {
    baseURL: BASE,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: {
    // 生产模式服务已构建产物（先 npm run build）；reuseExistingServer 便于本地反复跑
    command: `npx next start -p ${PORT}`,
    url: BASE,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    stdout: "ignore",
  },
});