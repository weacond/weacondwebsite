// tests/financialCalc.guard.test.mjs — 金融计算「数值稳定」回归守卫
//
// 背景（金融计算正确性维度）：风险调整比率（Sharpe/Sortino/Calmar/Tail/Omega）与 CAGR 都有
// 分母，零分母（零波动 / 无下行 / 无回撤 / 下界分位 0 / 无下行金额）是高频真实边界。若未来
// 有人把「分母为 0 时的特判」删掉或改成裸除法，会泄漏 NaN/Infinity 到 UI 与 JSON-LD/仪表盘，
// 而 build 与既有行为测试未必覆盖该边界。本守卫跨全输入域锁定「分母为 0 → 规范化哨兵值
// （null / 0 / 999），绝不 NaN/Infinity」这一不变量，把已达最优态永久锁死。
//
// 约定（与 lib 一致）：比率模块接收「小数」收益（如 0.01 = 1%）；UI 侧经 parseReturns 先把
// 百分文本 ÷100 再传入。故本守卫用小数序列（含边界），不复现「误把百分数当小数」的误用。
//
// 覆盖模块：sharpe / sortino / calmar / tailRatio / omega / cagr / performance。
import { test } from "node:test";
import assert from "node:assert/strict";
import { sharpeSummary, cagr as shCagr, sharpeVerdict } from "../lib/sharpe.js";
import { sortinoSummary, sortinoVerdict } from "../lib/sortino.js";
import { calmarSummary, calmarVerdict } from "../lib/calmar.js";
import { tailRatio, tailVerdict } from "../lib/tailRatio.js";
import { omegaRatio, omegaVerdict } from "../lib/omega.js";
import { tradeScorecard, gradePerformance, scorecardForPreset, TRADE_PRESETS } from "../lib/performance.js";

// —— 不变量①：零分母 → 规范化哨兵（绝不 NaN/Infinity）——
test("Sharpe：零波动 → sharpe=null 且 verdict=infinite（非 NaN/Infinity）", () => {
  const s = sharpeSummary({ returns: [0.01, 0.01, 0.01, 0.01], freq: 12, rf: 0 });
  assert.ok(s.valid, "零波动仍是合法序列");
  assert.equal(s.sharpe, null, "零波动应规范化为 null（→∞）");
  assert.equal(s.verdict, "infinite", "零波动 verdict 应为 infinite");
  assert.ok(!Number.isNaN(s.sharpe), "绝不泄漏 NaN");
});

test("Sortino：全部≥MAR（无下行）→ sortino=null", () => {
  const s = sortinoSummary({ returns: [0.02, 0.03, 0.01, 0.04], freq: 12, mar: 0 });
  assert.ok(s.valid);
  assert.equal(s.sortino, null, "无下行偏差应规范化为 null（→∞）");
  assert.equal(s.verdict, "infinite");
});

test("Calmar：单调上升（无回撤 MDD=0）→ calmar=null", () => {
  const s = calmarSummary({ returns: [0.01, 0.01, 0.01, 0.01], freq: 12, rf: 0 });
  assert.ok(s.valid);
  assert.equal(s.mdd, 0, "单调上升最大回撤为 0");
  assert.equal(s.calmar, null, "无回撤应规范化为 null（→∞）");
  assert.equal(s.calmarRf, null, "净 Calmar 同理会规范化为 null");
});

test("Tail Ratio：下界分位=0 → 0 且 verdict=infinite；全正 → 有限正比率", () => {
  const loZero = tailRatio([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
  assert.equal(loZero, 0, "下界分位恰为 0 → 0（视作 ∞）");
  assert.equal(tailVerdict(0), "infinite", "0 → infinite verdict");
  const allPos = tailRatio([0.01, 0.02, 0.03, 0.05]);
  assert.ok(Number.isFinite(allPos) && allPos > 0, "全正（下界分位为正）→ 有限正比率");
});

test("Omega：无下行金额 → 999 且 verdict=infinite；均无 → 0", () => {
  assert.equal(omegaRatio([0.01, 0.02, 0.03, 0.05], 0), 999, "全上行无下行 → 封顶 999");
  assert.equal(omegaVerdict(999), "infinite");
  assert.equal(omegaRatio([0, 0, 0], 0), 0, "全等于阈值 → 0");
});
// —— 不变量②：非法输入 → valid:false / null（绝不抛、绝不 NaN）——
test("比率汇总：n<2 / freq≤0 / 任一收益≤−100% → valid:false（带 reason）", () => {
  const n1 = sharpeSummary({ returns: [0.01], freq: 12 });
  assert.equal(n1.valid, false);
  assert.match(n1.reason, /at least 2/);
  const f0 = sharpeSummary({ returns: [0.01, 0.02], freq: 0 });
  assert.equal(f0.valid, false);
  const under = sharpeSummary({ returns: [0.01, -1.5], freq: 12 });
  assert.equal(under.valid, false);
  assert.match(under.reason, /-100%/);
  // 同一不变量在 sortino / calmar 上成立
  assert.equal(sortinoSummary({ returns: [0.01], freq: 12 }).valid, false);
  assert.equal(calmarSummary({ returns: [0.01], freq: 12 }).valid, false);
  assert.equal(calmarSummary({ returns: [0.01, -1.5], freq: 12 }).valid, false);
});

test("cagr：years≤0 / start≤0 / end≤0 → null（几何年化对非法几何输入归一）", () => {
  assert.equal(shCagr(100, 100, 0), null, "years≤0 → null");
  assert.equal(shCagr(100, 0, 1), null, "end≤0 → null");
  assert.equal(shCagr(0, 100, 1), null, "start≤0 → null");
  assert.ok(Number.isFinite(shCagr(100, 120, 1)), "合法 cagr 有限");
});

// —— 不变量③：verdict 函数对 null/NaN/Infinity 绝不抛、恒返回定义串 ——
test("五个 verdict 对 null/NaN/Infinity 恒返回字符串（绝不抛、绝不 undefined）", () => {
  const bad = [null, NaN, Infinity, -Infinity, undefined];
  const verds = [sharpeVerdict, sortinoVerdict, calmarVerdict, tailVerdict, omegaVerdict];
  for (const v of verds) {
    for (const x of bad) {
      let out;
      assert.doesNotThrow(() => {
        out = v(x);
      }, `verdict 在 ${JSON.stringify(x)} 上不应抛`);
      assert.equal(typeof out, "string", `verdict(${JSON.stringify(x)}) 应返回字符串`);
      assert.notEqual(out, undefined);
    }
  }
});

// —— 不变量④：正常「小数」输入 → 比率有限（无 NaN/Infinity 泄漏到正常路径）——
test("正常小数序列：Sharpe/Calmar/Tail/Omega 结果有限", () => {
  const r = [0.012, 0.01, 0.008, -0.015, 0.011, 0.013, 0.009, -0.012, 0.014, 0.011];
  const s = sharpeSummary({ returns: r, freq: 12, rf: 0.02 });
  assert.ok(Number.isFinite(s.sharpe), "正常路径 sharpe 有限");
  const c = calmarSummary({ returns: r, freq: 12, rf: 0.02 });
  assert.ok(Number.isFinite(c.calmar), "正常路径 calmar 有限");
  const t = tailRatio(r);
  assert.ok(Number.isFinite(t), "正常路径 tailRatio 有限");
  const o = omegaRatio(r, 0);
  assert.ok(Number.isFinite(o), "正常路径 omega 有限");
});

// —— 不变量⑤：业绩记分卡空/全零不崩，评级恒返回三通道（与 a11yColor 守卫呼应）——
test("tradeScorecard：空→empty；全零→合法且有限；gradePerformance 恒三通道", () => {
  assert.deepEqual(tradeScorecard([]), { n: 0, empty: true }, "空序列 → {n:0, empty:true}");
  const zero = tradeScorecard([0, 0, 0, 0]);
  assert.equal(zero.empty, false);
  assert.ok(Number.isFinite(zero.profitFactor), "全零 profitFactor 有限（不 NaN）");
  assert.ok(Number.isFinite(zero.cagr), "全零 cagr 有限");
  const gEmpty = gradePerformance({ empty: true });
  assert.ok(gEmpty.label && gEmpty.labelEn && gEmpty.color, "空评级三通道齐全");
  const grades = new Set();
  for (const key of Object.keys(TRADE_PRESETS)) {
    const g = gradePerformance(scorecardForPreset(key));
    assert.ok(g.label && g.labelEn && g.color, `预设 ${key} 评级三通道齐全`);
    grades.add(g.grade);
  }
  assert.ok(grades.size >= 2, "预设应覆盖 ≥2 个评级档");
});

// —— 不变量⑥：反例自检（确认本守卫非空转）——
test("守卫有效性：把 null 哨兵换成 NaN 会被「等于 null / 有限」断言判违规", () => {
  // 模拟「零分母未规范化、泄漏 NaN」的回归：NaN 既非 null 也非有限
  const leaked = NaN;
  assert.throws(() => {
    assert.equal(leaked, null); // 守卫期望 null、实得 NaN → 必 fail
  }, "NaN 不等于 null：未规范化的零分母必被守卫捕获");
  assert.equal(Number.isFinite(leaked), false, "NaN 非有限：正常路径有限断言会拒绝它");
});

