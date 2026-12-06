// tests/smallCapValue.test.mjs — 「小众股价值框架」引擎单测（lib/smallCapValue.js，纯函数）
//
// 蓝图（2026-12）：「旁边有单独的框架，让用户计算小众的股票价值（收费制）」。
// 引擎契约（继承 fairValue/winProbability 的反幻觉范式）：
//   - 无输入/缺核心输入 → { valid:false }，绝不 NaN、绝不抛、绝不编造目标价；
//   - 三类折扣（流动性/覆盖度/倍数）只吃「安全边际」不动价值锚；
//   - gate:false 时折扣全关（adjusted===base、conservative===fairValue）；
//   - 评分校准回归：正常便宜股 score100 不得膨胀到 99（2026-12 校准修复锁定）；
//   - 数据缺失 → dataQuality 降级 + 显式 qualityFlags（透明，不硬算）。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  num,
  illiquidityDiscount,
  coverageDiscount,
  multipleSanity,
  smallCapValueSummary,
  SMALLCAP_PRESETS,
  STORAGE_KEY,
} from "../lib/smallCapValue.js";
import smallCapDefault from "../lib/smallCapValue.js";

const HIDDEN = SMALLCAP_PRESETS.hiddenGem;

// ── 1) num 归一 ──
test("num: null/undefined/空串/非数 → 0；数字串 → 数；Infinity/NaN → 0", () => {
  assert.equal(num(null), 0);
  assert.equal(num(undefined), 0);
  assert.equal(num(""), 0);
  assert.equal(num("abc"), 0);
  assert.equal(num(NaN), 0);
  assert.equal(num(Infinity), 0);
  assert.equal(num("-Infinity"), 0);
  assert.equal(num("3.5"), 3.5);
  assert.equal(num(12), 12);
  assert.equal(num(0), 0);
});

// ── 2) 流动性折扣分档（边界值锁定）──
test("illiquidityDiscount: 五档边界 + 0/负数/缺失按极重", () => {
  assert.equal(illiquidityDiscount(60e6).tier, "none");
  assert.equal(illiquidityDiscount(50e6).discount, 0); // 边界：≥50M 无折扣
  assert.equal(illiquidityDiscount(49.9e6).tier, "light");
  assert.equal(illiquidityDiscount(10e6).discount, 0.02); // 边界
  assert.equal(illiquidityDiscount(9.9e6).tier, "moderate");
  assert.equal(illiquidityDiscount(2e6).discount, 0.05);
  assert.equal(illiquidityDiscount(1.9e6).tier, "heavy");
  assert.equal(illiquidityDiscount(0.5e6).discount, 0.1);
  assert.equal(illiquidityDiscount(0.4e6).tier, "extreme");
  assert.equal(illiquidityDiscount(0).discount, 0.15); // 缺失=保守极重
  assert.equal(illiquidityDiscount(-5e6).tier, "moderate"); // 取绝对值
  assert.ok(illiquidityDiscount(undefined).note.length > 0);
});

// ── 3) 覆盖度折扣分档 ──
test("coverageDiscount: 0/1/2/5/10 分档 + 负数钳 0 + 小数向下取整", () => {
  assert.equal(coverageDiscount(10).discount, 0);
  assert.equal(coverageDiscount(9).tier, "light");
  assert.equal(coverageDiscount(5).discount, 0.02);
  assert.equal(coverageDiscount(4).tier, "moderate");
  assert.equal(coverageDiscount(2).discount, 0.05);
  assert.equal(coverageDiscount(1).discount, 0.08);
  assert.equal(coverageDiscount(0).discount, 0.12); // 零覆盖极重
  assert.equal(coverageDiscount(-3).discount, 0.12); // 负数钳 0
  assert.equal(coverageDiscount(2.7).tier, "moderate"); // floor → 2
});

// ── 4) 倍数可信度 ──
test("multipleSanity: [8,40] ok；<8 low；>40 high；缺失 unknown；discount 恒 0（不硬折价值）", () => {
  assert.equal(multipleSanity(15).sanity, "ok");
  assert.equal(multipleSanity(8).sanity, "ok"); // 边界含
  assert.equal(multipleSanity(40).sanity, "ok");
  assert.equal(multipleSanity(7.9).sanity, "low");
  assert.equal(multipleSanity(40.1).sanity, "high");
  assert.equal(multipleSanity(0).sanity, "unknown");
  assert.equal(multipleSanity(-5).sanity, "unknown");
  for (const pe of [0, 5, 50, undefined]) assert.equal(multipleSanity(pe).discount, 0);
});

// ── 5) 无效输入 → valid:false（绝不硬算）──
// ── 6) 有效路径：字段齐备、有限、胜率域 ──
test("smallCapValueSummary(hiddenGem): 全字段有限 + win 域 [0,1] + band 合法 + 假设/警示齐备", () => {
  const r = smallCapValueSummary(HIDDEN);
  assert.equal(r.valid, true);
  for (const k of ["fairValue", "conservativeValue", "baseMarginOfSafety", "adjustedMarginOfSafety", "upside", "score100"]) {
    assert.ok(Number.isFinite(r[k]), `${k} 应有限：${r[k]}`);
  }
  assert.ok(r.fairValue > 0);
  assert.ok(["deep", "cheap", "fair", "overvalued", "na"].includes(r.band));
  assert.ok(r.win.probOfProfit >= 0 && r.win.probOfProfit <= 1);
  const [lo, hi] = r.win.confidenceBand;
  assert.ok(lo >= 0 && hi <= 1 && lo <= hi);
  assert.equal(r.fatTailWarning, true);
  assert.equal(r.notAdvice, true);
  assert.ok(r.assumptions.length >= 4 && r.assumptions.every((a) => typeof a === "string" && a.length > 0));
  assert.equal(r.score100, Math.round(r.score100)); // 整数
  assert.ok(r.score100 >= 0 && r.score100 <= 100);
});

// ── 7) 校准回归：评分不得膨胀（2026-12 修复锁定）──
test("校准: hiddenGem score100 < 99（不再膨胀）；hiddenGem > overhyped；三预置全有效", () => {
  const gem = smallCapValueSummary(HIDDEN);
  const hyp = smallCapValueSummary(SMALLCAP_PRESETS.overhyped);
  const neg = smallCapValueSummary(SMALLCAP_PRESETS.neglected);
  assert.ok(gem.score100 < 99, `hiddenGem 评分膨胀回潮：${gem.score100}`);
  assert.ok(gem.score100 > hyp.score100, "隐藏价值应高于炒作高价");
  for (const r of [gem, hyp, neg]) {
    assert.equal(r.valid, true);
    assert.ok(Number.isFinite(r.score100) && r.score100 >= 0 && r.score100 <= 100);
  }
});

// ── 8) gate:false → 折扣全关 ──
test("gate:false: totalDiscount=0、adjusted===base、conservative===fairValue", () => {
  const r = smallCapValueSummary({ ...HIDDEN, gate: false });
  assert.equal(r.adjustments.gateOn, false);
  assert.equal(r.adjustments.totalDiscount, 0);
  assert.equal(r.adjustedMarginOfSafety, r.baseMarginOfSafety);
  assert.equal(r.conservativeValue, r.fairValue);
});

// ── 9) gate 开启（默认）→ 折扣吃边际不吃价值 ──
test("gate 默认开: 有折扣时 adjusted < base；fairValue 不受折扣影响", () => {
  const on = smallCapValueSummary(HIDDEN);
  const off = smallCapValueSummary({ ...HIDDEN, gate: false });
  assert.equal(on.adjustments.gateOn, true);
  assert.ok(on.adjustments.totalDiscount > 0);
  assert.ok(on.adjustedMarginOfSafety < on.baseMarginOfSafety);
  assert.equal(on.fairValue, off.fairValue); // 价值锚不变
  assert.ok(on.conservativeValue < off.conservativeValue); // 保守价值被折
});

// ── 10) 单调性：覆盖越多 → 调整后边际越高 ──
test("单调性: analystCount 0 → 10，adjustedMos 上升（其余输入相同）", () => {
  const base = { price: 10, eps: 1, targetPE: 12, avgDailyVolumeUsd: 5e6 };
  const zero = smallCapValueSummary({ ...base, analystCount: 0 });
  const ten = smallCapValueSummary({ ...base, analystCount: 10 });
  assert.ok(ten.adjustedMarginOfSafety > zero.adjustedMarginOfSafety);
  assert.ok(ten.adjustments.totalDiscount < zero.adjustments.totalDiscount);
});

// ── 11) dataQuality 分级 + 显式 flags（缺失透明降级）──
test("dataQuality: 齐备=high；缺 1-2 项=medium+flags；缺 3 项=low", () => {
  const full = smallCapValueSummary({ price: 10, eps: 1, targetPE: 12, avgDailyVolumeUsd: 5e6, analystCount: 3 });
  assert.equal(full.dataQuality, "high");
  assert.deepEqual(full.qualityFlags, []);

  const mid = smallCapValueSummary({ price: 10, eps: 1, targetPE: 12, avgDailyVolumeUsd: 5e6 }); // 缺覆盖
  assert.equal(mid.dataQuality, "medium");
  assert.equal(mid.qualityFlags.length, 1);

  const low = smallCapValueSummary({ price: 10, eps: 1 }); // 缺流动性+覆盖+PE
  assert.equal(low.dataQuality, "low");
  assert.ok(low.qualityFlags.length >= 3);
  assert.ok(low.qualityFlags.every((f) => typeof f === "string" && f.length > 0));
});

// ── 12) 垃圾输入永不抛、永不 NaN ──
test("graceful: 垃圾/NaN/Infinity/字符串输入 → 不抛且输出全有限或 valid:false", () => {
  const junk = [
    { price: "abc", eps: "def" },
    { price: NaN, eps: NaN, targetPE: NaN, avgDailyVolumeUsd: NaN, analystCount: NaN, sigmaPer: NaN, horizon: NaN },
    { price: Infinity, eps: Infinity },
    { price: "12", eps: "1.6", targetPE: "12", avgDailyVolumeUsd: "3e6", analystCount: "1" },
  ];
  for (const j of junk) {
    let r;
    assert.doesNotThrow(() => { r = smallCapValueSummary(j); });
    if (r.valid) {
      for (const k of ["fairValue", "conservativeValue", "adjustedMarginOfSafety", "score100", "upside"]) {
        assert.ok(Number.isFinite(r[k]), `${k} NaN 回潮：${JSON.stringify(j)}`);
      }
      assert.ok(r.win.probOfProfit >= 0 && r.win.probOfProfit <= 1);
    } else {
      assert.equal(r.valid, false);
    }
  }
});

// ── 13) adjustments 结构契约 ──
test("adjustments: {liquidity,coverage,multiple,totalDiscount,gateOn} 结构齐备", () => {
  const r = smallCapValueSummary(HIDDEN);
  const a = r.adjustments;
  assert.ok(a.liquidity && typeof a.liquidity.discount === "number" && a.liquidity.tier && a.liquidity.note);
  assert.ok(a.coverage && typeof a.coverage.discount === "number" && a.coverage.tier);
  assert.ok(a.multiple && ["ok", "low", "high", "unknown"].includes(a.multiple.sanity));
  assert.equal(typeof a.totalDiscount, "number");
  assert.equal(typeof a.gateOn, "boolean");
  assert.ok(a.totalDiscount >= 0 && a.totalDiscount <= 1);
});

// ── 14) 导出契约 ──
test("导出: STORAGE_KEY 命名空间 + default === smallCapValueSummary", () => {
  assert.equal(STORAGE_KEY, "weacond:smallCapValue:v1");
  assert.equal(smallCapDefault, smallCapValueSummary);
});
test("smallCapValueSummary: 缺 price/eps/零/负/垃圾 → valid:false + notAdvice + assumptions", () => {
  for (const bad of [
    {},
    { price: 0, eps: 1 },
    { price: 10, eps: 0 },
    { price: -10, eps: 1 },
    { price: 10, eps: -1 },
    { price: "abc", eps: null },
    { price: NaN, eps: Infinity },
  ]) {
    const r = smallCapValueSummary(bad);
    assert.equal(r.valid, false, JSON.stringify(bad));
    assert.equal(r.notAdvice, true);
    assert.ok(Array.isArray(r.assumptions) && r.assumptions.length >= 1);
  }
});