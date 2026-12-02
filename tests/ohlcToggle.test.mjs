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

  test(`${slug}.js OHLC 空数据安全(返回 valid:false 对象, 非 null, 杜绝结果卡崩溃)`, () => {
    // useOHLC 分支空数据须返回 { valid: false ... }, 而非 null —— 否则结果卡 res.valid 空指针崩溃
    assert.ok(
      /if\s*\(\s*!candles\.length\s*\)\s*return\s*\{\s*valid:\s*false/.test(src),
      "OHLC 空数据应返回 { valid: false ... } 对象而非 null"
    );
    assert.ok(!/candles\.length\s*\?\s*\w+\(.*\)\s*:\s*null/.test(src), "不应再用三元返回 null");
  });

  test(`${slug}.js applyPreset 重置 useOHLC(收盘预设不被误当 OHLC 解析)`, () => {
    const presetBody = src
      .split("applyPreset")
      .slice(1)[0]
      .split("};")[0];
    assert.ok(
      /setUseOHLC\(\s*false\s*\)/.test(presetBody || src),
      "applyPreset 应 setUseOHLC(false)"
    );
  });

  test(`${slug}.js 图例从有效来源读 synthesizedCandles(非裸 chart 对象, 否则恒显示合成版)`, () => {
    assert.ok(
      /synthesizedCandles\s*===\s*false/.test(src),
      "图例应含 synthesizedCandles===false 切换"
    );
    assert.ok(
      !/chart\s*&&\s*chart\.synthesizedCandles/.test(src),
      "不应从裸 chart 对象读 synthesizedCandles(bollinger chart 不含该字段, 恒 false)"
    );
  });

  test(`${slug}.js OHLC 模式显示已解析 K 线数(即时反馈数据是否被正确读取)`, () => {
    assert.ok(/ohlcParsed:/.test(src), "应有 ohlcParsed i18n 文案");
    assert.ok(/ohlcParsedCount/.test(src), "应计算并使用 ohlcParsedCount");
    assert.ok(/L\.ohlcParsed\(/.test(src), "提示区应调用 L.ohlcParsed(n) 显示计数");
  });
}