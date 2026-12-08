// tests/presetLabelsCoverage.test.mjs — 预设字典跨文件覆盖守卫（npv+kelly）
// bug 类：页面 presetLabels 字典键与 lib 预设 id 漂移 → 按钮空文案（npv front/back 曾实锤；kelly 历史同类）。
// 事实源：lib 的 *PRESETS id 集合 vs 页面源码 presetLabels 字典键（zh+en 两份）。
// 防静默空扫：字典提取数 ≠ 2 或 id 集合为空时守卫必须红。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NPV_PRESETS } from "../lib/npvCalc.js";
import { KELLY_PRESETS } from "../lib/kelly.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

function dictKeys(src) {
  const dicts = [...src.matchAll(/presetLabels: \{([^}]+)\}/g)].map((m) =>
    new Set([...m[1].matchAll(/([A-Za-z_][\w-]*)\s*:/g)].map((k) => k[1]))
  );
  return dicts;
}

for (const [page, presets, name] of [
  ["pages/npv.js", NPV_PRESETS, "npv"],
  ["pages/kelly.js", KELLY_PRESETS, "kelly"],
]) {
  const ids = Object.values(presets).map((p) => p.id);
  test(`${name}：id 集合非空（防静默空扫）`, () => {
    assert.ok(ids.length >= 4, `${name} 预设 id 提取异常: ${ids.length}`);
  });
  test(`${name}：zh+en 两份 presetLabels 字典均覆盖全部 id`, () => {
    const dicts = dictKeys(fs.readFileSync(path.join(ROOT, page), "utf8"));
    assert.equal(dicts.length, 2, `${name} 字典提取数应为 2（zh+en），实际 ${dicts.length}`);
    for (const [i, lang] of dicts.entries()) {
      for (const id of ids) {
        assert.ok(lang.has(id), `${name} 字典#${i} 缺 id: ${id}`);
      }
    }
  });
}