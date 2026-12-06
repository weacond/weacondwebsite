// tests/purgedWalkForward.test.mjs — Purged Walk-Forward 样本外审计引擎测试
import { test } from "node:test";
import assert from "node:assert/strict";
import { cvVerdict, purgedWalkForward } from "../lib/purgedWalkForward.js";

// 确定性构造器（无 RNG）：pattern 为数组则循环铺开；为函数则逐点调用
function make(n, pattern) {
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push(typeof pattern === "function" ? pattern(i) : pattern[i % pattern.length]);
  }
  return out;
}

test("cvVerdict：四档阈值边界（fragile/consistent/degrading/mixed）", () => {
  assert.equal(cvVerdict({ issMean: 0.01, oosMean: 0.01, positiveRatio: 0.4999 }), "fragile");
  assert.equal(cvVerdict({ issMean: 0.01, oosMean: 0.006, positiveRatio: 0.6 }), "consistent");
  assert.equal(cvVerdict({ issMean: 0.01, oosMean: 0.0049, positiveRatio: 0.6 }), "degrading"); // OOS < 半 IS
  assert.equal(cvVerdict({ issMean: 0.01, oosMean: 0.006, positiveRatio: 0.55 }), "mixed"); // 正段<60% 但≥50%
  assert.equal(cvVerdict({ issMean: -0.01, oosMean: 0.001, positiveRatio: 0.8 }), "mixed"); // IS≤0 无衰减语义
  assert.equal(cvVerdict({ issMean: NaN, oosMean: 0.01, positiveRatio: 1 }), "mixed");
});

test("结构：purge=embargo=0 时全序列不重不漏覆盖（含末段吃余数）", () => {
  const returns = make(62, [0.01, -0.002, 0.005]); // 62 不能被 5 整除 → 末段吃余数
  const r = purgedWalkForward({ returns, folds: 5 });
  assert.equal(r.valid, true);
  const totalN = r.perFold.reduce((a, f) => a + f.n, 0);
  assert.equal(totalN, 62, "各折点数之和=全序列");
  for (let i = 1; i < r.perFold.length; i++) {
    assert.equal(r.perFold[i].start, r.perFold[i - 1].end, "折间连续无缝隙/重叠");
  }
  assert.equal(r.perFold[r.perFold.length - 1].end, 62, "末段覆盖到序列尾");
  assert.ok(r.perFold[r.perFold.length - 1].n > r.perFold[0].n, "末段应更宽（吃掉余数）");
});

test("purge 真生效：折头异常值被剔除 → OOS 均值下降", () => {
  // 每折(宽20)头 2 个位置放巨大正值；purge=2 应把它们剔出统计
  const returns = make(60, (i) => 0);
  for (let f = 0; f < 3; f++) { returns[f * 20] = 0.5; returns[f * 20 + 1] = 0.5; }
  for (let i = 0; i < 60; i++) if (returns[i] === 0) returns[i] = 0.001;
  const noPurge = purgedWalkForward({ returns, folds: 3, purge: 0, embargo: 0 });
  const purged = purgedWalkForward({ returns, folds: 3, purge: 2, embargo: 0 });
  assert.equal(noPurge.valid, true);
  assert.equal(purged.valid, true);
  assert.ok(purged.oos.mean < noPurge.oos.mean, "purge=2 剔除折头异常值后均值应更低");
  assert.equal(purged.perFold[0].start, 2, "折起点应右移 purge");
  // embargo 对称：折尾异常值被剔除
  const returns2 = make(60, () => 0.001);
  for (let f = 0; f < 3; f++) { returns2[f * 20 + 18] = 0.5; returns2[f * 20 + 19] = 0.5; }
  const eOff = purgedWalkForward({ returns: returns2, folds: 3, purge: 0, embargo: 0 });
  const eOn = purgedWalkForward({ returns: returns2, folds: 3, purge: 0, embargo: 2 });
  assert.ok(eOn.oos.mean < eOff.oos.mean, "embargo=2 剔除折尾异常值后均值应更低");
  assert.equal(eOn.perFold[0].end, 18, "折终点应左移 embargo");
});

test("稳定性方向性：全正段→consistent；负段占多→fragile", () => {
  const good = purgedWalkForward({ returns: make(100, [0.01, 0.004, -0.002, 0.006]), folds: 5 });
  assert.equal(good.valid, true);
  assert.equal(good.positiveRatio, 1, "全段均正");
  assert.equal(good.verdict, "consistent");
  // 4 折中 3 折均值为负（大负值集中在后 3 段）→ ratio 0.25 → fragile
  const bad = make(80, () => 0.001);
  for (let i = 20; i < 80; i++) bad[i] = -0.02;
  const fragile = purgedWalkForward({ returns: bad, folds: 4 });
  assert.equal(fragile.positiveFolds, 1);
  assert.equal(fragile.verdict, "fragile");
});

test("IS/OOS 对照与 decay 语义（无防护带时 OOS≡IS）", () => {
  const returns = make(120, [0.008, 0.002, -0.001, 0.004]);
  const r = purgedWalkForward({ returns, folds: 4 });
  assert.equal(r.is.n, 120);
  assert.ok(r.oos.n <= r.is.n && r.oos.n > 0);
  assert.ok(Number.isFinite(r.decay.meanDrop) && Number.isFinite(r.decay.sharpeDrop));
  assert.ok(Math.abs(r.decay.meanDrop) < 1e-9, "无防护带时 OOS 均值=IS 均值（浮点容差）");
});

test("graceful：非法输入永不抛、永不 NaN，valid:false 带 reason", () => {
  for (const bad of [undefined, null, {}, { returns: [] }, { returns: [1] }, { returns: [1, 2, 3] }, { returns: [1, 2, 3, 4, 5, 6, 7, 8], folds: 9 }]) {
    const r = purgedWalkForward(bad);
    assert.equal(r.valid, false, `${JSON.stringify(bad)} 应 valid:false`);
    assert.ok(typeof r.reason === "string" && r.reason.length > 0);
    assert.ok(Array.isArray(r.assumptions) && r.assumptions.length >= 3);
    assert.equal(r.notAdvice, true);
  }
  // 防护带过宽 → 拒绝硬算
  const wide = purgedWalkForward({ returns: make(60, () => 0.001), folds: 3, purge: 8, embargo: 8 });
  assert.equal(wide.valid, false);
  assert.match(wide.reason, /guards too wide/);
  // NaN/非数混入 → 过滤后仍可算（37 个有限点、4 折 → 折宽 9 ≥ minFold 5）
  const junkBase = make(40, [0.01, 0.005, -0.002, 0.008]);
  junkBase[3] = NaN; junkBase[17] = "x"; junkBase[30] = undefined;
  const withJunk = purgedWalkForward({ returns: junkBase, folds: 4 });
  assert.equal(withJunk.valid, true);
  assert.equal(withJunk.n, 37, "3 个非有限值应被过滤");
  for (const v of [withJunk.oos.mean, withJunk.oos.sharpe, withJunk.is.mean, withJunk.positiveRatio, withJunk.decay.meanDrop]) {
    assert.ok(Number.isFinite(v), "输出全部有限");
  }
  // 参数钳制：folds 0/负/NaN → 默认5或钳到 [2,20]；purge/embargo 负 → 0
  const base = { returns: make(100, [0.01, -0.002]) };
  assert.equal(purgedWalkForward({ ...base, folds: 0 }).folds, 2); // 0 → 钳到下限 2（默认 5 仅 NaN 时）
  assert.equal(purgedWalkForward({ ...base, folds: -3 }).folds, 2);
  assert.equal(purgedWalkForward({ ...base, folds: 99 }).folds, 20);
  assert.equal(purgedWalkForward({ ...base, folds: NaN }).folds, 5);
  assert.equal(purgedWalkForward({ ...base, folds: "7" }).folds, 7); // 数字串可用
  assert.equal(purgedWalkForward({ ...base, purge: -5, embargo: -1 }).purge, 0);
  assert.equal(purgedWalkForward({ ...base, purge: -5, embargo: -1 }).embargo, 0);
});

test("纯函数性：不改动入参 + 假设披露", () => {
  const returns = make(100, [0.01, 0.004, -0.002]);
  const frozen = returns.slice();
  const r = purgedWalkForward({ returns, folds: 5, purge: 1, embargo: 1 });
  assert.deepEqual(returns, frozen, "入参数组不得被改动");
  assert.ok(r.assumptions.length >= 3);
  assert.ok(r.assumptions.some((a) => a.includes("参数")), "假设应披露参数选择泄漏边界");
  assert.ok(r.assumptions.some((a) => a.includes("非投资建议")));
  assert.equal(r.notAdvice, true);
});

test("常数序列（std=0）：不抛、Sharpe 退化 0、hitRate 语义正确", () => {
  const r = purgedWalkForward({ returns: make(50, () => 0.01), folds: 5 });
  assert.equal(r.valid, true);
  assert.equal(r.oos.sharpe, 0, "std=0 → Sharpe 退化 0（明示，不编造）");
  assert.equal(r.oos.hitRate, 1, "全正 → hitRate=1");
  assert.equal(r.verdict, "consistent");
  const flat = purgedWalkForward({ returns: make(50, () => 0), folds: 5 });
  assert.equal(flat.valid, true);
  assert.equal(flat.oos.hitRate, 0, "零收益不计入正段");
});