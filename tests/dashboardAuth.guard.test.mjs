// tests/dashboardAuth.guard.test.mjs — 仪表盘认证断点修复（2027-01-02，批 4）防回归守卫
//
// 背景： visitor 旅程审计发现三个认证断点（均已在批 4 修复）：
//   ① 无会话门：Supabase 配置时游客看到「3天体验中/退出登录」演示仪表盘 → 加会话门未登录跳 /login；
//   ② 假登出：handleLogout 只清 localStorage，Supabase session 仍在 → 补 auth.signOut()；
//   ③ onboarding 邮件收件人只读 localStorage weacond_user（真 Supabase 用户为空）→ 补 session 邮箱兜底。
//   ④ 阅读页 /ebooks/[slug] 无 Footer → 补（旅程连续性）。
// 本守卫锁死上述修复点；若产品方向变化（如恢复游客演示仪表盘），应显式更新本守卫而非静默改回。
// 启发式与局限（诚实声明）：子串文本断言（与既有守卫同模式），不做 AST 解析；
// 会话门的运行时行为（redirect 时序）无法机器验证，本守卫只锁代码存在性。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

test("守卫①：仪表盘会话门存在（未登录跳登录页）", () => {
  const src = read("pages/dashboard.js");
  assert.match(src, /getSupabaseClient/, "会话门必须用 Supabase client 判定配置态");
  assert.match(src, /auth\.getSession\(\)/, "会话门必须以服务端 session 为准");
  assert.match(src, /router\.replace\("\/login"\)/, "未登录必须跳登录页");
});

test("守卫②：登出是真登出（清 Supabase session）", () => {
  const src = read("pages/dashboard.js");
  assert.match(src, /auth\.signOut\(\)/, "handleLogout 必须调 signOut；只清 localStorage 属假登出");
});

test("守卫③：onboarding 收件人有 session 邮箱兜底", () => {
  const src = read("pages/dashboard.js");
  assert.match(src, /sessionEmailRef\.current/, "收件人兜底必须读 session 邮箱 ref");
});

test("守卫④：阅读页带 Footer（旅程连续性）", () => {
  const src = read("pages/ebooks/[slug].js");
  assert.match(src, /import Footer from "\.\.\/\.\.\/components\/Footer"/, "阅读页必须导入 Footer");
  assert.ok(src.includes("<Footer />"), "阅读页必须渲染 Footer");
});