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

console.log(`\n  ${passed} tests passed`);
