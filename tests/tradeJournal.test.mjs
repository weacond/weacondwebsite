// tests/tradeJournal.test.mjs — lib/tradeJournal.js（行为交易日记 / 偏误与纪律审计器）单元测试
//
// 市场驱动（For Traders 2026：「行为类 AI 最被低估、最贴近通过 prop 评估」）。
// 全部锚点手算；时间用 ms；DAY=8.64e7。报复窗口默认 1h(3.6e6)；maxRiskPerTradePct 0.02；
// oversizeMultiple 2；churnTradesPerDay 5；lossStreakWarn 3；minTradesForStats 5；
// penaltyBad 18 / warn 8 / info 3；excellentMin 85 / healthyMin 65 / needsWorkMin 40；stopSlippageMultiple 1.5。
// 检测器吃「已归一」交易（normalized），故测试用 norm() 归一。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  THRESHOLDS,
  normalizeTrade,
  revengeCount,
  tiltingCount,
  oversizedCount,
  unplannedCount,
  stoppedOutLateCount,
  churnDayCount,
  detectRevenge,
  detectOversizedAfterLoss,
  detectOversizedAbsolute,
  detectUnplanned,
  detectStoppedOutLate,
  detectChurn,
  detectLossStreak,
  disciplineScore,
  computeVerdict,
  runJournal,
  buildJournalSuggestions,
  buildJournalContext,
  buildJournalSystemPrompt,
  buildJournalPrompt,
  __test,
} from "../lib/tradeJournal.js";

const { asFrac, plannedRiskOfTrade, realizedRiskOfTrade, streaks, timeOrdered } = __test;
const DAY = 86400000;

// 归一 helper（检测器吃 normalized 交易）
function norm(arr) {
  return arr.map(normalizeTrade);
}

// ── THRESHOLDS ───────────────────────────────────────────────────────────────
test("THRESHOLDS: 阈值结构完整", () => {
  assert.equal(THRESHOLDS.revengeWindowMs, 3600000);
  assert.equal(THRESHOLDS.maxRiskPerTradePct, 0.02);
  assert.equal(THRESHOLDS.oversizeMultiple, 2);
  assert.equal(THRESHOLDS.churnTradesPerDay, 5);
  assert.equal(THRESHOLDS.lossStreakWarn, 3);
  assert.equal(THRESHOLDS.minTradesForStats, 5);
  assert.equal(THRESHOLDS.penaltyBad, 18);
  assert.equal(THRESHOLDS.penaltyWarn, 8);
  assert.equal(THRESHOLDS.penaltyInfo, 3);
  assert.equal(THRESHOLDS.excellentMin, 85);
  assert.equal(THRESHOLDS.healthyMin, 65);
  assert.equal(THRESHOLDS.needsWorkMin, 40);
  assert.equal(THRESHOLDS.stopSlippageMultiple, 1.5);
});

// ── asFrac / plannedRisk / realizedRisk（分源）─────────────────────────────
test("asFrac: 百分数(>1.5) 自动 /100，分数直取，缺/非法 → null", () => {
  assert.equal(asFrac(0.02), 0.02);
  assert.equal(asFrac("5"), 0.05); // "5" > 1.5 → 5/100
  assert.equal(asFrac(-0.03), 0.03); // 取绝对值
  assert.equal(asFrac(null), null);
  assert.equal(asFrac(undefined), null);
  assert.equal(asFrac("abc"), null);
  assert.equal(asFrac(NaN), null);
});

test("plannedRisk 来自 plan.riskPct；realizedRisk 来自 pnlPct/|pnl|/account（分源）", () => {
  const t = { pnl: -300, pnlPct: -0.03, plan: { stop: true, riskPct: 0.01 } };
  assert.equal(plannedRiskOfTrade(t), 0.01); // 计划 1%
  assert.equal(realizedRiskOfTrade(t), 0.03); // 实际 3%（来自 pnlPct，不含 plan）
  assert.equal(realizedRiskOfTrade({ accountBefore: 10000, pnl: -250 }), 0.025); // |pnl|/account
  assert.equal(plannedRiskOfTrade({ pnlPct: -0.03 }), null); // 无 plan → 无计划风险
  assert.equal(realizedRiskOfTrade({ plan: { riskPct: 0.01 } }), null); // 无 pnlPct/|pnl| → 无实际风险
});

// ── normalizeTrade ───────────────────────────────────────────────────────────
test("normalizeTrade: 基础字段 + 风险分源 + isLoss", () => {
  const n = normalizeTrade({ id: 1, side: "LONG", pnl: -100, pnlPct: -0.02, entryTime: 0, exitTime: 1000 });
  assert.equal(n.id, "1"); // 数字 id → 字符串
  assert.equal(n.side, "long"); // 大写 → 小写
  assert.equal(n.entryMs, 0);
  assert.equal(n.exitMs, 1000);
  assert.equal(n.pnl, -100);
  assert.equal(n.isLoss, true);
  assert.equal(n.plannedRisk, null); // 无 plan
  assert.equal(n.realizedRisk, 0.02); // 来自 pnlPct
  assert.equal(n.hasPlan, false);
});

test("normalizeTrade: 非对象 / 缺字段 → 默认不抛", () => {
  const n = normalizeTrade(null);
  assert.equal(n.side, null);
  assert.equal(n.pnl, 0);
  assert.equal(n.isLoss, false);
  assert.equal(n.realizedRisk, null);
  assert.deepEqual(n.tags, []);
  // 字符串数字 pnl
  const n2 = normalizeTrade({ pnl: "-50" });
  assert.equal(n2.pnl, -50);
  assert.equal(n2.isLoss, true);
});

test("normalizeTrade: plan 有 stop 但无 riskPct → hasPlan true、plannedRisk null", () => {
  const n = normalizeTrade({ pnl: 10, pnlPct: 0.01, plan: { stop: 95 } });
  assert.equal(n.hasPlan, true);
  assert.equal(n.plannedRisk, null);
});
// ── 报复性交易 ──────────────────────────────────────────────────────────────
test("revengeCount: 亏损平仓后窗口内再开仓计 1；窗口外不计", () => {
  const within = norm([
    { id: "l", pnl: -100, pnlPct: -0.02, entryTime: 0, exitTime: 1000 },
    { id: "r", pnl: 50, pnlPct: 0.01, entryTime: 600000, exitTime: 700000 }, // 10min 后，窗口 1h 内
  ]);
  assert.equal(revengeCount(within), 1);
  const outside = norm([
    { id: "l", pnl: -100, pnlPct: -0.02, entryTime: 0, exitTime: 1000 },
    { id: "r", pnl: 50, pnlPct: 0.01, entryTime: 5 * 3600000, exitTime: 700000 }, // 5h 后，超窗口
  ]);
  assert.equal(revengeCount(outside), 0);
  // 无时间戳 → 不参与
  assert.equal(revengeCount(norm([{ id: "l", pnl: -1 }, { id: "r", pnl: 1 }])), 0);
});

test("detectRevenge: 1-2 笔 → warn，≥3 笔 → bad；0 笔 → []", () => {
  const two = norm([
    { id: "l", pnl: -100, pnlPct: -0.02, entryTime: 0, exitTime: 1000 },
    { id: "r1", pnl: 50, pnlPct: 0.01, entryTime: 2000, exitTime: 3000 },
    { id: "r2", pnl: 50, pnlPct: 0.01, entryTime: 4000, exitTime: 5000 },
  ]);
  const f2 = detectRevenge(two);
  assert.equal(f2.length, 1);
  assert.equal(f2[0].code, "revenge_trading");
  assert.equal(f2[0].level, "warn");
  assert.equal(f2[0].detail, 2);
  const three = norm([
    { id: "l", pnl: -100, pnlPct: -0.02, entryTime: 0, exitTime: 1000 },
    { id: "r1", pnl: 50, pnlPct: 0.01, entryTime: 2000, exitTime: 3000 },
    { id: "r2", pnl: 50, pnlPct: 0.01, entryTime: 4000, exitTime: 5000 },
    { id: "r3", pnl: 50, pnlPct: 0.01, entryTime: 6000, exitTime: 7000 },
  ]);
  const f3 = detectRevenge(three);
  assert.equal(f3[0].level, "bad");
  assert.equal(f3[0].detail, 3);
  assert.deepEqual(detectRevenge(norm([{ id: "x", pnl: 1, entryTime: 0, exitTime: 1 }])), []); // 空
});

// ── 亏损后加仓（tilting）──────────────────────────────────────────────────
test("tiltingCount: 窗口内且风险 > 中位×multiple 计 1", () => {
  const j = norm([
    { id: "a", pnl: -10, pnlPct: -0.01, entryTime: 0, exitTime: 1 }, // 亏损
    { id: "b", pnl: -30, pnlPct: -0.03, entryTime: 600000, exitTime: 2 }, // 窗口内，风险 0.03 > 中位0.01×2
    { id: "c", pnl: 10, pnlPct: 0.01, entryTime: 2 * DAY, exitTime: 3 },
    { id: "d", pnl: 10, pnlPct: 0.01, entryTime: 3 * DAY, exitTime: 4 },
    { id: "e", pnl: 10, pnlPct: 0.01, entryTime: 4 * DAY, exitTime: 5 },
  ]);
  assert.equal(tiltingCount(j), 1);
  const f = detectOversizedAfterLoss(j);
  assert.equal(f[0].code, "oversized_after_loss");
  assert.equal(f[0].level, "warn");
});

test("tiltingCount: 窗口内但风险未超中位×2 → 0；无风险数据 → 0", () => {
  const j = norm([
    { id: "a", pnl: -10, pnlPct: -0.01, entryTime: 0, exitTime: 1 },
    { id: "b", pnl: -10, pnlPct: -0.01, entryTime: 600000, exitTime: 2 }, // 0.01 不超 0.01×2
    { id: "c", pnl: 10, pnlPct: 0.01, entryTime: 2 * DAY, exitTime: 3 },
  ]);
  assert.equal(tiltingCount(j), 0);
  assert.equal(tiltingCount(norm([{ id: "x", pnl: 1 }])), 0); // 无 pnlPct/account → 中位 null
});

// ── 绝对过度下注 ───────────────────────────────────────────────────────────
test("oversizedCount: 风险 > 2% 计数；detectOversizedAbsolute 全小风险 → good sized_well", () => {
  const j = norm([
    { id: "a", pnl: -500, pnlPct: -0.05 }, // 0.05 > 0.02
    { id: "b", pnl: 10, pnlPct: 0.01 },
  ]);
  assert.equal(oversizedCount(j), 1);
  assert.equal(oversizedCount(norm([{ id: "b", pnl: 10, pnlPct: 0.02 }])), 0); // 0.02 不 > 0.02
  const f = detectOversizedAbsolute(j);
  assert.equal(f[0].code, "oversized_absolute");
  assert.equal(f[0].level, "warn");
  const good = detectOversizedAbsolute(norm([{ id: "b", pnl: 10, pnlPct: 0.01 }]));
  assert.equal(good[0].code, "sized_well");
  assert.equal(good[0].level, "good");
  assert.deepEqual(detectOversizedAbsolute(norm([{ id: "x", pnl: 1 }])), []); // 无风险数据 → []
});

// ── 无计划交易 ─────────────────────────────────────────────────────────────
test("unplannedCount + detectUnplanned: 比例≥0.5 → bad，<0.5 → warn，全有计划 → good", () => {
  assert.equal(unplannedCount(norm([{ pnl: 1 }, { pnl: 2 }, { pnl: 3, plan: { stop: 1 } }])), 2);
  const half = detectUnplanned(norm([{ pnl: 1 }, { pnl: 2 }, { pnl: 3, plan: { stop: 1 } }, { pnl: 4, plan: { stop: 1 } }]));
  assert.equal(half[0].level, "bad"); // 2/4 = 0.5
  const few = detectUnplanned(norm([{ pnl: 1 }, { pnl: 2, plan: { stop: 1 } }, { pnl: 3, plan: { stop: 1 } }, { pnl: 4, plan: { stop: 1 } }]));
  assert.equal(few[0].level, "warn"); // 1/4
  const all = detectUnplanned(norm([{ pnl: 1, plan: { stop: 1 } }, { pnl: 2, plan: { stop: 1 } }]));
  assert.equal(all[0].code, "planned_trades");
  assert.equal(all[0].level, "good");
});
// ── 停止滞后 / 扛单 ─────────────────────────────────────────────────────────
test("stoppedOutLateCount: 实际亏损 > 计划风险×1.5 计数", () => {
  const j = norm([
    { id: "1", pnl: -300, pnlPct: -0.03, plan: { stop: true, riskPct: 0.01 } }, // 0.03 > 0.01×1.5=0.015
    { id: "2", pnl: -100, pnlPct: -0.01, plan: { stop: true, riskPct: 0.01 } }, // 0.01 不超
  ]);
  assert.equal(stoppedOutLateCount(j), 1);
  const f = detectStoppedOutLate(j);
  assert.equal(f[0].code, "stopped_out_late");
  assert.equal(f[0].level, "warn");
  assert.equal(stoppedOutLateCount(norm([{ id: "x", pnl: -50, pnlPct: -0.01, plan: { riskPct: 0.02 } }])), 0);
});

// ── 过度交易（churn）───────────────────────────────────────────────────────
test("churnDayCount: 单日 >5 笔计 1 天；跨天不计", () => {
  const oneDay = norm(Array.from({ length: 6 }, (_, i) => ({ id: String(i), pnl: 1, pnlPct: 0.001, entryTime: 1000000 + i * 100 })));
  assert.equal(churnDayCount(oneDay), 1);
  assert.equal(detectChurn(oneDay)[0].code, "churn_days");
  const twoDays = norm([
    { id: "a", pnl: 1, entryTime: 0 },
    { id: "b", pnl: 1, entryTime: 100 },
    { id: "c", pnl: 1, entryTime: 200 },
    { id: "d", pnl: 1, entryTime: DAY },
    { id: "e", pnl: 1, entryTime: DAY + 100 },
    { id: "f", pnl: 1, entryTime: DAY + 200 },
  ]);
  assert.equal(churnDayCount(twoDays), 0);
});

// ── 连亏 ───────────────────────────────────────────────────────────────────
test("detectLossStreak: 连亏≥3 → warn；连亏 2 → 无；streaks 助手算最大连亏/连胜", () => {
  const three = norm([
    { id: "a", pnl: -1, entryTime: 0 },
    { id: "b", pnl: -1, entryTime: 1 },
    { id: "c", pnl: -1, entryTime: 2 },
    { id: "d", pnl: 1, entryTime: 3 },
  ]);
  const f = detectLossStreak(three);
  assert.equal(f[0].code, "long_loss_streak");
  assert.equal(f[0].detail, 3);
  assert.deepEqual(detectLossStreak(norm([{ id: "a", pnl: -1 }, { id: "b", pnl: -1 }])), []);
  assert.deepEqual(streaks(norm([{ id: "a", pnl: -1, entryTime: 0 }, { id: "b", pnl: 1, entryTime: 1 }, { id: "c", pnl: 1, entryTime: 2 }])), {
    maxLoss: 1,
    maxWin: 2,
  });
});
// ── disciplineScore / computeVerdict ───────────────────────────────────────
test("disciplineScore: 100 起按等级扣分、clamp [0,100]", () => {
  assert.equal(disciplineScore([]), 100);
  assert.equal(disciplineScore([{ level: "bad" }]), 82);
  assert.equal(disciplineScore([{ level: "warn" }]), 92);
  assert.equal(disciplineScore([{ level: "info" }]), 97);
  assert.equal(disciplineScore([{ level: "good" }]), 100);
  assert.equal(disciplineScore(Array(6).fill({ level: "bad" })), 0);
});

test("computeVerdict: 分档边界 + insufficient + 非投资建议", () => {
  assert.equal(computeVerdict(100, true).band, "excellent");
  assert.equal(computeVerdict(85, true).band, "excellent");
  assert.equal(computeVerdict(84, true).band, "healthy");
  assert.equal(computeVerdict(65, true).band, "healthy");
  assert.equal(computeVerdict(64, true).band, "needs_work");
  assert.equal(computeVerdict(40, true).band, "needs_work");
  assert.equal(computeVerdict(39, true).band, "chaotic");
  assert.equal(computeVerdict(null, false).band, "insufficient");
  assert.equal(computeVerdict(null, false).disciplineScore, null);
  assert.match(computeVerdict(100, true).summaryEn, /not advice/); // excellent 摘要带「非投资建议」
});

// ── runJournal 集成 ─────────────────────────────────────────────────────────
test("runJournal: 干净日记 → excellent / 100 / disciplined_trading", () => {
  // runJournal 内部归一，故传原始（raw）交易日
  const clean = [
    { id: "a", pnl: 10, pnlPct: 0.01, plan: { stop: true, riskPct: 0.01 }, entryTime: 0, exitTime: 1 },
    { id: "b", pnl: 12, pnlPct: 0.01, plan: { stop: true, riskPct: 0.01 }, entryTime: 2 * DAY, exitTime: 3 },
    { id: "c", pnl: -8, pnlPct: -0.01, plan: { stop: true, riskPct: 0.01 }, entryTime: 4 * DAY, exitTime: 5 },
    { id: "d", pnl: 15, pnlPct: 0.02, plan: { stop: true, riskPct: 0.02 }, entryTime: 6 * DAY, exitTime: 7 },
    { id: "e", pnl: 9, pnlPct: 0.01, plan: { stop: true, riskPct: 0.01 }, entryTime: 8 * DAY, exitTime: 9 },
  ];
  const r = runJournal(clean);
  assert.equal(r.ok, true);
  assert.equal(r.disciplineScore, 100);
  assert.equal(r.verdict.band, "excellent");
  assert.ok(r.flags.some((f) => f.code === "disciplined_trading"));
  assert.equal(r.suggestions.length, 1);
});

test("runJournal: 脏日记 → 多红旗 + chaotic + flag 排序", () => {
  const dirty = [
    { id: "1", pnl: -100, pnlPct: -0.05, entryTime: 0, exitTime: 1000 },
    { id: "2", pnl: -150, pnlPct: -0.06, entryTime: 600000, exitTime: 700000 },
    { id: "3", pnl: -120, pnlPct: -0.04, entryTime: 1200000, exitTime: 1300000 },
    { id: "4", pnl: -80, pnlPct: -0.03, entryTime: 1800000, exitTime: 1900000 },
    { id: "5", pnl: 50, pnlPct: 0.01, entryTime: 2400000, exitTime: 2500000 },
  ];
  const r = runJournal(dirty);
  assert.equal(r.ok, true);
  assert.ok(r.disciplineScore < 40);
  assert.equal(r.verdict.band, "chaotic");
  assert.ok(r.flags.some((f) => f.code === "revenge_trading"));
  assert.ok(r.flags.some((f) => f.code === "long_loss_streak"));
  assert.ok(r.suggestions.length >= 2);
  const levels = r.flags.map((f) => f.level);
  const rank = { good: 0, info: 1, warn: 2, bad: 3 };
  assert.deepEqual(levels, [...levels].sort((a, b) => rank[a] - rank[b]));
});

test("runJournal: 空 / 非数组 / 过少样本 → insufficient、graceful", () => {
  assert.equal(runJournal([]).ok, false);
  assert.equal(runJournal([]).verdict.band, "insufficient");
  assert.equal(runJournal([]).disciplineScore, null);
  assert.equal(runJournal({}).ok, false);
  assert.equal(runJournal(null).ok, false);
  assert.equal(runJournal([1, 2, 3, 4]).ok, false);
  assert.equal(runJournal([1, 2, 3, 4]).verdict.band, "insufficient");
});

test("runJournal: 阈值可整组覆盖", () => {
  const j = norm([{ id: "l", pnl: -1, pnlPct: -0.01, entryTime: 0, exitTime: 1 }, { id: "r", pnl: 1, pnlPct: 0.01, entryTime: 500, exitTime: 2 }]);
  assert.equal(revengeCount(j, THRESHOLDS), 1);
  assert.equal(revengeCount(j, { ...THRESHOLDS, revengeWindowMs: 100 }), 0);
});

// ── LLM 接地（反幻觉）──────────────────────────────────────────────────────
test("buildJournalContext + SystemPrompt: 含事实 + 反幻觉 + 非投资建议", () => {
  const audit = runJournal([
    { id: "a", pnl: -300, pnlPct: -0.03, plan: { stop: true, riskPct: 0.01 }, entryTime: 0, exitTime: 1 },
    { id: "b", pnl: 10, pnlPct: 0.01, plan: { stop: true, riskPct: 0.01 }, entryTime: 2 * DAY, exitTime: 3 },
    { id: "c", pnl: 10, pnlPct: 0.01, plan: { stop: true, riskPct: 0.01 }, entryTime: 4 * DAY, exitTime: 5 },
    { id: "d", pnl: 10, pnlPct: 0.01, plan: { stop: true, riskPct: 0.01 }, entryTime: 6 * DAY, exitTime: 7 },
    { id: "e", pnl: 10, pnlPct: 0.01, plan: { stop: true, riskPct: 0.01 }, entryTime: 8 * DAY, exitTime: 9 },
  ]);
  const ctx = buildJournalContext(audit);
  assert.match(ctx, /TRADING JOURNAL BEHAVIOUR AUDIT/);
  assert.match(ctx, /deterministic/);
  assert.match(ctx, /Behavioural counts/);
  const sys = buildJournalSystemPrompt(ctx);
  assert.match(sys, /never fabricate/i);
  assert.match(sys, /not investment advice/i);
  assert.match(sys, /\[Trading journal\]/);
  assert.ok(sys.endsWith(ctx));
  assert.match(buildJournalSystemPrompt(ctx, { lang: "zh" }), /中文/);
  const one = buildJournalPrompt(audit, {});
  assert.ok(one.audit && one.context && one.system);
  assert.doesNotThrow(() => buildJournalContext(null));
});