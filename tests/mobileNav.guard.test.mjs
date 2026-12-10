// tests/mobileNav.guard.test.mjs — 波二十 · 移动端基本功 + 导航位裁剪守卫
//
// 背景：波二十 B 移动端静态 QA 发现三处问题并已修复，本守卫锁死防回归：
//   ① 全站 viewport meta 缺失（_document.js / _app.js 均无）——移动端浏览器按 ~980px
//      虚拟视口宽渲染再整体缩放，Tailwind sm/md/lg 断点全部失效、汉堡菜单不可用。
//      已在 _document.js 全局补上（Pages Router 不自动注入）。
//   ② Navbar 常驻「我的策略」按钮——策略市场为演示期、登录链路依赖 Supabase（尚未配置），
//      按钮 = 死胡同漏斗，违背 /contract 诚实契约。已移除（/strategies/owned 页面保留）。
//      鉴权上线后若要恢复入口，应更新本守卫（删锁②）而非静默加回。
//   ③ paper.js 演示价注记曾错误归因「未配置 API key」——行情拉取失败同样可能是网络问题，
//      已改中性归因「实时行情不可用」，防误导用户以为配好 key 就有真行情。
// 启发式与局限（诚实声明）：子串/正则文本断言（与既有守卫同模式），不做 AST 解析；
// 真机视觉 QA（触控目标尺寸、实际渲染效果）无法机器验证，本守卫只锁上述三点。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

test("守卫①：_document.js 含全局 viewport meta（移动端响应式地基）", () => {
  const src = read("pages/_document.js");
  assert.match(src, /name="viewport"/, "_document.js 必须含 viewport meta，否则移动端断点全失效");
  assert.match(src, /width=device-width/, "viewport 必须含 width=device-width");
});

test("守卫②：Navbar 不带常驻「我的策略」入口（演示期 + 登录未接通）", () => {
  const src = read("components/Navbar.js");
  assert.equal(src.includes("myStrategies"), false,
    "Navbar 不得含 myStrategies 常驻按钮；鉴权（Supabase）上线后重估并更新本守卫");
  assert.equal(src.includes("/strategies/owned"), false,
    "Navbar 不得链接 /strategies/owned；该页面保留、经直链或策略详情页可达");
});

test("守卫③：paper.js 演示价注记中性归因，不谎称「未配置 key」", () => {
  const src = read("pages/paper.js");
  assert.doesNotMatch(src, /未配置 API key|no API key configured/,
    "演示价注记不得错误归因为「未配置 API key」（网络故障同样触发演示价）");
  assert.match(src, /现价为演示数据/, "zh 演示价诚实注记必须在（markDemoNote）");
  assert.match(src, /Prices are demo data/, "en 演示价诚实注记必须在（zh/en 对等）");
});