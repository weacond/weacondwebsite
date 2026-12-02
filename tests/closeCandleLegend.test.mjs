// tests/closeCandleLegend.test.mjs — close-based 页 K 线图例诚实性守卫（§0ai，防回归）
//
// 背景：布林/MACD 为「收盘价指标」，其 K 线由收盘价合成（high=low=close、open=前收），
// 非真实日内 OHLC。§0ai 前图例写「悬停看 OHLC」会误导用户以为是真实影线。
// 已改为如实说明「高/低/收同价、开取前收，均为收盘价合成」。
// 本测试守住：close-based 页图例必须含「合成/synthesized」字样，禁止回退到裸「hover for OHLC」。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pagesDir = path.join(__dirname, "..", "pages");

// 这两页的 K 线由收盘价合成（lib/bollinger.js、lib/macd.js 传 {high:c, low:c, close:c}）。
const closeBased = ["bollinger", "macd"];

test("close-based 页 K 线图例须说明「合成」，防误导为真实 OHLC", () => {
  for (const slug of closeBased) {
    const src = fs.readFileSync(path.join(pagesDir, `${slug}.js`), "utf8");
    assert.ok(
      /合成|synthesized/i.test(src),
      `${slug}.js 图例应说明 K 线为收盘价合成（防回退到裸「hover for OHLC」）`
    );
  }
});