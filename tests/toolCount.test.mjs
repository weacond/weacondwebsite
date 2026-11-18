// tests/toolCount.test.mjs — 工具计数一致性守卫（drift guard）
//
// 单一事实源 = lib/mcp/tools.js 的 TOOLS.length。
// 历史 bug：docs/INDEX.md 曾写死 59、pages/weacond-vs.js 写死 60，加工具（如 copilotDiagnose）后
// 两处会悄悄漂移、误导访客。本测试断言所有「N 个工具 / N tools」文字声明 == TOOLS.length：
//   未来新增/删除工具后，若忘同步文档/营销文案，对应声明会与代码不符 → 测试红灯、并指认文件。
// 测试读取 TOOLS.length 的活值，自身不硬编码数字，因此永不过时。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { TOOLS } from "../lib/mcp/tools.js";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const COUNT = TOOLS.length;

// 在给定文本里按一组正则抓取所有「N」，逐个断言 == COUNT。
function assertCountsMatch(text, label, patterns) {
  const found = [];
  for (const re of patterns) {
    const m = text.match(re);
    if (m) found.push({ n: Number(m[1]), where: re.source });
  }
  assert.ok(found.length > 0, `${label}: 未找到任何「N 个工具 / N tools」声明（测试可能需更新）`);
  for (const { n, where } of found) {
    assert.equal(
      n,
      COUNT,
      `${label} 声明「${n} 个工具」，但 TOOLS.length=${COUNT}——新增/删除工具后需同步更新该处文案 [${where}]`
    );
  }
}

test("TOOLS.length 是工具计数的单一事实源（非空）", () => {
  assert.ok(COUNT > 0, "TOOLS 不应为空");
});

test("docs/INDEX.md 的工具计数与 TOOLS.length 一致", () => {
  const idx = readFileSync(join(ROOT, "docs", "INDEX.md"), "utf8");
  assertCountsMatch(idx, "docs/INDEX.md", [/(\d+)\s*个工具/]);
});

test("pages/weacond-vs.js 的工具计数与 TOOLS.length 一致（中英）", () => {
  const vs = readFileSync(join(ROOT, "pages", "weacond-vs.js"), "utf8");
  assertCountsMatch(vs, "pages/weacond-vs.js", [
    /暴露\s*(\d+)\s*个工具/,
    /exposes\s*(\d+)\s*tools/,
  ]);
});

test("docs/mcp.md 若含工具计数声明亦须一致", () => {
  const mcp = readFileSync(join(ROOT, "docs", "mcp.md"), "utf8");
  // mcp.md 目前不写死总数（用「Representative tools」列举），但若未来写死数字，须与代码一致。
  const m = mcp.match(/(\d+)\s*(?:个\s*)?(?:工具|tools?)\b/);
  if (m) assert.equal(Number(m[1]), COUNT, `docs/mcp.md 声明「${m[1]}」与 TOOLS.length=${COUNT} 不符`);
});
