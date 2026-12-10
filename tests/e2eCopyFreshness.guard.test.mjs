// tests/e2eCopyFreshness.guard.test.mjs — 波二十三 · e2e 首页定位句文案新鲜度守卫
//
// 背景：波二十三 e2e 全套首跑（442 用例）发现 notfound.spec.mjs 仍期望已退役旧文案
// 「让投资变得轻松」，而站点定位句自波十八起已是「我们不承诺收益，我们出示记录」
// （pages/index.js，由 homePositioning.guard.test.mjs 锁死）。e2e 无门禁 + 文案演进
// → 期望静默过期，直到下一次有人跑 e2e 才爆。
// 本守卫锁死：e2e/notfound.spec.mjs 首页 h1 断言的期望串，必须在 pages/index.js
// 源码中逐字在场。文案再改而 e2e 不同步 → 本守卫红（node --test 门禁内，秒级）。
// 局限（诚实声明）：只覆盖首页 h1 这一处「定位句级」断言；其余 spec 断言的功能页
// 文案不在半径内（它们多锚定 id/aria-label 等确定性 DOM，过期风险低）。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

test("e2e 定位句新鲜度：notfound.spec 首页 h1 期望串在 pages/index.js 逐字在场", () => {
  const spec = read("e2e/notfound.spec.mjs");
  const index = read("pages/index.js");
  const m = spec.match(/toContainText\("([^"]+)"\)/);
  assert.ok(m, "notfound.spec.mjs 缺 toContainText 断言（用例结构变了，需同步更新本守卫）");
  assert.ok(
    index.includes(m[1]),
    `e2e 期望首页 h1 含「${m[1]}」，但 pages/index.js 无此文案逐字——文案已改而 e2e 未同步`
  );
});