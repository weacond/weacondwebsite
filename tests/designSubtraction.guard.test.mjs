// tests/designSubtraction.guard.test.mjs — 重设计·做减法（2027-01-02）防回归守卫
//
// 背景：用户反馈「堆一堆功能…完全看不懂」。两批减法已上线：
//   批 1（31cfb37）：桌面主导航 9→5（home/signals/trackRecord/calculators/search），
//     copilot/backtest/watchlist/about 降级进「全部工具」下拉（页面不删，SEO/直链保留）。
//   批 2（b3caadf）：首页首屏 CTA 3→2（signals/pricing）、移除 AI 高亮卡、
//     删除「核心功能」10 卡片术语墙、删除重复本地 AI 区块、工具精选 9→6。
// 本守卫锁死上述结构，防静默回滚；若产品方向变化要加回卡片/CTA，
// 应显式更新本守卫（删对应断言）而非静默改回。
// 启发式与局限（诚实声明）：子串/正则文本断言（与既有守卫同模式），不做 AST 解析；
// 视觉密度/观感无法机器验证，本守卫只锁结构与关键链接存在性。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

test("守卫①：主导航锁死 5 项 + 「全部工具」下拉承载降级项", () => {
  const src = read("components/Navbar.js");
  assert.match(src, /MENU_PRIMARY\s*=\s*\["home", "signals", "trackRecord", "calculators", "search"\]/,
    "MENU_PRIMARY 必须恰为 5 项；增删须显式更新本守卫");
  assert.match(src, /moreOpen\s*&&/, "降级项必须经「全部工具」下拉（点击展开）渲染");
  assert.match(src, /groupMoreItems\(/, "下拉内必须按类别分块（chunking），不得扁平铺 95 项");
});

test("守卫②：首页首屏 CTA 收敛为 2 且无 copilot 入口/高亮卡", () => {
  const src = read("pages/index.js");
  assert.equal(src.includes("/copilot"), false,
    "首页不得再含 /copilot 链接（首屏 CTA 与高亮卡已删；copilot 经导航下拉/资源中心可达）");
  assert.equal(src.includes("copilotHighlight"), false, "AI 高亮卡文案键不得回归");
  assert.match(src, /href="\/signals"/, "首屏 CTA：今日信号必须在");
  assert.match(src, /href="\/pricing"/, "首屏 CTA：查看方案必须在");
});

test("守卫③：功能术语墙/重复本地 AI 区块不回归 + 工具精选 6 卡", () => {
  const src = read("pages/index.js");
  assert.equal(src.includes("featuresTitle"), false, "「核心功能」10 卡墙已删，不得回归");
  assert.equal(src.includes("核心功能"), false, "「核心功能」标题文案不得回归");
  assert.equal(src.includes("localAITitle"), false, "重复的本地 AI 区块已删，不得回归");
  assert.match(src, /L\.tools\.slice\(0, 6\)/, "工具精选锁 6 卡；改卡数须显式更新本守卫");
});

test("守卫④：定位句与信任脊柱三链接仍在（与 homePositioning 双保险）", () => {
  const src = read("pages/index.js");
  assert.match(src, /可验证的期权收入/, "zh 定位句必须在");
  assert.match(src, /我们不承诺收益，我们出示记录/, "zh 诚实契约句必须在");
  assert.match(src, /verifiable options-income/, "en 定位句必须在");
  assert.match(src, /We don't promise returns/, "en 诚实契约句必须在");
  for (const href of ["/track-record", "/verify", "/contract"]) {
    assert.ok(src.includes(`href="${href}"`), `信任脊柱链接 ${href} 必须在`);
  }
});