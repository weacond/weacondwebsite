import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { sha256 } from "../lib/sha256.js";
import { runBacktest } from "../lib/backtest.js";

// 已知 NIST / 通用测试向量（对照 node:crypto 的 SHA-256）
const VECTORS = [
  ["", "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"],
  ["abc", "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"],
  [
    "abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq",
    "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
  ],
  [
    "The quick brown fox jumps over the lazy dog",
    "d7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592",
  ],
];

for (const [input, expected] of VECTORS) {
  test(`sha256 NIST 向量: ${JSON.stringify(input).slice(0, 32)}`, () => {
    assert.equal(sha256(input), expected);
  });
}

test("sha256 非 ASCII（UTF-8 编码）与 node:crypto 一致", () => {
  const s = "你好，世界";
  assert.equal(sha256(s), crypto.createHash("sha256").update(s, "utf8").digest("hex"));
});

test("sha256 多块输入（64/65/1000/100000 字节）与 node:crypto 一致", () => {
  for (const len of [64, 65, 1000, 100000]) {
    const s = "a".repeat(len);
    assert.equal(sha256(s), crypto.createHash("sha256").update(s, "utf8").digest("hex"));
  }
});

test("sha256 接收 Uint8Array", () => {
  const bytes = new Uint8Array([1, 2, 3, 250, 251]);
  assert.equal(sha256(bytes), crypto.createHash("sha256").update(bytes).digest("hex"));
});

test("sha256 返回 64 位小写十六进制", () => {
  const out = sha256("hello");
  assert.match(out, /^[0-9a-f]{64}$/);
});

test("sha256 确定性：同输入同输出", () => {
  assert.equal(sha256("determinism"), sha256("determinism"));
  assert.notEqual(sha256("determinism"), sha256("determinismX"));
});

test("runBacktest 返回完整性指纹且对篡改敏感", () => {
  const candles = [];
  for (let i = 0; i < 300; i++) {
    const base = 100 + Math.sin(i / 10) * 5;
    candles.push({
      date: `2023-01-${String(1 + (i % 28)).padStart(2, "0")}`,
      open: base,
      high: base + 1,
      low: base - 1,
      close: base,
      volume: 1000,
    });
  }
  const cfg = { initialCapital: 100000, commission: 0.001, slippage: 0.0005, maxPositionPct: 0.25, direction: "long" };
  const res = runBacktest(candles, "ma_cross", { fast: 10, slow: 30 }, cfg);

  // 指纹存在且为 64 位十六进制
  assert.match(res.fingerprint, /^[0-9a-f]{64}$/);

  // 确定性
  const res2 = runBacktest(candles, "ma_cross", { fast: 10, slow: 30 }, cfg);
  assert.equal(res.fingerprint, res2.fingerprint);

  // 篡改参数 / 配置 / 策略 → 指纹改变
  assert.notEqual(res.fingerprint, runBacktest(candles, "ma_cross", { fast: 11, slow: 30 }, cfg).fingerprint);
  assert.notEqual(res.fingerprint, runBacktest(candles, "ma_cross", { fast: 10, slow: 30 }, { initialCapital: 200000 }).fingerprint);
  assert.notEqual(res.fingerprint, runBacktest(candles, "donchian", { period: 20 }, cfg).fingerprint);
});