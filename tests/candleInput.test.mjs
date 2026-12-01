// tests/candleInput.test.mjs — parseCandles 解析守护测试（node --test，纯函数无依赖）。
//
// 锁定 lib/candleInput.js 不变量：
//   - 3 列 high,low,close 输出逐字 { high, low, close }（不带 volume 键，与旧版一致）；
//   - 第 4 列可选成交量：>0 才记为 volume，0/负/非数不带 volume 键且不丢弃蜡烛；
//   - 非正 high/low/close 行剔除；分号/多空格分隔；空输入 → []；
//   - lastValid 取末个有限值，全无效 → null。
// 目的：防「成交量解析回归 + 3 列旧行为被破坏」。
import { test } from "node:test";
import assert from "node:assert";
import { parseCandles, lastValid } from "../lib/candleInput.js";

test("3 列 high,low,close → 不含 volume 键（与旧版逐字一致）", () => {
  const out = parseCandles("101,99,100\n102,100,101");
  assert.strictEqual(out.length, 2);
  assert.deepStrictEqual(out[0], { high: 101, low: 99, close: 100 });
  assert.ok(!("volume" in out[0]), "3 列输出不应带 volume 键");
});

test("第 4 列可选成交量：>0 才记为 volume", () => {
  const out = parseCandles("101,99,100,5000\n102,100,101,6000");
  assert.deepStrictEqual(out[0], { high: 101, low: 99, close: 100, volume: 5000 });
  assert.strictEqual(out[1].volume, 6000);
});

test("成交量 0/负/非数 → 不带 volume 键（不丢弃蜡烛）", () => {
  const out = parseCandles("101,99,100,0\n102,100,101,-5\n103,101,102,abc");
  assert.strictEqual(out.length, 3, "非正/非数成交量不应丢弃蜡烛");
  assert.ok(!("volume" in out[0]), "0 成交量不带 volume 键");
  assert.ok(!("volume" in out[1]), "负成交量不带 volume 键");
  assert.ok(!("volume" in out[2]), "非数成交量不带 volume 键");
});

test("分号分隔 + 多空格：第 4 列仍解析为成交量", () => {
  const out = parseCandles("101 99 100 5000;102 100 101 6000");
  assert.strictEqual(out.length, 2);
  assert.strictEqual(out[0].volume, 5000);
});

test("第 4 列起多余数字仅取第 4 个为成交量（第 5 列忽略）", () => {
  const out = parseCandles("101,99,100,5000,9999");
  assert.strictEqual(out[0].volume, 5000, "仅第 4 列为成交量");
  assert.strictEqual(out[0].high, 101);
});

test("非正 high/low/close 行剔除", () => {
  const out = parseCandles("0,99,100\n101,0,100\n101,99,0\n101,99,100\n-1,99,100");
  assert.strictEqual(out.length, 1, "仅 1 行合法");
  assert.deepStrictEqual(out[0], { high: 101, low: 99, close: 100 });
});

test("空/空白/null 输入 → 空数组（不抛）", () => {
  assert.deepStrictEqual(parseCandles(""), []);
  assert.deepStrictEqual(parseCandles("   \n  ; \n"), []);
  assert.deepStrictEqual(parseCandles(null), []);
});

test("lastValid：取末个有限值；全无效 → null", () => {
  assert.strictEqual(lastValid([1, 2, null, 3, null]), 3);
  assert.strictEqual(lastValid([null, NaN, 2]), 2);
  assert.strictEqual(lastValid([null, NaN]), null);
});
