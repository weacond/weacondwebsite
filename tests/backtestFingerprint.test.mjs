import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { backtestFingerprint, verifyFingerprint, runBacktest } from "../lib/backtest.js";

// 造一批确定性的 K 线（首末日期+数量即数据身份）
function mkCandles(n) {
  const candles = [];
  for (let i = 0; i < n; i++) {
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
  return candles;
}

const baseSpec = {
  strategy: "ma_cross",
  params: { fast: 10, slow: 30 },
  config: { initialCapital: 100000, commission: 0.001, slippage: 0.0005, maxPositionPct: 0.25, direction: "long" },
  candles: mkCandles(300),
};

// ---------- backtestFingerprint ----------

test("backtestFingerprint: 返回 64 位小写十六进制", () => {
  const fp = backtestFingerprint(baseSpec);
  assert.match(fp, /^[0-9a-f]{64}$/);
});

test("backtestFingerprint: 确定性（同 spec 同指纹）", () => {
  assert.equal(backtestFingerprint(baseSpec), backtestFingerprint(baseSpec));
});

test("backtestFingerprint: 与 node:crypto 对同一 JSON 串一致", () => {
  const json = JSON.stringify({
    v: 1,
    strategy: baseSpec.strategy,
    params: baseSpec.params,
    config: baseSpec.config,
    data: {
      n: baseSpec.candles.length,
      start: baseSpec.candles[0].date,
      end: baseSpec.candles[baseSpec.candles.length - 1].date,
    },
  });
  assert.equal(backtestFingerprint(baseSpec), crypto.createHash("sha256").update(json, "utf8").digest("hex"));
});

test("backtestFingerprint: 参数/配置/数据任一改动 → 指纹改变", () => {
  const base = backtestFingerprint(baseSpec);
  assert.notEqual(backtestFingerprint({ ...baseSpec, params: { fast: 11, slow: 30 } }), base);
  assert.notEqual(backtestFingerprint({ ...baseSpec, config: { ...baseSpec.config, initialCapital: 200000 } }), base);
  assert.notEqual(backtestFingerprint({ ...baseSpec, candles: mkCandles(301) }), base); // 数据长度变 → end/数量变
});

test("backtestFingerprint: 缺省 candles 不抛错（空对象）", () => {
  const fp = backtestFingerprint({});
  assert.match(fp, /^[0-9a-f]{64}$/);
  // 与显式空 candles 一致
  assert.equal(fp, backtestFingerprint({ candles: [] }));
});

// ---------- verifyFingerprint ----------

test("verifyFingerprint: 正确上报 → ok=true, mismatch=false", () => {
  const fp = backtestFingerprint(baseSpec);
  const r = verifyFingerprint(baseSpec, fp);
  assert.equal(r.ok, true);
  assert.equal(r.mismatch, false);
  assert.equal(r.expected, fp);
  assert.equal(r.reported, fp);
});

test("verifyFingerprint: 大小写无关", () => {
  const fp = backtestFingerprint(baseSpec);
  assert.equal(verifyFingerprint(baseSpec, fp.toUpperCase()).ok, true);
});

test("verifyFingerprint: 篡改上报 → ok=false, mismatch=true", () => {
  const r = verifyFingerprint(baseSpec, "deadbeef".repeat(8)); // 64 位但错误
  assert.equal(r.ok, false);
  assert.equal(r.mismatch, true);
});

test("verifyFingerprint: 非法上报（非 64 位/非字符串）→ ok=false", () => {
  assert.equal(verifyFingerprint(baseSpec, "abc").ok, false);
  assert.equal(verifyFingerprint(baseSpec, 12345).ok, false);
  assert.equal(verifyFingerprint(baseSpec, undefined).ok, false);
});

// ---------- 端到端：runBacktest 的 fingerprint 可被 verifyFingerprint 复现 ----------

test("runBacktest.fingerprint 与 verifyFingerprint(spec) 自洽", () => {
  const res = runBacktest(baseSpec.candles, "ma_cross", baseSpec.params, baseSpec.config);
  assert.match(res.fingerprint, /^[0-9a-f]{64}$/);
  // 用相同 spec 重算校验 → 必须一致
  const check = verifyFingerprint(
    { strategy: "ma_cross", params: baseSpec.params, config: baseSpec.config, candles: baseSpec.candles },
    res.fingerprint,
  );
  assert.equal(check.ok, true);
});