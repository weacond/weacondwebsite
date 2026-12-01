// tests/varRisk.guard.test.mjs — VaR/CVaR + 风险预算的「理论不变量」回归守卫
//
// 背景（金融计算维度延伸）：lib/var.js（VaR/ES，含 A&S 7.1.25 erf 近似 + 二分法逆 CDF）与
// lib/riskBudget.js（VaR 仓位规模）是交易/风控站的核心模块，但无专属守卫锁其【理论不变量】。
// 若未来有人改坏 erf 多项式、二分方向、或 ES 公式（如把 α=1−c 写成 c），VaR 会静默失真，
// 给用户危险的仓位建议，而 build 与既有行为测试未必覆盖这些理论性质。本守卫锁死核心不变量。
//
// 锁的不只是边界，更是【数学正确性】：
//   ① stdNormalCdf(0)=0.5 精确对称；单调递增。
//   ② stdNormalQuantile 是 CDF 的左逆：Φ⁻¹(c) 满足 CDF(Φ⁻¹(c))≈c；常见 z 值(0.95→1.645, 0.99→2.326)。
//   ③ parametricVar 非法输入(σ≤0 / c∉(0,1) / h≤0)→ null；**ES(CVaR) ≥ VaR**（理论核心性质）。
//   ④ VaR 关于置信度单调递增（c↑ → VaR↑，σ>0, μ=0）。
//   ⑤ historicalVar 点数<10 / c 越界 → valid:false；ES ≥ VaR。
//   ⑥ riskBudget 各除零特判 → 0；band 分级全覆盖。
//   ⑦ 反例自检。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  stdNormalCdf,
  stdNormalQuantile,
  parametricVar,
  historicalVar,
  varBand,
  varSummary,
} from "../lib/var.js";
import {
  riskAmount,
  maxUnits,
  positionPct,
  perStrategyRisk,
  riskBudgetBand,
} from "../lib/riskBudget.js";

// ① 高斯 CDF 的对称性与单调性
test("stdNormalCdf：x=0 精确 0.5（对称）；单调递增", () => {
  assert.ok(Math.abs(stdNormalCdf(0) - 0.5) < 1e-9, "Φ(0) 必精确 0.5");
  assert.ok(stdNormalCdf(-3) < stdNormalCdf(0), "左尾 < 中点");
  assert.ok(stdNormalCdf(3) > stdNormalCdf(0), "右尾 > 中点");
  assert.ok(stdNormalCdf(-3) + stdNormalCdf(3) - 1 < 1e-6 && stdNormalCdf(-3) + stdNormalCdf(3) - 1 > -1e-6, "对称 Φ(−x)+Φ(x)=1");
});

// ② 逆 CDF 是 CDF 的左逆；常见 z 值
test("stdNormalQuantile：Φ(Φ⁻¹(c))≈c（左逆）；0.95→1.645、0.99→2.326", () => {
  for (const c of [0.05, 0.1, 0.5, 0.9, 0.95, 0.99]) {
    const z = stdNormalQuantile(c);
    assert.ok(Math.abs(stdNormalCdf(z) - c) < 1e-3, `c=${c}: Φ(Φ⁻¹(c))≈c`);
  }
  assert.ok(Math.abs(stdNormalQuantile(0.95) - 1.645) < 1e-2, "95% z≈1.645");
  assert.ok(Math.abs(stdNormalQuantile(0.99) - 2.326) < 1e-2, "99% z≈2.326");
  assert.equal(stdNormalQuantile(0), -Infinity, "p≤0 → −∞");
  assert.equal(stdNormalQuantile(1), Infinity, "p≥1 → +∞");
});

// ③ parametricVar 非法输入归一 + **ES ≥ VaR**（CVaR 理论核心性质）
test("parametricVar：非法输入→null；ES(CVaR) 恒 ≥ VaR（σ>0 时）", () => {
  assert.equal(parametricVar({ sigma: 0, confidence: 0.95 }), null, "σ≤0 → null");
  assert.equal(parametricVar({ sigma: 0.2, confidence: 0 }), null, "c≤0 → null");
  assert.equal(parametricVar({ sigma: 0.2, confidence: 1 }), null, "c≥1 → null");
  assert.equal(parametricVar({ sigma: 0.2, horizonDays: 0 }), null, "h≤0 → null");
  // ES ≥ VaR 在多种置信度/σ 下成立
  for (const c of [0.9, 0.95, 0.99]) {
    for (const s of [0.05, 0.2, 0.5]) {
      const r = parametricVar({ mu: 0, sigma: s, horizonDays: 1, confidence: c });
      assert.ok(r.valid, `c=${c} σ=${s} 应合法`);
      assert.ok(r.esPct >= r.varPct - 1e-9, `c=${c} σ=${s}: ES 必 ≥ VaR`);
    }
  }
});

// ④ VaR 关于置信度单调递增（μ=0, σ>0）
test("parametricVar：置信度↑ → VaR↑（单调）", () => {
  const lows = [0.9, 0.95, 0.975, 0.99];
  const vars = lows.map((c) => parametricVar({ mu: 0, sigma: 0.2, horizonDays: 1, confidence: c }).varPct);
  for (let i = 1; i < vars.length; i++) {
    assert.ok(vars[i] > vars[i - 1], `VaR 随置信度递增（${lows[i - 1]}→${lows[i]}）`);
  }
});

// ⑤ historicalVar 点数/置信度边界 + ES ≥ VaR
test("historicalVar：点数<10 或 c 越界 → valid:false；ES ≥ VaR", () => {
  assert.equal(historicalVar([0.01, 0.02], 0.95).valid, false, "点数<10 → 非法");
  assert.equal(historicalVar(new Array(50).fill(0.001), 1).valid, false, "c=1 越界(c∉(0,1)) → 非法");
  assert.equal(historicalVar(new Array(50).fill(0.001), 0).valid, false, "c=0 越界 → 非法");
  assert.equal(historicalVar(new Array(50).fill(0.001), 0.5).valid, true, "c=0.5(中位数)在(0,1)内 → 合法");
  const series = Array.from({ length: 100 }, (_, i) => (i % 5 === 0 ? -0.03 : 0.005));
  const r = historicalVar(series, 0.95);
  assert.ok(r.valid, "100 点 95% 应合法");
  assert.ok(r.esPct >= r.varPct - 1e-9, "历史 ES ≥ VaR");
});

// ⑥ riskBudget 除零特判 → 0 + band 分级全覆盖
test("riskBudget：各除零特判→0；band 分级全覆盖", () => {
  assert.equal(maxUnits(1000, 0), 0, "每单位风险≤0 → 0");
  assert.equal(maxUnits(1000, NaN), 0, "非有限 → 0");
  assert.equal(positionPct(500, 0), 0, "账户=0 → 0（防除零）");
  assert.equal(perStrategyRisk(100, 0), 0, "策略数≤0 → 0");
  assert.equal(riskAmount(100000, 0), 0, "风险比例≤0 → 0");
  // 分级全覆盖
  assert.equal(riskBudgetBand(0), "zero");
  assert.equal(riskBudgetBand(NaN), "invalid");
  assert.equal(riskBudgetBand(0.005), "conservative");
  assert.equal(riskBudgetBand(0.01), "moderate");
  assert.equal(riskBudgetBand(0.02), "aggressive");
  assert.equal(riskBudgetBand(0.05), "over-leveraged");
  // 综合视图：非法（riskPct≤0）→ valid:false
  assert.equal(varSummary({ positionValue: 0, sigma: 0.2 }).valid, false, "P≤0 → 非法");
  const good = varSummary({ positionValue: 100000, mu: 0.1, sigma: 0.2, horizonDays: 1, confidence: 0.95 });
  assert.ok(good.valid && good.varLoss > 0, "合法 varSummary 给出正损失");
});

// ⑦ 反例自检
test("守卫有效性：ES<VaR 或 CDF(0)≠0.5 会被断言判违规", () => {
  // 模拟 ES 公式回归（把 α=1−c 误写成 c，ES 会小于 VaR）
  const z = stdNormalQuantile(0.95);
  const c = 0.95;
  const sigmaH = 0.2;
  const buggyEs = (sigmaH * 0.1) / c; // 误用 c 而非 α=0.05 → ES 偏小
  assert.ok(buggyEs < z * sigmaH, "误用 c 替代 α 会让 ES 失真");
  assert.throws(() => {
    assert.ok(buggyEs >= z * sigmaH - 1e-9, "回归的 ES 必须 ≥ VaR，但 bug 让它 < VaR → 守卫必捕获");
  });
  assert.throws(() => assert.ok(Math.abs(stdNormalCdf(0) - 0.51) < 1e-9));
});
