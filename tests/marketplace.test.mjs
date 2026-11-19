// tests/marketplace.test.mjs — 策略市场 / 创作者生态（手册 §8）
import assert from "node:assert/strict";
import {
  computeSplit,
  splitForTier,
  transitionReview,
  canTransition,
  settlementDueAt,
  plagiarismFlag,
  isEligibleForListing,
  buildStrategySubmission,
  listMySubmissions,
  SUBMISSION_NAME_MAX,
  SUBMISSION_DESC_MAX,
  REVIEW_STATES,
  CREATOR_TIERS,
  PLAGIARISM_THRESHOLD,
  RISK_LEVELS,
} from "../lib/marketplace.js";

let passed = 0;
const t = (name, fn) => { fn(); passed++; console.log("  ✓ " + name); };

// ── 分润守恒 ──
t("computeSplit：平台+创作者+推广者 恒等于总额（余数归平台，不丢钱）", () => {
  for (const c of [0, 1, 99, 100, 101, 199, 3000, 12345]) {
    const r = computeSplit(c);
    assert.ok(r, `总额 ${c} 应可分`);
    assert.equal(r.platformCents + r.creatorCents + r.promoterCents, c, `${c} 守恒`);
  }
});

t("computeSplit：非法/负 → null", () => {
  assert.equal(computeSplit(-1), null);
  assert.equal(computeSplit("abc"), null);
  assert.equal(computeSplit(undefined), null);
});

t("splitForTier：阶梯递增（创作者分成随销售上升）", () => {
  assert.equal(splitForTier(0).label, "starter");
  assert.equal(splitForTier(49).label, "starter");
  assert.equal(splitForTier(50).label, "growing");
  assert.equal(splitForTier(199).label, "growing");
  assert.equal(splitForTier(200).label, "top");
  // 高阶创作者分成更高（锁留存）
  assert.ok(splitForTier(200).creator > splitForTier(0).creator);
});

t("默认分润 50/30/20", () => {
  const s = splitForTier(0);
  assert.equal(s.platform, 0.5);
  assert.equal(s.creator, 0.3);
  assert.equal(s.promoter, 0.2);
  assert.equal(s.platform + s.creator + s.promoter, 1);
});

// ── 审核状态机 ──
t("transitionReview：合法转移 + 幂等 + 非法拒绝", () => {
  assert.equal(transitionReview("submitted", "pending").state, "pending");
  assert.equal(transitionReview("pending", "approved").state, "approved");
  assert.equal(transitionReview("approved", "offlined").state, "offlined"); // 违规可下线
  assert.equal(transitionReview("offlined", "submitted").state, "submitted"); // 整改可重提
  assert.equal(transitionReview("pending", "pending").changed, false);        // 幂等
  const bad = transitionReview("approved", "submitted");
  assert.equal(bad.ok, false, "approved 不可直接回 submitted");
});

t("canTransition：白名单", () => {
  assert.ok(canTransition("submitted", "pending"));
  assert.ok(!canTransition("rejected", "approved")); // 拒了不能直接过，须重提
  assert.ok(!canTransition("unknown", "approved"));
});

t("REVIEW_STATES 含 5 态", () => {
  assert.equal(REVIEW_STATES.length, 5);
  assert.ok(REVIEW_STATES.includes("offlined"));
});

// ── 结算 T+30 ──
t("settlementDueAt：默认 T+30；非法日期 → null", () => {
  const due = settlementDueAt("2026-01-01T00:00:00Z");
  assert.match(due, /^2026-01-31/); // +30 天
  assert.equal(settlementDueAt("not-a-date"), null);
});

// ── 抄袭闸门 ──
t("plagiarismFlag：≥阈值 high / ≥0.6 review / 其余 ok / 非数 unknown", () => {
  assert.equal(plagiarismFlag(PLAGIARISM_THRESHOLD).level, "high");
  assert.equal(plagiarismFlag(0.9).flagged, true);
  assert.equal(plagiarismFlag(0.7).level, "review");
  assert.equal(plagiarismFlag(0.1).flagged, false);
  assert.equal(plagiarismFlag("x").level, "unknown");
});

// ── 上架准入 ──
t("isEligibleForListing：须带风险等级 + 假设清单 + 回测样本", () => {
  const ok = isEligibleForListing({ riskLevel: "medium", assumptions: ["佣金$1", "滑点0.1%"], trades: 100 });
  assert.equal(ok.eligible, true);
  assert.equal(ok.gaps.length, 0);

  const bad = isEligibleForListing({});
  assert.equal(bad.eligible, false);
  assert.ok(bad.gaps.includes("missing_riskLevel"));
  assert.ok(bad.gaps.includes("missing_assumptions"));
  assert.ok(bad.gaps.includes("missing_backtest_sample"));

  // 风险等级非法 → 不可上架
  assert.equal(isEligibleForListing({ riskLevel: "x", assumptions: ["a"], trades: 5 }).eligible, false);
  assert.equal(RISK_LEVELS.length, 4);
});

// ── 投稿构建 buildStrategySubmission（POST /api/marketplace 用）──
function validBody() {
  return {
    name: "双均线趋势跟踪",
    category: "趋势",
    riskLevel: "medium",
    assumptions: ["佣金 $1/手", "滑点 0.1%"],
    backtest: { sharpe: 1.8, maxDD: 12, winRate: 62, trades: 45 },
  };
}

t("buildStrategySubmission：合法 → ok + 记录列完整 + status=submitted", () => {
  const r = buildStrategySubmission(validBody());
  assert.equal(r.ok, true);
  assert.equal(r.status, "submitted");
  assert.equal(r.record.strategy_name, "双均线趋势跟踪");
  assert.equal(r.record.category, "趋势");
  assert.equal(r.record.risk_level, "medium");
  assert.deepEqual(r.record.assumptions, ["佣金 $1/手", "滑点 0.1%"]);
  assert.equal(r.record.backtest.trades, 45);
  assert.equal(r.record.similarity_score, null, "未提供相似度 → null");
  // 记录绝不夹带 creator_email（归属由端点 resolveEmail 并入）
  assert.equal(r.record.creator_email, undefined);
});

t("buildStrategySubmission：高相似度 → status=pending（进人审）", () => {
  const r = buildStrategySubmission({ ...validBody(), similarity: PLAGIARISM_THRESHOLD });
  assert.equal(r.ok, true);
  assert.equal(r.status, "pending");
  assert.equal(r.plagiarism.level, "high");
});

t("buildStrategySubmission：低/中相似度 → status=submitted", () => {
  assert.equal(buildStrategySubmission({ ...validBody(), similarity: 0.7 }).status, "submitted");
  assert.equal(buildStrategySubmission({ ...validBody(), similarity: 0.1 }).status, "submitted");
});

t("buildStrategySubmission：各缺字段 → 对应 422 机器码", () => {
  assert.equal(buildStrategySubmission({ ...validBody(), name: "  " }).error, "missing_name");
  assert.equal(buildStrategySubmission({ ...validBody(), name: "x".repeat(SUBMISSION_NAME_MAX + 1) }).error, "name_too_long");
  assert.equal(buildStrategySubmission({ ...validBody(), category: "" }).error, "missing_category");
  assert.equal(buildStrategySubmission({ ...validBody(), riskLevel: "x" }).error, "invalid_riskLevel");
  assert.equal(buildStrategySubmission({ ...validBody(), assumptions: [] }).error, "missing_assumptions");
  assert.equal(buildStrategySubmission({ ...validBody(), backtest: { trades: 0 } }).error, "missing_backtest_sample");
  // 全空
  assert.equal(buildStrategySubmission({}).error, "missing_name");
});

t("buildStrategySubmission：assumptions 归一（过滤空白/非字符串）", () => {
  const r = buildStrategySubmission({ ...validBody(), assumptions: ["a", "  ", 5, "", "b"] });
  assert.deepEqual(r.record.assumptions, ["a", "b"]);
});

t("buildStrategySubmission：回测样本数回退 top-level trades", () => {
  const b = validBody();
  delete b.backtest;
  b.trades = 30;
  assert.equal(buildStrategySubmission(b).ok, true);
});

t("buildStrategySubmission：描述截断到 SUBMISSION_DESC_MAX", () => {
  const r = buildStrategySubmission({ ...validBody(), description: "x".repeat(SUBMISSION_DESC_MAX + 500) });
  assert.equal(r.record.description.length, SUBMISSION_DESC_MAX);
});

t("buildStrategySubmission：兼容 snake_case 字段", () => {
  const r = buildStrategySubmission({
    strategy_name: "Mean Rev",
    strategy_category: "均值回归",
    risk_level: "low",
    assumptions: ["slippage 0.1%"],
    trades: 20,
  });
  assert.equal(r.ok, true);
  assert.equal(r.record.strategy_name, "Mean Rev");
  assert.equal(r.record.risk_level, "low");
});

t("buildStrategySubmission：非对象输入安全返回 missing_name（不抛）", () => {
  assert.equal(buildStrategySubmission(null).error, "missing_name");
  assert.equal(buildStrategySubmission(undefined).error, "missing_name");
  assert.equal(buildStrategySubmission(42).error, "missing_name");
});

// ── listMySubmissions（GET 列表纯映射层；列对齐 strategy_submissions 真实表）──
t("listMySubmissions：非数组 / 非对象行安全返回空（不抛）", () => {
  assert.deepEqual(listMySubmissions(null), { count: 0, submissions: [] });
  assert.deepEqual(listMySubmissions(undefined), { count: 0, submissions: [] });
  assert.deepEqual(listMySubmissions("x"), { count: 0, submissions: [] });
  assert.deepEqual(listMySubmissions([null, 42]), { count: 0, submissions: [] });
});

t("listMySubmissions：submitted_at 倒序（最新在前）+ 默认 limit 20", () => {
  const rows = Array.from({ length: 25 }, (_, i) => ({
    id: i + 1,
    strategy_name: "S" + i,
    status: "submitted",
    submitted_at: `2026-01-${String((i % 28) + 1).padStart(2, "0")}`,
  }));
  const r = listMySubmissions(rows);
  assert.equal(r.count, 20, "默认截断到 20");
  assert.equal(r.submissions[0].id, 25, "最新在前（id 大在前）");
});

t("listMySubmissions：limit 可覆盖 + 硬上限 100", () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({ id: i, submitted_at: "2026-01-01" }));
  assert.equal(listMySubmissions(rows, { limit: 3 }).count, 3);
  assert.equal(listMySubmissions(rows, { limit: 500 }).count, 10, "不超过实际行数");
});

t("listMySubmissions：映射脱去重文本（description/assumptions/backtest 不回）", () => {
  const r = listMySubmissions([
    {
      id: 1,
      strategy_name: "A",
      status: "rejected",
      review_note: "note",
      similarity_score: 0.9,
      submitted_at: "2026-01-01",
      reviewed_at: "2026-01-02",
      // 重文本：列表视图必须脱去
      description: "secret text",
      assumptions: ["a"],
      backtest: { sharpe: 1 },
    },
  ]);
  assert.equal(r.submissions[0].strategy_name, "A");
  assert.equal(r.submissions[0].status, "rejected");
  assert.equal(r.submissions[0].review_note, "note");
  assert.equal(r.submissions[0].similarity_score, 0.9);
  assert.equal(r.submissions[0].submitted_at, "2026-01-01");
  assert.equal(r.submissions[0].reviewed_at, "2026-01-02");
  assert.equal(r.submissions[0].description, undefined, "不回重文本");
  assert.equal(r.submissions[0].assumptions, undefined, "不回重文本");
  assert.equal(r.submissions[0].backtest, undefined, "不回重文本");
  // 不存在于真实表的列不应被映射
  assert.equal(r.submissions[0].sales, undefined, "真实表无 sales 列");
  assert.equal(r.submissions[0].revenue_cents, undefined, "真实表无 revenue_cents 列");
});

t("listMySubmissions：缺字段给安全默认（status=submitted、相似度 null）", () => {
  const r = listMySubmissions([{}]);
  assert.equal(r.submissions[0].status, "submitted");
  assert.equal(r.submissions[0].similarity_score, null);
  assert.equal(r.submissions[0].review_note, null);
  assert.equal(r.submissions[0].id, null);
});

console.log(`\n  ${passed} tests passed`);
