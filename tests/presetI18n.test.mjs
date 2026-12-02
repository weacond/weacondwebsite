// tests/presetI18n.test.mjs — 预设下拉 i18n 守卫（§0ah，防回归）
//
// 背景：预设下拉曾用 `L[p.labelEn] || L[p.label] || p.label` 渲染——但 L 字典以
// 预设 id 为键（如 L.overbought），p.labelEn（如 "Overbought (high)"）并非 L 的键，
// 故三查皆 undefined，恒回退到 p.label（中文）→ 英文模式下 5 个震荡器页的预设标签全显中文。
// 已统一改为 `lang === "en" ? p.labelEn : p.label`（每个预设自带 labelEn/label，不依赖 L 键）。
// 本测试从源层面守住：禁止再出现 `L[p.labelEn]` 范式，且 5 页均用正确写法。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pagesDir = path.join(__dirname, "..", "pages");

const withPresets = ["adx", "cci", "osc-compare", "stochastic", "williams"];

test("全 pages 不再出现 L[p.labelEn] 误范式（防回退）", () => {
  const files = fs.readdirSync(pagesDir).filter((f) => f.endsWith(".js"));
  const offenders = [];
  for (const f of files) {
    const src = fs.readFileSync(path.join(pagesDir, f), "utf8");
    if (/L\[p\.labelEn\]/.test(src)) offenders.push(f);
  }
  assert.deepEqual(
    offenders,
    [],
    `以下页面仍用 L[p.labelEn] 误范式（英文模式会显中文标签）：${offenders.join(", ")}`
  );
});

test("5 个震荡器页预设下拉用 lang 三元正确写法", () => {
  for (const slug of withPresets) {
    const src = fs.readFileSync(path.join(pagesDir, `${slug}.js`), "utf8");
    assert.ok(
      /lang\s*===\s*["']en["']\s*\?\s*p\.labelEn\s*:\s*p\.label/.test(src),
      `${slug}.js 应用 lang === "en" ? p.labelEn : p.label 渲染预设标签`
    );
  }
});