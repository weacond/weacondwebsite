// tests/ohlcToggle.test.mjs — 布林/MACD「可选真实 OHLC」接线守卫（§0aj，防回归）
//
// 背景：§0ai 把 close-based 页 K 线如实标注为「收盘价合成」。§0aj 进一步在
// pages/bollinger.js、pages/macd.js 增加「使用真实 OHLC」开关：勾选后 parseCandles
// 解析真实影线喂 summary（synthesizedCandles=false），缺省回退收盘价合成（向后兼容）。
// 本测试从源层面守住接线：两页须 import parseCandles、有 useOHLC 状态、条件喂 candles、
// 且 i18n 含 ohlcToggle 文案。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pagesDir = path.join(__dirname, "..", "pages");

for (const slug of ["bollinger", "macd"]) {
  const src = fs.readFileSync(path.join(pagesDir, `${slug}.js`), "utf8");

  test(`${slug}.js 接线 parseCandles`, () => {
    assert.ok(
      /import\s*\{[^}]*\bparseCandles\b[^}]*\}\s*from\s*["']\.\.\/lib\/candleInput\.js["']/.test(src),
      "应 import parseCandles"
    );
  });

  test(`${slug}.js 有 useOHLC 状态并条件喂 candles`, () => {
    assert.ok(/setUseOHLC|useOHLC/.test(src), "应有 useOHLC 状态");
    assert.ok(/\bparseCandles\(series\)/.test(src), "勾选时应 parseCandles(series)");
    assert.ok(/candles,/.test(src), "解析出的 candles 应喂入 summary");
  });

  test(`${slug}.js i18n 含 ohlcToggle 文案`, () => {
    assert.ok(/ohlcToggle:/.test(src), "应有 ohlcToggle i18n 键");
    assert.ok(/candleLegendReal:/.test(src), "应有真实 OHLC 图例文案");
  });
}