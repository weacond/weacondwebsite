import { test } from "node:test";
import assert from "node:assert/strict";
import { cspYield, wheelAsymmetry, rollTiming } from "../lib/cspWheel.js";

// ── cspYield：押金/年化/被行权口径 ──
test("§cspWheel{yield} 标准 CSP：押金=strike×100、简单年化、盈亏平衡、折价", () => {
  const y = cspYield({ spot: 100, strike: 90, premium: 3, dte: 30 });
  assert.equal(y.valid, true);
  assert.equal(y.capital, 9000);
  // yieldOnCapital = 300/9000 = 3.33%；annualized = ×365/30 ≈ 40.6%
  assert.ok(Math.abs(y.yieldOnCapital - 1 / 30) < 1e-9);
  assert.ok(Math.abs(y.annualizedReturn - (1 / 30) * (365 / 30)) < 1e-9);
  assert.equal(y.breakeven, 87);
  assert.ok(Math.abs(y.discountToSpot - 0.1) < 1e-9);
  assert.equal(y.notAdvice, true);
  assert.ok(y.assumptions.length >= 4, "假设全披露");
});

test("§cspWheel{yield} 被行权口径：spot>strike 时权利金抵扣浮亏；spot<strike 诚实呈现负缓冲", () => {
  const a = cspYield({ spot: 100, strike: 90, premium: 3, dte: 30 });
  // 被行权：(3 − max(0, 100−90)) / 100 = −0.07（接货浮亏超权利金）
  assert.ok(Math.abs(a.returnIfAssigned - -0.07) < 1e-9);
  const b = cspYield({ spot: 85, strike: 90, premium: 3, dte: 30 });
  // spot 85 < strike 90 → max(0,·)=0 → (3−0)/85 > 0
  assert.ok(b.returnIfAssigned > 0);
});

test("§cspWheel{yield} assignmentProb：iv>0 才有（风险中性 N(−d2)），缺 iv 为 null", () => {
  const withIv = cspYield({ spot: 100, strike: 90, premium: 3, dte: 30, iv: 0.3 });
  assert.ok(withIv.assignmentProb != null && withIv.assignmentProb > 0 && withIv.assignmentProb < 1);
  const noIv = cspYield({ spot: 100, strike: 90, premium: 3, dte: 30 });
  assert.equal(noIv.assignmentProb, null);
  // 深虚值 → 被行权概率低；平值附近 → 高（单调性）
  const deep = cspYield({ spot: 100, strike: 60, premium: 0.5, dte: 30, iv: 0.3 });
  const atm = cspYield({ spot: 100, strike: 99, premium: 2.5, dte: 30, iv: 0.3 });
  assert.ok(deep.assignmentProb < atm.assignmentProb);
});

test("§cspWheel{yield} 输入非法 → {valid:false, reason}，绝不抛/NaN", () => {
  for (const bad of [null, undefined, {}, { spot: 0, strike: 90, premium: 3, dte: 30 },
    { spot: 100, strike: -1, premium: 3, dte: 30 }, { spot: 100, strike: 90, premium: -1, dte: 30 },
    { spot: 100, strike: 90, premium: 3, dte: 0 }, { spot: "x", strike: 90, premium: 3, dte: 30 }]) {
    const r = cspYield(bad);
    assert.equal(r.valid, false);
    assert.ok(typeof r.reason === "string" && r.reason.length > 0);
  }
});

// ── wheelAsymmetry：断裂检测 ──
test("§cspWheel{wheel} call 权利金太薄 → severe 断裂；均衡 → none", () => {
  const broken = wheelAsymmetry({ spot: 100, putPremium: 3, callPremium: 0.8, dte: 30, putStrike: 90, callStrike: 110 });
  assert.equal(broken.valid, true);
  assert.equal(broken.severity, "severe");
  assert.equal(broken.wheelBreaks, true);
  const balanced = wheelAsymmetry({ spot: 100, putPremium: 3, callPremium: 3.67, dte: 30, putStrike: 90, callStrike: 110 });
  // (3.67/110)×(365/30) ≈ (3/90)×(365/30) → ratio ≈ 1.0 → none
  assert.equal(balanced.severity, "none");
  assert.equal(balanced.wheelBreaks, false);
  assert.ok(balanced.balance > 0.9);
});

test("§cspWheel{wheel} ratio 单调性：call 权利金 ↑ → ratio ↑ → severity 改善", () => {
  const base = { spot: 100, putPremium: 3, dte: 30, putStrike: 90, callStrike: 110 };
  let prevRatio = -1;
  for (const cp of [0.5, 1.5, 2.5, 3.0]) {
    const r = wheelAsymmetry({ ...base, callPremium: cp });
    assert.ok(r.ratio > prevRatio, "ratio 随 call 权利金单调增");
    prevRatio = r.ratio;
  }
  assert.ok(wheelAsymmetry({ ...base, callPremium: 3.0 }).balance >= wheelAsymmetry({ ...base, callPremium: 0.5 }).balance);
});

test("§cspWheel{wheel} 输入非法 → {valid:false}；balance 夹在 [0,1]", () => {
  for (const bad of [null, {}, { putPremium: 0, callPremium: 1, dte: 30, spot: 100 },
    { putPremium: 3, callPremium: -1, dte: 30, spot: 100 }, { putPremium: 3, callPremium: 1, dte: 0, spot: 100 }]) {
    assert.equal(wheelAsymmetry(bad).valid, false);
  }
  // 极端不对称 → balance 不越界
  const extreme = wheelAsymmetry({ spot: 100, putPremium: 10, callPremium: 0.01, dte: 30 });
  assert.ok(extreme.balance >= 0 && extreme.balance <= 1);
  assert.equal(extreme.severity, "severe");
});

// ── rollTiming：ARI 家族 ──
test("§cspWheel{roll} 外在价值耗尽 → now；尚足 → hold；中间带 → watch", () => {
  const exhausted = rollTiming({ premium: 3, intrinsic: 2.85, dte: 20, origPremium: 3 }); // remaining 5%
  assert.equal(exhausted.rollWindow, "now");
  assert.equal(exhausted.rollNow, true);
  const hold = rollTiming({ premium: 3, intrinsic: 0, dte: 30, origPremium: 3 }); // remaining 100%
  assert.equal(hold.rollWindow, "hold");
  const watch = rollTiming({ premium: 3, intrinsic: 1.95, dte: 12, origPremium: 3 }); // remaining 35%, dte≤14
  assert.equal(watch.rollWindow, "watch");
});

test("§cspWheel{roll} gamma 风险窗：remaining<25% 且 dte≤10 → now（即使 ≥10%）", () => {
  const gamma = rollTiming({ premium: 3, intrinsic: 2.31, dte: 8, origPremium: 3 }); // remaining 23%
  assert.equal(gamma.rollWindow, "now");
  // 同样 remaining 但 dte 远 → 不触发
  const far = rollTiming({ premium: 3, intrinsic: 2.31, dte: 25, origPremium: 3 });
  assert.notEqual(far.rollWindow, "now");
});

test("§cspWheel{roll} intrinsic 防御 + theta 注入 + 输入非法", () => {
  // intrinsic > premium 的极端数据 → 钳制，extrinsic ≥ 0
  const extreme = rollTiming({ premium: 3, intrinsic: 5, dte: 10 });
  assert.equal(extreme.valid, true);
  assert.ok(extreme.extrinsic >= 0);
  // 注入真实 theta（非线性衰减场景）
  const withTheta = rollTiming({ premium: 3, intrinsic: 0, dte: 30, thetaPerDay: 0.15 });
  assert.ok(Math.abs(withTheta.decayRunwayDays - 20) < 1e-9);
  for (const bad of [null, { premium: -1, dte: 5 }, { premium: 3, intrinsic: -1, dte: 5 }, { premium: 3, dte: 0 }]) {
    assert.equal(rollTiming(bad).valid, false);
  }
});