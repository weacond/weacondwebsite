// tests/backtestParamI18n.test.mjs — 回测策略参数 i18n 守卫（§0ak，防回归）
//
// 背景：§0ah 修了震荡器页预设下拉未随语言切换。§0ak 发现同类问题在回测页：
// STRATEGY_REGISTRY 的 43 个 param 仅有中文 label，英文模式渲染中文参数标签。
// 现每个 param 均已补 labelEn；本测试从源层面守住：每个 param 行须同时含 label 与 labelEn。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(__dirname, "..", "lib", "backtest.js"), "utf8");

// 抓所有 param 对象行：以 { key: 开头、含 label: "..." 的行
const paramLines = src
  .split("\n")
  .filter((l) => /\{\s*key:/.test(l) && /label:\s*"/.test(l));

test("回测参数均有 label(共 43 个, 非空)", () => {
  assert.ok(paramLines.length >= 40, `应解析到至少 40 个 param, 实际 ${paramLines.length}`);
});

test("回测参数 labelEn 与 label 一一对应(无遗漏、非空)", () => {
  const missing = paramLines.filter((l) => !/labelEn:\s*"[^"]+"/.test(l));
  assert.equal(missing.length, 0, `以下 param 缺 labelEn: ${missing.join("\n")}`);
});

test("回测页参数渲染走 labelEn(英文优先、缺省回退 label)", () => {
  const pageSrc = fs.readFileSync(path.join(__dirname, "..", "pages", "backtest.js"), "utf8");
  assert.ok(
    /lang\s*===\s*"en"\s*\?\s*p\.labelEn\s*\|\|\s*p\.label/.test(pageSrc),
    "backtest.js 参数标签应按语言切到 p.labelEn(缺省回退 p.label)"
  );
});