import { test } from "node:test";
import assert from "node:assert/strict";
import {
  THRESHOLDS,
  RISK_LEVELS,
  normalizeStrategyInput,
  auditSampleSize,
  auditSharpe,
  auditWinRate,
  auditReturnRiskMismatch,
  auditAssumptions,
  auditRiskLevelConsistency,
  auditReproducibility,
  auditIntegrity,
  auditProbRuin,
  runStrategyFlags,
  buildStrategySuggestions,
  computeVerdict,
  auditStrategy,
  buildStrategyAuditContext,
  buildStrategyAuditSystemPrompt,
  buildStrategyAuditPrompt,
} from "../lib/strategyAuditor.js";

// ---------- THRESHOLDS ----------

test("THRESHOLDS: 阈值结构完整", () => {
  assert.equal(THRESHOLDS.minTradesGood, 50);
  assert.equal(THRESHOLDS.minTradesWarn, 30);
  assert.equal(THRESHOLDS.minTradesBad, 10);
  assert.equal(THRESHOLDS.maxPlausibleSharpe, 3.0);
  assert.equal(THRESHOLDS.maxPlausibleWinRate, 0.9);
  assert.equal(THRESHOLDS.maxDDForLowRisk, 0.2);
  assert.equal(THRESHOLDS.penaltyBad, 30);
  assert.equal(THRESHOLDS.trustHigh, 80);
});

// ---------- normalizeStrategyInput ----------

test("normalizeStrategyInput: 从 backtest 抽取指标 + camelCase", () => {
  const n = normalizeStrategyInput({
    name: "SPY CC",
    riskLevel: "low",
    backtest: { sharpe: 1.4, maxDD: 0.12, winRate: 0.72, trades: 320 },
  });
  assert.equal(n.name, "SPY CC");
  assert.equal(n.riskLevel, "low");
  assert.equal(n.metrics.sharpe, 1.4);
  assert.ok(Math.abs(n.metrics.maxDD - 0.12) < 1e-9, "maxDD 保留");
  assert.ok(Math.abs(n.metrics.winRate - 0.72) < 1e-9, "winRate 分数保留");
  assert.equal(n.metrics.trades, 320);
  assert.equal(n.available, true, "有核心指标 → available");
});

test("normalizeStrategyInput: 比率型字段双量纲归一（百分数 /100，分数保留）", () => {
  const pct = normalizeStrategyInput({ backtest: { winRate: 80, maxDD: 15, cagr: 40, probRuin: 25 } });
  assert.ok(Math.abs(pct.metrics.winRate - 0.8) < 1e-9, "80 → 0.8");
  assert.ok(Math.abs(pct.metrics.maxDD - 0.15) < 1e-9, "15 → 0.15");
  assert.ok(Math.abs(pct.metrics.cagr - 0.4) < 1e-9, "40 → 0.4");
  assert.ok(Math.abs(pct.metrics.probRuin - 0.25) < 1e-9, "25 → 0.25");
  const frac = normalizeStrategyInput({ backtest: { winRate: 0.75, maxDD: 0.08 } });
  assert.ok(Math.abs(frac.metrics.winRate - 0.75) < 1e-9, "0.75 保留");
  assert.ok(Math.abs(frac.metrics.maxDD - 0.08) < 1e-9, "0.08 保留");
});

test("normalizeStrategyInput: snake_case + 顶层裸指标 + numTrades 别名", () => {
  const n = normalizeStrategyInput({
    strategy_name: "X",
    risk_level: "high",
    sharpe: 2.0,
    num_trades: 60,
    max_drawdown: 0.25,
  });
  assert.equal(n.name, "X", "snake_case name");
  assert.equal(n.riskLevel, "high", "snake_case riskLevel");
  assert.equal(n.metrics.sharpe, 2.0, "顶层 sharpe");
  assert.equal(n.metrics.trades, 60, "num_trades 别名 → trades");
  assert.ok(Math.abs(n.metrics.maxDD - 0.25) < 1e-9);
});

test("normalizeStrategyInput: 非法/缺失 riskLevel → null；assumptions 过滤空白", () => {
  const n = normalizeStrategyInput({ riskLevel: "extreme", assumptions: ["  ", "a", null, "b", 5] });
  assert.equal(n.riskLevel, null, "非法 riskLevel → null");
  assert.deepEqual(n.assumptions, ["a", "b"], "非字符串/空白被过滤");
  assert.ok(RISK_LEVELS.includes("low") && RISK_LEVELS.includes("very-high"));
});

test("normalizeStrategyInput: 可执行规范检测（executable / backtest.executable / 顶层 key）", () => {
  assert.equal(normalizeStrategyInput({ executable: { strategyKey: "ma_cross" } }).hasExecutable, true);
  assert.equal(normalizeStrategyInput({ backtest: { executable: { strategyKey: "donchian" } } }).hasExecutable, true);
  assert.equal(normalizeStrategyInput({ strategyKey: "ma_cross" }).hasExecutable, true);
  assert.equal(normalizeStrategyInput({ backtest: { sharpe: 1 } }).hasExecutable, false, "无规范 → false");
});

test("normalizeStrategyInput: 空/非法输入 → 全 null + available false", () => {
  const n = normalizeStrategyInput({});
  assert.equal(n.available, false);
  assert.equal(n.metrics.sharpe, null);
  assert.equal(n.metrics.trades, null);
  assert.equal(normalizeStrategyInput(null).available, false);
  assert.equal(normalizeStrategyInput(42).available, false, "非对象安全");
});

test("normalizeStrategyInput: 仅非核心指标（calmar）→ available 仍 false", () => {
  const n = normalizeStrategyInput({ backtest: { calmar: 1.5 } });
  assert.equal(n.metrics.calmar, 1.5, "calmar 抽取");
  assert.equal(n.available, false, "calmar 非核心指标，不触发 available");
});

// ---------- 各维度审计 ----------

test("auditSampleSize: <10 bad / <30 warn / ≥50 good / 缺失 info", () => {
  assert.equal(auditSampleSize({ trades: 5 })[0].code, "thin_sample_critical");
  assert.equal(auditSampleSize({ trades: 5 })[0].level, "bad");
  assert.equal(auditSampleSize({ trades: 20 })[0].code, "thin_sample");
  assert.equal(auditSampleSize({ trades: 20 })[0].level, "warn");
  assert.equal(auditSampleSize({ trades: 120 })[0].code, "sufficient_sample");
  assert.equal(auditSampleSize({ trades: 120 })[0].level, "good");
  assert.equal(auditSampleSize({})[0].code, "no_sample");
  assert.equal(auditSampleSize({})[0].level, "info");
});

test("auditSharpe: >3 bad / 1-2 good / 其余 [] / 缺失 []", () => {
  assert.equal(auditSharpe({ sharpe: 5 })[0].code, "implausible_sharpe");
  assert.equal(auditSharpe({ sharpe: 5 })[0].level, "bad");
  assert.equal(auditSharpe({ sharpe: 1.5 })[0].code, "moderate_sharpe");
  assert.equal(auditSharpe({ sharpe: 1.5 })[0].level, "good");
  assert.deepEqual(auditSharpe({ sharpe: 0.5 }), [], "低夏普无 flag");
  assert.deepEqual(auditSharpe({}), [], "缺失夏普 → []");
});

test("auditWinRate: >0.9 bad；≤0.9 与缺失 → []", () => {
  assert.equal(auditWinRate({ winRate: 0.95 })[0].code, "implausible_winrate");
  assert.equal(auditWinRate({ winRate: 0.95 })[0].level, "bad");
  assert.deepEqual(auditWinRate({ winRate: 0.8 }), []);
  assert.deepEqual(auditWinRate({}), []);
});

test("auditReturnRiskMismatch: 高 CAGR + 极小回撤 → warn；否则 []", () => {
  const f = auditReturnRiskMismatch({ cagr: 0.4, maxDD: 0.03 });
  assert.equal(f[0].code, "return_risk_mismatch");
  assert.equal(f[0].level, "warn");
  assert.deepEqual(auditReturnRiskMismatch({ cagr: 0.4, maxDD: 0.2 }), [], "回撤够大 → 无 mismatch");
  assert.deepEqual(auditReturnRiskMismatch({ cagr: 0.1, maxDD: 0.03 }), [], "CAGR 不高 → 无 mismatch");
  assert.deepEqual(auditReturnRiskMismatch({ maxDD: 0.03 }), [], "缺 cagr → []");
});

test("auditAssumptions: 披露 → good；缺失 → warn", () => {
  assert.equal(auditAssumptions({ assumptions: ["a", "b"] })[0].code, "assumptions_disclosed");
  assert.equal(auditAssumptions({ assumptions: ["a", "b"] })[0].detail, 2);
  assert.equal(auditAssumptions({ assumptions: [] })[0].code, "missing_assumptions");
  assert.equal(auditAssumptions({ assumptions: [] })[0].level, "warn");
});

test("auditRiskLevelConsistency: low + 深回撤 → warn；其余 → []", () => {
  const f = auditRiskLevelConsistency({ riskLevel: "low", metrics: { maxDD: 0.3 } });
  assert.equal(f[0].code, "risk_level_mismatch");
  assert.deepEqual(auditRiskLevelConsistency({ riskLevel: "low", metrics: { maxDD: 0.1 } }), [], "浅回撤 → 无矛盾");
  assert.deepEqual(auditRiskLevelConsistency({ riskLevel: "high", metrics: { maxDD: 0.3 } }), [], "非 low → 无矛盾");
  assert.deepEqual(auditRiskLevelConsistency({ riskLevel: "low" }), [], "无 maxDD → []");
});

test("auditReproducibility: 有可执行 → good；无 → info", () => {
  assert.equal(auditReproducibility({ hasExecutable: true })[0].code, "reproducible");
  assert.equal(auditReproducibility({ hasExecutable: false })[0].code, "not_reproducible");
  assert.equal(auditReproducibility({ hasExecutable: false })[0].level, "info");
});

test("auditProbRuin: >0.3 warn / <0.1 good / 缺失 []", () => {
  assert.equal(auditProbRuin({ probRuin: 0.5 })[0].code, "high_prob_ruin");
  assert.equal(auditProbRuin({ probRuin: 0.5 })[0].level, "warn");
  assert.equal(auditProbRuin({ probRuin: 0.05 })[0].code, "low_prob_ruin");
  assert.equal(auditProbRuin({ probRuin: 0.05 })[0].level, "good");
  assert.deepEqual(auditProbRuin({}), [], "缺失 → []");
});

// ---------- runStrategyFlags（汇总 + 排序） ----------

test("runStrategyFlags: 空策略 → 产生 missing_assumptions / not_reproducible / no_sample", () => {
  const flags = runStrategyFlags({});
  const codes = flags.map((f) => f.code);
  assert.ok(codes.includes("no_sample"), "无样本 → no_sample");
  assert.ok(codes.includes("missing_assumptions"), "无假设 → missing");
  assert.ok(codes.includes("not_reproducible"), "无规范 → not_reproducible");
});

test("runStrategyFlags: 排序 good → info → warn → bad", () => {
  const flags = runStrategyFlags({
    backtest: { sharpe: 5, winRate: 0.95, trades: 5, maxDD: 0.02, cagr: 0.4 },
    riskLevel: "low",
  });
  const levels = flags.map((f) => f.level);
  const rank = { good: 0, info: 1, warn: 2, bad: 3 };
  for (let i = 1; i < levels.length; i++) {
    assert.ok(rank[levels[i - 1]] <= rank[levels[i]], "flag 按严重度升序");
  }
  const codes = flags.map((f) => f.code);
  assert.ok(
    codes.includes("implausible_sharpe") &&
      codes.includes("implausible_winrate") &&
      codes.includes("thin_sample_critical"),
  );
});

// ---------- buildStrategySuggestions ----------

test("buildStrategySuggestions: 各疑点 → 对应建议；无 flag → 监控兜底", () => {
  const s = buildStrategySuggestions([]);
  assert.equal(s.length, 1, "无 flag → 1 条兜底");
  assert.ok(typeof s[0].en === "string" && typeof s[0].zh === "string", "双语");
  const flagged = buildStrategySuggestions([
    { code: "thin_sample" },
    { code: "implausible_sharpe" },
    { code: "missing_assumptions" },
    { code: "high_prob_ruin" },
  ]);
  assert.ok(flagged.length >= 4, "每个疑点一类建议");
  assert.ok(flagged.every((x) => typeof x.en === "string" && typeof x.zh === "string"));
});

// ---------- computeVerdict ----------

test("computeVerdict: 无核心指标 → insufficient + score null", () => {
  const v = computeVerdict([], false);
  assert.equal(v.band, "insufficient");
  assert.equal(v.trustScore, null);
  assert.ok(typeof v.summaryEn === "string");
});

test("computeVerdict: 全 good → high_trust 100 分；3×bad → reject 10 分", () => {
  const good = computeVerdict(
    [
      { level: "good", code: "sufficient_sample" },
      { level: "good", code: "moderate_sharpe" },
    ],
    true,
  );
  assert.equal(good.band, "high_trust");
  assert.equal(good.trustScore, 100, "good 不扣分");
  const bad = computeVerdict(
    [
      { level: "bad", code: "implausible_sharpe" },
      { level: "bad", code: "thin_sample_critical" },
      { level: "bad", code: "implausible_winrate" },
    ],
    true,
  );
  assert.equal(bad.band, "reject", "3×bad = -90 → 10 → reject");
  assert.equal(bad.trustScore, 10);
});

test("computeVerdict: 单 warn → 88 分 → high_trust；单 bad → 70 分 → verify", () => {
  const w = computeVerdict([{ level: "warn", code: "missing_assumptions" }], true);
  assert.equal(w.trustScore, 88);
  assert.equal(w.band, "high_trust", "88 ≥ 80 → high_trust");
  const b = computeVerdict([{ level: "bad", code: "implausible_sharpe" }], true);
  assert.equal(b.trustScore, 70, "单 bad = 100-30 = 70");
  assert.equal(b.band, "verify", "70 ∈ [50,80) → verify");
});

// ---------- auditStrategy（集成） ----------

const GOOD_STRATEGY = {
  name: "SPY Covered Call",
  category: "income",
  riskLevel: "low",
  assumptions: ["rebalance monthly", "include commissions"],
  backtest: { sharpe: 1.4, maxDD: 0.12, winRate: 0.72, trades: 320, cagr: 0.11, probRuin: 0.03 },
  executable: { strategyKey: "ma_cross", params: {} },
};

const SUSPICIOUS_STRATEGY = {
  name: "MAGIC 1000%",
  riskLevel: "low",
  backtest: { sharpe: 5.2, winRate: 0.95, trades: 6, maxDD: 0.02, cagr: 0.45 },
};

test("auditStrategy: 优质策略 → ok + high_trust + 可复现 flag", () => {
  const a = auditStrategy(GOOD_STRATEGY);
  assert.equal(a.ok, true);
  assert.equal(a.verdict.band, "high_trust");
  assert.equal(a.verdict.trustScore, 100);
  const codes = a.flags.map((f) => f.code);
  assert.ok(codes.includes("sufficient_sample"));
  assert.ok(codes.includes("moderate_sharpe"));
  assert.ok(codes.includes("reproducible"), "有可执行规范 → reproducible");
  assert.ok(codes.includes("assumptions_disclosed"));
});

test("auditStrategy: 可疑策略 → 多 bad + 低分档", () => {
  const a = auditStrategy(SUSPICIOUS_STRATEGY);
  const codes = a.flags.map((f) => f.code);
  assert.ok(codes.includes("implausible_sharpe"));
  assert.ok(codes.includes("implausible_winrate"));
  assert.ok(codes.includes("thin_sample_critical"));
  assert.ok(codes.includes("return_risk_mismatch"), "cagr 0.45 + maxDD 0.02 → mismatch");
  assert.ok(!codes.includes("risk_level_mismatch"), "maxDD 0.02 < 0.2，不触发 low 矛盾");
  assert.ok(["caution", "reject"].includes(a.verdict.band), "可疑 → 低分档");
  assert.ok(a.verdict.trustScore < 50);
});

test("auditStrategy: 空 → ok false + insufficient", () => {
  const a = auditStrategy({});
  assert.equal(a.ok, false);
  assert.equal(a.verdict.band, "insufficient");
});

test("auditStrategy: 自定义阈值生效（放宽夏普上限 → 不报 implausible）", () => {
  const a = auditStrategy(SUSPICIOUS_STRATEGY, { thresholds: { ...THRESHOLDS, maxPlausibleSharpe: 10 } });
  assert.ok(!a.flags.some((f) => f.code === "implausible_sharpe"), "阈值放宽后夏普 5.2 不报");
});

// ---------- LLM 接地 ----------

test("buildStrategyAuditContext: 含确定性事实 + 本地无外部数据 + 不编造数字", () => {
  const ctx = buildStrategyAuditContext(auditStrategy(GOOD_STRATEGY));
  assert.match(ctx, /STRATEGY AUDIT/);
  assert.match(ctx, /no external data/i);
  assert.match(ctx, /sharpe 1\.4/, "事实已嵌入");
  assert.match(ctx, /320 trades/);
  assert.match(ctx, /trust score/, "含裁决分");
  assert.doesNotMatch(ctx, /99\.9%/, "不出现未计算数字（反幻觉）");
});

test("buildStrategyAuditContext: 默认英文；lang=zh 输出中文 findings", () => {
  const a = auditStrategy(SUSPICIOUS_STRATEGY);
  assert.match(buildStrategyAuditContext(a), /Findings/i, "默认英文 findings");
  const zh = buildStrategyAuditContext(a, { lang: "zh" });
  assert.match(zh, /夏普|样本|异常/, "zh → 中文 findings");
});

test("buildStrategyAuditSystemPrompt: 反幻觉 + 非投资建议 + 本地 + 事实块", () => {
  const ctx = buildStrategyAuditContext(auditStrategy(GOOD_STRATEGY));
  const sys = buildStrategyAuditSystemPrompt(ctx);
  assert.match(sys, /not investment advice/i, "非投资建议");
  assert.match(sys, /never fabricate/i, "反幻觉");
  assert.match(sys, /device|local/i, "本地");
  assert.match(sys, /\[Strategy audit\]/, "含事实块");
  assert.match(sys, /default English/i, "默认英文");
  assert.match(buildStrategyAuditSystemPrompt("", { lang: "zh" }), /默认中文/, "zh 语言规则");
});

test("buildStrategyAuditPrompt: 一步产出 { audit, context, system } 且 system 含 context", () => {
  const out = buildStrategyAuditPrompt(GOOD_STRATEGY);
  assert.ok(out.audit && out.audit.ok, "audit.ok");
  assert.ok(typeof out.context === "string" && out.context.length > 0, "context 非空");
  assert.ok(out.system.includes(out.context), "system 嵌入 context");
});

// ---------- 完整性指纹校验（auditIntegrity）----------

test("auditIntegrity: 无 integrity 入参 → 不产生 flag（向后兼容）", () => {
  assert.deepEqual(auditIntegrity(undefined), []);
  assert.deepEqual(auditIntegrity(null), []);
  assert.deepEqual(auditIntegrity("0abc"), []); // 非对象
});

test("auditIntegrity: ok=true → good 'integrity_verified'，detail 为短指纹", () => {
  const fp = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  const flags = auditIntegrity({ ok: true, expected: fp, reported: fp, mismatch: false });
  assert.equal(flags.length, 1);
  assert.equal(flags[0].level, "good");
  assert.equal(flags[0].code, "integrity_verified");
  assert.match(flags[0].detail, /^01234567…abcdef$/);
  assert.match(flags[0].zh, /完整性指纹已校验/);
  assert.match(flags[0].en, /Integrity fingerprint verified/i);
});

test("auditIntegrity: mismatch=true → bad 'integrity_mismatch'，detail 含 expected/reported", () => {
  const flags = auditIntegrity({
    ok: false,
    expected: "a".repeat(64),
    reported: "b".repeat(64),
    mismatch: true,
  });
  assert.equal(flags.length, 1);
  assert.equal(flags[0].level, "bad");
  assert.equal(flags[0].code, "integrity_mismatch");
  assert.ok(flags[0].detail.expected && flags[0].detail.reported);
  assert.match(flags[0].zh, /不匹配/);
});

test("auditStrategy: opts.integrity 透传 → mismatch 计入 flags 与建议；ok 计入 flags", () => {
  // mismatch
  const bad = auditStrategy(GOOD_STRATEGY, { integrity: { ok: false, expected: "a".repeat(64), reported: "b".repeat(64), mismatch: true } });
  assert.ok(bad.flags.some((f) => f.code === "integrity_mismatch"), "flags 含 integrity_mismatch");
  assert.ok(bad.suggestions.some((s) => /完整性指纹不匹配|Integrity mismatch/.test(s.zh + s.en)), "建议含 mismatch 文案");
  // ok（GOOD_STRATEGY 本身可信，verified 为 good，不降分）
  const good = auditStrategy(GOOD_STRATEGY, { integrity: { ok: true, expected: "c".repeat(64), reported: "c".repeat(64), mismatch: false } });
  assert.ok(good.flags.some((f) => f.code === "integrity_verified"), "flags 含 integrity_verified");
});

test("runStrategyFlags: 默认（不传 opts.integrity）不产生 integrity flag", () => {
  const flags = runStrategyFlags(GOOD_STRATEGY);
  assert.ok(!flags.some((f) => f.code === "integrity_verified" || f.code === "integrity_mismatch"));
});