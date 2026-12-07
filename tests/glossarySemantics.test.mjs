// tests/glossarySemantics.test.mjs — 概念语义守卫（§0{dddd} 语义抽检回收）
// 2026-12-07 完成 docs/reviews/glossary-semantic-checklist.md 的 17 条语义抽检
// （逐条对照 lib/ 引擎实现 + 教科书口径），其中 4 条「需修改」已在 lib/glossary.js
// 修复。本文件把「修复后的事实要点」固化为回归守卫：防止后续改写把已核实的事实
// 改回去（漏掉 Woodie 变体、把对冲有效性方向写反、虚构引擎不具备的按日折现等）。
// 形式质量（长度/唯一性/占位符/中位数）见 glossaryQuality.test.mjs，两者互补。
import { test } from "node:test";
import assert from "node:assert/strict";
import { GLOSSARY } from "../lib/glossary.js";

const byId = Object.fromEntries(GLOSSARY.map((g) => [g.id, g]));

// 事实断言表：must = zh/en 各自必须包含的要点（对照引擎核实过）；
// mustNot = 已修正的旧错误措辞，不得回潮。null = 该语言侧不适用。
const FACTS = [
  {
    id: "pivotPoints",
    why: "lib/pivots.js 支持 classic/woodie/camarilla/fibonacci 四套（原定义漏 Woodie，已修）",
    must: [["伍迪", "Woodie"], ["四种", "Four"]],
    mustNot: [["三种算法", "Three classic variants"]],
  },
  {
    id: "xirr",
    why: "lib/xirr.js 为等间隔期现金流 IRR + 按期数年化，无按日期折现（原定义误标引擎口径，已修）",
    must: [["等间隔", "equal-interval"]],
    mustNot: [["按实际日期天数折现。引擎", "XIRR discounts by actual day counts. The engine"]],
  },
  {
    id: "hedgeRatio",
    why: "残余方差 σ_a²(1−ρ²)：|ρ|→1 对冲才彻底（原定义方向写反「相关性越低越有效」，已修）",
    must: [["越接近 1", "the closer |ρ| to 1"], ["对冲无效", "hedging does nothing"]],
    mustNot: [["相关性越低对冲越有效", "the lower the correlation, the better the hedge"]],
  },
  {
    id: "smallCapValue",
    why: "lib/smallCapValue.js 第三类调整为数据质量闸门+缺 PE 小额折扣；尾部风险仅 fatTailWarning 披露（原定义误写「尾部风险折扣」，已修）",
    must: [["数据质量闸门", "data-quality gate"], ["肥尾警示", "fat-tail warning"]],
    mustNot: [["尾部风险折扣", "thin coverage, and tail risk"]],
  },
];

for (const f of FACTS) {
  test(`语义守卫：${f.id} — ${f.why}`, () => {
    const g = byId[f.id];
    assert.ok(g, `glossary 缺少词条 ${f.id}`);
    for (const [zh, en] of f.must) {
      if (zh != null) assert.ok(g.def.includes(zh), `${f.id} zh 定义缺要点「${zh}」`);
      if (en != null) assert.ok(g.defEn.includes(en), `${f.id} en 定义缺要点 "${en}"`);
    }
    for (const [zh, en] of f.mustNot) {
      if (zh != null) assert.ok(!g.def.includes(zh), `${f.id} zh 定义回潮旧错误措辞「${zh}」`);
      if (en != null) assert.ok(!g.defEn.includes(en), `${f.id} en 定义回潮旧错误措辞 "${en}"`);
    }
  });
}