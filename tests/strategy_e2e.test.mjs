// tests/strategy_e2e.test.mjs — §8 执行模型端到端：投稿采集 → 审批上架门控 → 消费复现
//
// 把三件已单测的部件串成一条真实链路，守护「集成形状」（防模块间字段漂移）：
//   buildStrategySubmission（采集 + 夹紧）→ listApprovedStrategies（免费暴露 / 付费保密）
//   → buildExecutableRun（消费端复现）。
// 注：buildStrategySubmission 不设价格（价格由上架/购买层定），故付费例在 approved 行上补 price_cents 模拟。
// 纯函数、network-free；node --test 自动发现。
import assert from "node:assert/strict";
import { buildStrategySubmission, listApprovedStrategies } from "../lib/marketplace.js";
import { buildExecutableRun } from "../lib/strategyExecution.js";

let passed = 0;
const t = (name, fn) => {
  fn();
  passed++;
  console.log("  ✓ " + name);
};

// 一份合法免费投稿骨架（含「基于内置策略 ma_cross」的可执行规范）。
const freeWithExec = () => ({
  name: "MA Cross 免费版",
  category: "趋势",
  riskLevel: "medium",
  assumptions: ["佣金 $1/手", "滑点 0.1%"],
  backtest: { sharpe: 1.8, maxDD: 12, winRate: 62, trades: 45 },
  executable: { strategyKey: "ma_cross", params: { fast: 15, slow: 40 } },
});

// ── 免费全链路：采集 → 审批 → 上架暴露 → 复现 ──
t("端到端(免费)：携带 executable 的投稿经审批上架后，暴露的规范可直接喂 buildExecutableRun 复现", () => {
  // 1) 投稿采集
  const r = buildStrategySubmission(freeWithExec());
  assert.equal(r.ok, true);
  assert.equal(r.executable, "ma_cross", "采集出可执行 key");
  assert.ok(r.record.backtest.executable, "executable 嵌套进 record.backtest（免迁移）");
  // 2) 模拟审批通过（status: submitted → approved）
  const approved = { ...r.record, status: "approved" };
  // 3) 上架：免费 → 暴露 executable
  const s = listApprovedStrategies([approved]).strategies[0];
  assert.ok(s.backtest.executable, "免费策略上架暴露 executable");
  assert.equal(s.backtest.executable.strategyKey, "ma_cross");
  // 4) 消费复现：把上架暴露的 backtest（含 .executable）直接喂 buildExecutableRun
  const run = buildExecutableRun(s.backtest);
  assert.equal(run.ok, true, "上架暴露的 executable 形状可直接复现（无需转换）");
  assert.equal(run.strategyKey, "ma_cross");
  assert.equal(run.params.fast, 15, "参数经「采集→上架→复现」全链路保持");
});

// ── 付费门控：携 executable 但付费 → 上架绝不暴露 → 无法复现（须先购买）──
t("端到端(付费)：付费策略上架绝不暴露 executable，消费者无法复现（配方保密）", () => {
  const r = buildStrategySubmission({ ...freeWithExec(), name: "MA Cross 付费版" });
  const approved = { ...r.record, status: "approved", price_cents: 1900 }; // 价格由上架层定
  const s = listApprovedStrategies([approved]).strategies[0];
  assert.equal(s.price_cents, 1900, "付费行带价格");
  assert.ok(s.backtest, "付费策略仍暴露数字指标");
  assert.equal(s.backtest.executable, undefined, "付费策略绝不暴露 executable");
  assert.equal(buildExecutableRun(s.backtest).ok, false, "无 executable → 无法复现（须先购买）");
});

// ── 越界参数：采集端 + 上架端双夹紧 → 复现用的是夹紧后参数（非创作者乱填的 9999）──
t("端到端(越界)：越界参数在「采集」「上架」「复现」三端均被夹紧到注册表上界", () => {
  const r = buildStrategySubmission({
    name: "RSI 越界",
    category: "均值回归",
    riskLevel: "low",
    assumptions: ["slippage 0.1%"],
    backtest: { sharpe: 1.0, maxDD: 8, winRate: 55, trades: 30 },
    executable: { strategyKey: "rsi", params: { period: 9999, oversold: 30 } }, // period 越上界
  });
  const approved = { ...r.record, status: "approved" };
  const s = listApprovedStrategies([approved]).strategies[0];
  assert.ok(s.backtest.executable, "免费越界行仍暴露（夹紧后）executable");
  assert.ok(s.backtest.executable.params.period <= 30, "上架端夹紧：period 9999 → ≤ 上界 30");
  const run = buildExecutableRun(s.backtest);
  assert.equal(run.ok, true);
  assert.ok(run.params.period <= 30, "复现端再次夹紧（幂等），绝不放行 9999");
});

// ── 向后兼容：旧投稿（无 executable）→ 上架无 executable → 无法复现（回退展示已发布指标）──
t("端到端(旧投稿)：无 executable 的投稿上架后无可复现规范（向后兼容，回退展示）", () => {
  const r = buildStrategySubmission({
    name: "旧策略",
    category: "趋势",
    riskLevel: "low",
    assumptions: ["佣金 $1/手"],
    backtest: { sharpe: 1.2, maxDD: 9, winRate: 54, trades: 33 },
    // 不附 executable
  });
  assert.equal(r.executable, null, "旧投稿无可执行 key");
  const approved = { ...r.record, status: "approved" };
  const s = listApprovedStrategies([approved]).strategies[0];
  assert.equal(s.backtest.executable, undefined, "旧投稿上架无 executable");
  assert.equal(buildExecutableRun(s.backtest).ok, false, "无法复现（回退展示已发布指标）");
});

console.log(`\n  ${passed} e2e tests passed`);