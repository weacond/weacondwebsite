// tests/candleLegendDisclosure.test.mjs — K 线图例「open 近似」披露一致性守卫（§0an，防回归）
//
// 背景：7 个用三列 HLC 预设的震荡器/趋势页(adx/aroon/cci/osc-compare/stochastic/supertrend/williams)
// 的 CandleChart 用「前一根收盘」补 open（H/L/C 真实、open 为近似）。原 adx/cci/supertrend/osc-compare
// 图例未披露，与 aroon/williams/stochastic 不一致。本测试守住 7 页均含中英文「open 近似」披露。
// 另：bollinger/macd 用 closeCandles(收盘-only)，其图例已由 closeCandleLegend.test.mjs 守住「合成」披露。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OHLC_PRESET_PAGES = ["adx", "aroon", "cci", "osc-compare", "stochastic", "supertrend", "williams"];

for (const page of OHLC_PRESET_PAGES) {
  const src = fs.readFileSync(path.join(__dirname, "..", "pages", `${page}.js`), "utf8");

  test(`${page}: 图例披露「缺 open 时以前一根收盘近似」(zh)`, () => {
    assert.ok(/缺 open 时以前一根收盘近似/.test(src), `${page}.js 缺 zh「缺 open 时以前一根收盘近似」披露`);
  });

  test(`${page}: 图例披露「open approximated by prior close」(en)`, () => {
    assert.ok(/open approximated by prior close/.test(src), `${page}.js 缺 en「open approximated by prior close」披露`);
  });
}