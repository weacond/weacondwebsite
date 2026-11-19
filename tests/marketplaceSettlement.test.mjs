// tests/marketplaceSettlement.test.mjs — 周期结算（§8 分润月结 T+30，落 strategy_revenue_ledger）
import assert from "node:assert/strict";
import {
  normalizeCycle,
  cycleEndDate,
  cycleSettlementDueAt,
  isCycleDue,
  buildSettlementRows,
  computeSplit,
} from "../lib/marketplace.js";

let passed = 0;
const t = (name, fn) => { fn(); passed++; console.log("  ✓ " + name); };

// ── normalizeCycle ──
t("normalizeCycle：多种写法 → 'YYYY-MM'", () => {
  assert.equal(normalizeCycle("2026-11"), "2026-11");
  assert.equal(normalizeCycle("202611"), "2026-11");
  assert.equal(normalizeCycle("2026/11"), "2026-11");
  assert.equal(normalizeCycle("2026-11-15"), "2026-11");
  assert.equal(normalizeCycle("2026-11-15T09:00:00Z"), "2026-11");
  assert.equal(normalizeCycle("2026-3"), "2026-03"); // 补零
  assert.equal(normalizeCycle(new Date("2026-11-09T00:00:00Z")), "2026-11");
  assert.equal(normalizeCycle(1761878400000), normalizeCycle(new Date(1761878400000)));
});
t("normalizeCycle：非法 → null", () => {
  assert.equal(normalizeCycle("garbage"), null);
  assert.equal(normalizeCycle("2026-13"), null); // 月 13 非法
  assert.equal(normalizeCycle("2026-00"), null); // 月 0 非法
  assert.equal(normalizeCycle(""), null);
  assert.equal(normalizeCycle(null), null);
  assert.equal(normalizeCycle(undefined), null);
  // 注意：0 是合法时间戳（epoch），故返回 '1970-01'，非 null
  assert.equal(normalizeCycle(0), "1970-01");
});

// ── cycleEndDate ──
t("cycleEndDate：月末日正确（含 12 月跨年 / 2 月 / 闰年）", () => {
  assert.equal(cycleEndDate("2026-11"), "2026-11-30T23:59:59.999Z");
  assert.equal(cycleEndDate("2026-12"), "2026-12-31T23:59:59.999Z");
  assert.equal(cycleEndDate("2026-01"), "2026-01-31T23:59:59.999Z");
  assert.equal(cycleEndDate("2024-02"), "2024-02-29T23:59:59.999Z"); // 闰年 2/29
  assert.equal(cycleEndDate("2026-02"), "2026-02-28T23:59:59.999Z"); // 平年 2/28
  assert.equal(cycleEndDate("bad"), null);
});

// ── cycleSettlementDueAt / isCycleDue ──
t("cycleSettlementDueAt：周期末 + T+30", () => {
  assert.equal(cycleSettlementDueAt("2026-11"), "2026-12-30T23:59:59.999Z"); // 11/30 + 30 = 12/30
  assert.equal(cycleSettlementDueAt("bad"), null);
  assert.equal(cycleSettlementDueAt("2026-11", { cycleDays: 7 }), "2026-12-07T23:59:59.999Z");
});
t("isCycleDue：按 now 判定到期", () => {
  assert.equal(isCycleDue("2026-11", "2026-12-01T00:00:00Z"), false); // 未到
  assert.equal(isCycleDue("2026-11", "2027-01-01T00:00:00Z"), true); // 已过 due
  assert.equal(isCycleDue("2026-11", "2026-12-30T23:59:59.999Z"), true); // 恰在 due
  assert.equal(isCycleDue("bad", "2027-01-01T00:00:00Z"), false);

// ── buildSettlementRows ──
t("buildSettlementRows：基础分润 + 守恒（gross === p+c+promo）", () => {
  const r = buildSettlementRows({
    cycle: "2026-11",
    items: [{ strategyId: "s1", grossCents: 10000 }, { strategyId: "s2", grossCents: 3001 }],
  });
  assert.equal(r.ok, true);
  assert.equal(r.cycle, "2026-11");
  assert.equal(r.rows.length, 2);
  assert.equal(r.conserved, true);
  for (const row of r.rows) {
    assert.equal(row.gross_cents, row.platform_cents + row.creator_cents + row.promoter_cents);
    assert.equal(row.settlement_status, "pending");
    assert.equal(row.cycle, "2026-11");
    assert.ok(row.settlement_due_at, "应有到期时间");
  }
  assert.equal(r.totals.gross, r.totals.platform + r.totals.creator + r.totals.promoter);
});
t("buildSettlementRows：阶梯档影响分成（salesTier 越高 creator 越多）", () => {
  const low = buildSettlementRows({ cycle: "2026-11", items: [{ strategyId: "a", grossCents: 10000, salesTier: 0 }] });
  const high = buildSettlementRows({ cycle: "2026-11", items: [{ strategyId: "a", grossCents: 10000, salesTier: 200 }] });
  assert.ok(high.rows[0].creator_cents >= low.rows[0].creator_cents, "高档创作者分成不低于低档");
  assert.equal(high.rows[0].tier, "top");
  assert.equal(low.rows[0].tier, "starter");
});
t("buildSettlementRows：幂等去重（同 strategy + 周期取最后）", () => {
  const r = buildSettlementRows({
    cycle: "2026-11",
    items: [{ strategyId: "s1", grossCents: 1000 }, { strategyId: "s1", grossCents: 5000 }],
  });
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0].gross_cents, 5000);
});
t("buildSettlementRows：跳过非法项（无归属 / 负 / 非对象 / 数组 / 非数字）", () => {
  const r = buildSettlementRows({
    cycle: "2026-11",
    items: [
      null,
      { strategyId: "ok", grossCents: 9000 },
      { grossCents: 123 },            // 无 strategyId → 跳过
      { strategyId: "x", grossCents: -5 }, // 负 → 跳过
      "not-an-object",
      [1, 2, 3],                     // 数组 → 跳过
      { strategyId: "y", grossCents: "abc" }, // 非数字 → 0 → 跳过
    ],
  });
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0].strategy_id, "ok");
});
t("buildSettlementRows：空 items → 0 行 + 空 totals", () => {
  const r = buildSettlementRows({ cycle: "2026-11", items: [] });
  assert.equal(r.ok, true);
  assert.equal(r.rows.length, 0);
  assert.equal(r.totals.gross, 0);
});
t("buildSettlementRows：非法周期 → ok:false", () => {
  const r = buildSettlementRows({ cycle: "not-a-cycle", items: [{ strategyId: "s1", grossCents: 1000 }] });
  assert.equal(r.ok, false);
  assert.equal(r.error, "bad_cycle");
  assert.equal(r.rows.length, 0);
});
t("buildSettlementRows：gross 0 合法（0 分成行，守恒）", () => {
  const r = buildSettlementRows({ cycle: "2026-11", items: [{ strategyId: "z", grossCents: 0 }] });
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0].gross_cents, 0);
  assert.equal(r.rows[0].platform_cents + r.rows[0].creator_cents + r.rows[0].promoter_cents, 0);
});
t("buildSettlementRows：与 computeSplit 逐行一致", () => {
  const gross = 12345;
  const row = buildSettlementRows({ cycle: "2026-11", items: [{ strategyId: "s1", grossCents: gross }] }).rows[0];
  const split = computeSplit(gross);
  assert.equal(row.platform_cents, split.platformCents);
  assert.equal(row.creator_cents, split.creatorCents);
  assert.equal(row.promoter_cents, split.promoterCents);
});

console.log(`\n✓ marketplaceSettlement: ${passed}/12 tests passed`);
});