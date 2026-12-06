// tests/mcpTools.test.mjs — MCP 工具注册表与 callTool 封装
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TOOLS,
  getTool,
  listToolDefs,
  callTool,
} from "../lib/mcp/tools.js";
import { stdNormalQuantile } from "../lib/var.js";

test("注册 64 个高风险意图工具，公开定义含 inputSchema 且无 run", () => {
  assert.equal(TOOLS.length, 64);
  const names = TOOLS.map((t) => t.name);
  for (const n of [
    "kelly", "atr_stop", "risk_of_ruin", "risk_budget", "drawdown_sizing", "leverage",
    "expectancy", "breakeven", "r_multiple", "margin", "funding_rate", "npv",
    "slippage", "take_profit", "trailing_stop", "annuity", "yield_to_maturity", "option_payoff",
    "fire", "time_weighted_return", "fx_pip", "fx_cross", "interest_parity",
    "rebalance", "beta", "real_after_tax", "real_return", "tax_drag", "prob_return",
    "loan", "ear", "drip",
    "continuous", "leveredEtf", "goalSolver", "inflationGoal", "taxLoss",
    "fairValue", "staking", "lotSize", "avgEntry",
    "barrier", "bond", "var", "realEstate",
    "dcf", "dca", "purchasingPower",
    "calmar", "sortino", "alpha", "infoRatio", "sharpe", "treynor", "omega", "payoff",
    "sterling", "martin", "tailRatio",
    "csp_yield", "wheel_asymmetry", "roll_timing",
    "support_resistance",
    "copilotDiagnose",
  ]) {
    assert.ok(names.includes(n), `缺少工具 ${n}`);
  }
  const defs = listToolDefs();
  assert.equal(defs.length, 64);
  for (const d of defs) {
    assert.ok(d.name && d.title && d.description);
    assert.ok(d.inputSchema && d.inputSchema.type === "object");
    assert.equal("run" in d, false); // 公开定义不含 run
  }
});

test("callTool copilotDiagnose：粘贴持仓 → 确定性诊断 + 前向风险", () => {
  const r = callTool("copilotDiagnose", {
    holdingsText: "AAPL 30 1.3\nMSFT 25 1.1\nGLD 20 0.1",
    marketVol: 0.15,
    seed: 7,
  });
  assert.equal(r.isError, false, "no error");
  assert.ok(r.structuredContent && r.structuredContent.ok, "diagnosis ok");
  assert.equal(r.structuredContent.holdings.length, 3, "3 holdings parsed");
  assert.ok(r.structuredContent.topHolding > 0, "topHolding scalar present");
  assert.ok(r.structuredContent.var95 >= 0, "var95 scalar present");
  assert.match(r.content[0].text, /copilotDiagnose/);
  const r2 = callTool("copilotDiagnose", { holdingsText: "AAPL 30 1.3\nMSFT 25 1.1\nGLD 20 0.1", seed: 7 });
  assert.equal(r.structuredContent.var95, r2.structuredContent.var95, "deterministic (same seed)");
  const bad = callTool("copilotDiagnose", {});
  assert.equal(bad.isError, true, "missing holdingsText → invalid args");
});

test("getTool 取到工具且带 run", () => {
  assert.equal(getTool("kelly").name, "kelly");
  assert.equal(typeof getTool("kelly").run, "function");
  assert.equal(getTool("nope"), undefined);
});

test("callTool kelly 计算正确（f* = p − q/b）", () => {
  const r = callTool("kelly", { winRate: 0.55, odds: 1 });
  assert.equal(r.isError, false);
  assert.ok(Array.isArray(r.content) && r.content[0].type === "text");
  assert.ok(Math.abs(r.structuredContent.fStar - 0.1) < 1e-9); // 0.55 − 0.45/1 = 0.1
});

test("callTool kelly 负期望给出负 f*（不下注信号），仍为成功调用", () => {
  const r = callTool("kelly", { winRate: 0.4, odds: 1 });
  assert.equal(r.isError, false);
  assert.ok(r.structuredContent.fStar <= 0);
});

test("callTool 入参非法（越界/缺字段/未知字段）→ isError", () => {
  assert.equal(callTool("kelly", { winRate: 1.5, odds: 1 }).isError, true); // 越界
  assert.equal(callTool("kelly", { odds: 1 }).isError, true); // 缺 winRate
  assert.equal(callTool("kelly", { winRate: 0.5, odds: 1, bogus: 1 }).isError, true); // 未知字段
  assert.equal(callTool("kelly", { winRate: 0.5, odds: 0 }).isError, true); // exclusiveMinimum
});

test("callTool 未知工具 → unknown_tool", () => {
  const r = callTool("does_not_exist", {});
  assert.equal(r.isError, true);
  assert.equal(r.structuredContent.error, "unknown_tool");
});

test("callTool leverage 复合视图（权益变动与分级）", () => {
  const r = callTool("leverage", { leverage: 10, movePct: 5, side: "long" });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.equityPct, 50); // 5% × 10× = 50%
  assert.equal(r.structuredContent.band, "extreme");
  assert.ok(Math.abs(r.structuredContent.liquidationMovePct - 10) < 1e-9); // 100/10
});

test("callTool risk_of_ruin 无盈利目标 → 破产概率 1（winRate 为百分数）", () => {
  const r = callTool("risk_of_ruin", { winRate: 50, rr: 0, bankrollR: 10 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.pRuin, 1);
});

test("callTool atr_stop 合法入参产出结构化结果", () => {
  const r = callTool("atr_stop", { account: 10000, riskPct: 1, side: "long", entry: 100, atrVal: 2 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
});

test("callTool expectancy 正期望（EV 与盈亏因子）", () => {
  const r = callTool("expectancy", { winRate: 0.55, avgWin: 200, avgLoss: 100, trades: 100 });
  assert.equal(r.isError, false);
  assert.ok(Math.abs(r.structuredContent.expectedValue - 65) < 1e-9); // 0.55·200 − 0.45·100 = 65
  assert.ok(r.structuredContent.profitFactor > 1);
});

test("callTool breakeven 含费平衡价（原始 summary 形状）", () => {
  const r = callTool("breakeven", { side: "long", entry: 100, stop: 97, target: 106, feePct: 0.05 });
  assert.equal(r.isError, false);
  assert.ok(Math.abs(r.structuredContent.breakeven - 100.10005) < 1e-4); // 100·1.0005/0.9995
  assert.equal(r.structuredContent.rr.grossRr, 2); // risk=3, reward=6
});

test("callTool r_multiple 风险金额/预期盈利（riskPct 为小数）", () => {
  const r = callTool("r_multiple", { account: 100000, riskPct: 0.01, rMultiple: 2, winRate: 0.5 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.riskAmount, 1000); // 100000 × 0.01
  assert.equal(r.structuredContent.expectedProfit, 2000); // 1000 × 2
});

test("callTool margin 杠杆融资成本", () => {
  const r = callTool("margin", { principal: 10000, leverage: 3, annualInterest: 0.08, days: 30 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.borrowed, 20000); // 10000 × (3−1)
  assert.equal(r.structuredContent.positionValue, 30000); // 10000 × 3
});

test("callTool funding_rate 资金成本与年化", () => {
  const r = callTool("funding_rate", { notional: 100000, fundingRatePct: 0.01, days: 30 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.totalCost, 900); // 100000 × 0.0001 × 90
  assert.ok(Math.abs(r.structuredContent.annualized - 0.1095) < 1e-9); // 0.0001 × 1095
});

test("callTool npv 净现值与回收率", () => {
  const r = callTool("npv", { rate: 0.1, cashflows: [-10000, 5000, 6000, 7000] });
  assert.equal(r.isError, false);
  assert.ok(r.structuredContent.npv > 0);
  assert.equal(r.structuredContent.payoffIndex, 1.8); // (5000+6000+7000)/10000
});

test("callTool npv 现金流不足 2 项 → 入参非法（minItems）", () => {
  const r = callTool("npv", { rate: 0.1, cashflows: [-10000] });
  assert.equal(r.isError, true);
  assert.equal(r.structuredContent.error, "invalid_args");
});

test("callTool slippage 往返成本占名义比与成本分级", () => {
  const r = callTool("slippage", { price: 100, spread: 0.02, slippage: 0.01, grossReturn: 0.05 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  assert.ok(Math.abs(r.structuredContent.roundTripCost - 0.04) < 1e-9); // 0.02 + 2×0.01
  assert.ok(Math.abs(r.structuredContent.costPct - 0.0004) < 1e-9); // 0.04 / 100
  assert.equal(r.structuredContent.band, "low"); // 0.0004 < 0.001
});

test("callTool take_profit 止盈价 / 每单位盈利 / R:R 分级", () => {
  const r = callTool("take_profit", { entry: 100, stop: 95, targetR: 2, side: "long" });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.riskPerUnit, 5); // |100 − 95|
  assert.equal(r.structuredContent.takeProfit, 110); // 100 + 2×5
  assert.equal(r.structuredContent.rewardPerUnit, 10); // 2×5
  assert.equal(r.structuredContent.rrRatio, 2);
  assert.equal(r.structuredContent.band, "good"); // 2 ≤ rr < 3
});

test("callTool trailing_stop 移动止损位 / 已实现 R / 保本触发", () => {
  const r = callTool("trailing_stop", {
    entry: 100, stop: 90, price: 112, trailDistance: 10, side: "long", triggerR: 1,
  });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.riskPerUnit, 10); // |100 − 90|
  assert.equal(r.structuredContent.trailingStop, 102); // max(90, 112−10)
  assert.ok(Math.abs(r.structuredContent.rAchieved - 1.2) < 1e-9); // (112−100)/10
  assert.equal(r.structuredContent.breakEvenTriggered, true); // 1.2 ≥ 1
  assert.ok(Math.abs(r.structuredContent.lockInR - 0.2) < 1e-9); // (102−100)/10
});

test("callTool annuity 年金付款与充足率", () => {
  const r = callTool("annuity", { presentValue: 100000, rate: 0.04, years: 10 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  assert.equal(r.structuredContent.sufficiencyRatio, 1); // 构造即完全摊销
  assert.ok(r.structuredContent.annualPayment > 0 && Number.isFinite(r.structuredContent.annualPayment));
});

test("callTool yield_to_maturity 平价债 YTM≈票息且 fair", () => {
  const r = callTool("yield_to_maturity", { face: 100, couponRate: 0.05, price: 100, years: 10 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  assert.equal(r.structuredContent.fair, true); // 价格=面值
  assert.ok(Math.abs(r.structuredContent.ytm - 0.05) < 1e-6); // 平价 → YTM≈票息
});

test("callTool option_payoff 多头 call 盈亏 / 盈亏平衡 / 最大亏损", () => {
  const r = callTool("option_payoff", { type: "call", side: "long", spot: 105, strike: 100, premium: 3 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  assert.equal(r.structuredContent.intrinsic, 5); // max(105−100, 0)
  assert.equal(r.structuredContent.breakEven, 103); // K + P
  assert.equal(r.structuredContent.maxLoss, -3); // 多头 = −权利金
  assert.equal(r.structuredContent.currentPayoff, 2); // 内在价值 − 权利金
});

test("callTool fire 计算 FIRE 目标与年数", () => {
  const r = callTool("fire", {
    annualExpense: 60000, safeWithdrawalRate: 0.04, currentSavings: 100000, savingsRate: 0.25, realGrowth: 0.05,
  });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  assert.ok(Number.isFinite(r.structuredContent.fireTarget) && r.structuredContent.fireTarget > 0);
  assert.ok(Number.isFinite(r.structuredContent.years));
});

test("callTool time_weighted_return 计算序列 TWRR", () => {
  const r = callTool("time_weighted_return", { returns: "0.01,0.01,0.01", periodsPerYear: 12 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  assert.equal(r.structuredContent.count, 3);
  assert.ok(r.structuredContent.growthMultiple > 1); // 连续正收益 → 增长倍数 >1
});

test("callTool fx_pip 计算点值与手数", () => {
  const r = callTool("fx_pip", { pipSize: 0.0001, positionSize: 100000, rate: 1.085, pips: 10 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  assert.equal(r.structuredContent.lots, 1); // positionSize / 100000
});

test("callTool fx_cross 交叉汇率与倒数恒等", () => {
  const r = callTool("fx_cross", { rateAB: 1.085, rateBC: 1.27, amount: 1000, pipSize: 0.0001, notional: 100000 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  assert.equal(r.structuredContent.rateAB, 1.085);
  // invertedRate = 1/crossRate → 恒等（与具体公式无关）
  assert.ok(Math.abs(r.structuredContent.invertedRate * r.structuredContent.crossRate - 1) < 1e-9);
});

test("callTool interest_parity 计算理论远期（利率为百分数）", () => {
  const r = callTool("interest_parity", { spot: 1.2, domRatePct: 4, forRatePct: 2, years: 1 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  assert.equal(r.structuredContent.spot, 1.2);
  assert.equal(r.structuredContent.domRate, 0.04); // 4% → 内部 /100
  assert.equal(r.structuredContent.forRate, 0.02);
});

test("callTool rebalance 两资产再平衡溢价（ρ=0 → 溢价>0）", () => {
  const r = callTool("rebalance", { w1: 0.5, s1: 0.2, s2: 0.1, rho: 0, years: 10 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  assert.equal(r.structuredContent.w1, 0.5);
  assert.equal(r.structuredContent.w2, 0.5); // 1 - w1
  assert.ok(r.structuredContent.bonus > 0); // s1≠s2 且 ρ=0 → 溢价为正
  // 累计溢价 = 年化溢价 × 年数（公式无关不变式）
  assert.equal(r.structuredContent.totalBonus, r.structuredContent.bonus * 10);
});

test("callTool beta 组合 beta=1（权重归一）与系统回报", () => {
  const r = callTool("beta", { weights: [0.5, 0.5], betas: [1.0, 1.0] });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  // 权重和=1、各 beta=1 → 组合 beta=1.0
  assert.ok(Math.abs(r.structuredContent.beta - 1) < 1e-9);
  // 系统回报 = beta × 市场回报（默认 0.1）
  assert.ok(Math.abs(r.structuredContent.systematicReturn - 0.1) < 1e-9);
  assert.equal(r.structuredContent.band, "market");
});

test("callTool real_after_tax 税后实际终值与总损耗", () => {
  const r = callTool("real_after_tax", { pv: 100000, rate: 0.08, taxRate: 0.15, inflation: 0.03, years: 20 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  // 税后终值 = 名义终值 × (1 − taxRate)（公式无关不变式）
  assert.ok(Math.abs(r.structuredContent.afterTaxFV - r.structuredContent.nominalFV * 0.85) < 1e-6);
  assert.ok(r.structuredContent.totalDrag > 0); // 有税 + 通胀 → 损耗为正
  assert.ok(r.structuredContent.realFV < r.structuredContent.nominalFV); // 实际 < 名义
});

test("callTool real_return 实际年化与购买力（Fisher）", () => {
  const r = callTool("real_return", { nominal: 0.08, inflation: 0.03, years: 10, principal: 10000 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  // 实际年化 = (1+名义)/(1+通胀) − 1
  assert.ok(Math.abs(r.structuredContent.real - (1.08 / 1.03 - 1)) < 1e-9);
  // 未来实际 = 未来名义 × 购买力（公式无关不变式）
  assert.ok(
    Math.abs(r.structuredContent.futureReal - r.structuredContent.futureNominal * r.structuredContent.purchasingPower) < 1e-6,
  );
  assert.equal(r.structuredContent.band, "good");
});

test("callTool tax_drag 税后终值与拖累", () => {
  const r = callTool("tax_drag", { principal: 10000, rate: 0.1, taxRate: 0.15, years: 10 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  // 税后年化 = 名义 × (1 − 税率) = 0.1 × 0.85 = 0.085
  assert.ok(Math.abs(r.structuredContent.afterTaxRate - 0.085) < 1e-9);
  // 拖累 = (名义终值 − 税后终值) / 名义终值（公式无关不变式）
  const { nominalFuture, afterTaxFuture, taxDrag } = r.structuredContent;
  assert.ok(Math.abs(taxDrag - (nominalFuture - afterTaxFuture) / nominalFuture) < 1e-9);
  assert.ok(taxDrag > 0);
});

test("callTool prob_return 概率加权期望与方差", () => {
  const r = callTool("prob_return", { probs: [0.6, 0.4], outcomes: [1, -1] });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  // 期望 = 0.6×1 + 0.4×(−1) ≈ 0.2
  assert.ok(Math.abs(r.structuredContent.expected - 0.2) < 1e-9);
  // σ² = 方差（公式无关不变式）
  assert.ok(Math.abs(r.structuredContent.stdDev * r.structuredContent.stdDev - r.structuredContent.variance) < 1e-9);
  assert.equal(r.structuredContent.band, "excellent");
});

test("callTool loan 等额本息月供与利息占比", () => {
  const r = callTool("loan", { principal: 20000, annualRate: 0.05, years: 5 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  assert.ok(r.structuredContent.payment > 0);
  // 利息占比 = 利息 / 总还款（公式无关不变式）
  const { interest, totalPaid, interestRatio } = r.structuredContent;
  assert.ok(Math.abs(interestRatio - interest / totalPaid) < 1e-12);
  // 总利息 = 总还款 − 本金
  assert.ok(Math.abs(interest - (totalPaid - 20000)) < 1e-6);
});

test("callTool ear 有效年利率与连续复利差", () => {
  const r = callTool("ear", { nominal: 0.12, periods: 12 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  // gap = 连续复利 − 有效年化（公式无关不变式）
  assert.ok(Math.abs(r.structuredContent.gap - (r.structuredContent.continuousEar - r.structuredContent.ear)) < 1e-12);
  // 有限复利的 EAR < 连续复利
  assert.ok(r.structuredContent.ear < r.structuredContent.continuousEar);
  assert.equal(r.structuredContent.band, "very-high");
});

test("callTool drip 红利累计与收入倍数", () => {
  const r = callTool("drip", { principal: 10000, yieldRate: 0.04, growthRate: 0.05, years: 10 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  // 首年红利 = 本金 × 收益率（(1+g)^0 = 1）
  assert.ok(Math.abs(r.structuredContent.firstYearDividend - 10000 * 0.04) < 1e-9);
  // 收入倍数 = 累计红利 / 本金（公式无关不变式）
  assert.ok(Math.abs(r.structuredContent.incomeMultiplier - r.structuredContent.totalDividends / 10000) < 1e-12);
  assert.ok(r.structuredContent.totalDividends > r.structuredContent.firstYearDividend);
});

test("callTool continuous 连续复利终值与倍增倍数", () => {
  const r = callTool("continuous", { principal: 10000, annualRate: 0.08, years: 20 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  // 利息 = 终值 − 本金（公式无关不变式）
  assert.ok(Math.abs(r.structuredContent.interest - (r.structuredContent.futureValue - 10000)) < 1e-6);
  // 终值 = 本金 × 倍增倍数
  assert.ok(Math.abs(r.structuredContent.futureValue - 10000 * r.structuredContent.multiplier) < 1e-6);
  assert.equal(r.structuredContent.band, "exponential");
});

test("callTool leveredEtf 杠杆衰减与标的/杠杆未来值差", () => {
  const r = callTool("leveredEtf", { leverage: 2, mu: 0.08, sigma: 0.2, years: 5, principal: 10000 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  assert.ok(r.structuredContent.decay > 0);
  // 衰减损耗 = 标的未来值 − 杠杆未来值（公式无关不变式）
  assert.ok(Math.abs(r.structuredContent.lossFromDecay - (r.structuredContent.underlyingFuture - r.structuredContent.leveredFuture)) < 1e-6);
  assert.equal(r.structuredContent.band, "moderate");
});

test("callTool goalSolver 目标储蓄逆解缺口占比", () => {
  const r = callTool("goalSolver", { pv: 50000, fv: 1000000, years: 20, rate: 0.05 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  assert.ok(r.structuredContent.requiredRate > 0);
  // 缺口占比 = 缺口 / 目标值（公式无关不变式）
  assert.ok(Math.abs(r.structuredContent.gapPct - r.structuredContent.gap / 1000000) < 1e-12);
  assert.equal(r.structuredContent.band, "onTrack");
});

test("callTool inflationGoal 通胀调整后目标月投缺口", () => {
  const r = callTool("inflationGoal", { principal: 100000, monthly: 1000, annualRate: 0.07, inflation: 0.025, years: 30, realGoal: 1000000 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  assert.ok(r.structuredContent.nominalFV > 0);
  // 月投缺口 = 所需月投 − 计划月投（公式无关不变式）
  assert.ok(Math.abs(r.structuredContent.monthlyShortfall - (r.structuredContent.requiredMonthly - 1000)) < 1e-9);
  assert.equal(r.structuredContent.inflationBand, "moderate");
});

test("callTool taxLoss 税收收割节省与结转年数", () => {
  const r = callTool("taxLoss", { loss: 10000, taxRate: 0.3, cap: 3000 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  // 受限抵免：可抵免 = cap < 亏损
  assert.ok(Math.abs(r.structuredContent.effectiveOffset - 3000) < 1e-9);
  // 税收节省 = 可抵免 × 税率（公式无关不变式）
  assert.ok(Math.abs(r.structuredContent.taxSavings - r.structuredContent.effectiveOffset * 0.3) < 1e-12);
  // 税后净成本 = 亏损 − 税收节省
  assert.ok(Math.abs(r.structuredContent.afterTaxCost - (10000 - r.structuredContent.taxSavings)) < 1e-9);
  assert.equal(r.structuredContent.carryforwardYears, 4);
  assert.equal(r.structuredContent.band, "low");
});

test("callTool fairValue 安全边际与上涨空间", () => {
  const r = callTool("fairValue", { price: 40, eps: 6, targetPE: 15, d0: 2, g: 0.03, r: 0.08 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  // 安全边际 = (FV − 价格) / FV（公式无关不变式）
  assert.ok(Math.abs(r.structuredContent.marginOfSafety - (r.structuredContent.fairValue - 40) / r.structuredContent.fairValue) < 1e-12);
  // 上涨空间 = (FV − 价格) / 价格
  assert.ok(Math.abs(r.structuredContent.upside - (r.structuredContent.fairValue - 40) / 40) < 1e-12);
  assert.equal(r.structuredContent.band, "deep");
});

test("callTool staking 质押净收益与年度奖励", () => {
  const r = callTool("staking", { principal: 1000, apy: 0.04, inflationRate: 0.02, years: 5 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  // 净收益 = apy − 通胀（公式无关不变式）
  assert.ok(Math.abs(r.structuredContent.netYield - (r.structuredContent.apy - r.structuredContent.inflationRate)) < 1e-12);
  // 年度奖励 = 本金 × apy
  assert.ok(Math.abs(r.structuredContent.annualReward - r.structuredContent.principal * r.structuredContent.apy) < 1e-9);
  assert.equal(r.structuredContent.band, "low");
});

test("callTool lotSize 名义价值/保证金/账户暴露", () => {
  const r = callTool("lotSize", { account: 100000, riskPct: 0.01, price: 100, stop: 95, multiplier: 1, leverage: 1 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  // 名义价值 = 手数 × 价格 × 乘数（公式无关不变式）
  assert.ok(Math.abs(r.structuredContent.notional - r.structuredContent.units * 100 * 1) < 1e-6);
  // 保证金 = 名义价值 / 杠杆
  assert.ok(Math.abs(r.structuredContent.margin - r.structuredContent.notional / 1) < 1e-9);
  // 账户暴露 = 名义价值 / 账户
  assert.ok(Math.abs(r.structuredContent.exposure - r.structuredContent.notional / 100000) < 1e-12);
  assert.equal(r.structuredContent.band, "light");
});

test("callTool avgEntry 加权均价与到目标方向", () => {
  const r = callTool("avgEntry", { existingShares: 100, existingPrice: 100, addShares: 50, addPrice: 110, current: 112, target: 120 });
  assert.equal(r.isError, false);
  const { blended, toTarget } = r.structuredContent;
  assert.equal(blended.valid, true);
  // 总成本 = 原持仓成本 + 加仓成本（公式无关不变式）
  assert.ok(Math.abs(blended.totalCost - (100 * 100 + 50 * 110)) < 1e-6);
  // 均价 = 总成本 / 总股数
  assert.ok(Math.abs(blended.avg - blended.totalCost / blended.totalShares) < 1e-9);
  // 到目标价方向为「上」
  assert.equal(toTarget.direction, "up");
});

test("callTool barrier 双屏障命中概率互补", () => {
  const r = callTool("barrier", { target: 1, stop: 1, drift: 0 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  // 无漂移等距 → 命中目标概率 0.5
  assert.ok(Math.abs(r.structuredContent.pTarget - 0.5) < 1e-12);
  // pStop = 1 − pTarget（公式无关不变式）
  assert.ok(Math.abs(r.structuredContent.pStop - (1 - r.structuredContent.pTarget)) < 1e-12);
  assert.equal(r.structuredContent.band, "neutral");
});

test("callTool bond 平价债券价格与修正久期", () => {
  const r = callTool("bond", { face: 100, couponRate: 0.05, years: 5, yieldRate: 0.05 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  // 平价（票面=到期收益率）→ 价格 ≈ 面值
  assert.ok(Math.abs(r.structuredContent.price - 100) < 1e-6);
  // 当前收益率 = 年息 / 价格（公式无关不变式）
  assert.ok(Math.abs(r.structuredContent.currentYield - r.structuredContent.couponRate * r.structuredContent.face / r.structuredContent.price) < 1e-12);
  // 修正久期 = 麦凯久期 / (1+y)
  assert.ok(Math.abs(r.structuredContent.modifiedDuration - r.structuredContent.macaulayDuration / (1 + r.structuredContent.yieldRate)) < 1e-12);
  assert.equal(r.structuredContent.band, "par");
});

test("callTool var 参数法 VaR/ES（μ=0 便于手算，ES ≥ VaR）", () => {
  const r = callTool("var", { positionValue: 1000000, sigma: 0.2, confidence: 0.95 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  // VaR = z·σ_h（μ=0 → 无漂移），σ_h = 0.2·√(1/252)
  const expected = stdNormalQuantile(0.95) * (0.2 / Math.sqrt(252));
  assert.ok(Math.abs(r.structuredContent.varPct - expected) < 1e-6);
  // 损失金额 = 头寸价值 × VaR 占比（公式无关不变式）
  assert.ok(Math.abs(r.structuredContent.varLoss - 1000000 * r.structuredContent.varPct) < 1e-3);
  // 预期短缺恒 ≥ VaR
  assert.ok(r.structuredContent.esPct >= r.structuredContent.varPct);
});

test("callTool var 入参非法 → isError", () => {
  assert.equal(callTool("var", { positionValue: 1000000 }).isError, true); // 缺 sigma
  assert.equal(callTool("var", { positionValue: 0, sigma: 0.2 }).isError, true); // 头寸 ≤0
  assert.equal(callTool("var", { positionValue: 1000000, sigma: 0.2, confidence: 1 }).isError, true); // 置信度 ≥1
  assert.equal(callTool("var", { positionValue: 1000000, sigma: 0.2, bogus: 1 }).isError, true); // 未知字段
});

test("callTool realEstate 单户住宅 → 全指标与不变式", () => {
  const r = callTool("realEstate", { purchasePrice: 350000, downPayment: 70000, annualRent: 32000, operatingExpenses: 5000, mortgageRate: 0.065, loanTermYears: 30, targetCapRate: 0.08 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  assert.ok(Math.abs(r.structuredContent.annualDebtService - r.structuredContent.monthlyPI * 12) < 1e-6);
  assert.ok(Math.abs(r.structuredContent.cashFlow - (r.structuredContent.noi - r.structuredContent.annualDebtService)) < 1e-6);
  assert.ok(Math.abs(r.structuredContent.dscr - r.structuredContent.noi / r.structuredContent.annualDebtService) < 1e-9);
  assert.ok(r.structuredContent.capRate > 0);
});

test("callTool realEstate 全款 → 无按揭（DSCR=null, CoC=CapRate）", () => {
  const r = callTool("realEstate", { purchasePrice: 300000, downPayment: 300000, annualRent: 22000, operatingExpenses: 4500 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.hasDebt, false);
  assert.equal(r.structuredContent.dscr, null);
  assert.equal(r.structuredContent.band, "nofinancing");
  assert.ok(Math.abs(r.structuredContent.cashOnCash - r.structuredContent.capRate) < 1e-12);
});

test("callTool realEstate 入参非法 → isError", () => {
  assert.equal(callTool("realEstate", { purchasePrice: 350000 }).isError, true); // 缺 annualRent
  assert.equal(callTool("realEstate", { purchasePrice: 0, annualRent: 24000 }).isError, true); // 价 ≤0
  assert.equal(callTool("realEstate", { purchasePrice: 100000, downPayment: 200000, annualRent: 24000 }).isError, true); // 首付>价
  assert.equal(callTool("realEstate", { purchasePrice: 100000, annualRent: 24000, bogus: 1 }).isError, true); // 未知字段
});

test("callTool dcf 成长股 → 内在价值=显性期+终值现值，含每股/上行空间", () => {
  const r = callTool("dcf", { fcf0: 100, growth: 0.1, years: 3, terminalGrowth: 0.03, wacc: 0.1, shares: 100, price: 10 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  assert.ok(Math.abs(r.structuredContent.intrinsicValue - (r.structuredContent.pvExplicit + r.structuredContent.pvTerminal)) < 1e-9);
  assert.ok(Math.abs(r.structuredContent.tvShare - r.structuredContent.pvTerminal / r.structuredContent.intrinsicValue) < 1e-9);
  assert.ok(Math.abs(r.structuredContent.perShare - r.structuredContent.intrinsicValue / 100) < 1e-9);
  assert.ok(Math.abs(r.structuredContent.upside - (r.structuredContent.perShare - 10) / 10) < 1e-9);
  assert.ok(r.structuredContent.intrinsicValue > 1000);
});

test("callTool dcf 入参非法 → isError", () => {
  assert.equal(callTool("dcf", { fcf0: 100, wacc: 0.1 }).isError, true); // 缺 years
  assert.equal(callTool("dcf", { fcf0: 0, years: 3, wacc: 0.1 }).isError, true); // fcf0 ≤0
  assert.equal(callTool("dcf", { fcf0: 100, years: 0, wacc: 0.1 }).isError, true); // years ≤0
  assert.equal(callTool("dcf", { fcf0: 100, years: 3, wacc: 0.1, bogus: 1 }).isError, true); // 未知字段
});

test("callTool dca 正收益 → 一次性胜出", () => {
  const r = callTool("dca", { monthly: 1000, annualRate: 0.08, years: 10 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  assert.equal(r.structuredContent.winner, "lump");
  assert.ok(r.structuredContent.fvLump > r.structuredContent.fvDca);
  assert.ok(r.structuredContent.lumpEdge > 0);
  assert.ok(Math.abs(r.structuredContent.totalDca - 1000 * 12 * 10) < 1e-6);
});

test("callTool dca 入参非法 → isError", () => {
  assert.equal(callTool("dca", { years: 10 }).isError, true); // 缺 monthly
  assert.equal(callTool("dca", { monthly: 0, years: 10 }).isError, true); // monthly ≤0
  assert.equal(callTool("dca", { monthly: 1000, years: 0 }).isError, true); // years ≤0
  assert.equal(callTool("dca", { monthly: 1000, years: 10, bogus: 1 }).isError, true); // 未知字段
});

test("callTool purchasingPower 通胀 5%×10y → 购买力流失/半衰期/需名义收益", () => {
  const r = callTool("purchasingPower", { amount: 100000, inflation: 0.05, years: 10, realReturn: 0.03 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  assert.ok(Math.abs(r.structuredContent.futureNominal - 100000 * r.structuredContent.factor) < 1e-3);
  assert.ok(Math.abs(r.structuredContent.realValueToday * r.structuredContent.factor - 100000) < 1e-3);
  assert.ok(Math.abs(r.structuredContent.powerLost - (1 - 1 / r.structuredContent.factor)) < 1e-12);
  assert.ok(Math.abs(r.structuredContent.requiredNominal - 0.0815) < 1e-9); // (1.03)(1.05)−1
  assert.ok(Math.abs(r.structuredContent.halfLife - Math.log(2) / Math.log(1.05)) < 1e-9);
});

test("callTool purchasingPower 入参非法 → isError", () => {
  assert.equal(callTool("purchasingPower", { inflation: 0.05 }).isError, true); // 缺 amount
  assert.equal(callTool("purchasingPower", { amount: -1, inflation: 0.05, years: 5 }).isError, true); // 金额<0
  assert.equal(callTool("purchasingPower", { amount: 100, inflation: -0.1, years: 5 }).isError, true); // 通胀<0
  assert.equal(callTool("purchasingPower", { amount: 100, bogus: 1 }).isError, true); // 未知字段
});

test("callTool calmar 计算序列 Calmar 比率（CAGR÷|MDD|）", () => {
  const r = callTool("calmar", { returns: "0.1,-0.05,0.1,0.1", freq: 4, rf: 0 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  assert.ok(Math.abs(r.structuredContent.annualized - 0.26445) < 1e-6);
  assert.ok(Math.abs(r.structuredContent.mdd - 0.05) < 1e-9);
  assert.ok(Math.abs(r.structuredContent.calmar - 5.289) < 1e-3);
});

test("callTool calmar 入参非法 → isError", () => {
  assert.equal(callTool("calmar", { returns: "0.1,0.1" }).isError, true); // 缺 freq
  assert.equal(callTool("calmar", { returns: "abc", freq: 4 }).isError, true); // 收益非法 → valid:false
  assert.equal(callTool("calmar", { returns: "0.1,0.1", freq: 4, bogus: 1 }).isError, true); // 未知字段
});

test("callTool sortino 计算序列 Sortino 比率（(CAGR−MAR)÷下行偏差）", () => {
  const r = callTool("sortino", { returns: "0.1,-0.05,0.1,0.1", freq: 4, mar: 0 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  assert.ok(Math.abs(r.structuredContent.downsideDeviation - 0.05) < 1e-9);
  assert.ok(Math.abs(r.structuredContent.sortino - 5.289) < 1e-3);
});

test("callTool sortino 入参非法 → isError", () => {
  assert.equal(callTool("sortino", { returns: "0.1,0.1" }).isError, true); // 缺 freq
  assert.equal(callTool("sortino", { returns: "x", freq: 4 }).isError, true); // 收益非法
  assert.equal(callTool("sortino", { returns: "0.1,0.1", freq: 4, bogus: 1 }).isError, true); // 未知字段
});

test("callTool alpha 计算 Jensen's Alpha（Rp − CAPM 预期）", () => {
  const r = callTool("alpha", { rp: 0.18, rm: 0.1, rf: 0.02, beta: 1.0 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  assert.ok(Math.abs(r.structuredContent.expected - 0.10) < 1e-9);
  assert.ok(Math.abs(r.structuredContent.alpha - 0.08) < 1e-9);
  assert.equal(r.structuredContent.verdict, "strong");
});

test("callTool alpha 入参非法 → isError", () => {
  assert.equal(callTool("alpha", { rp: 0.18 }).isError, true); // 缺 rm
  assert.equal(callTool("alpha", { rp: "x", rm: 0.1 }).isError, true); // rp 非法
  assert.equal(callTool("alpha", { rp: 0.18, rm: 0.1, bogus: 1 }).isError, true); // 未知字段
});

test("callTool infoRatio 计算信息比率（年化主动÷追踪误差）", () => {
  const r = callTool("infoRatio", { portfolio: "0.05,0.07", benchmark: "0.04,0.04", freq: 1 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  assert.ok(Math.abs(r.structuredContent.ir - Math.SQRT2) < 1e-6);
});

test("callTool infoRatio 入参非法 → isError", () => {
  assert.equal(callTool("infoRatio", { portfolio: "0.05,0.07", benchmark: "0.04", freq: 1 }).isError, true); // 长度不一致
  assert.equal(callTool("infoRatio", { portfolio: "0.05,0.07", freq: 1 }).isError, true); // 缺 benchmark
  assert.equal(callTool("infoRatio", { portfolio: "0.05,0.07", benchmark: "0.04,0.04", freq: 1, bogus: 1 }).isError, true); // 未知字段
});

test("callTool sharpe 计算夏普比率（(CAGR−Rf)÷波动率）", () => {
  const r = callTool("sharpe", { returns: "0.1,-0.05,0.1,0.1", freq: 4, rf: 0 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  assert.ok(Number.isFinite(r.structuredContent.sharpe));
});

test("callTool sharpe 入参非法 → isError", () => {
  assert.equal(callTool("sharpe", { returns: "0.1,0.1" }).isError, true); // 缺 freq
  assert.equal(callTool("sharpe", { returns: "abc", freq: 4 }).isError, true); // 收益非法
  assert.equal(callTool("sharpe", { returns: "0.1,0.1", freq: 4, bogus: 1 }).isError, true); // 未知字段
});

test("callTool treynor 计算 Treynor 比率（(Rp−Rf)÷beta）", () => {
  const r = callTool("treynor", { rp: 0.18, rf: 0.02, beta: 1.0 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  assert.ok(Math.abs(r.structuredContent.treynor - 0.16) < 1e-9);
});

test("callTool treynor 入参非法 → isError", () => {
  assert.equal(callTool("treynor", { rp: 0.18 }).isError, true); // 缺 beta
  assert.equal(callTool("treynor", { rp: "x", beta: 1 }).isError, true); // rp 非法
  assert.equal(callTool("treynor", { rp: 0.18, beta: 0 }).isError, true); // beta 为 0
  assert.equal(callTool("treynor", { rp: 0.18, beta: 1, bogus: 1 }).isError, true); // 未知字段
});

test("callTool omega 计算欧米伽比率（上行 ÷ 下行）", () => {
  const r = callTool("omega", { returns: "0.1,-0.05,0.1,0.1", threshold: 0 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  assert.ok(Math.abs(r.structuredContent.omega - 6) < 1e-9);
});

test("callTool omega 入参非法 → isError", () => {
  assert.equal(callTool("omega", { threshold: 0 }).isError, true); // 缺 returns
  assert.equal(callTool("omega", { returns: "abc", threshold: 0 }).isError, true); // 收益非法
  assert.equal(callTool("omega", { returns: "0.1,0.1", bogus: 1 }).isError, true); // 未知字段
});

test("callTool payoff 计算盈亏比（平均盈利 ÷ 平均亏损）", () => {
  const r = callTool("payoff", { avgWin: 3, avgLoss: 1 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  assert.ok(Math.abs(r.structuredContent.payoff - 3) < 1e-9);
});

test("callTool payoff 入参非法 → isError", () => {
  assert.equal(callTool("payoff", { avgWin: 3 }).isError, true); // 缺 avgLoss
  assert.equal(callTool("payoff", { avgWin: "x", avgLoss: 1 }).isError, true); // 非数字
  assert.equal(callTool("payoff", { avgWin: 3, avgLoss: 1, bogus: 1 }).isError, true); // 未知字段
});

test("callTool sterling 计算斯特林比率（总收益 ÷ 最长连亏）", () => {
  const r = callTool("sterling", { totalReturn: 60, maxLosingStreak: 3 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  assert.ok(Math.abs(r.structuredContent.sterling - 20) < 1e-9); // 60 / 3 = 20
});

test("callTool sterling 入参非法 → isError", () => {
  assert.equal(callTool("sterling", { totalReturn: 60 }).isError, true); // 缺 maxLosingStreak
  assert.equal(callTool("sterling", { totalReturn: "x", maxLosingStreak: 3 }).isError, true); // 非数字
  assert.equal(callTool("sterling", { totalReturn: 60, maxLosingStreak: 3, bogus: 1 }).isError, true); // 未知字段
});

test("callTool martin 计算马丁比率（平均 − 无风险 ÷ 下行偏差 × √freq）", () => {
  const r = callTool("martin", { returns: "0.01,0.01,0.01,-0.02", freq: 1, rf: 0 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  assert.ok(Math.abs(r.structuredContent.martin - 0.25) < 1e-9); // (0.0025 / 0.01) × 1 = 0.25
});

test("callTool martin 入参非法 → isError", () => {
  assert.equal(callTool("martin", { freq: 12 }).isError, true); // 缺 returns
  assert.equal(callTool("martin", { returns: "abc", freq: 12 }).isError, true); // 收益非法
  assert.equal(callTool("martin", { returns: "0.01,0.01", freq: 12, bogus: 1 }).isError, true); // 未知字段
});

test("callTool tailRatio 计算尾部比率（上分位 ÷ |下分位|）", () => {
  const r = callTool("tailRatio", { returns: "0.01,0.02,-0.01,0.03,-0.02,0.04", lowerQ: 0.05, upperQ: 0.95 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  assert.ok(Math.abs(r.structuredContent.tail - 2.142857) < 1e-4); // 0.0375 / 0.0175
});

test("callTool tailRatio 入参非法 → isError", () => {
  assert.equal(callTool("tailRatio", { lowerQ: 0.05, upperQ: 0.95 }).isError, true); // 缺 returns
  assert.equal(callTool("tailRatio", { returns: "abc", lowerQ: 0.05, upperQ: 0.95 }).isError, true); // 收益非法
  assert.equal(callTool("tailRatio", { returns: "0.01,0.02", lowerQ: 0.05, upperQ: 0.95, bogus: 1 }).isError, true); // 未知字段
});

// ── 期权系三工具（2026-12，§0{eee}）：csp_yield / wheel_asymmetry / roll_timing ──

test("callTool csp_yield 计算 CSP 收益（押金/年化/盈亏平衡/被行权概率）", () => {
  const r = callTool("csp_yield", { spot: 100, strike: 90, premium: 3, dte: 30, iv: 0.3 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  assert.equal(r.structuredContent.capital, 9000);
  assert.ok(Math.abs(r.structuredContent.annualizedReturn - (1 / 30) * (365 / 30)) < 1e-9);
  assert.equal(r.structuredContent.breakeven, 87);
  assert.ok(r.structuredContent.assignmentProb > 0 && r.structuredContent.assignmentProb < 1);
  assert.equal(r.structuredContent.notAdvice, true);
});

test("callTool csp_yield 入参非法 → isError（缺 dte / schema 边界 / 未知字段）", () => {
  assert.equal(callTool("csp_yield", { spot: 100, strike: 90, premium: 3 }).isError, true); // 缺 dte
  assert.equal(callTool("csp_yield", { spot: 0, strike: 90, premium: 3, dte: 30 }).isError, true); // spot≤0
  assert.equal(callTool("csp_yield", { spot: 100, strike: 90, premium: 3, dte: 30, bogus: 1 }).isError, true); // 未知字段
});

test("callTool wheel_asymmetry 检测 wheel 断裂（call 权利金薄 → severe）", () => {
  const r = callTool("wheel_asymmetry", { spot: 100, putPremium: 3, callPremium: 0.8, dte: 30, putStrike: 90, callStrike: 110 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  assert.equal(r.structuredContent.severity, "severe");
  assert.equal(r.structuredContent.wheelBreaks, true);
  assert.ok(r.structuredContent.ratio < 0.35);
});

test("callTool wheel_asymmetry 入参非法 → isError", () => {
  assert.equal(callTool("wheel_asymmetry", { spot: 100, putPremium: 3 }).isError, true); // 缺 callPremium/dte
  assert.equal(callTool("wheel_asymmetry", { spot: 100, putPremium: -1, callPremium: 1, dte: 30 }).isError, true); // 负权利金
  assert.equal(callTool("wheel_asymmetry", { spot: 100, putPremium: 3, callPremium: 1, dte: 30, bogus: 1 }).isError, true); // 未知字段
});

test("callTool roll_timing 判定 roll 窗口（外在价值耗尽 → now）", () => {
  const r = callTool("roll_timing", { premium: 3, intrinsic: 2.85, dte: 20, origPremium: 3 });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  assert.equal(r.structuredContent.rollWindow, "now");
  assert.ok(r.structuredContent.remainingPct < 0.1);
});

test("callTool roll_timing 入参非法 → isError", () => {
  assert.equal(callTool("roll_timing", { premium: 3 }).isError, true); // 缺 dte
  assert.equal(callTool("roll_timing", { premium: 3, dte: 5, intrinsic: -1 }).isError, true); // 负内在价值
  assert.equal(callTool("roll_timing", { premium: 3, dte: 5, bogus: 1 }).isError, true); // 未知字段
});

// ── support_resistance（2026-12，§0{mmm}）：技术面引擎 MCP 化 ──
test("callTool support_resistance 合成K线算水平位与突破（含参数透传）", () => {
  const candles = [];
  for (let i = 0; i < 30; i++) {
    const c = 100 + 8 * Math.sin((i * 2 * Math.PI) / 12);
    candles.push({ high: c + 1, low: c - 1, close: c });
  }
  candles.push({ high: 115, low: 107, close: 112 });
  candles.push({ high: 116, low: 110, close: 114 });
  const r = callTool("support_resistance", { candles });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.valid, true);
  assert.equal(r.structuredContent.breakout.state, "breakout_up");
  assert.ok(r.structuredContent.levels.length > 0);
  // 参数透传：maxLevels 截断生效
  const r2 = callTool("support_resistance", { candles, tolerancePct: 2, maxLevels: 3 });
  assert.equal(r2.isError, false);
  assert.ok(r2.structuredContent.levels.length <= 3);
});

test("callTool support_resistance 入参非法 → isError（缺失/太少/未知字段/条目缺必填）", () => {
  assert.equal(callTool("support_resistance", {}).isError, true); // 缺 candles
  const few = Array.from({ length: 5 }, () => ({ high: 2, low: 1, close: 1.5 }));
  assert.equal(callTool("support_resistance", { candles: few }).isError, true); // minItems 20
  const ok = Array.from({ length: 25 }, () => ({ high: 110, low: 100, close: 105 }));
  assert.equal(callTool("support_resistance", { candles: ok, bogus: 1 }).isError, true); // 未知字段
  assert.equal(callTool("support_resistance", { candles: [{ high: 2, low: 1 }] }).isError, true); // 条目缺 close
});

test("callTool support_resistance 引擎校验失败（high<low）→ isError 带 reason", () => {
  const bad = Array.from({ length: 25 }, () => ({ high: 1, low: 2, close: 1.5 }));
  const r = callTool("support_resistance", { candles: bad });
  assert.equal(r.isError, true); // schema 过、引擎 valid:false → callTool 封装 isError
  assert.equal(r.structuredContent.valid, false);
  assert.match(r.structuredContent.reason, /invalid/);
});
