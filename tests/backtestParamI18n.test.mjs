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

// §0ak 强化：每个 labelEn 必须为纯英文(不含 CJK)，防把中文 label 误抄进 labelEn。
test("回测参数 labelEn 均为纯英文(无 CJK 误抄)", () => {
  const bad = paramLines.filter((l) => {
    const m = l.match(/labelEn:\s*"([^"]+)"/);
    return !m || /[一-龥]/.test(m[1]);
  });
  assert.equal(bad.length, 0, `以下 param labelEn 含 CJK(误抄中文): ${bad.join("\n")}`);
});

test("回测页参数渲染走 labelEn(英文优先、缺省回退 label)", () => {
  const pageSrc = fs.readFileSync(path.join(__dirname, "..", "pages", "backtest.js"), "utf8");
  assert.ok(
    /lang\s*===\s*"en"\s*\?\s*p\.labelEn\s*\|\|\s*p\.label/.test(pageSrc),
    "backtest.js 参数标签应按语言切到 p.labelEn(缺省回退 p.label)"
  );
});

test("回测权益曲线 SVG 图例随语言切换(非硬编码中文)", () => {
  const pageSrc = fs.readFileSync(path.join(__dirname, "..", "pages", "backtest.js"), "utf8");
  // drawEquityCurve 须接受 lang 参数
  assert.ok(
    /function\s+drawEquityCurve\([^)]*lang/.test(pageSrc),
    "drawEquityCurve 应接受 lang 参数以本地化图例"
  );
  // 调用处须传 lang
  assert.ok(
    /drawEquityCurve\([^)]*result\.marketEquity,\s*lang\)/.test(pageSrc),
    "调用 drawEquityCurve 应传入 lang"
  );
  // 图例文本应按语言切换(基准/策略 → Benchmark/Strategy)
  assert.ok(
    /基准\(买入持有\)/.test(pageSrc) && /Benchmark \(B&H\)/.test(pageSrc),
    "图例应同时含中英文(基准(买入持有) / Benchmark (B&H))"
  );
});