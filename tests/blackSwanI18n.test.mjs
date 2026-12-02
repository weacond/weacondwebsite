// tests/blackSwanI18n.test.mjs — 黑天鹅页示意数据 i18n 守卫（§0am，防回归）
//
// 背景：全库裸渲染中文审计发现 black-swan.js 的 RISK_FACTORS / HEDGE_SUGGESTIONS /
// 历史案例 / 「恢复」标签为中文-only，英文模式直显中文。已补 *En 字段并按 lang 切换。
// 本测试从源层面守住这些字段齐全 + 渲染走 lang。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(__dirname, "..", "pages", "black-swan.js"), "utf8");

test("RISK_FACTORS 每项均含 nameEn + descEn", () => {
  const block = src.match(/const RISK_FACTORS = \[[\s\S]*?\];/)[0];
  const items = (block.match(/\{[^}]*\}/g) || []);
  assert.ok(items.length >= 6, `应至少 6 个风险因子, 实际 ${items.length}`);
  for (const it of items) {
    assert.ok(/nameEn:\s*"[^"]+"/.test(it), `因子缺 nameEn: ${it}`);
    assert.ok(/descEn:\s*"[^"]+"/.test(it), `因子缺 descEn: ${it}`);
  }
});

test("HEDGE_SUGGESTIONS 每项均含 riskEn/actionEn/costEn/descEn", () => {
  const block = src.match(/const HEDGE_SUGGESTIONS = \[[\s\S]*?\];/)[0];
  const items = block.match(/\{[^}]*\}/g) || [];
  assert.ok(items.length >= 4, `应至少 4 条对冲建议, 实际 ${items.length}`);
  for (const it of items) {
    for (const key of ["riskEn", "actionEn", "costEn", "descEn"]) {
      assert.ok(new RegExp(`${key}:\\s*"[^"]+"`).test(it), `建议缺 ${key}: ${it}`);
    }
  }
});

test("历史案例均含 eventEn(中英文对照)", () => {
  const idx = src.indexOf("eventEn:");
  assert.ok(idx > 0, "历史案例应有 eventEn 英文事件名");
  assert.ok(/eventEn:\s*"Pandemic shock"/.test(src), "2020 事件应有英文名");
});

test("「恢复」标签本地化: L.recovery 入 zh/en 两字典", () => {
  assert.ok(/recovery:\s*"恢复"/.test(src), "zh 字典应有 recovery: 恢复");
  assert.ok(/recovery:\s*"Recovery"/.test(src), "en 字典应有 recovery: Recovery");
  assert.ok(!/恢复 \{e\.recovery\}/.test(src), "不应再有硬编码 恢复 {e.recovery}")
    ;
});

test("渲染按 lang 切换英文(非直显中文数据字段)", () => {
  assert.ok(/lang === "en" \? f\.nameEn : f\.name/.test(src), "风险因子名应按语言切换");
  assert.ok(/lang === "en" \? h\.actionEn : h\.action/.test(src), "对冲动作应按语言切换");
  assert.ok(/lang === "en" \? e\.eventEn : e\.event/.test(src), "历史事件应按语言切换");
});