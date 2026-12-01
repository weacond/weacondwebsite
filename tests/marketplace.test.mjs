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
  listApprovedStrategies,
  strategyMetrics,
  isStrategyOwned,
  countStrategiesOwned,
  listOwnedStrategyIds,
  recordStrategySale,
  formatCents,
  OWNED_SALE_TYPES,
  SUBMISSION_NAME_MAX,
  SUBMISSION_DESC_MAX,
  REVIEW_STATES,
  CREATOR_TIERS,
  PLAGIARISM_THRESHOLD,
  RISK_LEVELS,
  normalizeIntegrityFingerprint,
  attachIntegrityFingerprint,
  normalizeAuditSummary,
  buildTrustVerdict,
  buildTrustExplanation,
  buildStrategyAiQuestion,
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

// ── listApprovedStrategies（§8 公共目录：仅 approved + 零 PII + 回测只露数字 + 可选 price）──
t("listApprovedStrategies：非数组 / 非对象行安全返回空（不抛）", () => {
  assert.deepEqual(listApprovedStrategies(null), { count: 0, total: 0, strategies: [] });
  assert.deepEqual(listApprovedStrategies(undefined), { count: 0, total: 0, strategies: [] });
  assert.deepEqual(listApprovedStrategies([null, 42, "x", {}]), { count: 0, total: 0, strategies: [] });
});

t("listApprovedStrategies：只展示 approved，其余状态一律不上架", () => {
  const rows = [
    { id: 1, status: "approved", strategy_name: "A", sales_count: 3 },
    { id: 2, status: "submitted", strategy_name: "B", sales_count: 99 },
    { id: 3, status: "pending", strategy_name: "C", sales_count: 99 },
    { id: 4, status: "rejected", strategy_name: "D", sales_count: 99 },
    { id: 5, status: "offlined", strategy_name: "E", sales_count: 99 },
  ];
  const r = listApprovedStrategies(rows);
  assert.equal(r.count, 1, "仅 approved 上架");
  assert.equal(r.total, 1);
  assert.equal(r.strategies[0].strategy_name, "A");
});

t("listApprovedStrategies：隐私不变量——绝不回传 PII / 私有重文本", () => {
  const rows = [
    {
      id: 7,
      status: "approved",
      strategy_name: "双均线",
      category: "趋势",
      risk_level: "medium",
      author_handle: "traderX",
      creator_email: "creator@secret.com",
      description: "这是不该出现在公共目录的私有描述",
      assumptions: ["佣金 $1/手", "滑点 0.1%"],
      backtest: { sharpe: 1.8, maxDD: 12, winRate: 62, trades: 45 },
      sales_count: 10,
      price_cents: 1900,
    },
  ];
  const out = listApprovedStrategies(rows).strategies[0];
  // 公开字段
  assert.equal(out.strategy_name, "双均线");
  assert.equal(out.author, "traderX", "作者 handle 可见（非 email）");
  assert.equal(out.sales_count, 10);
  assert.equal(out.price_cents, 1900);
  assert.deepEqual(out.backtest, { sharpe: 1.8, maxDD: 12, winRate: 62, trades: 45 });
  // 隐私/重文本绝不出现
  assert.equal(out.creator_email, undefined, "绝不含 creator_email");
  assert.equal(out.description, undefined, "绝不含私有 description");
  assert.equal(out.assumptions, undefined, "绝不含 assumptions");
});

t("listApprovedStrategies：默认按销量降序；sort=recency 按新近", () => {
  const rows = [
    { id: 1, status: "approved", strategy_name: "low", sales_count: 1, approved_at: "2026-01-01" },
    { id: 2, status: "approved", strategy_name: "high", sales_count: 50, approved_at: "2026-02-01" },
    { id: 3, status: "approved", strategy_name: "mid", sales_count: 10, approved_at: "2026-03-01" },
  ];
  const bySales = listApprovedStrategies(rows).strategies.map((s) => s.strategy_name);
  assert.deepEqual(bySales, ["high", "mid", "low"], "默认销量降序");
  const byRecency = listApprovedStrategies(rows, { sort: "recency" }).strategies.map((s) => s.strategy_name);
  assert.deepEqual(byRecency, ["mid", "high", "low"], "recency 按 approved_at 降序");
});

t("listApprovedStrategies：price_cents 前向兼容（缺省 null=免费 / camelCase 别名 / 非有限→null / 负→0）", () => {
  const rows = [
    { id: 1, status: "approved", strategy_name: "free" },
    { id: 2, status: "approved", strategy_name: "camel", priceCents: 2500 },
    { id: 3, status: "approved", strategy_name: "bad", price_cents: "abc" },
    { id: 4, status: "approved", strategy_name: "neg", price_cents: -50 },
  ];
  const out = listApprovedStrategies(rows).strategies;
  const by = Object.fromEntries(out.map((s) => [s.strategy_name, s.price_cents]));
  assert.equal(by.free, null, "缺省 null=免费/未定价");
  assert.equal(by.camel, 2500, "camelCase priceCents 别名");
  assert.equal(by.bad, null, "非有限→null");
  assert.equal(by.neg, 0, "负数钳到 0");
});

t("listApprovedStrategies：limit 生效（默认 20，上限 100）", () => {
  const rows = Array.from({ length: 25 }, (_, i) => ({
    id: i,
    status: "approved",
    strategy_name: "S" + i,
    sales_count: i,
  }));
  assert.equal(listApprovedStrategies(rows).count, 20, "默认 20");
  assert.equal(listApprovedStrategies(rows, { limit: 5 }).count, 5, "显式 5");
  assert.equal(listApprovedStrategies(rows, { limit: 500 }).count, 25, "超上限取全部（此处 25）");
});

// ── 所有权 / 购买（§8 权益；复用 strategy_sales，PII 安全）──
const SALES = [
  { email: "a@x.com", strategy_id: "s1", amount_cents: 1999, sale_type: "one_time", stripe_payment_id: "pay_1" },
  { email: "a@x.com", strategy_id: "s2", amount_cents: 499, sale_type: "subscription" },
  { email: "a@x.com", strategy_id: "s1", amount_cents: -1999, sale_type: "refund" }, // 退款冲销 s1
  { email: "b@x.com", strategy_id: "s1", amount_cents: 1999, sale_type: "one_time" },
  { email: "a@x.com", strategy_id: "s3", amount_cents: 0, sale_type: "one_time" }, // 免费认领
];

t("isStrategyOwned：非退款匹配即拥有；退款冲销则不再拥有", () => {
  assert.equal(isStrategyOwned("a@x.com", "s2", SALES), true, "s2 有 one_time 行 → 拥有");
  assert.equal(isStrategyOwned("a@x.com", "s3", SALES), true, "免费认领也算拥有");
  assert.equal(isStrategyOwned("a@x.com", "s1", SALES), false, "s1 被退款冲销 → 不再拥有");
  assert.equal(isStrategyOwned("a@x.com", "s9", SALES), false, "无行 → 不拥有");
});

t("isStrategyOwned：邮件大小写不敏感；缺 email/id → false", () => {
  assert.equal(isStrategyOwned("A@X.COM", "s2", SALES), true, "大小写不敏感");
  assert.equal(isStrategyOwned("", "s2", SALES), false, "空 email → false");
  assert.equal(isStrategyOwned("a@x.com", null, SALES), false, "空 id → false");
  assert.equal(isStrategyOwned("a@x.com", "s2"), false, "无 rows → false");
});

t("countStrategiesOwned：去重计数，排除退款 + 他人", () => {
  // a 拥有 s2、s3（s1 退款、s9 无）→ 2
  assert.equal(countStrategiesOwned("a@x.com", SALES), 2, "a: s2+s3=2（s1 退款不计）");
  assert.equal(countStrategiesOwned("b@x.com", SALES), 1, "b: 仅 s1");
  assert.equal(countStrategiesOwned("", SALES), 0, "空 email → 0");
  assert.equal(countStrategiesOwned("a@x.com", null), 0, "无 rows → 0");
});

t("listOwnedStrategyIds：退款撤销 + 去重，且 count === 列表长度（单一事实源一致）", () => {
  const a = listOwnedStrategyIds("a@x.com", SALES).sort();
  assert.deepEqual(a, ["s2", "s3"], "a: s1 退款撤销、s9 无 → 仅 s2,s3");
  assert.deepEqual(listOwnedStrategyIds("b@x.com", SALES), ["s1"], "b: 仅 s1");
  assert.deepEqual(listOwnedStrategyIds("nobody@x.com", SALES), [], "无购买 → 空");
  // 一致性：count 恒等于列表长度
  assert.equal(countStrategiesOwned("a@x.com", SALES), listOwnedStrategyIds("a@x.com", SALES).length, "count===len(a)");
  assert.equal(countStrategiesOwned("b@x.com", SALES), listOwnedStrategyIds("b@x.com", SALES).length, "count===len(b)");
});

t("recordStrategySale：合法行 + 幂等键", () => {
  const r = recordStrategySale({ strategy_id: "s1", email: "a@x.com", amount_cents: 1999, stripe_payment_id: "pay_1" });
  assert.equal(r.ok, true);
  assert.deepEqual(r.row, { strategy_id: "s1", email: "a@x.com", amount_cents: 1999, sale_type: "one_time", stripe_payment_id: "pay_1" });
  assert.equal(r.idempotencyKey, "pay_1");
  assert.equal(recordStrategySale({ strategy_id: "s1", email: "a@x.com" }).idempotencyKey, null, "无 stripe id → 幂等键 null");
});

t("recordStrategySale：校验失败路径", () => {
  assert.equal(recordStrategySale({ email: "a@x.com" }).error, "missing_strategy_id");
  assert.equal(recordStrategySale({ strategy_id: "s1" }).error, "missing_email");
  assert.equal(recordStrategySale({ strategy_id: "s1", email: "a@x.com", sale_type: "bad" }).error, "bad_sale_type");
  assert.equal(recordStrategySale({ strategy_id: "s1", email: "a@x.com", amount_cents: -5 }).error, "negative_amount", "非退款负额拒绝");
});

t("recordStrategySale：退款金额统一记负", () => {
  const r = recordStrategySale({ strategy_id: "s1", email: "a@x.com", sale_type: "refund", amount_cents: 1999 });
  assert.equal(r.ok, true);
  assert.equal(r.row.amount_cents, -1999, "退款记负");
  assert.equal(r.row.sale_type, "refund");
});

t("formatCents：整数美分 → 美元显示；0/负/非数 → null", () => {
  assert.equal(formatCents(1999), "$19.99");
  assert.equal(formatCents(499), "$4.99");
  assert.equal(formatCents(0), null, "0 → 免费");
  assert.equal(formatCents(-100), null, "负 → null");
  assert.equal(formatCents(null), null);
  assert.equal(formatCents(undefined), null);
  assert.equal(formatCents("abc"), null, "非数 → null");
});

t("OWNED_SALE_TYPES：含 one_time/subscription，排除 refund", () => {
  assert.ok(OWNED_SALE_TYPES.includes("one_time"));
  assert.ok(OWNED_SALE_TYPES.includes("subscription"));
  assert.ok(!OWNED_SALE_TYPES.includes("refund"), "refund 非所有权");
});

// ── 执行模型嵌套 buildStrategySubmission（可选携带可执行规范，免迁移入 backtest jsonb）──
t("buildStrategySubmission：合法可执行 → 嵌套校验/夹紧后的规范", () => {
  const r = buildStrategySubmission({ ...validBody(), executable: { strategyKey: "ma_cross", params: { fast: 999, slow: 1 } } });
  assert.equal(r.ok, true);
  assert.equal(r.executable, "ma_cross");
  assert.equal(r.record.backtest.executable.strategyKey, "ma_cross");
  assert.equal(r.record.backtest.executable.params.fast, 60, "fast 999 夹到上界 60");
  assert.equal(r.record.backtest.executable.params.slow, 10, "slow 1 夹到下界 10");
});
t("buildStrategySubmission：未知 key → 不附 executable（绝不放行未知策略）", () => {
  const r = buildStrategySubmission({ ...validBody(), executable: { strategyKey: "nope_strategy", params: { fast: 20 } } });
  assert.equal(r.ok, true, "投稿本身仍受理");
  assert.equal(r.executable, null);
  assert.equal(r.record.backtest.executable, undefined);
});
t("buildStrategySubmission：旧投稿（无可执行规范）→ 不附 executable（向后兼容）", () => {
  const r = buildStrategySubmission(validBody());
  assert.equal(r.ok, true);
  assert.equal(r.executable, null);
  assert.equal(r.record.backtest.executable, undefined);
});
t("buildStrategySubmission：非对象 executable 安全忽略", () => {
  const r = buildStrategySubmission({ ...validBody(), executable: "not-an-object" });
  assert.equal(r.ok, true);
  assert.equal(r.executable, null);
});
t("buildStrategySubmission：兼容 top-level strategyKey + params", () => {
  const r = buildStrategySubmission({ ...validBody(), strategyKey: "rsi", params: { period: 14, oversold: 30 } });
  assert.equal(r.executable, "rsi");
  assert.equal(r.record.backtest.executable.strategyKey, "rsi");
  assert.equal(r.record.backtest.executable.params.oversold, 30);
});
t("buildStrategySubmission：可执行规范只留注册表声明的参数（剔除杂项）", () => {
  const r = buildStrategySubmission({ ...validBody(), executable: { strategyKey: "ma_cross", params: { fast: 20, junk: 1, evil: "x" } } });
  const keys = Object.keys(r.record.backtest.executable.params).sort().join(",");
  assert.equal(keys, "fast,slow", "只回 fast,slow；junk/evil 被剔除");
});

// ── listApprovedStrategies：执行模型 entitlement gate（仅免费暴露 executable）──
t("listApprovedStrategies：免费策略暴露经校验/夹紧的 executable（可复现）", () => {
  const rows = [
    { id: 1, status: "approved", strategy_name: "free-ma", backtest: { sharpe: 1.5, maxDD: 10, winRate: 55, trades: 40, executable: { strategyKey: "ma_cross", params: { fast: 15, slow: 40 } } } },
    { id: 2, status: "approved", strategy_name: "free-clamp", backtest: { sharpe: 1.2, executable: { strategyKey: "rsi", params: { period: 999, oversold: 30 } } } },
  ];
  const out = listApprovedStrategies(rows).strategies;
  const by = Object.fromEntries(out.map((s) => [s.strategy_name, s]));
  assert.equal(by["free-ma"].backtest.executable.strategyKey, "ma_cross");
  assert.equal(by["free-ma"].backtest.executable.params.fast, 15);
  assert.equal(by["free-clamp"].backtest.executable.params.period, 30, "免费行也夹紧：period 999 → 上界 30");
});
t("listApprovedStrategies：付费策略绝不暴露 executable（配方保密，须先购买）", () => {
  const rows = [
    { id: 1, status: "approved", strategy_name: "paid", price_cents: 1900, backtest: { sharpe: 2.0, executable: { strategyKey: "ma_cross", params: { fast: 10, slow: 30 } } } },
  ];
  const out = listApprovedStrategies(rows).strategies[0];
  assert.equal(out.price_cents, 1900);
  assert.equal(out.backtest.executable, undefined, "付费策略配方保密");
  assert.deepEqual(out.backtest, { sharpe: 2.0, maxDD: null, winRate: null, trades: null }, "仍只露数字指标");
});
t("listApprovedStrategies：免费但 executable 非法（未知 key）→ 不暴露", () => {
  const rows = [
    { id: 1, status: "approved", strategy_name: "free-bad", backtest: { sharpe: 1.0, executable: { strategyKey: "nope_strategy", params: {} } } },
  ];
  const out = listApprovedStrategies(rows).strategies[0];
  assert.equal(out.backtest.executable, undefined, "未知 key 绝不暴露");
});
t("listApprovedStrategies：免费但 executable 缺 key → 不暴露", () => {
  const rows = [
    { id: 1, status: "approved", strategy_name: "free-nokey", backtest: { sharpe: 1.0, executable: { params: { fast: 10 } } } },
  ];
  const out = listApprovedStrategies(rows).strategies[0];
  assert.equal(out.backtest.executable, undefined, "无 strategyKey 不暴露");
});

t("listApprovedStrategies：0 分（零价）也视为免费 → 暴露 executable", () => {
  const rows = [
    { id: 1, status: "approved", strategy_name: "zero", price_cents: 0, backtest: { sharpe: 1.1, executable: { strategyKey: "rsi", params: { period: 14 } } } },
  ];
  const out = listApprovedStrategies(rows).strategies[0];
  assert.equal(out.price_cents, 0);
  assert.equal(out.backtest.executable.strategyKey, "rsi", "0 分 = 免费 = 可复现");
});

// ── strategyMetrics：嵌套投影 → 扁平指标（单一事实源，防 banner 误读扁平路径）──
t("strategyMetrics：嵌套 backtest → 扁平指标（key 对齐 sharpe/maxDD/winRate/trades）", () => {
  const m = strategyMetrics({ backtest: { sharpe: 1.8, maxDD: 12, winRate: 62, trades: 45 } });
  assert.deepEqual(m, { sharpe: 1.8, maxDD: 12, winRate: 62, trades: 45 });
});
t("strategyMetrics：缺 backtest / null / 非对象 → 全 null（防御式，不抛）", () => {
  assert.deepEqual(strategyMetrics(null), { sharpe: null, maxDD: null, winRate: null, trades: null });
  assert.deepEqual(strategyMetrics({}), { sharpe: null, maxDD: null, winRate: null, trades: null });
  assert.deepEqual(strategyMetrics({ backtest: "nope" }), { sharpe: null, maxDD: null, winRate: null, trades: null });
  assert.deepEqual(strategyMetrics(42), { sharpe: null, maxDD: null, winRate: null, trades: null });
});
t("strategyMetrics：缺部分字段 → 该字段 null（不抛、不串味）", () => {
  const m = strategyMetrics({ backtest: { sharpe: 1.0 } });
  assert.equal(m.sharpe, 1.0);
  assert.equal(m.maxDD, null);
  assert.equal(m.winRate, null);
  assert.equal(m.trades, null);
});

// ── 完整性指纹：normalizeIntegrityFingerprint + buildStrategySubmission 落库 + listApprovedStrategies 透出 ──
// 设计：指纹只是 64 位 SHA-256（不含数据/配方），故免费/付费均透出；缺省/非法 → 省略（向后兼容，既有投影测试保持绿）。
const FP64 = "0123456789abcdef".repeat(4); // 64 位小写十六进制

t("normalizeIntegrityFingerprint：合法 64 位十六进制 → 归一小写", () => {
  assert.equal(normalizeIntegrityFingerprint(FP64), FP64);
  assert.equal(normalizeIntegrityFingerprint(FP64.toUpperCase()), FP64, "大写 → 小写归一");
  assert.equal(normalizeIntegrityFingerprint("  " + FP64 + "  "), FP64, "前后空白 trim");
});
t("normalizeIntegrityFingerprint：非法（长度/字符/非字符串）→ null", () => {
  assert.equal(normalizeIntegrityFingerprint("abc"), null, "太短");
  assert.equal(normalizeIntegrityFingerprint("g".repeat(64)), null, "非十六进制字符");
  assert.equal(normalizeIntegrityFingerprint(FP64.slice(0, 63)), null, "63 位");
  assert.equal(normalizeIntegrityFingerprint(FP64 + "f"), null, "65 位");
  assert.equal(normalizeIntegrityFingerprint(null), null);
  assert.equal(normalizeIntegrityFingerprint(undefined), null);
  assert.equal(normalizeIntegrityFingerprint(12345), null, "非字符串");
});
t("buildStrategySubmission：合法指纹 → 嵌套进 backtest.integrityFingerprint + 返回值", () => {
  const r = buildStrategySubmission({ ...validBody(), integrityFingerprint: FP64.toUpperCase() });
  assert.equal(r.ok, true);
  assert.equal(r.integrityFingerprint, FP64, "返回值归一小写");
  assert.equal(r.record.backtest.integrityFingerprint, FP64, "落库进 backtest jsonb");
});
t("buildStrategySubmission：缺省/非法/非字符串指纹 → 不附带（向后兼容）", () => {
  assert.equal(buildStrategySubmission(validBody()).record.backtest.integrityFingerprint, undefined, "缺省不附");
  assert.equal(buildStrategySubmission({ ...validBody(), integrityFingerprint: "short" }).record.backtest.integrityFingerprint, undefined, "非法不附");
  assert.equal(buildStrategySubmission({ ...validBody(), integrityFingerprint: 12345 }).record.backtest.integrityFingerprint, undefined, "非字符串不附");
});
t("listApprovedStrategies：合法指纹透出（免费 + 付费均显示，因指纹不泄露配方）", () => {
  const rows = [
    { id: 1, status: "approved", strategy_name: "free", backtest: { sharpe: 1.5, maxDD: 10, trades: 40, integrityFingerprint: FP64 } },
    { id: 2, status: "approved", strategy_name: "paid", price_cents: 1900, backtest: { sharpe: 2.0, integrityFingerprint: FP64.toUpperCase() } },
  ];
  const out = listApprovedStrategies(rows).strategies;
  const by = Object.fromEntries(out.map((s) => [s.strategy_name, s]));
  assert.equal(by["free"].backtest.integrityFingerprint, FP64, "免费透出");
  assert.equal(by["paid"].backtest.integrityFingerprint, FP64, "付费也透出（归一小写）");
});
t("listApprovedStrategies：缺省/非法指纹 → 不附带（既有投影保持绿）", () => {
  const rows = [
    { id: 1, status: "approved", strategy_name: "nofp", backtest: { sharpe: 1.5, maxDD: 10, trades: 40 } },
    { id: 2, status: "approved", strategy_name: "badfp", backtest: { sharpe: 1.5, integrityFingerprint: "not-a-hash" } },
  ];
  const out = listApprovedStrategies(rows).strategies;
  const by = Object.fromEntries(out.map((s) => [s.strategy_name, s]));
  assert.equal(by["nofp"].backtest.integrityFingerprint, undefined, "缺省不附");
  assert.equal(by["badfp"].backtest.integrityFingerprint, undefined, "非法不附");
});

// ── attachIntegrityFingerprint：客户端 /submit 把 /api/backtest 的指纹并入投稿 payload（纯函数、单一事实源）──
t("attachIntegrityFingerprint：合法指纹 → 并入新对象（不改入参，归一小写）", () => {
  const payload = { name: "x", category: "c", riskLevel: "medium" };
  const out = attachIntegrityFingerprint(payload, { fingerprint: FP64.toUpperCase() });
  assert.equal(out.integrityFingerprint, FP64, "并入归一小写");
  assert.notEqual(out, payload, "返回新对象");
  assert.equal(payload.integrityFingerprint, undefined, "不 mutate 入参");
});
t("attachIntegrityFingerprint：缺省/非法/非对象 → 原样返回（不夹带脏指纹、不复制）", () => {
  const payload = { name: "x" };
  assert.equal(attachIntegrityFingerprint(payload, {}), payload, "缺 fingerprint → 同引用");
  assert.equal(attachIntegrityFingerprint(payload, { fingerprint: "short" }), payload, "非法 → 同引用");
  assert.equal(attachIntegrityFingerprint(payload, { fingerprint: 12345 }), payload, "非字符串 → 同引用");
  assert.equal(attachIntegrityFingerprint(payload, null), payload, "null 结果 → 同引用");
  assert.equal(attachIntegrityFingerprint(payload, undefined), payload, "undefined 结果 → 同引用");
});
t("attachIntegrityFingerprint：合法覆盖已有值；非法保留原值", () => {
  const base = { name: "x", integrityFingerprint: "old" };
  assert.equal(attachIntegrityFingerprint(base, { fingerprint: FP64 }).integrityFingerprint, FP64, "合法覆盖");
  assert.equal(attachIntegrityFingerprint(base, { fingerprint: "bad" }).integrityFingerprint, "old", "非法保留原值");
});

// ── 重量档审计摘要：normalizeAuditSummary + listApprovedStrategies 投影（公开只透出精简三态，不含原始指纹）──
const AUDIT_FP = "c".repeat(64);
t("normalizeAuditSummary：合法三态 → 精简摘要（status/ok + 可选元数据，剔除原始指纹）", () => {
  const r = normalizeAuditSummary({
    status: "reproduced",
    ok: true,
    expected: AUDIT_FP,
    reported: AUDIT_FP,
    auditedAt: "2026-01-01",
    auditor: "admin@x.com",
    engine: "sha256/v1",
    preset: "SPY_2023",
  });
  assert.equal(r.status, "reproduced");
  assert.equal(r.ok, true);
  assert.equal(r.auditor, "admin@x.com");
  assert.equal(r.engine, "sha256/v1");
  assert.equal(r.preset, "SPY_2023");
  assert.equal(r.auditedAt, "2026-01-01");
  assert.equal(r.expected, undefined, "公开投影不含原始重算指纹");
  assert.equal(r.reported, undefined, "公开投影不含原始存储指纹");
});
t("normalizeAuditSummary：tampered / undetermined 三态均合法 → 摘要", () => {
  assert.equal(normalizeAuditSummary({ status: "tampered", ok: false }).status, "tampered");
  assert.equal(normalizeAuditSummary({ status: "undetermined", ok: false, reason: "no_fingerprint" }).status, "undetermined");
});
t("normalizeAuditSummary：缺省/非法 → null（向后兼容，绝不夹带脏数据）", () => {
  assert.equal(normalizeAuditSummary(null), null);
  assert.equal(normalizeAuditSummary(undefined), null);
  assert.equal(normalizeAuditSummary({ status: "weird", ok: true }), null, "非法三态");
  assert.equal(normalizeAuditSummary({ status: "reproduced", ok: "yes" }), null, "ok 非布尔");
  assert.equal(normalizeAuditSummary([1, 2]), null, "数组");
  assert.equal(normalizeAuditSummary(42), null, "非对象");
});
t("listApprovedStrategies：合法 audit → 精简摘要投影进 backtest.audit（指纹仍独立透出）", () => {
  const rows = [
    {
      id: 1,
      status: "approved",
      strategy_name: "audited",
      backtest: {
        sharpe: 1.5,
        integrityFingerprint: AUDIT_FP,
        audit: { status: "reproduced", ok: true, auditor: "admin@x.com", engine: "sha256/v1" },
      },
    },
  ];
  const out = listApprovedStrategies(rows).strategies;
  assert.equal(out[0].backtest.audit.status, "reproduced");
  assert.equal(out[0].backtest.audit.auditor, "admin@x.com");
  assert.equal(out[0].backtest.audit.expected, undefined, "不含原始指纹");
  assert.equal(out[0].backtest.integrityFingerprint, AUDIT_FP, "指纹仍独立透出");
});
t("listApprovedStrategies：无 audit / 非法 audit → 不投影（旧策略向后兼容）", () => {
  const rows = [
    { id: 1, status: "approved", strategy_name: "noaudit", backtest: { sharpe: 1.5 } },
    { id: 2, status: "approved", strategy_name: "badaudit", backtest: { sharpe: 1.5, audit: { status: "weird" } } },
  ];
  const out = listApprovedStrategies(rows).strategies;
  const by = Object.fromEntries(out.map((s) => [s.strategy_name, s]));
  assert.equal(by["noaudit"].backtest.audit, undefined, "无 audit 不投影");
  assert.equal(by["badaudit"].backtest.audit, undefined, "非法 audit 不投影");
});

// ── 信任层裁决：buildTrustVerdict（完整行 → 0-100 分 + 分档 + flag + 建议；与 backtest.audit 协同）──
const TRUST_BANDS = ["high_trust", "verify", "caution", "reject", "insufficient"];
t("buildTrustVerdict：无可审指标（无/空/非数 backtest）→ null（旧静态策略不强行打分）", () => {
  assert.equal(buildTrustVerdict(null), null);
  assert.equal(buildTrustVerdict({}), null, "空行 → null");
  assert.equal(buildTrustVerdict({ status: "approved", strategy_name: "x", backtest: {} }), null, "空 backtest 无指标 → null");
  assert.equal(
    buildTrustVerdict({ status: "approved", strategy_name: "x", backtest: { sharpe: "nan", maxDD: "foo" } }),
    null,
    "指标非数 → 不可审计 → null",
  );
  assert.equal(buildTrustVerdict("notanobject"), null, "非对象 → null");
});
t("buildTrustVerdict：稳健策略 → 结构完整（band 合法 + score 0-100 + flags≤5 + 建议≤2）", () => {
  const v = buildTrustVerdict({
    status: "approved",
    strategy_name: "strong",
    category: "趋势",
    risk_level: "medium",
    assumptions: ["佣金 $1/手", "滑点 0.1%"],
    backtest: { sharpe: 1.6, maxDD: 0.12, winRate: 0.55, trades: 220, cagr: 0.24, probRuin: 0.05, executable: { strategyKey: "ma_cross", params: {} } },
  });
  assert.ok(v, "有指标 → 有裁决");
  assert.equal(v.available, true);
  assert.ok(TRUST_BANDS.includes(v.band), "band 合法");
  assert.ok(v.score === null || (v.score >= 0 && v.score <= 100), "score 在 [0,100] 或 null");
  assert.ok(Array.isArray(v.flags) && v.flags.length <= 5, "flags 截断 ≤5");
  assert.ok(Array.isArray(v.suggestions) && v.suggestions.length <= 2, "建议截断 ≤2");
});
t("buildTrustVerdict：weight-tier tampered → 注入 integrity_mismatch bad 并拉低分（协同闸门）", () => {
  const base = {
    status: "approved",
    strategy_name: "t",
    category: "趋势",
    risk_level: "medium",
    assumptions: ["x"],
    backtest: { sharpe: 1.6, maxDD: 0.12, winRate: 0.55, trades: 220, cagr: 0.24, probRuin: 0.05, executable: { strategyKey: "ma_cross", params: {} } },
  };
  const clean = buildTrustVerdict({ ...base, backtest: { ...base.backtest, audit: { status: "reproduced", ok: true } } });
  const tampered = buildTrustVerdict({
    ...base,
    backtest: { ...base.backtest, audit: { status: "tampered", ok: false, expected: "a".repeat(64), reported: "b".repeat(64) } },
  });
  assert.ok(tampered.flags.some((f) => f.code === "integrity_mismatch" && f.level === "bad"), "tampered → integrity_mismatch bad");
  assert.ok(!clean.flags.some((f) => f.code === "integrity_mismatch"), "reproduced 不应有 mismatch");
  assert.ok(tampered.score < clean.score, "tampered 拉低信任分");
});
t("buildTrustVerdict：undetermined / 缺省 audit → 不评判（向后兼容，不惩罚旧投稿）", () => {
  const base = { status: "approved", strategy_name: "x", risk_level: "medium", assumptions: ["x"], backtest: { sharpe: 1.6, maxDD: 0.12, winRate: 0.55, trades: 220 } };
  const undet = buildTrustVerdict({ ...base, backtest: { ...base.backtest, audit: { status: "undetermined", ok: false, reason: "no_fingerprint" } } });
  const none = buildTrustVerdict(base);
  assert.ok(!undet.flags.some((f) => f.code === "integrity_mismatch" || f.code === "integrity_verified"), "undetermined 不产 integrity flag");
  assert.ok(!none.flags.some((f) => f.code === "integrity_mismatch" || f.code === "integrity_verified"), "缺省 audit 不产 integrity flag");
});
t("listApprovedStrategies：有回测的 approved → 顶层 trust 裁决；无回测 → 不投影", () => {
  const rows = [
    { id: 1, status: "approved", strategy_name: "withbt", risk_level: "medium", assumptions: ["x"], backtest: { sharpe: 1.6, maxDD: 0.12, winRate: 0.55, trades: 220 } },
    { id: 2, status: "approved", strategy_name: "nobt", backtest: null },
  ];
  const out = listApprovedStrategies(rows).strategies;
  const by = Object.fromEntries(out.map((s) => [s.strategy_name, s]));
  assert.ok(by["withbt"].trust && by["withbt"].trust.available === true, "有回测 → trust 裁决");
  assert.ok(TRUST_BANDS.includes(by["withbt"].trust.band), "band 合法");
  assert.equal(by["nobt"].trust, undefined, "无回测 → 不投影 trust（向后兼容）");
});
t("buildTrustVerdict：信任裁决绝不夹带 PII（creator_email / 假设自由文本不入输出）", () => {
  const row = {
    status: "approved",
    strategy_name: "s",
    creator_email: "creator@x.com",
    risk_level: "low",
    assumptions: ["secret assumption text"],
    backtest: { sharpe: 1.6, maxDD: 0.12, winRate: 0.55, trades: 220 },
  };
  const blob = JSON.stringify(buildTrustVerdict(row));
  assert.ok(!blob.includes("creator@x.com"), "不含 creator_email");
  assert.ok(!blob.includes("secret assumption text"), "不含作者假设自由文本");
});

// ── 信任层接地解释：buildTrustExplanation（§8 护城河「为何可信/不可信」；首个运行面消费 buildStrategyAuditContext/SystemPrompt）──
t("buildTrustExplanation：无可审指标（无/空/非数 backtest）→ null（与 buildTrustVerdict 同口径）", () => {
  assert.equal(buildTrustExplanation(null), null);
  assert.equal(buildTrustExplanation({}), null, "空行 → null");
  assert.equal(buildTrustExplanation({ status: "approved", strategy_name: "x", backtest: {} }), null, "空 backtest 无指标 → null");
  assert.equal(
    buildTrustExplanation({ status: "approved", strategy_name: "x", backtest: { sharpe: "nan" } }),
    null,
    "指标非数 → 不可审计 → null",
  );
  assert.equal(buildTrustExplanation("notanobject"), null, "非对象 → null");
});
t("buildTrustExplanation：稳健策略 → 结构完整（band 合法 + score 0-100 + reasons 数组 + 接地 context/system + 双语 summary）", () => {
  const e = buildTrustExplanation({
    status: "approved",
    strategy_name: "strong",
    category: "趋势",
    risk_level: "medium",
    assumptions: ["佣金 $1/手", "滑点 0.1%"],
    backtest: { sharpe: 1.6, maxDD: 0.12, winRate: 0.55, trades: 220, cagr: 0.24, probRuin: 0.05, executable: { strategyKey: "ma_cross", params: {} } },
  });
  assert.ok(e, "有指标 → 有解释");
  assert.equal(e.available, true);
  assert.ok(TRUST_BANDS.includes(e.band), "band 合法");
  assert.ok(e.score === null || (e.score >= 0 && e.score <= 100), "score 在 [0,100] 或 null");
  assert.ok(Array.isArray(e.reasonsFor) && Array.isArray(e.reasonsAgainst), "reasons 为数组");
  assert.ok(Array.isArray(e.suggestions), "suggestions 数组");
  assert.ok(typeof e.context === "string" && e.context.includes("STRATEGY AUDIT"), "context 为接地事实文本");
  assert.ok(typeof e.system === "string" && e.system.length > 0, "system 为反幻觉系统提示");
  assert.ok(typeof e.summary.zh === "string" && typeof e.summary.en === "string", "双语 summary");
  // system 必须内嵌 context（buildStrategyAuditSystemPrompt 把 [Strategy audit] 上下文拼进系统提示）
  assert.ok(e.system.includes(e.context), "system 应内嵌接地上下文");
});
t("buildTrustExplanation：flags 按 good/info→reasonsFor、bad/warn→reasonsAgainst，且各项 {code,level,zh,en} 完整", () => {
  const e = buildTrustExplanation({
    status: "approved",
    strategy_name: "x",
    risk_level: "high",
    assumptions: [],
    backtest: { sharpe: 4.5, maxDD: 0.5, winRate: 0.9, trades: 30 }, // 异常指标 → 多个 bad/warn flag
  });
  const check = (arr) => arr.every((f) => f && f.code && f.level && "zh" in f && "en" in f);
  assert.ok(check(e.reasonsFor), "reasonsFor 各项字段完整");
  assert.ok(check(e.reasonsAgainst), "reasonsAgainst 各项字段完整");
  assert.ok(e.reasonsFor.every((f) => f.level === "good" || f.level === "info"), "reasonsFor 仅 good/info");
  assert.ok(e.reasonsAgainst.every((f) => f.level === "bad" || f.level === "warn"), "reasonsAgainst 仅 bad/warn");
});
t("buildTrustExplanation：tampered → reasonsAgainst 含 integrity_mismatch + 分低于 clean（与 buildTrustVerdict 协同）", () => {
  const base = {
    status: "approved",
    strategy_name: "t",
    category: "趋势",
    risk_level: "medium",
    assumptions: ["x"],
    backtest: { sharpe: 1.6, maxDD: 0.12, winRate: 0.55, trades: 220, cagr: 0.24, probRuin: 0.05, executable: { strategyKey: "ma_cross", params: {} } },
  };
  const clean = buildTrustExplanation({ ...base, backtest: { ...base.backtest, audit: { status: "reproduced", ok: true } } });
  const tampered = buildTrustExplanation({
    ...base,
    backtest: { ...base.backtest, audit: { status: "tampered", ok: false, expected: "a".repeat(64), reported: "b".repeat(64) } },
  });
  assert.ok(tampered.reasonsAgainst.some((f) => f.code === "integrity_mismatch" && f.level === "bad"), "tampered → 疑点含 integrity_mismatch");
  assert.ok(!clean.reasonsAgainst.some((f) => f.code === "integrity_mismatch"), "reproduced 不应有 mismatch 疑点");
  assert.ok(tampered.score < clean.score, "tampered 拉低信任分");
  assert.ok(tampered.context.length > 0 && tampered.system.includes(tampered.context), "tampered 仍产出接地 context/system");
});
t("buildTrustExplanation：接地 context/system/摘要绝不夹带 PII（creator_email / 假设自由文本）", () => {
  const row = {
    status: "approved",
    strategy_name: "s",
    creator_email: "creator@x.com",
    risk_level: "low",
    assumptions: ["secret assumption text"],
    backtest: { sharpe: 1.6, maxDD: 0.12, winRate: 0.55, trades: 220 },
  };
  const blob = JSON.stringify(buildTrustExplanation(row));
  assert.ok(!blob.includes("creator@x.com"), "不含 creator_email");
  assert.ok(!blob.includes("secret assumption text"), "不含作者假设自由文本（context 只引用 name/category/risk/metrics/verdict/flags）");
});
t("buildTrustExplanation：suggestions 为 {zh,en} 非空双语数组（UI pick 依赖此形状）+ 恒≥1 + 问题驱动 + PII-free", () => {
  // 恒 ≥1 条（兜底「持续监控」），即使完全无可疑点——UI 据此渲染「🧩 改进建议」
  const clean = buildTrustExplanation({
    status: "approved",
    strategy_name: "ok",
    category: "趋势",
    risk_level: "medium",
    assumptions: ["佣金 $1/手"],
    backtest: { sharpe: 1.6, maxDD: 0.12, winRate: 0.55, trades: 220, cagr: 0.24, probRuin: 0.05, executable: { strategyKey: "ma_cross", params: {} } },
  });
  assert.ok(Array.isArray(clean.suggestions) && clean.suggestions.length >= 1, "恒 ≥1 条（含兜底）");
  // 各项 { zh, en } 非空串——UI 的 pick(s) 依赖 s.zh / s.en
  const shapeOk = clean.suggestions.every((s) => s && typeof s.zh === "string" && s.zh.length > 0 && typeof s.en === "string" && s.en.length > 0);
  assert.ok(shapeOk, "suggestions 各项 {zh,en} 非空双语串");
  // 问题驱动：薄样本 + 无假设 → 出「扩样/样本外/披露假设」改进建议
  const thin = buildTrustExplanation({
    status: "approved",
    strategy_name: "thin",
    risk_level: "high",
    assumptions: [],
    backtest: { sharpe: 1.2, maxDD: 0.3, winRate: 0.5, trades: 8 },
  });
  const blob2 = JSON.stringify(thin.suggestions);
  assert.ok(/样本|样本外|out-of-sample|sample/i.test(blob2), "薄样本 → 改进建议含扩样/样本外文案");
  // PII-free：改进建议绝不夹带 creator_email / 假设自由文本
  const pii = buildTrustExplanation({
    status: "approved",
    strategy_name: "s",
    creator_email: "creator@x.com",
    risk_level: "low",
    assumptions: ["secret assumption text"],
    backtest: { sharpe: 1.6, maxDD: 0.12, winRate: 0.55, trades: 220 },
  });
  const blob3 = JSON.stringify(pii.suggestions);
  assert.ok(!blob3.includes("creator@x.com") && !blob3.includes("secret assumption text"), "suggestions 不含 PII");
});
// ── 续作⑦：buildTrustExplanation 全量发现明细（allFlags 不截断 + counts + capped）──
// reasonsFor/Against 仍各截 5 条（有界喂本地 AI 问题）；allFlags 给 UI「展开全部 N 项」；
// counts={for,against,total,capped}，capped=有隐藏项（某侧 >5）。
t("buildTrustExplanation：allFlags 全量不截断 + counts 计数 + capped（某侧 >5 触发）+ 各项 {code,level,zh,en}", () => {
  // 构造 7 条 bad/warn：thin_sample(bad)+implausible_sharpe+implausible_winrate+integrity_mismatch+high_prob_ruin+missing_assumptions+risk_level_mismatch
  const e = buildTrustExplanation({
    status: "approved",
    strategy_name: "x",
    risk_level: "low",
    assumptions: [],
    backtest: { sharpe: 4.5, maxDD: 0.3, winRate: 0.95, trades: 8, probRuin: 0.5, audit: { status: "tampered", ok: false, expected: "a".repeat(64), reported: "b".repeat(64) } },
  });
  assert.ok(Array.isArray(e.allFlags), "allFlags 为数组");
  assert.ok(Array.isArray(e.counts) === false && e.counts && typeof e.counts === "object", "counts 为对象");
  assert.ok(e.counts.total === e.allFlags.length, "counts.total === allFlags.length（全量口径）");
  assert.ok(e.counts.for + e.counts.against === e.counts.total, "for + against === total（good/info vs bad/warn 二分）");
  assert.ok(e.counts.against > 5, "本例 against>5（应触发截断）");
  assert.equal(e.counts.capped, true, "某侧 >5 → capped true（有隐藏项）");
  // allFlags 不截断；reasonsAgainst 截到 5；reasonsFor 按实数
  assert.ok(e.allFlags.length > 5, "allFlags 全量 >5（未截断）");
  assert.equal(e.reasonsAgainst.length, 5, "reasonsAgainst 截到 5");
  assert.equal(e.reasonsFor.length, Math.min(5, e.counts.for), "reasonsFor = min(5, for)");
  assert.ok(e.reasonsFor.length + e.reasonsAgainst.length <= 10, "默认展显 ≤10（5+5）");
  const shapeOk = e.allFlags.every((f) => f && f.code && f.level && "zh" in f && "en" in f);
  assert.ok(shapeOk, "allFlags 各项 {code,level,zh,en} 完整");
  assert.ok(e.allFlags.every((f) => ["good", "info", "warn", "bad"].includes(f.level)), "allFlags 等级合法");
});
t("buildTrustExplanation：≤5/侧 → capped false（默认已全显，无需展开）+ allFlags===counts.total", () => {
  const e = buildTrustExplanation({
    status: "approved",
    strategy_name: "strong",
    category: "趋势",
    risk_level: "medium",
    assumptions: ["a", "b"],
    backtest: { sharpe: 1.6, maxDD: 0.12, winRate: 0.55, trades: 220, cagr: 0.24, probRuin: 0.05, executable: { strategyKey: "ma_cross", params: {} } },
  });
  assert.equal(e.counts.capped, false, "for/against 均 ≤5 → capped false");
  assert.ok(e.counts.for <= 5 && e.counts.against <= 5, "两侧均 ≤5");
  assert.equal(e.counts.total, e.allFlags.length, "counts.total === allFlags.length");
  // 未截断时 allFlags 即全部，与 reasonsFor+Against 一致
  assert.equal(e.allFlags.length, e.reasonsFor.length + e.reasonsAgainst.length, "未截断 → allFlags === for+against 展显数");
});
t("buildTrustExplanation：allFlags/counts 绝不夹带 PII（creator_email / 假设自由文本）", () => {
  const e = buildTrustExplanation({
    status: "approved",
    strategy_name: "s",
    creator_email: "creator@x.com",
    risk_level: "low",
    assumptions: [],
    backtest: { sharpe: 4.5, maxDD: 0.3, winRate: 0.95, trades: 8, probRuin: 0.5, creator_email: "creator@x.com", note: "secret assumption text" },
  });
  const blob = JSON.stringify(e.allFlags) + JSON.stringify(e.counts);
  assert.ok(!blob.includes("creator@x.com"), "allFlags/counts 不含 creator_email");
  assert.ok(!blob.includes("secret assumption text"), "allFlags/counts 不含自由文本");
});

// ── 护城河接地问答：buildStrategyAiQuestion（§8 把「为何可信/不可信」交给 /ai 本地模型；deep-link 预填）──
// 把 buildTrustExplanation 的确定性事实拼成「问本地 AI」的双语问题；纯函数、PII-free；无可审事实 → 通用兜底问句。
t("buildStrategyAiQuestion：null/空 → 返回非空通用兜底问句（不报错、不空），且 PII-free", () => {
  for (const bad of [null, undefined, {}, { band: "insufficient", score: null }]) {
    const q = buildStrategyAiQuestion(bad, { lang: "zh" });
    assert.ok(typeof q === "string" && q.trim().length > 0, `${JSON.stringify(bad)} → 非空问句`);
  }
  // PII-free：即便传入含 PII 的脏 explain，也只取 band/score/summary/理由，绝不夹带 creator_email / 假设正文
  const q = buildStrategyAiQuestion(
    { band: "caution", score: 40, summary: { zh: "s", en: "s" }, creator_email: "leak@x.com", assumptions: ["leak assumption"] },
    { lang: "zh" },
  );
  assert.ok(!q.includes("leak@x.com"), "不含 creator_email");
  assert.ok(!q.includes("leak assumption"), "不含假设自由文本");
});

t("buildStrategyAiQuestion：稳健 explain → 含 band 标签 + 分数 + 摘要 + 正向/疑点理由；zh 与 en 不同语言", () => {
  const explain = {
    band: "high_trust",
    score: 88,
    summary: { zh: "样本充足、夏普稳健", en: "ample sample, solid sharpe" },
    reasonsFor: [
      { code: "sharpe_strong", level: "good", zh: "夏普 ≥1.5", en: "Sharpe ≥1.5" },
      { code: "sample_large", level: "info", zh: "样本充足", en: "ample sample" },
    ],
    reasonsAgainst: [],
  };
  const zh = buildStrategyAiQuestion(explain, { lang: "zh" });
  const en = buildStrategyAiQuestion(explain, { lang: "en" });
  assert.ok(zh.includes("高可信"), "zh 含 band 标签「高可信」");
  assert.ok(zh.includes("88/100"), "zh 含分数 88/100");
  assert.ok(zh.includes("夏普 ≥1.5"), "zh 含正向理由");
  assert.ok(!zh.includes("In its favor"), "zh 不混入英文结构词");
  assert.ok(en.includes("high trust"), "en 含 band 标签");
  assert.ok(en.includes("88/100"), "en 含分数");
  assert.ok(en.includes("In its favor"), "en 含正向结构词");
  assert.notEqual(zh, en, "zh/en 不同语言");
});

t("buildStrategyAiQuestion：reasonsFor/Against 缺省/非数组 → 安全跳过（不抛错、不出现空结构词）", () => {
  const q = buildStrategyAiQuestion({ band: "caution", score: 50, reasonsFor: undefined, reasonsAgainst: "notarray" }, { lang: "en" });
  assert.ok(typeof q === "string" && q.includes("caution"), "仍含 band 标签");
  assert.ok(!q.includes("In its favor: ."), "无正向理由 → 不出现空结构词");
});

t("buildStrategyAiQuestion：缺省 lang → zh；score 非数 → 显示占位而非 NaN", () => {
  const qDefault = buildStrategyAiQuestion({ band: "verify", score: 70, summary: { zh: "x" } });
  assert.ok(qDefault.includes("需核实") && qDefault.includes("70/100"), "缺省 zh + 正常分数");
  const qNoScore = buildStrategyAiQuestion({ band: "verify", score: undefined }, { lang: "en" });
  assert.ok(!qNoScore.includes("NaN"), "score 缺失 → 不出现 NaN");
});

console.log(`\n  ${passed} tests passed`);
