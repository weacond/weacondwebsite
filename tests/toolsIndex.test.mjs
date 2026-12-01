// tests/toolsIndex.test.mjs — lib/toolsIndex.js 单元测试
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TOOLS,
  CATEGORIES,
  groupedTools,
  allToolHrefs,
  getTool,
  getToolBySlug,
} from "../lib/toolsIndex.js";

test("每个工具字段完整且 href 合法", () => {
  for (const t of TOOLS) {
    assert.ok(t.id && t.title && t.titleEn, `${t.id} has titles`);
    assert.ok(t.desc && t.descEn, `${t.id} has descs`);
    assert.ok(t.icon && String(t.icon).length > 0, `${t.id} 缺 icon（会渲染空图标）`);
    assert.ok(typeof t.href === "string" && t.href.startsWith("/"), `${t.id} href`);
    // href 须为单段 /slug（与 linkIntegrity 的 pages/<slug>.js 映射对齐；防嵌套/带查询）
    const seg = t.href.split("?")[0].split("#")[0];
    assert.equal((seg.match(/\//g) || []).length, 1, `${t.id} href 应为单段 /slug: ${t.href}`);
    assert.ok(CATEGORIES[t.category], `${t.id} category valid`);
  }
});

test("id 唯一、href 唯一", () => {
  const ids = TOOLS.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(allToolHrefs().length, TOOLS.length); // 无重复 href
});

test("groupedTools 覆盖全部工具且按 category order 排序", () => {
  const groups = groupedTools();
  const total = groups.reduce((s, g) => s + g.tools.length, 0);
  assert.equal(total, TOOLS.length);
  const orders = groups.map((g) => CATEGORIES[g.category].order);
  for (let i = 1; i < orders.length; i++) assert.ok(orders[i] > orders[i - 1]);
  // 每组非空，且带中英 label（防 CATEGORIES 新增无 label 的分类）
  for (const g of groups) {
    assert.ok(g.tools.length > 0);
    assert.ok(g.label && g.label.length > 0, `${g.category} 缺 label`);
    assert.ok(g.labelEn && g.labelEn.length > 0, `${g.category} 缺 labelEn`);
  }
});

test("getTool: 已知返回、未知抛错", () => {
  assert.equal(getTool("risk").href, "/risk");
  assert.throws(() => getTool("nope"), /Unknown/);
});

test("已知 5 个核心分类均存在", () => {
  for (const c of ["technical", "position", "portfolio", "risk", "options"]) {
    assert.ok(CATEGORIES[c], `category ${c}`);
  }
});

test("getToolBySlug：已知 slug 返回工具，未知/null 返回 null（容错前导斜杠、slug≠id）", () => {
  const t = getToolBySlug("pivots");
  assert.ok(t, "pivots 存在");
  assert.equal(t.href, "/pivots");
  assert.equal(getToolBySlug("nope"), null);
  assert.equal(getToolBySlug(""), null);
  assert.equal(getToolBySlug(null), null, "null slug → null（不抛错）");
  // 容错前导斜杠
  assert.equal(getToolBySlug("/montecarlo").href, "/montecarlo");
  // slug ≠ id 的映射（防「假设 slug===id」类 bug）：/real-estate 应映射到 id realEstate
  assert.equal(getToolBySlug("real-estate").id, "realEstate");
});
