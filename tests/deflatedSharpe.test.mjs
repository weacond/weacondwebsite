// tests/deflatedSharpe.test.mjs — Deflated Sharpe Ratio 引擎测试
import { test } from "node:test";
import assert from "node:assert/strict";
import { probit, dsrVerdict, deflatedSharpeSummary } from "../lib/deflatedSharpe.js";
import { normalCdf } from "../lib/winProbability.js";

// 确定性伪随机（mulberry32）——测试可重复，不依赖 RNG 全局状态
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// Box–Muller 正态
function normalReturns(seed, n, mu = 0, sigma = 1) {
  const rnd = mulberry32(seed);
  const out = [];
  for (let i = 0; i < n; i++) {
    const u1 = Math.max(rnd(), 1e-12), u2 = rnd();
    out.push(mu + sigma * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2));
  }
  return out;
}

test("probit：与 normalCdf 互逆（Φ⁻¹(Φ(x))≈x，双侧尾）", () => {
  for (const x of [-3, -1.5, -0.5, 0, 0.5, 1.5, 3]) {
    const back = probit(normalCdf(x));
    assert.ok(Math.abs(back - x) < 1e-9, `probit(Φ(${x}))=${back} 应≈${x}`);
  }
  // 已知锚点：Φ⁻¹(0.975)≈1.959964，Φ⁻¹(0.95)≈1.644854。
  // 容差 2e-6：Halley 精化复用 normalCdf（erf A&S 7.1.26 近似，~1.5e-7），
  // 精度上限即来自它——对 DSR 无实质影响（见 monotonic/calibration 测试锁定）。
  assert.ok(Math.abs(probit(0.975) - 1.959963985) < 2e-6);
  assert.ok(Math.abs(probit(0.95) - 1.644853627) < 2e-6);
  // 非法输入 → NaN（不抛）
  for (const bad of [0, 1, -0.1, 1.1, NaN, Infinity, undefined, null]) {
    assert.ok(Number.isNaN(probit(bad)), `probit(${String(bad)}) 应 NaN`);
  }
});

test("dsrVerdict：分档边界与 unknown", () => {
  assert.equal(dsrVerdict(0.95), "significant");
  assert.equal(dsrVerdict(0.9499), "marginal");
  assert.equal(dsrVerdict(0.8), "marginal");
  assert.equal(dsrVerdict(0.7999), "weak");
  assert.equal(dsrVerdict(0.5), "weak");
  assert.equal(dsrVerdict(0.4999), "insignificant");
  assert.equal(dsrVerdict(NaN), "unknown");
});

test("N=1 退化：srStar=0，DSR=PSR(SR>0)=Φ(SR/σ)", () => {
  const returns = normalReturns(42, 200, 0.001, 0.01);
  const r = deflatedSharpeSummary({ returns, nTrials: 1 });
  assert.equal(r.valid, true);
  assert.equal(r.srStar, 0);
  assert.ok(Math.abs(r.dsr - r.psr0) < 1e-12, "N=1 时 DSR 应恰等于 PSR(SR>0)");
  assert.ok(r.dsr > 0.9, "正漂移 200 期 → 高显著性");
  assert.equal(r.verdict, "significant");
});

test("选择偏差方向性：同收益下 N 越大 → hurdle 越高 → DSR 单调不增", () => {
  const returns = normalReturns(7, 120, 0.0005, 0.01); // 弱正漂移，对 N 敏感
  let prev = Infinity;
  for (const nTrials of [1, 10, 100, 1000, 100000]) {
    const r = deflatedSharpeSummary({ returns, nTrials });
    assert.ok(r.dsr <= prev + 1e-12, `N=${nTrials} DSR=${r.dsr} 应 ≤ 前值 ${prev}`);
    prev = r.dsr;
  }
  // hurdle 单调递增
  let prevStar = -Infinity;
  for (const nTrials of [2, 10, 100, 1000, 100000]) {
    const r = deflatedSharpeSummary({ returns, nTrials });
    assert.ok(r.srStar > prevStar, `N=${nTrials} srStar=${r.srStar} 应 > ${prevStar}`);
    prevStar = r.srStar;
  }
});

test("零技能模拟校准：N=25、零漂移 → DSR 中位数不因『挑最好』系统性虚高", () => {
  // 蒙特卡洛：200 个零技能序列，各算一次 DSR——若引擎正确校正 selection bias，
  // 中位 DSR 应接近 0.5 或更低（绝不整体漂到 0.9+）。
  const mid = [];
  for (let s = 0; s < 200; s++) {
    const r = deflatedSharpeSummary({ returns: normalReturns(s + 1, 120, 0, 0.01), nTrials: 25 });
    assert.equal(r.valid, true);
    mid.push(r.dsr);
  }
  mid.sort((a, b) => a - b);
  const median = mid[100];
  assert.ok(median <= 0.62, `零技能中位 DSR=${median} 不应系统性偏高`);
});

test("graceful：非法输入永不抛、永不 NaN，valid:false 带 reason", () => {
  for (const bad of [undefined, null, {}, { returns: [] }, { returns: [1] }, { returns: [1, 2] }, { returns: [1, 2, 3] }]) {
    const r = deflatedSharpeSummary(bad);
    assert.equal(r.valid, false, `${JSON.stringify(bad)} 应 valid:false`);
    assert.ok(typeof r.reason === "string" && r.reason.length > 0);
    assert.ok(Array.isArray(r.assumptions) && r.assumptions.length >= 4);
    assert.equal(r.notAdvice, true);
  }
  // 全常数 → 零方差
  const flat = deflatedSharpeSummary({ returns: [0.01, 0.01, 0.01, 0.01, 0.01] });
  assert.equal(flat.valid, false);
  assert.match(flat.reason, /zero variance/);
  // NaN/非数混入 → 过滤后仍可算
  const withJunk = deflatedSharpeSummary({ returns: [0.01, NaN, "x", undefined, 0.02, 0.01, 0.015, 0.005, -0.01, 0.02, 0.011, 0.009], nTrials: 5 });
  assert.equal(withJunk.valid, true);
  assert.equal(withJunk.n, 9);
  for (const v of [withJunk.sr, withJunk.srStar, withJunk.sigmaSR, withJunk.dsr, withJunk.psr0, withJunk.haircut, withJunk.skew, withJunk.kurt]) {
    assert.ok(Number.isFinite(v), "输出全部有限");
  }
  assert.ok(withJunk.dsr >= 0 && withJunk.dsr <= 1, "DSR ∈ [0,1]");
  // nTrials 守卫：0/负数/NaN → 钳到 1；超大 → 不塌缩、仍有限
  const base = { returns: normalReturns(3, 60, 0.001, 0.01) };
  assert.equal(deflatedSharpeSummary({ ...base, nTrials: 0 }).nTrials, 1);
  assert.equal(deflatedSharpeSummary({ ...base, nTrials: -50 }).nTrials, 1);
  assert.equal(deflatedSharpeSummary({ ...base, nTrials: NaN }).nTrials, 1);
  const huge = deflatedSharpeSummary({ ...base, nTrials: 1e30 });
  assert.ok(Number.isFinite(huge.dsr) && huge.dsr <= 1);
});

test("假设清单披露 + 纯函数性（不改动入参）", () => {
  const returns = normalReturns(11, 80, 0.0008, 0.01);
  const frozen = returns.slice();
  const r = deflatedSharpeSummary({ returns, nTrials: 50 });
  assert.deepEqual(returns, frozen, "入参数组不得被改动");
  assert.ok(r.assumptions.length >= 4);
  assert.ok(r.assumptions.some((a) => a.includes("50")), "假设应披露当前 N");
  assert.ok(r.assumptions.some((a) => a.includes("选择偏差")));
  assert.equal(r.notAdvice, true);
});

test("公式骨架复算：SR/σ̂/DSR 与手算一致（N=1）", () => {
  const returns = normalReturns(23, 150, 0.0007, 0.01);
  const r = deflatedSharpeSummary({ returns, nTrials: 1 });
  const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
  let ss = 0;
  for (const x of returns) ss += (x - mean) * (x - mean);
  const std = Math.sqrt(ss / (returns.length - 1));
  const sr = mean / std;
  // Lo(2002) σ̂（用引擎输出的 skew/kurt，验证公式接线）
  const denom = 1 - r.skew * sr + ((r.kurt - 1) / 4) * sr * sr;
  const sigma = Math.sqrt(denom / (returns.length - 1));
  assert.ok(Math.abs(r.sigmaSR - sigma) < 1e-12, "σ̂ 接线");
  assert.ok(Math.abs(r.sr - sr) < 1e-12, "SR 口径");
  const expect = normalCdf(sr / sigma);
  assert.ok(Math.abs(r.dsr - expect) < 1e-9, `DSR=${r.dsr} 应≈复算 ${expect}`);
});