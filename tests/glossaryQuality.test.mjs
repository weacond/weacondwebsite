// tests/glossaryQuality.test.mjs — §0{vvv} 概念定义质量契约
// 105 个概念是全站教育集成的基石（98 工具页 concepts 全源于此）。本文件把
// 「内容可信度」固化为回归守卫：定义长度基线、无占位符、全局唯一、中位数不稀释。
// 事实基线（2026-12-07 实测）：zh 中位数 60（min 22）、en 中位数 131（min ≥20）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { GLOSSARY } from "../lib/glossary.js";

// 占位/草稿痕迹模式——金融站定义出现任何一个都不可上线
const PLACEHOLDER_PATTERNS = [
  /TODO/i, /TBD/i, /lorem/i, /占位/, /待补/, /待完善/, /xxx/i, /\boops\b/i,
];

test("全部概念定义达标：zh/en ≥20 字符、无占位符、定义≠术语", () => {
  for (const g of GLOSSARY) {
    assert.equal(typeof g.def, "string", `${g.id} 缺 zh 定义`);
    assert.equal(typeof g.defEn, "string", `${g.id} 缺 en 定义`);
    assert.ok(g.def.length >= 20, `${g.id} zh 定义过短（${g.def.length}）`);
    assert.ok(g.defEn.length >= 20, `${g.id} en 定义过短（${g.defEn.length}）`);
    for (const re of PLACEHOLDER_PATTERNS) {
      assert.ok(!re.test(g.def), `${g.id} zh 定义含占位符 ${re}`);
      assert.ok(!re.test(g.defEn), `${g.id} en 定义含占位符 ${re}`);
    }
    assert.notEqual(g.def, g.term, `${g.id} zh 定义与术语相同`);
    assert.notEqual(g.defEn, g.termEn, `${g.id} en 定义与术语相同`);
  }
});

test("定义全局唯一：zh 与 en 各自无复制粘贴重复", () => {
  const seenZh = new Set();
  const seenEn = new Set();
  for (const g of GLOSSARY) {
    assert.ok(!seenZh.has(g.def), `zh 定义重复：${g.id}`);
    seenZh.add(g.def);
    assert.ok(!seenEn.has(g.defEn), `en 定义重复：${g.id}`);
    seenEn.add(g.defEn);
  }
});

test("定义长度分布健康：zh 中位数 ≥40（防未来新增稀释内容质量）", () => {
  const lens = GLOSSARY.map((g) => g.def.length).sort((a, b) => a - b);
  const median = lens[Math.floor(lens.length / 2)];
  assert.ok(median >= 40, `zh 定义中位数 ${median} < 40`);
});